import { defineTool, type RunContext } from '~/core/types';

const ENGINE = 'Runs from this computer through the Devvy engine, in the desktop app or VS Code. It is never available on the public website.';
const HOST_KEYS = 'Host keys are checked before any password or key is sent. A new server shows its fingerprint and is trusted only after you confirm it; a server whose key has changed is refused.';

const sshRunner = defineTool({
  id: 'ssh-runner', name: 'SSH Multi-host Runner', category: 'devops', icon: 'ServerCog', needsBackend: true,
  description: 'Run one command on many servers at once over SSH, with a concurrency and time limit, results side by side, identical outputs grouped, CSV and JSON export, and re-run of the failures.',
  keywords: ['ssh multiple servers', 'parallel ssh', 'pssh', 'run command on many hosts', 'fleet', 'ansible ad-hoc', 'clusterssh'],
  view: () => import('./_RunnerView'),
  savesState: true,
  help: {
    summary: 'Pick servers saved in Connections, or paste a list (user@host:port per line, or CSV with a host column), type a command and run it everywhere. Each server\'s exit code, time and output appear as they finish.',
    steps: ['Tick saved servers, or paste more in the box (with a default user and sign-in method).', 'Type the command and set how many servers run at once and the time limit.', 'Run. Click a row to see its full output, or switch to Grouped to see which servers printed the same thing.', 'Re-run the failed ones, or export the results as CSV or JSON.'],
    notes: [ENGINE, HOST_KEYS, 'Passwords typed here stay in memory and are never saved. Saved servers can use {{variables}} for secrets.', 'Output is capped at 5 MB per stream per server.', 'For runs on a schedule, use the SSH command step in Workflows.'] },
  aliases: [{ id: 'parallel-ssh', name: 'Parallel SSH', nameOnly: true, keywords: ['pssh', 'ssh to many servers'] }],
});

const sftpBrowser = defineTool({
  id: 'sftp-browser', name: 'SSH File Browser', category: 'devops', icon: 'FolderTree', needsBackend: true,
  description: 'Browse a server\'s files over SFTP: open folders, upload by drag and drop, download, rename, delete, create folders, change permissions and edit text files.',
  keywords: ['sftp', 'sftp client', 'winscp', 'filezilla', 'remote files', 'upload to server', 'edit remote file', 'chmod'],
  view: () => import('./_SftpView'),
  savesState: true,
  help: {
    summary: 'A file manager for a server you reach over SSH. Choose a saved server or type user@host, connect, and work with its files.',
    steps: ['Choose a server (or type user@host:port and how to sign in) and Connect. You start in your home folder.', 'Click a folder to open it, or type a path and press Enter.', 'Drop files onto the list (or use Upload) to put them in the open folder.', 'Click a text file to edit it; Save writes it back.'],
    notes: [ENGINE, HOST_KEYS, 'Uploads and downloads go up to 200 MB a file; the editor opens text files up to 1 MB.', 'Delete removes files and empty folders only, after a confirmation, and never the root or home folder.', 'Renaming onto a name that exists is refused rather than overwriting it.'] },
  aliases: [{ id: 'sftp-client', name: 'SFTP client', nameOnly: true, keywords: ['online sftp client', 'sftp browser'] }],
});

const run = async (ctx: RunContext) => (await import('./_liveRun')).runProbe(ctx);

const sshDiagnostics = defineTool({
  id: 'ssh-diagnostics', name: 'SSH Connection Test', category: 'devops', icon: 'Stethoscope', needsBackend: true,
  description: 'Test an SSH server step by step: TCP port, banner and version, host key fingerprint against known_hosts, login methods offered, algorithms and latency, with fixes for common failures.',
  keywords: ['ssh connection test', 'ssh troubleshooting', 'permission denied publickey', 'connection refused', 'host key verification failed', 'ssh banner', 'ssh latency'],
  modes: [
    { id: 'ssh-connection-check', name: 'Test a connection', runsOn: 'backend', description: 'Check that a server answers SSH, show its host key and what it accepts, and optionally log in.',
      keywords: ['ssh check', 'test ssh login', 'ssh port 22 open'],
      options: [
        { id: 'host', label: 'Server', kind: 'text', default: '', placeholder: 'user@server.example.com:22, or a saved server\'s name' },
        { id: 'user', label: 'User', kind: 'text', default: '' },
        { id: 'port', label: 'Port', kind: 'number', default: 22, min: 1, max: 65535 },
        { id: 'login', label: 'Also try to log in', kind: 'toggle', default: false },
        { id: 'auth', label: 'Sign in with', kind: 'select', default: 'agent', showIf: (o) => !!o.login, choices: [{ value: 'agent', label: 'ssh-agent and ~/.ssh' }, { value: 'keyfile', label: 'Key file' }, { value: 'password', label: 'Password' }] },
        { id: 'keyFile', label: 'Key file', kind: 'text', default: '', placeholder: '~/.ssh/id_ed25519', showIf: (o) => !!o.login && o.auth === 'keyfile' },
        { id: 'password', label: 'Password', kind: 'text', default: '', secret: true, showIf: (o) => !!o.login && o.auth === 'password' },
        { id: 'passphrase', label: 'Key passphrase', kind: 'text', default: '', secret: true, showIf: (o) => !!o.login && o.auth === 'keyfile' },
        { id: 'fingerprint', label: 'Trust this fingerprint', kind: 'text', default: '', placeholder: 'SHA256:...', showIf: (o) => !!o.login, help: 'For a new server: paste the fingerprint shown by the first test once you have checked it. Login is refused if the key differs.' },
        { id: 'timeout', label: 'Time limit', kind: 'number', default: 10, min: 1, max: 60, unit: 's' },
      ],
      help: {
        summary: 'Runs the checks ssh -v would show you, one by one, and stops at the first that fails with what usually causes it: nothing listening, a firewall, a name that does not resolve, a changed host key, a server that does not accept your login method or has no algorithm in common.',
        steps: ['Enter the server and run: the port, handshake, host key and login methods are checked without logging in.', 'If the server is new, compare its fingerprint with the one from its administrator.', 'To test your login, turn on "Also try to log in", choose how to sign in and paste the checked fingerprint under "Trust this fingerprint".'],
        notes: [ENGINE, HOST_KEYS, 'Without "Also try to log in" the test does not log in: the server is told only the user name, to list the login methods it accepts.'] },
      run },
  ],
  aliases: [{ id: 'ssh-connection-test', name: 'SSH connection test', mode: 'ssh-connection-check', nameOnly: true, keywords: ['test ssh connection', 'ssh debug', 'why does ssh fail'] }],
});

export default [sshRunner, sftpBrowser, sshDiagnostics];
