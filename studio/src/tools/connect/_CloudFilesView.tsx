/** Cloud Files: browse connected accounts and upload, download, rename, delete and share files. */
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button, Icon, IconButton, Select } from '~/components/ui';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { seedOver } from '~/state/screenSeed';
import { copyText, download } from '~/lib/util';
import { CloudPane, rememberRecent, type PaneLocation } from '~/connect/CloudBrowser';
import { connectApi } from '~/connect/client';
import { openConnections } from '~/connect/dialogs';
import { useConnect } from '~/connect/store';
import type { CloudFile } from '~/connect/types';
import { askConfirm, askText } from '~/components/ask';

const isPath = (v: unknown) => Array.isArray(v) && v.every((c) => c && typeof c.id === 'string' && typeof c.name === 'string');

export default function CloudFilesView({ tabId }: ToolViewProps) {
  // Saved: the account and folder on show (the accounts and their sign-ins are kept by Connections, not here).
  const [start] = useState(() => seedOver({ account: null as string | null, path: [] as { id: string; name: string }[] }, screenStart(tabId), { account: (v) => typeof v === 'string', path: isPath }));
  const [selected, setSelected] = useState<CloudFile | null>(null);
  const [loc, setLoc] = useState<PaneLocation>({ account: null, folder: null, path: start.path });
  useScreenState(tabId, { account: loc.account?.id ?? start.account, path: loc.path ?? [] });
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState('');
  const [format, setFormat] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const account = loc.account;
  const inFolder = loc.folder && !['shared', 'sites'].includes(loc.folder.id) && !loc.folder.id.startsWith('site:') ? loc.folder.id : null;
  const exportAs = selected?.native ? (selected.export_formats.includes(format) ? format : selected.export_formats[0]) : undefined;

  const run = async (label: string, fn: () => Promise<string | void>, refresh = true) => {
    setBusy(label);
    try { const msg = await fn(); if (msg) toast.success(msg); if (refresh) setReload((n) => n + 1); }
    catch (e) { toast.error((e as Error).message); }
    finally { setBusy(''); }
  };
  const upload = (files: FileList | null) => {
    if (!files?.length || !account) return;
    void run('upload', async () => {
      for (const f of Array.from(files)) await connectApi.upload(account.id, inFolder, f.name, f);
      return files.length === 1 ? `Uploaded ${files[0].name}` : `Uploaded ${files.length} files`;
    });
  };
  const saveLocal = () => selected && account && void run('download', async () => {
    const blob = await connectApi.download(account.id, selected.id, exportAs);
    const name = exportAs && !selected.name.toLowerCase().endsWith(`.${exportAs}`) ? `${selected.name}.${exportAs}` : selected.name;
    download(blob, name);
    rememberRecent(account.id, selected);
  }, false);
  const rename = async () => {
    if (!selected || !account) return;
    const name = (await askText({ title: 'New name', value: selected.name, confirmLabel: 'Rename' }))?.trim();
    if (name && name !== selected.name) void run('rename', async () => { await connectApi.rename(account.id, selected.id, name); return `Renamed to ${name}`; });
  };
  const remove = async () => {
    if (!selected || !account) return;
    if (!(await askConfirm({ title: `Move "${selected.name}" to the ${account.provider === 'dropbox' ? 'deleted files' : 'bin'} of this account?`, body: 'It can be restored there.', confirmLabel: 'Move', danger: true }))) return;
    void run('delete', async () => { await connectApi.remove(account.id, selected.id); setSelected(null); return 'Moved to the bin'; });
  };
  const newFolder = async () => {
    if (!account) return;
    const name = (await askText({ title: 'Folder name', confirmLabel: 'Create' }))?.trim();
    if (name) void run('folder', async () => { await connectApi.createFolder(account.id, inFolder, name); return `Created ${name}`; });
  };
  const share = async (makePublic: boolean) => {
    if (!selected || !account) return;
    if (makePublic && !(await askConfirm({ title: `Make a link that lets anyone who has it view "${selected.name}"?`, body: 'This changes who can see the file.', confirmLabel: 'Make the link' }))) return;
    void run('share', async () => { const r = await connectApi.share(account.id, selected.id, makePublic); await copyText(r.url, makePublic ? 'Public link copied' : 'Link copied'); }, false);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-2">
        <input ref={input} type="file" multiple hidden data-testid="upload" onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
        <Button variant="primary" disabled={!account || !!busy} onClick={() => input.current?.click()}><Icon name="Upload" size={13} />{busy === 'upload' ? 'Uploading…' : 'Upload'}</Button>
        <Button disabled={!account || !!busy} onClick={newFolder}><Icon name="FolderPlus" size={13} />New folder</Button>
        <span className="mx-1 h-4 w-px bg-line" />
        <Button disabled={!selected || selected.kind !== 'file' || !!busy} onClick={saveLocal}><Icon name="Download" size={13} />{busy === 'download' ? 'Downloading…' : 'Download'}</Button>
        {selected?.native && <Select className="w-[92px]" value={exportAs ?? ''} onChange={setFormat} choices={selected.export_formats.map((f) => ({ value: f, label: `as .${f}` }))} />}
        <Button disabled={!selected || !!busy} onClick={rename}><Icon name="Pencil" size={13} />Rename</Button>
        <Button disabled={!selected || !!busy} onClick={() => share(false)}><Icon name="Link" size={13} />Copy link</Button>
        <Button disabled={!selected || selected.kind !== 'file' || !!busy} onClick={() => share(true)}><Icon name="Globe" size={13} />Public link</Button>
        {selected?.web_url && <IconButton label="Open in the browser" icon="ExternalLink" onClick={() => window.open(selected.web_url!, '_blank', 'noopener,noreferrer')} />}
        <Button variant="danger" disabled={!selected || !!busy} onClick={remove}><Icon name="Trash2" size={13} />Delete</Button>
        <span className="ml-auto" />
        <Button variant="ghost" onClick={() => void openConnections().then(() => useConnect.getState().refresh())}><Icon name="Plug" size={13} />Connections</Button>
      </div>
      <div className="min-h-0 flex-1"><CloudPane start={start} selected={selected} onSelect={setSelected} onLocation={setLoc} reloadKey={reload} onOpen={() => saveLocal()} /></div>
    </div>
  );
}
