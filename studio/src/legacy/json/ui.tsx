/**
 * UI shared by the JSON screens: the worker client hook, a JSON input pane that takes text,
 * files and drops (large files stay in the worker), an output pane that shows a capped
 * preview with Copy and Download of the full result, and a virtualised tree whose rows are
 * fetched from the worker a page at a time.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode } from 'react';
import Editor from '@monaco-editor/react';
import { toast } from 'sonner';
import { Badge, Button, CopyButton, Empty, Icon, IconButton, Note, PaneHead, Select, cn, copyText, download, editorOptions, formatBytes, readOnlyEditorOptions, useAppTheme } from '@/kit';
import type { LegacyTab } from '@/tabState';
import { JsonClient, isSuperseded } from './client';
import { EDITABLE_BYTES, type DocInfo, type Preview } from './engine';
import { toAccessor, toJsonPath, toPointer, type Row, type Seg } from './core';

/* ------------------------------------------------------------------------------------------ */
/* Hooks                                                                                       */
/* ------------------------------------------------------------------------------------------ */

export function useJsonClient(): JsonClient | null {
  const [client, setClient] = useState<JsonClient | null>(null);
  useEffect(() => { const c = new JsonClient(); setClient(c); return () => c.dispose(); }, []);
  return client;
}

type SetTabs = (next: LegacyTab[] | ((prev: LegacyTab[]) => LegacyTab[])) => void;
/** Largest input kept in the tab state. Bigger inputs are not restored after a restart. */
export const PERSIST_CHARS = 200_000;

/** Save a patch of the tab's data shortly after the last change, always merged into what is there. */
export function usePersist(tab: LegacyTab, setTabs: SetTabs) {
  const pending = useRef<Record<string, any>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabId = tab.tabId;
  const flush = useCallback(() => {
    timer.current = null;
    const patch = pending.current; pending.current = {};
    if (!Object.keys(patch).length) return;
    setTabs((prev) => prev.map((t) => (t.tabId === tabId ? { ...t, data: { ...t.data, ...patch } } : t)));
  }, [setTabs, tabId]);
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); flush(); } }, [flush]);
  return useCallback((patch: Record<string, any>) => {
    Object.assign(pending.current, patch);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 400);
  }, [flush]);
}
export const persistable = (text: string) => (text.length <= PERSIST_CHARS ? text : '');

export interface JsonDoc {
  slot: string; text: string; setText: (t: string) => void;
  /** Set when a file too large for the editor is loaded: it lives in the worker only. */
  big: { name: string; size: number; head: string } | null;
  name: string; info: DocInfo | null; loading: boolean;
  /** Goes up every time the worker holds a new document (or none). */
  version: number;
  openFile: (f: File) => void; clear: () => void;
}

export function useJsonDoc(client: JsonClient | null, slot: string, initial = '', opts: { stats?: boolean } = {}): JsonDoc {
  const [text, setTextState] = useState(initial);
  const [big, setBig] = useState<JsonDoc['big']>(null);
  const [name, setName] = useState('');
  const [info, setInfo] = useState<DocInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [version, setVersion] = useState(0);
  const stats = !!opts.stats;

  useEffect(() => {
    if (!client || big) return;
    if (!text.trim()) { setInfo(null); setLoading(false); client.call('drop', { slot }).then(() => setVersion((v) => v + 1), () => {}); return; }
    setLoading(true);
    const t = setTimeout(() => {
      client.call<DocInfo>('load', { slot, text, stats }, `load:${slot}`)
        .then((r) => { setInfo(r); setLoading(false); setVersion((v) => v + 1); })
        .catch((e) => { if (!isSuperseded(e)) { setInfo({ ok: false, bytes: text.length, error: { message: String(e.message ?? e) } }); setLoading(false); } });
    }, text.length > 300_000 ? 600 : 250);
    return () => clearTimeout(t);
  }, [client, slot, text, big, stats]);
  useEffect(() => () => { client?.call('drop', { slot }).catch(() => {}); }, [client, slot]);

  const setText = useCallback((t: string) => { setBig(null); setTextState(t); }, []);
  const openFile = useCallback((f: File) => {
    setName(f.name);
    if (f.size <= EDITABLE_BYTES) { f.text().then((t) => { setBig(null); setTextState(t); }, () => toast.error(`Could not read ${f.name}`)); return; }
    if (!client) return;
    setBig({ name: f.name, size: f.size, head: '' }); setTextState(''); setLoading(true); setInfo(null);
    client.call<DocInfo>('load', { slot, file: f, stats }, `load:${slot}`)
      .then((r) => { setInfo(r); setBig({ name: f.name, size: f.size, head: r.head ?? '' }); setLoading(false); setVersion((v) => v + 1); })
      .catch((e) => { if (!isSuperseded(e)) { setInfo({ ok: false, bytes: f.size, error: { message: String(e.message ?? e) } }); setLoading(false); } });
  }, [client, slot, stats]);
  const clear = useCallback(() => { setBig(null); setName(''); setTextState(''); }, []);
  return { slot, text, setText, big, name, info, loading, version, openFile, clear };
}

