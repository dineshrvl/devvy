import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts';
import { Panel, PanelGroup } from '~/components/panels';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { chooseAgain, fitText, oneOf, seedOver, strings, TOO_LARGE_NOTE } from '~/state/screenSeed';
import { Button, Empty, Icon, IconButton, Segmented, Select, Switch, TextInput } from '~/components/ui';
import { Handle, PaneHead } from '~/workbench/Workbench';
import { useStore } from '~/state/store';
import { cn, copyBlob, download, downloadText, formatBytes, toCsv as rowsToCsv } from '~/lib/util';
import { CodeEditor, FileButton, readClipboard, useDebounced, usePersisted } from '~/tools/text/_kit';
import type { Parsed } from './_csv';
import { parseCsvAsync } from './_parse';
import { buildChartOption, CHART_SAMPLE, chartData, guessColumns, PALETTE, type Aggregate, type ChartConfig, type ChartType } from './_chart';

const TYPES: { value: ChartType; label: string }[] = [
  { value: 'bar', label: 'Bar' }, { value: 'line', label: 'Line' }, { value: 'area', label: 'Area' }, { value: 'scatter', label: 'Scatter' }, { value: 'pie', label: 'Pie' }, { value: 'histogram', label: 'Histogram' }];
const AGGS = [{ value: 'none', label: 'Every row as it is' }, { value: 'sum', label: 'Sum per X value' }, { value: 'mean', label: 'Average per X value' }, { value: 'median', label: 'Median per X value' },
  { value: 'count', label: 'Count per X value' }, { value: 'distinct', label: 'Distinct values per X value' }, { value: 'min', label: 'Smallest per X value' }, { value: 'max', label: 'Largest per X value' }];
const SORTS = [{ value: 'none', label: 'File order' }, { value: 'x', label: 'By X value' }, { value: 'value-desc', label: 'Largest first' }, { value: 'value', label: 'Smallest first' }];
/** Files above this size are charted without being put in the text editor. */
const EDITOR_LIMIT = 1_000_000;
const EMPTY: Parsed = { columns: [], rows: [], delimiter: ',', errors: [], ragged: [] };
const ACCEPT = '.csv,.tsv,.tab,.txt,text/csv,text/tab-separated-values,text/plain';

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return <label className={cn('block min-w-0', className)}><div className="mb-1 text-xs text-fg-muted">{label}</div>{children}</label>;
}
function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-fg">{label}<Switch checked={checked} onChange={onChange} /></label>;
}

/** The data and chart settings a saved item (or the tab this one is a copy of) holds. */
function savedStart(tabId: string) {
  const start = screenStart(tabId);
  if (!start) return undefined;
  return seedOver({
    csv: '', file: '', dropped: false, type: 'bar' as ChartType, xName: null as string | null, yNames: null as string[] | null, groupName: '', rightNames: [] as string[],
    aggregate: 'none' as Aggregate, sort: 'none' as NonNullable<ChartConfig['sort']>, limit: '', bins: '', stacked: false, percent: false, smooth: true,
    horizontal: false, labels: false, logScale: false, title: '', xTitle: '', yTitle: '',
  }, start, {
    type: oneOf(TYPES.map((t) => t.value)), xName: (v) => typeof v === 'string', yNames: strings, rightNames: strings,
    aggregate: oneOf(AGGS.map((a) => a.value)), sort: oneOf(SORTS.map((o) => o.value)),
  });
}

