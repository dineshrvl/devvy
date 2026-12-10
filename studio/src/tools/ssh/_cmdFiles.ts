/**
 * File transfer commands: scp, rsync over ssh, sftp batches and sshfs mounts. Each has a model the form
 * edits, a builder for Linux, macOS and Windows, and a parser for pasted commands (unknown flags kept).
 */
import { buildSsh, parseSshWords, SSH_DEFAULTS } from './_cmdSsh';
import { CmdBuilder, dest, getopt, lines, num, splitDest, type Built, type Explain, type FlagSpec, type V, type Warn } from './_cmdCore';
import { homePath, localPath, tokenize, type Os } from './_shell';

export interface Remote { user: string; host: string; port: string; path: string }

/** "[user@]host:path" or "scp://[user@]host[:port]/path"; null for a local path (C:\ and ./a:b are local). */
export function readRemote(s: string): Remote | null {
  const uri = /^(?:scp|sftp|rsync|ssh):\/\/([^/]+)(\/.*)?$/i.exec(s);
  if (uri) { const d = splitDest(`ssh://${uri[1]}`); return { user: d.user, host: d.host, port: d.port, path: (uri[2] ?? '').replace(/^\/~\//, '~/') }; }
  if (/^[A-Za-z]:[\\/]/.test(s) || s.startsWith('/') || s.startsWith('./') || s.startsWith('../') || s.startsWith('~')) return null;
  const m = /^((?:[^@:/\s]+@)?(?:\[[^\]]+\]|[^:/\s]+)):(.*)$/.exec(s);
  if (!m) return null;
  const d = splitDest(m[1]);
  return { user: d.user, host: d.host.replace(/^\[(.*)\]$/, '$1'), port: '', path: m[2] };
}
const remoteSpec = (user: string, host: string, path: string) => `${dest(user, host)}:${path}`;

// ---------------------------------------------------------------- scp

export const SCP_FLAGS: Record<string, FlagSpec> = {
  '3': { text: 'Copy between two remote hosts through this computer (instead of directly between them).' },
  '4': { text: 'IPv4 only.' }, '6': { text: 'IPv6 only.' },
  A: { text: 'Forward the SSH agent to the remote side.' }, B: { text: 'Batch mode: never ask for passwords.' },
  C: { text: 'Compress the data in transit.' }, D: { arg: true, text: 'Path of the sftp server program on the remote side.' },
  F: { arg: true, text: 'Use this ssh configuration file.' }, i: { arg: true, text: 'Identity file (private key) to log in with.' },
  J: { arg: true, text: 'Jump host(s) to connect through.' }, l: { arg: true, text: 'Limit bandwidth, in Kbit/s.' },
  O: { text: 'Use the legacy SCP protocol instead of SFTP (for old servers; remote paths then go through the remote shell).' },
  o: { arg: true, text: 'ssh configuration option.' }, P: { arg: true, text: 'Port of the SSH server (capital P for scp).' },
  p: { text: 'Preserve modification times, access times and permissions.' }, q: { text: 'Quiet: no progress meter.' },
  R: { text: 'Remote-to-remote copies run from the source host.' }, r: { text: 'Copy directories recursively.' },
  S: { arg: true, text: 'Program to use for the connection instead of ssh.' }, s: { text: 'Use the SFTP protocol (the default since OpenSSH 9.0).' },
  T: { text: 'Do not check that the remote side sent only the files asked for (legacy protocol).' }, v: { text: 'Verbose: show debugging messages.' },
  X: { arg: true, text: 'An SFTP protocol option, such as buffer=... or nrequests=....' },
};

export const SCP_DEFAULTS = (): V => ({
  direction: 'upload', user: '', host: '', port: '', remotePaths: '', localPaths: '', sources: '', target: '',
  recursive: false, preserve: false, compression: false, identity: '', jump: '', limit: '', quiet: false, verbose: 0, legacy: false, threeWay: false,
  options: '', more: [] as { flag: string; arg?: string }[], unknown: [] as string[],
});

export function buildScp(v0: V, os: Os): Built {
  const v = { ...SCP_DEFAULTS(), ...v0 };
  const b = new CmdBuilder(os, 'scp', 'Secure copy over SSH.');
  if (v.threeWay) b.add(['-3'], SCP_FLAGS['3'].text);
  if (v.recursive) b.add(['-r'], SCP_FLAGS.r.text);
  if (v.preserve) b.add(['-p'], SCP_FLAGS.p.text);
  if (v.compression) b.add(['-C'], SCP_FLAGS.C.text);
  if (v.quiet) b.add(['-q'], SCP_FLAGS.q.text);
  if (v.verbose) b.add([`-${'v'.repeat(Math.min(3, v.verbose))}`], SCP_FLAGS.v.text);
  if (v.legacy) b.add(['-O'], SCP_FLAGS.O.text);
  if (num(v.port)) b.add(['-P', num(v.port)], `Port ${num(v.port)} on the server (scp uses capital -P; -p means preserve).`);
  for (const id of lines(v.identity)) b.add(['-i', localPath(id, os)], SCP_FLAGS.i.text);
  if (v.jump) b.add(['-J', v.jump], `${SCP_FLAGS.J.text} (${v.jump}).`);
  if (num(v.limit)) b.add(['-l', num(v.limit)], `Limit bandwidth to ${num(v.limit)} Kbit/s (about ${Math.round(Number(v.limit) / 8)} KB/s).`);
  for (const o of lines(v.options)) b.add(['-o', o], `ssh option ${o}.`);
  for (const m of v.more as { flag: string; arg?: string }[]) b.add(m.arg !== undefined ? [m.flag, m.arg] : [m.flag], SCP_FLAGS[m.flag.slice(1)]?.text ?? 'Option.');
  if ((v.unknown as string[]).length) b.parts.push({ words: v.unknown, text: 'Not recognised: passed to scp as written.' });
  const remotes = lines(v.remotePaths), locals = lines(v.localPaths).map((p) => localPath(p, os));
  if (v.direction === 'upload') {
    locals.forEach((p) => b.add([p], `Copy ${p} from this computer.`));
    const to = remotes[0] ?? '';
    b.add([remoteSpec(v.user, v.host, to)], `To ${to || 'the home folder'} on ${v.host || 'the server'}${to.endsWith('/') ? ' (into that folder)' : ''}.`);
  } else if (v.direction === 'download') {
    remotes.forEach((p) => b.add([remoteSpec(v.user, v.host, p)], `Copy ${p} from ${v.host || 'the server'}.`));
    b.add([locals[0] ?? '.'], `To ${locals[0] ?? 'the current folder'} on this computer.`);
  } else {
    lines(v.sources).forEach((p) => b.add([p], 'Source.'));
    b.add([String(v.target ?? '').trim() || '.'], 'Destination.');
  }
  b.warn('warn', 'scp overwrites files of the same name at the destination without asking. Use rsync with --ignore-existing or --backup to be careful.');
  if (v.recursive) b.warn('info', 'With -r, copying dir to a destination folder that already exists puts it inside as dest/dir; scp has no trailing-slash rule like rsync.');
  if (v.legacy) b.warn('warn', 'Legacy protocol (-O): remote paths are expanded by the remote shell, so quotes and wildcards behave differently and file names with spaces need extra quoting.');
  if (lines(v.options).some((o) => /stricthostkeychecking[=\s]+no/i.test(o))) b.warn('danger', 'StrictHostKeyChecking=no accepts any host key: a man in the middle could receive your files.');
  if (os === 'windows' && v.direction !== 'upload' && /^[A-Za-z]:/.test(locals[0] ?? '')) b.warn('info', 'A Windows drive path such as C:\\x is fine for scp on Windows; on the remote side use / paths.');
  b.plain.push(v.direction === 'upload' ? `Copies ${locals.length || 'the'} file${locals.length === 1 ? '' : 's'} to ${v.host || 'the server'}.` : v.direction === 'download' ? `Copies from ${v.host || 'the server'} to this computer.` : 'Copies between the given places.');
  return b.done();
}

export function parseScpWords(words: string[]): { v: V; explain: Explain[]; warnings: Warn[] } {
  const v = SCP_DEFAULTS();
  const explain: Explain[] = [{ token: words[0], text: 'Secure copy over SSH.' }];
  const { flags, positionals } = getopt(words.slice(1), SCP_FLAGS, { permute: true });
  for (const f of flags) {
    const c = f.flag.slice(1);
    if (!f.known) { v.unknown.push(f.flag); explain.push({ token: f.flag, text: 'Unknown scp option: scp will refuse it.', unknown: true }); continue; }
    explain.push({ token: f.arg !== undefined ? `${f.flag} ${f.arg}` : f.flag, text: SCP_FLAGS[c].text });
    switch (c) {
      case '3': v.threeWay = true; break;
      case 'r': v.recursive = true; break;
      case 'p': v.preserve = true; break;
      case 'C': v.compression = true; break;
      case 'q': v.quiet = true; break;
      case 'v': v.verbose++; break;
      case 'O': v.legacy = true; break;
      case 'P': if (/^\d+$/.test(f.arg ?? '')) v.port = f.arg; else v.more.push({ flag: '-P', arg: f.arg }); break;
      case 'i': v.identity = [...lines(v.identity), homePath(f.arg ?? '')].join('\n'); break;
      case 'J': v.jump = f.arg; break;
      case 'l': if (/^\d+$/.test(f.arg ?? '')) v.limit = f.arg; else v.more.push({ flag: '-l', arg: f.arg }); break;
      case 'o': v.options = [...lines(v.options), f.arg].join('\n'); break;
      default: v.more.push(f.arg !== undefined ? { flag: f.flag, arg: f.arg } : { flag: f.flag });
    }
  }
  const target = positionals[positionals.length - 1] ?? '';
  const sources = positionals.slice(0, -1);
  sources.forEach((s) => explain.push({ token: s, text: readRemote(s) ? `Source on ${readRemote(s)!.host}.` : 'Source on this computer.' }));
  if (target) explain.push({ token: target, text: readRemote(target) ? `Destination on ${readRemote(target)!.host}.` : 'Destination on this computer.' });
  const rt = readRemote(target), rs = sources.map(readRemote);
  if (rt && rs.every((r) => !r) && sources.length) {
    Object.assign(v, { direction: 'upload', user: rt.user, host: rt.host, remotePaths: rt.path, localPaths: sources.map(homePath).join('\n') });
    if (rt.port) v.port = rt.port;
  } else if (!rt && rs.length && rs.every((r) => r && r.host === rs[0]!.host && r.user === rs[0]!.user)) {
    Object.assign(v, { direction: 'download', user: rs[0]!.user, host: rs[0]!.host, remotePaths: rs.map((r) => r!.path).join('\n'), localPaths: homePath(target) });
    if (rs[0]!.port) v.port = rs[0]!.port;
  } else Object.assign(v, { direction: 'raw', sources: sources.join('\n'), target });
  return { v, explain, warnings: [] };
}

// ---------------------------------------------------------------- rsync

const RSYNC_SHORT: Record<string, FlagSpec> = {
  a: { text: 'Archive mode: recursive, and keep symlinks, permissions, times, group, owner and devices (-rlptgoD).' },
  r: { text: 'Recurse into directories.' }, v: { text: 'Verbose: list the files as they are transferred.' }, z: { text: 'Compress data in transit.' },
  h: { text: 'Human-readable numbers (K, M, G).' }, n: { text: 'Dry run: show what would be done without changing anything.' },
  c: { text: 'Compare files by checksum instead of size and time (slower, exact).' }, u: { text: 'Skip files that are newer at the destination.' },
  P: { text: 'Same as --partial --progress: keep partly transferred files and show progress.' }, i: { text: 'Itemise changes (one line per file with what changed).' },
  l: { text: 'Copy symlinks as symlinks.' }, L: { text: 'Copy the files symlinks point to.' }, p: { text: 'Keep permissions.' }, t: { text: 'Keep modification times.' },
  g: { text: 'Keep the group.' }, o: { text: 'Keep the owner (needs root at the destination).' }, D: { text: 'Keep device and special files.' },
  H: { text: 'Keep hard links.' }, A: { text: 'Keep ACLs.' }, X: { text: 'Keep extended attributes.' }, x: { text: 'Do not cross file system boundaries.' },
  R: { text: 'Use relative path names (recreate the source path at the destination).' }, q: { text: 'Quiet.' }, W: { text: 'Copy whole files (no delta algorithm).' },
  S: { text: 'Handle sparse files efficiently.' }, b: { text: 'Make backups of files that are replaced or deleted.' }, d: { text: 'Transfer directories without recursing.' },
  m: { text: 'Prune empty directories.' }, k: { text: 'Treat a symlink to a directory at the destination as a directory.' }, K: { text: 'Treat a symlink to a directory on the receiver as a directory.' },
  O: { text: 'Do not keep directory times.' }, C: { text: 'Ignore files the way CVS does (.git, *.o, and others).' }, E: { text: 'Keep executability.' },
  e: { arg: true, text: 'The remote shell to use: here ssh, with its options.' }, f: { arg: true, text: 'A filter rule.' }, T: { arg: true, text: 'Temporary directory for partial files.' },
  B: { arg: true, text: 'Block size for the delta algorithm.' }, M: { arg: true, text: 'Send this option to the remote rsync.' }, '4': { text: 'IPv4 only.' }, '6': { text: 'IPv6 only.' },
};
const RSYNC_LONG: Record<string, FlagSpec> = {
  archive: RSYNC_SHORT.a, recursive: RSYNC_SHORT.r, verbose: RSYNC_SHORT.v, compress: RSYNC_SHORT.z, 'human-readable': RSYNC_SHORT.h, 'dry-run': RSYNC_SHORT.n,
  checksum: RSYNC_SHORT.c, update: RSYNC_SHORT.u, 'itemize-changes': RSYNC_SHORT.i, rsh: RSYNC_SHORT.e,
  delete: { text: 'Delete files at the destination that are not in the source.' },
  'delete-after': { text: 'Delete extraneous destination files after the transfer, not before.' }, 'delete-excluded': { text: 'Also delete excluded files at the destination.' },
  partial: { text: 'Keep partly transferred files, so an interrupted copy resumes.' }, progress: { text: 'Show progress during the transfer.' },
  'remove-source-files': { text: 'Delete source files once they are copied (a move).' }, 'ignore-existing': { text: 'Skip files that already exist at the destination.' },
  'append-verify': { text: 'Append to shorter destination files and verify the result (resume large files).' }, inplace: { text: 'Update files in place instead of via a temporary copy.' },
  stats: { text: 'Print transfer statistics at the end.' }, 'info': { arg: true, text: 'Fine-grained output, e.g. --info=progress2 for one overall progress line.' },
  exclude: { arg: true, text: 'Skip files matching this pattern.' }, include: { arg: true, text: 'Do not skip files matching this pattern (put before --exclude).' },
  'exclude-from': { arg: true, text: 'Read exclude patterns from this file.' }, 'include-from': { arg: true, text: 'Read include patterns from this file.' },
  bwlimit: { arg: true, text: 'Limit bandwidth (KB/s by default).' }, 'rsync-path': { arg: true, text: 'Path of rsync on the remote side (e.g. "sudo rsync").' },
  chmod: { arg: true, text: 'Change permissions at the destination.' }, chown: { arg: true, text: 'Change owner and group at the destination.' },
  'max-size': { arg: true, text: 'Skip files larger than this.' }, 'min-size': { arg: true, text: 'Skip files smaller than this.' }, timeout: { arg: true, text: 'I/O timeout in seconds.' },
  'backup-dir': { arg: true, text: 'Put backups in this directory.' }, 'link-dest': { arg: true, text: 'Hard-link unchanged files to this directory (snapshots).' },
  'partial-dir': { arg: true, text: 'Keep partial files in this directory.' }, filter: { arg: true, text: 'A filter rule.' }, 'log-file': { arg: true, text: 'Log to this file.' },
  'no-perms': { text: 'Do not keep permissions.' }, 'no-owner': { text: 'Do not keep the owner.' }, 'no-group': { text: 'Do not keep the group.' }, 'no-times': { text: 'Do not keep times.' },
  existing: { text: 'Only update files that already exist at the destination.' }, 'size-only': { text: 'Compare by size only.' }, 'mkpath': { text: 'Create missing destination path components.' },
  'safe-links': { text: 'Ignore symlinks that point outside the tree.' }, 'hard-links': RSYNC_SHORT.H, 'one-file-system': RSYNC_SHORT.x, relative: RSYNC_SHORT.R,
  backup: RSYNC_SHORT.b, quiet: RSYNC_SHORT.q, 'whole-file': RSYNC_SHORT.W, sparse: RSYNC_SHORT.S, 'prune-empty-dirs': RSYNC_SHORT.m, links: RSYNC_SHORT.l, perms: RSYNC_SHORT.p, times: RSYNC_SHORT.t,
  'copy-links': RSYNC_SHORT.L, xattrs: RSYNC_SHORT.X, acls: RSYNC_SHORT.A, 'protect-args': { text: 'Send file names without letting the remote shell interpret them.' },
};

export const RSYNC_DEFAULTS = (): V => ({
  direction: 'upload', user: '', host: '', remotePath: '', localPaths: '', sources: '', target: '',
  archive: true, recursive: false, verbose: true, compress: true, human: true, progress: '', partial: false, delete: false, dryRun: false,
  excludes: '', includes: '', bwlimit: '', checksum: false, update: false, removeSource: false, ignoreExisting: false, rsyncPath: '',
  sshPort: '', sshIdentity: '', sshJump: '', sshExtra: '', more: [] as { flag: string; arg?: string }[], unknown: [] as string[],
});

/** The words of the -e value: ssh with port, key and jump host. */
function rshWords(v: V, os: Os): string {
  const ws = ['ssh'];
  if (num(v.sshPort)) ws.push('-p', num(v.sshPort));
  for (const id of lines(v.sshIdentity)) ws.push('-i', localPath(id, os));
  if (v.sshJump) ws.push('-J', v.sshJump);
  if (String(v.sshExtra ?? '').trim()) ws.push(String(v.sshExtra).trim());
  return ws.length > 1 ? ws.join(' ') : '';
}

export function buildRsync(v0: V, os: Os): Built {
  const v = { ...RSYNC_DEFAULTS(), ...v0 };
  const b = new CmdBuilder(os, 'rsync', 'rsync: copies only what changed, over ssh.');
  const short = [v.archive && 'a', !v.archive && v.recursive && 'r', v.verbose && 'v', v.compress && 'z', v.human && 'h', v.dryRun && 'n', v.checksum && 'c', v.update && 'u', v.progress === 'P' && 'P'].filter(Boolean) as string[];
  if (short.length) b.add([`-${short.join('')}`], short.map((c) => `-${c}: ${RSYNC_SHORT[c].text}`).join(' '));
  if (v.partial) b.add(['--partial'], RSYNC_LONG.partial.text);
  if (v.progress === 'progress') b.add(['--progress'], RSYNC_LONG.progress.text);
  if (v.progress === 'progress2') b.add(['--info=progress2'], 'One overall progress line for the whole transfer.');
  if (v.delete) b.add(['--delete'], RSYNC_LONG.delete.text);
  if (v.removeSource) b.add(['--remove-source-files'], RSYNC_LONG['remove-source-files'].text);
  if (v.ignoreExisting) b.add(['--ignore-existing'], RSYNC_LONG['ignore-existing'].text);
  if (String(v.bwlimit ?? '').trim()) b.add([`--bwlimit=${String(v.bwlimit).trim()}`], `Limit bandwidth to ${String(v.bwlimit).trim()}${/^\d+$/.test(String(v.bwlimit).trim()) ? ' KB/s' : ''}.`);
  for (const p of lines(v.includes)) b.add([`--include=${p}`], `Keep ${p} even if an exclude matches it (includes must come before excludes).`);
  for (const p of lines(v.excludes)) b.add([`--exclude=${p}`], `Skip ${p}.`);
  if (v.rsyncPath) b.add([`--rsync-path=${v.rsyncPath}`], RSYNC_LONG['rsync-path'].text);
  const rsh = rshWords(v, os);
  if (rsh) b.add(['-e', rsh], `Connect with: ${rsh}.`);
  for (const m of v.more as { flag: string; arg?: string }[]) b.add(m.arg !== undefined ? (m.flag.startsWith('--') ? [`${m.flag}=${m.arg}`] : [m.flag, m.arg]) : [m.flag], (m.flag.startsWith('--') ? RSYNC_LONG[m.flag.slice(2)] : RSYNC_SHORT[m.flag.slice(1)])?.text ?? 'Option.');
  if ((v.unknown as string[]).length) b.parts.push({ words: v.unknown, text: 'Not recognised: passed to rsync as written.' });
  const locals = lines(v.localPaths).map((p) => localPath(p, os));
  let srcs: string[], dst: string;
  if (v.direction === 'upload') { srcs = locals; dst = remoteSpec(v.user, v.host, v.remotePath); }
  else if (v.direction === 'download') { srcs = lines(v.remotePath).map((p) => remoteSpec(v.user, v.host, p)); dst = locals[0] ?? '.'; }
  else { srcs = lines(v.sources); dst = String(v.target ?? '').trim() || '.'; }
  srcs.forEach((s) => b.add([s], s.endsWith('/') ? `Source ${s}: the trailing slash copies the folder's contents, not the folder itself.` : `Source ${s}: without a trailing slash the folder itself is copied (it ends up as ${(dst.replace(/\/$/, '') || 'dest')}/${s.replace(/\/$/, '').split('/').pop()}).`));
  b.add([dst], 'Destination.');

  // Dangerous combinations.
  const dstPath = dst.replace(/^[^:]*:/, '');
  if (v.delete && !v.dryRun) b.warn('danger', '--delete removes files at the destination that are not in the source. Run it with -n (dry run) first and read the "deleting" lines.');
  if (v.delete && srcs.some((s) => s.endsWith('/')) && /^(\/|~\/?|\.|\$HOME\/?|[A-Za-z]:\\?)$/.test(dstPath.trim())) b.warn('danger', `The destination is ${dstPath.trim() || 'the home folder'}: with --delete, everything there that is not in the source is deleted.`);
  for (const s of srcs) {
    const base = s.replace(/\/$/, '').split('/').pop();
    if (!s.endsWith('/') && base && dstPath.replace(/\/$/, '').endsWith(`/${base}`)) b.warn(v.delete ? 'danger' : 'warn', `Trailing-slash mismatch: ${s} has no trailing slash and the destination already ends in ${base}, so files land in ${dstPath.replace(/\/$/, '')}/${base}.${v.delete ? ' With --delete this can also wipe what is in the destination folder.' : ''} Write ${s}/ to copy the contents.`);
  }
  if (v.delete && srcs.length > 1) b.warn('warn', '--delete with several sources keeps only what is in any of them; anything else at the destination is deleted.');
  if (v.removeSource) b.warn('warn', '--remove-source-files deletes each source file after it is copied. Check with -n first.');
  if (lines(v.excludes).length && lines(v.includes).length) b.warn('info', 'Order matters: rsync uses the first matching include or exclude, and this command puts includes first.');
  if (os === 'windows') b.warn('warn', 'rsync is not part of Windows. Run it in WSL (wsl rsync ...), or install it with Cygwin or MSYS2; paths are then like /mnt/c/Users/....');
  if (v.dryRun) b.plain.push('Dry run: rsync prints what it would do and changes nothing. Remove -n to copy.');
  else b.plain.push(`Copies only new and changed files${v.delete ? ' and deletes extra files at the destination' : ''}. Run it again any time to bring the destination up to date.`);
  return b.done();
}

const RSYNC_ARG_SHORT = new Set(['e', 'f', 'T', 'B', 'M']);

export function parseRsyncWords(words: string[]): { v: V; explain: Explain[]; warnings: Warn[] } {
  const v = RSYNC_DEFAULTS();
  Object.assign(v, { archive: false, verbose: false, compress: false, human: false });
  const explain: Explain[] = [{ token: words[0], text: 'rsync: copies only what changed.' }];
  const pos: string[] = [];
  const set = (c: string, arg?: string): boolean => {
    switch (c) {
      case 'a': case 'archive': v.archive = true; return true;
      case 'r': case 'recursive': v.recursive = true; return true;
      case 'v': case 'verbose': v.verbose = true; return true;
      case 'z': case 'compress': v.compress = true; return true;
      case 'h': case 'human-readable': v.human = true; return true;
      case 'n': case 'dry-run': v.dryRun = true; return true;
      case 'c': case 'checksum': v.checksum = true; return true;
      case 'u': case 'update': v.update = true; return true;
      case 'P': v.progress = 'P'; return true;
      case 'partial': v.partial = true; return true;
      case 'progress': v.progress = v.progress === 'P' ? 'P' : 'progress'; return true;
      case 'info': if (arg === 'progress2') { v.progress = 'progress2'; return true; } return false;
      case 'delete': v.delete = true; return true;
      case 'remove-source-files': v.removeSource = true; return true;
      case 'ignore-existing': v.ignoreExisting = true; return true;
      case 'bwlimit': v.bwlimit = arg ?? ''; return true;
      case 'exclude': v.excludes = [...lines(v.excludes), arg].join('\n'); return true;
      case 'include': v.includes = [...lines(v.includes), arg].join('\n'); return true;
      case 'rsync-path': v.rsyncPath = arg ?? ''; return true;
      case 'e': case 'rsh': {
        const ws = tokenize(arg ?? '').map((w) => w.text);
        const p = parseSshWords(ws);
        if (p && /^ssh(\.exe)?$/i.test(ws[0] ?? '')) {
          v.sshPort = p.v.port; v.sshIdentity = p.v.identity; v.sshJump = p.v.jump;
          const rest = buildSsh({ ...p.v, port: '', identity: '', jump: '', host: '' }, 'linux').command.replace(/^ssh\s*/, '').replace(/\s*host$/, '');
          v.sshExtra = rest;
        } else v.more.push({ flag: '-e', arg });
        return true;
      }
      default: return false;
    }
  };
  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    if (w.startsWith('--') && w.length > 2) {
      const [name, ...rest] = w.slice(2).split('=');
      const spec = RSYNC_LONG[name];
      let arg = rest.length ? rest.join('=') : undefined;
      if (spec?.arg && arg === undefined) arg = words[++i];
      if (!spec) { v.unknown.push(w); explain.push({ token: w, text: 'Unknown rsync option: rsync will refuse it.', unknown: true }); continue; }
      explain.push({ token: arg !== undefined ? `--${name}=${arg}` : w, text: spec.text });
      if (!set(name, arg)) v.more.push(arg !== undefined ? { flag: `--${name}`, arg } : { flag: `--${name}` });
      continue;
    }
    if (w.startsWith('-') && w.length > 1) {
      for (let j = 1; j < w.length; j++) {
        const c = w[j];
        const spec = RSYNC_SHORT[c];
        if (!spec) { v.unknown.push(`-${c}`); explain.push({ token: `-${c}`, text: 'Unknown rsync option.', unknown: true }); continue; }
        if (RSYNC_ARG_SHORT.has(c)) {
          const arg = w.slice(j + 1) || words[++i];
          explain.push({ token: `-${c} ${arg}`, text: spec.text });
          if (!set(c, arg)) v.more.push({ flag: `-${c}`, arg });
          break;
        }
        explain.push({ token: `-${c}`, text: spec.text });
        if (!set(c)) v.more.push({ flag: `-${c}` });
      }
      continue;
    }
    pos.push(w);
  }
  const target = pos[pos.length - 1] ?? '';
  const sources = pos.slice(0, -1);
  sources.forEach((s) => explain.push({ token: s, text: `Source${readRemote(s) ? ` on ${readRemote(s)!.host}` : ''}${s.endsWith('/') ? ' (trailing slash: its contents)' : ''}.` }));
  if (target) explain.push({ token: target, text: `Destination${readRemote(target) ? ` on ${readRemote(target)!.host}` : ''}.` });
  const rt = readRemote(target), rs = sources.map(readRemote);
  if (rt && rs.every((r) => !r) && sources.length) Object.assign(v, { direction: 'upload', user: rt.user, host: rt.host, remotePath: rt.path, localPaths: sources.map(homePath).join('\n') });
  else if (!rt && rs.length && rs.every((r) => r && r.host === rs[0]!.host && r.user === rs[0]!.user)) Object.assign(v, { direction: 'download', user: rs[0]!.user, host: rs[0]!.host, remotePath: rs.map((r) => r!.path).join('\n'), localPaths: homePath(target) });
  else Object.assign(v, { direction: 'raw', sources: sources.join('\n'), target });
  if (rt?.port || rs[0]?.port) v.sshPort = rt?.port || rs[0]?.port;
  return { v, explain, warnings: [] };
}

/** scp to rsync: the same copy, resumable and incremental. */
export function scpToRsync(s: V): { v: V; notes: string[] } {
  const v: V = { ...RSYNC_DEFAULTS(), archive: !!s.preserve, recursive: !!s.recursive && !s.preserve, compress: !!s.compression, verbose: !s.quiet, human: true, progress: s.quiet ? '' : 'P' };
  Object.assign(v, { direction: s.direction, user: s.user, host: s.host, localPaths: s.localPaths, sources: s.sources, target: s.target, sshPort: s.port, sshIdentity: s.identity, sshJump: s.jump });
  v.remotePath = s.direction === 'upload' ? lines(s.remotePaths)[0] ?? '' : s.remotePaths;
  const notes: string[] = [];
  if (num(s.limit)) { v.bwlimit = String(Math.max(1, Math.round(Number(s.limit) / 8))); notes.push(`scp -l ${s.limit} (Kbit/s) became --bwlimit=${v.bwlimit} (KB/s).`); }
  if (lines(s.options).length) { v.sshExtra = lines(s.options).map((o: string) => `-o ${o}`).join(' '); }
  if (s.recursive && !s.preserve) notes.push('scp -r copies the folder itself; rsync does the same for a source without a trailing slash.');
  notes.push('The remote side needs rsync installed.');
  return { v, notes };
}

/** rsync back to scp, where scp can do it; what scp cannot do is listed. */
export function rsyncToScp(r: V): { v: V; notes: string[] } {
  const v: V = { ...SCP_DEFAULTS(), recursive: !!(r.archive || r.recursive), preserve: !!r.archive, compression: !!r.compress, quiet: !r.verbose };
  Object.assign(v, { direction: r.direction, user: r.user, host: r.host, localPaths: r.localPaths, sources: r.sources, target: r.target, port: r.sshPort, identity: r.sshIdentity, jump: r.sshJump });
  v.remotePaths = r.remotePath;
  const notes: string[] = [];
  if (r.bwlimit && /^\d+$/.test(r.bwlimit)) v.limit = String(Number(r.bwlimit) * 8);
  if (r.delete) notes.push('scp cannot delete extra files (--delete was dropped).');
  if (lines(r.excludes).length || lines(r.includes).length) notes.push('scp has no exclude or include patterns (they were dropped).');
  if (r.partial || r.progress) notes.push('scp cannot resume an interrupted copy.');
  if (r.dryRun) notes.push('scp has no dry run.');
  notes.push('scp copies every file again; rsync copies only what changed.');
  return { v, notes };
}

// ---------------------------------------------------------------- sftp

export const SFTP_FLAGS: Record<string, FlagSpec> = {
  '4': { text: 'IPv4 only.' }, '6': { text: 'IPv6 only.' }, A: { text: 'Forward the agent.' }, a: { text: 'Resume interrupted transfers (reget/reput).' },
  B: { arg: true, text: 'Buffer size per request.' }, b: { arg: true, text: 'Batch file: run these sftp commands and exit (- reads them from stdin). Stops at the first failing command unless it starts with -.' },
  C: { text: 'Compress.' }, c: { arg: true, text: 'Cipher.' }, D: { arg: true, text: 'Run this sftp server directly instead of over ssh.' }, F: { arg: true, text: 'ssh configuration file.' },
  f: { text: 'fsync each file after transfer.' }, i: { arg: true, text: 'Identity file (private key).' }, J: { arg: true, text: 'Jump host(s).' }, l: { arg: true, text: 'Bandwidth limit in Kbit/s.' },
  N: { text: 'Disable quiet mode.' }, o: { arg: true, text: 'ssh option.' }, P: { arg: true, text: 'Port (capital P for sftp).' }, p: { text: 'Preserve times and permissions.' },
  q: { text: 'Quiet: no progress meter.' }, R: { arg: true, text: 'Number of outstanding requests.' }, r: { text: 'Recurse into directories for put and get.' },
  S: { arg: true, text: 'Program to connect with instead of ssh.' }, s: { arg: true, text: 'SSH subsystem or sftp server path on the remote side.' }, v: { text: 'Verbose.' }, X: { arg: true, text: 'SFTP protocol option.' },
};

export const SFTP_DEFAULTS = (): V => ({
  user: '', host: '', port: '', remoteDir: '', identity: '', jump: '', batch: '', batchMode: 'heredoc', batchFile: 'batch.txt',
  compression: false, limit: '', preserve: false, recursive: false, resume: false, quiet: false, options: '', more: [] as { flag: string; arg?: string }[], unknown: [] as string[],
});

const SFTP_CMDS: Record<string, string> = {
  put: 'upload', get: 'download', reget: 'resume a download', reput: 'resume an upload', mkdir: 'make a folder', rmdir: 'remove an empty folder', rm: 'delete a file',
  rename: 'rename', cd: 'change remote folder', lcd: 'change local folder', ls: 'list', lls: 'list local', chmod: 'change permissions', chown: 'change owner', chgrp: 'change group',
  ln: 'link', symlink: 'symlink', pwd: 'print remote folder', lpwd: 'print local folder', df: 'disk space', bye: 'quit', exit: 'quit', quit: 'quit', progress: 'toggle progress', lmkdir: 'make a local folder', copy: 'copy on the server', cp: 'copy on the server',
};

export function buildSftp(v0: V, os: Os): Built {
  const v = { ...SFTP_DEFAULTS(), ...v0 };
  const b = new CmdBuilder(os, 'sftp', 'The SFTP client.');
  const cmds = lines(v.batch);
  const useBatch = v.batchMode === 'file' || (v.batchMode === 'heredoc' && cmds.length > 0);
  const heredoc = useBatch && v.batchMode === 'heredoc' && os !== 'windows';
  if (useBatch) b.add(['-b', heredoc ? '-' : v.batchFile || 'batch.txt'], heredoc ? 'Read sftp commands from stdin (the here-document below) and exit when done.' : `Run the commands in ${v.batchFile || 'batch.txt'} and exit. A command starting with - may fail without stopping the batch.`);
  if (v.compression) b.add(['-C'], SFTP_FLAGS.C.text);
  if (v.preserve) b.add(['-p'], SFTP_FLAGS.p.text);
  if (v.recursive) b.add(['-r'], SFTP_FLAGS.r.text);
  if (v.resume) b.add(['-a'], SFTP_FLAGS.a.text);
  if (v.quiet) b.add(['-q'], SFTP_FLAGS.q.text);
  if (num(v.port)) b.add(['-P', num(v.port)], `Port ${num(v.port)} (sftp uses capital -P).`);
  for (const id of lines(v.identity)) b.add(['-i', localPath(id, os)], SFTP_FLAGS.i.text);
  if (v.jump) b.add(['-J', v.jump], `${SFTP_FLAGS.J.text} (${v.jump}).`);
  if (num(v.limit)) b.add(['-l', num(v.limit)], `Limit to ${num(v.limit)} Kbit/s.`);
  for (const o of lines(v.options)) b.add(['-o', o], `ssh option ${o}.`);
  for (const m of v.more as { flag: string; arg?: string }[]) b.add(m.arg !== undefined ? [m.flag, m.arg] : [m.flag], SFTP_FLAGS[m.flag.slice(1)]?.text ?? 'Option.');
  if ((v.unknown as string[]).length) b.parts.push({ words: v.unknown, text: 'Not recognised: passed to sftp as written.' });
  b.add([`${dest(v.user, v.host)}${v.remoteDir ? `:${v.remoteDir}` : ''}`], `Connect to ${v.host || 'the server'}${v.remoteDir ? ` and start in ${v.remoteDir}` : ''}.`);
  const out = b.done();
  if (heredoc) { out.command += ` <<'EOF'\n${cmds.join('\n')}\nEOF`; out.explain.push({ token: "<<'EOF' ... EOF", text: 'A here-document: the lines up to EOF are the batch commands.' }); }
  if (useBatch && !heredoc && cmds.length) out.extras.push({ title: `${v.batchFile || 'batch.txt'}`, code: `${cmds.join('\n')}\n` });
  if (useBatch && v.batchMode === 'heredoc' && os === 'windows') out.warnings.push({ level: 'info', text: 'PowerShell has no here-documents: save the commands in the batch file below and pass it with -b.' });
  for (const c of cmds) {
    const word = c.replace(/^[-@]/, '').split(/\s+/)[0].toLowerCase();
    out.explain.push({ token: c, text: SFTP_CMDS[word] ? `sftp: ${SFTP_CMDS[word]}.${c.startsWith('-') ? ' A failure here does not stop the batch.' : ''}` : 'Not an sftp command: the batch stops here.' });
    if (!SFTP_CMDS[word]) out.warnings.push({ level: 'warn', text: `"${word}" is not an sftp command.` });
    if (/^-?rm\b|^-?rmdir\b/.test(c)) out.warnings.push({ level: 'warn', text: `"${c}" deletes on the server. sftp has no recycle bin.` });
  }
  if (!useBatch) out.plain.push('Opens an interactive sftp> prompt: put, get, ls, cd, mkdir, rm; bye to quit.');
  else out.plain.push('Runs the commands one by one and stops at the first one that fails (unless it starts with -).');
  if (os === 'windows' && useBatch && !heredoc) out.plain.push(`Save the batch file next to where you run sftp, or give its full path.`);
  return out;
}

export function parseSftpWords(words: string[], heredoc = ''): { v: V; explain: Explain[]; warnings: Warn[] } {
  const v = SFTP_DEFAULTS();
  v.batchMode = 'none';
  const explain: Explain[] = [{ token: words[0], text: 'The SFTP client.' }];
  const { flags, positionals } = getopt(words.slice(1), SFTP_FLAGS);
  for (const f of flags) {
    const c = f.flag.slice(1);
    if (!f.known) { v.unknown.push(f.flag); explain.push({ token: f.flag, text: 'Unknown sftp option.', unknown: true }); continue; }
    explain.push({ token: f.arg !== undefined ? `${f.flag} ${f.arg}` : f.flag, text: SFTP_FLAGS[c].text });
    switch (c) {
      case 'b': if (f.arg === '-') v.batchMode = 'heredoc'; else { v.batchMode = 'file'; v.batchFile = f.arg; } break;
      case 'C': v.compression = true; break;
      case 'p': v.preserve = true; break;
      case 'r': v.recursive = true; break;
      case 'a': v.resume = true; break;
      case 'q': v.quiet = true; break;
      case 'P': if (/^\d+$/.test(f.arg ?? '')) v.port = f.arg; else v.more.push({ flag: '-P', arg: f.arg }); break;
      case 'i': v.identity = [...lines(v.identity), homePath(f.arg ?? '')].join('\n'); break;
      case 'J': v.jump = f.arg; break;
      case 'l': if (/^\d+$/.test(f.arg ?? '')) v.limit = f.arg; else v.more.push({ flag: '-l', arg: f.arg }); break;
      case 'o': v.options = [...lines(v.options), f.arg].join('\n'); break;
      default: v.more.push(f.arg !== undefined ? { flag: f.flag, arg: f.arg } : { flag: f.flag });
    }
  }
  if (positionals[0]) {
    const uri = /^sftp:\/\//i.test(positionals[0]);
    const r = uri ? readRemote(positionals[0]) : null;
    const m = uri ? null : /^(.*?)(?::(.*))?$/.exec(positionals[0]);
    const d = r ?? { ...splitDest(m![1]), path: m![2] ?? '' };
    Object.assign(v, { user: d.user, host: d.host, remoteDir: d.path });
    if (d.port) v.port = d.port;
    explain.push({ token: positionals[0], text: `The server${d.path ? ` and the folder to start in (${d.path})` : ''}.` });
  }
  if (heredoc) v.batch = heredoc;
  return { v, explain, warnings: [] };
}

// ---------------------------------------------------------------- sshfs

export const SSHFS_DEFAULTS = (): V => ({
  action: 'mount', user: '', host: '', remotePath: '', mountPoint: '', port: '', identity: '', reconnect: true, keepalive: '15',
  followSymlinks: false, allowOther: false, idmapUser: true, compression: false, foreground: false, debug: false, otherOptions: '', unknown: [] as string[],
});

export function buildSshfs(v0: V, os: Os): Built {
  const v = { ...SSHFS_DEFAULTS(), ...v0 };
  const mnt = v.mountPoint || (os === 'windows' ? 'X:' : '~/mnt/server');
  if (os === 'windows') {
    const b = new CmdBuilder(os, 'net', 'Windows maps network drives with net use; SSHFS-Win provides the \\\\sshfs share.');
    const drive = /^[A-Za-z]:$/.test(mnt) ? mnt : 'X:';
    if (v.action === 'unmount') { b.add(['use', drive, '/delete'], `Disconnect drive ${drive}.`); return b.done(); }
    const abs = String(v.remotePath ?? '').startsWith('/');
    const share = `\\\\sshfs${abs ? '.r' : ''}\\${dest(v.user, v.host)}${num(v.port) && num(v.port) !== '22' ? `!${num(v.port)}` : ''}${String(v.remotePath ?? '').replace(/^~?\/?/, '\\').replace(/\//g, '\\').replace(/\\$/, '')}`;
    b.add(['use', drive, share], `Map ${drive} to ${v.remotePath || 'the home folder'} on ${v.host || 'the server'} (\\\\sshfs is relative to the home folder, \\\\sshfs.r to /; !port picks the port).`);
    b.warn('info', 'Needs WinFsp and SSHFS-Win installed. Key login reads %USERPROFILE%\\.ssh\\id_rsa; use the SSHFS-Win Manager for other keys or options.');
    if (drive !== mnt) b.warn('info', `On Windows the mount point is a drive letter; using ${drive}.`);
    b.plain.push(`Files on ${v.host || 'the server'} appear as drive ${drive} in Explorer.`);
    return b.done();
  }
  if (v.action === 'unmount') {
    const b = os === 'macos' ? new CmdBuilder(os, 'umount', 'Unmount a file system (macOS; diskutil unmount also works).') : new CmdBuilder(os, 'fusermount', 'Unmount a FUSE file system as a normal user (fusermount3 on newer distributions).');
    if (os !== 'macos') b.add(['-u'], 'Unmount.');
    b.add([mnt], 'The mount point.');
    b.plain.push(`${mnt} is detached; the files stay on the server.`);
    return b.done();
  }
  const b = new CmdBuilder(os, 'sshfs', 'Mount a remote folder over SFTP as a local folder (FUSE).');
  b.add([`${dest(v.user, v.host)}:${v.remotePath}`], `The folder ${v.remotePath || '(home)'} on ${v.host || 'the server'}.`);
  b.add([mnt], `Mount it here (the folder must exist and be empty).`);
  if (num(v.port)) b.add(['-p', num(v.port)], `Port ${num(v.port)}.`);
  if (v.compression) b.add(['-C'], 'Compress.');
  if (v.foreground) b.add(['-f'], 'Stay in the foreground (Ctrl+C unmounts).');
  if (v.debug) b.add(['-d'], 'Debug output (implies -f).');
  const opts: [string, string][] = [];
  if (v.reconnect) opts.push(['reconnect', 'Reconnect after the connection drops.']);
  if (num(v.keepalive)) opts.push([`ServerAliveInterval=${num(v.keepalive)}`, `Keepalive every ${num(v.keepalive)} s so a dead link is noticed.`]);
  for (const id of lines(v.identity)) opts.push([`IdentityFile=${id}`, 'Private key to log in with (a full path: ~ is not expanded inside -o).']);
  if (v.followSymlinks) opts.push(['follow_symlinks', 'Follow symlinks on the server.']);
  if (v.idmapUser) opts.push(['idmap=user', 'Show remote files owned by you as owned by your local user.']);
  if (v.allowOther) opts.push(['allow_other', 'Let other local users see the mount (needs user_allow_other in /etc/fuse.conf).']);
  for (const o of String(v.otherOptions ?? '').split(/[,\n]/).map((x) => x.trim()).filter(Boolean)) opts.push([o, 'Mount option.']);
  if (opts.length) b.add(['-o', opts.map((o) => o[0]).join(',')], opts.map((o) => `${o[0]}: ${o[1]}`).join(' '));
  if ((v.unknown as string[]).length) b.parts.push({ words: v.unknown, text: 'Not recognised: passed to sshfs as written.' });
  if (lines(v.identity).some((p) => p.startsWith('~'))) b.warn('warn', 'sshfs does not expand ~ inside -o IdentityFile=. Write the full path, such as /home/you/.ssh/id_ed25519.');
  if (os === 'macos') b.warn('info', 'macOS needs macFUSE and sshfs (brew install --cask macfuse, then the sshfs package). Allow the macFUSE system extension when asked.');
  if (v.allowOther) b.warn('warn', 'allow_other lets every local user read the mounted files.');
  const out = b.done();
  out.extras.push({ title: 'Unmount', code: buildSshfs({ ...v, action: 'unmount' }, os).command });
  out.plain.push(`The files of ${v.host || 'the server'} appear in ${mnt}. Unmount with the command below when done.`);
  return out;
}

export function parseSshfsWords(words: string[]): { v: V; explain: Explain[]; warnings: Warn[] } {
  const v = SSHFS_DEFAULTS();
  Object.assign(v, { reconnect: false, keepalive: '', idmapUser: false });
  const prog = words[0].toLowerCase();
  const explain: Explain[] = [{ token: words[0], text: prog === 'sshfs' ? 'Mount a remote folder over SFTP.' : 'Unmount.' }];
  if (prog !== 'sshfs') {
    v.action = 'unmount';
    v.mountPoint = words.slice(1).filter((w) => !w.startsWith('-') && w !== 'unmount').pop() ?? '';
    words.slice(1).forEach((w) => explain.push({ token: w, text: w.startsWith('-') ? 'Unmount.' : w === 'unmount' ? 'diskutil: unmount.' : 'The mount point.' }));
    return { v, explain, warnings: [] };
  }
  const pos: string[] = [];
  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    if (w === '-o' || (w.startsWith('-o') && w.length > 2)) {
      const list = w === '-o' ? words[++i] ?? '' : w.slice(2);
      explain.push({ token: `-o ${list}`, text: 'Mount options.' });
      const other: string[] = [];
      for (const o of list.split(',').map((x) => x.trim()).filter(Boolean)) {
        const [k, val] = o.split('=');
        if (k === 'reconnect') v.reconnect = true;
        else if (k === 'ServerAliveInterval' && /^\d+$/.test(val ?? '')) v.keepalive = val;
        else if (k === 'IdentityFile') v.identity = [...lines(v.identity), val].join('\n');
        else if (k === 'follow_symlinks') v.followSymlinks = true;
        else if (k === 'idmap' && val === 'user') v.idmapUser = true;
        else if (k === 'allow_other') v.allowOther = true;
        else if (k === 'port' && /^\d+$/.test(val ?? '')) v.port = val;
        else other.push(o);
      }
      if (other.length) v.otherOptions = [String(v.otherOptions ?? ''), ...other].filter(Boolean).join(',');
      continue;
    }
    if (w === '-p') { v.port = words[++i]; explain.push({ token: `-p ${v.port}`, text: 'Port.' }); continue; }
    if (w === '-C') { v.compression = true; explain.push({ token: w, text: 'Compress.' }); continue; }
    if (w === '-f') { v.foreground = true; explain.push({ token: w, text: 'Foreground.' }); continue; }
    if (w === '-d' || w === '-odebug') { v.debug = true; explain.push({ token: w, text: 'Debug.' }); continue; }
    if (w.startsWith('-')) { v.unknown.push(w); explain.push({ token: w, text: 'Unknown sshfs option.', unknown: true }); continue; }
    pos.push(w);
  }
  const r = pos[0] ? readRemote(pos[0]) ?? (() => { const m = /^(.*?):(.*)$/.exec(pos[0]); return m ? { ...splitDest(m[1]), path: m[2] } : null; })() : null;
  if (r) { Object.assign(v, { user: r.user, host: r.host, remotePath: r.path }); explain.push({ token: pos[0], text: 'The remote folder.' }); }
  if (pos[1]) { v.mountPoint = homePath(pos[1]); explain.push({ token: pos[1], text: 'The mount point.' }); }
  return { v, explain, warnings: [] };
}

export { SSH_DEFAULTS };
