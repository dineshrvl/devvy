/**
 * Database Studio: saved connections and their schema on the left, query tabs on the right (editor on
 * top, results below). The engine does the work (backend/studio/db_routes.py): it holds one connection per
 * query tab (and one for the tree), closes them when the tab closes, when the screen goes away and when
 * they sit idle, and is the one that enforces read-only connections and asks before destructive statements.
 * The checks here only answer sooner.
 */
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { Badge, Button, Empty, Icon, IconButton, Segmented, Select } from '~/components/ui';
import { Panel, PanelGroup } from '~/components/panels';
import { Handle } from '~/workbench/Workbench';
import { cn, formatBytes } from '~/lib/util';
import { engineDownHint } from '~/platform/host';
import { screenStart, useScreenState } from '~/state/screenState';
import * as api from './_dbApi';
import { DbApiError } from './_dbApi';
import { DbResults } from './_DbResults';
import { askName, confirmStatements, editConnection } from './_DbConnectionDialog';
import type { EditorHandle, Words } from './_DbEditor';
import { sqlIdent } from './_grid';
import {
  DEFAULT_LIMIT, DEFAULT_TIMEOUT, KINDS, MAX_LIMIT, addHistory, checkStatements, clearHistory, completionWords, describeConnection, loadConnections,
  loadHistory, loadSaved, newConnection, newSaved, pathKey, saveConnections, saveSaved,
  type DbConnection, type HistoryEntry, type QueryError, type ResultSet, type SavedQuery, type TreeNode,
} from './_dbModel';

const DbEditor = lazy(() => import('./_DbEditor'));

interface QueryTab {
  id: string; title: string; connectionId: string; sql: string; limit: number; timeout: number;
  results: ResultSet[]; error: QueryError | null; ms?: number; notice?: string; running: boolean; queryId: string;
}

const LIMITS = [100, 500, 1000, 5000, 10_000, 50_000, MAX_LIMIT];
const TIMEOUTS = [10, 30, 60, 300, 900, 3600];
const MAX_TABS = 20;
const COMPACT_PX = 720;
const SQL_KINDS = new Set(['postgres', 'mysql', 'sqlite', 'duckdb', 'clickhouse']);

const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const blankTab = (connectionId: string, n: number, sql = '', title = `Query ${n}`): QueryTab =>
  ({ id: `tab_${rid()}`, title, connectionId, sql, limit: DEFAULT_LIMIT, timeout: DEFAULT_TIMEOUT, results: [], error: null, running: false, queryId: '' });
const treeSession = (connId: string) => `tree_${connId}`;

/** Tabs a saved item (or a copied tab) starts with; checked field by field. */
function tabsFromSaved(raw: Record<string, unknown> | undefined): { tabs: QueryTab[]; active: number } | null {
  const list = Array.isArray(raw?.tabs) ? raw!.tabs as Record<string, unknown>[] : null;
  if (!list?.length) return null;
  const tabs = list.slice(0, MAX_TABS).map((t, i) => {
    const b = blankTab(typeof t?.connectionId === 'string' ? t.connectionId : '', i + 1, typeof t?.sql === 'string' ? t.sql : '', typeof t?.title === 'string' && t.title ? t.title : `Query ${i + 1}`);
    if (typeof t?.limit === 'number' && LIMITS.includes(t.limit)) b.limit = t.limit;
    if (typeof t?.timeout === 'number' && TIMEOUTS.includes(t.timeout)) b.timeout = t.timeout;
    return b;
  });
  const active = typeof raw?.active === 'number' && raw.active >= 0 && raw.active < tabs.length ? raw.active : 0;
  return { tabs, active };
}

