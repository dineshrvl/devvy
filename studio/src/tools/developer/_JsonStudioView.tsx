import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Panel, PanelGroup } from '~/components/panels';
import type { ToolViewProps } from '~/core/types';
import { Badge, Button, Empty, Icon, IconButton, Segmented, Select, TextInput } from '~/components/ui';
import { cn, copyText, download, downloadText, formatBytes } from '~/lib/util';
import { Handle, PaneHead } from '~/workbench/Workbench';
import { screenStart, useScreenState } from '~/state/screenState';
import { chooseAgain, fitText, oneOf, seedOver, strings, TOO_LARGE_NOTE } from '~/state/screenSeed';
import type { JsonStats } from './_json';
import { callEngine, EDITOR_LIMIT, JsonEngine, searchStatus, type EditOp, type LoadResult, type QueryResult, type RowInfo, type SearchResult, type Snap, type TableInfo, type TablePage } from './_jsonEngine';
import { QUERY_CHEATS, QUERY_EXAMPLES, QUERY_LANGS, errorPointer, type QueryLang } from './_jsonQuery';

const CodeEditor = lazy(() => import('~/workbench/CodeEditor'));
const STORE = 'devvy:json-studio:text';
const QSTORE = 'devvy:json-studio:query';
const SAVED = 'devvy:json-studio:saved';
const LANG = 'devvy:json-studio:lang';
interface SavedQuery { name: string; lang: QueryLang; expr: string }
const ENTRY_LANG: Record<string, QueryLang> = { 'jq-playground': 'jq', 'jsonata-playground': 'jsonata', 'json-query': 'jq', 'json-path': 'jsonpath' };
const ROW = 22, TROW = 24, OVER = 40, COLW = 180, MAX_COLS = 60;
const SAMPLE = JSON.stringify({
  store: { name: 'Devvy Books', open: true, rating: 4.7, founded: 2019, owner: null,
    address: { street: '12 Harbour Road', city: 'Lisbon', geo: { lat: 38.7223, lng: -9.1393 } },
    books: [
      { id: 1, title: 'Dune', author: 'Frank Herbert', price: 9.99, tags: ['sci-fi', 'classic'], inStock: true },
      { id: 2, title: 'Emma', author: 'Jane Austen', price: 6.5, tags: ['classic'], inStock: false },
      { id: 3, title: 'Neuromancer', author: 'William Gibson', price: 12, tags: ['sci-fi', 'cyberpunk'], inStock: true },
    ] },
  'updated at': '2025-06-30T14:05:09Z',
}, null, 2);
const DEFAULT_QUERY: Record<QueryLang, string> = { jq: '.store.books[] | select(.price < 10) | .title', jsonata: 'store.books[price < 10].title', jsonpath: '$.store.books[?(@.price < 10)].title', jmespath: 'store.books[?price < `10`].title' };
const PICK = 'h-6 max-w-[150px] rounded-md border border-line bg-raised px-1.5 text-xs text-fg hover:border-line-strong disabled:opacity-50';
const INDENTS = [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: 'tab', label: 'Tabs' }];
const indentValue = (v: string) => (v === 'tab' ? '\t' : Number(v));
const num = (n: number) => n.toLocaleString('en-US');

// ---------- engine client: a Web Worker when there is one, the same engine on this thread otherwise ----------

interface Client { engine: JsonEngine | null; call<T>(method: string, ...args: unknown[]): Promise<T>; dispose(): void; onBroken?: () => void }

function createClient(): Client {
  const client: Client = {
    engine: null,
    call: async (m, ...a) => callEngine(client.engine!, m, a) as any,
    dispose() { /* nothing to stop */ },
  };
  if (typeof Worker === 'undefined') { client.engine = new JsonEngine(); return client; }
  try {
    const w = new Worker(new URL('./_jsonStudio.worker.ts', import.meta.url), { type: 'module' });
    const pending = new Map<number, { res: (v: any) => void; rej: (e: Error) => void }>();
    let seq = 0, broken = false;
    w.onmessage = (e: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.error !== undefined) p.rej(new Error(e.data.error)); else p.res(e.data.result);
    };
    w.onerror = () => {
      if (broken) return;
      broken = true;
      client.engine = new JsonEngine();
      for (const p of pending.values()) p.rej(new Error('The background worker could not start. Working on the main thread instead.'));
      pending.clear();
      w.terminate();
      client.onBroken?.();
    };
    client.call = (m, ...a) => (client.engine ? Promise.resolve().then(() => callEngine(client.engine!, m, a) as any)
      : new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); w.postMessage({ id, method: m, args: a }); }));
    client.dispose = () => w.terminate();
  } catch { client.engine = new JsonEngine(); }
  return client;
}

// ---------- small pieces ----------

const VALUE_TONE: Record<string, string> = { string: 'text-accent', number: 'text-info', boolean: 'text-warn', null: 'text-fg-subtle italic' };

