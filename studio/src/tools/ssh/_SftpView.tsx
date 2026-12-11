/**
 * SSH File Browser: browse a server's files over SFTP through the local engine. List, open folders,
 * upload (button or drag and drop), download, rename, delete, new folder, permissions, and edit small
 * text files. New servers are trusted only after their fingerprint is confirmed.
 */
import { useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState, SCREEN_SECRET_KEY } from '~/state/screenState';
import { oneOf, seedObj, seedOver } from '~/state/screenSeed';
import { Button, Empty, Icon, IconButton, Select, TextInput, inputCls } from '~/components/ui';
import { cn, download, formatBytes } from '~/lib/util';
import { usePersisted } from '~/tools/text/_kit';
import { useConnections } from '~/legacy/lib/connections';
import { askConfirm, askText } from '~/components/ask';
import { b64decode, b64encode } from './_wire';
import { confirmFingerprint, errText, needsTrust, parseHostList, savedHosts, sftp, sshProbe, target, type Auth, type SftpEntry, type SshHost } from './_sshApi';

const MAX_UPLOAD = 200 * 1024 * 1024;
const join = (dir: string, name: string) => (dir.endsWith('/') ? `${dir}${name}` : `${dir}/${name}`);
const parent = (dir: string) => (dir === '/' ? '/' : dir.replace(/\/[^/]+\/?$/, '') || '/');
const modeText = (m: string, type: string) => {
  const n = parseInt(m, 8);
  const r = (s: number) => `${n & (4 << s) ? 'r' : '-'}${n & (2 << s) ? 'w' : '-'}${n & (1 << s) ? 'x' : '-'}`;
  return `${type === 'dir' ? 'd' : type === 'link' ? 'l' : '-'}${r(6)}${r(3)}${r(0)}`;
};