/** A query that shows a table, collection or key, for double-clicking it in the tree. */
function previewQuery(c: DbConnection, path: string[], n: TreeNode): string {
  const q = (s: string) => sqlIdent(s, c.kind === 'mysql' || c.kind === 'clickhouse' ? 'mysql' : 'standard');
  switch (c.kind) {
    case 'postgres': case 'duckdb': return `SELECT * FROM ${q(path[1] ?? 'public')}.${q(n.name)} LIMIT 100;`;
    case 'mysql': case 'clickhouse': return `SELECT * FROM ${q(path[0])}.${q(n.name)} LIMIT 100;`;
    case 'sqlite': return `SELECT * FROM ${path[0] && path[0] !== 'main' ? `${q(path[0])}.` : ''}${q(n.name)} LIMIT 100;`;
    case 'mongodb': return `db.getCollection(${JSON.stringify(n.name)}).find({}).limit(100)`;
    case 'redis': {
      const k = /[\s"'\\]/.test(n.name) ? JSON.stringify(n.name) : n.name;
      return { hash: `HGETALL ${k}`, list: `LRANGE ${k} 0 99`, set: `SMEMBERS ${k}`, zset: `ZRANGE ${k} 0 99 WITHSCORES`, stream: `XRANGE ${k} - + COUNT 100`, ReJSON: `JSON.GET ${k}` }[n.detail] ?? `GET ${k}`;
    }
  }
}

const KIND_ICON: Record<string, string> = { database: 'Database', schema: 'FolderTree', table: 'Table', view: 'Eye', collection: 'Layers', column: 'Columns3', key: 'Key', note: 'Info' };

export default function DatabaseStudioView({ tabId }: ToolViewProps) {
  const [conns, setConns] = useState<DbConnection[]>(() => loadConnections());
  const start = useMemo(() => tabsFromSaved(screenStart(tabId)), [tabId]);
  const [tabs, setTabs] = useState<QueryTab[]>(() => start?.tabs ?? [blankTab(loadConnections()[0]?.id ?? '', 1)]);
  const [active, setActive] = useState(() => start?.active ?? 0);
  const [side, setSide] = useState<'connections' | 'history' | 'saved'>('connections');
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const [saved, setSaved] = useState<SavedQuery[]>(() => loadSaved());
  const [available, setAvailable] = useState<api.Available | null>(null);
  const [engineError, setEngineError] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [closedFolders, setClosedFolders] = useState<Set<string>>(new Set());
  const [nodes, setNodes] = useState<Record<string, TreeNode[]>>({});
  const [treeState, setTreeState] = useState<Record<string, { loading?: boolean; error?: string }>>({});
  const [addonNeeded, setAddonNeeded] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1200);
  const compact = width < COMPACT_PX;
  const [leftOpen, setLeftOpen] = useState<boolean | null>(null);
  const showLeft = leftOpen ?? !compact;
  const addonAt = useRef(0);
  const editors = useRef(new Map<string, EditorHandle>());
  const tabsRef = useRef(tabs); tabsRef.current = tabs;
  const connsRef = useRef(conns); connsRef.current = conns;
  const nodesRef = useRef(nodes); nodesRef.current = nodes;

  const tab = tabs[Math.min(active, tabs.length - 1)];
  const conn = conns.find((c) => c.id === tab?.connectionId);
  const folders = useMemo(() => [...new Set(conns.map((c) => c.folder).filter(Boolean))].sort(), [conns]);

  useScreenState(tabId, { tabs: tabs.map((t) => ({ title: t.title, connectionId: t.connectionId, sql: t.sql, limit: t.limit, timeout: t.timeout })), active });

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    api.providers().then((a) => { setAvailable(a); setEngineError(''); }).catch((e) => setEngineError((e as Error).message));
  }, []);

  // Connections are closed when the screen goes away (the engine also closes idle ones and all at shutdown).
  useEffect(() => () => {
    for (const t of tabsRef.current) void api.close({ sessionId: t.id });
    for (const c of connsRef.current) void api.close({ sessionId: treeSession(c.id) });
  }, []);

  const persistConns = (list: DbConnection[]) => { setConns(list); saveConnections(list); };
  const patchTab = useCallback((id: string, p: Partial<QueryTab>) => setTabs((ts) => ts.map((t) => (t.id === id ? { ...t, ...p } : t))), []);

  const fail = (e: unknown): string => {
    // (Not again right after the add-on was installed: the error is then shown as it is.)
    if (e instanceof DbApiError && e.status === 424 && Date.now() - addonAt.current > 10_000) setAddonNeeded('duckdb');
    return (e as Error).message;
  };

  // ------------------------------------------------------------------ tree

  const loadLevel = async (c: DbConnection, path: string[]) => {
    const key = pathKey(c.id, path);
    setTreeState((s) => ({ ...s, [key]: { loading: true } }));
    try {
      const list = await api.tree(treeSession(c.id), c, path);
      setNodes((n) => ({ ...n, [key]: list }));
      setTreeState((s) => ({ ...s, [key]: {} }));
    } catch (e) {
      setTreeState((s) => ({ ...s, [key]: { error: fail(e) } }));
    }
  };
  const loadLevelRef = useRef(loadLevel); loadLevelRef.current = loadLevel;
  const treeStateRef = useRef(treeState); treeStateRef.current = treeState;
  const toggle = (c: DbConnection, path: string[]) => {
    const key = pathKey(c.id, path);
    const open = expanded.has(key);
    setExpanded((s) => { const n = new Set(s); if (open) n.delete(key); else n.add(key); return n; });
    if (!open && !nodes[key]) void loadLevel(c, path);
    // Collapsing a connection closes the connection the tree used.
    if (open && path.length === 0) void api.close({ sessionId: treeSession(c.id) });
  };
  const refreshConnection = (c: DbConnection) => {
    setNodes((n) => Object.fromEntries(Object.entries(n).filter(([k]) => !k.startsWith(`${c.id}\u0000`) && k !== c.id)));
    setExpanded((s) => new Set([...s].filter((k) => !k.startsWith(`${c.id}\u0000`))));
    void loadLevel(c, []);
    setExpanded((s) => new Set(s).add(pathKey(c.id, [])));
  };

  /** The add-on is in place: read again the parts of the tree that failed for want of it. */
  const addonReady = useCallback(() => {
    addonAt.current = Date.now();
    setAddonNeeded('');
    void api.providers().then(setAvailable).catch(() => {});
    for (const [key, st] of Object.entries(treeStateRef.current)) {
      if (!st.error) continue;
      const [id, ...path] = key.split('\u0000');
      const c = connsRef.current.find((x) => x.id === id);
      if (c) void loadLevelRef.current(c, path);
    }
  }, []);

  const words = useCallback((): Words => {
    const id = tabsRef.current.find((t) => t.id === tab?.id)?.connectionId ?? '';
    const mine = Object.fromEntries(Object.entries(nodesRef.current).filter(([k]) => k === id || k.startsWith(`${id}\u0000`)).map(([k, v]) => [k.split('\u0000').slice(1).join('\u0000'), v]));
    return completionWords(mine);
  }, [tab?.id]);

  // ------------------------------------------------------------------ tabs

  const openTab = (connectionId: string, sql = '', title?: string) => {
    if (tabs.length >= MAX_TABS) return;
    const n = tabs.length + 1;
    setTabs((ts) => [...ts, blankTab(connectionId, n, sql, title)]);
    setActive(tabs.length);
    if (compact) setLeftOpen(false);
  };
  const closeTab = (i: number) => {
    const t = tabs[i];
    if (t.running) void api.cancel(t.queryId);
    void api.close({ sessionId: t.id });
    editors.current.delete(t.id);
    const rest = tabs.filter((_, j) => j !== i);
    setTabs(rest.length ? rest : [blankTab(t.connectionId, 1)]);
    setActive((a) => Math.max(0, Math.min(a > i ? a - 1 : a, rest.length - 1)));
  };
  const setTabConnection = (id: string) => {
    void api.close({ sessionId: tab.id });
    patchTab(tab.id, { connectionId: id, results: [], error: null, notice: undefined });
  };

  // ------------------------------------------------------------------ run

  const run = async (explain = false, confirmed = false, text?: string) => {
    if (!tab || tab.running) return;
    const t = tab;
    const c = conns.find((x) => x.id === t.connectionId);
    const sql = text ?? (editors.current.get(t.id)?.selection() || t.sql);
    const err = (message: string, status = 400) => patchTab(t.id, { results: [], error: { message, statement: '', index: 0, status }, ms: undefined, notice: undefined });
    if (!c) { err('Choose a connection for this tab first.'); return; }
    if (!sql.trim()) { err('There is nothing to run. Type a query, or select the part to run.'); return; }
    const check = checkStatements(c.kind, sql);
    if (c.readOnly && !explain && SQL_KINDS.has(c.kind) && check.writes.length) {
      err(`This connection is read-only, so only queries that read are run. Refused: ${check.writes[0].slice(0, 200)}. Turn off Read-only in the connection's settings to change data.`, 403);
      return;
    }
    if (!confirmed && !explain && check.confirm.length) {
      if (!(await confirmStatements(check.confirm, c.name))) return;
      confirmed = true;
    }
    const queryId = `q_${rid()}`;
    patchTab(t.id, { running: true, queryId, error: null, notice: undefined });
    const t0 = performance.now();
    try {
      const a = await api.query({ sessionId: t.id, queryId, connection: c, sql, limit: t.limit, timeout: t.timeout, confirmed, explain });
      if (a.needsConfirm?.length) {
        patchTab(t.id, { running: false });
        if (await confirmStatements(a.needsConfirm, c.name)) await runConfirmed(sql, explain);
        return;
      }
      patchTab(t.id, { running: false, results: a.results, error: a.error ?? null, ms: a.ms, notice: a.notice });
      setHistory(addHistory({ connectionId: c.id, sql, at: Date.now(), ms: a.ms, rows: a.results.reduce((s, r) => s + (r.kind === 'status' ? Math.max(0, r.affected ?? 0) : r.rowCount), 0), ok: !a.error, error: a.error?.message.slice(0, 300) }));
    } catch (e) {
      const status = e instanceof DbApiError ? e.status : 0;
      patchTab(t.id, { running: false, results: [], error: { message: fail(e), statement: '', index: 0, status }, ms: performance.now() - t0 });
    }
  };
  // A second pass once the user confirmed what the engine asked about (it reads the tab afresh).
  const runRef = useRef(run); runRef.current = run;
  const runConfirmed = (sql: string, explain: boolean) => runRef.current(explain, true, sql);

  const cancelRun = () => { if (tab?.running) void api.cancel(tab.queryId); };

  const saveQuery = async () => {
    if (!tab) return;
    const name = await askName('Save query', tab.title.startsWith('Query ') ? '' : tab.title);
    if (!name) return;
    const list = [newSaved(name, tab.connectionId, tab.sql), ...saved.filter((q) => q.name !== name)];
    setSaved(list); saveSaved(list);
    patchTab(tab.id, { title: name });
  };

  // ------------------------------------------------------------------ connections

  const addConnection = async () => {
    const r = await editConnection(newConnection(), true, folders);
    if (!r) return;
    persistConns([...conns, r.connection]);
    if (!tab.connectionId) patchTab(tab.id, { connectionId: r.connection.id });
  };
  const edit = async (c: DbConnection) => {
    const r = await editConnection(c, false, folders);
    if (!r) return;
    persistConns(conns.map((x) => (x.id === c.id ? r.connection : x)));
    // Settings changed: open connections are closed, the tree is read again when opened.
    await api.close({ connectionId: c.id });
    setNodes((n) => Object.fromEntries(Object.entries(n).filter(([k]) => k !== c.id && !k.startsWith(`${c.id}\u0000`))));
    setExpanded((s) => new Set([...s].filter((k) => k !== c.id && !k.startsWith(`${c.id}\u0000`))));
  };
  const duplicate = async (c: DbConnection) => {
    const copy = { ...c, id: newConnection(c.kind).id, name: `${c.name} (copy)` };
    persistConns([...conns, copy]);
    await api.copySecrets(c.id, copy.id).catch(() => {});
  };
  const remove = async (c: DbConnection) => {
    const ok = await confirmDelete(c.name);
    if (!ok) return;
    persistConns(conns.filter((x) => x.id !== c.id));
    await api.close({ connectionId: c.id });
    await api.deleteSecrets(c.id).catch(() => {});
  };

  // ------------------------------------------------------------------ render

  const grouped = useMemo(() => {
    const m = new Map<string, DbConnection[]>();
    for (const c of [...conns].sort((a, b) => a.name.localeCompare(b.name))) m.set(c.folder, [...(m.get(c.folder) ?? []), c]);
    return [...m.entries()].sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)));
  }, [conns]);

  const renderNodes = (c: DbConnection, path: string[], depth: number): React.ReactNode => {
    const key = pathKey(c.id, path);
    const st = treeState[key];
    const list = nodes[key];
    const pad = { paddingLeft: 8 + depth * 12 };
    if (st?.loading && !list) return <div className="py-1 text-[11px] text-fg-subtle" style={pad}>Loading...</div>;
    if (st?.error) return <div className="break-words py-1 pr-2 text-[11px] text-danger" style={pad} role="alert">{st.error} <button type="button" className="underline" onClick={() => void loadLevel(c, path)}>Retry</button></div>;
    if (!list) return null;
    if (!list.length) return <div className="py-1 text-[11px] text-fg-subtle" style={pad}>Empty</div>;
    return list.map((n, i) => {
      const p = [...path, n.name];
      const k = pathKey(c.id, p);
      const open = expanded.has(k);
      const leaf = n.leaf;
      const previewable = ['table', 'view', 'collection', 'key'].includes(n.kind);
      return (
        <div key={`${i}:${n.name}`}>
          <div className={cn('group flex h-6 min-w-0 items-center gap-1 pr-1 text-xs hover:bg-hover', n.kind === 'note' && 'italic text-fg-subtle')} style={pad}
            role="treeitem" aria-expanded={leaf ? undefined : open} aria-label={`${n.kind} ${n.name}`}
            onDoubleClick={() => previewable && openTab(c.id, previewQuery(c, path, n), n.name)}>
            <button type="button" className="flex min-w-0 flex-1 items-center gap-1 text-left" onClick={() => !leaf && toggle(c, p)} disabled={leaf}>
              <Icon name={leaf ? 'Dot' : open ? 'ChevronDown' : 'ChevronRight'} size={12} className="shrink-0 text-fg-subtle" />
              <Icon name={KIND_ICON[n.kind] ?? 'Circle'} size={12} className={cn('shrink-0', n.pk ? 'text-warn' : 'text-fg-subtle')} />
              <span className="min-w-0 truncate">{n.name}</span>
              {n.detail && <span className="min-w-0 shrink truncate text-[10.5px] text-fg-subtle">{n.detail}</span>}
              {n.fk && <span className="shrink-0 text-[10px] text-info" title={`References ${n.fk}`}>→ {n.fk}</span>}
            </button>
            {previewable && <IconButton label={`Show ${n.name}`} icon="Play" size={12} className="h-5 w-5 opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={() => openTab(c.id, previewQuery(c, path, n), n.name)} />}
          </div>
          {open && !leaf && renderNodes(c, p, depth + 1)}
        </div>
      );
    });
  };

  const leftPane = (
    <aside className={cn('flex min-h-0 flex-col border-r border-line bg-panel', compact ? 'absolute inset-y-0 left-0 z-30 w-[min(300px,86%)] shadow-pop' : 'w-[260px] shrink-0')} aria-label="Connections">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line px-2">
        <Segmented aria-label="Side panel" value={side} onChange={setSide} className="min-w-0 flex-1"
          items={[{ value: 'connections', label: 'Connections' }, { value: 'history', label: 'History' }, { value: 'saved', label: 'Saved' }]} />
        <IconButton label="Hide the side panel" icon="PanelLeftClose" onClick={() => setLeftOpen(false)} />
      </div>
      {side === 'connections' && (
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden py-1 scroll-thin" role="tree" aria-label="Connections and schema">
          <div className="px-2 pb-1"><Button className="w-full" onClick={() => void addConnection()}><Icon name="Plus" size={13} />New connection</Button></div>
          {!conns.length && <div className="px-3 py-2 text-xs text-fg-subtle">No connections yet. Add one for PostgreSQL, MySQL or MariaDB, ClickHouse, SQLite, DuckDB (or CSV, Parquet and Excel files), MongoDB or Redis.</div>}
          {grouped.map(([folder, list]) => {
            const closed = closedFolders.has(folder);
            return (
              <div key={folder || '\u0000'}>
                {folder && (
                  <button type="button" className="flex h-6 w-full items-center gap-1 px-2 text-[11px] font-medium uppercase tracking-wide text-fg-subtle hover:text-fg"
                    onClick={() => setClosedFolders((s) => { const n = new Set(s); if (closed) n.delete(folder); else n.add(folder); return n; })} aria-expanded={!closed}>
                    <Icon name={closed ? 'Folder' : 'FolderOpen'} size={12} /><span className="truncate">{folder}</span><span className="ml-auto">{list.length}</span>
                  </button>
                )}
                {!closed && list.map((c) => {
                  const key = pathKey(c.id, []);
                  const open = expanded.has(key);
                  const missing = available && available[c.kind] === false;
                  return (
                    <div key={c.id}>
                      <div className={cn('group flex min-w-0 items-center gap-1 pr-1 hover:bg-hover', tab?.connectionId === c.id && 'bg-accent/5')} style={{ paddingLeft: folder ? 14 : 6 }}
                        role="treeitem" aria-expanded={open} aria-label={`Connection ${c.name}`}>
                        <button type="button" className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left" onClick={() => toggle(c, [])} title={describeConnection(c)}>
                          <Icon name={open ? 'ChevronDown' : 'ChevronRight'} size={12} className="shrink-0 text-fg-subtle" />
                          <Icon name={KINDS[c.kind].icon} size={14} className="shrink-0 text-accent" />
                          <span className="flex min-w-0 flex-col">
                            <span className="flex min-w-0 items-center gap-1 text-xs"><span className="truncate">{c.name}</span>{c.readOnly && <Icon name="Lock" size={11} className="shrink-0 text-fg-subtle" aria-label="read-only" />}</span>
                            <span className="truncate text-[10.5px] text-fg-subtle">{missing ? 'Driver not available in this engine' : describeConnection(c)}</span>
                          </span>
                        </button>
                        <div className="flex shrink-0 items-center opacity-60 group-hover:opacity-100 focus-within:opacity-100">
                          <IconButton label={`New query on ${c.name}`} icon="SquarePen" size={13} className="h-6 w-6" onClick={() => openTab(c.id, '', undefined)} />
                          {open && <IconButton label="Refresh" icon="RefreshCw" size={13} className="h-6 w-6" onClick={() => refreshConnection(c)} />}
                          <IconButton label={`Edit ${c.name}`} icon="Settings2" size={13} className="h-6 w-6" onClick={() => void edit(c)} />
                          <IconButton label={`Duplicate ${c.name}`} icon="CopyPlus" size={13} className="h-6 w-6" onClick={() => void duplicate(c)} />
                          <IconButton label={`Delete ${c.name}`} icon="Trash2" size={13} className="h-6 w-6" onClick={() => void remove(c)} />
                        </div>
                      </div>
                      {open && <div role="group">{renderNodes(c, [], folder ? 2 : 1)}</div>}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
      {side === 'history' && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex h-8 shrink-0 items-center justify-between px-2 text-[11px] text-fg-subtle">
            <span>Last {history.length} queries, newest first</span>
            {history.length > 0 && <Button variant="ghost" onClick={() => { clearHistory(); setHistory([]); }}>Clear</Button>}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden scroll-thin">
            {!history.length && <div className="px-3 py-2 text-xs text-fg-subtle">Queries you run are listed here.</div>}
            {history.map((h) => {
              const c = conns.find((x) => x.id === h.connectionId);
              return (
                <button key={h.id} type="button" onClick={() => openTab(h.connectionId, h.sql)} title={h.error || h.sql.slice(0, 500)}
                  className="flex w-full min-w-0 flex-col gap-0.5 border-b border-line px-2 py-1.5 text-left hover:bg-hover">
                  <span className="w-full truncate font-mono text-[11px]">{h.sql.replace(/\s+/g, ' ').slice(0, 200)}</span>
                  <span className="flex w-full min-w-0 items-center gap-1.5 text-[10.5px] text-fg-subtle">
                    <Icon name={h.ok ? 'Check' : 'X'} size={10} className={h.ok ? 'text-accent' : 'text-danger'} />
                    <span className="truncate">{c?.name ?? 'deleted connection'}</span>
                    <span className="ml-auto shrink-0">{h.ok ? `${h.rows.toLocaleString()} rows · ` : ''}{new Date(h.at).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      {side === 'saved' && (
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden scroll-thin">
          {!saved.length && <div className="px-3 py-2 text-xs text-fg-subtle">Save a query with Save in the toolbar to keep it here. To keep the whole tab in a collection, right-click its tab and choose Save to collection… (Alt+S).</div>}
          {saved.map((q) => (
            <div key={q.id} className="group flex min-w-0 items-center gap-1 border-b border-line pr-1 hover:bg-hover">
              <button type="button" className="flex min-w-0 flex-1 flex-col px-2 py-1.5 text-left" onClick={() => openTab(q.connectionId, q.sql, q.name)}>
                <span className="truncate text-xs">{q.name}</span>
                <span className="truncate font-mono text-[10.5px] text-fg-subtle">{q.sql.replace(/\s+/g, ' ').slice(0, 120)}</span>
              </button>
              <IconButton label={`Delete ${q.name}`} icon="Trash2" size={13} className="h-6 w-6" onClick={() => { const l = saved.filter((x) => x.id !== q.id); setSaved(l); saveSaved(l); }} />
            </div>
          ))}
        </div>
      )}
    </aside>
  );

  const language = conn ? KINDS[conn.kind].language : 'sql';
  return (
    <div ref={rootRef} className="relative flex h-full min-h-0 w-full min-w-0 overflow-hidden bg-canvas" data-testid="database-studio">
      {showLeft && leftPane}
      {showLeft && compact && <div className="absolute inset-0 z-20 bg-black/20" onClick={() => setLeftOpen(false)} aria-hidden />}
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line bg-panel px-1">
          {!showLeft && <IconButton label="Show connections" icon="PanelLeftOpen" onClick={() => setLeftOpen(true)} />}
          <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]" role="tablist" aria-label="Query tabs">
            {tabs.map((t, i) => (
              <div key={t.id} className={cn('group flex h-7 max-w-[180px] shrink-0 items-center rounded-md pl-2 pr-0.5 text-xs', i === active ? 'bg-raised text-fg shadow-sm' : 'text-fg-muted hover:bg-hover')}>
                <button type="button" role="tab" aria-selected={i === active} onClick={() => setActive(i)} className="flex min-w-0 items-center gap-1">
                  {t.running && <Icon name="Loader" size={11} className="shrink-0 animate-spin" />}
                  <span className="truncate">{t.title}</span>
                </button>
                <IconButton label={`Close ${t.title}`} icon="X" size={12} className="h-5 w-5" onClick={() => closeTab(i)} />
              </div>
            ))}
          </div>
          <IconButton label="New query tab" icon="Plus" onClick={() => openTab(tab?.connectionId ?? conns[0]?.id ?? '')} disabled={tabs.length >= MAX_TABS} />
        </div>

        {engineError && <div className="shrink-0 border-b border-line bg-warn/10 px-3 py-1.5 text-xs" role="alert">{engineError} {engineDownHint()}</div>}
        {addonNeeded && <AddonPrompt name={addonNeeded} onReady={addonReady} onClose={() => setAddonNeeded('')} />}

        {tab && (
          <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line bg-panel px-2 py-1">
            <div className="w-[min(220px,100%)] min-w-[140px]">
              <Select value={tab.connectionId && conn ? tab.connectionId : ''} onChange={setTabConnection}
                choices={[...(conn ? [] : [{ value: '', label: tab.connectionId ? 'Connection not on this device' : 'Choose a connection' }]), ...conns.map((c) => ({ value: c.id, label: c.name }))]} />
            </div>
            {conn?.readOnly && <Badge tone="info">read-only</Badge>}
            <Button variant="primary" onClick={() => void run()} disabled={tab.running} title="Run the selection, or everything (Ctrl+Enter)"><Icon name="Play" size={13} />Run</Button>
            {conn && SQL_KINDS.has(conn.kind) && <Button onClick={() => void run(true)} disabled={tab.running} title="Show how the database would run it (Ctrl+Shift+E)"><Icon name="ListTree" size={13} />Explain</Button>}
            {tab.running && <Button variant="danger" onClick={cancelRun}><Icon name="Square" size={12} />Cancel</Button>}
            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              <label className="flex items-center gap-1 text-[11px] text-fg-subtle">Rows
                <Select value={String(tab.limit)} onChange={(v) => patchTab(tab.id, { limit: Number(v) })} className="w-[84px]" choices={LIMITS.map((n) => ({ value: String(n), label: n.toLocaleString() }))} />
              </label>
              <label className="flex items-center gap-1 text-[11px] text-fg-subtle">Time
                <Select value={String(tab.timeout)} onChange={(v) => patchTab(tab.id, { timeout: Number(v) })} className="w-[76px]" choices={TIMEOUTS.map((s) => ({ value: String(s), label: s < 60 ? `${s} s` : s < 3600 ? `${s / 60} min` : '1 hour' }))} />
              </label>
              <IconButton label="Save query" icon="Bookmark" onClick={() => void saveQuery()} />
            </div>
          </div>
        )}

        {tab && (
          <div className="min-h-0 flex-1">
            <PanelGroup direction="vertical" autoSaveId="database-studio-split">
              <Panel defaultSize={40} minSize={15}>
                <div className="h-full min-h-0 bg-panel">
                  <Suspense fallback={<div className="h-full bg-panel" />}>
                    <DbEditor key={tab.id} value={tab.sql} onChange={(v) => patchTab(tab.id, { sql: v })} language={language} path={tab.id} words={words}
                      onRun={() => void runRef.current()} onExplain={() => void runRef.current(true)} handle={(h) => editors.current.set(tab.id, h)} />
                  </Suspense>
                </div>
              </Panel>
              <Handle />
              <Panel defaultSize={60} minSize={20}>
                <div className="h-full min-h-0 bg-canvas">
                  <DbResults results={tab.results} error={tab.error} ms={tab.ms} notice={tab.notice} kind={conn?.kind ?? 'postgres'} running={tab.running}
                    fileBase={(tab.title || 'query').replace(/[^\p{L}\p{N}_-]+/gu, '_')} />
                </div>
              </Panel>
            </PanelGroup>
          </div>
        )}
        {!tab && <Empty icon="Database" title="No query tab" />}
      </main>
    </div>
  );
}

function confirmDelete(name: string): Promise<boolean> {
  return import('~/connect/mount').then(({ openDialog, Modal }) => openDialog<boolean>((close) => (
    <Modal title="Delete connection?" onClose={() => close(false)} width="min(420px,94vw)"
      footer={<><Button variant="ghost" onClick={() => close(false)}>Cancel</Button><Button variant="primary" className="bg-danger" onClick={() => close(true)}>Delete</Button></>}>
      <div className="p-4 text-xs text-fg-muted">Delete <b className="text-fg">{name}</b>? Its saved password and keys are removed from the keychain. Saved queries and history stay.</div>
    </Modal>
  )));
}

/** The prompt to download an engine add-on (DuckDB) the first time it is needed, with progress. */
function AddonPrompt({ name, onReady, onClose }: { name: string; onReady: () => void; onClose: () => void }) {
  const [a, setA] = useState<api.Addon | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api.addon(name).then(setA).catch((e) => setErr((e as Error).message)); }, [name]);
  useEffect(() => {
    if (a?.state !== 'downloading') { if (a?.state === 'installed' || a?.state === 'bundled') onReady(); return; }
    const t = setTimeout(() => { api.addon(name).then(setA).catch((e) => setErr((e as Error).message)); }, 500);
    return () => clearTimeout(t);
  }, [a, name, onReady]);
  const install = () => api.installAddon(name).then(setA).catch((e) => setErr((e as Error).message));
  const pct = a && a.total ? Math.round((a.done / a.total) * 100) : 0;
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-info/10 px-3 py-2 text-xs" role="status">
      <Icon name="PackagePlus" size={14} className="text-info" />
      <span className="min-w-0 flex-1">
        {a ? <>{a.title} is downloaded the first time it is used{a.size ? ` (${formatBytes(a.size)})` : ''}, then kept on this computer. {a.licence} licence, version {a.version}.</> : 'Checking the add-on...'}
        {a?.state === 'unavailable' && ' It is not available for this computer.'}
        {a?.state === 'failed' && <span className="text-danger"> The download failed: {a.error}</span>}
        {err && <span className="text-danger"> {err}</span>}
      </span>
      {a?.state === 'downloading'
        ? <span className="flex items-center gap-2"><span className="h-1.5 w-28 overflow-hidden rounded bg-line"><span className="block h-full bg-accent" style={{ width: `${pct}%` }} /></span>{pct}%</span>
        : a && a.state !== 'unavailable' && <Button variant="primary" onClick={() => void install()}><Icon name="Download" size={13} />{a.state === 'failed' ? 'Try again' : 'Download'}</Button>}
      <IconButton label="Dismiss" icon="X" onClick={onClose} />
    </div>
  );
}
