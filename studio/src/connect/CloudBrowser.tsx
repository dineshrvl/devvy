/** The cloud file browser: accounts on the left, folders and files on the right. Used by the Open and Save dialogs and by the Cloud Files screen. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button, Empty, Icon, IconButton, Segmented, Switch, TextInput } from '~/components/ui';
import { cn, formatBytes } from '~/lib/util';
import { isDesktop, type FileType } from '~/platform/files';
import { connectApi } from './client';
import { ConnectionsDialog } from './Connections';
import { Modal, Note, openDialog } from './mount';
import { accountLabel, accountsOf, useConnect } from './store';
import { PROVIDER_ICON, PROVIDER_LABEL, type CloudAccount, type CloudFile } from './types';
import { askConfirm } from '~/components/ask';

const RECENT_KEY = 'devvy:connect:recent';
export interface RecentEntry { account: string; id: string; name: string; at: number }
export function recentFiles(): RecentEntry[] {
  try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
/** Remember a file that was opened or saved (name and id only) for the Recent list. */
export function rememberRecent(account: string, file: { id: string; name: string }) {
  const list = [{ account, id: file.id, name: file.name, at: Date.now() }, ...recentFiles().filter((r) => !(r.account === account && r.id === file.id))].slice(0, 20);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* storage full */ }
}

const NATIVE_ICON: Record<string, string> = { gsheet: 'Sheet', gdoc: 'FileText', gslides: 'Presentation' };
const extOf = (name: string) => (name.includes('.') ? name.split('.').pop()!.toLowerCase() : '');
export const fileIcon = (f: CloudFile) => (f.kind === 'folder' ? 'Folder' : f.native ? NATIVE_ICON[f.native] : ['xlsx', 'xls', 'csv', 'tsv', 'ods'].includes(extOf(f.name)) ? 'FileSpreadsheet' : 'File');
/** Whether a file can be opened as one of `types`: by its extension, or for Google files by what they can be converted to. */
export function matchesTypes(f: CloudFile, types: FileType[]): boolean {
  if (!types.length || f.kind === 'folder') return true;
  const exts = new Set(types.flatMap((t) => t.extensions));
  return f.native ? f.export_formats.some((e) => exts.has(e)) : exts.has(extOf(f.name));
}
/** The format to convert a Google file to so it fits `types` (xlsx for a Sheet when xlsx is accepted, and so on). */
export function exportFor(f: CloudFile, types: FileType[]): string | undefined {
  if (!f.native) return undefined;
  const exts = types.flatMap((t) => t.extensions);
  return f.export_formats.find((e) => exts.includes(e)) ?? f.export_formats[0];
}

export interface PaneLocation { account: CloudAccount | null; folder: { id: string; name: string } | null; path?: { id: string; name: string }[] }
interface PaneProps {
  types?: FileType[];
  selected: CloudFile | null;
  onSelect: (file: CloudFile | null) => void;
  /** Double-click or Enter on a file. */
  onOpen?: (file: CloudFile, account: CloudAccount) => void;
  onLocation?: (loc: PaneLocation) => void;
  /** Change to reload the listing (after an upload, rename or delete). */
  reloadKey?: number;
  pickerKind?: 'any' | 'sheets' | 'docs' | 'slides';
  actions?: React.ReactNode;
  /** Where to start: an account and the folders opened in it (a saved tab). */
  start?: { account: string | null; path: { id: string; name: string }[] };
}

