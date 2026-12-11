import { useEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState, SCREEN_SECRET_KEY } from '~/state/screenState';
import { chooseAgain, oneOf, seedObj, seedOver } from '~/state/screenSeed';
import { Badge, Button, Empty, Icon, IconButton, Segmented, Select, Switch, TextInput } from '~/components/ui';
import { cn, copyText, download, downloadText, formatBytes, toCsv } from '~/lib/util';
import { matchGlob, methodName, uniqueNames } from './_zip';
import { archivePaths, cleanPath, packZip, type OpenEntry } from './_zipjs';
import { openArchive, type OpenArchive } from './_archive';
import { packTar } from './_tar';
type OpenZip = OpenArchive;
import { estimatePassphrase } from './_crypto';

type Tab = 'create' | 'open';
interface Item { path: string; file: File }
interface Progress { done: number; total: number; current: string }

const LEVELS = [{ value: '0', label: 'Store (no compression, fastest)' }, { value: '1', label: 'Fast' }, { value: '6', label: 'Normal' }, { value: '9', label: 'Maximum (smallest, slowest)' }];
const FORMATS = [{ value: 'zip', label: 'ZIP (opens everywhere)' }, { value: 'tar', label: 'TAR (no compression)' }, { value: 'tar.gz', label: 'TAR.GZ (gzip compressed)' }];
const CIPHERS = [{ value: 'aes', label: 'AES-256 (strong; 7-Zip, WinZip, Keka, macOS)' }, { value: 'zipcrypto', label: 'ZipCrypto (weak; opens in Windows Explorer)' }];
const ZIP_TYPES = '.7z,.rar,.tar,.tgz,.gz,.tbz,.tbz2,.bz2,.txz,.xz,.iso,.cab,.cpio,.ar,.deb,.a,.xar,.pkg,.lzh,.lha,.zip,.jar,.war,.docx,.xlsx,.pptx,.epub,.apk,.ipa,.odt,.ods,.odp,.cbz,.kmz,application/zip,application/x-zip-compressed';
const ratio = (size: number, packed: number) => (size > 0 ? `${Math.max(0, (1 - packed / size) * 100).toFixed(0)}%` : '');
const stamp = (d: Date | null) => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '');

