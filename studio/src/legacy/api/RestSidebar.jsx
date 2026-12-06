import React, { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Empty, Icon, IconButton, Segmented, TextInput, cn, downloadText } from '@/kit';
import { ConfirmDialog } from '@/lib/docfile';
import { rid, statusTone } from './rest-model';
import { fromPostman, toPostman } from './rest-io';

const METHOD_TONE = { GET: 'text-ok', POST: 'text-warn', PUT: 'text-info', PATCH: 'text-info', DELETE: 'text-danger' };
const STATUS_TONE = { ok: 'text-ok', info: 'text-info', warn: 'text-warn', danger: 'text-danger' };
const ago = (at) => {
  const s = Math.max(0, (Date.now() - at) / 1000);
  if (s < 60) return 'now'; if (s < 3600) return `${Math.floor(s / 60)} min`; if (s < 86400) return `${Math.floor(s / 3600)} h`;
  return `${Math.floor(s / 86400)} d`;
};
const Method = ({ m }) => <span className={cn('w-10 shrink-0 font-mono text-[10px] font-semibold', METHOD_TONE[m] ?? 'text-fg-muted')}>{m.slice(0, 6)}</span>;

function Rename({ value, onDone }) {
  const [v, setV] = useState(value);
  return (
    <TextInput autoFocus value={v} onChange={(e) => setV(e.target.value)} className="h-6"
      onBlur={() => onDone(v.trim() || value)}
      onKeyDown={(e) => { if (e.key === 'Enter') onDone(v.trim() || value); if (e.key === 'Escape') onDone(value); }} />
  );
}

/**
 * The request list of the REST API Tester: a local collection with folders, and the history.
 * Both live in this browser's storage without secret values.
 */
