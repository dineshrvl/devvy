import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { chooseAgain, fitText, seedOver } from '~/state/screenSeed';
import { Badge, Button, Empty, Icon, IconButton, Select, Switch, TextInput } from '~/components/ui';
import { cn, copyText, download, formatBytes } from '~/lib/util';
import { DocFileBar, readClipboard, useDebounced, useDocFile, usePersisted } from '~/tools/text/_kit';
import { FILE_TYPES } from '~/platform/files';
import { columnStats, CSV_SAMPLE, delimiterName, looksBinary, NOT_TEXT, toCsv, type ColumnType, type Table } from './_csv';
import { parseCsvAsync } from './_parse';
import {
  applyOp, columnMap, computeView, countMatches, detectTypes, EXPORTS, exportTable, filterOps, filterReady, findNext, freshName, isStructural, needsValue,
  replaceChanges, serializeTable, toggleSort, type ColumnFilter, type ColumnInfo, type ExportFormat, type ExportOptions, type FilterOp, type FindOptions, type Op, type SortKey,
} from './_grid';

const ROW_H = 26, HEAD_H = 30, GUTTER = 60, OVERSCAN = 8, MAX_UNDO = 200;
// Browsers stop laying out elements taller than a few million pixels, so very long files scroll on a compressed scale.
const MAX_SCROLL = 8_000_000;
/** Tables up to this many cells are kept between visits; larger ones stay in memory only. */
const SAVE_CELLS = 20_000;
/** Above this many rows, filters and sorts show a "working" state before they run, and statistics wait to be asked for. */
const BIG = 150_000;
const DOC_TYPES = [FILE_TYPES.csv, FILE_TYPES.tsv];
const fmtNum = (n: number | null, d = 4) => (n === null || !isFinite(n) ? '-' : n.toLocaleString('en-US', { maximumFractionDigits: d }));
const TYPE_ICON: Record<ColumnType, string> = { text: 'Type', integer: 'Hash', number: 'Hash', date: 'Calendar', boolean: 'ToggleLeft', empty: 'Minus', mixed: 'Shapes' };
const TYPE_CHOICES = [{ value: 'auto', label: 'Detect' }, { value: 'text', label: 'Text' }, { value: 'integer', label: 'Whole number' }, { value: 'number', label: 'Number' }, { value: 'date', label: 'Date' }, { value: 'boolean', label: 'True / false' }];
const isAbort = (e: unknown) => (e as Error)?.name === 'AbortError';

interface Meta { name: string; size: number; delimiter: string; ragged: number; firstRagged: number; errors: number }
interface Cell { pos: number; col: number }

const isFilters = (v: unknown) => Array.isArray(v) && v.every((f) => f && Number.isInteger(f.col) && f.col >= 0 && typeof f.op === 'string');
const isSort = (v: unknown) => Array.isArray(v) && v.every((s) => s && Number.isInteger(s.col) && s.col >= 0 && typeof s.desc === 'boolean');
const isOverrides = (v: unknown) => Array.isArray(v) && v.every((o) => o === null || TYPE_CHOICES.some((c) => c.value === o && o !== 'auto'));
/** The table and view a saved item (or the tab this one is a copy of) holds. */
function savedStart(tabId: string) {
  const start = screenStart(tabId);
  if (!start) return undefined;
  return seedOver({ data: '', name: '', header: true, query: '', filters: [] as ColumnFilter[], sort: [] as SortKey[], overrides: [] as (ColumnType | null)[] }, start,
    { filters: isFilters, sort: isSort, overrides: isOverrides });
}

