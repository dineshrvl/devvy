import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Panel, PanelGroup } from '~/components/panels';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { fitText, oneOf, seedOver } from '~/state/screenSeed';
import { Button, Empty, Icon, IconButton, Select } from '~/components/ui';
import { Handle, PaneHead } from '~/workbench/Workbench';
import { copyText, download } from '~/lib/util';
import type { FileType } from '~/platform/files';
import { DocFileBar, useDebounced, useDocFile, usePersisted } from './_kit';
import { MERMAID_TEMPLATES, renderMermaid, standaloneSvg, svgBox, svgToPng, type MermaidTheme } from './_mermaid';

const CodeEditor = lazy(() => import('~/workbench/CodeEditor'));
const MMD: FileType = { description: 'Mermaid diagram', extensions: ['mmd', 'mermaid'], mime: 'text/plain' };
const TXT: FileType = { description: 'Text', extensions: ['txt', 'md'], mime: 'text/plain' };
const THEMES: { value: MermaidTheme; label: string }[] = [{ value: 'default', label: 'Default' }, { value: 'neutral', label: 'Neutral' }, { value: 'dark', label: 'Dark' }, { value: 'forest', label: 'Forest' }, { value: 'base', label: 'Base' }];
const SCALES = [{ value: '1', label: 'PNG 1x' }, { value: '2', label: 'PNG 2x' }, { value: '3', label: 'PNG 3x' }, { value: '4', label: 'PNG 4x' }];
const ENTRY: Record<string, string> = { 'flowchart-maker': 'flowchart', 'sequence-diagram': 'sequence', 'gantt-chart': 'gantt' };
const template = (id: string) => MERMAID_TEMPLATES.find((t) => t.id === id) ?? MERMAID_TEMPLATES[0];
/** A ```mermaid fence around the text is dropped, so a block copied from Markdown works as it is. */
export const unfence = (text: string): string => { const m = /^\s*```+\s*mermaid[^\n]*\n([\s\S]*?)\n?```+\s*$/.exec(text); return m ? m[1] : text; };

