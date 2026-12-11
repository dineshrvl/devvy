/**
 * DataFrame Studio: load CSV, TSV, Excel, JSON, JSON Lines and Parquet files into pandas DataFrames
 * (the first one is `df`), work on them in Python cells, and see each result as a table, a chart or
 * text. No-code actions write the pandas code for you (_DfActions.tsx). Export a DataFrame as CSV,
 * Excel, JSON or Parquet, and the whole session as a .py script.
 *
 * Python runs on the engine in the desktop app and VS Code, and in the browser (Pyodide) in the web
 * app; either way its heavy parts are downloaded once, on first use, after the user agrees
 * (_pyRuntime.ts).
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { chooseAgain, fitText, seedOver, strings } from '~/state/screenSeed';
import { Badge, Button, Empty, Icon, IconButton, Select } from '~/components/ui';
import { cn, copyText, download, downloadText } from '~/lib/util';
import { hostFileToFile, useLaunchFile } from '~/platform/host';
import { PaneHead } from '~/workbench/Workbench';
import { toCsv } from './_csv';
import { DfActions, type ActionId } from './_DfActions';
import { loadCode, SAMPLE_CSV, scriptOf, varName, IMPORTS } from './_dfCode';
import { exportTable } from './_grid';
import { readTableFile } from './_join';
import { AnswerView, DownloadPrompt } from './_PyBits';
import { chooseRuntime, NO_RUNTIME, RuntimeError, type Frame, type Need, type Offer, type PyAnswer, type PyRuntime } from './_pyRuntime';
import { DATA_ACCEPT, formatOf } from './_tableFile';

const DbEditor = lazy(() => import('./_DbEditor'));

interface Cell { id: string; code: string; answer?: PyAnswer; running?: boolean; ran?: string }
const KEY = 'devvy:dataframe-studio:';
const newId = () => Math.random().toString(36).slice(2, 10);
const HISTORY_MAX = 50;
const loadJson = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(KEY + k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } };
const saveJson = (k: string, v: unknown) => { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch { /* full */ } };


function editorHeight(code: string) { return Math.min(20, Math.max(3, code.split('\n').length)) * 19 + 18; }

const isCells = (v: unknown) => Array.isArray(v) && v.every((c) => c && typeof c.id === 'string' && typeof c.code === 'string');