export default function SftpView({ tabId }: ToolViewProps) {
  useConnections('ssh_hosts', []);
  const saved = savedHosts();
  // Saved with the tab: the server, sign-in method and the folder on show (opened again on Connect). The password only goes to a copy of the tab.
  const [seed] = useState(() => {
    const st = screenStart(tabId);
    if (!st) return undefined;
    const pw = seedObj(st[SCREEN_SECRET_KEY]).password;
    return { ...seedOver({ server: '', adhoc: '', auth: 'agent' as Auth, keyFile: '', folder: '' }, st, { auth: oneOf(['agent', 'keyfile', 'password', 'key']) }), password: typeof pw === 'string' ? pw : '' };
  });
  const [choice, setChoice] = usePersisted('devvy:sftp:server', '', seed?.server);
  const [adhoc, setAdhoc] = usePersisted('devvy:sftp:adhoc', '', seed?.adhoc);
  const [auth, setAuth] = usePersisted<Auth>('devvy:sftp:auth', 'agent', seed?.auth);
  const [keyFile, setKeyFile] = usePersisted('devvy:sftp:keyfile', '', seed?.keyFile);
  const [password, setPassword] = useState(seed?.password ?? '');
  const [host, setHost] = useState<SshHost | null>(null);
  const [cwd, setCwd] = useState('');
  const startDir = seed?.folder ?? '';
  useScreenState(tabId, { server: choice, adhoc, auth, keyFile, folder: cwd || startDir, [SCREEN_SECRET_KEY]: { password } });
  const [pathInput, setPathInput] = useState('');
  const [entries, setEntries] = useState<SftpEntry[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [trust, setTrust] = useState<{ fp: string; type: string; changed: boolean } | null>(null);
  const [editing, setEditing] = useState<{ path: string; text: string; original: string } | null>(null);
  const [drag, setDrag] = useState(false);

  const current = (): SshHost | null => {
    if (choice && choice !== 'adhoc') return saved.find((h) => h.id === choice) ?? null;
    const h = parseHostList(adhoc, { auth, keyFile }).hosts[0];
    return h ? { ...h, password: auth === 'password' ? password : undefined } : null;
  };

  async function act<T>(what: string, fn: () => Promise<T>, h = host): Promise<T | undefined> {
    setBusy(what); setError('');
    try { return await fn(); } catch (e) {
      if (needsTrust(e) && h) {
        try {
          const p = await sshProbe(target(h, 10), false);
          if (p.hostKey) setTrust({ fp: p.hostKey.fingerprint, type: p.hostKey.type, changed: p.hostKey.known === 'changed' });
          else setError(p.steps.find((s) => !s.ok)?.text ?? errText(e));
        } catch (pe) { setError(errText(pe)); }
      } else setError(errText(e));
      return undefined;
    } finally { setBusy(''); }
  }

  async function open(path: string, h = host) {
    if (!h) return;
    const r = await act('Listing', () => sftp.list(target(h), path), h);
    if (r) { setHost(h); setCwd(r.cwd); setPathInput(r.cwd); setEntries(r.entries); setEditing(null); }
  }
  const t = () => target(host!);
  const refresh = () => open(cwd);

  async function upload(files: FileList | File[]) {
    for (const f of [...files]) {
      if (f.size > MAX_UPLOAD) { setError(`${f.name} is larger than 200 MB.`); continue; }
      const data = new Uint8Array(await f.arrayBuffer());
      await act(`Uploading ${f.name}`, () => sftp.upload(t(), join(cwd, f.name), b64encode(data)));
    }
    await refresh();
  }

  async function onEntry(e: SftpEntry) {
    const path = join(cwd, e.name);
    if (e.type === 'dir' || e.linkType === 'dir') return open(path);
    const r = await act('Opening', () => sftp.read(t(), path));
    if (r) setEditing({ path, text: r.text, original: r.text });
  }

  const connect = () => { const h = current(); if (!h) { setError('Choose a saved server, or type user@host.'); return; } setTrust(null); void open(!host && startDir ? startDir : '.', h); };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-end gap-2 border-b border-line bg-panel p-2">
        <div className="w-[220px]"><label htmlFor="sftp-server" className="mb-1 block text-xs text-fg-muted">Server</label>
          <Select id="sftp-server" value={choice || 'adhoc'} onChange={setChoice} choices={[...saved.map((h) => ({ value: h.id, label: h.name })), { value: 'adhoc', label: 'Type a server…' }]} /></div>
        {(!choice || choice === 'adhoc') && <>
          <div className="w-[220px]"><label htmlFor="sftp-adhoc" className="mb-1 block text-xs text-fg-muted">user@host:port</label><TextInput id="sftp-adhoc" value={adhoc} onChange={(e) => setAdhoc(e.target.value)} placeholder="deploy@server.example.com" onKeyDown={(e) => e.key === 'Enter' && connect()} /></div>
          <div className="w-[150px]"><label htmlFor="sftp-auth" className="mb-1 block text-xs text-fg-muted">Sign in with</label>
            <Select id="sftp-auth" value={auth} onChange={(v) => setAuth(v as Auth)} choices={[{ value: 'agent', label: 'ssh-agent / ~/.ssh' }, { value: 'keyfile', label: 'Key file' }, { value: 'password', label: 'Password' }]} /></div>
          {auth === 'keyfile' && <div className="w-[200px]"><label htmlFor="sftp-key" className="mb-1 block text-xs text-fg-muted">Key file</label><TextInput id="sftp-key" value={keyFile} onChange={(e) => setKeyFile(e.target.value)} placeholder="~/.ssh/id_ed25519" /></div>}
          {auth === 'password' && <div className="w-[160px]"><label htmlFor="sftp-pw" className="mb-1 block text-xs text-fg-muted">Password (memory only)</label><TextInput id="sftp-pw" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} /></div>}
        </>}
        <Button variant="primary" onClick={connect} disabled={!!busy}><Icon name="Plug" size={13} />{host ? 'Reconnect' : 'Connect'}</Button>
        {busy && <span className="text-xs text-fg-muted">{busy}…</span>}
      </div>

      {trust && (
        <div className={cn('m-2 rounded-md border p-2.5 text-xs', trust.changed ? 'border-danger/40 bg-danger/10' : 'border-warn/40 bg-warn/10')}>
          {trust.changed
            ? <p className="text-fg"><strong className="text-danger">The server's host key has changed:</strong> {trust.type} {trust.fp}. This can mean the connection is being intercepted. Nothing was sent. If the server was reinstalled, check the new fingerprint with its administrator, then remove the old key (SSH Host Files, known_hosts).</p>
            : <div className="flex flex-wrap items-center gap-2">
                <p className="text-fg"><strong>New server.</strong> Its host key is <code className="break-all">{trust.type} {trust.fp}</code>. Trust it only if this matches the fingerprint from the server's administrator.</p>
                <Button className="ml-auto" onClick={() => { const h = current(); if (h) { confirmFingerprint(h, trust.fp); setTrust(null); void open('.', h); } }}>Trust and connect</Button>
                <Button variant="ghost" onClick={() => setTrust(null)}>Cancel</Button>
              </div>}
        </div>
      )}
      {error && <p role="alert" className="mx-2 mt-2 rounded-md border border-danger/40 bg-danger/10 px-2.5 py-1.5 text-xs text-danger">{error}</p>}

      {!host ? <div className="flex-1"><Empty icon="FolderTree" title="Connect to a server" hint="Runs through the Devvy engine on this computer, in the desktop app or VS Code. Save servers in DevOps Studio, Connections." /></div> : editing ? (
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
          <div className="flex items-center gap-2 text-xs">
            <IconButton label="Back to the folder" icon="ArrowLeft" onClick={() => setEditing(null)} />
            <code className="truncate text-fg">{editing.path}</code>
            {editing.text !== editing.original && <span className="text-warn">changed</span>}
            <Button className="ml-auto" onClick={() => download(new Blob([editing.text]), editing.path.split('/').pop() || 'file')}>Download</Button>
            <Button variant="primary" disabled={editing.text === editing.original || !!busy}
              onClick={async () => { const r = await act('Saving', () => sftp.write(t(), editing.path, editing.text)); if (r) setEditing({ ...editing, original: editing.text }); }}>Save</Button>
          </div>
          <textarea aria-label={`Contents of ${editing.path}`} spellCheck={false} value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })}
            className={cn(inputCls, 'h-auto min-h-0 flex-1 resize-none py-2 font-mono text-[12.5px]')} />
        </div>
      ) : (
        <div className={cn('flex min-h-0 flex-1 flex-col', drag && 'ring-2 ring-inset ring-accent')}
          onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true); } }}
          onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) void upload(e.dataTransfer.files); }}>
          <div className="flex items-center gap-1 border-b border-line px-2 py-1">
            <IconButton label="Up one folder" icon="ArrowUp" onClick={() => open(parent(cwd))} disabled={cwd === '/'} />
            <IconButton label="Refresh" icon="RefreshCw" onClick={refresh} />
            <TextInput aria-label="Path" className="flex-1 font-mono" value={pathInput} onChange={(e) => setPathInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && open(pathInput)} />
            <IconButton label="New folder" icon="FolderPlus" onClick={async () => { const n = await askText({ title: 'New folder name', placeholder: 'logs' }); if (n) { await act('Creating', () => sftp.mkdir(t(), join(cwd, n))); await refresh(); } }} />
            <label className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-line bg-raised px-2.5 text-xs text-fg hover:bg-hover">
              <Icon name="Upload" size={13} />Upload
              <input type="file" multiple className="sr-only" onChange={(e) => { if (e.target.files?.length) void upload(e.target.files); e.target.value = ''; }} />
            </label>
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-panel"><tr className="border-b border-line text-left text-fg-muted"><th className="px-2 py-1 font-medium">Name</th><th className="w-24 font-medium">Size</th><th className="w-28 font-medium">Permissions</th><th className="w-40 font-medium">Modified</th><th className="w-32" /></tr></thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.name} className="group border-b border-line hover:bg-hover">
                    <td className="px-2 py-1">
                      <button type="button" className="flex items-center gap-1.5 text-left text-fg hover:text-accent" onClick={() => void onEntry(e)} title={e.link ? `→ ${e.link}` : undefined}>
                        <Icon name={e.type === 'dir' || e.linkType === 'dir' ? 'Folder' : e.type === 'link' ? 'Link' : 'File'} size={14} className={e.type === 'dir' ? 'text-accent' : 'text-fg-muted'} />{e.name}
                      </button>
                    </td>
                    <td className="text-fg-muted">{e.type === 'dir' ? '' : formatBytes(e.size)}</td>
                    <td className="font-mono text-fg-muted">{modeText(e.mode, e.type)}</td>
                    <td className="text-fg-muted">{e.mtime ? new Date(e.mtime * 1000).toLocaleString() : ''}</td>
                    <td className="pr-1 text-right">
                      <span className="inline-flex opacity-60 group-hover:opacity-100">
                        {e.type !== 'dir' && <IconButton label={`Download ${e.name}`} icon="Download" onClick={async () => { const r = await act('Downloading', () => sftp.download(t(), join(cwd, e.name))); if (r) download(new Blob([b64decode(r.contentBase64) as BlobPart]), r.name); }} />}
                        <IconButton label={`Rename ${e.name}`} icon="Pencil" onClick={async () => { const n = await askText({ title: `Rename ${e.name}`, body: 'A new name, or a path to move it.', value: e.name }); if (n && n !== e.name) { await act('Renaming', () => sftp.rename(t(), join(cwd, e.name), n.includes('/') ? n : join(cwd, n))); await refresh(); } }} />
                        <IconButton label={`Permissions of ${e.name}`} icon="Lock" onClick={async () => { const m = await askText({ title: `Permissions of ${e.name}`, body: 'Octal, such as 644 or 755.', value: e.mode.replace(/^0/, '') }); if (m) { await act('Changing permissions', () => sftp.chmod(t(), join(cwd, e.name), m)); await refresh(); } }} />
                        <IconButton label={`Delete ${e.name}`} icon="Trash2" onClick={async () => { if (await askConfirm({ title: `Delete ${join(cwd, e.name)} on the server?`, body: 'This cannot be undone.', confirmLabel: 'Delete', danger: true })) { await act('Deleting', () => sftp.remove(t(), join(cwd, e.name))); await refresh(); } }} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!entries.length && <p className="p-4 text-center text-xs text-fg-subtle">Empty folder. Drop files here to upload them.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
