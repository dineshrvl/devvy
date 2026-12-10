import { defineTool, type RunContext } from '~/core/types';

type Fn = 'runConfigLint' | 'runConfigHost' | 'runSshdAudit' | 'runAlgorithms';
const run = (name: Fn) => async (ctx: RunContext) => (await import('./_run'))[name](ctx);

const CONFIG_SAMPLE = `Host *
    ForwardAgent yes
    ServerAliveInterval 60

Host bastion
    HostName bastion.example.com
    User admin

Host app-*
    User deploy
    ProxyJump bastion
    IdentityFile ~/.ssh/deploy_ed25519
    StrictHostKeyChecking no

Host app-db
    HostName 10.0.2.15
    User postgres
`;

const SSHD_SAMPLE = `# /etc/ssh/sshd_config
Port 22
PermitRootLogin yes
PasswordAuthentication yes
X11Forwarding yes
MaxAuthTries 6
Ciphers aes128-ctr,aes256-ctr,aes128-cbc,3des-cbc
MACs hmac-sha2-256,hmac-md5
KexAlgorithms curve25519-sha256,diffie-hellman-group1-sha1
HostKey /etc/ssh/ssh_host_ed25519_key
HostKey /etc/ssh/ssh_host_dsa_key
UsePAM yes
Subsystem sftp /usr/lib/openssh/sftp-server

Match Address 10.0.0.0/8
    PasswordAuthentication yes
`;

const ALGO_SAMPLE = `(kex) curve25519-sha256 -- [info] available since OpenSSH 7.4
(kex) diffie-hellman-group14-sha1 -- [fail] using broken SHA-1
(enc) aes128-cbc -- [fail] using weak cipher mode
(mac) hmac-sha1 -- [fail] using broken SHA-1`;