/* ------------------------------------------------------------------------------------------ */
/* Input pane                                                                                  */
/* ------------------------------------------------------------------------------------------ */

const KIND_LABEL = { json: 'JSON', jsonc: 'JSON with comments', jsonl: 'JSON Lines' } as const;

export function DocStatus({ doc }: { doc: JsonDoc }) {
  const { info, loading } = doc;
  if (loading) return <span className="text-2xs text-fg-subtle">Reading...</span>;
  if (!info) return null;
  if (!info.ok) return <span className="truncate text-2xs text-danger" title={info.error?.message}>Not valid{info.error?.line ? `: line ${info.error.line}, column ${info.error.column}` : ''}</span>;
  return (
    <span className="flex min-w-0 items-center gap-1.5 truncate text-2xs text-fg-subtle">
      {info.kind && info.kind !== 'json' && <Badge tone="info">{KIND_LABEL[info.kind]}</Badge>}
      <span className="truncate">
        {info.type === 'array' ? `${info.count!.toLocaleString()} items` : info.type === 'object' ? `${info.count!.toLocaleString()} keys` : info.type}
        {' · '}{formatBytes(info.bytes)}{info.nodes ? ` · ${info.nodes.toLocaleString()} nodes · depth ${info.depth}` : ''}
      </span>
    </span>
  );
}

