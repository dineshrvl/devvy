/**
 * Data Profiler: open a CSV, TSV, Excel, JSON or JSON Lines file (or paste a table) and see, for each
 * column, its type, missing share, distinct values, min, max, mean, median, standard deviation, the most
 * common values and a histogram; then the correlation of the numeric columns. Everything is computed on
 * this device, in a worker for files (_profile.worker.ts), and the report downloads as one HTML file.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { chooseAgain, fitText, seedOver, TOO_LARGE_NOTE } from '~/state/screenSeed';
import { Badge, Button, Empty, Icon } from '~/components/ui';
import { cn, copyText, downloadText, formatBytes } from '~/lib/util';
import { hostFileToFile, useLaunchFile } from '~/platform/host';
import { PaneHead } from '~/workbench/Workbench';
import { CSV_SAMPLE } from './_csv';
import { canUseWorker } from './_parse';
import { fmtNum, profileTable, type ColumnProfile, type Profile } from './_profile';
import { corrColour, profileReportHtml, statRows } from './_profileReport';
import { DATA_ACCEPT, tableFromFile, tableFromText } from './_tableFile';

export type Source = { file: File } | { text: string; name: string };

/** Profile in a worker when the page can start one, else in the page (tests, old WebViews). */
export function runProfile(src: Source, onProgress: (share: number) => void, signal: AbortSignal): Promise<Profile> {
  if (!canUseWorker()) {
    return ('file' in src ? tableFromFile(src.file) : Promise.resolve(tableFromText(src.text))).then((t) => profileTable(t, {}, onProgress));
  }
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./_profile.worker.ts', import.meta.url), { type: 'module' });
    const stop = () => { w.terminate(); signal.removeEventListener('abort', abort); };
    const abort = () => { stop(); const e = new Error('Cancelled'); e.name = 'AbortError'; reject(e); };
    signal.addEventListener('abort', abort);
    w.onerror = (e) => { stop(); reject(new Error(e.message || 'The file could not be read.')); };
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'progress') onProgress(m.share);
      else if (m.type === 'done') { stop(); resolve(m.profile); }
      else { stop(); reject(new Error(m.message)); }
    };
    w.postMessage('file' in src ? { id: 1, file: src.file } : { id: 1, text: src.text });
  });
}

function Bars({ counts, labels, colour = 'bg-accent/70' }: { counts: number[]; labels: string[]; colour?: string }) {
  const max = Math.max(1, ...counts);
  return (
    <div className="flex h-16 items-end gap-px" role="img" aria-label="Histogram">
      {counts.map((c, i) => (
        <div key={i} title={`${labels[i] ?? ''}: ${c.toLocaleString()}`} className={cn('min-w-[2px] flex-1 rounded-t-sm', colour)} style={{ height: `${Math.max(c ? 2 : 0, (c / max) * 100)}%` }} />
      ))}
    </div>
  );
}