export default defineTool({
  id: 'ssh-config', name: 'SSH Config Tools', category: 'devops', icon: 'FileCog',
  description: 'Check ~/.ssh/config and see which settings win for a host (like ssh -G), add or edit Host blocks cleanly, audit sshd_config with a score and fixes, and rate SSH algorithms.',
  keywords: ['ssh config', 'ssh_config', '~/.ssh/config', 'sshd_config', 'ssh hardening', 'ssh -G', 'host block', 'proxyjump', 'ssh-audit', 'ciphers', 'kex', 'macs'],
  help: {
    summary: 'Tools for SSH configuration files, on this device: a linter and visualiser for the client config, a Host block builder, a hardening audit for the server config and an algorithm explainer.',
    notes: ['Nothing is sent anywhere. Include lines are not followed: paste the included files too.'],
  },
  modes: [
    { id: 'ssh-config-lint', name: 'Check ~/.ssh/config', description: 'Lint ~/.ssh/config, list its hosts, and show the settings ssh would use for a host and the blocks they come from.',
      keywords: ['ssh config validator', 'ssh -G', 'effective ssh settings', 'host wildcard order'],
      inputs: [{ id: 'config', kind: 'code', label: '~/.ssh/config', language: 'properties', sample: CONFIG_SAMPLE }],
      options: [{ id: 'host', label: 'Test a host name', kind: 'text', default: 'app-db', placeholder: 'what you type after ssh', help: 'Shows the settings that win for it, like ssh -G, and which blocks apply.' },
        { id: 'user', label: 'User on the command line (optional)', kind: 'text', default: '', help: 'For Match user blocks.' }],
      help: {
        summary: 'Reads the file the way ssh does: for every setting the first value found wins, so the order of blocks matters. Shows the result for a host name, every Host block in a table, and a tidied copy.',
        steps: ['Paste your ~/.ssh/config.', 'Type a host name under "Test a host name" to see the settings ssh would use for it and where each one comes from.', 'Read the findings, then copy the tidied file if you want consistent indentation and keyword names.'],
        notes: [
          'Warns about Host * before specific blocks (its settings then override them), settings that never take effect, blocks that never match, ForwardAgent yes for every host, StrictHostKeyChecking no, UserKnownHostsFile /dev/null, unknown or deprecated keywords and weak algorithms.',
          'Match blocks with host, originalhost, user, localuser and all are evaluated; exec, localnetwork and others depend on your computer and are treated as not matching (a note says so).',
          'The tidied copy drops comments.',
        ] },
      run: run('runConfigLint') },
    { id: 'ssh-config-host', name: 'Add a Host block', description: 'Build a Host block from a form and add it to your ~/.ssh/config, or replace the block with the same name.',
      keywords: ['ssh config generator', 'ssh config builder', 'add host to ssh config'],
      inputs: [{ id: 'config', kind: 'code', label: 'Your ~/.ssh/config (optional)', language: 'properties', sample: CONFIG_SAMPLE }],
      options: [
        { id: 'alias', label: 'Host (the short name)', kind: 'text', default: 'web', placeholder: 'web' },
        { id: 'hostName', label: 'HostName (real address)', kind: 'text', default: 'web.example.com' },
        { id: 'user', label: 'User', kind: 'text', default: 'deploy' },
        { id: 'port', label: 'Port', kind: 'number', default: 22, min: 1, max: 65535 },
        { id: 'identityFile', label: 'IdentityFile', kind: 'text', default: '~/.ssh/id_ed25519' },
        { id: 'identitiesOnly', label: 'Only offer this key (IdentitiesOnly)', kind: 'toggle', default: true },
        { id: 'proxyJump', label: 'ProxyJump (through these hosts)', kind: 'text', default: '', placeholder: 'bastion' },
        { id: 'forwardAgent', label: 'ForwardAgent', kind: 'toggle', default: false, help: 'Only for servers you trust: root there can use your keys while you are connected.' },
        { id: 'keepalive', label: 'ServerAliveInterval (s)', kind: 'number', default: 0, min: 0, max: 3600 },
        { id: 'multiplex', label: 'Share connections (ControlMaster)', kind: 'toggle', default: false },
        { id: 'localForward', label: 'LocalForward', kind: 'text', multiline: true, default: '', placeholder: '8080 localhost:80', help: 'One per line: local-port host:port.' },
        { id: 'extra', label: 'More settings', kind: 'text', multiline: true, default: '', placeholder: 'Compression yes', help: 'One Keyword value per line.' },
      ],
      help: {
        summary: 'Writes a clean Host block and puts it in your config: a new block goes before any Host * block so nothing shadows it, and a block with the same name is replaced. The rest of the file is kept as it is. The result is checked by the linter.',
        notes: ['Save the result as ~/.ssh/config (on Windows %USERPROFILE%\\.ssh\\config). On Linux and macOS it must not be writable by others: chmod 600 ~/.ssh/config.'] },
      run: run('runConfigHost') },
    { id: 'sshd-audit', name: 'Audit sshd_config', description: 'Score an sshd_config for hardening: root login, passwords, forwarding, algorithms, obsolete options, with the lines to change.',
      keywords: ['sshd hardening', 'sshd_config audit', 'ssh server security', 'cis ssh', 'permitrootlogin', 'passwordauthentication'],
      inputs: [{ id: 'config', kind: 'code', label: 'sshd_config, or the output of sudo sshd -T', language: 'properties', sample: SSHD_SAMPLE }],
      help: {
        summary: 'Reads the server\'s config with OpenSSH\'s defaults for anything not set, gives a score out of 100, lists the findings from most to least serious and writes a snippet with the recommended lines.',
        steps: ['Paste /etc/ssh/sshd_config, or better the output of sudo sshd -T (which includes the defaults and the files in sshd_config.d).', 'Read the findings and the recommended snippet.', 'Put the snippet in /etc/ssh/sshd_config.d/00-hardening.conf, test with sudo sshd -t and reload sshd while keeping your current session open.'],
        notes: ['The first value of a setting wins, as in sshd. Match blocks are listed and checked for settings that weaken the rest.', 'Turning passwords off locks out anyone without a working key: check yours first.'] },
      run: run('runSshdAudit') },
    { id: 'ssh-algorithms', name: 'Algorithm explainer', description: 'Rate SSH key exchange, cipher, MAC and host key algorithms from ssh -Q, ssh-audit or ssh -vv output, with a recommended set.',
      keywords: ['ssh -Q', 'ssh-audit', 'ssh ciphers', 'kexalgorithms', 'weak ssh algorithms', 'terrapin'],
      inputs: [{ id: 'list', kind: 'code', label: 'ssh -Q output, ssh-audit output or a comma list (empty: all known)', sample: ALGO_SAMPLE }],
      options: [{ id: 'kind', label: 'Show', kind: 'select', default: 'all', choices: [{ value: 'all', label: 'Every kind' }, { value: 'kex', label: 'Key exchange' }, { value: 'cipher', label: 'Ciphers' }, { value: 'mac', label: 'MACs' }, { value: 'key', label: 'Host key / signature' }] }],
      help: { summary: 'Finds the algorithm names in whatever you paste and says how each one stands today (good, acceptable, weak or broken) and why, from OpenSSH\'s deprecations and the usual hardening guides. Leave the box empty to list every algorithm it knows.' },
      run: run('runAlgorithms') },
  ],
  aliases: [
    { id: 'ssh-config-validator', name: 'SSH config validator', mode: 'ssh-config-lint', nameOnly: true, keywords: ['ssh config checker', 'ssh config lint'] },
    { id: 'ssh-config-visualizer', name: 'SSH config visualiser', mode: 'ssh-config-lint', nameOnly: true, keywords: ['which ssh config applies', 'ssh -G online'] },
    { id: 'ssh-config-generator', name: 'SSH config generator', mode: 'ssh-config-host', nameOnly: true, keywords: ['create ssh config', 'ssh config file'] },
    { id: 'sshd-config-audit', name: 'sshd_config audit', mode: 'sshd-audit', nameOnly: true, keywords: ['sshd config checker', 'harden ssh server'] },
    { id: 'ssh-audit-explainer', name: 'ssh-audit explainer', mode: 'ssh-algorithms', nameOnly: true, keywords: ['ssh-audit results', 'weak ciphers'] },
  ],
});