export default function RestSidebar({ collection, onCollection, history, onClearHistory, onOpen, activeId }) {
  const [tab, setTab] = useState('collection');
  const [closed, setClosed] = useState({});
  const [renaming, setRenaming] = useState(null);
  const [filter, setFilter] = useState('');
  const [asking, setAsking] = useState(null);
  const importInput = useRef(null);

  const q = filter.trim().toLowerCase();
  const match = (r) => !q || r.name.toLowerCase().includes(q) || r.request.url.toLowerCase().includes(q);
  const loose = collection.requests.filter((r) => (!r.folderId || !collection.folders.some((f) => f.id === r.folderId)) && match(r));

  const addFolder = () => { const f = { id: rid(), name: 'New folder' }; onCollection({ ...collection, folders: [...collection.folders, f] }); setRenaming(f.id); };
  const dropFolder = (f) => onCollection({ folders: collection.folders.filter((x) => x.id !== f.id), requests: collection.requests.filter((r) => r.folderId !== f.id) });
  const removeFolder = (f) => {
    const inside = collection.requests.filter((r) => r.folderId === f.id).length;
    if (inside) setAsking({ folder: f, inside }); else dropFolder(f);
  };
  const rename = (id, name) => {
    onCollection({ folders: collection.folders.map((f) => (f.id === id ? { ...f, name } : f)), requests: collection.requests.map((r) => (r.id === id ? { ...r, name } : r)) });
    setRenaming(null);
  };
  const removeRequest = (r) => onCollection({ ...collection, requests: collection.requests.filter((x) => x.id !== r.id) });
  const duplicate = (r) => onCollection({ ...collection, requests: [...collection.requests, { ...r, id: rid(), name: `${r.name} copy` }] });
  const move = (r, folderId) => onCollection({ ...collection, requests: collection.requests.map((x) => (x.id === r.id ? { ...x, folderId: folderId || null } : x)) });

  const exportPostman = () => downloadText(JSON.stringify(toPostman(collection), null, 2), 'devvy-rest.postman_collection.json', 'application/json');
  const importPostman = async (file) => {
    try {
      const { collection: got, name, skippedSecrets } = fromPostman(JSON.parse(await file.text()));
      // Keep the imported collection together under its own name.
      const root = { id: rid(), name };
      const folders = [root, ...got.folders.map((f) => ({ ...f, name: `${name} / ${f.name}` }))];
      const requests = got.requests.map((r) => ({ ...r, folderId: r.folderId ?? root.id }));
      onCollection({ folders: [...collection.folders, ...folders], requests: [...collection.requests, ...requests] });
      toast.success(`Imported ${requests.length} request${requests.length === 1 ? '' : 's'} from "${name}"${skippedSecrets ? `. ${skippedSecrets} secret value${skippedSecrets === 1 ? ' was' : 's were'} left out: enter them again or use variables.` : ''}`, { duration: 5000 });
    } catch (e) { toast.error(e instanceof SyntaxError ? 'The file is not valid JSON.' : e.message); }
  };

  const requestRow = (r) => (
    <div key={r.id} className={cn('group flex h-7 items-center gap-1.5 rounded-md pl-2 pr-0.5 text-xs hover:bg-hover', activeId === r.id && 'bg-accent/10')}>
      {renaming === r.id ? <Rename value={r.name} onDone={(n) => rename(r.id, n)} /> : (
        <>
          <button type="button" className="flex min-w-0 flex-1 items-center gap-1.5 text-left" onClick={() => onOpen(r.request, r)} title={r.request.url}>
            <Method m={r.request.method} />
            <span className={cn('truncate', activeId === r.id ? 'text-accent' : 'text-fg')}>{r.name}</span>
          </button>
          <span className="hidden shrink-0 items-center group-hover:flex">
            {collection.folders.length > 0 && (
              <select aria-label="Move to folder" value={r.folderId ?? ''} onChange={(e) => move(r, e.target.value)}
                className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent text-[10px] text-fg-subtle opacity-70 hover:opacity-100 focus:outline-none" title="Move to folder">
                <option value="">No folder</option>
                {collection.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            )}
            <IconButton label="Rename" icon="Pencil" size={12} className="h-6 w-6" onClick={() => setRenaming(r.id)} />
            <IconButton label="Duplicate" icon="CopyPlus" size={12} className="h-6 w-6" onClick={() => duplicate(r)} />
            <IconButton label="Delete" icon="Trash2" size={12} className="h-6 w-6" onClick={() => removeRequest(r)} />
          </span>
        </>
      )}
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <ConfirmDialog open={!!asking} title={asking ? `Delete the folder "${asking.folder.name}"?` : ''} confirmLabel="Delete folder"
        body={asking ? `Its ${asking.inside} request${asking.inside > 1 ? 's are' : ' is'} deleted with it.` : ''}
        onCancel={() => setAsking(null)} onConfirm={() => { const a = asking; setAsking(null); if (a) dropFolder(a.folder); }} />
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-line px-2">
        <Segmented value={tab} onChange={setTab} items={[{ value: 'collection', label: `Collection ${collection.requests.length}` }, { value: 'history', label: `History ${history.length}` }]} />
        <div className="ml-auto flex items-center">
          {tab === 'collection' ? (
            <>
              <IconButton label="New folder" icon="FolderPlus" onClick={addFolder} />
              <IconButton label="Import a Postman collection (v2.1 JSON)" icon="Upload" onClick={() => importInput.current?.click()} />
              <IconButton label="Export as a Postman collection (v2.1 JSON, no secrets)" icon="Download" onClick={exportPostman} disabled={!collection.requests.length} />
            </>
          ) : <IconButton label="Clear history" icon="Trash2" onClick={onClearHistory} disabled={!history.length} />}
        </div>
        <input ref={importInput} type="file" accept=".json,application/json" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) importPostman(f); e.target.value = ''; }} />
      </div>
      {tab === 'collection' && (collection.requests.length > 6 || q) && (
        <div className="shrink-0 border-b border-line p-1.5"><TextInput value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter requests" /></div>
      )}
      <div className="scroll-thin min-h-0 flex-1 overflow-auto p-1.5">
        {tab === 'collection' && (
          collection.requests.length === 0 && collection.folders.length === 0 ? (
            <Empty icon="FolderOpen" title="No saved requests" hint="Name a request and choose Save to keep it here, or import a Postman collection. Saved requests hold no secret values." />
          ) : (
            <>
              {collection.folders.map((f) => {
                const inside = collection.requests.filter((r) => r.folderId === f.id && match(r));
                if (q && !inside.length) return null;
                const open = q ? true : !closed[f.id];
                return (
                  <div key={f.id}>
                    <div className="group flex h-7 items-center gap-1 rounded-md pl-1 pr-0.5 text-xs hover:bg-hover">
                      {renaming === f.id ? <Rename value={f.name} onDone={(n) => rename(f.id, n)} /> : (
                        <>
                          <button type="button" className="flex min-w-0 flex-1 items-center gap-1.5 text-left" onClick={() => setClosed((c) => ({ ...c, [f.id]: open }))}>
                            <Icon name={open ? 'ChevronDown' : 'ChevronRight'} size={12} className="shrink-0 text-fg-subtle" />
                            <Icon name={open ? 'FolderOpen' : 'Folder'} size={13} className="shrink-0 text-fg-muted" />
                            <span className="truncate font-medium text-fg">{f.name}</span>
                            <span className="text-2xs text-fg-subtle">{inside.length}</span>
                          </button>
                          <span className="hidden shrink-0 items-center group-hover:flex">
                            <IconButton label="Rename folder" icon="Pencil" size={12} className="h-6 w-6" onClick={() => setRenaming(f.id)} />
                            <IconButton label="Delete folder" icon="Trash2" size={12} className="h-6 w-6" onClick={() => removeFolder(f)} />
                          </span>
                        </>
                      )}
                    </div>
                    {open && <div className="ml-3 border-l border-line pl-1">{inside.length ? inside.map(requestRow) : <div className="px-2 py-1 text-2xs text-fg-subtle">Empty</div>}</div>}
                  </div>
                );
              })}
              {loose.map(requestRow)}
            </>
          )
        )}
        {tab === 'history' && (
          history.length === 0 ? <Empty icon="History" title="No requests sent yet" hint="Each request you send is listed here, without secret values." /> : history.map((h) => (
            <button key={h.id} type="button" onClick={() => onOpen(h.request, null)} title={h.url}
              className="flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-left text-xs hover:bg-hover">
              <Method m={h.method} />
              <span className="min-w-0 flex-1 truncate font-mono text-2xs text-fg">{h.url.replace(/^https?:\/\//, '')}</span>
              <span className={cn('shrink-0 font-mono text-2xs', STATUS_TONE[statusTone(h.status)])}>{h.status || 'ERR'}</span>
              <span className="w-9 shrink-0 text-right text-2xs text-fg-subtle">{ago(h.at)}</span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
