/**
 * The SSH command catalogue: every task the builder offers (its form fields and how it builds), and
 * the parser that reads any pasted ssh-family command back into the matching task's form.
 */
import { buildSsh, parseSshWords, SSH_DEFAULTS, SSH_TASK_OF, proxyCommandOf } from './_cmdSsh';
import {
  buildRsync, buildScp, buildSftp, buildSshfs, parseRsyncWords, parseScpWords, parseSftpWords, parseSshfsWords, rsyncToScp, scpToRsync,
  RSYNC_DEFAULTS, SCP_DEFAULTS, SFTP_DEFAULTS, SSHFS_DEFAULTS,
} from './_cmdFiles';
import {
  AGENT_DEFAULTS, COPYID_DEFAULTS, KEYGEN_DEFAULTS, KEYGEN_TASK_OF, KEYSCAN_DEFAULTS, buildAgent, buildCopyId, buildKeygen, buildKeyscan,
  parseAgentWords, parseCopyIdWords, parseKeygenWords, parseKeyscanWords,
} from './_cmdKeys';
import type { Built, Explain, V, Warn } from './_cmdCore';
import { detectShell, firstCommand, tokenize, type Os, type Shell } from './_shell';

export type { Built, Explain, V, Warn } from './_cmdCore';
export type { Os, Shell } from './_shell';

export interface Field {
  id: string; label: string;
  kind: 'text' | 'number' | 'toggle' | 'select' | 'textarea' | 'forwards';
  placeholder?: string; help?: string; choices?: { value: string; label: string }[];
  showIf?: (v: V) => boolean; advanced?: boolean;
}
export interface Task {
  id: string; name: string; group: string; icon: string; summary: string; keywords: string[];
  fields: Field[]; defaults: () => V; build: (v: V, os: Os) => Built;
}

const c = (...pairs: [string, string][]) => pairs.map(([value, label]) => ({ value, label }));
const T = (id: string, label: string, placeholder = '', help?: string, more: Partial<Field> = {}): Field => ({ id, label, kind: 'text', placeholder, help, ...more });
const B = (id: string, label: string, help?: string, more: Partial<Field> = {}): Field => ({ id, label, kind: 'toggle', help, ...more });
const S = (id: string, label: string, choices: { value: string; label: string }[], help?: string, more: Partial<Field> = {}): Field => ({ id, label, kind: 'select', choices, help, ...more });
const A = (id: string, label: string, placeholder = '', help?: string, more: Partial<Field> = {}): Field => ({ id, label, kind: 'textarea', placeholder, help, ...more });

const HOST: Field[] = [T('user', 'User', 'deploy'), T('host', 'Server', 'server.example.com'), T('port', 'Port', '22')];
const KEY = T('identity', 'Key file', '~/.ssh/id_ed25519', 'Private key to log in with. One per line to offer several.');
const JUMP = T('jump', 'Jump hosts', 'bastion.example.com', 'Connect through these first, comma-separated in order (user@host:port allowed).');
const STYLE = S('style', 'Write options as', c(['short', 'Short flags (-p, -A, -L)'], ['long', '-o options (-o Port=22)']), 'The same command either way. -o options are clearer in scripts and match ~/.ssh/config.', { advanced: true });
const JSTYLE = S('jumpStyle', 'Jump host form', c(['J', '-J (OpenSSH 7.3+)'], ['proxycommand', 'ProxyCommand with ssh -W (older servers)']), undefined, { advanced: true, showIf: (v) => !!v.jump });
const STRICT = S('strict', 'Host key check', c(['', 'Default (ask for new hosts)'], ['accept-new', 'accept-new: trust new, refuse changed'], ['yes', 'yes: known hosts only'], ['no', 'no: accept anything (unsafe)']), undefined, { advanced: true });
const OPTIONS = A('options', 'More -o options', 'ConnectTimeout=10', 'One Key=Value per line.', { advanced: true });

const sshFields = (extra: Field[], adv: Field[] = []): Field[] => [
  ...HOST, KEY, JUMP, ...extra,
  B('identitiesOnly', 'Only this key', 'IdentitiesOnly=yes: avoids "Too many authentication failures" when the agent holds many keys.', { advanced: true }),
  T('keepalive', 'Keepalive every (s)', '30', 'ServerAliveInterval: keeps idle connections open through firewalls.', { advanced: true }),
  T('keepaliveMax', 'Missed keepalives allowed', '3', 'ServerAliveCountMax.', { advanced: true, showIf: (v) => !!v.keepalive }),
  STRICT, B('compression', 'Compression (-C)', undefined, { advanced: true }),
  S('verbose', 'Verbose', c(['0', 'Off'], ['1', '-v'], ['2', '-vv'], ['3', '-vvv']), 'Shows each step of the login; use it to debug "Permission denied".', { advanced: true }),
  S('ipv', 'IP version', c(['', 'Any'], ['4', 'IPv4 (-4)'], ['6', 'IPv6 (-6)']), undefined, { advanced: true }),
  T('configFile', 'Config file (-F)', '~/.ssh/config', undefined, { advanced: true }),
  ...adv, JSTYLE, STYLE, OPTIONS,
];