export function CloudPane({ types = [], selected, onSelect, onOpen, onLocation, reloadKey = 0, pickerKind = 'any', actions, start }: PaneProps) {
  const s = useConnect();
  const accounts = useMemo(() => accountsOf(s.providers), [s.providers]);
  const [accountId, setAccountId] = useState<string | null>(start?.account ?? null);
  const account = accounts.find((a) => a.id === accountId) ?? accounts[0] ?? null;
  const [crumbs, setCrumbs] = useState<{ id: string; name: string }[]>(start?.path ?? []);
  const [view, setView] = useState<'browse' | 'recent'>('browse');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'match' | 'all'>('match');
  const [items, setItems] = useState<CloudFile[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const [picking, setPicking] = useState(false);
  const [bump, setBump] = useState(0);
  const seq = useRef(0);
  const folder = crumbs[crumbs.length - 1] ?? null;
  const provider = s.providers.find((p) => p.provider === account?.provider);
  const perFile = account?.provider === 'google' && account.scope_mode !== 'full';

  useEffect(() => { void useConnect.getState().refresh(); }, []);
  useEffect(() => { onLocation?.({ account, folder, path: crumbs }); }, [account?.id, folder?.id]);   // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async (page?: string | null) => {
    if (!account) { setItems([]); return; }
    const mine = ++seq.current;
    setLoading(true); setError(null);
    try {
      const r = await connectApi.list(account.id, view === 'recent' ? { recent: true } : { folder: folder?.id, q: search || undefined, page });
      if (view === 'recent') {
        // Files opened or saved here come first; the provider's own recent list (where it has one) follows.
        const local = recentFiles().filter((x) => x.account === account.id).slice(0, 10);
        const metas = (await Promise.all(local.map((x) => connectApi.meta(account.id, x.id).catch(() => null)))).filter((f): f is CloudFile => !!f);
        r.items = [...metas, ...r.items.filter((f) => !metas.some((m) => m.id === f.id))];
      }
      if (mine !== seq.current) return;
      setItems((prev) => (page ? [...prev, ...r.items] : r.items));
      setNext(r.next);
    } catch (e) {
      if (mine === seq.current) { setError((e as Error).message); if (!page) setItems([]); }
    } finally { if (mine === seq.current) setLoading(false); }
  }, [account?.id, folder?.id, search, view]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onSelect(null); void load(); }, [load, reloadKey, bump]);   // eslint-disable-line react-hooks/exhaustive-deps

  const go = (a: CloudAccount) => { setAccountId(a.id); setCrumbs([]); setSearch(''); setQuery(''); setView('browse'); };
  const enter = (f: CloudFile) => { setCrumbs([...crumbs, { id: f.id, name: f.name }]); setSearch(''); setQuery(''); setView('browse'); };
  const shown = filter === 'match' ? items.filter((f) => matchesTypes(f, types)) : items;

  const pasteLink = async () => {
    if (!link.trim()) return;
    try {
      const r = await connectApi.resolveLink(link.trim());
      const a = accounts.find((x) => x.id === r.account);
      setLink('');
      if (a) { setAccountId(a.id); onSelect(r.file); if (r.file.kind === 'folder') { setCrumbs([{ id: r.file.id, name: r.file.name }]); } else onOpen?.(r.file, a); }
    } catch (e) { toast.error((e as Error).message); }
  };
  const pickFromGoogle = async () => {
    if (!account) return;
    setPicking(true);
    try {
      const p = await connectApi.pickerStart(account.id, pickerKind, isDesktop());
      if (!p.opened) window.open(p.url, '_blank');
      const until = Date.now() + p.expires_in * 1000;
      while (Date.now() < until) {
        await new Promise((r) => setTimeout(r, 1500));
        const st = await connectApi.pickerStatus(p.session);
        if (st.status === 'cancelled') break;
        if (st.status === 'done') {
          toast.success(st.files.length === 1 ? `${st.files[0].name} can now be opened here` : `${st.files.length} files can now be opened here`);
          setCrumbs([]); setView('browse'); setBump((n) => n + 1);
          if (st.files.length === 1) setTimeout(() => onSelect(st.files[0]), 50);
          break;
        }
      }
    } catch (e) { toast.error((e as Error).message); } finally { setPicking(false); }
  };

  if (s.loaded && !accounts.length) {
    return (
      <Empty icon="CloudOff" title={s.error ? 'Cloud connections are not available' : 'No cloud account is connected'}
        hint={s.error ?? 'Connect Google Drive, OneDrive or Dropbox to open and save documents there.'}>
        <Button variant="primary" onClick={() => void openDialog<void>((close) => <ConnectionsDialog onClose={() => close()} />).then(() => s.refresh())}><Icon name="Plug" size={13} />Open Connections</Button>
      </Empty>
    );
  }
  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-[210px] shrink-0 flex-col gap-0.5 overflow-auto border-r border-line p-2 scroll-thin">
        {s.providers.filter((p) => p.accounts.length).map((p) => (
          <div key={p.provider}>
            <div className="eyebrow px-1.5 pb-1 pt-1.5">{PROVIDER_LABEL[p.provider]}</div>
            {p.accounts.map((a) => (
              <button key={a.id} type="button" onClick={() => go(a)} data-account={a.id}
                className={cn('flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-left text-xs', account?.id === a.id && view === 'browse' ? 'bg-accent/10 text-accent' : 'text-fg-muted hover:bg-hover hover:text-fg')}>
                <Icon name={PROVIDER_ICON[p.provider]} size={13} /><span className="truncate">{accountLabel(a)}</span>
              </button>
            ))}
          </div>
        ))}
        <button type="button" onClick={() => setView('recent')} className={cn('mt-2 flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-left text-xs', view === 'recent' ? 'bg-accent/10 text-accent' : 'text-fg-muted hover:bg-hover hover:text-fg')}>
          <Icon name="Clock" size={13} />Recent</button>
        {account?.provider !== 'dropbox' && account && (account.provider !== 'google' || !perFile) && (
          <button type="button" onClick={() => { setCrumbs([{ id: 'shared', name: 'Shared with me' }]); setView('browse'); }} className="flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-left text-xs text-fg-muted hover:bg-hover hover:text-fg">
            <Icon name="Users" size={13} />Shared with me</button>
        )}
        {account?.provider === 'microsoft' && account.sharepoint && (
          <button type="button" onClick={() => { setCrumbs([{ id: 'sites', name: 'SharePoint sites' }]); setView('browse'); }} className="flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-left text-xs text-fg-muted hover:bg-hover hover:text-fg">
            <Icon name="Building2" size={13} />SharePoint sites</button>
        )}
        <button type="button" onClick={() => void openDialog<void>((close) => <ConnectionsDialog onClose={() => close()} />).then(() => s.refresh())}
          className="mt-auto flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-left text-xs text-fg-muted hover:bg-hover hover:text-fg"><Icon name="Plug" size={13} />Connections</button>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-line px-2">
          <nav aria-label="Folder path" className="flex min-w-0 flex-1 items-center gap-0.5 text-xs">
            <button type="button" className="rounded px-1 py-0.5 text-fg-muted hover:bg-hover hover:text-fg" onClick={() => { setCrumbs([]); setView('browse'); setSearch(''); setQuery(''); }}>
              {view === 'recent' ? 'Recent' : perFile ? 'Files this app can open' : account ? PROVIDER_LABEL[account.provider] : ''}</button>
            {view === 'browse' && crumbs.map((c, i) => (
              <span key={c.id} className="flex min-w-0 items-center gap-0.5"><Icon name="ChevronRight" size={12} className="shrink-0 text-fg-subtle" />
                <button type="button" className="truncate rounded px-1 py-0.5 text-fg-muted hover:bg-hover hover:text-fg" onClick={() => setCrumbs(crumbs.slice(0, i + 1))}>{c.name}</button></span>
            ))}
            {search && <span className="text-fg-subtle"> · results for "{search}"</span>}
          </nav>
          <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); setView('browse'); setSearch(query.trim()); }}>
            <TextInput aria-label="Search files" className="w-[150px]" placeholder="Search" value={query} onChange={(e) => { setQuery(e.target.value); if (!e.target.value) setSearch(''); }} />
          </form>
          {types.length > 0 && <Segmented value={filter} onChange={setFilter} items={[{ value: 'match', label: types.length === 1 ? types[0].description : 'Matching' }, { value: 'all', label: 'All files' }]} />}
          <IconButton label="Refresh" icon="RefreshCw" onClick={() => setBump((n) => n + 1)} />
          {actions}
        </div>
        <div className="flex shrink-0 items-center gap-1.5 border-b border-line px-2 py-1.5">
          <form className="flex min-w-0 flex-1 items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); void pasteLink(); }}>
            <TextInput aria-label="Paste a link" placeholder="Paste a Google Drive, Sheets, OneDrive, SharePoint or Dropbox link" value={link} onChange={(e) => setLink(e.target.value)} />
            <Button type="submit" disabled={!link.trim()}>Open link</Button>
          </form>
          {account?.provider === 'google' && (
            <Button onClick={() => void pickFromGoogle()} disabled={picking || !provider?.picker} title={provider?.picker ? undefined : 'Needs a Google API key and project number: see Connections'}>
              <Icon name={picking ? 'RefreshCw' : 'MousePointerClick'} size={13} className={picking ? 'animate-spin' : undefined} />{picking ? 'Waiting for your choice…' : 'Pick from Google Drive'}</Button>
          )}
        </div>
        {perFile && view === 'browse' && !folder && (
          <div className="px-2 pt-2"><Note>
            With Google's per-file permission this app sees only the files you picked with it or that it created, not your whole Drive.
            {provider?.picker ? ' Use "Pick from Google Drive" to add files; a pasted link works for those files too.'
              : ' Picking existing files needs a Google API key and project number (see Connections); until then, files this app created are listed here.'}
          </Note></div>
        )}
        <div className="min-h-0 flex-1 overflow-auto scroll-thin" role="listbox" aria-label="Files">
          {error ? <Empty icon="CloudAlert" title="Could not list files" hint={error}><Button onClick={() => setBump((n) => n + 1)}>Try again</Button></Empty>
            : !loading && !shown.length ? <Empty icon="FolderOpen" title={search ? 'Nothing found' : 'Nothing here'} hint={items.length ? 'Files of other types are hidden. Choose "All files" to see them.' : undefined} />
              : (
                <ul>
                  {shown.map((f) => {
                    const usable = f.kind === 'folder' || matchesTypes(f, types);
                    return (
                      <li key={f.id} role="option" aria-selected={selected?.id === f.id} data-file={f.name} tabIndex={0}
                        onClick={() => onSelect(f)} onDoubleClick={() => (f.kind === 'folder' ? enter(f) : usable && account && onOpen?.(f, account))}
                        onKeyDown={(e) => { if (e.key === 'Enter') { if (f.kind === 'folder') enter(f); else if (usable && account) onOpen?.(f, account); } }}
                        className={cn('flex h-8 cursor-default items-center gap-2 border-b border-line/60 px-3 text-xs outline-none focus-visible:bg-hover',
                          selected?.id === f.id ? 'bg-accent/10' : 'hover:bg-hover', !usable && 'opacity-50')}>
                        <Icon name={fileIcon(f)} size={14} className={f.kind === 'folder' ? 'text-accent' : 'text-fg-subtle'} />
                        <span className="min-w-0 flex-1 truncate">{f.name}</span>
                        {f.native && <span className="text-2xs text-fg-subtle">{f.native === 'gsheet' ? 'Google Sheet' : f.native === 'gdoc' ? 'Google Doc' : 'Google Slides'}</span>}
                        <span className="w-[130px] shrink-0 text-right text-2xs text-fg-subtle">{f.modified ? new Date(f.modified).toLocaleString() : ''}</span>
                        <span className="w-[64px] shrink-0 text-right text-2xs text-fg-subtle">{f.size != null && f.kind === 'file' ? formatBytes(f.size) : ''}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
          {loading && <div className="p-3 text-xs text-fg-subtle">Loading…</div>}
          {next && !loading && <div className="p-2 text-center"><Button onClick={() => void load(next)}>Load more</Button></div>}
        </div>
      </div>
    </div>
  );
}

export type CloudPick =
  | { mode: 'open'; account: CloudAccount; file: CloudFile; exportAs?: string }
  | { mode: 'save'; account: CloudAccount; parent: string | null; name: string; asGoogleSheet: boolean; replace?: CloudFile };

export interface BrowserOptions {
  mode: 'open' | 'save';
  types?: FileType[];
  title?: string;
  suggestedName?: string;
  /** Offer "Save as a Google Sheet" (for spreadsheets going to a Google account). */
  allowGoogleSheet?: boolean;
  pickerKind?: PaneProps['pickerKind'];
}

export function CloudBrowserDialog({ mode, types = [], title, suggestedName = '', allowGoogleSheet, pickerKind, onClose }: BrowserOptions & { onClose: (pick: CloudPick | null) => void }) {
  const [selected, setSelected] = useState<CloudFile | null>(null);
  const [loc, setLoc] = useState<PaneLocation>({ account: null, folder: null });
  const [name, setName] = useState(suggestedName);
  const [gsheet, setGsheet] = useState(false);
  const canGsheet = !!allowGoogleSheet && loc.account?.provider === 'google' && /\.(xlsx|csv|tsv)$/i.test(name);
  const open = (file: CloudFile, account: CloudAccount) => {
    if (mode === 'open') onClose({ mode: 'open', account, file, exportAs: exportFor(file, types) });
    else setName(file.name);
  };
  const save = async () => {
    if (!loc.account || !name.trim()) return;
    const same = selected && selected.kind === 'file' && selected.name === name.trim() && !selected.native ? selected : undefined;
    if (same && !(await askConfirm({ title: `Replace ${same.name} in the cloud with this document?`, confirmLabel: 'Replace', danger: true }))) return;
    onClose({ mode: 'save', account: loc.account, parent: loc.folder && loc.folder.id !== 'shared' ? loc.folder.id : null, name: name.trim(), asGoogleSheet: canGsheet && gsheet, replace: same });
  };
  const usable = selected && selected.kind === 'file' && matchesTypes(selected, types);
  return (
    <Modal title={title ?? (mode === 'open' ? 'Open from cloud' : 'Save to cloud')} onClose={() => onClose(null)} width="min(900px,95vw)" height="min(620px,88vh)"
      footer={mode === 'open' ? (<>
        <Button variant="ghost" onClick={() => onClose(null)}>Cancel</Button>
        <Button variant="primary" disabled={!usable || !loc.account} onClick={() => selected && loc.account && open(selected, loc.account)}>Open</Button>
      </>) : (<>
        <label className="mr-auto flex min-w-0 flex-1 items-center gap-2 text-xs"><span className="shrink-0 text-fg-subtle">Name</span>
          <TextInput aria-label="File name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} /></label>
        {canGsheet && <label className="flex shrink-0 items-center gap-1.5 text-xs" title="Creates a native Google Sheet instead of uploading the file"><Switch checked={gsheet} onChange={setGsheet} />As a Google Sheet</label>}
        <Button variant="ghost" onClick={() => onClose(null)}>Cancel</Button>
        <Button variant="primary" disabled={!loc.account || !name.trim()} onClick={save}>Save here</Button>
      </>)}>
      <CloudPane types={types} selected={selected} onSelect={(f) => { setSelected(f); if (mode === 'save' && f?.kind === 'file' && !f.native) setName(f.name); }} onOpen={open} onLocation={setLoc} pickerKind={pickerKind} />
    </Modal>
  );
}