export default function CsvStudioView({ tabId }: ToolViewProps) {
  const [seed] = useState(() => savedStart(tabId));
  /** True until the saved table has been opened again: until then the tab keeps what it started from. */
  const restoring = useRef(!!seed?.data.trim());
  const table = useRef<Table>({ columns: [], rows: [] });
  const undo = useRef<Op[]>([]), redo = useRef<Op[]>([]);
  const abort = useRef<AbortController | null>(null);
  const [saved, setSaved] = usePersisted('devvy:csv-studio:data', '');
  const [savedName, setSavedName] = usePersisted('devvy:csv-studio:name', '');
  const [header, setHeader] = usePersisted('devvy:csv-studio:header', true, seed?.header);
  const [loaded, setLoaded] = useState(false);
  const [meta, setMeta] = useState<Meta>({ name: '', size: 0, delimiter: ',', ragged: 0, firstRagged: 0, errors: 0 });
  const [loading, setLoading] = useState<{ progress: number; rows: number } | null>(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [dataV, setDataV] = useState(0); // any change to the table
  const [viewV, setViewV] = useState(0); // changes that need the shown rows worked out again
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<ColumnFilter[]>([]);
  const [sort, setSort] = useState<SortKey[]>([]);
  const [overrides, setOverrides] = useState<(ColumnType | undefined)[]>([]);
  const [order, setOrder] = useState<Int32Array>(() => new Int32Array(0));
  const [busy, setBusy] = useState(false);
  const [viewError, setViewError] = useState('');
  const [picked, setPicked] = useState<number | null>(null);
  const [sel, setSel] = useState<Cell | null>(null);
  const [edit, setEdit] = useState<(Cell & { value: string }) | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [dragCol, setDragCol] = useState<number | null>(null);
  const [finding, setFinding] = useState(false);
  const [find, setFind] = useState<FindOptions & { replacement: string; scope: 'all' | 'column' }>({ query: '', replacement: '', scope: 'all' });
  const [note, setNote] = useState('');
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState<number | null>(null);
  const [sqlName, setSqlName] = useState('');
  const [dialect, setDialect] = usePersisted<NonNullable<ExportOptions['dialect']>>('devvy:csv-studio:dialect', 'standard');
  const [statsFor, setStatsFor] = useState(-1);
  // Saved: the table as CSV when it is up to 20,000 cells and 256 KB (else the file name only), and the view on it.
  const savedData = useMemo(() => {
    const tb = table.current;
    return loaded && tb.rows.length * tb.columns.length <= SAVE_CELLS ? fitText(toCsv(tb, { header })) : '';
  }, [loaded, dataV, header]); // eslint-disable-line react-hooks/exhaustive-deps
  useScreenState(tabId, restoring.current && seed ? seed : {
    data: savedData, name: loaded ? meta.name : '', header, query, filters, sort, overrides: overrides.map((o) => o ?? null),
  });

  const t = table.current;
  const base = (meta.name || 'data').replace(/\.[^.]+$/, '');

  // ---------- opening ----------
  // `strict` (opening a file through the file bar) throws on failure, so the file is not attached and the present
  // table is not saved over a file that could not be read.
  const open = useCallback(async (source: File | string, name: string, withHeader = header, strict = false) => {
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setError(''); setLoading({ progress: 0, rows: 0 });
    try {
      if (typeof source !== 'string' && looksBinary(new Uint8Array(await source.slice(0, 1024).arrayBuffer()))) {
        if (strict) throw new Error(NOT_TEXT);
        setError(NOT_TEXT); return;
      }
      const p = await parseCsvAsync(source, { header: withHeader, signal: ac.signal, onProgress: (progress, rows) => setLoading({ progress, rows }) });
      if (ac.signal.aborted) { if (strict) throw new Error('Opening was cancelled.'); return; }
      if (!p.columns.length) { setLoading(null); if (strict) throw new Error('That file has no rows.'); setError('That file has no rows.'); return; }
      table.current = { columns: p.columns, rows: p.rows };
      undo.current = []; redo.current = [];
      setMeta({ name, size: typeof source === 'string' ? source.length : source.size, delimiter: p.delimiter, ragged: p.ragged.length, firstRagged: p.ragged[0]?.row ?? 0, errors: p.errors.length });
      setQuery(''); setFilters([]); setSort([]); setOverrides([]); setPicked(null); setSel(null); setEdit(null); setNote(''); setStatsFor(-1);
      setSavedName(name); setLoaded(true); setViewV((v) => v + 1); setDataV((v) => v + 1);
    } catch (e) {
      if (strict) throw isAbort(e) ? new Error('Opening was cancelled.') : e;
      if (!isAbort(e)) setError((e as Error).message || 'The file could not be read.');
    } finally {
      if (abort.current === ac) { setLoading(null); abort.current = null; }
    }
  }, [header, setSavedName]);
  const docName = useRef('');
  // The real file behind the table: Open, Save in place (in the file's own separator) and Save As.
  const doc = useDocFile({
    types: DOC_TYPES, version: dataV, suggestedName: meta.name || 'untitled.csv',
    // Written in the file's own separator; a file named .tsv is always tab separated.
    getData: () => serializeTable(table.current, /\.(tsv|tab)$/i.test(docName.current || meta.name) ? '\t' : meta.delimiter || ',', header),
    onOpen: (file) => open(file, file.name, header, true),
  });
  docName.current = doc.ref?.name ?? '';
  // Tables that do not come from a file (sample, pasted text, the restored last table) start clean and unattached.
  const cleanNext = useRef(false);
  useEffect(() => { if (cleanNext.current) { cleanNext.current = false; doc.markSaved(); } }, [dataV]); // eslint-disable-line react-hooks/exhaustive-deps
  const openText = async (text: string, name: string) => { if (!(await doc.detach())) return; await open(text, name); cleanNext.current = true; setDataV((v) => v + 1); };
  // Bring back the saved table (a tab opened from a saved item), or else the last small table on this device.
  useEffect(() => {
    if (seed) {
      if (seed.data.trim()) {
        void openText(seed.data, seed.name || 'data.csv').then(() => {
          restoring.current = false;
          setQuery(seed.query); setFilters(seed.filters); setSort(seed.sort); setOverrides(seed.overrides.map((o) => o ?? undefined));
        });
      } else if (seed.name) setError(chooseAgain(seed.name));
    } else if (saved.trim()) openText(saved, savedName || 'data.csv');
    return () => abort.current?.abort();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const close = async () => { if (!(await doc.detach())) return; abort.current?.abort(); table.current = { columns: [], rows: [] }; undo.current = []; redo.current = []; setLoaded(false); setSaved(''); setSavedName(''); setDraft(''); setOrder(new Int32Array(0)); };

  // ---------- types, filters, sort ----------
  const infos: ColumnInfo[] = useMemo(() => detectTypes(table.current).map((info, i) => (overrides[i] ? { ...info, type: overrides[i]! } : info)), [viewV, overrides]); // eslint-disable-line react-hooks/exhaustive-deps
  const slowQuery = useDebounced(query, 220);
  const slowFilters = useDebounced(filters, 220);
  useEffect(() => {
    if (!loaded) return;
    const go = () => {
      try { setOrder(computeView(table.current, { query: slowQuery, filters: slowFilters, sort, infos })); setViewError(''); }
      catch (e) { setViewError((e as Error).message); }
      setBusy(false);
    };
    if (table.current.rows.length < BIG) { go(); return; }
    setBusy(true);
    const id = setTimeout(go, 30); // let the "working" state paint first
    return () => clearTimeout(id);
  }, [loaded, viewV, slowQuery, slowFilters, sort, infos]);
  const activeFilters = filters.filter(filterReady);
  const filtered = loaded && order.length !== t.rows.length;

  // ---------- edits ----------
  const run = useCallback((op: Op, from: 'new' | 'undo' | 'redo' = 'new') => {
    const inverse = applyOp(table.current, op);
    if (from === 'undo') redo.current.push(inverse);
    else { undo.current.push(inverse); if (from === 'new') redo.current = []; if (undo.current.length > MAX_UNDO) undo.current.shift(); }
    if (op.kind === 'insert-col' || op.kind === 'delete-col' || op.kind === 'move-col') {
      const map = columnMap(op);
      setFilters((fs) => fs.map((f) => ({ ...f, col: map(f.col) })).filter((f) => f.col >= 0));
      setSort((ss) => ss.map((s) => ({ ...s, col: map(s.col) })).filter((s) => s.col >= 0));
      setOverrides((o) => { const next: (ColumnType | undefined)[] = []; o.forEach((ty, i) => { const j = map(i); if (ty && j >= 0) next[j] = ty; }); return next; });
      setPicked((p) => (p === null ? null : map(p) < 0 ? null : map(p)));
      setSel((s) => (s && map(s.col) >= 0 ? { ...s, col: map(s.col) } : null));
    }
    if (op.kind === 'insert-rows' || op.kind === 'delete-rows' || op.kind === 'restore-rows') setSel(null);
    setEdit(null);
    setDataV((v) => v + 1);
    if (isStructural(op)) setViewV((v) => v + 1);
  }, []);
  const stepBack = useCallback(() => { const op = undo.current.pop(); if (op) run(op, 'undo'); }, [run]);
  const stepForward = useCallback(() => { const op = redo.current.pop(); if (op) run(op, 'redo'); }, [run]);

  const toggleHeader = (on: boolean) => {
    setHeader(on);
    if (!loaded) return;
    const tb = table.current;
    if (on) { const first = tb.rows.shift() ?? []; tb.columns = tb.columns.map((_, i) => (first[i] ?? '').trim() || `Column ${i + 1}`); }
    else { tb.rows.unshift([...tb.columns]); tb.columns = tb.columns.map((_, i) => `Column ${i + 1}`); }
    undo.current = []; redo.current = [];
    setSel(null); setEdit(null); setDataV((v) => v + 1); setViewV((v) => v + 1);
  };

  // Keep small tables between visits.
  useEffect(() => {
    if (!loaded) return;
    const id = setTimeout(() => {
      const tb = table.current;
      setSaved(tb.rows.length * tb.columns.length <= SAVE_CELLS ? toCsv(tb, { header }) : '');
    }, 600);
    return () => clearTimeout(id);
  }, [loaded, dataV, header, setSaved]);

  // ---------- layout: only the rows and columns in view are in the page ----------
  const widths = useMemo(() => {
    const sample = table.current.rows.slice(0, 300);
    return table.current.columns.map((c, i) => Math.round(Math.min(340, Math.max(84, Math.max(c.length + 7, ...sample.map((r) => (r[i] ?? '').length)) * 7.3 + 22))));
  }, [viewV, dataV === 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const lefts = useMemo(() => { const out = [0]; for (const w of widths) out.push(out[out.length - 1] + w); return out; }, [widths]);
  const totalW = GUTTER + lefts[lefts.length - 1];
  const scroller = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState({ top: 0, left: 0 });
  const [viewport, setViewport] = useState({ w: 1200, h: 600 });
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => setViewport({ w: el.clientWidth || 1200, h: el.clientHeight || 600 });
    const ro = new ResizeObserver(measure);
    ro.observe(el); measure();
    return () => ro.disconnect();
  }, [loaded]);
  useEffect(() => { if (scroller.current) scroller.current.scrollTop = 0; setScroll((s) => ({ ...s, top: 0 })); }, [slowQuery, slowFilters, sort, loaded]);

  const fullH = order.length * ROW_H;
  const bodyH = Math.min(fullH, MAX_SCROLL);
  const visibleH = Math.max(0, viewport.h - HEAD_H);
  const scale = fullH > MAX_SCROLL && bodyH > visibleH ? (fullH - visibleH) / (bodyH - visibleH) : 1;
  const offset = scroll.top * scale;
  const first = Math.max(0, Math.floor(offset / ROW_H) - OVERSCAN);
  const last = Math.min(order.length, Math.ceil((offset + visibleH) / ROW_H) + OVERSCAN);
  const shift = scroll.top - offset; // moves real row positions into the compressed scroll range
  let c0 = 0;
  while (c0 < widths.length - 1 && lefts[c0 + 1] < scroll.left - 200) c0++;
  let c1 = c0;
  while (c1 < widths.length && lefts[c1] < scroll.left + viewport.w + 200) c1++;
  const cols: number[] = [];
  for (let j = c0; j < c1; j++) cols.push(j);

  const reveal = useCallback((cell: Cell) => {
    const el = scroller.current;
    if (!el) return;
    const top = (cell.pos * ROW_H) / scale, h = el.clientHeight - HEAD_H;
    if (top < el.scrollTop) el.scrollTop = top; else if (top + ROW_H > el.scrollTop + h) el.scrollTop = top + ROW_H - h;
    const left = lefts[cell.col], right = lefts[cell.col + 1];
    if (left < el.scrollLeft) el.scrollLeft = left; else if (right + GUTTER > el.scrollLeft + el.clientWidth) el.scrollLeft = right + GUTTER - el.clientWidth;
  }, [lefts, scale]);
  const select = useCallback((cell: Cell | null) => { setSel(cell); if (cell) { setPicked(cell.col); reveal(cell); } }, [reveal]);

  const cellAt = (cell: Cell) => t.rows[order[cell.pos]]?.[cell.col] ?? '';
  const commit = (next?: Cell | null) => {
    if (edit) {
      const row = order[edit.pos];
      if (row !== undefined && (t.rows[row][edit.col] ?? '') !== edit.value) run({ kind: 'cells', changes: [[row, edit.col, edit.value]] });
      setEdit(null);
    }
    if (next) select(next);
    scroller.current?.focus({ preventScroll: true });
  };
  const move = (dr: number, dc: number): Cell | null => {
    if (!sel) return order.length && t.columns.length ? { pos: 0, col: 0 } : null;
    return { pos: Math.max(0, Math.min(order.length - 1, sel.pos + dr)), col: Math.max(0, Math.min(t.columns.length - 1, sel.col + dc)) };
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (edit) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) stepForward(); else stepBack(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); stepForward(); return; }
    if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); setFinding(true); return; }
    if (mod && e.key.toLowerCase() === 'c' && sel) { e.preventDefault(); copyText(cellAt(sel), 'Cell copied'); return; }
    if (mod || e.altKey) return;
    const page = Math.max(1, Math.floor(visibleH / ROW_H) - 1);
    const go = (c: Cell | null) => { e.preventDefault(); select(c); };
    switch (e.key) {
      case 'ArrowDown': return go(move(1, 0));
      case 'ArrowUp': return go(move(-1, 0));
      case 'ArrowLeft': return go(move(0, -1));
      case 'ArrowRight': return go(move(0, 1));
      case 'Tab': return go(move(0, e.shiftKey ? -1 : 1));
      case 'PageDown': return go(move(page, 0));
      case 'PageUp': return go(move(-page, 0));
      case 'Home': return go(sel ? { pos: sel.pos, col: 0 } : move(0, 0));
      case 'End': return go(sel ? { pos: sel.pos, col: t.columns.length - 1 } : move(0, 0));
      case 'Enter': case 'F2': if (sel) { e.preventDefault(); setEdit({ ...sel, value: cellAt(sel) }); } return;
      case 'Delete': case 'Backspace': if (sel && cellAt(sel) !== '') { e.preventDefault(); run({ kind: 'cells', changes: [[order[sel.pos], sel.col, '']] }); } return;
      case 'Escape': setSel(null); return;
      default: if (sel && e.key.length === 1) { e.preventDefault(); setEdit({ ...sel, value: e.key }); }
    }
  };

  // ---------- rows and columns ----------
  const addRow = () => {
    const at = sel ? order[sel.pos] + 1 : t.rows.length;
    run({ kind: 'insert-rows', at, rows: [t.columns.map(() => '')] });
    setNote(filtered || sort.length ? 'Row added. Clear the filters and sort to see it in file order.' : '');
  };
  const deleteRows = (indices: number[]) => { if (indices.length) run({ kind: 'delete-rows', indices }); };
  const setFilter = (col: number, patch: Partial<ColumnFilter> | null) => setFilters((fs) => {
    const rest = fs.filter((f) => f.col !== col);
    if (!patch) return rest;
    const cur = fs.find((f) => f.col === col) ?? { col, op: filterOps(infos[col]?.type ?? 'text')[0].value };
    return [...rest, { ...cur, ...patch }];
  });

  // ---------- find and replace ----------
  const findOpts: FindOptions = { query: find.query, regex: find.regex, caseSensitive: find.caseSensitive, wholeCell: find.wholeCell, cols: find.scope === 'column' && picked !== null ? [picked] : undefined };
  const slowFind = useDebounced(find.query, 250);
  const matches = useMemo(() => {
    if (!finding || !slowFind || order.length * t.columns.length > 3_000_000) return null;
    try { return countMatches(t, order, { ...findOpts, query: slowFind }); } catch { return null; }
  }, [finding, slowFind, find.regex, find.caseSensitive, find.wholeCell, find.scope, picked, order, dataV]); // eslint-disable-line react-hooks/exhaustive-deps
  const step = (back = false) => {
    try {
      const hit = findNext(t, order, findOpts, sel, back);
      setNote(hit ? '' : 'Nothing matches.');
      if (hit) select(hit);
      return hit;
    } catch (e) { setNote((e as Error).message); return null; }
  };
  const replaceOne = () => {
    try {
      if (sel) {
        const changes = replaceChanges(t, [order[sel.pos]], { ...findOpts, cols: [sel.col] }, find.replacement);
        if (changes.length) run({ kind: 'cells', changes });
      }
      const hit = findNext(t, order, findOpts, sel);
      if (hit) select(hit); else setNote('Nothing more to replace.');
    } catch (e) { setNote((e as Error).message); }
  };
  const replaceEvery = () => {
    try {
      const changes = replaceChanges(t, order, findOpts, find.replacement);
      if (changes.length) run({ kind: 'cells', changes });
      setNote(changes.length ? `${changes.length.toLocaleString()} ${changes.length === 1 ? 'cell' : 'cells'} changed. Undo brings them back.` : 'Nothing matches.');
    } catch (e) { setNote((e as Error).message); }
  };

  // ---------- export ----------
  const save = async (format: ExportFormat) => {
    setExportOpen(false); setExporting(0);
    const ac = new AbortController();
    abort.current = ac;
    try {
      const blob = await exportTable(format, t, order, { infos, tableName: sqlName.trim() || base.replace(/[^\p{L}\p{N}_]+/gu, '_') || 'data', dialect, signal: ac.signal, onProgress: setExporting });
      download(blob, `${base}${filtered || sort.length ? '-view' : ''}.${EXPORTS[format].ext}`);
    } catch (e) { if (!isAbort(e)) setNote((e as Error).message); }
    finally { setExporting(null); if (abort.current === ac) abort.current = null; }
  };

  // ---------- column statistics ----------
  const autoStats = order.length <= BIG;
  const stats = useMemo(() => {
    if (!loaded || picked === null || picked >= t.columns.length || (!autoStats && statsFor !== picked)) return null;
    // While values of this column are being ticked, count over the rows the other filters leave, so the unticked values stay in the list.
    const own = slowFilters.find((f) => f.col === picked && f.op === 'in');
    let shown: ArrayLike<number> = order;
    if (own) { try { shown = computeView(t, { query: slowQuery, filters: slowFilters.filter((f) => f !== own), infos }); } catch { /* keep the shown rows */ } }
    const rows: string[][] = new Array(shown.length);
    for (let k = 0; k < shown.length; k++) rows[k] = t.rows[shown[k]];
    return columnStats({ columns: t.columns, rows }, picked);
  }, [loaded, picked, order, dataV, autoStats, statsFor]); // eslint-disable-line react-hooks/exhaustive-deps

  const drop = {
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragOver(true); } },
    onDragLeave: () => setDragOver(false),
    onDrop: (e: React.DragEvent) => { const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); setDragOver(false); void doc.adopt(f); } },
  };

  if (loading) {
    return (
      <div className="flex h-full min-h-0 flex-col items-center justify-center gap-3 p-6">
        <Icon name="LoaderCircle" size={22} className="animate-spin text-fg-subtle" />
        <div className="text-[13px] font-medium text-fg">Reading the file</div>
        <div className="h-1.5 w-64 overflow-hidden rounded-full bg-raised"><div className="h-full bg-accent transition-[width]" style={{ width: `${Math.round(loading.progress * 100)}%` }} /></div>
        <div className="font-mono text-2xs text-fg-subtle">{loading.rows ? `${loading.rows.toLocaleString()} rows · ` : ''}{Math.round(loading.progress * 100)}%</div>
        <Button variant="ghost" onClick={() => { abort.current?.abort(); setLoading(null); }}>Cancel</Button>
      </div>
    );
  }

  if (!loaded) {
    return (
      <div className={cn('flex h-full min-h-0 flex-col', dragOver && 'bg-accent/[0.04]')} {...drop} onKeyDown={(e) => { if (e.key.toLowerCase() !== 's') doc.onKeyDown(e); }}>
        <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line bg-panel px-3">
          <span className="eyebrow">Open a CSV file</span>
          <div className="ml-auto flex items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-fg-muted"><Switch checked={header} onChange={setHeader} />First row holds column names</label>
            <Button variant="ghost" onClick={() => openText(CSV_SAMPLE, 'sample.csv')}><Icon name="FlaskConical" size={13} />Sample</Button>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
          {error && <div className="rounded-md border border-danger/30 bg-danger/[0.07] p-2 text-xs text-danger">{error}</div>}
          <button type="button" onClick={() => void doc.open()} className={cn('flex shrink-0 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-6 text-center transition-colors', dragOver ? 'border-accent bg-accent/[0.06]' : 'border-line-strong hover:border-accent/60')}>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-raised text-fg-subtle"><Icon name="FileSpreadsheet" size={18} strokeWidth={1.5} /></div>
            <div className="text-[13px] font-medium text-fg">Drop a CSV or TSV file here, or click to choose one</div>
            <div className="max-w-md text-xs text-fg-subtle">The file is read on this device in a background thread, so files of 100 MB and millions of rows open without freezing the page. The separator and UTF-8 or UTF-16 encoding are detected. {doc.support === 'in-place' ? 'Save writes your edits back to the same file.' : 'This browser cannot write files in place, so Save downloads a copy.'}</div>
          </button>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-line">
            <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line bg-panel px-3">
              <span className="eyebrow">Or paste CSV text</span>
              <div className="ml-auto flex items-center gap-1">
                <IconButton label="Paste from clipboard" icon="ClipboardPaste" onClick={async () => { const s = await readClipboard(); if (s !== null) setDraft(s); }} />
              </div>
            </div>
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} aria-label="CSV text"
              placeholder={'name,city,score\nAda,London,92\nLinus,Helsinki,88'}
              className="min-h-0 flex-1 resize-none bg-panel p-3 font-mono text-xs leading-5 text-fg placeholder:text-fg-subtle focus:outline-none scroll-thin" />
            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line bg-panel px-3 py-1.5">
              <Button variant="primary" disabled={!draft.trim()} onClick={() => openText(draft, 'pasted.csv')}><Icon name="Table" size={13} />Open as a table</Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const info = picked !== null ? infos[picked] : undefined;
  const filter = picked !== null ? filters.find((f) => f.col === picked) : undefined;
  const ops = filterOps(info?.type ?? 'text');
  const sortAt = (i: number) => sort.findIndex((s) => s.col === i);
  const chip = 'flex h-6 items-center gap-1 rounded-md border border-line bg-raised pl-2 pr-1 text-xs text-fg';
  const toggle = (on: boolean | undefined) => cn('flex h-7 items-center rounded-md border px-2 font-mono text-xs transition-colors', on ? 'border-accent/50 bg-accent/10 text-fg' : 'border-line bg-raised text-fg-muted hover:text-fg');

  return (
    <div className="flex h-full min-h-0 flex-col" {...drop} onKeyDown={doc.onKeyDown}>
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-line bg-panel px-3 py-1.5">
        <DocFileBar doc={doc} />
        <div className="relative w-56 max-w-full">
          <Icon name="Search" size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-fg-subtle" />
          <TextInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search every column" className="pl-7 pr-7" aria-label="Search rows" />
          {query && <button type="button" aria-label="Clear the search" onClick={() => setQuery('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-fg-subtle hover:text-fg"><Icon name="X" size={12} /></button>}
        </div>
        <span className="font-mono text-2xs text-fg-subtle">
          {filtered ? `${order.length.toLocaleString()} of ${t.rows.length.toLocaleString()} rows` : `${t.rows.length.toLocaleString()} rows`} · {t.columns.length} columns · {delimiterName(meta.delimiter)} separated · {formatBytes(meta.size)}
        </span>
        {meta.ragged > 0 && <span title={`First at row ${meta.firstRagged}. Short rows are padded with empty cells.`}><Badge tone="warn">{meta.ragged.toLocaleString()} uneven {meta.ragged === 1 ? 'row' : 'rows'}</Badge></span>}
        {(busy || exporting !== null) && <span className="flex items-center gap-1 text-2xs text-fg-subtle"><Icon name="LoaderCircle" size={13} className="animate-spin" />{exporting !== null ? `Writing ${Math.round(exporting * 100)}%` : 'Working'}</span>}
        <div className="ml-auto flex items-center gap-1">
          <IconButton label="Undo (Ctrl+Z)" icon="Undo2" disabled={!undo.current.length} onClick={stepBack} />
          <IconButton label="Redo (Ctrl+Shift+Z)" icon="Redo2" disabled={!redo.current.length} onClick={stepForward} />
          <IconButton label="Find and replace (Ctrl+F)" icon="Replace" onClick={() => setFinding((v) => !v)} />
          <IconButton label={sel ? 'Add a row below the selected one' : 'Add a row at the end'} icon="BetweenHorizontalEnd" onClick={addRow} />
          <IconButton label="Delete the selected row" icon="Trash2" disabled={!sel} onClick={() => sel && deleteRows([order[sel.pos]])} />
          <IconButton label="Add a column at the end" icon="BetweenVerticalEnd" onClick={() => run({ kind: 'insert-col', at: t.columns.length, name: freshName(t.columns) })} />
          <label className="mx-1 flex cursor-pointer items-center gap-1.5 text-xs text-fg-muted"><Switch checked={header} onChange={toggleHeader} />Header row</label>
          <IconButton label="Close this file" icon="X" onClick={close} />
          <div className="relative">
            <Button variant="primary" disabled={exporting !== null} onClick={() => setExportOpen((v) => !v)} aria-expanded={exportOpen}><Icon name="Download" size={13} />Export</Button>
            {exportOpen && (
              <div className="absolute right-0 top-full z-40 mt-1 w-72 rounded-lg border border-line bg-raised p-2 shadow-pop">
                <div className="px-1 pb-1 text-2xs text-fg-subtle">{filtered || sort.length ? `Writes the ${order.length.toLocaleString()} rows shown, in the order shown.` : `Writes all ${order.length.toLocaleString()} rows.`}</div>
                {(Object.keys(EXPORTS) as ExportFormat[]).map((f) => (
                  <button key={f} type="button" onClick={() => save(f)} className="flex h-7 w-full items-center justify-between rounded-md px-2 text-left text-xs text-fg hover:bg-hover">
                    <span>{EXPORTS[f].label}</span><span className="font-mono text-2xs text-fg-subtle">.{EXPORTS[f].ext}</span>
                  </button>
                ))}
                <div className="mt-1 grid grid-cols-2 gap-1.5 border-t border-line pt-2">
                  <TextInput value={sqlName} onChange={(e) => setSqlName(e.target.value)} placeholder="SQL table name" aria-label="SQL table name" />
                  <Select value={dialect} onChange={(v) => setDialect(v as typeof dialect)} choices={[{ value: 'standard', label: 'PostgreSQL / SQLite' }, { value: 'mysql', label: 'MySQL' }, { value: 'sqlserver', label: 'SQL Server' }]} />
                </div>
                <button type="button" disabled={order.length > 100_000} onClick={async () => { setExportOpen(false); copyText(await (await exportTable('tsv', t, order)).text(), `${order.length.toLocaleString()} rows copied; paste into a spreadsheet`); }}
                  className="mt-1 flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-xs text-fg hover:bg-hover disabled:opacity-50"><Icon name="Copy" size={12} />Copy for pasting into a spreadsheet</button>
              </div>
            )}
          </div>
        </div>
      </div>

      {finding && (
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line bg-panel px-3 py-1.5">
          <TextInput autoFocus value={find.query} onChange={(e) => setFind({ ...find, query: e.target.value })} placeholder="Find" aria-label="Find" className="w-48"
            onKeyDown={(e) => { if (e.key === 'Enter') step(e.shiftKey); if (e.key === 'Escape') setFinding(false); }} />
          <TextInput value={find.replacement} onChange={(e) => setFind({ ...find, replacement: e.target.value })} placeholder="Replace with" aria-label="Replace with" className="w-48"
            onKeyDown={(e) => { if (e.key === 'Enter') replaceOne(); if (e.key === 'Escape') setFinding(false); }} />
          <button type="button" title="Match upper and lower case" aria-pressed={!!find.caseSensitive} onClick={() => setFind({ ...find, caseSensitive: !find.caseSensitive })} className={toggle(find.caseSensitive)}>Aa</button>
          <button type="button" title="Regular expression ($1 works in the replacement)" aria-pressed={!!find.regex} onClick={() => setFind({ ...find, regex: !find.regex })} className={toggle(find.regex)}>.*</button>
          <button type="button" title="Match the whole cell only" aria-pressed={!!find.wholeCell} onClick={() => setFind({ ...find, wholeCell: !find.wholeCell })} className={toggle(find.wholeCell)}>[ab]</button>
          <div className="w-44"><Select value={find.scope === 'column' && picked !== null ? 'column' : 'all'} onChange={(v) => setFind({ ...find, scope: v as 'all' | 'column' })}
            choices={[{ value: 'all', label: 'In every column' }, ...(picked !== null ? [{ value: 'column', label: `In "${t.columns[picked]}"` }] : [])]} /></div>
          <IconButton label="Previous match (Shift+Enter)" icon="ChevronUp" disabled={!find.query} onClick={() => step(true)} />
          <IconButton label="Next match (Enter)" icon="ChevronDown" disabled={!find.query} onClick={() => step()} />
          <Button disabled={!find.query} onClick={replaceOne}>Replace</Button>
          <Button disabled={!find.query} onClick={replaceEvery}>Replace all</Button>
          {matches !== null && <span className="font-mono text-2xs text-fg-subtle">{matches.toLocaleString()} matching {matches === 1 ? 'cell' : 'cells'}{filtered ? ' in the rows shown' : ''}</span>}
          <IconButton label="Close" icon="X" className="ml-auto" onClick={() => setFinding(false)} />
        </div>
      )}

      {(activeFilters.length > 0 || sort.length > 0 || note || viewError) && (
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line bg-canvas/40 px-3 py-1">
          {sort.map((s, i) => (
            <span key={`s${s.col}`} className={chip}>
              <Icon name={s.desc ? 'ArrowDown' : 'ArrowUp'} size={11} className="text-accent" />{sort.length > 1 && <span className="font-mono text-2xs text-fg-subtle">{i + 1}</span>}
              <button type="button" className="max-w-[140px] truncate" title="Reverse the direction" onClick={() => setSort(sort.map((x) => (x.col === s.col ? { ...x, desc: !x.desc } : x)))}>{t.columns[s.col]}</button>
              <button type="button" aria-label={`Stop sorting by ${t.columns[s.col]}`} className="rounded p-0.5 text-fg-subtle hover:text-fg" onClick={() => setSort(sort.filter((x) => x.col !== s.col))}><Icon name="X" size={11} /></button>
            </span>
          ))}
          {activeFilters.map((f) => (
            <span key={`f${f.col}`} className={chip}>
              <Icon name="Filter" size={11} className="text-accent" />
              <button type="button" className="max-w-[260px] truncate" onClick={() => setPicked(f.col)}>
                {t.columns[f.col]} {filterOps(infos[f.col]?.type ?? 'text').find((o) => o.value === f.op)?.label ?? f.op} {f.op === 'in' ? (f.values ?? []).join(', ') : f.op === 'between' ? `${f.value || '…'} and ${f.value2 || '…'}` : needsValue(f.op) ? f.value : ''}
              </button>
              <button type="button" aria-label={`Remove the filter on ${t.columns[f.col]}`} className="rounded p-0.5 text-fg-subtle hover:text-fg" onClick={() => setFilter(f.col, null)}><Icon name="X" size={11} /></button>
            </span>
          ))}
          {(activeFilters.length + sort.length > 1) && <Button variant="ghost" onClick={() => { setFilters([]); setSort([]); }}>Clear all</Button>}
          {viewError && <span className="text-xs text-danger">{viewError}</span>}
          {note && <span className="text-xs text-fg-muted">{note}</span>}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <div ref={scroller} tabIndex={0} onKeyDown={onKey} onScroll={(e) => setScroll({ top: e.currentTarget.scrollTop, left: e.currentTarget.scrollLeft })}
          className="relative min-h-0 min-w-0 flex-1 overflow-auto bg-panel scroll-thin focus:outline-none" role="grid" aria-rowcount={order.length + 1} aria-colcount={t.columns.length}>
          <div style={{ width: totalW, height: HEAD_H + bodyH, position: 'relative' }}>
            <div role="row" className="sticky top-0 z-20 border-b border-line bg-raised" style={{ height: HEAD_H, width: totalW }}>
              <div className="sticky left-0 z-10 flex h-full items-center justify-end border-r border-line bg-raised px-2 font-mono text-2xs text-fg-subtle" style={{ width: GUTTER }}>#</div>
              {cols.map((i) => {
                const si = sortAt(i), hasFilter = activeFilters.some((f) => f.col === i);
                return (
                  <div key={i} role="columnheader" draggable aria-sort={si >= 0 ? (sort[si].desc ? 'descending' : 'ascending') : 'none'}
                    onDragStart={(e) => { setDragCol(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-devvy-column', String(i)); }}
                    onDragOver={(e) => { if (dragCol !== null && dragCol !== i) e.preventDefault(); }}
                    onDrop={(e) => { if (dragCol !== null && dragCol !== i) { e.preventDefault(); e.stopPropagation(); run({ kind: 'move-col', from: dragCol, to: i }); } setDragCol(null); }}
                    onDragEnd={() => setDragCol(null)}
                    className={cn('absolute top-0 flex h-full items-center border-r border-line text-xs font-medium', picked === i ? 'bg-accent/10 text-fg' : 'text-fg-muted', dragCol !== null && dragCol !== i && 'hover:bg-accent/20')}
                    style={{ left: GUTTER + lefts[i], width: widths[i] }}>
                    <button type="button" onClick={() => setPicked(i)} title={`${t.columns[i]} (${infos[i]?.type}): click for filters, statistics and column actions; drag to move`}
                      className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-2 text-left hover:bg-hover">
                      <Icon name={TYPE_ICON[infos[i]?.type ?? 'text']} size={11} className="shrink-0 text-fg-subtle" />
                      <span className="truncate">{t.columns[i]}</span>
                      {hasFilter && <Icon name="Filter" size={10} className="shrink-0 text-accent" />}
                    </button>
                    <button type="button" aria-label={`Sort by ${t.columns[i]}. Hold Shift to add to the current sort.`} title="Sort. Hold Shift to sort by several columns."
                      onClick={(e) => setSort(toggleSort(sort, i, e.shiftKey))} className="flex h-full w-6 shrink-0 items-center justify-center hover:bg-hover">
                      {si >= 0 ? <span className="flex items-center text-accent"><Icon name={sort[si].desc ? 'ArrowDown' : 'ArrowUp'} size={12} />{sort.length > 1 && <span className="font-mono text-[9px]">{si + 1}</span>}</span>
                        : <Icon name="ArrowUpDown" size={11} className="text-fg-subtle/60" />}
                    </button>
                  </div>
                );
              })}
            </div>
            {Array.from({ length: Math.max(0, last - first) }, (_, k) => {
              const pos = first + k, r = t.rows[order[pos]];
              if (!r) return null;
              return (
                <div key={pos} role="row" aria-rowindex={pos + 2} className="group absolute left-0 border-b border-line/60 hover:bg-raised/70"
                  style={{ height: ROW_H, width: totalW, top: HEAD_H + pos * ROW_H + shift }}>
                  <div className={cn('sticky left-0 z-10 flex h-full items-center justify-end border-r border-line bg-panel px-2 font-mono text-2xs tabular-nums text-fg-subtle group-hover:bg-raised', sel?.pos === pos && 'text-accent')}
                    style={{ width: GUTTER }} title={filtered || sort.length ? `Row ${(order[pos] + 1).toLocaleString()} of the file` : undefined}>{(order[pos] + 1).toLocaleString()}</div>
                  {cols.map((j) => {
                    const c = r[j] ?? '', on = sel?.pos === pos && sel.col === j;
                    if (on && edit) {
                      return <input key={j} autoFocus value={edit.value} aria-label={`Edit ${t.columns[j]}`} onChange={(e) => setEdit({ ...edit, value: e.target.value })} onBlur={() => commit()}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') { e.preventDefault(); commit({ pos: Math.min(order.length - 1, pos + (e.shiftKey ? -1 : 1)), col: j }); }
                          else if (e.key === 'Tab') { e.preventDefault(); commit({ pos, col: Math.max(0, Math.min(t.columns.length - 1, j + (e.shiftKey ? -1 : 1))) }); }
                          else if (e.key === 'Escape') { e.preventDefault(); setEdit(null); scroller.current?.focus({ preventScroll: true }); }
                        }}
                        className="absolute top-0 z-[5] h-full border border-accent bg-canvas px-2 font-mono text-xs text-fg outline-none" style={{ left: GUTTER + lefts[j], width: widths[j] }} />;
                    }
                    return (
                      <div key={j} role="gridcell" aria-selected={on} title={c.length > 24 ? c : undefined}
                        onMouseDown={() => { if (edit) commit(); setSel({ pos, col: j }); setPicked(j); }} onDoubleClick={() => setEdit({ pos, col: j, value: c })}
                        className={cn('absolute top-0 flex h-full items-center overflow-hidden border-r border-line/60 px-2 font-mono text-xs', picked === j && 'bg-accent/[0.05]',
                          on && 'outline outline-1 -outline-offset-1 outline-accent', c === '' ? 'text-fg-subtle' : 'text-fg', isNum(infos[j]) && 'justify-end tabular-nums')}
                        style={{ left: GUTTER + lefts[j], width: widths[j] }}>
                        <span className="truncate">{c}</span>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
          {!order.length && !busy && <div className="sticky left-0 p-8 text-center text-xs text-fg-subtle" style={{ width: '100%' }}>{filtered ? 'No rows pass the search and filters.' : 'This file has column names but no rows. Add one with the row button above.'}</div>}
        </div>

        {picked !== null && picked < t.columns.length && (
          <aside className="flex w-72 shrink-0 flex-col border-l border-line bg-canvas/40">
            <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line bg-panel px-3">
              <span className="eyebrow">Column {picked + 1}</span>
              <IconButton label="Close" icon="X" className="ml-auto" onClick={() => setPicked(null)} />
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3 scroll-thin">
              <label className="block"><div className="mb-1 text-xs text-fg-muted">Name</div>
                <TextInput key={`${picked}:${t.columns[picked]}`} defaultValue={t.columns[picked]} aria-label="Column name"
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                  onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== t.columns[picked]) run({ kind: 'rename-col', at: picked, name }); }} />
              </label>
              <label className="block"><div className="mb-1 text-xs text-fg-muted">Type {overrides[picked] ? '(set by you)' : '(detected)'}</div>
                <Select value={overrides[picked] ?? 'auto'} onChange={(v) => setOverrides((o) => { const n = [...o]; n[picked] = v === 'auto' ? undefined : (v as ColumnType); return n; })}
                  choices={TYPE_CHOICES.map((c) => (c.value === 'auto' ? { ...c, label: `Detect (${detectedLabel(infos[picked], overrides[picked])})` } : c))} />
              </label>
              <div>
                <div className="mb-1 text-xs text-fg-muted">Sort</div>
                <div className="flex flex-wrap gap-1">
                  <Button onClick={() => setSort([{ col: picked, desc: false }])}><Icon name="ArrowUp" size={12} />{isNum(info) ? 'Smallest first' : info?.type === 'date' ? 'Oldest first' : 'A to Z'}</Button>
                  <Button onClick={() => setSort([{ col: picked, desc: true }])}><Icon name="ArrowDown" size={12} />{isNum(info) ? 'Largest first' : info?.type === 'date' ? 'Newest first' : 'Z to A'}</Button>
                  {sort.length > 0 && sortAt(picked) < 0 && <Button variant="ghost" onClick={() => setSort([...sort, { col: picked, desc: false }])}>Then by this</Button>}
                </div>
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between text-xs text-fg-muted"><span>Filter</span>{filter && <button type="button" className="text-2xs text-accent hover:underline" onClick={() => setFilter(picked, null)}>Clear</button>}</div>
                <div className="space-y-1.5">
                  <Select value={filter && ops.some((o) => o.value === filter.op) ? filter.op : 'none'} onChange={(v) => setFilter(picked, v === 'none' ? null : { op: v as FilterOp })}
                    choices={[{ value: 'none', label: 'Show every row' }, ...ops]} />
                  {filter && needsValue(filter.op) && (
                    <div className="flex items-center gap-1.5">
                      <TextInput value={filter.value ?? ''} onChange={(e) => setFilter(picked, { value: e.target.value })} aria-label="Filter value"
                        type={info?.type === 'date' ? 'date' : 'text'} inputMode={isNum(info) ? 'decimal' : undefined} placeholder={filter.op === 'between' ? 'From' : filter.op === 'regex' ? '^A.*n$' : 'Value'} />
                      {filter.op === 'between' && <TextInput value={filter.value2 ?? ''} onChange={(e) => setFilter(picked, { value2: e.target.value })} aria-label="Filter upper value" type={info?.type === 'date' ? 'date' : 'text'} placeholder="To" />}
                    </div>
                  )}
                  {filter?.op === 'in' && <div className="text-2xs text-fg-subtle">{filter.values?.length ? `${filter.values.length} chosen. ` : ''}Tick values under "Most common" below.</div>}
                  {filter && !isNum(info) && info?.type !== 'date' && needsValue(filter.op) && filter.op !== 'regex' && (
                    <label className="flex cursor-pointer items-center justify-between text-xs text-fg-muted">Match upper and lower case<Switch checked={!!filter.caseSensitive} onChange={(v) => setFilter(picked, { caseSensitive: v })} /></label>
                  )}
                </div>
              </div>
              <div>
                <div className="mb-1 text-xs text-fg-muted">Column</div>
                <div className="flex flex-wrap gap-1">
                  <IconButton label="Move left" icon="ArrowLeft" disabled={picked === 0} onClick={() => run({ kind: 'move-col', from: picked, to: picked - 1 })} />
                  <IconButton label="Move right" icon="ArrowRight" disabled={picked >= t.columns.length - 1} onClick={() => run({ kind: 'move-col', from: picked, to: picked + 1 })} />
                  <IconButton label="Insert a column to the left" icon="BetweenVerticalStart" onClick={() => run({ kind: 'insert-col', at: picked, name: freshName(t.columns) })} />
                  <IconButton label="Insert a column to the right" icon="BetweenVerticalEnd" onClick={() => run({ kind: 'insert-col', at: picked + 1, name: freshName(t.columns) })} />
                  <IconButton label="Duplicate this column" icon="CopyPlus" onClick={() => run({ kind: 'insert-col', at: picked + 1, name: freshName(t.columns, t.columns[picked]), values: t.rows.map((r) => r[picked] ?? '') })} />
                  <IconButton label="Copy the values shown" icon="Copy" onClick={() => { const out: string[] = []; for (let k = 0; k < Math.min(order.length, 200_000); k++) out.push(t.rows[order[k]][picked] ?? ''); copyText(out.join('\n'), `${out.length.toLocaleString()} values copied`); }} />
                  <IconButton label="Delete this column" icon="Trash2" disabled={t.columns.length < 2} onClick={() => run({ kind: 'delete-col', at: picked })} />
                </div>
              </div>
              {!stats && <Button onClick={() => setStatsFor(picked)}><Icon name="Sigma" size={12} />Calculate statistics for {order.length.toLocaleString()} rows</Button>}
              {stats && <>
                <div className="overflow-hidden rounded-lg border border-line">
                  {([['Filled', stats.count.toLocaleString()], ['Missing', stats.missing.toLocaleString()], ['Unique', stats.unique.toLocaleString()], ['Min', stats.min || '-'], ['Max', stats.max || '-'],
                    ...(stats.mean !== null ? [['Sum', fmtNum(stats.sum)], ['Mean', fmtNum(stats.mean)], ['Median', fmtNum(stats.median)], ['Std dev', fmtNum(stats.stdev)]] : [['Shortest', `${stats.shortest} chars`], ['Longest', `${stats.longest} chars`]]),
                  ] as [string, string][]).map(([label, value], i) => (
                    <button key={label} type="button" onClick={() => copyText(value)} title="Click to copy"
                      className={cn('flex w-full items-center justify-between gap-3 px-2.5 py-1.5 text-left hover:bg-raised/60', i > 0 && 'border-t border-line')}>
                      <span className="text-xs text-fg-muted">{label}</span><span className="min-w-0 truncate font-mono text-xs text-fg">{value}</span>
                    </button>
                  ))}
                </div>
                {stats.top.length > 0 && (
                  <div>
                    <div className="eyebrow mb-1.5">Most common{filtered ? ' in the rows shown' : ''}</div>
                    <div className="space-y-1">
                      {stats.top.map(([v, n]) => {
                        const on = filter?.op === 'in' && !!filter.values?.includes(v);
                        return (
                          <button key={v} type="button" aria-pressed={on} title="Click to keep only rows with this value; click more values to add them"
                            onClick={() => { const cur = filter?.op === 'in' ? filter.values ?? [] : []; const next = on ? cur.filter((x) => x !== v) : [...cur, v]; setFilter(picked, next.length ? { op: 'in', values: next } : null); }}
                            className={cn('relative block w-full overflow-hidden rounded-md border px-2 py-1 text-left', on ? 'border-accent/50 bg-accent/10' : 'border-line bg-raised/50 hover:border-line-strong')}>
                            <span className="absolute inset-y-0 left-0 bg-accent/15" style={{ width: `${(n / Math.max(1, stats.count)) * 100}%` }} />
                            <span className="relative flex items-center justify-between gap-2"><span className="min-w-0 truncate font-mono text-xs text-fg">{v}</span><span className="shrink-0 font-mono text-2xs text-fg-muted">{n.toLocaleString()}</span></span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>}
              <div className="text-2xs leading-4 text-fg-subtle">Double-click a cell or press Enter to edit it; arrow keys move, Delete clears, Ctrl+Z undoes. Drag a column heading to move the column.</div>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

const isNum = (i?: ColumnInfo) => i?.type === 'integer' || i?.type === 'number';
const detectedLabel = (info: ColumnInfo | undefined, override: ColumnType | undefined) => (override ? 'automatic' : info?.type ?? 'text');