export default function MermaidView({ entry, tabId }: ToolViewProps) {
  // A tab opened from a saved item (or a copy of a tab) starts from its diagram and settings.
  const [seed] = useState(() => { const st = screenStart(tabId); return st ? seedOver({ code: '', theme: 'default' as MermaidTheme, scale: '2' }, st, { theme: oneOf(THEMES.map((t) => t.value)), scale: oneOf(SCALES.map((x) => x.value)) }) : undefined; });
  const [code, setCode] = usePersisted('devvy:mermaid:code', template(ENTRY[entry ?? ''] ?? 'flowchart').code, seed?.code);
  const [theme, setTheme] = usePersisted<MermaidTheme>('devvy:mermaid:theme', 'default', seed?.theme);
  const [scale, setScale] = usePersisted('devvy:mermaid:scale', '2', seed?.scale);
  useScreenState(tabId, { code: fitText(code), theme, scale });
  const [svg, setSvg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [note, setNote] = useState('');
  const slow = useDebounced(code, 300);
  const opened = useRef(!!seed);

  const doc = useDocFile({ types: [MMD, TXT], version: code, getData: () => code, onOpen: async (f) => setCode(unfence(await f.text())), suggestedName: 'diagram.mmd' });

  // A search for "sequence diagram" or "gantt chart" opens on that template, unless the saved text is the user's own work.
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    const want = ENTRY[entry ?? ''];
    if (want && MERMAID_TEMPLATES.some((t) => t.code === code) && template(want).code !== code) setCode(template(want).code);
  }, [entry, code, setCode]);

  useEffect(() => {
    let live = true;
    const src = unfence(slow);
    if (!src.trim()) { setSvg(''); setError(''); setBusy(false); return; }
    setBusy(true);
    renderMermaid(src, theme).then(
      (out) => { if (live) { setSvg(out); setError(''); setBusy(false); } },
      (e) => { if (live) { setError(String(e?.message ?? e)); setBusy(false); } },
    );
    return () => { live = false; };
  }, [slow, theme]);

  const pick = (id: string) => { const t = MERMAID_TEMPLATES.find((x) => x.id === id); if (t) void doc.detach().then((ok) => { if (ok) setCode(t.code); }); };
  const background = theme === 'dark' ? '#1f2020' : '#ffffff';
  const exportSvg = () => download(new Blob([standaloneSvg(svg)], { type: 'image/svg+xml' }), `${doc.name.replace(/\.[^.]+$/, '') || 'diagram'}.svg`);
  const exportPng = async () => {
    setNote('');
    try { download(await svgToPng(svg, Number(scale) || 2, background), `${doc.name.replace(/\.[^.]+$/, '') || 'diagram'}.png`); }
    catch (e) { setNote(String((e as Error)?.message ?? e)); }
  };
  const box = svg ? svgBox(svg) : null;
  const current = MERMAID_TEMPLATES.find((t) => t.code === code)?.id ?? '';

  return (
    <div className="flex h-full min-h-0 flex-col" onKeyDown={doc.onKeyDown}>
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line bg-panel px-3 py-1.5">
        <DocFileBar doc={doc} />
        <span className="h-4 w-px bg-line" />
        <label className="flex items-center gap-1.5 text-xs text-fg-muted">Template
          <select aria-label="Template" value={current} onChange={(e) => pick(e.target.value)} className="h-7 rounded-md border border-line bg-raised px-1.5 text-xs text-fg hover:border-line-strong">
            {!current && <option value="">Your own diagram</option>}
            {MERMAID_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-xs text-fg-muted">Theme<Select value={theme} onChange={(v) => setTheme(v as MermaidTheme)} choices={THEMES} className="w-[104px]" /></label>
        <div className="ml-auto flex items-center gap-1">
          <Button onClick={() => copyText(standaloneSvg(svg), 'SVG copied')} disabled={!svg}><Icon name="Copy" size={13} />Copy SVG</Button>
          <Button onClick={exportSvg} disabled={!svg}><Icon name="Download" size={13} />Export SVG</Button>
          <Select value={scale} onChange={setScale} choices={SCALES} className="w-[92px]" />
          <Button variant="primary" onClick={exportPng} disabled={!svg}><Icon name="ImageDown" size={13} />Export PNG</Button>
        </div>
      </div>
      {note && <div role="alert" className="shrink-0 border-b border-line bg-warn/[0.07] px-3 py-1.5 text-xs text-fg-muted">{note}</div>}
      <div className="min-h-0 flex-1">
        <PanelGroup direction="horizontal" autoSaveId="mermaid-studio">
          <Panel defaultSize={40} minSize={20}>
            <div className="flex h-full min-h-0 flex-col">
              <PaneHead title="Mermaid text" right={<IconButton label="Copy the text" icon="Copy" disabled={!code} onClick={() => copyText(code, 'Text copied')} />} />
              <div className="min-h-0 flex-1">
                <Suspense fallback={null}><CodeEditor value={code} onChange={setCode} language="markdown" wrap={false} placeholder="flowchart TD&#10;  A --> B" /></Suspense>
              </div>
              {error && (
                <div role="alert" className="max-h-40 shrink-0 overflow-auto border-t border-danger/30 bg-danger/[0.07] px-3 py-2 scroll-thin">
                  <div className="text-xs font-medium text-danger">The diagram text has a mistake{svg ? '. The last good drawing is still shown.' : '.'}</div>
                  <pre className="m-0 mt-1 whitespace-pre-wrap font-mono text-2xs text-fg-muted">{error}</pre>
                </div>
              )}
            </div>
          </Panel>
          <Handle />
          <Panel defaultSize={60} minSize={20}>
            <div className="flex h-full min-h-0 flex-col">
              <PaneHead title="Diagram" right={<>
                {box && <span className="mr-1 font-mono text-2xs text-fg-subtle">{box.width} x {box.height} px</span>}
                <IconButton label="Zoom out" icon="ZoomOut" disabled={!svg || zoom <= 0.25} onClick={() => setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)))} />
                <button type="button" title="Reset zoom" onClick={() => setZoom(1)} className="w-10 text-center font-mono text-2xs text-fg-muted hover:text-fg">{Math.round(zoom * 100)}%</button>
                <IconButton label="Zoom in" icon="ZoomIn" disabled={!svg || zoom >= 4} onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))} />
              </>} />
              <div className="min-h-0 flex-1 overflow-auto scroll-thin" style={{ background }} data-testid="mermaid-preview">
                {svg ? <div className="p-4" style={{ width: box ? box.width * zoom + 32 : undefined, minWidth: '100%', opacity: error || busy ? 0.6 : 1 }}>
                  <div style={{ width: box ? box.width * zoom : undefined, margin: '0 auto' }} dangerouslySetInnerHTML={{ __html: svg }} />
                </div>
                  : busy ? <Empty icon="LoaderCircle" title="Drawing the diagram" hint="The Mermaid library is loaded the first time." />
                  : <Empty icon="Workflow" title={error ? 'Nothing to draw yet' : 'Type a diagram on the left'} hint={error ? 'Fix the mistake shown under the editor.' : 'Or choose a template above.'} />}
              </div>
            </div>
          </Panel>
        </PanelGroup>
      </div>
    </div>
  );
}
