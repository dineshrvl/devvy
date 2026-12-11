/**
 * Notebook Viewer: open a Jupyter notebook (.ipynb) and read it as the notebook shows it, without
 * Jupyter. The rendered document (_notebook.ts) is shown in a sandboxed frame: no script in the
 * notebook or its outputs can run, and nothing is loaded from the internet. Export as HTML, PDF (the
 * HTML to PDF path: the engine's browser when it is running, else drawn on this device) or a script.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { chooseAgain, fitText, seedOver } from '~/state/screenSeed';
import { Badge, Button, Empty, Icon, Switch } from '~/components/ui';
import { cn, download, downloadText, formatBytes } from '~/lib/util';
import { api } from '~/platform/api';
import { hostFileToFile, useLaunchFile } from '~/platform/host';
import { PaneHead } from '~/workbench/Workbench';
import { notebookStats, notebookToScript, parseNotebook, renderNotebook, type Notebook } from './_notebook';

export const SAMPLE_NOTEBOOK = JSON.stringify({
  nbformat: 4, nbformat_minor: 5,
  metadata: { kernelspec: { name: 'python3', display_name: 'Python 3', language: 'python' }, language_info: { name: 'python' } },
  cells: [
    { cell_type: 'markdown', metadata: {}, source: ['# Sales by region\n', '\n', 'A small example: load a table, group it and look at the result.'] },
    { cell_type: 'code', execution_count: 1, metadata: {}, source: ['import pandas as pd\n', "df = pd.DataFrame({'region': ['north', 'south', 'north'], 'amount': [10, 5, 2]})\n", "print(f'{len(df)} rows')"],
      outputs: [{ output_type: 'stream', name: 'stdout', text: ['3 rows\n'] }] },
    { cell_type: 'code', execution_count: 2, metadata: {}, source: ["df.groupby('region')['amount'].sum()"],
      outputs: [{ output_type: 'execute_result', execution_count: 2, metadata: {}, data: {
        'text/plain': ['region\nnorth    12\nsouth     5\nName: amount, dtype: int64'],
        'text/html': ['<table><thead><tr><th>region</th><th>amount</th></tr></thead><tbody><tr><td>north</td><td>12</td></tr><tr><td>south</td><td>5</td></tr></tbody></table>'] } }] },
    { cell_type: 'code', execution_count: 3, metadata: {}, source: ["df['missing']"],
      outputs: [{ output_type: 'error', ename: 'KeyError', evalue: "'missing'", traceback: ['\u001b[0;31mKeyError\u001b[0m: \'missing\''] }] },
  ],
});

export default function NotebookView({ tabId }: ToolViewProps) {
  // Saved: the notebook itself when it is up to 256 KB (else its name only, to choose again) and the display switches.
  const [seed] = useState(() => { const st = screenStart(tabId); return st ? seedOver({ text: '', name: '', showCode: true, showOutputs: true, prompts: true }, st) : undefined; });
  const [nb, setNb] = useState<Notebook | null>(null);
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [html, setHtml] = useState('');
  const [error, setError] = useState(() => (seed?.name && !seed.text ? chooseAgain(seed.name) : ''));
  const [showCode, setShowCode] = useState(seed?.showCode ?? true);
  const [showOutputs, setShowOutputs] = useState(seed?.showOutputs ?? true);
  const [prompts, setPrompts] = useState(seed?.prompts ?? true);
  useScreenState(tabId, { text: fitText(text), name: nb ? name : seed?.name ?? '', showCode, showOutputs, prompts });
  const [busy, setBusy] = useState('');
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback((text: string, label: string) => {
    try { setNb(parseNotebook(text)); setText(text); setName(label); setError(''); } catch (e) { setError((e as Error).message); setNb(null); }
  }, []);
  useEffect(() => { if (seed?.text) load(seed.text, seed.name || 'notebook.ipynb'); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const open = useCallback(async (f: File) => {
    if (f.size > 200 * 1024 * 1024) { setError(`${f.name} is ${formatBytes(f.size)}; notebooks over 200 MB are not opened.`); return; }
    load(await f.text(), f.name);
  }, [load]);
  useLaunchFile(tabId, (f) => { void open(hostFileToFile(f)); });

  useEffect(() => {
    let live = true;
    if (!nb) { setHtml(''); return; }
    renderNotebook(nb, { showCode, showOutputs, showPrompts: prompts }).then((h) => { if (live) setHtml(h); }, (e) => { if (live) setError((e as Error).message); });
    return () => { live = false; };
  }, [nb, showCode, showOutputs, prompts]);

  const base = (name || 'notebook').replace(/\.ipynb$/i, '');
  const pdf = async () => {
    if (!html) return;
    setBusy('Making the PDF...');
    try {
      const { htmlToPdfMode } = await import('~/tools/pdf/_htmlToPdf');
      const out = await htmlToPdfMode.run({ input: { src: html }, files: {}, api, signal: new AbortController().signal,
        opt: { page: 'a4', landscape: false, margin: 12, cssPage: false, scripts: false, numbers: 'center', header: '', base: '', quality: '2', filename: `${base}.pdf` } });
      const parts = out.kind === 'multi' ? out.parts.map((p) => p.output) : [out];
      const file = parts.find((p) => p.kind === 'files');
      if (file?.kind === 'files' && file.files[0]) download(file.files[0].blob, file.files[0].filename);
    } catch (e) { setError((e as Error).message); } finally { setBusy(''); }
  };
  const stats = nb ? notebookStats(nb) : null;

  return (
    <div className="flex h-full min-h-0 flex-col"
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) void open(f); }}>
      <PaneHead title="Notebook" right={<>
        <input ref={input} type="file" accept=".ipynb,application/x-ipynb+json,application/json" className="hidden" aria-label="Choose a notebook" onChange={(e) => { const f = e.target.files?.[0]; if (f) void open(f); e.target.value = ''; }} />
        <Button onClick={() => input.current?.click()}><Icon name="FolderOpen" size={13} />Open</Button>
        <Button disabled={!html} onClick={() => downloadText(html, `${base}.html`, 'text/html')}><Icon name="FileCode" size={13} />HTML</Button>
        <Button disabled={!html || !!busy} onClick={() => void pdf()}><Icon name="FileDown" size={13} />PDF</Button>
        <Button disabled={!nb} onClick={() => nb && downloadText(notebookToScript(nb), `${base}.${nb.language === 'python' ? 'py' : nb.language === 'r' ? 'R' : 'txt'}`)}><Icon name="FileText" size={13} />Script</Button>
      </>}>
        {name && <span className="min-w-0 truncate text-xs text-fg-muted" title={name}>{name}</span>}
        {nb && <>
          <label className="flex shrink-0 items-center gap-1.5 text-xs text-fg-muted"><Switch checked={showCode} onChange={setShowCode} />Code</label>
          <label className="flex shrink-0 items-center gap-1.5 text-xs text-fg-muted"><Switch checked={showOutputs} onChange={setShowOutputs} />Outputs</label>
          <label className="flex shrink-0 items-center gap-1.5 text-xs text-fg-muted"><Switch checked={prompts} onChange={setPrompts} />In/Out</label>
        </>}
      </PaneHead>
      {(error || busy || stats) && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-3 py-1 text-xs text-fg-muted">
          {error && <span role="alert" className="text-danger">{error}</span>}
          {busy && <span role="status">{busy}</span>}
          {stats && !error && <>
            <span>{stats.cells} cells: {stats.code} code, {stats.markdown} markdown</span>
            <span>{stats.outputs} outputs</span>
            {stats.errors > 0 && <Badge tone="warn">{stats.errors} error{stats.errors === 1 ? '' : 's'}</Badge>}
            {nb?.kernel && <span>{nb.kernel}</span>}
          </>}
        </div>
      )}
      <div className={cn('relative min-h-0 flex-1 bg-white', over && 'ring-2 ring-inset ring-accent')}>
        {html ? (
          <iframe title="Notebook" sandbox="" srcDoc={html} className="h-full w-full border-0" data-testid="notebook-frame" />
        ) : (
          <div className="absolute inset-0 bg-canvas">
            <Empty icon="NotebookText" title="Open a Jupyter notebook" hint="Choose or drop an .ipynb file. Markdown, code and outputs (tables, charts, images, errors) are shown as in Jupyter; nothing runs and nothing leaves this device.">
              <div className="flex gap-2"><Button onClick={() => input.current?.click()}>Open a notebook</Button><Button onClick={() => load(SAMPLE_NOTEBOOK, 'sample.ipynb')}>Try a sample</Button></div>
            </Empty>
          </div>
        )}
      </div>
    </div>
  );
}