export function JsonSource({ doc, client, title = 'JSON', sample, right, onRemove, compact }: {
  doc: JsonDoc; client: JsonClient | null; title?: string; sample?: string; right?: ReactNode; onRemove?: () => void; compact?: boolean;
}) {
  const { monacoTheme } = useAppTheme();
  const fileRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const format = async () => {
    if (!client || !doc.info?.ok || doc.big) return;
    try { doc.setText(await client.call<string>('pretty', { slot: doc.slot })); } catch (e) { if (!isSuperseded(e)) toast.error(String((e as Error).message)); }
  };
  const err = doc.info && !doc.info.ok ? doc.info.error : null;
  return (
    <div className={cn('relative flex h-full min-h-0 min-w-0 flex-col bg-panel', over && 'ring-1 ring-inset ring-accent')}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) doc.openFile(f); }}>
      <PaneHead title={title} right={<>
        {right}
        {!compact && sample && !doc.text && !doc.big && <Button variant="ghost" onClick={() => doc.setText(sample)}>Sample</Button>}
        <IconButton label="Open a file (or drop one here)" icon="FolderOpen" onClick={() => fileRef.current?.click()} />
        <IconButton label="Format" icon="Braces" disabled={!doc.info?.ok || !!doc.big} onClick={format} />
        <IconButton label="Clear" icon="Eraser" disabled={!doc.text && !doc.big} onClick={doc.clear} />
        {onRemove && <IconButton label="Remove this input" icon="X" onClick={onRemove} />}
      </>}>
        {doc.name && <span className="max-w-[40%] truncate font-mono text-2xs text-fg-muted" title={doc.name}>{doc.name}</span>}
        <DocStatus doc={doc} />
      </PaneHead>
      <input ref={fileRef} type="file" accept=".json,.jsonl,.ndjson,.jsonc,.json5,.txt,.geojson,.har,application/json,text/plain" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) doc.openFile(f); e.target.value = ''; }} />
      <div className="min-h-0 flex-1">
        {doc.big ? (
          <div className="flex h-full min-h-0 flex-col">
            <Note className="m-2" tone="info">
              {doc.big.name} is {formatBytes(doc.big.size)}. It is held outside the editor so the screen stays responsive; the whole file is used.
              The first part is shown below, read-only.
            </Note>
            <pre className="scroll-thin m-0 min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-all px-3 pb-3 font-mono text-2xs text-fg-muted">{doc.big.head.slice(0, 20_000)}</pre>
          </div>
        ) : (
          <Editor value={doc.text} language="json" theme={monacoTheme} onChange={(v) => doc.setText(v ?? '')}
            options={{ ...editorOptions, placeholder: 'Paste JSON, JSON Lines or JSON with comments, or drop a file' } as any} />
        )}
      </div>
      {err && (
        <div className="shrink-0 border-t border-line bg-danger/10 px-3 py-1.5 font-mono text-2xs text-danger">
          {err.message}{err.line ? ` (line ${err.line}, column ${err.column})` : ''}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Output pane                                                                                 */
/* ------------------------------------------------------------------------------------------ */

export async function fullResult(client: JsonClient | null, result: Preview | null): Promise<string> {
  if (!result) return '';
  if (!result.truncated || !client) return result.preview;
  return client.call<string>('full', { key: result.key });
}

export function OutputPane({ title = 'Output', client, result, error, busy, language = 'json', filename, type = 'application/json', head, right, empty }: {
  title?: string; client: JsonClient | null; result: Preview | null; error?: string | null; busy?: boolean; language?: string;
  filename: string; type?: string; head?: ReactNode; right?: ReactNode; empty?: ReactNode;
}) {
  const { monacoTheme } = useAppTheme();
  const has = !!result && !error;
  const copy = async () => { try { await copyText(await fullResult(client, result)); } catch { toast.error('Too large to copy. Use Download.'); } };
  const save = async () => download(new Blob([await fullResult(client, result)], { type: `${type};charset=utf-8` }), filename);
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-panel">
      <PaneHead title={title} right={<>
        {right}
        <IconButton label="Copy" icon="Copy" disabled={!has} onClick={copy} />
        <IconButton label={`Download ${filename}`} icon="Download" disabled={!has} onClick={save} />
      </>}>
        {/* Scrolls in a narrow tab instead of running under the Copy and Download buttons. */}
        <div className="scroll-thin flex min-w-0 flex-1 items-center gap-2 overflow-x-auto" data-testid="output-head">
          {busy && <span className="shrink-0 text-2xs text-fg-subtle">Working...</span>}
          {head}
        </div>
      </PaneHead>
      {has && result!.truncated && (
        <div className="shrink-0 border-b border-line bg-raised px-3 py-1 text-2xs text-fg-muted">
          Showing the first {formatBytes(result!.preview.length)} of {formatBytes(result!.chars)}. Copy and Download give the full result.
        </div>
      )}
      <div className="min-h-0 flex-1">
        {error ? <div className="p-3"><Note tone="danger"><span className="whitespace-pre-wrap font-mono">{error}</span></Note></div>
          : has ? <Editor value={result!.preview} language={result!.truncated ? 'plaintext' : language} theme={monacoTheme} options={readOnlyEditorOptions as any} />
          : (empty ?? <Empty icon="Braces" title="No output yet" hint="The result appears here as soon as there is valid input." />)}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Tree                                                                                        */
/* ------------------------------------------------------------------------------------------ */

const PAGE = 200;
const ROW_H = 22;
type Page = { rows: Row[]; total: number; offset: number };
type Line =
  | { kind: 'node'; ptr: string; path: Seg[]; row: Row; depth: number; open: boolean }
  | { kind: 'pager'; ptr: string; path: Seg[]; depth: number; dir: -1 | 1; from: number; to: number; total: number }
  | { kind: 'loading'; ptr: string; depth: number };

export interface TreeHandle { expandTo: (depth: number) => void; collapseAll: () => void; reveal: (path: Seg[]) => void }
export interface TreeProps {
  client: JsonClient | null; slot: string; version: number;
  sortKeys?: boolean; filtered?: boolean; showTypes?: boolean;
  /** Pointers of search matches, to highlight. */
  matches?: Set<string>; current?: string | null;
  selected?: string | null; onSelect?: (path: Seg[], row: Row) => void;
  /** Changes whenever the filter set in the worker changes, so pages are fetched again. */
  filterKey?: string;
}

const VALUE_TONE: Record<string, string> = { string: 'text-ok', number: 'text-info', boolean: 'text-warn', null: 'text-fg-subtle' };

export const JsonTree = forwardRef<TreeHandle, TreeProps>(function JsonTree(
  { client, slot, version, sortKeys, filtered, showTypes, matches, current, selected, onSelect, filterKey }, ref) {
  const [root, setRoot] = useState<Row | null>(null);
  const [pages, setPages] = useState<Map<string, Page>>(new Map());
  const [expanded, setExpanded] = useState<Set<string>>(new Set(['']));
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(600);
  const box = useRef<HTMLDivElement>(null);
  const asked = useRef(new Set<string>());
  const gen = useRef(0);
  const wantScroll = useRef<string | null>(null);

  // new document, order or filter: forget every page
  useEffect(() => {
    gen.current++; asked.current = new Set(); setPages(new Map());
    if (!client) return;
    const g = gen.current;
    client.call<Row>('root', { slot }).then((r) => { if (g === gen.current) setRoot(r); }, () => { if (g === gen.current) setRoot(null); });
  }, [client, slot, version, sortKeys, filtered, filterKey]);
  useEffect(() => { setExpanded(new Set([''])); }, [slot, version]);

  const fetchPage = useCallback((path: Seg[], offset: number) => {
    if (!client) return Promise.resolve();
    const ptr = toPointer(path); const g = gen.current;
    asked.current.add(ptr);
    return client.call<Page>('children', { slot, path, offset, limit: PAGE, sortKeys, filtered }).then((p) => {
      if (g !== gen.current) return;
      setPages((prev) => new Map(prev).set(ptr, p));
    }, () => {});
  }, [client, slot, sortKeys, filtered]);

  useEffect(() => {
    const el = box.current; if (!el) return;
    const measure = () => setHeight(el.clientHeight || 600);
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const lines = useMemo(() => {
    const out: Line[] = [];
    if (!root) return out;
    const emit = (path: Seg[], ptr: string, depth: number) => {
      const page = pages.get(ptr);
      if (!page) { out.push({ kind: 'loading', ptr, depth }); return; }
      if (page.offset > 0) out.push({ kind: 'pager', ptr, path, depth, dir: -1, from: Math.max(0, page.offset - PAGE), to: page.offset - 1, total: page.total });
      for (const row of page.rows) {
        const p = [...path, row.k]; const cp = ptr + toPointer([row.k]);
        const container = row.t === 'object' || row.t === 'array';
        const open = container && expanded.has(cp);
        out.push({ kind: 'node', ptr: cp, path: p, row, depth, open });
        if (open && row.n > 0) emit(p, cp, depth + 1);
      }
      const end = page.offset + page.rows.length;
      if (end < page.total) out.push({ kind: 'pager', ptr, path, depth, dir: 1, from: end, to: Math.min(page.total, end + PAGE) - 1, total: page.total });
    };
    const open = expanded.has('');
    out.push({ kind: 'node', ptr: '', path: [], row: root, depth: 0, open });
    if (open && root.n > 0) emit([], '', 1);
    return out;
  }, [root, pages, expanded]);

  // fetch pages that are visible but missing
  useEffect(() => {
    for (const l of lines) if (l.kind === 'loading' && !asked.current.has(l.ptr)) {
      const path = l.ptr ? l.ptr.split('/').slice(1).map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~')) : [];
      // recover number segments from the node line that owns this page
      const owner = lines.find((x) => x.kind === 'node' && x.ptr === l.ptr) as Extract<Line, { kind: 'node' }> | undefined;
      void fetchPage(owner ? owner.path : path, 0);
    }
  }, [lines, fetchPage]);

  useEffect(() => {
    if (!wantScroll.current) return;
    const i = lines.findIndex((l) => l.kind === 'node' && l.ptr === wantScroll.current);
    if (i < 0) return;
    wantScroll.current = null;
    const top = i * ROW_H; const el = box.current;
    if (el && (top < el.scrollTop || top > el.scrollTop + el.clientHeight - ROW_H * 2)) el.scrollTop = Math.max(0, top - el.clientHeight / 3);
  }, [lines]);

  const toggle = (ptr: string) => setExpanded((prev) => { const n = new Set(prev); if (n.has(ptr)) n.delete(ptr); else n.add(ptr); return n; });

  useImperativeHandle(ref, () => ({
    collapseAll: () => setExpanded(new Set([''])),
    expandTo: (depth: number) => {
      if (!client) return;
      client.call<{ pointers: string[]; truncated: boolean }>('expand', { slot, depth }).then((r) => {
        setExpanded(new Set(['', ...r.pointers]));
        if (r.truncated) toast.message('Expanded the first 3,000 containers. Open the rest as you go.');
      }, () => {});
    },
    reveal: (path: Seg[]) => {
      if (!client) return;
      const g = gen.current;
      client.call<number[]>('locate', { slot, path, sortKeys, filtered }).then(async (pos) => {
        if (g !== gen.current) return;
        const open = new Set<string>(['']);
        for (let i = 0; i < path.length; i++) {
          const parent = path.slice(0, i);
          const want = Math.floor((pos[i] ?? 0) / PAGE) * PAGE;
          const have = pages.get(toPointer(parent));
          if (!have || have.offset !== want) await fetchPage(parent, want);
          if (i < path.length - 1) open.add(toPointer(path.slice(0, i + 1)));
        }
        if (g !== gen.current) return;
        setExpanded((prev) => new Set([...prev, ...open]));
        wantScroll.current = toPointer(path);
        setPages((p) => new Map(p)); // re-run the scroll effect even when nothing else changed
      }, () => {});
    },
  }), [client, slot, sortKeys, filtered, pages, fetchPage]);

  const start = Math.max(0, Math.floor(scrollTop / ROW_H) - 10);
  const end = Math.min(lines.length, Math.ceil((scrollTop + height) / ROW_H) + 10);

  if (!root) return <Empty icon="ListTree" title="Nothing to show" hint="Add valid JSON to see it as a tree." />;
  return (
    <div ref={box} className="scroll-thin h-full overflow-auto font-mono text-xs" onScroll={(e) => setScrollTop((e.target as HTMLDivElement).scrollTop)} role="tree">
      <div style={{ height: lines.length * ROW_H, position: 'relative' }}>
        {lines.slice(start, end).map((l, i) => {
          const top = (start + i) * ROW_H; const pad = 8 + l.depth * 14;
          if (l.kind === 'loading') return <div key={`l${l.ptr}`} className="absolute left-0 right-0 text-fg-subtle" style={{ top, height: ROW_H, paddingLeft: pad + 16, lineHeight: `${ROW_H}px` }}>Loading...</div>;
          if (l.kind === 'pager') return (
            <button key={`p${l.ptr}${l.dir}`} type="button" onClick={() => void fetchPage(l.path, l.from)}
              className="absolute left-0 right-0 text-left text-accent hover:bg-hover" style={{ top, height: ROW_H, paddingLeft: pad + 16, lineHeight: `${ROW_H}px` }}>
              {l.dir < 0 ? 'Previous' : 'Next'} items {l.from.toLocaleString()} to {l.to.toLocaleString()} of {l.total.toLocaleString()}
            </button>
          );
          const { row } = l; const container = row.t === 'object' || row.t === 'array';
          const isMatch = matches?.has(l.ptr); const isCurrent = current === l.ptr; const isSel = selected === l.ptr;
          return (
            <div key={`n${l.ptr}`} role="treeitem" aria-expanded={container ? l.open : undefined} aria-selected={isSel}
              className={cn('group absolute left-0 right-0 flex cursor-default items-center whitespace-nowrap pr-2 hover:bg-hover',
                isSel && 'bg-accent/10', isMatch && !isSel && 'bg-warn/10', isCurrent && 'outline outline-1 -outline-offset-1 outline-warn')}
              style={{ top, height: ROW_H, paddingLeft: pad }}
              onClick={() => { onSelect?.(l.path, row); }}
              onDoubleClick={() => container && toggle(l.ptr)}>
              <button type="button" tabIndex={-1} aria-label={l.open ? 'Collapse' : 'Expand'}
                className={cn('flex h-4 w-4 shrink-0 items-center justify-center text-fg-subtle hover:text-fg', (!container || row.n === 0) && 'invisible')}
                onClick={(e) => { e.stopPropagation(); toggle(l.ptr); }}>
                <Icon name={l.open ? 'ChevronDown' : 'ChevronRight'} size={12} />
              </button>
              <span className={cn(typeof row.k === 'number' ? 'text-fg-subtle' : 'text-fg')}>{l.depth === 0 ? '$' : String(row.k)}</span>
              <span className="mr-1.5 text-fg-subtle">:</span>
              {container
                ? <span className="text-fg-subtle">{row.t === 'array' ? `[ ${row.n.toLocaleString()} ${row.n === 1 ? 'item' : 'items'} ]` : `{ ${row.n.toLocaleString()} ${row.n === 1 ? 'key' : 'keys'} }`}</span>
                : <span className={cn('truncate', VALUE_TONE[row.t])}>{row.t === 'string' ? `"${row.v}${row.n > row.v.length ? '...' : ''}"` : row.v}</span>}
              {showTypes && <span className="ml-2 shrink-0 rounded border border-line px-1 text-[10px] text-fg-subtle">{row.t}{row.t === 'string' && row.n > 40 ? ` ${row.n.toLocaleString()}` : ''}</span>}
              <span className="ml-auto hidden shrink-0 items-center gap-1 pl-2 group-hover:flex">
                <RowAction label="Copy JSONPath" icon="Route" onClick={() => copyText(toJsonPath(l.path), 'Path copied')} />
                <RowAction label="Copy key" icon="KeyRound" onClick={() => copyText(String(l.depth === 0 ? '$' : row.k), 'Key copied')} />
                <RowAction label="Copy value" icon="Copy" onClick={() => client?.call<string>('value', { slot, path: l.path }).then((v) => copyText(v, 'Value copied'), () => {})} />
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
});

function RowAction({ label, icon, onClick }: { label: string; icon: string; onClick: () => void }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={(e) => { e.stopPropagation(); onClick(); }}
      className="flex h-[18px] w-[18px] items-center justify-center rounded bg-raised text-fg-subtle hover:text-fg">
      <Icon name={icon} size={11} />
    </button>
  );
}

/** JSONPath, JSON Pointer and JavaScript accessor of one node, each with Copy. */
export function PathCard({ path }: { path: Seg[] }) {
  const rows = [
    { label: 'JSONPath', value: toJsonPath(path) },
    { label: 'JSON Pointer', value: toPointer(path) || '(root: empty string)', copy: toPointer(path) },
    { label: 'JavaScript', value: toAccessor(path) },
    { label: 'jq', value: path.length ? path.map((s) => (typeof s === 'number' ? `[${s}]` : /^[A-Za-z_]\w*$/.test(s) ? `.${s}` : `[${JSON.stringify(s)}]`)).join('').replace(/^\[/, '.[') : '.' },
  ];
  return (
    <div className="divide-y divide-line rounded-lg border border-line bg-panel">
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-2 px-2.5 py-1">
          <span className="w-24 shrink-0 text-2xs text-fg-subtle">{r.label}</span>
          <code className="min-w-0 flex-1 truncate font-mono text-xs text-fg" title={r.value}>{r.value}</code>
          <CopyButton text={r.copy ?? r.value} label={`Copy ${r.label}`} />
        </div>
      ))}
    </div>
  );
}

/** A text field that suggests the field paths found in the data. */
export function PathInput({ value, onChange, fields, placeholder = 'field.path', className, listId }: {
  value: string; onChange: (v: string) => void; fields: string[]; placeholder?: string; className?: string; listId: string;
}) {
  return (
    <>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} list={listId} spellCheck={false}
        className={cn('h-7 w-full min-w-0 rounded-md border border-line bg-raised px-2 font-mono text-xs text-fg placeholder:text-fg-subtle hover:border-line-strong focus:border-accent/60 focus:outline-none', className)} />
      <datalist id={listId}>{fields.map((f) => <option key={f} value={f} />)}</datalist>
    </>
  );
}

export function useFields(client: JsonClient | null, slot: string, version: number, at = ''): string[] {
  const [fields, setFields] = useState<string[]>([]);
  useEffect(() => {
    if (!client) return;
    let live = true;
    client.call<string[]>('fields', { slot, at }).then((f) => { if (live) setFields(f); }, () => { if (live) setFields([]); });
    return () => { live = false; };
  }, [client, slot, version, at]);
  return fields;
}

/** A drop-down that runs an action instead of holding a value (Examples, History). */
export function PickMenu({ label, items, onPick, className }: { label: string; items: { value: string; label: string }[]; onPick: (value: string) => void; className?: string }) {
  const NONE = '\u0000none';
  return <Select value={NONE} onChange={(v) => { if (v !== NONE) onPick(v); }} choices={[{ value: NONE, label }, ...items]} className={cn('h-6 w-[110px]', className)} />;
}