export default function DataFrameView({ tabId }: ToolViewProps) {
  // Saved: the cells' code, the time limit and the names of the files loaded (files are chosen again; Python state is not kept).
  const [seed] = useState(() => { const st = screenStart(tabId); return st ? seedOver({ cells: [] as { id: string; code: string }[], timeout: '120', files: [] as string[] }, st, { cells: isCells, files: strings }) : undefined; });
  const [rt, setRt] = useState<PyRuntime | null | undefined>(undefined);
  const [cells, setCells] = useState<Cell[]>(() => (seed?.cells ?? loadJson<{ id: string; code: string }[]>('cells', [])).map((c) => ({ id: c.id, code: c.code })));
  const [history, setHistory] = useState<string[]>(() => loadJson<string[]>('history', []));
  const [frames, setFrames] = useState<Frame[]>([]);
  const [files, setFiles] = useState<{ name: string; varName: string; size: number }[]>([]);
  const [needs, setNeeds] = useState<Need[]>(['pandas']);
  const [offer, setOffer] = useState<{ offer: Offer; needs: Need[]; then: () => void } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [action, setAction] = useState<ActionId | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [timeout, setTimeoutS] = useState(seed?.timeout ?? '120');
  const [note, setNote] = useState(seed?.files.length ? chooseAgain(seed.files.join(', ')) : '');
  useScreenState(tabId, { cells: cells.map((c) => ({ id: c.id, code: fitText(c.code) })), timeout, files: files.length ? files.map((f) => f.name) : seed?.files ?? [] });
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const cellsRef = useRef(cells); cellsRef.current = cells;
  const rtRef = useRef<PyRuntime | null>(null);

  useEffect(() => {
    let live = true;
    chooseRuntime().then((r) => { if (live) { setRt(r); rtRef.current = r; } else r?.close(); });
    return () => { live = false; rtRef.current?.close(); };
  }, []);
  useEffect(() => { saveJson('cells', cells.map((c) => ({ id: c.id, code: c.code }))); }, [cells]);
  useEffect(() => { saveJson('history', history.slice(0, HISTORY_MAX)); }, [history]);

  const patch = (id: string, p: Partial<Cell>) => setCells((cs) => cs.map((c) => (c.id === id ? { ...c, ...p } : c)));

  /** Run `then` once what these needs download is here, asking first. */
  const ensure = useCallback(async (want: Need[], then: () => void) => {
    const r = rtRef.current;
    if (!r) return;
    try {
      const o = await r.missing(want);
      if (o) { setOffer({ offer: o, needs: want, then }); return; }
      then();
    } catch (e) { setNote((e as Error).message); }
  }, []);

  const download_ = async () => {
    if (!offer || !rt) return;
    setProgress({ done: 0, total: offer.offer.bytes });
    try {
      await rt.fetch(offer.needs, (done, total) => setProgress({ done, total }));
      const then = offer.then;
      setOffer(null); then();
    } catch (e) { setNote((e as Error).message); setOffer(null); } finally { setProgress(null); }
  };

  const runCell = useCallback(async (id: string, want: Need[] = needs) => {
    const r = rtRef.current;
    const cell = cellsRef.current.find((c) => c.id === id);
    if (!r || !cell || !cell.code.trim()) return;
    const go = async () => {
      patch(id, { running: true });
      try {
        const answer = await r.run(cell.code, { needs: want, timeout: Number(timeout) || 120, maxRows: 1000 });
        patch(id, { answer, running: false, ran: cell.code });
        if (answer.frames) setFrames(answer.frames);
        if (answer.restarted) setNote('Python was restarted, so variables are gone. Run the cells again from the top (Run all).');
        setHistory((h) => [cell.code, ...h.filter((x) => x !== cell.code)].slice(0, HISTORY_MAX));
      } catch (e) {
        if (e instanceof RuntimeError && e.status === 424 && e.addon) { patch(id, { running: false }); void ensure([...new Set([...want, e.addon as Need])], () => void runCell(id, want)); return; }
        patch(id, { running: false, answer: { ok: false, stdout: '', stderr: '', error: (e as Error).message, result: { kind: 'none' }, frames: [] } });
      }
    };
    void ensure(want, () => void go());
  }, [needs, timeout, ensure]);

  const addCell = (code = '', run = false, want?: Need[]) => {
    const id = newId();
    cellsRef.current = [...cellsRef.current, { id, code }]; // runCell reads it before the next render
    setCells((cs) => [...cs, { id, code }]);
    if (run) setTimeout(() => void runCell(id, want), 0);
    return id;
  };

  const runAll = async () => {
    for (const c of cellsRef.current) {
      // eslint-disable-next-line no-await-in-loop
      await new Promise<void>((resolve) => {
        void runCell(c.id).then(() => {
          const wait = () => (cellsRef.current.find((x) => x.id === c.id)?.running ? setTimeout(wait, 100) : resolve());
          setTimeout(wait, 50);
        });
      });
      if (cellsRef.current.find((x) => x.id === c.id)?.answer?.ok === false) break;
    }
  };

  const addFiles = useCallback(async (list: File[]) => {
    const r = rtRef.current;
    if (!r) return;
    const taken = files.map((f) => f.varName).concat(frames.map((f) => f.name));
    const lines: string[] = [];
    let want = [...needs];
    const added: typeof files = [];
    try {
      for (const f of list) {
        const fmt = formatOf(f.name);
        if (fmt === 'unknown') { setNote(`${f.name}: DataFrame Studio reads CSV, TSV, Excel, JSON, JSON Lines and Parquet files.`); continue; }
        const name = !taken.includes('df') && !added.length ? 'df' : varName(f.name, [...taken, ...added.map((a) => a.varName)]);
        if (fmt === 'parquet' && !want.includes('pyarrow')) want = [...want, 'pyarrow'];
        if (fmt === 'excel' && r.kind === 'web') {
          // Pyodide has no Excel reader: the page reads the first sheet and hands Python a CSV.
          const t = await readTableFile(f);
          const csvName = `${f.name}.csv`;
          await r.upload(new File([toCsv(t)], csvName, { type: 'text/csv' }));
          lines.push(loadCode(f.name, name, { asCsv: csvName }));
        } else {
          const stored = await r.upload(f);
          lines.push(loadCode(stored, name));
        }
        added.push({ name: f.name, varName: name, size: f.size });
      }
    } catch (e) { setNote((e as Error).message); }
    if (!added.length) return;
    setFiles((fs) => [...fs, ...added]);
    setNeeds(want);
    const first = !cellsRef.current.some((c) => c.code.includes('import pandas'));
    addCell(`${first ? `${IMPORTS}\n\n` : ''}${lines.join('\n')}\n${added[added.length - 1].varName}.head()`, true, want);
  }, [files, frames, needs]); // eslint-disable-line react-hooks/exhaustive-deps

  useLaunchFile(tabId, (f) => { void addFiles([hostFileToFile(f)]); });

  const exportFrame = async (name: string, format: 'csv' | 'xlsx' | 'json' | 'parquet') => {
    const r = rtRef.current;
    if (!r) return;
    const go = async () => {
      try {
        if (format === 'xlsx' && r.kind === 'web') {
          const json = JSON.parse(await (await r.export(name, 'json')).text()) as Record<string, unknown>[];
          const columns = json.length ? Object.keys(json[0]) : [];
          const table = { columns, rows: json.map((row) => columns.map((c) => (row[c] == null ? '' : typeof row[c] === 'object' ? JSON.stringify(row[c]) : String(row[c])))) };
          download(await exportTable('xlsx', table, Int32Array.from(table.rows.keys())), `${name}.xlsx`);
          return;
        }
        download(await r.export(name, format), `${name}.${format}`);
      } catch (e) {
        if (e instanceof RuntimeError && e.status === 424 && e.addon) { void ensure([e.addon as Need], () => void exportFrame(name, format)); return; }
        setNote((e as Error).message);
      }
    };
    if (format === 'parquet') void ensure(['pandas', 'pyarrow'], () => void go()); else void go();
  };

  const stop = async () => {
    await rtRef.current?.cancel();
    setCells((cs) => cs.map((c) => ({ ...c, running: false })));
    setFrames([]);
    setNote('Stopped. Python was restarted, so variables are gone: run the cells again (Run all).');
  };

  const running = cells.some((c) => c.running);
  const script = () => scriptOf([], cells.map((c) => c.code));
  const [exportName, setExportName] = useState('df');
  const exportChoices = (frames.length ? frames : [{ name: 'df' } as Frame]).map((f) => ({ value: f.name, label: f.name }));

  if (rt === undefined) return <div className="p-6 text-xs text-fg-muted" role="status">Looking for Python...</div>;
  if (rt === null) return <Empty icon="Sheet" title="DataFrame Studio needs Python" hint={NO_RUNTIME} />;

  return (
    <div className="flex h-full min-h-0 flex-col"
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void addFiles(Array.from(e.dataTransfer.files)); }}>
      <PaneHead title="DataFrame Studio" right={<>
        <input ref={input} type="file" multiple accept={DATA_ACCEPT} className="hidden" aria-label="Choose data files" onChange={(e) => { void addFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
        <Button onClick={() => input.current?.click()}><Icon name="FilePlus" size={13} />Add files</Button>
        <Button onClick={() => void addFiles([new File([SAMPLE_CSV], 'sales.csv', { type: 'text/csv' })])}>Sample</Button>
        <Button disabled={!frames.length} onClick={() => setAction(action ? null : 'profile')}><Icon name="Wand" size={13} />Actions</Button>
        <Button onClick={() => addCell()}><Icon name="Plus" size={13} />Cell</Button>
        <Button disabled={!cells.length || running} onClick={() => void runAll()}><Icon name="Play" size={13} />Run all</Button>
        {running && <Button onClick={() => void stop()}><Icon name="Square" size={13} />Stop</Button>}
        <IconButton label="History" icon="History" onClick={() => setShowHistory((v) => !v)} />
        <IconButton label="Export the code as a .py script" icon="FileCode" onClick={() => downloadText(script(), 'analysis.py', 'text/x-python')} />
      </>}>
        <Badge tone={rt.kind === 'engine' ? 'accent' : 'info'}>{rt.kind === 'engine' ? 'Python on this computer' : 'Python in the browser'}</Badge>
      </PaneHead>
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-56 shrink-0 flex-col gap-3 overflow-auto border-r border-line p-2 text-xs scroll-thin md:flex" aria-label="Data">
          <div>
            <div className="eyebrow mb-1">Files</div>
            {!files.length && <div className="text-fg-subtle">None yet. Add or drop files.</div>}
            {files.map((f) => <div key={f.varName} className="truncate" title={f.name}><span className="font-mono text-accent">{f.varName}</span> <span className="text-fg-muted">{f.name}</span></div>)}
          </div>
          <div>
            <div className="eyebrow mb-1">DataFrames</div>
            {!frames.length && <div className="text-fg-subtle">Run a cell to see them.</div>}
            {frames.map((f) => (
              <details key={f.name} className="mb-1">
                <summary className="cursor-pointer truncate"><span className="font-mono">{f.name}</span> <span className="text-fg-subtle">{f.rows.toLocaleString()} × {f.cols}</span></summary>
                <ul className="ml-3 mt-0.5">{f.columns.slice(0, 200).map((c) => <li key={c.name} className="flex justify-between gap-2"><button type="button" className="truncate text-left hover:text-accent" title="Copy the column name" onClick={() => copyText(c.name, 'Column name copied')}>{c.name}</button><span className="shrink-0 text-fg-subtle">{c.dtype}</span></li>)}</ul>
              </details>
            ))}
          </div>
          <div>
            <div className="eyebrow mb-1">Export</div>
            <div className="flex flex-col gap-1">
              <Select aria-label="DataFrame to export" value={exportName} onChange={setExportName} choices={exportChoices} />
              <div className="grid grid-cols-2 gap-1">
                {(['csv', 'xlsx', 'json', 'parquet'] as const).map((f) => <Button key={f} disabled={!frames.length} onClick={() => void exportFrame(exportName, f)}>{f === 'xlsx' ? 'Excel' : f.toUpperCase()}</Button>)}
              </div>
            </div>
          </div>
          <label className="flex flex-col gap-1"><span className="eyebrow">Time limit per cell</span>
            <Select aria-label="Time limit" value={timeout} onChange={setTimeoutS} choices={[['30', '30 seconds'], ['120', '2 minutes'], ['300', '5 minutes'], ['600', '10 minutes']].map(([value, label]) => ({ value, label }))} />
          </label>
        </aside>
        <main className={cn('min-h-0 flex-1 overflow-auto p-3 scroll-thin', over && 'bg-accent/5')}>
          <div className="mx-auto flex max-w-5xl flex-col gap-3">
            {offer && <DownloadPrompt offer={offer.offer} progress={progress} onDownload={() => void download_()} onCancel={progress ? undefined : () => setOffer(null)} />}
            {note && <div className="flex items-start gap-2 rounded-lg border border-line bg-raised p-2 text-xs" role="status"><span className="flex-1">{note}</span><IconButton label="Dismiss" icon="X" onClick={() => setNote('')} /></div>}
            {action && frames.length > 0 && <DfActions frames={frames} initial={action} onClose={() => setAction(null)} onCode={(code) => { addCell(code, true); setAction(null); }} />}
            {showHistory && (
              <div className="rounded-lg border border-line bg-panel p-2 text-xs" aria-label="History">
                <div className="eyebrow mb-1">History (click to add as a cell)</div>
                {!history.length && <div className="text-fg-subtle">Nothing run yet.</div>}
                {history.map((h, i) => <button key={i} type="button" onClick={() => addCell(h)} className="block w-full truncate rounded px-1 py-0.5 text-left font-mono hover:bg-hover" title={h}>{h.split('\n')[0]}</button>)}
              </div>
            )}
            {!cells.length && (
              <Empty icon="Sheet" title="Load data into a DataFrame" hint="Add or drop CSV, TSV, Excel, JSON, JSON Lines or Parquet files. The first becomes df; write pandas code in cells, or use Actions to filter, sort, group, pivot, merge and clean without writing code.">
                <div className="flex gap-2"><Button onClick={() => input.current?.click()}>Add files</Button><Button onClick={() => void addFiles([new File([SAMPLE_CSV], 'sales.csv', { type: 'text/csv' })])}>Try the sample</Button></div>
              </Empty>
            )}
            {cells.map((c, i) => (
              <section key={c.id} className="rounded-lg border border-line bg-panel" data-testid="df-cell">
                <div className="flex h-7 items-center gap-1 border-b border-line px-2 text-xs">
                  <span className="font-mono text-fg-subtle">[{c.running ? '*' : c.answer ? i + 1 : ' '}]</span>
                  {c.answer?.durationMs !== undefined && !c.running && <span className="text-fg-subtle">{c.answer.durationMs < 1000 ? `${c.answer.durationMs} ms` : `${(c.answer.durationMs / 1000).toFixed(1)} s`}</span>}
                  {c.ran !== undefined && c.ran !== c.code && <Badge tone="warn">edited</Badge>}
                  <div className="ml-auto flex items-center">
                    <IconButton label="Run (Ctrl+Enter)" icon={c.running ? 'Loader' : 'Play'} disabled={c.running} onClick={() => void runCell(c.id)} />
                    <IconButton label="Move up" icon="ArrowUp" disabled={i === 0} onClick={() => setCells((cs) => { const n = [...cs]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; })} />
                    <IconButton label="Copy code" icon="Copy" onClick={() => copyText(c.code)} />
                    <IconButton label="Delete cell" icon="Trash2" onClick={() => setCells((cs) => cs.filter((x) => x.id !== c.id))} />
                  </div>
                </div>
                <div style={{ height: editorHeight(c.code) }}>
                  <Suspense fallback={<pre className="p-2 font-mono text-[12.5px]">{c.code}</pre>}>
                    <DbEditor value={c.code} onChange={(v) => patch(c.id, { code: v })} language="python" path={`df-${c.id}`} handle={() => {}}
                      words={() => ({ tables: frames.map((f) => f.name), columns: frames.flatMap((f) => f.columns.map((col) => ({ table: f.name, name: col.name, type: col.dtype }))), schemas: [] })}
                      onRun={() => void runCell(c.id)} />
                  </Suspense>
                </div>
                {c.answer && <div className="border-t border-line p-2"><AnswerView answer={c.answer} statement={c.code} fileBase={`result-${i + 1}`} /></div>}
              </section>
            ))}
          </div>
        </main>
      </div>
    </div>
  );
}
