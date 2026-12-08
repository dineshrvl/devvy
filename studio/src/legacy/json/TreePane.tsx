/** The tree with its search bar and view options. Used by JSON Tree View and JSON Path Finder. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { IconButton, PaneHead, Select, Switch, TextInput, cn } from '@/kit';
import type { JsonClient } from './client';
import { isSuperseded } from './client';
import { toPointer, type Row, type Seg } from './core';
import { JsonTree, type JsonDoc, type TreeHandle } from './ui';

export interface TreeView { q: string; caseSensitive: boolean; regex: boolean; keys: boolean; values: boolean; filter: boolean; sortKeys: boolean; types: boolean; level: number }
export const DEFAULT_VIEW: TreeView = { q: '', caseSensitive: false, regex: false, keys: true, values: true, filter: false, sortKeys: false, types: false, level: 2 };

const LEVELS = [1, 2, 3, 4, 5, 6, 8, 10].map((n) => ({ value: String(n), label: `Level ${n}` }));

function Toggle({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return <label className="flex items-center gap-1.5 whitespace-nowrap text-2xs text-fg-muted"><Switch checked={on} onChange={set} />{label}</label>;
}
function Chip({ label, title, on, set }: { label: string; title: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <button type="button" title={title} aria-pressed={on} onClick={() => set(!on)}
      className={cn('h-6 shrink-0 rounded border px-1.5 font-mono text-2xs', on ? 'border-accent/40 bg-accent/10 text-accent' : 'border-line text-fg-subtle hover:text-fg')}>
      {label}
    </button>
  );
}

export function TreePane({ client, doc, view, onView, selected, onSelect, title = 'Tree', reveal }: {
  client: JsonClient | null; doc: JsonDoc; view: TreeView; onView: (patch: Partial<TreeView>) => void;
  selected: string | null; onSelect: (path: Seg[], row: Row) => void; title?: string;
  /** Scroll the tree to a path. Pass a new object each time. */
  reveal?: { path: Seg[] } | null;
}) {
  const tree = useRef<TreeHandle>(null);
  const [found, setFound] = useState<{ matches: Seg[][]; total: number; truncated: boolean; key: string }>({ matches: [], total: 0, truncated: false, key: '' });
  const [at, setAt] = useState(0);
  const [error, setError] = useState('');
  const ok = !!doc.info?.ok;

  useEffect(() => {
    if (!client || !ok) { setFound({ matches: [], total: 0, truncated: false, key: '' }); return; }
    const spec = { q: view.q, caseSensitive: view.caseSensitive, regex: view.regex, keys: view.keys, values: view.values };
    const key = `${doc.version}|${JSON.stringify(spec)}`;
    if (view.regex && view.q) { try { new RegExp(view.q); } catch (e) { setError(String((e as Error).message)); return; } }
    setError('');
    const t = setTimeout(() => {
      client.call<{ matches: Seg[][]; total: number; truncated: boolean }>('search', { slot: doc.slot, spec }, `search:${doc.slot}`)
        .then((r) => { setFound({ ...r, key }); setAt(0); if (r.matches.length) tree.current?.reveal(r.matches[0]); })
        .catch((e) => { if (!isSuperseded(e)) setError(String(e.message ?? e)); });
    }, view.q ? 250 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, ok, doc.slot, doc.version, view.q, view.caseSensitive, view.regex, view.keys, view.values]);

  // open the chosen level whenever a new document arrives
  useEffect(() => { if (ok && view.level > 1) tree.current?.expandTo(view.level); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [doc.version, ok]);

  useEffect(() => { if (reveal) tree.current?.reveal(reveal.path); }, [reveal]);

  const matchSet = useMemo(() => new Set(found.matches.map(toPointer)), [found]);
  const go = (d: number) => {
    if (!found.matches.length) return;
    const i = (at + d + found.matches.length) % found.matches.length;
    setAt(i); tree.current?.reveal(found.matches[i]);
  };
  const current = found.matches[at] ? toPointer(found.matches[at]) : null;

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-panel">
      <PaneHead title={title} right={<>
        <IconButton label="Previous match" keys="Shift+Enter" icon="ArrowUp" disabled={!found.matches.length} onClick={() => go(-1)} />
        <IconButton label="Next match" keys="Enter" icon="ArrowDown" disabled={!found.matches.length} onClick={() => go(1)} />
      </>}>
        <span className={cn('truncate text-2xs', error ? 'text-danger' : 'text-fg-subtle')} title={error || undefined}>
          {error || (view.q ? (found.total ? `${at + 1} of ${found.total.toLocaleString()}${found.total > found.matches.length ? ` (first ${found.matches.length.toLocaleString()} reachable)` : ''}` : 'No matches') : '')}
        </span>
      </PaneHead>
      {/* Search and view controls wrap onto more lines in a narrow pane instead of running off its edge. */}
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-line bg-panel px-2 py-1">
        <TextInput value={view.q} onChange={(e) => onView({ q: e.target.value })} placeholder="Search keys and values" className="h-6 min-w-[140px] flex-1 basis-40"
          onKeyDown={(e) => { if (e.key === 'Enter') go(e.shiftKey ? -1 : 1); }} aria-label="Search the tree" />
        <div className="flex items-center gap-1">
          <Chip label="Aa" title="Match case" on={view.caseSensitive} set={(v) => onView({ caseSensitive: v })} />
          <Chip label=".*" title="Regular expression" on={view.regex} set={(v) => onView({ regex: v })} />
          <Chip label="key" title="Search in keys" on={view.keys} set={(v) => onView({ keys: v || !view.values })} />
          <Chip label="val" title="Search in values" on={view.values} set={(v) => onView({ values: v || !view.keys })} />
        </div>
      </div>
      <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-panel px-3 py-1">
        <div className="flex items-center gap-1">
          <Select value={String(view.level)} onChange={(v) => { onView({ level: Number(v) }); tree.current?.expandTo(Number(v)); }} choices={LEVELS} className="h-6 w-[92px]" />
          <IconButton label="Expand to the chosen level" icon="ChevronsUpDown" disabled={!ok} onClick={() => tree.current?.expandTo(view.level)} />
          <IconButton label="Collapse all" icon="ChevronsDownUp" disabled={!ok} onClick={() => tree.current?.collapseAll()} />
        </div>
        <Toggle label="Only matches" on={view.filter} set={(v) => onView({ filter: v })} />
        <Toggle label="Sort keys" on={view.sortKeys} set={(v) => onView({ sortKeys: v })} />
        <Toggle label="Types" on={view.types} set={(v) => onView({ types: v })} />
      </div>
      <div className="min-h-0 flex-1">
        <JsonTree ref={tree} client={client} slot={doc.slot} version={ok ? doc.version : -1} sortKeys={view.sortKeys} showTypes={view.types}
          filtered={view.filter && !!view.q && found.total > 0} filterKey={found.key} matches={matchSet} current={current} selected={selected} onSelect={onSelect} />
      </div>
    </div>
  );
}

import { Empty } from '@/kit';
import type { Preview } from './engine';
import { OutputPane, PathCard } from './ui';

/** Paths and value of the node picked in the tree. */
export function NodeDetail({ client, doc, path }: { client: JsonClient | null; doc: JsonDoc; path: Seg[] | null }) {
  const [node, setNode] = useState<(Preview & { row: Row }) | null>(null);
  useEffect(() => {
    if (!client || !path || !doc.info?.ok) { setNode(null); return; }
    let live = true;
    client.call<Preview & { row: Row }>('node', { slot: doc.slot, path }, `node:${doc.slot}`).then((n) => { if (live) setNode(n); }, () => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, doc.slot, doc.version, path && toPointer(path)]);
  if (!path || !node) return <div className="h-full bg-panel"><Empty icon="Route" title="Pick a node" hint="Click a row in the tree to see its JSONPath, JSON Pointer, JavaScript accessor and value." /></div>;
  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <div className="shrink-0 border-b border-line p-2"><PathCard path={path} /></div>
      <div className="min-h-0 flex-1">
        <OutputPane title="Value" client={client} result={node} filename="value.json"
          head={<span className="truncate text-2xs text-fg-subtle">{node.row.t}{node.row.t === 'array' ? ` · ${node.row.n.toLocaleString()} items` : node.row.t === 'object' ? ` · ${node.row.n.toLocaleString()} keys` : node.row.t === 'string' ? ` · ${node.row.n.toLocaleString()} characters` : ''}</span>} />
      </div>
    </div>
  );
}