export default function CsvChartView({ tabId }: ToolViewProps) {
  const theme = useStore((s) => s.theme);
  const [seed] = useState(() => savedStart(tabId));
  const [csv, setCsv] = usePersisted('devvy:csv-chart:data', CHART_SAMPLE, seed?.csv);
  const [type, setType] = usePersisted<ChartType>('devvy:csv-chart:type', 'bar', seed?.type);
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  // A large file is saved by its name only; it has to be chosen again.
  const [note, setNote] = useState(seed?.file ? chooseAgain(seed.file) : seed?.dropped ? TOO_LARGE_NOTE : '');
  const [table, setTable] = useState<Parsed>(EMPTY);
  const [reading, setReading] = useState<number | null>(null);
  const [problem, setProblem] = useState('');
  const [xName, setXName] = useState<string | null>(seed?.xName ?? null);
  const [yNames, setYNames] = useState<string[] | null>(seed?.yNames ?? null);
  const [groupName, setGroupName] = useState(seed?.groupName ?? '');
  const [rightNames, setRightNames] = useState<string[]>(seed?.rightNames ?? []);
  const [aggregate, setAggregate] = useState<Aggregate>(seed?.aggregate ?? 'none');
  const [sort, setSort] = useState<NonNullable<ChartConfig['sort']>>(seed?.sort ?? 'none');
  const [limit, setLimit] = useState(seed?.limit ?? '');
  const [bins, setBins] = useState(seed?.bins ?? '');
  const [stacked, setStacked] = useState(seed?.stacked ?? false);
  const [percent, setPercent] = useState(seed?.percent ?? false);
  const [smooth, setSmooth] = useState(seed?.smooth ?? true);
  const [horizontal, setHorizontal] = useState(seed?.horizontal ?? false);
  const [labels, setLabels] = useState(seed?.labels ?? false);
  const [logScale, setLogScale] = useState(seed?.logScale ?? false);
  const [title, setTitle] = useState(seed?.title ?? '');
  const [xTitle, setXTitle] = useState(seed?.xTitle ?? '');
  const [yTitle, setYTitle] = useState(seed?.yTitle ?? '');
  // The data is saved when it is up to 256 KB of text; a file too large for the editor, by its name only.
  const savedCsv = file ? '' : fitText(csv);
  useScreenState(tabId, {
    csv: savedCsv, file: file?.name ?? '', dropped: !file && !!csv && !savedCsv, type, xName, yNames, groupName, rightNames, aggregate, sort, limit, bins,
    stacked, percent, smooth, horizontal, labels, logScale, title, xTitle, yTitle,
  });
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const job = useRef<AbortController | null>(null);

  // Text in the editor is parsed as it changes; large input goes through a background thread.
  const slow = useDebounced(csv, 200);
  useEffect(() => {
    if (file) return;
    const ac = new AbortController();
    parseCsvAsync(slow, { signal: ac.signal }).then((p) => { if (!ac.signal.aborted) { setTable(p); setProblem(''); } }).catch((e) => { if (e?.name !== 'AbortError') setProblem(e.message); });
    return () => ac.abort();
  }, [slow, file]);
  const load = async (f: File) => {
    setNote('');
    if (f.size <= EDITOR_LIMIT) { setFile(null); setCsv(await f.text()); return; }
    job.current?.abort();
    const ac = new AbortController();
    job.current = ac;
    setReading(0); setProblem('');
    try {
      const p = await parseCsvAsync(f, { signal: ac.signal, onProgress: (share) => setReading(share) });
      setFile({ name: f.name, size: f.size }); setTable(p); setXName(null); setYNames(null); setGroupName(''); setRightNames([]);
      if (p.rows.length > 2000) setAggregate((a) => (a === 'none' ? 'sum' : a));
    } catch (e) { if ((e as Error).name !== 'AbortError') setProblem((e as Error).message); }
    finally { if (job.current === ac) { job.current = null; setReading(null); } }
  };
  useEffect(() => () => job.current?.abort(), []);

  const guess = useMemo(() => guessColumns(table), [table]);
  // Keep the user's choice of columns while they still exist in the data; otherwise fall back to a guess.
  const x = xName !== null && table.columns.includes(xName) ? table.columns.indexOf(xName) : guess.x;
  const ys = yNames ? yNames.filter((n) => table.columns.includes(n)).map((n) => table.columns.indexOf(n)) : guess.ys;
  const single = type === 'pie' || type === 'histogram';
  const group = groupName && table.columns.includes(groupName) && type !== 'pie' && type !== 'histogram' ? table.columns.indexOf(groupName) : -1;
  const shownYs = single || group >= 0 ? ys.slice(0, 1) : ys;
  const ready = table.rows.length > 0 && (shownYs.length > 0 || (type !== 'scatter' && type !== 'histogram'));
  const counting = !shownYs.length && type !== 'scatter' && type !== 'histogram';
  const secondary = rightNames.map((n) => table.columns.indexOf(n)).filter((i) => shownYs.includes(i));

  const cfg: ChartConfig | null = ready ? {
    type, x, ys: shownYs, aggregate, sort, stacked, percent, smooth, horizontal, labels, logScale, title, xTitle, yTitle,
    group: group >= 0 ? group : undefined, secondary, limit: Number(limit) > 0 ? Math.floor(Number(limit)) : undefined, bins: Number(bins) > 0 ? Math.floor(Number(bins)) : undefined, dark: theme === 'dark',
  } : null;
  const cfgKey = JSON.stringify(cfg);
  const option = useMemo(() => {
    if (!cfg) return null;
    try { return buildChartOption(table, cfg); } catch { return null; }
  }, [table, cfgKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const plotted = useMemo(() => {
    if (!option) return 0;
    return (option.series as any[]).reduce((n, s) => n + (s.data as any[]).filter((d) => d !== null && d !== undefined).length, 0);
  }, [option]);

  useEffect(() => {
    if (!host.current) return;
    const c = echarts.init(host.current, undefined, { renderer: 'canvas' });
    chart.current = c;
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(host.current);
    return () => { ro.disconnect(); c.dispose(); chart.current = null; };
  }, []);
  useEffect(() => { if (chart.current) { if (option) chart.current.setOption(option, true); else chart.current.clear(); } }, [option]);

  const background = theme === 'dark' ? '#0f1013' : '#ffffff';
  const fileBase = (title || file?.name.replace(/\.[^.]+$/, '') || 'chart').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'chart';
  const png = async (): Promise<Blob | null> => {
    if (!chart.current || !option) return null;
    return (await fetch(chart.current.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: background }))).blob();
  };
  /** A vector copy, drawn again with the SVG renderer at the size on screen. */
  const svg = (): string | null => {
    if (!option || !host.current) return null;
    const c = echarts.init(null as any, undefined, { renderer: 'svg', ssr: true, width: Math.max(320, host.current.clientWidth), height: Math.max(240, host.current.clientHeight) });
    try { c.setOption({ ...option, animation: false, backgroundColor: background }); return c.renderToSVGString(); } finally { c.dispose(); }
  };
  const toggleY = (name: string) => {
    const current = shownYs.map((i) => table.columns[i]);
    if (single || group >= 0) return setYNames(current.includes(name) ? [] : [name]);
    setYNames(current.includes(name) ? current.filter((n) => n !== name) : [...current, name]);
  };
  const columnChoices = table.columns.map((c) => ({ value: c, label: c }));
  const multi = group >= 0 || shownYs.length > 1;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line bg-panel px-3 py-1.5">
        <Segmented value={type} onChange={setType} items={TYPES} />
        <span className="font-mono text-2xs text-fg-subtle">{table.rows.length.toLocaleString()} rows · {table.columns.length} columns{ready ? ` · ${plotted.toLocaleString()} points drawn` : ''}</span>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" onClick={() => { setFile(null); setCsv(CHART_SAMPLE); setXName(null); setYNames(null); setGroupName(''); }}><Icon name="FlaskConical" size={13} />Sample</Button>
          <IconButton label="Copy the chart as an image" icon="Copy" disabled={!option} onClick={async () => { const b = await png(); if (b) copyBlob(b); }} />
          <Button disabled={!cfg} onClick={() => { if (cfg) { const d = chartData(table, cfg); downloadText(rowsToCsv(d.columns, d.rows), `${fileBase}-data.csv`, 'text/csv'); } }}><Icon name="Table" size={13} />Data CSV</Button>
          <Button disabled={!option} onClick={() => { const s = svg(); if (s) downloadText(s, `${fileBase}.svg`, 'image/svg+xml'); }}><Icon name="Download" size={13} />SVG</Button>
          <Button variant="primary" disabled={!option} onClick={async () => { const b = await png(); if (b) download(b, `${fileBase}.png`); }}><Icon name="Download" size={13} />PNG</Button>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <PanelGroup direction="horizontal" autoSaveId="csv-chart">
          <Panel defaultSize={28} minSize={15}>
            <div className="flex h-full min-h-0 flex-col">
              <PaneHead title="CSV data" right={<>
                <IconButton label="Paste from clipboard" icon="ClipboardPaste" onClick={async () => { const s = await readClipboard(); if (s !== null) { setFile(null); setCsv(s); } }} />
                <FileButton accept={ACCEPT} onFile={load} />
                <IconButton label="Clear" icon="Eraser" disabled={!csv && !file} onClick={() => { setFile(null); setCsv(''); }} />
              </>} />
              <div className="min-h-0 flex-1" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); load(f); } }}>
                {reading !== null ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
                    <Icon name="LoaderCircle" size={18} className="animate-spin text-fg-subtle" />
                    <div className="text-xs text-fg-muted">Reading the file: {Math.round(reading * 100)}%</div>
                    <Button variant="ghost" onClick={() => job.current?.abort()}>Cancel</Button>
                  </div>
                ) : file ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
                    <Icon name="FileSpreadsheet" size={22} strokeWidth={1.5} className="text-fg-subtle" />
                    <div className="max-w-full truncate text-[13px] font-medium text-fg" title={file.name}>{file.name}</div>
                    <div className="font-mono text-2xs text-fg-subtle">{formatBytes(file.size)} · {table.rows.length.toLocaleString()} rows</div>
                    <div className="max-w-[240px] text-2xs leading-4 text-fg-subtle">Large files are charted straight from the file and are not shown as text. Combine rows per X value to keep the chart readable.</div>
                    <Button onClick={() => setFile(null)}>Back to the text editor</Button>
                  </div>
                ) : (
                  <Suspense fallback={null}><CodeEditor value={csv} onChange={setCsv} language="csv" wrap={false} placeholder="Paste CSV here, or drop a file. The first row holds the column names." /></Suspense>
                )}
              </div>
            </div>
          </Panel>
          <Handle />
          <Panel defaultSize={50} minSize={25}>
            <div className="flex h-full min-h-0 flex-col">
              <PaneHead title="Chart" />
              <div className="relative min-h-0 flex-1 bg-panel">
                <div ref={host} className={cn('absolute inset-2', !ready && 'invisible')} />
                {!ready && (
                  <div className="absolute inset-0">
                    {!table.rows.length ? <Empty icon="ChartLine" title="No data yet" hint={problem || note || 'Paste CSV on the left or load the sample.'}><Button className="mt-1" onClick={() => { setFile(null); setCsv(CHART_SAMPLE); }}>Load a sample</Button></Empty>
                      : <Empty icon="ChartLine" title="Pick a number column" hint={type === 'histogram' ? 'Choose the column whose values should be counted in ranges.' : 'Choose at least one column with numbers for the Y axis.'} />}
                  </div>
                )}
              </div>
            </div>
          </Panel>
          <Handle />
          <Panel defaultSize={22} minSize={14} maxSize={36}>
            <div className="flex h-full min-h-0 flex-col bg-canvas/40">
              <PaneHead title="Settings" />
              <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3 scroll-thin">
                {table.columns.length > 0 && <>
                  {type !== 'histogram' && <Field label={type === 'pie' ? 'Slices (labels)' : type === 'scatter' ? 'X axis (numbers)' : 'X axis (categories)'}>
                    <Select value={table.columns[x]} onChange={setXName} choices={columnChoices} />
                  </Field>}
                  <div>
                    <div className="mb-1 text-xs text-fg-muted">{type === 'pie' ? 'Slice size' : type === 'histogram' ? 'Values to count in ranges' : single || group >= 0 ? 'Y axis (one column)' : 'Y axis (one series per column)'}</div>
                    <div className="flex flex-wrap gap-1">
                      {table.columns.map((c, i) => {
                        const on = shownYs.includes(i), right = on && rightNames.includes(c);
                        return (
                          <span key={`${c}-${i}`} className={cn('flex h-6 max-w-full items-center rounded-md border text-xs transition-colors', on ? 'border-accent/40 bg-accent/10 text-fg' : 'border-line bg-raised text-fg-muted hover:text-fg')}>
                            <button type="button" onClick={() => toggleY(c)} aria-pressed={on} className="flex h-full min-w-0 items-center gap-1.5 px-2">
                              {on && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: PALETTE[shownYs.indexOf(i) % PALETTE.length] }} />}
                              <span className="truncate">{c}</span>
                            </button>
                            {on && shownYs.length > 1 && group < 0 && (type === 'bar' || type === 'line' || type === 'area') && (
                              <button type="button" aria-pressed={right} title="Draw against a second axis on the right, as a line" onClick={() => setRightNames(right ? rightNames.filter((n) => n !== c) : [...rightNames, c])}
                                className={cn('h-full border-l border-accent/30 px-1.5 font-mono text-2xs', right ? 'text-accent' : 'text-fg-subtle hover:text-fg')}>R</button>
                            )}
                          </span>
                        );
                      })}
                    </div>
                    {counting && <div className="mt-1 text-2xs text-fg-subtle">No Y column chosen: the chart counts the rows for each X value.</div>}
                  </div>
                  {type !== 'pie' && type !== 'histogram' && <Field label="Split into series by">
                    <Select value={group >= 0 ? table.columns[group] : '__none'} onChange={(v) => setGroupName(v === '__none' ? '' : v)} choices={[{ value: '__none', label: 'Do not split' }, ...columnChoices.filter((c) => c.value !== table.columns[x])]} />
                  </Field>}
                </>}
                {type !== 'scatter' && type !== 'histogram' && <Field label="Rows that share an X value">
                  <Select value={(type === 'pie' || group >= 0) && aggregate === 'none' ? 'sum' : aggregate} onChange={(v) => setAggregate(v as Aggregate)} choices={type === 'pie' || group >= 0 ? AGGS.slice(1) : AGGS} />
                </Field>}
                {type !== 'scatter' && type !== 'pie' && type !== 'histogram' && <Field label="Order"><Select value={sort} onChange={(v) => setSort(v as NonNullable<ChartConfig['sort']>)} choices={SORTS} /></Field>}
                {type !== 'scatter' && type !== 'histogram' && <Field label={type === 'pie' ? 'Most slices (the rest become "Other")' : 'Show only the first'}><TextInput value={limit} onChange={(e) => setLimit(e.target.value)} inputMode="numeric" placeholder={type === 'pie' ? '12' : 'All categories'} /></Field>}
                {type === 'histogram' && <Field label="Number of ranges"><TextInput value={bins} onChange={(e) => setBins(e.target.value)} inputMode="numeric" placeholder="Chosen automatically" /></Field>}
                <Field label="Title"><TextInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Optional" /></Field>
                {type !== 'pie' && <div className="grid grid-cols-2 gap-2">
                  <Field label="X axis title"><TextInput value={xTitle} onChange={(e) => setXTitle(e.target.value)} placeholder="Optional" /></Field>
                  <Field label="Y axis title"><TextInput value={yTitle} onChange={(e) => setYTitle(e.target.value)} placeholder="Optional" /></Field>
                </div>}
                {(type === 'bar' || type === 'area') && multi && <Toggle label="Stack the series" checked={stacked} onChange={setStacked} />}
                {(type === 'bar' || type === 'area') && multi && stacked && <Toggle label="Show as shares of 100%" checked={percent} onChange={setPercent} />}
                {type === 'bar' && <Toggle label="Horizontal bars" checked={horizontal} onChange={setHorizontal} />}
                {(type === 'line' || type === 'area') && <Toggle label="Smooth lines" checked={smooth} onChange={setSmooth} />}
                <Toggle label="Show values on the chart" checked={labels} onChange={setLabels} />
                {type !== 'pie' && type !== 'histogram' && <Toggle label="Logarithmic value axis" checked={logScale} onChange={setLogScale} />}
                {table.ragged.length > 0 && <div className="rounded-md border border-warn/30 bg-warn/[0.07] p-2 text-2xs text-warn">{table.ragged.length} {table.ragged.length === 1 ? 'row has' : 'rows have'} a different number of fields from the header.</div>}
                {problem && table.rows.length > 0 && <div className="rounded-md border border-danger/30 bg-danger/[0.07] p-2 text-2xs text-danger">{problem}</div>}
                <div className="text-2xs leading-4 text-fg-subtle">Cells that are not numbers are left out. PNG is saved at twice the on-screen size; SVG is a vector file for documents and print; Data CSV holds the numbers the chart shows.</div>
              </div>
            </div>
          </Panel>
        </PanelGroup>
      </div>
    </div>
  );
}