const num = (v: V, k: string) => ({ ...v, verbose: Number(v.verbose) || 0, [k]: v[k] });

export const TASKS: Task[] = [
  { id: 'ssh-connect', name: 'Connect (ssh)', group: 'Connect', icon: 'Terminal', summary: 'Log in to a server, through jump hosts if needed, or run one command on it.',
    keywords: ['ssh', 'login', 'remote', 'jump host', 'bastion', 'proxyjump', 'agent forwarding', 'x11', 'remote command', 'tty'],
    fields: sshFields([
      A('command', 'Run this command', 'uptime && df -h /', 'Leave empty for an interactive shell.'),
      S('tty', 'Terminal', c(['', 'Default'], ['t', '-t: allocate (for sudo, top, vim)'], ['tt', '-tt: force'], ['T', '-T: none (scripts)'])),
      B('agent', 'Forward agent (-A)', 'Programs on the server can use your keys while connected. Only for servers you trust.'),
      S('x11', 'X11 forwarding', c(['', 'Off'], ['X', '-X: restricted'], ['Y', '-Y: trusted'])),
    ]),
    defaults: () => ({ ...SSH_DEFAULTS(), host: 'server.example.com', user: 'deploy' }), build: (v, os) => buildSsh(num(v, 'port'), os) },
  { id: 'ssh-tunnel', name: 'Tunnels and port forwarding', group: 'Connect', icon: 'Route', summary: 'Local (-L), remote (-R) and SOCKS (-D) forwards, in the background, with autossh, and a diagram of where each port listens.',
    keywords: ['tunnel', 'port forwarding', 'local forward', 'remote forward', 'socks', 'dynamic', '-L', '-R', '-D', 'autossh', 'bastion', 'database tunnel', 'reverse tunnel'],
    fields: sshFields([
      { id: 'forwards', label: 'Forwards', kind: 'forwards' },
      B('noCommand', 'Forward only, no shell (-N)'), B('background', 'Run in the background (-f)'),
      B('exitOnFail', 'Exit if a forward fails', 'ExitOnForwardFailure=yes'), B('autossh', 'Restart automatically (autossh)'),
      T('monitor', 'autossh monitor port', '0', '0 turns autossh\'s own check off and relies on the keepalive (recommended).', { showIf: (v) => !!v.autossh, advanced: true }),
      B('gateway', 'Allow other machines (-g)', 'Others on your network can use your local forwards.', { advanced: true }),
    ]),
    defaults: () => ({ ...SSH_DEFAULTS(), user: 'me', host: 'bastion.example.com', forwards: [{ kind: 'L', bind: '', listen: '8080', host: 'db.internal', port: '5432' }], noCommand: true, keepalive: '30', exitOnFail: true }),
    build: (v, os) => buildSsh(num(v, 'port'), os) },
  { id: 'ssh-multiplex', name: 'Connection sharing (ControlMaster)', group: 'Connect', icon: 'Layers', summary: 'Open one connection and reuse it for every later ssh, scp and git to that host: instant logins, one password prompt.',
    keywords: ['controlmaster', 'controlpath', 'controlpersist', 'multiplexing', 'connection sharing', 'ssh -O', 'reuse connection'],
    fields: sshFields([
      S('controlMaster', 'Master', c(['', 'Not set'], ['auto', 'auto: reuse or become master'], ['yes', 'yes (-M)'], ['autoask', 'autoask'], ['no', 'no'])),
      T('controlPath', 'Socket path', '~/.ssh/cm-%r@%h:%p'), T('controlPersist', 'Keep open after last session', '10m'),
      S('ctl', 'Control command (-O)', c(['', 'None (connect)'], ['check', 'check: is a master running?'], ['exit', 'exit: close the master'], ['stop', 'stop: accept no new sessions'], ['forward', 'forward: add the forwards'], ['cancel', 'cancel: remove the forwards'])),
      B('noCommand', 'No shell (-N)'), B('background', 'Background (-f)'),
    ]),
    defaults: () => ({ ...SSH_DEFAULTS(), user: 'me', host: 'server.example.com', controlMaster: 'auto', controlPath: '~/.ssh/cm-%r@%h:%p', controlPersist: '10m', noCommand: true, background: true }),
    build: (v, os) => {
      const out = buildSsh(num(v, 'port'), os);
      out.extras.push({ title: 'Or in ~/.ssh/config (every connection to the host)', code: `Host ${v.host || 'server.example.com'}\n  ControlMaster auto\n  ControlPath ${v.controlPath || '~/.ssh/cm-%r@%h:%p'}\n  ControlPersist ${v.controlPersist || '10m'}` });
      out.extras.push({ title: 'Check / close the master', code: `ssh -O check -S ${v.controlPath || '~/.ssh/cm-%r@%h:%p'} ${v.host || 'server.example.com'}\nssh -O exit -S ${v.controlPath || '~/.ssh/cm-%r@%h:%p'} ${v.host || 'server.example.com'}` });
      out.plain.push('While the master runs, later ssh/scp/rsync/git to this host start instantly and do not ask for a password again.');
      return out;
    } },
  { id: 'ssh-stdio', name: 'Netcat mode (-W) and ProxyCommand', group: 'Connect', icon: 'ArrowRightLeft', summary: 'Pipe stdin/stdout to host:port through a server, the building block of ProxyCommand for hosts behind a bastion.',
    keywords: ['-W', 'netcat', 'nc', 'proxycommand', 'stdio forward', 'bastion'],
    fields: [...HOST, KEY, JUMP, T('stdio', 'Forward to host:port', '%h:%p', '%h:%p in a ProxyCommand means "the host and port of the outer ssh".'), B('quiet', 'Quiet (-q)'), JSTYLE, STYLE, OPTIONS],
    defaults: () => ({ ...SSH_DEFAULTS(), user: 'me', host: 'bastion.example.com', stdio: '%h:%p', quiet: true }),
    build: (v, os) => {
      const out = buildSsh(v, os);
      if (v.stdio === '%h:%p') out.extras.push({ title: 'Use it in ~/.ssh/config', code: `Host *.internal\n  ProxyCommand ${out.command.replace(/^ssh /, 'ssh ')}\n\n# Equivalent with OpenSSH 7.3+:\nHost *.internal\n  ProxyJump ${v.user ? `${v.user}@` : ''}${v.host}` });
      return out;
    } },
  { id: 'scp', name: 'Copy files (scp)', group: 'Files', icon: 'Copy', summary: 'Upload or download files and folders over SSH.',
    keywords: ['scp', 'copy', 'upload', 'download', 'secure copy', 'transfer'],
    fields: [
      S('direction', 'Direction', c(['upload', 'Upload to the server'], ['download', 'Download from the server'], ['raw', 'Other (write the paths)'])),
      ...HOST,
      A('localPaths', 'On this computer', './build/app.tar.gz', 'One path per line (upload: each is copied; download: where to put them).', { showIf: (v) => v.direction !== 'raw' }),
      A('remotePaths', 'On the server', '/var/www/', 'Upload: the destination. Download: one path per line.', { showIf: (v) => v.direction !== 'raw' }),
      A('sources', 'Sources', 'host1:/a', undefined, { showIf: (v) => v.direction === 'raw' }), T('target', 'Destination', 'host2:/b', undefined, { showIf: (v) => v.direction === 'raw' }),
      B('recursive', 'Folders (-r)'), B('preserve', 'Keep times and permissions (-p)'), B('compression', 'Compress (-C)'),
      KEY, JUMP, T('limit', 'Bandwidth limit (Kbit/s)', '8000', undefined, { advanced: true }), B('quiet', 'No progress (-q)', undefined, { advanced: true }),
      B('legacy', 'Legacy SCP protocol (-O)', 'Only for old servers without SFTP.', { advanced: true }), B('threeWay', 'Remote to remote through here (-3)', undefined, { advanced: true }), OPTIONS,
    ],
    defaults: () => ({ ...SCP_DEFAULTS(), user: 'deploy', host: 'server.example.com', localPaths: './dist', remotePaths: '/var/www/', recursive: true }),
    build: buildScp },
  { id: 'rsync', name: 'Sync files (rsync over ssh)', group: 'Files', icon: 'RefreshCw', summary: 'Copy only what changed, resume, exclude, mirror with --delete: with warnings for the trailing-slash and --delete traps.',
    keywords: ['rsync', 'sync', 'mirror', 'backup', 'exclude', 'delete', 'dry run', 'bwlimit', 'resume', 'partial'],
    fields: [
      S('direction', 'Direction', c(['upload', 'Upload to the server'], ['download', 'Download from the server'], ['raw', 'Other (write the paths)'])),
      ...HOST.filter((f) => f.id !== 'port'),
      A('localPaths', 'On this computer', './site/', 'A trailing / copies the folder\'s contents; without it, the folder itself.', { showIf: (v) => v.direction !== 'raw' }),
      A('remotePath', 'On the server', '/var/www/site/', undefined, { showIf: (v) => v.direction !== 'raw' }),
      A('sources', 'Sources', './a/', undefined, { showIf: (v) => v.direction === 'raw' }), T('target', 'Destination', '/backup/a/', undefined, { showIf: (v) => v.direction === 'raw' }),
      B('archive', 'Archive (-a)', 'Recursive, keeps permissions, times, links.'), B('compress', 'Compress (-z)'), B('verbose', 'List files (-v)'), B('human', 'Human sizes (-h)'),
      B('dryRun', 'Dry run (-n)', 'Show what would happen. Do this first with --delete.'), B('delete', 'Delete extra files at destination (--delete)'),
      S('progress', 'Progress', c(['', 'None'], ['P', '-P: progress and keep partial files'], ['progress', '--progress'], ['progress2', '--info=progress2 (one line)'])),
      B('partial', 'Resume partial files (--partial)', undefined, { showIf: (v) => v.progress !== 'P' }),
      A('excludes', 'Exclude patterns', 'node_modules/\n.git/\n*.log'), A('includes', 'Include patterns', '', 'Matched before the excludes.', { advanced: true }),
      T('sshPort', 'SSH port', '22'), T('sshIdentity', 'Key file', '~/.ssh/id_ed25519'), T('sshJump', 'Jump hosts', 'bastion.example.com'),
      T('bwlimit', 'Bandwidth limit (KB/s)', '1000', undefined, { advanced: true }), B('checksum', 'Compare by checksum (-c)', undefined, { advanced: true }),
      B('update', 'Skip newer files at destination (-u)', undefined, { advanced: true }), B('ignoreExisting', 'Never overwrite (--ignore-existing)', undefined, { advanced: true }),
      B('removeSource', 'Move: delete sources after copying', undefined, { advanced: true }), T('rsyncPath', 'Remote rsync path', 'sudo rsync', undefined, { advanced: true }),
      T('sshExtra', 'More ssh options', '-o ConnectTimeout=10', undefined, { advanced: true }),
    ],
    defaults: () => ({ ...RSYNC_DEFAULTS(), user: 'deploy', host: 'server.example.com', localPaths: './site/', remotePath: '/var/www/site/', excludes: 'node_modules/\n.git/', progress: 'P' }),
    build: buildRsync },
  { id: 'sftp', name: 'SFTP batch', group: 'Files', icon: 'FileStack', summary: 'Run a list of sftp commands (put, get, mkdir, rm...) unattended, from a here-document or a batch file.',
    keywords: ['sftp', 'batch', 'sftp -b', 'put', 'get', 'ftp over ssh', 'automate upload'],
    fields: [
      ...HOST, T('remoteDir', 'Start in folder', '/upload'),
      A('batch', 'Commands', 'cd /upload\nput report.csv\n-rm old.csv\nbye', 'One sftp command per line. A leading - lets the command fail without stopping.'),
      S('batchMode', 'Commands from', c(['heredoc', 'Here-document (Linux, macOS)'], ['file', 'A batch file'], ['none', 'Interactive (no batch)'])),
      T('batchFile', 'Batch file name', 'batch.txt', undefined, { showIf: (v) => v.batchMode === 'file' }),
      KEY, JUMP, B('recursive', 'Recursive put/get (-r)'), B('preserve', 'Keep times (-p)'), B('resume', 'Resume transfers (-a)', undefined, { advanced: true }),
      B('compression', 'Compress (-C)', undefined, { advanced: true }), T('limit', 'Bandwidth limit (Kbit/s)', '', undefined, { advanced: true }), OPTIONS,
    ],
    defaults: () => ({ ...SFTP_DEFAULTS(), user: 'partner', host: 'sftp.example.com', batch: 'cd upload\nput report.csv\nls -l\nbye' }), build: buildSftp },
  { id: 'sshfs', name: 'Mount a remote folder (sshfs)', group: 'Files', icon: 'HardDrive', summary: 'Mount a folder of a server as a local folder (Linux, macOS; SSHFS-Win on Windows), and unmount it.',
    keywords: ['sshfs', 'mount', 'fuse', 'unmount', 'fusermount', 'remote folder', 'network drive', 'sshfs-win', 'macfuse'],
    fields: [
      S('action', 'Action', c(['mount', 'Mount'], ['unmount', 'Unmount'])), ...HOST, T('remotePath', 'Remote folder', '/var/www'),
      T('mountPoint', 'Mount point', '~/mnt/server', 'An empty local folder (a drive letter such as X: on Windows).'),
      T('identity', 'Key file (full path)', '/home/me/.ssh/id_ed25519'), B('reconnect', 'Reconnect after drops'), T('keepalive', 'Keepalive (s)', '15'),
      B('idmapUser', 'Map remote owner to me'), B('followSymlinks', 'Follow symlinks'), B('allowOther', 'Visible to other local users', undefined, { advanced: true }),
      B('compression', 'Compress (-C)', undefined, { advanced: true }), B('foreground', 'Foreground (-f)', undefined, { advanced: true }), T('otherOptions', 'More -o options', 'cache=yes,kernel_cache', undefined, { advanced: true }),
    ],
    defaults: () => ({ ...SSHFS_DEFAULTS(), user: 'me', host: 'server.example.com', remotePath: '/var/www', mountPoint: '~/mnt/server' }), build: buildSshfs },
  { id: 'ssh-keygen', name: 'Keys (ssh-keygen)', group: 'Keys', icon: 'KeyRound', summary: 'Generate a key, change its passphrase or comment, show its fingerprint, convert its format or print the public key.',
    keywords: ['ssh-keygen', 'generate key', 'ed25519', 'rsa', 'passphrase', 'fingerprint', 'randomart', 'convert key', 'pem', 'rfc4716', 'public key from private'],
    fields: [
      S('action', 'Do', c(['generate', 'Generate a new key'], ['passphrase', 'Change the passphrase'], ['comment', 'Change the comment'], ['fingerprint', 'Show the fingerprint'], ['public', 'Print the public key'], ['export', 'Export to another format'], ['import', 'Import from another format'])),
      S('type', 'Type', c(['ed25519', 'Ed25519 (recommended)'], ['rsa', 'RSA'], ['ecdsa', 'ECDSA'], ['ed25519-sk', 'Ed25519 on a security key'], ['ecdsa-sk', 'ECDSA on a security key'], ['dsa', 'DSA (obsolete)']), undefined, { showIf: (v) => v.action === 'generate' }),
      T('bits', 'Bits', '4096', 'RSA: 3072 or 4096. ECDSA: 256, 384 or 521. Ignored for Ed25519.', { showIf: (v) => v.action === 'generate' && (v.type === 'rsa' || v.type === 'ecdsa') }),
      T('comment', 'Comment', 'you@laptop', undefined, { showIf: (v) => v.action === 'generate' || v.action === 'comment' }),
      T('file', 'Key file', '~/.ssh/id_ed25519'),
      B('newPassEmpty', 'No passphrase (-N "")', 'For keys used by scripts. Leave off to be asked.', { showIf: (v) => v.action === 'generate' || v.action === 'passphrase' }),
      T('rounds', 'KDF rounds (-a)', '100', 'More rounds make a stolen key slower to crack.', { showIf: (v) => v.action === 'generate' || v.action === 'passphrase', advanced: true }),
      S('format', 'Format (-m)', c(['', 'Default'], ['RFC4716', 'RFC4716 (SSH2)'], ['PKCS8', 'PKCS8'], ['PEM', 'PEM']), undefined, { showIf: (v) => ['generate', 'export', 'import'].includes(v.action) }),
      S('hashAlg', 'Hash', c(['', 'SHA-256'], ['md5', 'MD5']), undefined, { showIf: (v) => v.action === 'fingerprint' }), B('visual', 'Randomart (-v)', undefined, { showIf: (v) => v.action === 'fingerprint' }),
    ],
    defaults: () => ({ ...KEYGEN_DEFAULTS(), comment: 'you@laptop' }), build: buildKeygen },
  { id: 'ssh-cert', name: 'Sign certificates (ssh-keygen -s)', group: 'Keys', icon: 'BadgeCheck', summary: 'Make a user or host certificate with a CA key: principals, validity, serial and options such as force-command.',
    keywords: ['ssh certificate', 'ssh ca', 'certificate authority', 'ssh-keygen -s', 'principals', 'TrustedUserCAKeys', 'host certificate', 'cert-authority'],
    fields: [
      S('action', 'Do', c(['sign', 'Sign a key'], ['show-cert', 'Show a certificate (-L)'])),
      T('caFile', 'CA private key', '~/.ssh/ca', undefined, { showIf: (v) => v.action === 'sign' }), A('pubFiles', 'Public key(s) to sign', '~/.ssh/id_ed25519.pub', undefined, { showIf: (v) => v.action === 'sign' }),
      T('certId', 'Key ID (-I)', 'alice@example.com', 'Shown in the server log when the certificate is used.', { showIf: (v) => v.action === 'sign' }),
      T('principals', 'Principals (-n)', 'alice,deploy', 'User names (or host names, for a host certificate) it is valid for.', { showIf: (v) => v.action === 'sign' }),
      T('validity', 'Valid (-V)', '+52w', '+1d, +52w, or from:to such as 20250101:20251231.', { showIf: (v) => v.action === 'sign' }),
      B('hostCert', 'Host certificate (-h)', undefined, { showIf: (v) => v.action === 'sign' }), T('serial', 'Serial (-z)', '1', undefined, { showIf: (v) => v.action === 'sign' }),
      A('certOptions', 'Options (-O)', 'no-port-forwarding\nforce-command=/usr/local/bin/backup\nsource-address=10.0.0.0/8', undefined, { showIf: (v) => v.action === 'sign' }),
      T('file', 'Certificate file', '~/.ssh/id_ed25519-cert.pub', undefined, { showIf: (v) => v.action === 'show-cert' }),
    ],
    defaults: () => ({ ...KEYGEN_DEFAULTS(), action: 'sign', caFile: '~/.ssh/ca', pubFiles: '~/.ssh/id_ed25519.pub', certId: 'alice@example.com', principals: 'alice', validity: '+52w', serial: '1', file: '~/.ssh/id_ed25519-cert.pub' }),
    build: buildKeygen },
  { id: 'ssh-copy-id', name: 'Install a public key (ssh-copy-id)', group: 'Keys', icon: 'Upload', summary: 'Put your public key on a server so you log in without a password; with the manual equivalent for Windows.',
    keywords: ['ssh-copy-id', 'authorized_keys', 'install key', 'passwordless login', 'copy public key'],
    fields: [...HOST, T('identity', 'Public key', '~/.ssh/id_ed25519.pub'), JUMP, B('dryRun', 'Dry run (-n)'), B('force', 'Force (-f)'), OPTIONS],
    defaults: () => ({ ...COPYID_DEFAULTS(), user: 'deploy', host: 'server.example.com' }), build: buildCopyId },
  { id: 'ssh-agent', name: 'Agent (ssh-agent, ssh-add)', group: 'Keys', icon: 'Shield', summary: 'Start the agent, load keys with a lifetime or confirmation, list and remove them.',
    keywords: ['ssh-agent', 'ssh-add', 'agent', 'load key', 'keychain', 'lifetime', 'ssh-add -l', 'remove key'],
    fields: [
      S('action', 'Do', c(['start', 'Start the agent'], ['add', 'Add a key'], ['list', 'List fingerprints (-l)'], ['listFull', 'List public keys (-L)'], ['delete', 'Remove a key (-d)'], ['deleteAll', 'Remove all keys (-D)'], ['lock', 'Lock (-x)'], ['unlock', 'Unlock (-X)'])),
      A('files', 'Key files', '~/.ssh/id_ed25519', undefined, { showIf: (v) => v.action === 'add' || v.action === 'delete' }),
      T('lifetime', 'Lifetime (-t)', '8h', 'Forget the key after this time.', { showIf: (v) => v.action === 'add' || v.action === 'start' }),
      B('confirm', 'Confirm each use (-c)', undefined, { showIf: (v) => v.action === 'add' }), B('keychain', 'macOS: keep passphrase in Keychain', undefined, { showIf: (v) => v.action === 'add' }),
      A('hostConstraint', 'Only for these hosts (-h)', 'server.example.com', 'OpenSSH 8.9+: the key may only be used to reach these hosts, even when forwarded.', { showIf: (v) => v.action === 'add', advanced: true }),
    ],
    defaults: () => AGENT_DEFAULTS(), build: buildAgent },
  { id: 'ssh-keyscan', name: 'Fetch host keys (ssh-keyscan)', group: 'Hosts', icon: 'ScanLine', summary: 'Get servers\' host keys and fingerprints, to check them or pre-fill known_hosts.',
    keywords: ['ssh-keyscan', 'host key', 'known_hosts', 'fingerprint', 'pre-populate known_hosts', 'ci'],
    fields: [A('hosts', 'Servers', 'github.com\nserver.example.com'), T('port', 'Port', '22'), T('types', 'Key types', 'ed25519,ecdsa,rsa'), B('fingerprints', 'Show fingerprints (pipe to ssh-keygen -lf -)'), B('append', 'Append to known_hosts'), B('hashed', 'Hash host names (-H)'), T('timeout', 'Timeout (s)', '5', undefined, { advanced: true })],
    defaults: () => ({ ...KEYSCAN_DEFAULTS(), hosts: 'github.com' }), build: buildKeyscan },
  { id: 'known-hosts-cmd', name: 'Remove or find a known host', group: 'Hosts', icon: 'ServerOff', summary: 'ssh-keygen -R after a "REMOTE HOST IDENTIFICATION HAS CHANGED" warning, -F to look a host up, -H to hash the file.',
    keywords: ['known_hosts', 'ssh-keygen -R', 'remove host key', 'host key changed', 'remote host identification has changed', 'offending key', 'hash known_hosts'],
    fields: [S('action', 'Do', c(['remove-host', 'Remove the host (-R)'], ['find-host', 'Find the host (-F)'], ['hash-hosts', 'Hash all host names (-H)'])),
      T('host', 'Server', 'server.example.com', undefined, { showIf: (v) => v.action !== 'hash-hosts' }), T('port', 'Port', '22', 'Hosts on other ports are stored as [host]:port.', { showIf: (v) => v.action !== 'hash-hosts' }),
      T('file', 'known_hosts file', '~/.ssh/known_hosts')],
    defaults: () => ({ ...KEYGEN_DEFAULTS(), action: 'remove-host', host: 'server.example.com', file: '' }), build: buildKeygen },
  { id: 'ssh-escapes', name: 'Escape sequences (~.)', group: 'Connect', icon: 'Keyboard', summary: 'The keys an open ssh session understands: ~. to kill a frozen session, ~C for a command line, ~# to list forwards.',
    keywords: ['escape', '~.', 'frozen ssh', 'hung session', 'kill ssh', '~C', 'tilde'], fields: [], defaults: () => ({}),
    build: () => ({ command: '', explain: ESCAPES.map(([token, text]) => ({ token, text })), warnings: [{ level: 'info', text: 'Escapes work only at the start of a line: press Enter first. With jump hosts, ~~ sends the escape to the next ssh in the chain.' }], extras: [], plain: [] }) },
];