function Mark({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const at = text.toLowerCase().indexOf(query);
  if (at < 0) return <>{text}</>;
  return <>{text.slice(0, at)}<mark className="rounded-[2px] bg-warn/30 text-inherit">{text.slice(at, at + query.length)}</mark>{text.slice(at + query.length)}</>;
}
const preview = (r: RowInfo) => (r.type === 'array' ? `[ ] ${num(r.count)} ${r.count === 1 ? 'item' : 'items'}` : `{ } ${num(r.count)} ${r.count === 1 ? 'key' : 'keys'}`);

function InlineInput({ initial, onCommit, onCancel, wide }: { initial: string; onCommit: (v: string) => void; onCancel: () => void; wide?: boolean }) {
  const [v, setV] = useState(initial);
  return <input autoFocus value={v} spellCheck={false} onChange={(e) => setV(e.target.value)} onClick={(e) => e.stopPropagation()} onBlur={onCancel}
    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') onCommit(v); else if (e.key === 'Escape') onCancel(); }}
    className={cn('h-[18px] rounded-[3px] border border-accent/60 bg-canvas px-1 font-mono text-xs text-fg outline-none', wide ? 'min-w-0 flex-1' : 'w-40')} />;
}

function useViewport() {
  const el = useRef<HTMLDivElement | null>(null);
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [height, setH] = useState(600);
  const ref = useCallback((n: HTMLDivElement | null) => { el.current = n; setNode(n); }, []);
  useEffect(() => {
    if (!node) return;
    const read = () => setH(node.clientHeight || 600);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(node);
    return () => ro.disconnect();
  }, [node]);
  return { el, ref, height };
}

type Doc = { ok: boolean | null; error?: string; canRepair?: boolean; repairNotes?: string[]; notes: string[] };
type Editing = { i: number; kind: 'value' | 'key'; text: string } | null;
const LANG_IDS = QUERY_LANGS.map((l) => l.value);
/** What a saved item (or the tab this one is a copy of) gives the screen to start from. */
function savedStart(tabId: string) {
  const start = screenStart(tabId);
  if (!start) return undefined;
  const s = seedOver({ text: '', file: '', dropped: false, tab: 'tree', indent: '2', lang: 'jsonpath', exprs: {} as Record<string, string> }, start, {
    tab: oneOf(['tree', 'table', 'query']), indent: oneOf(INDENTS.map((i) => i.value)), lang: oneOf(LANG_IDS),
    exprs: (v) => !!v && typeof v === 'object' && !Array.isArray(v) && strings(Object.values(v as object)),
  });
  return { ...s, tab: s.tab as 'tree' | 'table' | 'query', lang: s.lang as QueryLang };
}

export default function JsonStudioView({ entry, tabId }: ToolViewProps) {
  const [seed] = useState(() => savedStart(tabId));
  const client = useRef<Client>();
  if (!client.current) client.current = createClient();
  useEffect(() => () => client.current?.dispose(), []);

  const [text, setText] = useState<string | null>(() => {
    if (seed) return seed.text;
    try { return localStorage.getItem(STORE) ?? SAMPLE; } catch { return SAMPLE; }
  });
  const [big, setBig] = useState<{ name: string; size: number } | null>(null);
  const [doc, setDoc] = useState<Doc>({ ok: null, notes: [] });
  const [snap, setSnap] = useState<Snap>({ version: 0, rows: 0, canUndo: false, canRedo: false, chars: 0 });
  const [stats, setStats] = useState<JsonStats | null>(null);
  const [tick, setTick] = useState(0);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  // A document too large to save was saved by its file name only.
  const [notice, setNotice] = useState(() => (!seed || seed.text ? '' : seed.file ? chooseAgain(seed.file) : seed.dropped ? TOO_LARGE_NOTE : ''));
  const [tab, setTab] = useState<'tree' | 'table' | 'query'>(seed?.tab ?? (entry && ENTRY_LANG[entry] ? 'query' : 'tree'));
  const [indent, setIndent] = useState(seed?.indent ?? '2');
  const [selected, setSelected] = useState(0);
  const [selPath, setSelPath] = useState({ path: '$', pointer: '' });
  const [editing, setEditing] = useState<Editing>(null);
  const [adding, setAdding] = useState<{ key: string; value: string } | null>(null);
  const [sortBy, setSortBy] = useState('');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<SearchResult | null>(null);
  const [cursor, setCursor] = useState(0);
  const [win, setWin] = useState<{ start: number; rows: RowInfo[] }>({ start: 0, rows: [] });
  const [scrollTop, setScrollTop] = useState(0);
  const fresh = useRef(true);
  const fromEngine = useRef<string | undefined>(undefined);
  const textRef = useRef(text);
  textRef.current = text;
  const fileInput = useRef<HTMLInputElement>(null);
  const { el: scroller, ref: scrollerRef, height } = useViewport();

  /** Ask the engine. On the main-thread engine the answer arrives at once, so the view updates in the same turn. */
  const ask = useCallback(<T,>(method: string, args: unknown[], cb: (r: T) => void) => {
    const c = client.current!;
    const fail = (e: unknown) => { setBusy(false); setNotice((e as Error)?.message ?? String(e)); };
    if (c.engine) {
      let r: unknown;
      try { r = callEngine(c.engine, method, args); } catch (e) { fail(e); return; }
      if (r instanceof Promise) r.then(cb, fail); else cb(r as T);
    } else c.call<T>(method, ...args).then(cb, fail);
  }, []);

  const applySnap = useCallback((s: Snap, changed = false) => {
    setSnap(s);
    setTick((t) => t + 1);
    if (s.stats) setStats(s.stats);
    if (s.text !== undefined) { fromEngine.current = s.text; setText(s.text); setBig(null); }
    else if (changed && textRef.current !== null) { setBig({ name: 'Edited document', size: s.chars }); setText(null); }
    if (s.capped) setNotice('The tree shows a very large number of rows; some branches were left collapsed. Open them one by one.');
  }, []);

  const onLoaded = useCallback((r: LoadResult) => {
    setBusy(false);
    setEditing(null); setAdding(null);
    setDoc({ ok: r.empty ? null : r.ok, error: r.error, canRepair: r.canRepair, repairNotes: r.repairNotes, notes: r.notes });
    if (r.ok) fresh.current = false; else setStats(null);
    setSelected(0);
    applySnap(r);
  }, [applySnap]);

  useEffect(() => {
    client.current!.onBroken = () => { setNotice('The background worker could not start. Working on the main thread instead.'); fromEngine.current = undefined; setReload((n) => n + 1); };
  }, []);

  // Parse the editor text shortly after it changes. Text that the engine itself produced is already loaded.
  useEffect(() => {
    if (text === null || text === fromEngine.current) return;
    const t = setTimeout(() => {
      fromEngine.current = undefined;
      ask<LoadResult>('load', [text, { keepOpen: !fresh.current }], onLoaded);
    }, 200);
    return () => clearTimeout(t);
  }, [text, reload, ask, onLoaded]);
  useEffect(() => {
    if (text === null) return;
    const t = setTimeout(() => { try { if (text.length < 500_000) localStorage.setItem(STORE, text); else localStorage.removeItem(STORE); } catch { /* storage blocked */ } }, 400);
    return () => clearTimeout(t);
  }, [text]);

  const replace = useCallback((next: string, name = 'Pasted text') => {
    fresh.current = true;
    setNotice(''); setQuery(''); setFound(null);
    if (next.length > EDITOR_LIMIT) {
      setBig({ name, size: next.length }); setText(null); setBusy(true);
      ask<LoadResult>('load', [next, {}], onLoaded);
    } else { setBig(null); fromEngine.current = undefined; setText(next); if (next === textRef.current) setReload((n) => n + 1); }
  }, [ask, onLoaded]);

  const openFile = useCallback(async (f: File) => {
    if (f.size <= EDITOR_LIMIT) return replace(await f.text(), f.name);
    fresh.current = true;
    setNotice(''); setQuery(''); setFound(null);
    setBig({ name: f.name, size: f.size }); setText(null); setBusy(true);
    client.current!.call<LoadResult>('loadBlob', f, {}).then(onLoaded, (e) => { setBusy(false); setNotice(e.message); });
  }, [replace, onLoaded]);

  // ---------- tree window ----------

  const start = Math.max(0, Math.floor(scrollTop / ROW / 10) * 10 - OVER);
  const count = Math.ceil(height / ROW) + OVER * 2 + 10;
  useEffect(() => {
    if (tab !== 'tree' || !doc.ok) return;
    ask<RowInfo[]>('window', [start, count], (rows) => setWin({ start, rows }));
  }, [tick, start, count, tab, doc.ok, ask]);
  useEffect(() => {
    if (!doc.ok) return;
    ask<{ path: string; pointer: string }>('pathAt', [selected], setSelPath);
  }, [selected, tick, doc.ok, ask]);

  const q = query.trim().toLowerCase();
  useEffect(() => {
    if (!doc.ok || (!q && !found)) return;
    const t = setTimeout(() => ask<SearchResult>('search', [q], (r) => {
      setFound(q ? r : null); setCursor(0);
      setSnap((s) => ({ ...s, rows: r.rows })); setTick((n) => n + 1);
      if (q && r.positions.length) reveal(r.positions[0]);
    }), 220);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, snap.version, doc.ok]);

  const reveal = (i: number) => {
    setSelected(i);
    const el = scroller.current;
    if (!el) return;
    const top = i * ROW;
    if (top < el.scrollTop || top > el.scrollTop + el.clientHeight - ROW * 2) { el.scrollTop = Math.max(0, top - el.clientHeight / 2); setScrollTop(el.scrollTop); }
  };
  const step = (d: number) => {
    if (!found?.positions.length) return;
    const next = (cursor + d + found.positions.length) % found.positions.length;
    setCursor(next); reveal(found.positions[next]);
  };

  const sel: RowInfo | undefined = win.rows[selected - win.start];
  const toggle = (i: number) => { setEditing(null); setSelected(i); ask<Snap>('toggle', [i], (s) => applySnap(s)); };
  const edit = (op: EditOp, after?: () => void) => ask<Snap>('edit', [op], (s) => { setEditing(null); setAdding(null); setNotice(''); applySnap(s, true); after?.(); });
  const beginEdit = (i: number, r: RowInfo, kind: 'value' | 'key') => {
    if (r.type === 'more') return;
    setSelected(i);
    if (kind === 'key') { if (typeof r.key === 'string') setEditing({ i, kind, text: r.key }); return; }
    if ((r.type === 'array' || r.type === 'object') && r.count > 200) return setNotice('This value is too large to edit in one box. Edit the values inside it, or use the text editor.');
    ask<string>('valueText', [i, true, false], (t) => (t.length > 20_000 ? setNotice('This value is too large to edit in one box. Edit the values inside it, or use the text editor.') : setEditing({ i, kind, text: t })));
  };
  const copyValue = (i: number) => ask<string>('valueText', [i], (t) => { copyText(t, 'Value copied'); });

  const onTreeKey = (e: React.KeyboardEvent) => {
    if (editing || !doc.ok) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); reveal(Math.min(snap.rows - 1, selected + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); reveal(Math.max(0, selected - 1)); }
    else if (e.key === 'ArrowRight' && sel && sel.count && !sel.open) { e.preventDefault(); toggle(selected); }
    else if (e.key === 'ArrowLeft' && sel?.open) { e.preventDefault(); toggle(selected); }
    else if (e.key === 'Enter' && sel) { e.preventDefault(); beginEdit(selected, sel, 'value'); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && sel && selected > 0) { e.preventDefault(); edit({ op: 'remove', i: selected }, () => setSelected(Math.max(0, selected - 1))); }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); ask<Snap>(e.shiftKey ? 'redo' : 'undo', [], (s) => applySnap(s, true)); }
  };

  // ---------- table ----------

  const [tinfo, setTinfo] = useState<TableInfo | null>(null);
  const [tsort, setTsort] = useState<{ col: number; desc: boolean } | null>(null);
  const [ttick, setTtick] = useState(0);
  const [tpage, setTpage] = useState<{ start: number; page: TablePage }>({ start: 0, page: { keys: [], cells: [] } });
  const [tscroll, setTscroll] = useState(0);
  const { ref: tscrollerRef, height: theight } = useViewport();
  useEffect(() => {
    if (tab !== 'table' || !doc.ok) return;
    ask<TableInfo>('tableOpen', [selected], (info) => { setTinfo(info); setTsort(null); setTtick((n) => n + 1); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, snap.version, doc.ok]);
  const tstart = Math.max(0, Math.floor(tscroll / TROW / 10) * 10 - OVER);
  const tcount = Math.ceil(theight / TROW) + OVER * 2 + 10;
  useEffect(() => {
    if (tab !== 'table' || !tinfo?.ok) return;
    ask<TablePage>('tableRows', [tstart, tcount], (page) => setTpage({ start: tstart, page }));
  }, [ttick, tstart, tcount, tab, tinfo, ask]);
  const sortTable = (col: number) => {
    const next = tsort?.col !== col ? { col, desc: false } : !tsort.desc ? { col, desc: true } : null;
    ask<void>('tableSort', [next ? next.col : null, !!next?.desc], () => { setTsort(next); setTtick((n) => n + 1); });
  };

  // ---------- query ----------

  const [lang, setLangState] = useState<QueryLang>(() => {
    if (seed) return seed.lang;
    if (entry && ENTRY_LANG[entry]) return ENTRY_LANG[entry];
    try { const v = localStorage.getItem(LANG) as QueryLang | null; if (v && QUERY_LANGS.some((l) => l.value === v)) return v; } catch { /* storage blocked */ }
    return 'jsonpath';
  });
  const setLang = (v: QueryLang) => { setLangState(v); try { localStorage.setItem(LANG, v); } catch { /* storage blocked */ } };
  const [saved, setSaved] = useState<SavedQuery[]>(() => { try { const v = JSON.parse(localStorage.getItem(SAVED) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } });
  const storeSaved = (next: SavedQuery[]) => { setSaved(next); try { localStorage.setItem(SAVED, JSON.stringify(next)); } catch { /* storage blocked */ } };
  const [saveName, setSaveName] = useState<string | null>(null);
  const [cheat, setCheat] = useState(false);
  const [exprs, setExprs] = useState<Record<string, string>>(() => { if (seed) return { ...DEFAULT_QUERY, ...seed.exprs }; try { return { ...DEFAULT_QUERY, ...JSON.parse(localStorage.getItem(QSTORE) ?? '{}') }; } catch { return { ...DEFAULT_QUERY }; } });
  const [showPaths, setShowPaths] = useState(false);
  const [qres, setQres] = useState<{ ok: QueryResult } | { error: string } | null>(null);
  const qseq = useRef(0);
  const expr = exprs[lang] ?? '';
  // The document is saved when it is up to 256 KB; a larger one (or one opened from a large file) by its name only.
  const savedText = text === null ? '' : fitText(text);
  useScreenState(tabId, { text: savedText, file: big && big.name !== 'Pasted text' && big.name !== 'Edited document' ? big.name : '', dropped: !savedText && (!!big || !!text), tab, indent, lang, exprs });
  useEffect(() => {
    if (tab !== 'query' || !doc.ok) return;
    try { localStorage.setItem(QSTORE, JSON.stringify(exprs)); } catch { /* storage blocked */ }
    if (!expr.trim()) return setQres(null);
    const id = ++qseq.current;
    const t = setTimeout(() => {
      client.current!.call<QueryResult>('query', lang, expr, showPaths && lang === 'jsonpath' ? 'path' : 'value')
        .then((ok) => { if (id === qseq.current) setQres({ ok }); }, (e) => { if (id === qseq.current) setQres({ error: e.message }); });
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, lang, expr, showPaths, snap.version, doc.ok]);

  // ---------- the text of a large document, one part at a time ----------

  const [parts, setParts] = useState<{ parts: number; lines: number[]; chars: number } | null>(null);
  const [part, setPart] = useState(0);
  const [partOrig, setPartOrig] = useState('');
  const [partText, setPartText] = useState('');
  const partDirty = partText !== partOrig;
  const isBig = text === null;
  useEffect(() => {
    if (!isBig || !doc.ok) { setParts(null); return; }
    let live = true;
    client.current!.call<{ parts: number; lines: number[]; chars: number }>('textParts').then((info) => {
      if (!live) return;
      setParts(info);
      const n = Math.min(part, Math.max(0, info.parts - 1));
      if (n !== part) setPart(n);
      return client.current!.call<string>('textPart', n).then((t) => { if (live) { setPartOrig(t); setPartText(t); } });
    }).catch((e) => { if (live) setNotice(e.message); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isBig, doc.ok, snap.version, part]);
  const applyPart = () => {
    setBusy(true);
    client.current!.call<LoadResult>('applyPart', part, partText).then((r) => { setNotice(''); onLoaded(r); }, (e) => { setBusy(false); setNotice(e.message); });
  };

  // ---------- actions on the whole document ----------

  const format = (ind: string | 0) => ask<Snap>('format', [ind === 0 ? 0 : indentValue(ind)], (s) => applySnap(s));
  const copyAll = () => (text !== null ? copyText(text) : client.current!.call<string>('serialize').then((t) => copyText(t), (e) => setNotice(e.message)));
  const downloadAll = () => (text !== null ? downloadText(text, 'data.json', 'application/json')
    : client.current!.call<Blob>('blob').then((b) => download(b, big?.name?.endsWith('.json') ? big.name : 'data.json'), (e) => setNotice(e.message)));
  const size = useMemo(() => (text !== null ? new TextEncoder().encode(text).length : big?.size ?? snap.chars), [text, big, snap.chars]);
  const has = !!doc.ok;
  const rowsShown = win.rows.length ? win.rows : [];
  const isContainer = !!sel && (sel.type === 'object' || sel.type === 'array');
  const cols = tinfo?.ok ? tinfo.columns.slice(0, MAX_COLS) : [];

  return (
    <div className="h-full min-h-0">
      <input ref={fileInput} type="file" accept=".json,.json5,.jsonc,.jsonl,.ndjson,.geojson,.txt,application/json" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) openFile(f); e.target.value = ''; }} />
      <PanelGroup direction="horizontal" autoSaveId="devvy-json-studio">
        <Panel defaultSize={42} minSize={18}>
          <div className="flex h-full min-h-0 flex-col">
            {/* Not PaneHead: in a narrow editor tab these buttons wrap onto a second row instead of being cut off. */}
            <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-line bg-panel px-3 py-0.5" data-testid="json-pane-head">
              <span className="eyebrow">JSON</span>
              <div className="ml-auto flex flex-wrap items-center justify-end gap-0.5">
              <Button variant="ghost" disabled={!has} onClick={() => format(indent)}>Format</Button>
              <Button variant="ghost" disabled={!has} onClick={() => format(0)}>Minify</Button>
              <Button variant="ghost" disabled={!has} onClick={() => ask<Snap>('sortAllKeys', [], (s) => applySnap(s, true))}>Sort keys</Button>
              <Select value={indent} onChange={(v) => { setIndent(v); if (has) format(v); }} choices={INDENTS} className="h-6 w-[92px]" />
              <IconButton label="Open a file" icon="FolderOpen" onClick={() => fileInput.current?.click()} />
              <IconButton label="Paste from clipboard" icon="ClipboardPaste" onClick={async () => { try { replace(await navigator.clipboard.readText()); } catch { /* denied */ } }} />
              <IconButton label="Load sample" icon="FlaskConical" onClick={() => replace(SAMPLE)} />
              <IconButton label="Copy JSON" icon="Copy" disabled={text !== null ? !text : !has} onClick={copyAll} />
              <IconButton label="Download JSON" icon="Download" disabled={text !== null ? !text : !has} onClick={downloadAll} />
              <IconButton label="Clear" icon="Eraser" disabled={text === ''} onClick={() => replace('')} />
              </div>
            </div>
            <div className="min-h-0 flex-1" onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); openFile(f); } }}>
              {text !== null
                ? <Suspense fallback={null}><CodeEditor value={text} onChange={(v) => setText(v)} language="json" placeholder="Paste JSON, JSON5, JSONC or JSON Lines here, or drop a file (50 MB and more is fine)" /></Suspense>
                : parts && parts.parts > 0 && has ? (
                  <div className="flex h-full min-h-0 flex-col">
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-3 py-1 text-2xs text-fg-muted">
                      <span className="truncate font-medium text-fg">{big?.name ?? 'Large document'}</span>
                      <span className="text-fg-subtle">{formatBytes(size)}</span>
                      <span className="flex-1" />
                      <IconButton label="Previous part" icon="ChevronLeft" className="h-6 w-6" disabled={part === 0 || partDirty} onClick={() => setPart(part - 1)} />
                      <span className="whitespace-nowrap">Part {part + 1} of {num(parts.parts)} · from line {num(parts.lines[part] ?? 1)}</span>
                      <IconButton label="Next part" icon="ChevronRight" className="h-6 w-6" disabled={part >= parts.parts - 1 || partDirty} onClick={() => setPart(part + 1)} />
                      <Button variant="primary" className="h-6" disabled={!partDirty} onClick={applyPart}>Apply changes</Button>
                      {partDirty && <Button variant="ghost" className="h-6" onClick={() => setPartText(partOrig)}>Discard</Button>}
                    </div>
                    <div className="min-h-0 flex-1">
                      <Suspense fallback={null}><CodeEditor value={partText} onChange={setPartText} language="json" wrap={false} /></Suspense>
                    </div>
                  </div>
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-raised text-fg-subtle"><Icon name="FileJson" size={18} strokeWidth={1.5} /></div>
                    <div className="text-[13px] font-medium text-fg">{big?.name ?? 'Large document'} <span className="text-fg-subtle">({formatBytes(size)})</span></div>
                    <p className="max-w-sm text-xs text-fg-muted">{busy ? 'Reading the document in a background worker.' : 'The text of this document will appear here in parts once it has been read.'}</p>
                    <div className="flex gap-2">
                      <Button onClick={downloadAll} disabled={!has}><Icon name="Download" size={13} />Download</Button>
                      <Button variant="ghost" onClick={() => replace('')}>Close document</Button>
                    </div>
                  </div>
                )}
            </div>
          </div>
        </Panel>
        <Handle />
        <Panel defaultSize={58} minSize={24}>
          <div className="flex h-full min-h-0 flex-col">
            <PaneHead title="View" right={tab === 'tree' ? <>
              <IconButton label="Undo" icon="Undo2" disabled={!snap.canUndo} onClick={() => ask<Snap>('undo', [], (s) => applySnap(s, true))} />
              <IconButton label="Redo" icon="Redo2" disabled={!snap.canRedo} onClick={() => ask<Snap>('redo', [], (s) => applySnap(s, true))} />
              <IconButton label="Expand all" icon="ChevronsUpDown" disabled={!has} onClick={() => { setSelected(0); ask<Snap>('expandAll', [0], (s) => applySnap(s)); }} />
              <IconButton label="Collapse all" icon="ChevronsDownUp" disabled={!has} onClick={() => { setSelected(0); ask<Snap>('collapseAll', [], (s) => applySnap(s)); }} />
              <select aria-label="Expand to level" title="Expand to level" disabled={!has} value="" className="h-6 rounded border border-line bg-panel px-1 text-[11px] text-fg-muted"
                onChange={(e) => { const n = Number(e.target.value); if (n) { setSelected(0); ask<Snap>('expandToLevel', [n], (s) => applySnap(s)); } }}>
                <option value="">Level</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>Expand to level {n}</option>)}
              </select>
            </> : tab === 'table' ? <>
              {tsort && tinfo?.sortable && <Button variant="ghost" onClick={() => ask<Snap>('tableApplySort', [], (s) => applySnap(s, true))}>Apply sort to document</Button>}
              <IconButton label="Download table as CSV" icon="Download" disabled={!tinfo?.ok} onClick={() => client.current!.call<Blob>('tableCsv').then((b) => download(b, 'table.csv'), (e) => setNotice(e.message))} />
            </> : <>
              <IconButton label="Copy result" icon="Copy" disabled={!qres || !('ok' in qres)} onClick={() => client.current!.call<string>('resultText').then((t) => copyText(t), (e) => setNotice(e.message))} />
              <IconButton label="Download result" icon="Download" disabled={!qres || !('ok' in qres)} onClick={() => client.current!.call<Blob>('resultBlob').then((b) => download(b, 'result.json'), (e) => setNotice(e.message))} />
            </>}>
              <Segmented value={tab} onChange={setTab} items={[{ value: 'tree', label: 'Tree' }, { value: 'table', label: 'Table' }, { value: 'query', label: 'Query' }]} />
              {tab === 'tree' && <>
                <div className="relative w-full max-w-[240px]">
                  <Icon name="Search" size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-fg-subtle" />
                  <TextInput value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') step(e.shiftKey ? -1 : 1); }}
                    placeholder="Search keys and values" aria-label="Search keys and values" className="h-6 pl-6" />
                </div>
                {found && <>
                  <span className="whitespace-nowrap text-2xs text-fg-subtle" title={found.positions.length < found.count ? 'Only the first matches are opened in the tree and can be stepped through. Narrow the search to reach the rest.' : undefined}>{searchStatus(found, cursor)}</span>
                  <IconButton label="Previous match" icon="ChevronUp" className="h-6 w-6" disabled={!found.positions.length} onClick={() => step(-1)} />
                  <IconButton label="Next match" icon="ChevronDown" className="h-6 w-6" disabled={!found.positions.length} onClick={() => step(1)} />
                </>}
              </>}
              {tab === 'table' && tinfo?.ok && <span className="min-w-0 truncate font-mono text-2xs text-fg-subtle">{tinfo.path} · {num(tinfo.total)} rows · {num(tinfo.columns.length)} columns</span>}
            </PaneHead>

            {notice && (
              <div className="flex shrink-0 items-start gap-2 border-b border-line bg-warn/[0.07] px-3 py-1.5 text-2xs text-fg-muted">
                <Icon name="TriangleAlert" size={12} className="mt-0.5 shrink-0 text-warn" /><span className="min-w-0 flex-1">{notice}</span>
                <button type="button" aria-label="Dismiss" onClick={() => setNotice('')} className="text-fg-subtle hover:text-fg"><Icon name="X" size={12} /></button>
              </div>
            )}
            {has && doc.notes.map((n) => (
              <div key={n} className="flex shrink-0 items-start gap-2 border-b border-line bg-info/[0.06] px-3 py-1.5 text-2xs text-fg-muted">
                <Icon name="Info" size={12} className="mt-0.5 shrink-0 text-info" /><span>{n}</span>
              </div>
            ))}

            {busy && <Empty icon="LoaderCircle" title="Reading the document" hint="Large files are parsed in the background; the app stays usable." />}
            {!busy && doc.ok === null && <Empty icon="Braces" title="Paste JSON to explore it" hint="Tree with in-place editing, table view for arrays, jq, JSONata, JSONPath and JMESPath queries. JSON5, JSONC and JSON Lines are read too, and broken JSON can be repaired." />}
            {!busy && doc.ok === false && (
              <div className="min-h-0 flex-1 overflow-auto p-3 scroll-thin">
                <div className="flex gap-2.5 rounded-lg border border-danger/30 bg-danger/[0.07] p-3">
                  <Icon name="OctagonX" size={15} className="mt-0.5 shrink-0 text-danger" />
                  <pre className="m-0 min-w-0 whitespace-pre-wrap break-words font-mono text-xs text-fg-muted">{doc.error}</pre>
                </div>
                {doc.canRepair ? (
                  <div className="mt-3 rounded-lg border border-line bg-raised p-3 text-xs text-fg-muted">
                    <div className="mb-2 font-medium text-fg">This can be repaired</div>
                    <ul className="mb-3 list-disc pl-4">{(doc.repairNotes ?? []).map((n) => <li key={n}>{n}</li>)}</ul>
                    <Button variant="primary" onClick={() => { setBusy(true); ask<LoadResult>('repair', [], onLoaded); }}><Icon name="Wrench" size={13} />Repair and load</Button>
                  </div>
                ) : <p className="mt-3 text-xs text-fg-subtle">Automatic repair could not make sense of this text. Fix the place shown above and it will be read again.</p>}
              </div>
            )}

            {!busy && has && tab === 'tree' && (<>
              <div ref={scrollerRef} role="tree" tabIndex={0} onKeyDown={onTreeKey} onScroll={(e) => setScrollTop((e.target as HTMLDivElement).scrollTop)}
                className="relative min-h-0 flex-1 overflow-auto outline-none scroll-thin">
                <div style={{ height: snap.rows * ROW + 8, position: 'relative' }}>
                  {rowsShown.map((r, n) => {
                    const i = win.start + n;
                    if (i >= snap.rows) return null;
                    const container = r.type === 'object' || r.type === 'array';
                    const isSel = selected === i;
                    const ed = editing && editing.i === i ? editing : null;
                    if (r.type === 'more') return (
                      <div key={i} style={{ position: 'absolute', top: i * ROW, left: 0, right: 0, height: ROW, paddingLeft: 28 + r.depth * 14 }} className="flex items-center">
                        <button type="button" onClick={() => toggle(i)} className="text-2xs text-accent hover:underline">Show more ({num(r.count)} hidden)</button>
                      </div>
                    );
                    return (
                      <div key={i} role="treeitem" aria-expanded={container ? r.open : undefined} aria-selected={isSel}
                        onClick={() => setSelected(i)}
                        className={cn('group flex cursor-default items-center gap-1 whitespace-nowrap pr-2 font-mono text-xs', isSel ? 'bg-accent/10' : 'hover:bg-raised/70', r.hit && !isSel && 'bg-warn/[0.07]')}
                        style={{ position: 'absolute', top: i * ROW, left: 0, right: 0, height: ROW, paddingLeft: 8 + r.depth * 14 }}>
                        {container ? (
                          <button type="button" aria-label={r.open ? 'Collapse' : 'Expand'} onClick={(e) => { e.stopPropagation(); toggle(i); }}
                            className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-fg-subtle hover:bg-hover hover:text-fg">
                            <Icon name={r.open ? 'ChevronDown' : 'ChevronRight'} size={12} />
                          </button>
                        ) : <span className="w-4 shrink-0" />}
                        {r.key !== null && (ed?.kind === 'key'
                          ? <InlineInput initial={ed.text} onCancel={() => setEditing(null)} onCommit={(v) => edit({ op: 'rename', i, key: v })} />
                          : <span title={typeof r.key === 'string' ? 'Double-click to rename' : undefined} onDoubleClick={(e) => { e.stopPropagation(); beginEdit(i, r, 'key'); }}
                              className={cn('shrink-0 rounded-[3px] px-0.5', typeof r.key === 'number' ? 'text-fg-subtle' : 'text-fg')}>
                              <Mark text={String(r.key)} query={typeof r.key === 'string' ? q : ''} />
                            </span>)}
                        {r.key !== null && <span className="shrink-0 text-fg-subtle">:</span>}
                        {ed?.kind === 'value'
                          ? <InlineInput wide initial={ed.text} onCancel={() => setEditing(null)} onCommit={(v) => edit({ op: 'set', i, text: v })} />
                          : <span title={container ? undefined : 'Double-click to edit'} onDoubleClick={(e) => { e.stopPropagation(); if (container) toggle(i); else beginEdit(i, r, 'value'); }}
                              className={cn('min-w-0 flex-1 truncate rounded-[3px] px-0.5', container ? 'text-fg-subtle' : VALUE_TONE[r.type])}>
                              {container ? preview(r) : r.type === 'string' ? <>"<Mark text={r.text} query={q} />"</> : <Mark text={r.text} query={q} />}
                            </span>}
                        {isSel && !ed && (
                          <span className="sticky right-0 flex shrink-0 items-center bg-panel/80">
                            <IconButton label="Copy value" icon="Copy" size={12} className="h-5 w-5" onClick={(e) => { e.stopPropagation(); copyValue(i); }} />
                            <IconButton label="Edit value" icon="Pencil" size={12} className="h-5 w-5" onClick={(e) => { e.stopPropagation(); beginEdit(i, r, 'value'); }} />
                            {i > 0 && <IconButton label="Duplicate" icon="CopyPlus" size={12} className="h-5 w-5" onClick={(e) => { e.stopPropagation(); edit({ op: 'duplicate', i }); }} />}
                            {i > 0 && <IconButton label="Delete" icon="Trash2" size={12} className="h-5 w-5" onClick={(e) => { e.stopPropagation(); edit({ op: 'remove', i }, () => setSelected(Math.max(0, i - 1))); }} />}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="shrink-0 border-t border-line bg-panel px-3 py-1.5">
                <div className="flex flex-wrap items-center gap-1.5 text-2xs">
                  <button type="button" title="Copy JSONPath" onClick={() => copyText(selPath.path, 'Path copied')} className="min-w-0 max-w-[45%] truncate rounded px-1 font-mono text-fg-muted hover:bg-hover hover:text-fg">{selPath.path}</button>
                  <IconButton label="Copy path" icon="Copy" size={12} className="h-6 w-6" onClick={() => copyText(selPath.path, 'Path copied')} />
                  <Button variant="ghost" className="h-6 px-1.5 text-2xs" onClick={() => copyText(selPath.pointer, 'JSON Pointer copied')}>Pointer</Button>
                  {sel && <Badge>{sel.type}</Badge>}
                  <span className="flex-1" />
                  {isContainer && <>
                    <Button variant="ghost" className="h-6 px-1.5 text-2xs" onClick={() => setAdding(adding ? null : { key: '', value: '' })}><Icon name="Plus" size={12} />Add</Button>
                    {sel!.type === 'array' && <TextInput value={sortBy} onChange={(e) => setSortBy(e.target.value)} placeholder="sort by field (a.b)" aria-label="Sort by field" className="h-6 w-[130px] text-2xs" />}
                    <IconButton label={sel!.type === 'array' ? 'Sort items ascending' : 'Sort keys A to Z'} icon="ArrowDownAZ" size={13} className="h-6 w-6" onClick={() => edit({ op: 'sort', i: selected, by: sortBy })} />
                    <IconButton label={sel!.type === 'array' ? 'Sort items descending' : 'Sort keys Z to A'} icon="ArrowUpAZ" size={13} className="h-6 w-6" onClick={() => edit({ op: 'sort', i: selected, by: sortBy, desc: true })} />
                    <IconButton label="Expand everything inside" icon="ChevronsUpDown" size={13} className="h-6 w-6" onClick={() => ask<Snap>('expandAll', [selected], (s) => applySnap(s))} />
                    <IconButton label="Show as table" icon="Table" size={13} className="h-6 w-6" onClick={() => setTab('table')} />
                  </>}
                </div>
                {adding && isContainer && (
                  <form className="mt-1.5 flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); edit({ op: 'add', i: selected, key: adding.key, text: adding.value }); }}>
                    {sel!.type === 'object' && <TextInput autoFocus value={adding.key} onChange={(e) => setAdding({ ...adding, key: e.target.value })} placeholder="key" aria-label="New key" className="h-6 w-[140px] font-mono" />}
                    <TextInput autoFocus={sel!.type === 'array'} value={adding.value} onChange={(e) => setAdding({ ...adding, value: e.target.value })} placeholder={'value: text, 12, true, null, {"a":1} or [1,2]'} aria-label="New value" className="h-6 flex-1 font-mono" />
                    <Button type="submit" variant="primary" className="h-6">Add</Button>
                  </form>
                )}
              </div>
            </>)}

            {!busy && has && tab === 'table' && (tinfo && !tinfo.ok
              ? <Empty icon="Table" title="Nothing to tabulate here" hint={tinfo.reason} />
              : (
                <div ref={tscrollerRef} onScroll={(e) => setTscroll((e.target as HTMLDivElement).scrollTop)} className="relative min-h-0 flex-1 overflow-auto scroll-thin" role="table">
                  <div style={{ width: 64 + cols.length * COLW, minWidth: '100%' }}>
                    <div className="sticky top-0 z-10 flex border-b border-line bg-panel text-2xs font-medium text-fg-muted" style={{ height: TROW }} role="row">
                      <div className="flex w-16 shrink-0 items-center border-r border-line px-2 text-fg-subtle">{tinfo?.sortable ? '#' : 'key'}</div>
                      {cols.map((c, n) => (
                        <button key={c} type="button" role="columnheader" onClick={() => sortTable(n)} title={`Sort by ${c}`}
                          className="flex shrink-0 items-center gap-1 border-r border-line px-2 text-left font-mono hover:bg-hover hover:text-fg" style={{ width: COLW }}>
                          <span className="truncate">{c}</span>
                          {tsort?.col === n && <Icon name={tsort.desc ? 'ArrowDown' : 'ArrowUp'} size={11} className="shrink-0 text-accent" />}
                        </button>
                      ))}
                    </div>
                    <div style={{ height: (tinfo?.total ?? 0) * TROW, position: 'relative' }}>
                      {tpage.page.cells.map((cells, n) => {
                        const i = tpage.start + n;
                        return (
                          <div key={i} role="row" className="flex border-b border-line/60 font-mono text-xs hover:bg-raised/70" style={{ position: 'absolute', top: i * TROW, left: 0, height: TROW, minWidth: '100%' }}>
                            <div className="flex w-16 shrink-0 items-center truncate border-r border-line/60 px-2 text-fg-subtle">{tpage.page.keys[n]}</div>
                            {cells.slice(0, MAX_COLS).map((cell, k) => (
                              <div key={k} role="cell" title={cell} onDoubleClick={() => copyText(cell, 'Cell copied')} className="flex shrink-0 items-center border-r border-line/60 px-2 text-fg" style={{ width: COLW }}>
                                <span className="truncate">{cell}</span>
                              </div>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  {tinfo?.ok && (tinfo.columns.length > MAX_COLS || tinfo.columnsCapped) && (
                    <div className="sticky bottom-0 left-0 border-t border-line bg-panel px-3 py-1 text-2xs text-fg-subtle">Showing the first {MAX_COLS} of {num(tinfo.columns.length)} columns. The CSV download has them all.</div>
                  )}
                </div>
              ))}

            {!busy && has && tab === 'query' && (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-3 py-1.5">
                  <Segmented value={lang} onChange={setLang} items={QUERY_LANGS} />
                  <select value="" aria-label="Examples" onChange={(e) => { const ex = QUERY_EXAMPLES[lang][Number(e.target.value)]; if (ex) setExprs({ ...exprs, [lang]: ex.expr }); }} className={PICK}>
                    <option value="">Examples</option>
                    {QUERY_EXAMPLES[lang].map((ex, n) => <option key={ex.name} value={n}>{ex.name}</option>)}
                  </select>
                  <select value="" aria-label="Saved queries" disabled={!saved.length} onChange={(e) => { const sq = saved[Number(e.target.value)]; if (sq) { setLang(sq.lang); setExprs({ ...exprs, [sq.lang]: sq.expr }); } }} className={PICK}>
                    <option value="">{saved.length ? `Saved (${saved.length})` : 'No saved queries'}</option>
                    {saved.map((sq, n) => <option key={`${sq.lang}:${sq.name}`} value={n}>{sq.name} ({sq.lang})</option>)}
                  </select>
                  <Button variant="ghost" disabled={!expr.trim()} onClick={() => setSaveName(saveName === null ? '' : null)}><Icon name="Bookmark" size={12} />Save</Button>
                  <span className="flex-1" />
                  {lang === 'jsonpath' && <Button variant={showPaths ? 'soft' : 'ghost'} aria-pressed={showPaths} onClick={() => setShowPaths(!showPaths)}>Paths</Button>}
                  <Button variant={cheat ? 'soft' : 'ghost'} aria-pressed={cheat} onClick={() => setCheat(!cheat)}>Cheat sheet</Button>
                  <Button variant="ghost" disabled={!qres || !('ok' in qres)} title="Replace the document with this result. Undo brings it back."
                    onClick={() => ask<Snap>('useResult', [], (s) => { applySnap(s, true); setTab('tree'); setSelected(0); })}>Use as document</Button>
                </div>
                {saveName !== null && (
                  <form className="flex shrink-0 items-center gap-1.5 border-b border-line px-3 py-1.5" onSubmit={(e) => {
                    e.preventDefault();
                    const name = saveName.trim() || expr.trim().slice(0, 40);
                    storeSaved([...saved.filter((q) => !(q.name === name && q.lang === lang)), { name, lang, expr }]);
                    setSaveName(null);
                  }}>
                    <TextInput autoFocus value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="Name for this query" aria-label="Name for this query" className="h-6 flex-1" />
                    <Button type="submit" variant="primary" className="h-6">Save query</Button>
                    {saved.some((q) => q.lang === lang && q.expr === expr) && <Button variant="ghost" className="h-6" onClick={() => { storeSaved(saved.filter((q) => !(q.lang === lang && q.expr === expr))); setSaveName(null); }}>Delete saved</Button>}
                  </form>
                )}
                <textarea value={expr} onChange={(e) => setExprs({ ...exprs, [lang]: e.target.value })} aria-label="Query expression" placeholder={DEFAULT_QUERY[lang]} spellCheck={false}
                  rows={Math.min(8, Math.max(2, expr.split('\n').length))}
                  className="shrink-0 resize-y border-b border-line bg-canvas px-3 py-2 font-mono text-xs text-fg outline-none placeholder:text-fg-subtle focus:bg-raised/40" />
                <div className="shrink-0 border-b border-line px-3 py-1 text-2xs text-fg-subtle">
                  {qres && 'ok' in qres
                    ? <span className="text-fg-muted">{num(qres.ok.count)} {lang === 'jq' ? (qres.ok.count === 1 ? 'output' : 'outputs') : qres.ok.count === 1 ? 'match' : 'matches'} · {formatBytes(qres.ok.chars)} · {qres.ok.ms} ms{qres.ok.truncated ? ' · preview shortened, Copy and Download give the full result' : ''}</span>
                    : qres ? <div role="alert" className="text-danger">{qres.error}{errorPointer(expr, qres.error) && <pre className="m-0 mt-1 overflow-x-auto font-mono text-2xs text-fg-muted">{errorPointer(expr, qres.error)}</pre>}</div>
                      : <span>Type an expression to query the document.</span>}
                </div>
                <div className="flex min-h-0 flex-1">
                  <div className="min-h-0 min-w-0 flex-1">
                    <Suspense fallback={null}><CodeEditor value={qres && 'ok' in qres ? qres.ok.text : ''} language="json" readOnly /></Suspense>
                  </div>
                  {cheat && (
                    <div className="w-[300px] shrink-0 overflow-auto border-l border-line bg-panel p-2 scroll-thin" aria-label="Cheat sheet">
                      <div className="eyebrow mb-1.5 px-1">{QUERY_LANGS.find((l) => l.value === lang)!.label} cheat sheet</div>
                      {QUERY_CHEATS[lang].map(([syntax, meaning]) => (
                        <button key={syntax} type="button" title="Copy" onClick={() => copyText(syntax, 'Copied')} className="block w-full rounded px-1 py-1 text-left hover:bg-hover">
                          <code className="block font-mono text-2xs text-accent">{syntax}</code>
                          <span className="block text-2xs text-fg-muted">{meaning}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex h-7 shrink-0 items-center gap-3 border-t border-line bg-panel px-3 text-2xs text-fg-subtle">
              {has && stats ? (<>
                <span className="whitespace-nowrap">{num(stats.nodes)} values</span>
                <span className="whitespace-nowrap">{num(stats.keys)} keys</span>
                <span className="whitespace-nowrap">{num(stats.objects)} objects</span>
                <span className="whitespace-nowrap">{num(stats.arrays)} arrays</span>
                <span className="whitespace-nowrap">depth {stats.depth}</span>
                <span className="ml-auto whitespace-nowrap">{formatBytes(size)}</span>
              </>) : <span>{size ? formatBytes(size) : 'Empty'}</span>}
            </div>
          </div>
        </Panel>
      </PanelGroup>
    </div>
  );
}