/** Walks dropped files and folders, keeping each file's path and noting folders that are empty. */
export async function readDropped(items: DataTransferItemList | null, fallback: FileList | null): Promise<{ items: Item[]; emptyFolders: string[] }> {
  const out: Item[] = [], empty: string[] = [];
  const roots = [...(items ?? [])].map((i) => (i as any).webkitGetAsEntry?.()).filter(Boolean);
  const walk = async (entry: any): Promise<void> => {
    const path = String(entry.fullPath ?? entry.name).replace(/^\//, '');
    if (entry.isFile) out.push({ path, file: await new Promise<File>((res, rej) => entry.file(res, rej)) });
    else if (entry.isDirectory) {
      const reader = entry.createReader();
      let count = 0;
      // readEntries returns the folder in batches, and an empty batch marks the end.
      for (;;) {
        const batch: any[] = await new Promise((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        count += batch.length;
        for (const e of batch) await walk(e);
      }
      if (!count) empty.push(path);
    }
  };
  for (const r of roots) { try { await walk(r); } catch { /* unreadable entry: skip it */ } }
  if (!out.length && !empty.length) for (const f of [...(fallback ?? [])]) out.push({ path: f.name, file: f });
  return { items: out, emptyFolders: empty };
}

function Bar({ p, onStop }: { p: Progress; onStop: () => void }) {
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  return (
    <div className="rounded-lg border border-line bg-raised/40 p-3">
      <div className="flex items-center gap-2 text-xs"><Icon name="LoaderCircle" size={13} className="animate-spin text-accent" /><span className="font-medium text-fg">{pct}%</span>
        <span className="min-w-0 flex-1 truncate font-mono text-2xs text-fg-subtle">{p.current}</span><span className="text-2xs text-fg-subtle">{formatBytes(p.done)} of {formatBytes(p.total)}</span>
        <Button onClick={onStop}>Stop</Button></div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${pct}%` }} /></div>
    </div>
  );
}
function ErrorCard({ title, text }: { title: string; text: string }) {
  return <div className="flex gap-2.5 rounded-lg border border-danger/30 bg-danger/[0.07] p-3"><Icon name="CircleAlert" size={15} className="mt-0.5 shrink-0 text-danger" /><div><div className="text-xs font-medium text-danger">{title}</div><div className="mt-1 text-xs text-fg-muted">{text}</div></div></div>;
}
function Field({ label, children, help }: { label: string; children: React.ReactNode; help?: string }) {
  return <label className="block"><div className="mb-1 text-xs text-fg-muted">{label}</div>{children}{help && <div className="mt-1 text-2xs text-fg-subtle">{help}</div>}</label>;
}

/** What each pane saves with the tab. Passwords go only to a copy of the tab (under the screen state's secrets). */
const CREATE_START = { name: 'archive', level: '6', kind: 'zip' as 'zip' | 'tar' | 'tar.gz', folder: '', protect: false, cipher: 'aes', files: 0, password: '' };
const OPEN_START = { file: '', filter: '', sort: 'archive', flatten: false, password: '' };
type CreateSaved = typeof CREATE_START;
type OpenSaved = typeof OPEN_START;

function CreatePane({ start, onState }: { start: CreateSaved; onState: (s: CreateSaved) => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [emptyFolders, setEmptyFolders] = useState<string[]>([]);
  const [name, setName] = useState(start.name);
  const [level, setLevel] = useState(start.level);
  const [kind, setKind] = useState<'zip' | 'tar' | 'tar.gz'>(start.kind);
  const [folder, setFolder] = useState(start.folder);
  const [protect, setProtectRaw] = useState(start.protect);
  const setProtect = setProtectRaw;
  const [password, setPassword] = useState(start.password);
  const [show, setShow] = useState(false);
  const [cipher, setCipher] = useState(start.cipher);
  useEffect(() => { onState({ name, level, kind, folder, protect, cipher, password, files: items.length }); }, [name, level, kind, folder, protect, cipher, password, items.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const [over, setOver] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ blob: Blob; filename: string; ms: number; files: number; size: number; cipher: string } | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const filesRef = useRef<HTMLInputElement>(null), folderRef = useRef<HTMLInputElement>(null);
  useEffect(() => () => ctl.current?.abort(), []);

  const add = (more: Item[], empties: string[] = []) => { setDone(null); setError(''); setItems((cur) => [...cur, ...more]); setEmptyFolders((cur) => [...cur, ...empties]); };
  const pick = (list: FileList | null) => { if (list?.length) add([...list].map((f) => ({ path: (f as any).webkitRelativePath || f.name, file: f }))); };
  const total = useMemo(() => items.reduce((a, i) => a + i.file.size, 0), [items]);
  const paths = useMemo(() => archivePaths(items.map((i) => i.path), folder), [items, folder]);
  const folders = useMemo(() => new Set(paths.flatMap((p) => { const parts = p.split('/').slice(0, -1); return parts.map((_, i) => parts.slice(0, i + 1).join('/')); })).size, [paths]);
  const est = estimatePassphrase(password);
  const base = name.trim().replace(/\.(zip|tar|tar\.gz|tgz)$/i, '').replace(/[\\/:*?"<>|]/g, '-') || 'archive';

  async function go() {
    if (!items.length || progress) return;
    if (kind === 'zip' && protect && !password) { setError('Enter a password, or turn password protection off.'); return; }
    const c = new AbortController(); ctl.current = c;
    setError(''); setDone(null); setProgress({ done: 0, total, current: '' });
    const t0 = performance.now();
    try {
      if (kind !== 'zip') {
        // TAR has no encryption of its own; the same path rules as the ZIP (cleaned, inside the optional folder) apply.
        const names = archivePaths(items.map((i) => i.path), folder);
        const blob = await packTar(items.map((i, n) => ({ path: names[n], data: i.file, modified: i.file.lastModified })), {
          gzip: kind === 'tar.gz', level: Math.max(1, Number(level)), folders: archivePaths(emptyFolders, folder), signal: c.signal,
          onProgress: (d, t) => setProgress({ done: d, total: t, current: kind === 'tar.gz' ? 'Compressing' : '' }),
        });
        setDone({ blob, filename: `${base}.${kind}`, ms: performance.now() - t0, files: items.length, size: total, cipher: '' });
        return;
      }
      const blob = await packZip(items.map((i) => ({ path: i.path, data: i.file, modified: i.file.lastModified })), {
        level: Number(level), folder, emptyFolders, password: protect ? password : undefined, encryption: cipher as 'aes' | 'zipcrypto', signal: c.signal,
        onProgress: (d, t, current) => setProgress({ done: d, total: t, current }),
      });
      setDone({ blob, filename: `${base}.zip`, ms: performance.now() - t0, files: items.length, size: total, cipher: protect ? (cipher === 'aes' ? 'AES-256' : 'ZipCrypto') : '' });
    } catch (e) { if ((e as Error).name !== 'AbortError') setError((e as Error).message || 'The archive could not be created.'); }
    finally { setProgress(null); ctl.current = null; }
  }

  return (
    <div className="mx-auto grid max-w-6xl gap-3 p-3 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-3">
        <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={async (e) => { e.preventDefault(); setOver(false); const r = await readDropped(e.dataTransfer.items, e.dataTransfer.files); add(r.items, r.emptyFolders); }}
          className={cn('flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-5 text-center transition-colors', over ? 'border-accent bg-accent/5' : 'border-line-strong bg-raised/40')}>
          <input ref={filesRef} type="file" hidden multiple data-role="files" onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
          <input ref={folderRef} type="file" hidden multiple data-role="folder" {...({ webkitdirectory: '', directory: '' } as any)} onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
          <div className="text-[13px] font-medium text-fg">Drop files and folders here</div>
          <div className="text-xs text-fg-subtle">Folders keep their structure inside the archive. Nothing is uploaded.</div>
          {!items.length && start.files > 0 && <div className="text-xs text-fg-muted">{chooseAgain(`${start.files} file${start.files === 1 ? '' : 's'}`)}</div>}
          <div className="mt-1 flex gap-2"><Button onClick={() => filesRef.current?.click()}><Icon name="FilePlus2" size={13} />Add files</Button><Button onClick={() => folderRef.current?.click()}><Icon name="FolderPlus" size={13} />Add folder</Button></div>
        </div>
        {items.length > 0 && (
          <div className="rounded-lg border border-line">
            <div className="flex items-center gap-2 border-b border-line bg-raised/50 px-3 py-1.5 text-xs">
              <span className="font-medium text-fg">{items.length.toLocaleString()} file{items.length === 1 ? '' : 's'}</span><span className="text-fg-subtle">{folders ? `${folders.toLocaleString()} folder${folders === 1 ? '' : 's'} · ` : ''}{formatBytes(total)}</span>
              <Button variant="ghost" className="ml-auto" onClick={() => { setItems([]); setEmptyFolders([]); setDone(null); }}>Clear</Button>
            </div>
            <div className="max-h-[46vh] overflow-auto scroll-thin">
              {items.slice(0, 500).map((it, i) => (
                <div key={`${it.path}-${i}`} className="group flex h-7 items-center gap-2 border-t border-line px-3 text-xs first:border-t-0 hover:bg-raised/60">
                  <Icon name="File" size={12} className="shrink-0 text-fg-subtle" />
                  <span className="min-w-0 flex-1 truncate font-mono text-fg" title={paths[i]}>{paths[i]}</span>
                  <span className="shrink-0 font-mono text-2xs text-fg-subtle">{formatBytes(it.file.size)}</span>
                  <button type="button" aria-label={`Remove ${it.path}`} onClick={() => { setItems((cur) => cur.filter((_, n) => n !== i)); setDone(null); }} className="rounded p-0.5 text-fg-subtle opacity-0 hover:text-fg focus:opacity-100 group-hover:opacity-100"><Icon name="X" size={12} /></button>
                </div>
              ))}
              {items.length > 500 && <div className="border-t border-line px-3 py-1.5 text-2xs text-fg-subtle">and {(items.length - 500).toLocaleString()} more files</div>}
            </div>
          </div>
        )}
      </div>
      <div className="space-y-3">
        <div className="space-y-3 rounded-lg border border-line bg-raised/40 p-3">
          <Field label="Archive name"><TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="archive" /></Field>
          <Field label="Format" help={kind === 'zip' ? undefined : kind === 'tar' ? 'TAR joins the files without compressing them. It is the usual container on Linux and macOS.' : 'TAR.GZ is a TAR compressed as a whole with gzip: the standard archive on Linux and for source code. It has no password protection; encrypt the finished file with File Encryption if needed.'}>
            <Select value={kind} onChange={(v) => setKind(v as 'zip' | 'tar' | 'tar.gz')} choices={FORMATS} /></Field>
          {kind !== 'tar' && <Field label="Compression"><Select value={kind === 'tar.gz' && level === '0' ? '1' : level} onChange={setLevel} choices={kind === 'tar.gz' ? LEVELS.slice(1) : LEVELS} /></Field>}
          <Field label="Put everything inside a folder" help="Optional. Leave empty to keep paths as they are."><TextInput value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="Folder name" /></Field>
          {kind === 'zip' && <div className="flex items-center justify-between"><label htmlFor="zip-protect" className="text-xs text-fg">Protect with a password</label><Switch id="zip-protect" checked={protect} onChange={setProtect} /></div>}
          {kind === 'zip' && protect && <>
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1"><Field label="Password"><TextInput type={show ? 'text' : 'password'} autoComplete="new-password" className="font-mono" value={password} onChange={(e) => setPassword(e.target.value)} /></Field></div>
              <IconButton label={show ? 'Hide password' : 'Show password'} icon={show ? 'EyeOff' : 'Eye'} className="h-8 w-8" onClick={() => setShow(!show)} />
            </div>
            {password && <div className="text-2xs text-fg-subtle">{est.label}: about {est.bits} bits.{est.warnings[0] ? ` ${est.warnings[0]}` : ''}</div>}
            <Field label="Encryption" help={cipher === 'aes' ? 'File contents are encrypted. File names stay readable, as in every standard ZIP. Windows Explorer cannot open AES archives; use 7-Zip there.' : 'ZipCrypto can be broken with modest effort. Use it only when the recipient cannot open AES archives.'}><Select value={cipher} onChange={setCipher} choices={CIPHERS} /></Field>
          </>}
          <Button variant="primary" size="md" className="w-full" disabled={!items.length || !!progress} onClick={go}><Icon name="FileArchive" size={14} />Create {kind === 'zip' ? 'ZIP' : kind === 'tar' ? 'TAR' : 'TAR.GZ'}</Button>
        </div>
        {progress && <Bar p={progress} onStop={() => ctl.current?.abort()} />}
        {error && <ErrorCard title="Could not create the archive" text={error} />}
        {done && (
          <div className="rounded-lg border border-line">
            <div className="flex items-center gap-3 bg-accent/[0.06] p-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent"><Icon name={done.cipher ? 'FileLock2' : 'FileArchive'} size={17} /></div>
              <div className="min-w-0 flex-1"><div className="truncate font-mono text-xs font-medium text-fg">{done.filename}</div><div className="text-2xs text-fg-subtle">{formatBytes(done.blob.size)}{done.cipher ? ` · ${done.cipher}` : ''}</div></div>
              <Button variant="primary" onClick={() => download(done.blob, done.filename)}><Icon name="Download" size={13} />Save</Button>
            </div>
            {([['Files', done.files.toLocaleString()], ['Original size', formatBytes(done.size)], ['Archive size', formatBytes(done.blob.size)], ['Space saved', ratio(done.size, done.blob.size) || '0%'], ['Time', `${(done.ms / 1000).toFixed(1)} s`]] as [string, string][]).map(([k, v]) => (
              <div key={k} className="flex gap-3 border-t border-line px-3 py-1.5 text-xs"><span className="w-28 text-fg-muted">{k}</span><span className="font-mono text-fg">{v}</span></div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function OpenPane({ start, onState }: { start: OpenSaved; onState: (s: OpenSaved) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [zip, setZip] = useState<OpenZip | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState(start.filter);
  const [sort, setSort] = useState(start.sort);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [password, setPassword] = useState(start.password);
  const [show, setShow] = useState(false);
  const [flatten, setFlatten] = useState(start.flatten);
  useEffect(() => { onState({ file: file?.name ?? start.file, filter, sort, flatten, password }); }, [file, filter, sort, flatten, password]); // eslint-disable-line react-hooks/exhaustive-deps
  const [progress, setProgress] = useState<Progress | null>(null);
  const [note, setNote] = useState('');
  const [over, setOver] = useState(false);
  const ctl = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const zipRef = useRef<OpenZip | null>(null);
  useEffect(() => () => { ctl.current?.abort(); zipRef.current?.close().catch(() => {}); }, []);

  const take = async (f: File | null | undefined) => {
    if (!f) return;
    zipRef.current?.close().catch(() => {});
    setFile(f); setZip(null); zipRef.current = null; setError(''); setNote(''); setPicked(new Set()); setPassword('');
    try { const z = await openArchive(f); zipRef.current = z; setZip(z); }
    catch (e) { setError((e as Error).message); }
  };

  const files = useMemo(() => (zip?.entries ?? []).filter((e) => !e.directory), [zip]);
  const shown = useMemo(() => {
    const list = files.filter((e) => matchGlob(filter, e.name));
    if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === 'size') list.sort((a, b) => b.size - a.size);
    if (sort === 'saved') list.sort((a, b) => (b.size ? 1 - b.packed / b.size : 0) - (a.size ? 1 - a.packed / a.size : 0));
    return list;
  }, [files, filter, sort]);
  const locked = files.some((e) => e.encrypted);
  const stats = useMemo(() => ({ size: files.reduce((a, e) => a + e.size, 0), packed: files.some((e) => e.packed < 0) ? (file?.size ?? 0) : files.reduce((a, e) => a + e.packed, 0),
    folders: new Set(files.flatMap((e) => { const parts = e.name.split('/').slice(0, -1); return parts.map((_, i) => parts.slice(0, i + 1).join('/')); })).size }), [files, file]);
  const targets = picked.size ? shown.filter((e) => picked.has(e.name)) : shown;
  const canPickFolder = typeof (window as any).showDirectoryPicker === 'function';

  async function work(fn: (signal: AbortSignal) => Promise<string>) {
    if (!zip || progress) return;
    const c = new AbortController(); ctl.current = c;
    setError(''); setNote(''); setProgress({ done: 0, total: 0, current: '' });
    try {
      if (locked && targets.some((e) => e.encrypted)) {
        if (!password) throw new Error('This archive is password protected. Enter its password first.');
        if (!(await zip.checkPassword(password))) throw new Error('That password does not open this archive.');
      }
      setNote(await fn(c.signal));
    } catch (e) { if ((e as Error).name !== 'AbortError') setError((e as Error).message || 'The files could not be unpacked.'); }
    finally { setProgress(null); ctl.current = null; }
  }
  const outNames = (list: OpenEntry[]) => (flatten ? uniqueNames(list.map((e) => e.name.split('/').pop() || e.name)) : list.map((e) => cleanPath(e.name) || 'file'));

  /** Each file is streamed from the archive straight into a folder on disk, with its sub-folders. */
  const toFolder = () => work(async (signal) => {
    const root = await (window as any).showDirectoryPicker({ mode: 'readwrite' });
    const names = outNames(targets), total = targets.reduce((a, e) => a + e.size, 0);
    let done = 0;
    for (let i = 0; i < targets.length; i++) {
      const parts = names[i].split('/');
      let dir = root;
      for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create: true });
      const handle = await dir.getFileHandle(parts[parts.length - 1], { create: true });
      await zip!.pipe(targets[i].name, await handle.createWritable(), { password, signal, onProgress: (d) => setProgress({ done: done + d, total, current: names[i] }) });
      done += targets[i].size;
    }
    return `${targets.length.toLocaleString()} file${targets.length === 1 ? '' : 's'} extracted to "${root.name}".`;
  });
  const saveEach = (list: OpenEntry[]) => work(async (signal) => {
    const names = uniqueNames(list.map((e) => e.name.split('/').pop() || e.name));
    const out = await zip!.extract(new Set(list.map((e) => e.name)), { password, signal, onProgress: (done, total, current) => setProgress({ done, total, current }) });
    out.forEach((f, i) => download(f.blob, names[i]));
    return `${out.length.toLocaleString()} file${out.length === 1 ? '' : 's'} saved.`;
  });
  const csv = () => toCsv(['Path', 'Size (bytes)', 'Packed (bytes)', 'Method', 'Encryption', 'Modified', 'CRC-32'], shown.map((e) => [e.name, e.size, e.packed < 0 ? '' : e.packed, e.methodLabel ?? methodName(e.method), e.cipher, stamp(e.modified), e.crc < 0 ? '' : e.crc.toString(16).padStart(8, '0')]));

  const picker = <input ref={inputRef} type="file" hidden accept={ZIP_TYPES} onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />;
  const dropProps = { onDragOver: (e: React.DragEvent) => { e.preventDefault(); setOver(true); }, onDragLeave: () => setOver(false), onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]); } };

  if (!zip) {
    return (
      <div className="flex h-full min-h-0 flex-col gap-3 p-3" {...dropProps}>
        {picker}
        {error && <ErrorCard title="Could not open the archive" text={error} />}
        <div onClick={() => inputRef.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
          className={cn('flex min-h-[200px] flex-1 cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border border-dashed p-6 text-center transition-colors', over ? 'border-accent bg-accent/5' : 'border-line-strong bg-raised/40 hover:border-fg-subtle hover:bg-raised/70')}>
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-panel text-fg-muted"><Icon name={file && !error ? 'LoaderCircle' : 'FileArchive'} size={18} strokeWidth={1.6} className={file && !error ? 'animate-spin' : ''} /></div>
          <div><div className="text-[13px] font-medium text-fg">Choose an archive or drop one here</div>
            {!file && start.file && <div className="mt-1 text-xs text-fg-muted">{chooseAgain(start.file)}</div>}
            <div className="mt-1 max-w-sm text-xs text-fg-subtle">ZIP, 7z, RAR, TAR, TAR.GZ, TAR.BZ2, TAR.XZ, GZ and ISO, plus CAB, CPIO, AR and ZIP-based files such as DOCX, EPUB, JAR and APK. Password-protected ZIP archives (AES and ZipCrypto) open with their password; encrypted 7z and RAR cannot be decrypted here.</div></div>
        </div>
      </div>
    );
  }

  const allShownPicked = shown.length > 0 && shown.every((e) => picked.has(e.name));
  return (
    <div className={cn('flex h-full min-h-0 flex-col', over && 'bg-accent/5')} {...dropProps}>
      {picker}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-1.5">
        <span className="max-w-[220px] truncate font-mono text-xs font-medium text-fg" title={file?.name}>{file?.name}</span>
        <Badge>{zip.format}</Badge>
        {locked && <Badge tone="warn">Password protected</Badge>}
        <div className="w-52"><TextInput value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter: *.png, docs/" /></div>
        <div className="w-44"><Select value={sort} onChange={setSort} choices={[{ value: 'archive', label: 'Archive order' }, { value: 'name', label: 'Name' }, { value: 'size', label: 'Largest first' }, { value: 'saved', label: 'Best compressed first' }]} /></div>
        <div className="ml-auto flex items-center gap-1">
          <IconButton label="Copy list as CSV" icon="Copy" onClick={() => copyText(csv(), 'Copied as CSV')} />
          <IconButton label="Download list as CSV" icon="Download" onClick={() => downloadText(csv(), `${file?.name ?? 'archive'}-contents.csv`, 'text/csv')} />
          <Button onClick={() => inputRef.current?.click()}>Open another</Button>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-end gap-x-5 gap-y-2 border-b border-line px-3 py-2">
        {([['Files', files.length.toLocaleString()], ['Folders', stats.folders.toLocaleString()], ['Archive size', formatBytes(file?.size ?? 0)], ['Unpacked size', formatBytes(stats.size)], ['Space saved', ratio(stats.size, stats.packed) || '0%']] as [string, string][]).map(([k, v]) => (
          <div key={k}><div className="eyebrow">{k}</div><div className="font-mono text-[13px] font-semibold text-fg">{v}</div></div>
        ))}
        <div className="ml-auto flex flex-wrap items-end gap-2">
          {locked && <div className="flex items-end gap-1"><div className="w-44"><TextInput type={show ? 'text' : 'password'} autoComplete="off" className="font-mono" placeholder="Archive password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
            <IconButton label={show ? 'Hide password' : 'Show password'} icon={show ? 'EyeOff' : 'Eye'} onClick={() => setShow(!show)} /></div>}
          <label className="flex items-center gap-1.5 text-xs text-fg-muted"><Switch checked={flatten} onChange={setFlatten} />Drop folder paths</label>
          {canPickFolder && <Button variant="primary" disabled={!targets.length || !!progress} onClick={toFolder}><Icon name="FolderDown" size={13} />Extract {picked.size ? `${targets.length} selected` : 'all'} to a folder</Button>}
          <Button variant={canPickFolder ? undefined : 'primary'} disabled={!targets.length || !!progress} onClick={() => saveEach(targets)}><Icon name="Download" size={13} />Save {picked.size ? `${targets.length} selected` : `all ${targets.length}`} as files</Button>
        </div>
      </div>
      {zip.notes.length > 0 && <div className="shrink-0 border-b border-line bg-info/[0.06] px-3 py-1.5 text-2xs text-fg-muted">{zip.notes.map((n) => <div key={n} className="flex items-start gap-1.5"><Icon name="Info" size={12} className="mt-0.5 shrink-0 text-info" /><span>{n}</span></div>)}</div>}
      {(progress || error || note) && <div className="shrink-0 space-y-2 border-b border-line p-3">
        {progress && <Bar p={progress} onStop={() => ctl.current?.abort()} />}
        {error && <ErrorCard title="Could not extract" text={error} />}
        {note && <div className="flex items-center gap-2 text-xs text-fg-muted"><Icon name="Check" size={13} className="text-accent" />{note}</div>}
      </div>}
      <div className="min-h-0 flex-1 overflow-auto scroll-thin">
        {!shown.length ? <Empty icon="SearchX" title={files.length ? 'No file matches the filter' : 'This archive contains no files'} /> : (
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead><tr>
              <th className="sticky top-0 z-10 w-8 border-b border-line bg-raised px-3 py-1.5"><input type="checkbox" aria-label="Select all" checked={allShownPicked} onChange={() => setPicked(allShownPicked ? new Set() : new Set(shown.map((e) => e.name)))} /></th>
              {['Path', 'Size', 'Packed', 'Saved', 'Method', 'Modified', 'CRC-32', ''].map((c, i) => <th key={i} className="sticky top-0 z-10 whitespace-nowrap border-b border-line bg-raised px-3 py-1.5 text-left text-2xs font-medium uppercase tracking-wider text-fg-muted">{c}</th>)}
            </tr></thead>
            <tbody>
              {shown.slice(0, 3000).map((e) => (
                <tr key={e.name} className="hover:bg-raised/60">
                  <td className="border-b border-line px-3 py-1"><input type="checkbox" aria-label={`Select ${e.name}`} checked={picked.has(e.name)} onChange={() => setPicked((s) => { const n = new Set(s); if (n.has(e.name)) n.delete(e.name); else n.add(e.name); return n; })} /></td>
                  <td className="max-w-[460px] truncate border-b border-line px-3 py-1 font-mono text-fg" title={e.name}>{e.encrypted && <Icon name="Lock" size={11} className="mr-1 inline text-warn" />}{e.name}</td>
                  <td className="whitespace-nowrap border-b border-line px-3 py-1 font-mono tabular-nums">{formatBytes(e.size)}</td>
                  <td className="whitespace-nowrap border-b border-line px-3 py-1 font-mono tabular-nums text-fg-muted">{e.packed < 0 ? '' : formatBytes(e.packed)}</td>
                  <td className="border-b border-line px-3 py-1 font-mono tabular-nums text-fg-muted">{e.packed < 0 ? '' : ratio(e.size, e.packed)}</td>
                  <td className="whitespace-nowrap border-b border-line px-3 py-1 text-fg-muted">{e.methodLabel ?? methodName(e.method)}{e.cipher ? ` + ${e.cipher}` : ''}</td>
                  <td className="whitespace-nowrap border-b border-line px-3 py-1 font-mono text-fg-muted">{stamp(e.modified)}</td>
                  <td className="border-b border-line px-3 py-1 font-mono text-fg-subtle">{e.crc < 0 ? '' : e.crc.toString(16).padStart(8, '0')}</td>
                  <td className="border-b border-line px-2 py-1 text-right"><IconButton label={`Save ${e.name.split('/').pop()}`} icon="Download" disabled={!!progress} onClick={() => saveEach([e])} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {shown.length > 3000 && <div className="px-3 py-2 text-2xs text-fg-subtle">Showing the first 3,000 of {shown.length.toLocaleString()} entries. Use the filter to narrow the list; extraction covers every matching entry.</div>}
      </div>
    </div>
  );
}

/** The settings a saved item (or the tab this one is a copy of) holds; passwords only in a copy. */
function savedStart(tabId: string) {
  const st = screenStart(tabId);
  if (!st) return undefined;
  const secret = seedObj(st[SCREEN_SECRET_KEY]);
  const pw = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    tab: oneOf(['create', 'open'])(st.tab) ? st.tab as Tab : undefined,
    create: { ...seedOver(CREATE_START, st.create, { level: oneOf(LEVELS.map((l) => l.value)), kind: oneOf(['zip', 'tar', 'tar.gz']), cipher: oneOf(CIPHERS.map((c) => c.value)) }), password: pw(secret.create) },
    open: { ...seedOver(OPEN_START, st.open, { sort: oneOf(['archive', 'name', 'size', 'saved']) }), password: pw(secret.open) },
  };
}

export default function ZipView({ entry, tabId }: ToolViewProps) {
  const opens = (e?: string) => e === 'zip-browser' || e === 'zip-tool' || e === 'archive-extractor' || e === 'tar-extract';
  const [seed] = useState(() => savedStart(tabId));
  const [tab, setTab] = useState<Tab>(seed?.tab ?? (opens(entry) ? 'open' : 'create'));
  // The pane chosen at mount already follows the entry (or the saved state); later entries switch it.
  const lastEntry = useRef(entry);
  useEffect(() => { if (entry === lastEntry.current) return; lastEntry.current = entry; setTab(opens(entry) ? 'open' : 'create'); }, [entry]);
  const [create, setCreate] = useState<CreateSaved>(seed?.create ?? CREATE_START);
  const [open, setOpen] = useState<OpenSaved>(seed?.open ?? OPEN_START);
  const { password: createPassword, ...createSaved } = create;
  const { password: openPassword, ...openSaved } = open;
  useScreenState(tabId, { tab, create: createSaved, open: openSaved, [SCREEN_SECRET_KEY]: { create: createPassword, open: openPassword } });
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-3 border-b border-line bg-panel px-3 py-1.5">
        <Segmented value={tab} onChange={setTab} items={[{ value: 'create', label: 'Create' }, { value: 'open', label: 'Browse and extract' }]} />
        <span className="flex items-center gap-1.5 truncate text-2xs text-fg-subtle"><Icon name="Lock" size={11} />Runs on this device. Files are streamed, so archives larger than memory work.</span>
      </div>
      {/* Both panes stay mounted so switching tabs keeps the file list and the open archive. */}
      <div className={cn('min-h-0 flex-1 overflow-auto scroll-thin', tab !== 'create' && 'hidden')}><CreatePane start={seed?.create ?? CREATE_START} onState={setCreate} /></div>
      <div className={cn('min-h-0 flex-1', tab !== 'open' && 'hidden')}><OpenPane start={seed?.open ?? OPEN_START} onState={setOpen} /></div>
    </div>
  );
}