export const ESCAPES: [string, string][] = [
  ['~.', 'Disconnect now. Use it when a session is frozen (network gone, server rebooted).'],
  ['~^Z', 'Suspend ssh (fg brings it back).'],
  ['~#', 'List the forwarded connections.'],
  ['~&', 'Put ssh in the background while waiting for forwarded connections to close.'],
  ['~C', 'Open an ssh> command line: -L, -R, -D to add forwards, -KL/-KR/-KD to cancel them, without reconnecting.'],
  ['~R', 'Ask for a new key exchange (rekey).'],
  ['~V / ~v', 'More / less verbose logging.'],
  ['~B', 'Send a BREAK to the remote system.'],
  ['~?', 'List the escape sequences.'],
  ['~~', 'Send a literal ~ (or the escape to the next ssh, with jump hosts).'],
];

export const TASK_BY_ID = new Map(TASKS.map((t) => [t.id, t]));
export const GROUPS = ['Connect', 'Files', 'Keys', 'Hosts'];

export interface ParseResult {
  task: string; v: V; explain: Explain[]; warnings: Warn[]; shell: Shell; program: string;
  /** Words after the command (pipes, redirections) that were not part of it. */
  trailing: string;
}

const PROGRAMS: Record<string, string> = {
  ssh: 'ssh', autossh: 'ssh', scp: 'scp', rsync: 'rsync', sftp: 'sftp', sshfs: 'sshfs', fusermount: 'sshfs', fusermount3: 'sshfs', umount: 'sshfs', diskutil: 'sshfs',
  'ssh-keygen': 'ssh-keygen', 'ssh-copy-id': 'ssh-copy-id', 'ssh-add': 'ssh-add', 'ssh-agent': 'ssh-add', eval: 'ssh-add', 'start-service': 'ssh-add', 'get-service': 'ssh-add', 'ssh-keyscan': 'ssh-keyscan',
};