function ColumnCard({ c }: { c: ColumnProfile }) {
  const maxTop = Math.max(1, ...c.top.map((t) => t.count));
  return (
    <section className="rounded-lg border border-line bg-panel p-3" data-testid="profile-column">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="min-w-0 truncate text-[13px] font-medium" title={c.name}>{c.name}</h3>
        <Badge>{c.type}</Badge>
        {c.missingPct > 0 && <Badge tone={c.missingPct >= 20 ? 'warn' : 'muted'}>{fmtNum(c.missingPct, 1)}% missing</Badge>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <table className="text-xs"><tbody>
          {statRows(c).map(([k, v]) => (
            <tr key={k}><th className="py-0.5 pr-3 text-left font-normal text-fg-muted">{k}</th><td className="tabular-nums">{v}</td></tr>
          ))}
        </tbody></table>
        <div className="min-w-0">
          {c.histogram && c.histogram.counts.length > 1 && <>
            <div className="eyebrow mb-1">Distribution</div>
            <Bars counts={c.histogram.counts} labels={c.histogram.labels} />
            <div className="mt-0.5 flex justify-between text-[10.5px] text-fg-subtle"><span>{c.first ?? fmtNum(c.min)}</span><span>{c.last ?? fmtNum(c.max)}</span></div>
          </>}
          {c.top.length > 0 && <>
            <div className="eyebrow mb-1 mt-2">Most common</div>
            <ul className="space-y-0.5 text-xs">
              {c.top.slice(0, 6).map((t) => (
                <li key={t.value} className="flex items-center gap-2">
                  <span className="w-28 shrink-0 truncate" title={t.value}>{t.value}</span>
                  <span className="h-2 flex-1 rounded-sm bg-hover"><span className="block h-2 rounded-sm bg-info/60" style={{ width: `${(t.count / maxTop) * 100}%` }} /></span>
                  <span className="w-12 shrink-0 text-right tabular-nums text-fg-muted">{t.count.toLocaleString()}</span>
                </li>
              ))}
            </ul>
          </>}
        </div>
      </div>
    </section>
  );
}

export default function ProfilerView({ tabId }: ToolViewProps) {
  // Saved: pasted or sample data (up to 256 KB) is profiled again; a file is saved by its name only.
  const [seed] = useState(() => { const st = screenStart(tabId); return st ? seedOver({ text: '', label: '', file: '' }, st) : undefined; });
  const [saved, setSaved] = useState<{ text: string; label: string; file: string }>(() => seed ?? { text: '', label: '', file: '' });
  useScreenState(tabId, saved);
  const [note, setNote] = useState(() => (seed?.file && !seed.text ? chooseAgain(seed.file) : seed?.label && !seed.text ? TOO_LARGE_NOTE : ''));
  const [name, setName] = useState('');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const start = useCallback(async (src: Source, label: string) => {
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setName(label); setError(''); setBusy(0); setNote('');
    if ('file' in src) setSaved({ text: '', label, file: src.file.name });
    else { const text = fitText(src.text); setSaved({ text, label, file: '' }); }
    try {
      const p = await runProfile(src, (s) => setBusy(s), ac.signal);
      if (!ac.signal.aborted) setProfile(p);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') { setError((e as Error).message); setProfile(null); }
    } finally { if (abort.current === ac) setBusy(null); }
  }, []);

  useLaunchFile(tabId, (f) => { const file = hostFileToFile(f); void start({ file }, file.name); });
  useEffect(() => {
    if (seed?.text) void start({ text: seed.text, name: 'pasted' }, seed.label || 'Pasted data');
    return () => abort.current?.abort();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const report = () => profile && downloadText(profileReportHtml(profile, `Profile of ${name || 'data'}`), `${(name || 'data').replace(/\.[^.]+$/, '')}-profile.html`, 'text/html');
  const open = (f: File) => void start({ file: f }, `${f.name} (${formatBytes(f.size)})`);

  return (
    <div className="flex h-full min-h-0 flex-col"
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) open(f); }}>
      <PaneHead title="Data Profiler" right={<>
        <input ref={input} type="file" accept={DATA_ACCEPT} className="hidden" aria-label="Choose a data file" onChange={(e) => { const f = e.target.files?.[0]; if (f) open(f); e.target.value = ''; }} />
        <Button onClick={() => input.current?.click()}><Icon name="FolderOpen" size={13} />Open</Button>
        <Button onClick={() => void start({ text: CSV_SAMPLE, name: 'sample' }, 'Sample data')}>Sample</Button>
        <Button onClick={async () => { try { const t = await navigator.clipboard.readText(); if (t.trim()) void start({ text: t, name: 'pasted' }, 'Pasted data'); } catch { setError('The clipboard could not be read. Paste is blocked in this browser.'); } }}><Icon name="ClipboardPaste" size={13} />Paste</Button>
        <Button disabled={!profile} onClick={report}><Icon name="Download" size={13} />HTML report</Button>
        <Button disabled={!profile} onClick={() => profile && copyText(JSON.stringify(profile, null, 2), 'Profile copied as JSON')}><Icon name="Copy" size={13} />JSON</Button>
      </>}>
        {name && <span className="min-w-0 truncate text-xs text-fg-muted" title={name}>{name}</span>}
      </PaneHead>
      {busy !== null && <div className="h-0.5 shrink-0 bg-hover" role="progressbar" aria-valuenow={Math.round(busy * 100)} aria-label="Profiling"><div className="h-0.5 bg-accent transition-all" style={{ width: `${Math.max(3, busy * 100)}%` }} /></div>}
      <div className={cn('min-h-0 flex-1 overflow-auto p-3 scroll-thin', over && 'bg-accent/5')}>
        {note && !profile && <div className="mb-3 rounded-lg border border-line bg-panel p-3 text-xs text-fg-muted">{note}</div>}
        {error && <div role="alert" className="mb-3 rounded-lg border border-danger/30 bg-danger/10 p-3 text-xs text-fg">{error}</div>}
        {!profile && busy === null && !error && (
          <Empty icon="ChartColumnBig" title="Profile a dataset" hint="Open or drop a CSV, TSV, Excel, JSON or JSON Lines file, or paste a table. Each column gets its type, missing values, distinct values, statistics, top values and a histogram, plus a correlation matrix for numeric columns. Nothing leaves this device.">
            <div className="flex gap-2"><Button onClick={() => input.current?.click()}>Open a file</Button><Button onClick={() => void start({ text: CSV_SAMPLE, name: 'sample' }, 'Sample data')}>Try the sample</Button></div>
          </Empty>
        )}
        {busy !== null && !profile && <div className="p-6 text-xs text-fg-muted" role="status">Profiling... {Math.round(busy * 100)}%</div>}
        {profile && (
          <div className="mx-auto flex max-w-6xl flex-col gap-3" data-testid="profile">
            <div className="flex flex-wrap gap-2 text-xs">
              {([['Rows', profile.rows], ['Columns', profile.columns.length], ['Missing cells', profile.missingCells], ['Duplicate rows', profile.duplicateRows]] as const).map(([k, v]) => (
                <div key={k} className="rounded-lg border border-line bg-panel px-3 py-2"><div className="text-fg-muted">{k}</div><div className="text-[17px] font-medium tabular-nums">{v.toLocaleString()}</div></div>
              ))}
            </div>
            <div className="grid gap-3 lg:grid-cols-2">
              {profile.columns.map((c, i) => <ColumnCard key={`${i}:${c.name}`} c={c} />)}
            </div>
            {profile.correlation.columns.length > 1 && (
              <section className="rounded-lg border border-line bg-panel p-3">
                <h3 className="mb-2 text-[13px] font-medium">Correlation of numeric columns (Pearson)</h3>
                <div className="overflow-auto scroll-thin">
                  <table className="border-collapse text-[11.5px]" aria-label="Correlation matrix">
                    <thead><tr><th />{profile.correlation.columns.map((c) => <th key={c} className="max-w-[9rem] truncate border border-line bg-raised px-2 py-1 font-medium" title={c}>{c}</th>)}</tr></thead>
                    <tbody>{profile.correlation.matrix.map((row, i) => (
                      <tr key={i}><th className="max-w-[9rem] truncate border border-line bg-raised px-2 py-1 text-left font-medium" title={profile.correlation.columns[i]}>{profile.correlation.columns[i]}</th>
                        {row.map((r, j) => <td key={j} className="border border-line px-2 py-1 text-center tabular-nums text-[#111827]" style={{ background: corrColour(r) }}>{r == null ? '' : r.toFixed(2)}</td>)}</tr>
                    ))}</tbody>
                  </table>
                </div>
                <p className="mt-2 text-[11.5px] text-fg-muted">1 means the two columns rise together, -1 that one falls as the other rises, 0 no straight-line relation. Only rows where both columns have a number count.</p>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
