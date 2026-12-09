/** Mock API: the list of mock servers, in folders, with search, import and each mock's actions (as the API Client's sidebar). */
import { useRef, useState } from 'react';
import { Empty, Icon, IconButton, TextInput } from '~/components/ui';
import { cn } from '~/lib/util';
import { timeLeft, type Folder } from './_mockApi';
import type { Item } from './_mockEditor';
import { ConfirmRow, Rename, RowMenu, type MenuItem } from './_mockParts';

export interface SidebarActions {
  open: (key: string) => void;
  create: () => void;
  example: () => void;
  importFile: (text: string, name: string) => void;
  newFolder: () => string;
  renameFolder: (id: string, name: string) => void;
  deleteFolder: (id: string) => void;
  rename: (key: string, name: string) => void;
  duplicate: (key: string) => void;
  move: (key: string, folder: string | null) => void;
  exportJson: (key: string) => void;
  remove: (key: string) => Promise<void>;
  hide?: () => void;
}

export function MockSidebar({ items, folders, activeKey, dirty, localNote, now, actions }: {
  items: Item[]; folders: Folder[]; activeKey: string | null; dirty: Set<string>; localNote: React.ReactNode; now: number; actions: SidebarActions;
}) {
  const [filter, setFilter] = useState('');
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [renaming, setRenaming] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const q = filter.trim().toLowerCase();
  const match = (it: Item) => !q || it.name.toLowerCase().includes(q) || it.doc.routes.some((r) => r.path.toLowerCase().includes(q));
  const known = new Set(folders.map((f) => f.id));
  const loose = items.filter((it) => (!it.folder || !known.has(it.folder)) && match(it));

  const state = (it: Item) => it.kind === 'draft' ? (it.where === 'hosted' ? 'Not published' : 'Not created')
    : it.kind === 'local' ? (!it.enabled ? 'Off' : it.expired ? 'Expired' : it.expires_at ? timeLeft(it.expires_at, now) : 'This computer')
      : timeLeft(it.expires_at, now);

  const row = (it: Item) => {
    const menu: MenuItem[] = [
      { label: 'Rename', icon: 'Pencil', onSelect: () => setRenaming(it.key) },
      { label: 'Duplicate', icon: 'CopyPlus', onSelect: () => actions.duplicate(it.key) },
      { label: 'Export as JSON', icon: 'Download', onSelect: () => actions.exportJson(it.key) },
      { label: 'Delete', icon: 'Trash2', danger: true, onSelect: () => setAsking(it.key) },
      ...(folders.length ? [{ label: 'Move to folder', heading: true, onSelect: () => {} },
        ...(it.folder && known.has(it.folder) ? [{ label: 'No folder', icon: 'FolderMinus', onSelect: () => actions.move(it.key, null) }] : []),
        ...folders.filter((f) => f.id !== it.folder).map((f) => ({ label: f.name, icon: 'Folder', onSelect: () => actions.move(it.key, f.id) }))] : []),
    ];
    return (
      <div key={it.key}>
        <div className={cn('group flex h-8 items-center gap-1 rounded-md pl-2 pr-0.5 text-xs hover:bg-hover', activeKey === it.key && 'bg-accent/10')} data-testid="mock-item-row">
          {renaming === it.key ? <Rename value={it.name} label="Mock name" onDone={(n) => { setRenaming(null); if (n !== it.name) actions.rename(it.key, n); }} /> : (
            <>
              <button type="button" className="flex min-w-0 flex-1 items-center gap-1.5 text-left" onClick={() => actions.open(it.key)} data-testid="mock-item" title={`${it.name} · ${state(it)}`}>
                <Icon name={it.kind === 'draft' ? 'FilePen' : it.where === 'local' ? 'Laptop' : 'Link'} size={13} className={cn('shrink-0', it.kind === 'draft' ? 'text-warn' : 'text-fg-subtle')} />
                <span className="min-w-0 flex-1">
                  <span className={cn('block truncate leading-tight', activeKey === it.key ? 'text-accent' : 'text-fg', it.kind === 'local' && !it.enabled && 'opacity-60')}>{it.name}</span>
                  <span className="block truncate text-[10px] leading-tight text-fg-subtle">{it.doc.routes.length} route{it.doc.routes.length === 1 ? '' : 's'} · {state(it)}</span>
                </span>
                {dirty.has(it.key) && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warn" aria-label="Changes not saved" />}
              </button>
              <RowMenu label={`More actions for ${it.name}`} items={menu} />
            </>
          )}
        </div>
        {asking === it.key && (
          <ConfirmRow text={`Delete "${it.name}"?${it.kind === 'draft' ? '' : ' Its address stops working.'}`} confirmLabel="Delete" busy={busy}
            onCancel={() => setAsking(null)}
            onConfirm={async () => { setBusy(true); try { await actions.remove(it.key); } finally { setBusy(false); setAsking(null); } }} />
        )}
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-panel" data-testid="mock-sidebar">
      <div className="flex h-8 shrink-0 items-center gap-0.5 border-b border-line pl-3 pr-1">
        <span className="eyebrow min-w-0 flex-1 truncate">Mock servers {items.length || ''}</span>
        <IconButton label="New mock" icon="Plus" onClick={actions.create} />
        <IconButton label="New folder" icon="FolderPlus" onClick={() => setRenaming(actions.newFolder())} />
        <IconButton label="Import a mock (Devvy JSON, OpenAPI 3 or Swagger 2)" icon="Upload" onClick={() => file.current?.click()} />
        {actions.hide && <IconButton label="Hide the list" icon="PanelLeftClose" onClick={actions.hide} />}
        <input ref={file} type="file" accept=".json,.yaml,.yml,application/json" className="hidden" data-testid="mock-import-file"
          onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) actions.importFile(await f.text(), f.name); }} />
      </div>
      {(items.length > 5 || q) && (
        <div className="shrink-0 border-b border-line p-1.5"><TextInput value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search mocks and paths" aria-label="Search mocks" /></div>
      )}
      <div className="min-h-0 flex-1 overflow-auto p-1.5 scroll-thin">
        {items.length === 0 && folders.length === 0 ? (
          <Empty icon="ServerCog" title="No mock servers yet" hint="A mock is a fake API: routes that answer the way you define.">
            <div className="flex flex-col gap-1.5">
              <button type="button" onClick={actions.create} className="h-7 rounded-md bg-accent px-3 text-xs font-medium text-accent-fg">New mock</button>
              <button type="button" onClick={actions.example} className="h-7 rounded-md border border-line px-3 text-xs text-fg hover:bg-hover">Start from an example</button>
            </div>
          </Empty>
        ) : (
          <>
            {folders.map((f) => {
              const inside = items.filter((it) => it.folder === f.id && match(it));
              if (q && !inside.length) return null;
              const open = q ? true : !closed[f.id];
              return (
                <div key={f.id}>
                  <div className="group flex h-7 items-center gap-1 rounded-md pl-1 pr-0.5 text-xs hover:bg-hover">
                    {renaming === f.id ? <Rename value={f.name} label="Folder name" onDone={(n) => { setRenaming(null); actions.renameFolder(f.id, n); }} /> : (
                      <>
                        <button type="button" className="flex min-w-0 flex-1 items-center gap-1.5 text-left" onClick={() => setClosed((c) => ({ ...c, [f.id]: open }))} aria-expanded={open}>
                          <Icon name={open ? 'ChevronDown' : 'ChevronRight'} size={12} className="shrink-0 text-fg-subtle" />
                          <Icon name={open ? 'FolderOpen' : 'Folder'} size={13} className="shrink-0 text-fg-muted" />
                          <span className="truncate font-medium text-fg">{f.name}</span>
                          <span className="text-2xs text-fg-subtle">{inside.length}</span>
                        </button>
                        <RowMenu label={`More actions for ${f.name}`} items={[
                          { label: 'Rename folder', icon: 'Pencil', onSelect: () => setRenaming(f.id) },
                          { label: 'Delete folder', icon: 'Trash2', danger: true, onSelect: () => setAsking(f.id) },
                        ]} />
                      </>
                    )}
                  </div>
                  {asking === f.id && (
                    <ConfirmRow text={`Delete the folder "${f.name}"?${inside.length ? ` Its ${inside.length} mock${inside.length === 1 ? ' stays' : 's stay'}, outside any folder.` : ''}`} confirmLabel="Delete folder"
                      onCancel={() => setAsking(null)} onConfirm={() => { setAsking(null); actions.deleteFolder(f.id); }} />
                  )}
                  {open && <div className="ml-3 border-l border-line pl-1">{inside.length ? inside.map(row) : <div className="px-2 py-1 text-2xs text-fg-subtle">Empty. Move a mock here from its … menu.</div>}</div>}
                </div>
              );
            })}
            {loose.map(row)}
            {q && !loose.length && !folders.some((f) => items.some((it) => it.folder === f.id && match(it))) && <div className="p-2 text-xs text-fg-subtle">No mock matches “{filter}”.</div>}
          </>
        )}
        {localNote}
      </div>
    </div>
  );
}