/** Read a pasted command line into the matching builder. Throws a readable error when it is not an SSH-family command. */
export function parseCommand(text: string, shell: Shell | 'auto' = 'auto'): ParseResult {
  let src = text.replace(/^\s*[$#>]\s+/, '').trim();
  if (!src) throw new Error('Paste a command, such as ssh -J bastion -L 8080:db:5432 me@app.');
  // A here-document (sftp -b - <<'EOF' ... EOF) is read separately.
  let heredoc = '';
  const hd = /<<-?\s*['"]?(\w+)['"]?[^\n]*\n([\s\S]*?)\n\1\s*$/.exec(src);
  if (hd) { heredoc = hd[2]; src = src.slice(0, hd.index).trim(); }
  const sh = shell === 'auto' ? detectShell(src) : shell;
  const words = tokenize(src, sh);
  let { words: cmd, rest } = firstCommand(words);
  while (cmd.length && /^(sudo|exec|nohup|command|time|&)$/.test(cmd[0])) cmd.shift();
  if (/^[A-Z_]\w*=/.test(cmd[0] ?? '') && !/^ssh|autossh/.test(cmd.find((w) => !/^[A-Z_]\w*=/.test(w)) ?? '')) cmd = cmd.filter((w) => !/^[A-Z_]\w*=/.test(w));
  // `eval "$(ssh-agent -s)"`
  const prog0 = (cmd.find((w) => !/^[A-Z_]\w*=/.test(w)) ?? '').replace(/\.exe$/i, '').split(/[\\/]/).pop()!.toLowerCase();
  const family = PROGRAMS[prog0] ?? (prog0 === 'get-content' && rest.some((w) => w.text === '|') ? 'pipe' : '');
  const trailing = rest.map((w) => w.text).join(' ');
  if (!family) throw new Error(`"${prog0 || src.split(/\s/)[0]}" is not an SSH command. Paste an ssh, scp, rsync, sftp, sshfs, ssh-keygen, ssh-copy-id, ssh-add, ssh-agent, ssh-keyscan or autossh command.`);
  let r: { v: V; explain: Explain[]; warnings: Warn[] } | null;
  let task: string;
  switch (family) {
    case 'ssh': r = parseSshWords(cmd)!; task = SSH_TASK_OF(r.v); break;
    case 'scp': r = parseScpWords(cmd); task = 'scp'; break;
    case 'rsync': r = parseRsyncWords(cmd); task = 'rsync'; break;
    case 'sftp': r = parseSftpWords(cmd, heredoc); task = 'sftp'; if (heredoc && r.v.batchMode !== 'file') r.v.batchMode = 'heredoc'; break;
    case 'sshfs': r = parseSshfsWords(cmd); task = 'sshfs'; break;
    case 'ssh-keygen': r = parseKeygenWords(cmd); task = KEYGEN_TASK_OF(r.v); break;
    case 'ssh-copy-id': r = parseCopyIdWords(cmd); task = 'ssh-copy-id'; break;
    case 'ssh-add': r = parseAgentWords(cmd); task = 'ssh-agent'; break;
    case 'ssh-keyscan': r = parseKeyscanWords(cmd, rest.map((w) => w.text)); task = 'ssh-keyscan'; break;
    default: {
      // Get-Content key.pub | ssh host "cat >> ~/.ssh/authorized_keys": the manual ssh-copy-id.
      const after = words.slice(words.findIndex((w) => w.text === '|') + 1).map((w) => w.text);
      const p = parseSshWords(after)!;
      r = { v: { ...COPYID_DEFAULTS(), user: p.v.user, host: p.v.host, port: p.v.port, jump: p.v.jump, identity: cmd[1] ?? '' }, explain: [{ token: words.map((w) => w.text).join(' '), text: 'The manual ssh-copy-id: send the public key into authorized_keys over ssh.' }], warnings: [] };
      task = 'ssh-copy-id';
    }
  }
  const warnings = [...r.warnings];
  if (sh !== 'posix') warnings.push({ level: 'info', text: `Read as ${sh === 'powershell' ? 'PowerShell' : 'cmd.exe'} quoting.` });
  if (trailing && family !== 'ssh-keyscan') warnings.push({ level: 'info', text: `After the command: ${trailing} (kept out of the form).` });
  if (family === 'sftp' && heredoc) r.explain.push({ token: '<<EOF ... EOF', text: 'The batch commands, from a here-document.' });
  return { task, v: r.v, explain: r.explain, warnings, shell: sh, program: prog0, trailing };
}

/** Rewrites offered for a parsed or built command. */
export interface Conversion { id: string; label: string; apply: (v: V) => { task: string; v: V; notes: string[] } }
export function conversionsFor(task: string, v: V): Conversion[] {
  const out: Conversion[] = [];
  if (task.startsWith('ssh-') && TASK_BY_ID.get(task)?.fields.some((f) => f.id === 'style')) {
    out.push({ id: 'style', label: v.style === 'long' ? 'Short flags' : '-o options', apply: (x) => ({ task, v: { ...x, style: x.style === 'long' ? 'short' : 'long' }, notes: [] }) });
    if (v.jump) out.push({ id: 'jump', label: v.jumpStyle === 'proxycommand' ? 'Use -J' : 'Use ProxyCommand', apply: (x) => ({ task, v: { ...x, jumpStyle: x.jumpStyle === 'proxycommand' ? 'J' : 'proxycommand' }, notes: x.jumpStyle === 'proxycommand' ? [] : [`ProxyCommand=${proxyCommandOf(x.jump)}`] }) });
  }
  if (task === 'ssh-tunnel') out.push({ id: 'autossh', label: v.autossh ? 'Plain ssh' : 'autossh (auto-restart)', apply: (x) => ({ task, v: { ...x, autossh: !x.autossh, keepalive: x.keepalive || '30', keepaliveMax: x.keepaliveMax || '3' }, notes: [] }) });
  if (task === 'scp') out.push({ id: 'to-rsync', label: 'Convert to rsync', apply: (x) => { const r = scpToRsync(x); return { task: 'rsync', v: r.v, notes: r.notes }; } });
  if (task === 'rsync') out.push({ id: 'to-scp', label: 'Convert to scp', apply: (x) => { const r = rsyncToScp(x); return { task: 'scp', v: r.v, notes: r.notes }; } });
  return out;
}

export function buildTask(task: string, v: V, os: Os): Built {
  const t = TASK_BY_ID.get(task);
  if (!t) throw new Error(`Unknown task ${task}.`);
  return t.build({ ...t.defaults(), ...v }, os);
}
