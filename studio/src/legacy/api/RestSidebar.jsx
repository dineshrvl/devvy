import React, { useRef, useState } from 'react';
import { toast } from 'sonner';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { Empty, Icon, IconButton, Segmented, TextInput, cn, downloadText } from '@/kit';
import { ConfirmDialog } from '@/lib/docfile';
import { rid, statusTone } from './rest-model';
import { useStore } from '~/state/store';
import { exportOpenApi, exportPostman, groupImported, importAny, toYaml } from './rest-import';
import RestFolderMenu from './RestFolderMenu';

const METHOD_TONE = { GET: 'text-ok', POST: 'text-warn', PUT: 'text-info', PATCH: 'text-info', DELETE: 'text-danger', GRPC: 'text-accent', WS: 'text-accent', SSE: 'text-accent' };
const FORMAT_NAME = { openapi3: 'OpenAPI 3', swagger2: 'Swagger 2', 'postman-collection': 'Postman collection', 'postman-environment': 'Postman environment', insomnia: 'Insomnia export', har: 'HAR file', curl: 'cURL', 'devvy-http': 'HTTP Client export' };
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

const itemCls = 'flex h-7 cursor-default select-none items-center gap-2 rounded-md px-2 text-xs text-fg outline-none data-[highlighted]:bg-hover';
/**
 * A row's actions behind one "More" button, so a narrow sidebar keeps room for the name.
 * `items` are { label, icon, onSelect, danger } or { label, choices, value, onChoose } for a pick-one list.
 */
