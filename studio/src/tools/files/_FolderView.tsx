import { useEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { chooseAgain, oneOf, seedOver, strings } from '~/state/screenSeed';
import { Button, Empty, Icon, IconButton, Segmented, TextInput } from '~/components/ui';
import { cn, copyText, downloadText, formatBytes, toCsv } from '~/lib/util';
import { createHasher, findDuplicates } from './_hash';
import { buildTree, byExtension, folderStats, largestFiles, type FileEntry, type TreeNode } from './_folder';

type Tab = 'tree' | 'largest' | 'types' | 'dupes';
interface DupeGroup { hash: string; size: number; paths: string[] }
const CHILD_LIMIT = 300;

/** Walks dropped folders with the file system entry API so nested files are included. */
async function readDropped(items: DataTransferItemList): Promise<FileEntry[]> {
  const out: FileEntry[] = [];
  const roots = [...items].map((i) => (i as any).webkitGetAsEntry?.()).filter(Boolean);
  const walk = async (entry: any): Promise<void> => {
    if (entry.isFile) {
      const f: File = await new Promise((res, rej) => entry.file(res, rej));
      out.push({ path: String(entry.fullPath).replace(/^\//, ''), size: f.size, modified: f.lastModified, file: f });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (;;) {
        const batch: any[] = await new Promise((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const e of batch) await walk(e);
      }
    }
  };
  for (const r of roots) { try { await walk(r); } catch { /* unreadable entry: skip it */ } }
  return out;
}

function Bar({ share }: { share: number }) {
  return <div className="h-1.5 w-full overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-accent/70" style={{ width: `${Math.max(0.5, Math.min(100, share * 100))}%` }} /></div>;
}
/** Listings up to this many files are saved with the tab (names, sizes and dates; never the files). */
const SAVE_ENTRIES = 5000;
const isEntries = (v: unknown) => Array.isArray(v) && v.every((e) => e && typeof e.path === 'string' && Number.isFinite(e.size) && (e.modified === undefined || Number.isFinite(e.modified)));
const isDupes = (v: unknown) => Array.isArray(v) && v.every((g) => g && typeof g.hash === 'string' && Number.isFinite(g.size) && strings(g.paths));
const pct = (v: number) => `${(v * 100).toFixed(v >= 0.1 ? 0 : 1)}%`;

export default function FolderView({ entry, tabId }: ToolViewProps) {
  // Saved: the listing (up to 5,000 files: paths, sizes and dates), the duplicate groups found, the view and the filter.
  // The files themselves are not kept: comparing contents again needs the folder chosen again.
  const [seed] = useState(() => {
    const st = screenStart(tabId);
    return st ? seedOver({ entries: null as FileEntry[] | null, folder: '', tab: 'tree' as Tab, query: '', dupes: null as DupeGroup[] | null }, st,
      { entries: isEntries, tab: oneOf(['tree', 'largest', 'types', 'dupes']), dupes: isDupes }) : undefined;
  });
  const [entries, setEntries] = useState<FileEntry[] | null>(seed?.entries ?? null);
  const [tab, setTab] = useState<Tab>(seed?.tab ?? (entry === 'folder-inspector' ? 'types' : 'tree'));
  const [open, setOpen] = useState<Set<string>>(() => new Set(seed?.entries ? [''] : []));
  const [query, setQuery] = useState(seed?.query ?? '');
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const [dupes, setDupes] = useState<DupeGroup[] | null>(seed?.entries ? seed.dupes : null);
  const savedEntries = useMemo(() => (entries && entries.length <= SAVE_ENTRIES ? entries.map((e) => ({ path: e.path, size: e.size, modified: e.modified })) : null), [entries]);
  const folderName = useMemo(() => {
    if (!entries) return seed?.folder ?? '';
    const top = entries[0]?.path.split('/')[0] ?? '';
    return top && entries.every((e) => e.path.startsWith(`${top}/`)) ? top : 'the folder';
  }, [entries]); // eslint-disable-line react-hooks/exhaustive-deps
  useScreenState(tabId, { entries: savedEntries, folder: folderName, tab, query, dupes: savedEntries ? dupes : null });
  /** A listing brought back from a saved tab has no files to read. */
  const noFiles = !!entries?.length && !entries.some((e) => e.file);
  const [scan, setScan] = useState<{ done: number; total: number; current: string } | null>(null);
  const [scanError, setScanError] = useState('');
  const scanStop = useRef<AbortController | null>(null);
  useEffect(() => () => scanStop.current?.abort(), []);

  /** Hashes only files that share a size with another file, in chunks in a background worker. */
  const findDupes = async (list: FileEntry[]) => {
    scanStop.current?.abort();
    const ctl = new AbortController();
    scanStop.current = ctl;
    setDupes(null); setScanError(''); setScan({ done: 0, total: 0, current: '' });
    const hasher = createHasher();
    try {
      const groups = await findDuplicates(list.filter((e) => e.file), (e) => e.file!, hasher, (done, total, cur) => setScan({ done, total, current: cur.path }), ctl.signal);
      setDupes(groups.map((g) => ({ hash: g[0].hash, size: g[0].size, paths: g.map((x) => x.item.path).sort() })));
    } catch (e) { if ((e as Error).name !== 'AbortError') setScanError((e as Error).message || 'The files could not be read.'); }
    finally { hasher.close(); if (scanStop.current === ctl) { scanStop.current = null; setScan(null); } }
  };

  const take = (list: FileEntry[]) => {
    scanStop.current?.abort(); setDupes(null); setScanError('');
    setEntries(list);
    const tree = buildTree(list);
    setOpen(new Set([tree.path]));
  };
  const onPick = (files: FileList | null) => {
    if (!files?.length) return;
    take([...files].map((f) => ({ path: (f as any).webkitRelativePath || f.name, size: f.size, modified: f.lastModified, file: f })));
  };
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault(); setOver(false); setBusy(true);
    try {
      let list = await readDropped(e.dataTransfer.items);
      if (!list.length) list = [...e.dataTransfer.files].map((f) => ({ path: f.name, size: f.size, modified: f.lastModified, file: f }));
      if (list.length) take(list);
    } finally { setBusy(false); }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries && q ? entries.filter((e) => e.path.toLowerCase().includes(q)) : entries ?? [];
  }, [entries, query]);
  const tree = useMemo(() => buildTree(filtered), [filtered]);
  const stats = useMemo(() => folderStats(filtered), [filtered]);
  const types = useMemo(() => byExtension(filtered), [filtered]);
  const largest = useMemo(() => largestFiles(filtered, 200), [filtered]);

  const rows = useMemo(() => {
    const out: { node: TreeNode; depth: number; parentSize: number; more?: number }[] = [];
    const walk = (n: TreeNode, depth: number, parentSize: number) => {
      out.push({ node: n, depth, parentSize });
      if (n.isFile || !(open.has(n.path) || query.trim())) return;
      n.children.slice(0, CHILD_LIMIT).forEach((c) => walk(c, depth + 1, n.size));
      if (n.children.length > CHILD_LIMIT) out.push({ node: n, depth: depth + 1, parentSize: n.size, more: n.children.length - CHILD_LIMIT });
    };
    walk(tree, 0, tree.size);
    return out.slice(0, 5000);
  }, [tree, open, query]);

  const dupeStats = useMemo(() => ({ copies: (dupes ?? []).reduce((a, g) => a + g.paths.length - 1, 0), wasted: (dupes ?? []).reduce((a, g) => a + g.size * (g.paths.length - 1), 0) }), [dupes]);
  const csv = () => {
    if (tab === 'dupes') return toCsv(['Group', 'Path', 'Size (bytes)', 'Copies', 'SHA-256'], (dupes ?? []).flatMap((g, i) => g.paths.map((p) => [i + 1, p, g.size, g.paths.length, g.hash])));
    if (tab === 'types') return toCsv(['Extension', 'Files', 'Size (bytes)', 'Share of size'], types.map((t) => [t.ext, t.count, t.size, pct(t.share)]));
    if (tab === 'largest') return toCsv(['Path', 'Size (bytes)', 'Modified'], largest.map((f) => [f.path, f.size, f.modified ? new Date(f.modified).toISOString() : '']));
    return toCsv(['Path', 'Size (bytes)', 'Modified'], [...filtered].sort((a, b) => a.path.localeCompare(b.path)).map((f) => [f.path, f.size, f.modified ? new Date(f.modified).toISOString() : '']));
  };
  const toggle = (path: string) => setOpen((s) => { const n = new Set(s); if (n.has(path)) n.delete(path); else n.add(path); return n; });
  const picker = <input ref={inputRef} type="file" hidden multiple {...({ webkitdirectory: '', directory: '' } as any)} onChange={(e) => { onPick(e.target.files); e.target.value = ''; }} />;
  const dropProps = { onDragOver: (e: React.DragEvent) => { e.preventDefault(); setOver(true); }, onDragLeave: () => setOver(false), onDrop };

  if (!entries) {
    return (
      <div className="flex h-full min-h-0 flex-col p-3" {...dropProps}>
        {picker}
        <div onClick={() => inputRef.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
          className={cn('flex min-h-[200px] flex-1 cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border border-dashed p-6 text-center transition-colors',
            over ? 'border-accent bg-accent/5' : 'border-line-strong bg-raised/40 hover:border-fg-subtle hover:bg-raised/70')}>
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-panel text-fg-muted"><Icon name={busy ? 'LoaderCircle' : 'FolderOpen'} size={18} strokeWidth={1.6} className={busy ? 'animate-spin' : ''} /></div>
          <div>
            <div className="text-[13px] font-medium text-fg">{busy ? 'Reading the folder' : 'Choose a folder or drop one here'}</div>
            {seed?.folder && <div className="mt-1 text-xs text-fg-muted">{chooseAgain(seed.folder)}</div>}
            <div className="mt-1 max-w-sm text-xs text-fg-subtle">Only names and sizes are read, unless you run the duplicate scan, which reads file contents on this device. Nothing is uploaded. Your browser may ask you to confirm before it lists the folder.</div>
          </div>
        </div>
      </div>
    );
  }

  const chips: [string, string][] = [['Total size', formatBytes(stats.total)], ['Files', stats.files.toLocaleString()], ['Folders', stats.folders.toLocaleString()],
    ['File types', types.length.toLocaleString()], ['Average file', formatBytes(Math.round(stats.average))], ['Deepest level', String(stats.depth)], ['Empty files', stats.empty.toLocaleString()]];

  return (
    <div className={cn('flex h-full min-h-0 flex-col', over && 'bg-accent/5')} {...dropProps}>
      {picker}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-1.5">
        <Segmented value={tab} onChange={setTab} items={[{ value: 'tree', label: 'Size tree' }, { value: 'largest', label: 'Largest files' }, { value: 'types', label: 'By type' }, { value: 'dupes', label: 'Duplicates' }]} />
        <div className="w-56"><TextInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter by path, for example .png or src/" /></div>
        <div className="ml-auto flex items-center gap-1">
          {tab === 'tree' && <>
            <Button variant="ghost" onClick={() => { const all = new Set<string>(); const walk = (n: TreeNode) => { if (!n.isFile) { all.add(n.path); n.children.forEach(walk); } }; walk(tree); setOpen(all); }}>Expand all</Button>
            <Button variant="ghost" onClick={() => setOpen(new Set([tree.path]))}>Collapse</Button>
          </>}
          <IconButton label="Copy as CSV" icon="Copy" onClick={() => copyText(csv(), 'Copied as CSV')} />
          <IconButton label="Download CSV" icon="Download" onClick={() => downloadText(csv(), `folder-${tab}.csv`, 'text/csv')} />
          <Button onClick={() => inputRef.current?.click()}><Icon name="FolderOpen" size={13} />Choose folder</Button>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap gap-x-5 gap-y-1 border-b border-line px-3 py-2">
        {chips.map(([k, v]) => (
          <button key={k} type="button" onClick={() => copyText(v)} title="Click to copy" className="text-left">
            <div className="eyebrow">{k}</div><div className="font-mono text-[13px] font-semibold text-fg">{v}</div>
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-auto scroll-thin">
        {tab === 'dupes' ? (
          scan ? (
            <Empty icon="LoaderCircle" title={`Comparing file contents ${scan.total ? Math.round((scan.done / scan.total) * 100) : 0}%`} hint={<span className="break-all font-mono">{scan.current}</span>}>
              <div className="mt-2 h-1.5 w-64 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${scan.total ? (scan.done / scan.total) * 100 : 0}%` }} /></div>
              <div className="text-2xs text-fg-subtle">{formatBytes(scan.done)} of {formatBytes(scan.total)}</div>
              <Button onClick={() => scanStop.current?.abort()}>Stop</Button>
            </Empty>
          ) : scanError ? <Empty icon="CircleAlert" title="The scan stopped" hint={scanError}><Button onClick={() => findDupes(entries)}>Try again</Button></Empty>
          : !dupes ? (
            <Empty icon="Copy" title="Find files with identical content" hint={noFiles ? `This listing was saved without the files. ${chooseAgain(folderName)}` : 'Files that share a size are read in chunks in the background and compared by SHA-256. Names do not matter. Nothing leaves this device.'}>
              <Button variant="primary" disabled={noFiles} onClick={() => findDupes(entries)}><Icon name="Search" size={13} />Scan {entries.length.toLocaleString()} files</Button>
            </Empty>
          ) : !dupes.length ? <Empty icon="Check" title="No duplicates" hint="Every file in this folder has different content." />
          : (
            <div>
              <div className="border-b border-line px-3 py-2 text-xs text-fg-muted">{dupeStats.copies.toLocaleString()} extra cop{dupeStats.copies === 1 ? 'y' : 'ies'} in {dupes.length.toLocaleString()} group{dupes.length === 1 ? '' : 's'}, taking {formatBytes(dupeStats.wasted)} that could be freed.</div>
              {dupes.map((g, i) => (
                <div key={g.hash} className="border-b border-line px-3 py-2">
                  <div className="flex items-center gap-2 text-xs"><span className="font-medium text-fg">Group {i + 1}</span><span className="text-fg-subtle">{g.paths.length} files · {formatBytes(g.size)} each</span>
                    <button type="button" onClick={() => copyText(g.hash)} title="Copy SHA-256" className="ml-auto truncate font-mono text-2xs text-fg-subtle hover:text-fg">{g.hash.slice(0, 16)}…</button></div>
                  {g.paths.map((p) => <div key={p} className="truncate pl-3 font-mono text-xs text-fg-muted" title={p}>{p}</div>)}
                </div>
              ))}
            </div>
          )
        ) : !filtered.length ? <Empty icon="SearchX" title="No file matches the filter" /> : tab === 'tree' ? (
          <div className="min-w-[520px] py-1">
            {rows.map(({ node: n, depth, parentSize, more }, i) => more ? (
              <div key={`more-${n.path}-${i}`} className="px-3 py-1 text-2xs text-fg-subtle" style={{ paddingLeft: 12 + depth * 16 + 20 }}>and {more.toLocaleString()} smaller items</div>
            ) : (
              <div key={`${n.path}-${n.isFile}`} onClick={() => !n.isFile && toggle(n.path)}
                className={cn('group flex h-7 items-center gap-2 pr-3 text-xs hover:bg-raised/60', !n.isFile && 'cursor-pointer')} style={{ paddingLeft: 12 + depth * 16 }}>
                <Icon name={n.isFile ? 'File' : open.has(n.path) || query.trim() ? 'ChevronDown' : 'ChevronRight'} size={13} className={cn('shrink-0', n.isFile ? 'text-fg-subtle' : 'text-fg-muted')} />
                {!n.isFile && <Icon name="Folder" size={13} className="shrink-0 text-accent" />}
                <span className={cn('min-w-0 flex-1 truncate', n.isFile ? 'text-fg-muted' : 'font-medium text-fg')} title={n.path || n.name}>{n.name}</span>
                {!n.isFile && <span className="shrink-0 text-2xs text-fg-subtle">{n.files.toLocaleString()} file{n.files === 1 ? '' : 's'}</span>}
                <div className="w-24 shrink-0"><Bar share={parentSize ? n.size / parentSize : 0} /></div>
                <span className="w-11 shrink-0 text-right font-mono text-2xs text-fg-subtle">{pct(parentSize ? n.size / parentSize : 0)}</span>
                <span className="w-20 shrink-0 text-right font-mono text-fg">{formatBytes(n.size)}</span>
              </div>
            ))}
          </div>
        ) : (
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead><tr>{(tab === 'types' ? ['Extension', 'Files', 'Size', 'Share of size', ''] : ['#', 'Path', 'Size', 'Modified']).map((c, i) => (
              <th key={i} className="sticky top-0 z-10 whitespace-nowrap border-b border-line bg-raised px-3 py-1.5 text-left text-2xs font-medium uppercase tracking-wider text-fg-muted">{c}</th>))}</tr></thead>
            <tbody>
              {tab === 'types' ? types.map((t) => (
                <tr key={t.ext} className="hover:bg-raised/60">
                  <td className="border-b border-line px-3 py-1.5 font-mono text-fg">{t.ext === '(none)' ? 'No extension' : `.${t.ext}`}</td>
                  <td className="border-b border-line px-3 py-1.5 font-mono tabular-nums">{t.count.toLocaleString()}</td>
                  <td className="border-b border-line px-3 py-1.5 font-mono tabular-nums">{formatBytes(t.size)}</td>
                  <td className="border-b border-line px-3 py-1.5 font-mono tabular-nums">{pct(t.share)}</td>
                  <td className="w-[30%] border-b border-line px-3 py-1.5"><Bar share={t.share} /></td>
                </tr>
              )) : largest.map((f, i) => (
                <tr key={f.path} className="hover:bg-raised/60">
                  <td className="w-10 border-b border-line px-3 py-1.5 font-mono text-fg-subtle">{i + 1}</td>
                  <td className="max-w-[520px] truncate border-b border-line px-3 py-1.5 font-mono text-fg" title={f.path}>{f.path}</td>
                  <td className="whitespace-nowrap border-b border-line px-3 py-1.5 font-mono tabular-nums">{formatBytes(f.size)}</td>
                  <td className="whitespace-nowrap border-b border-line px-3 py-1.5 font-mono text-fg-muted">{f.modified ? new Date(f.modified).toLocaleDateString() : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