function RowMenu({ label, items }) {
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        <button type="button" aria-label={label} title={label}
          className="hidden h-6 w-6 shrink-0 items-center justify-center rounded text-fg-subtle hover:bg-hover hover:text-fg focus-visible:flex group-hover:flex group-focus-within:flex data-[state=open]:flex">
          <Icon name="Ellipsis" size={13} />
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={4} onCloseAutoFocus={(e) => e.preventDefault()}
          className="z-[90] min-w-[160px] max-w-[260px] rounded-lg bg-raised p-1 shadow-pop animate-in fade-in-0 zoom-in-95">
          {items.map((it) => it.choices ? (
            <React.Fragment key={it.label}>
              <Menu.Separator className="my-1 h-px bg-line" />
              <Menu.Label className="px-2 py-1 text-2xs text-fg-subtle">{it.label}</Menu.Label>
              <Menu.RadioGroup value={it.value} onValueChange={it.onChoose}>
                {it.choices.map((c) => (
                  <Menu.RadioItem key={c.value} value={c.value} className={cn(itemCls, 'relative pl-7')}>
                    <Menu.ItemIndicator className="absolute left-2"><Icon name="Check" size={13} className="text-accent" /></Menu.ItemIndicator>
                    <span className="truncate">{c.label}</span>
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            </React.Fragment>
          ) : (
            <Menu.Item key={it.label} onSelect={it.onSelect} className={cn(itemCls, it.danger && 'text-danger')}>
              <Icon name={it.icon} size={13} />{it.label}
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

/**
 * The request list of the REST API Tester: a local collection with folders, and the history.
 * Both live in this browser's storage without secret values.
 */
export default function RestSidebar({ collection, onCollection, history, onClearHistory, onOpen, activeId, onRun }) {
  const [tab, setTab] = useState('collection');
  const [closed, setClosed] = useState({});
  const [renaming, setRenaming] = useState(null);
  const [filter, setFilter] = useState('');
  const [asking, setAsking] = useState(null);
  const importInput = useRef(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');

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

  const stamp = 'devvy-rest';
  const environments = () => useStore.getState().envs;
  const doExport = (what) => {
    setExportOpen(false);
    if (what === 'postman') {
      const out = exportPostman(collection, 'Devvy REST collection', environments());
      downloadText(JSON.stringify(out.collection, null, 2), `${stamp}.postman_collection.json`, 'application/json');
      toast.success('Exported without secret values');
    } else if (what === 'postman-env') {
      const out = exportPostman(collection, 'Devvy REST collection', environments());
      out.environments.forEach((e) => downloadText(JSON.stringify(e, null, 2), `${String(e.name || 'environment').replace(/[^\w.-]+/g, '-')}.postman_environment.json`, 'application/json'));
      toast.success(`${out.environments.length} environment file${out.environments.length === 1 ? '' : 's'} exported; secret variables have empty values`);
    } else {
      const doc = exportOpenApi(collection, 'Devvy REST collection', environments());
      if (what === 'openapi-yaml') downloadText(toYaml(doc), `${stamp}.openapi.yaml`, 'application/yaml'); else downloadText(JSON.stringify(doc, null, 2), `${stamp}.openapi.json`, 'application/json');
      toast.success('OpenAPI outline exported: responses are placeholders to fill in');
    }
  };
  /** Import any supported file or pasted text. The format is detected from the content. */
  const importText = (text, filename) => {
    try {
      const got = importAny(text, filename);
      const made = [];
      if (got.collection.requests.length || got.collection.folders.length) {
        // Keep what was imported together under its own name.
        const { folders, requests } = groupImported(got);
        onCollection({ folders: [...collection.folders, ...folders], requests: [...collection.requests, ...requests] });
        made.push(`${requests.length} request${requests.length === 1 ? '' : 's'}`);
      }
      if (got.environments.length) {
        const st = useStore.getState();
        const names = new Set(st.envs.map((e) => e.name));
        const added = got.environments.map((e) => { let name = e.name || 'Imported'; let n = 2; while (names.has(name)) name = `${e.name} ${n++}`; names.add(name); return { id: rid(), name, vars: e.vars.map((v) => ({ key: v.key, value: v.value, ...(v.secret ? { secret: true } : {}) })) }; });
        st.saveEnvs([...st.envs, ...added], st.activeEnvId);
        made.push(`${added.length} environment${added.length === 1 ? '' : 's'} (${added.map((e) => e.name).join(', ')}; choose one in the Variables pane)`);
      }
      if (!made.length) throw new Error('Nothing to import was found in this file.');
      toast.success(`${FORMAT_NAME[got.format] ?? 'File'}: imported ${made.join(' and ')}.${got.secrets ? ` ${got.secrets} secret value${got.secrets === 1 ? ' was' : 's were'} left out: enter them again or use variables.` : ''}${got.notes.length ? ` ${got.notes.slice(0, 3).join(' ')}` : ''}`, { duration: 8000 });
      return true;
    } catch (e) { toast.error(e.message, { duration: 7000 }); return false; }
  };

  const requestRow = (r) => (
    <div key={r.id} className={cn('group flex h-7 items-center gap-1.5 rounded-md pl-2 pr-0.5 text-xs hover:bg-hover', activeId === r.id && 'bg-accent/10')}>
      {renaming === r.id ? <Rename value={r.name} onDone={(n) => rename(r.id, n)} /> : (
        <>
          <button type="button" className="flex min-w-0 flex-1 items-center gap-1.5 text-left" onClick={() => onOpen(r.request, r)} title={r.request.url}>
            <Method m={r.kind === 'grpc' ? 'GRPC' : r.request.method} />
            <span className={cn('truncate', activeId === r.id ? 'text-accent' : 'text-fg')}>{r.name}</span>
          </button>
          <RowMenu label={`More actions for ${r.name}`} items={[
            { label: 'Rename', icon: 'Pencil', onSelect: () => setRenaming(r.id) },
            { label: 'Duplicate', icon: 'CopyPlus', onSelect: () => duplicate(r) },
            { label: 'Delete', icon: 'Trash2', danger: true, onSelect: () => removeRequest(r) },
            ...(collection.folders.length ? [{ label: 'Move to folder', value: r.folderId ?? '', onChoose: (v) => move(r, v),
              choices: [{ value: '', label: 'No folder' }, ...collection.folders.map((f) => ({ value: f.id, label: f.name }))] }] : []),
          ]} />
        </>
      )}
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <ConfirmDialog open={!!asking} title={asking ? `Delete the folder "${asking.folder.name}"?` : ''} confirmLabel="Delete folder"
        body={asking ? `Its ${asking.inside} request${asking.inside > 1 ? 's are' : ' is'} deleted with it.` : ''}
        onCancel={() => setAsking(null)} onConfirm={() => { const a = asking; setAsking(null); if (a) dropFolder(a.folder); }} />
      <div className="relative flex min-h-8 shrink-0 flex-wrap items-center gap-1 border-b border-line px-2 py-0.5" data-testid="rest-sidebar-head">
        <Segmented className="max-w-full flex-wrap" value={tab} onChange={setTab} items={[{ value: 'collection', label: `Collection ${collection.requests.length}` }, { value: 'history', label: `History ${history.length}` }]} />
        <div className="ml-auto flex items-center">
          {tab === 'collection' ? (
            <>
              <IconButton label="New folder" icon="FolderPlus" onClick={addFolder} />
              <IconButton label="Import a file: OpenAPI, Swagger, Postman, Insomnia, HAR or cURL" icon="Upload" onClick={() => importInput.current?.click()} />
              <IconButton label="Import pasted text (cURL commands, OpenAPI, JSON)" icon="ClipboardPaste" onClick={() => setPasteOpen((o) => !o)} />
              <RestFolderMenu collection={collection} />
              <IconButton label="Export (Postman v2.1, environments, OpenAPI outline)" icon="Download" active={exportOpen} onClick={() => setExportOpen((o) => !o)} disabled={!collection.requests.length} />
              <IconButton label="Run the whole collection" icon="Play" onClick={() => onRun?.(null)} disabled={!collection.requests.length} />
            </>
          ) : <IconButton label="Clear history" icon="Trash2" onClick={onClearHistory} disabled={!history.length} />}
        </div>
        <input ref={importInput} type="file" accept=".json,.yaml,.yml,.har,.txt,.sh,application/json" className="hidden"
          onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importText(await f.text(), f.name); }} />
      </div>
      {tab === 'collection' && exportOpen && (
        <div className="shrink-0 border-b border-line bg-raised p-1.5 text-xs" data-testid="export-menu">
          {[['postman', 'Postman collection v2.1 (JSON)'], ['postman-env', 'Postman environment files'], ['openapi-yaml', 'OpenAPI 3 outline (YAML)'], ['openapi-json', 'OpenAPI 3 outline (JSON)']].map(([k, label]) => (
            <button key={k} type="button" onClick={() => doExport(k)} className="flex h-6 w-full items-center gap-1.5 rounded px-1.5 text-left text-fg hover:bg-hover"><Icon name="FileDown" size={12} className="text-fg-subtle" />{label}</button>
          ))}
          <div className="px-1.5 pt-1 text-2xs text-fg-subtle">Exports never contain secret values.</div>
        </div>
      )}
      {tab === 'collection' && pasteOpen && (
        <div className="shrink-0 border-b border-line bg-raised p-1.5">
          <textarea value={pasteText} onChange={(e) => setPasteText(e.target.value)} autoFocus spellCheck={false} placeholder="Paste curl commands, an OpenAPI or Swagger document, a Postman or Insomnia export, or a HAR file" aria-label="Text to import"
            className="scroll-thin h-24 w-full resize-none rounded-md border border-line bg-panel p-1.5 font-mono text-2xs text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none" />
          <div className="mt-1 flex gap-1.5">
            <button type="button" disabled={!pasteText.trim()} onClick={() => { if (importText(pasteText)) { setPasteText(''); setPasteOpen(false); } }} className="h-6 rounded-md bg-accent px-2 text-xs text-white disabled:opacity-50">Import</button>
            <button type="button" onClick={() => setPasteOpen(false)} className="h-6 rounded-md border border-line px-2 text-xs text-fg">Cancel</button>
          </div>
        </div>
      )}
      {tab === 'collection' && (collection.requests.length > 6 || q) && (
        <div className="shrink-0 border-b border-line p-1.5"><TextInput value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter requests" /></div>
      )}
      <div className="scroll-thin min-h-0 flex-1 overflow-auto p-1.5">
        {tab === 'collection' && (
          collection.requests.length === 0 && collection.folders.length === 0 ? (
            <Empty icon="FolderOpen" title="No saved requests" hint="Name a request and choose Save to keep it here, or import an OpenAPI, Postman, Insomnia, HAR or cURL file. Saved requests hold no secret values." />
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
                          <RowMenu label={`More actions for ${f.name}`} items={[
                            { label: 'Run this folder', icon: 'Play', onSelect: () => onRun?.(f.id) },
                            { label: 'Rename folder', icon: 'Pencil', onSelect: () => setRenaming(f.id) },
                            { label: 'Delete folder', icon: 'Trash2', danger: true, onSelect: () => removeFolder(f) },
                          ]} />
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
