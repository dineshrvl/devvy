import { defineTool, type RunContext } from '~/core/types';

type Fn = 'runAuthorizedKeys' | 'runKnownHosts';
const run = (name: Fn) => async (ctx: RunContext) => (await import('./_run'))[name](ctx);

const ED = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl';
const AK_SAMPLE = `${ED} alice@laptop
command="/usr/local/bin/backup" ${ED} backup@nas
from="10.0.0.0/8",no-agent-forwarding ${ED} old-ci`;

const KH_SAMPLE = `github.com ${ED}
[git.example.com]:2222 ${ED}
*.corp.example.com,!build.corp.example.com ${ED}
github.com ${ED}`;

const LOCAL = 'Everything runs on this device; nothing is uploaded.';

export default defineTool({
  id: 'ssh-host-files', name: 'SSH Host Files', category: 'devops', icon: 'ShieldCheck',
  description: 'Edit and lint authorized_keys (options, restrictions, duplicates, weak keys) and inspect known_hosts: find a host even in hashed lines, spot duplicates and conflicts, and get the removal commands.',
  keywords: ['authorized_keys', 'known_hosts', 'ssh restrict', 'command=', 'from=', 'hashed known hosts', 'ssh-keygen -R', 'host key changed', 'duplicate keys'],
  help: { summary: 'The two files that decide who may log in to a server (authorized_keys) and which servers you trust (known_hosts).', notes: [LOCAL] },
  modes: [
    { id: 'authorized-keys', name: 'authorized_keys', description: 'List keys with their options and fingerprints, flag duplicates, weak keys and risky options, and add restrictions to chosen lines.',
      keywords: ['authorized_keys editor', 'restrict ssh key', 'force command', 'no-port-forwarding'],
      inputs: [{ id: 'keys', kind: 'code', label: 'authorized_keys', sample: AK_SAMPLE }],
      options: [
        { id: 'lines', label: 'Restrict these lines', kind: 'text', default: '', placeholder: 'all, or 1,3-5', help: 'Lines the restrictions below are added to (empty: all).' },
        { id: 'restrict', label: 'restrict (turn off forwarding, pty, X11, agent)', kind: 'toggle', default: false },
        { id: 'from', label: 'from= (only from these addresses)', kind: 'text', default: '', placeholder: '10.0.0.0/8,*.example.com' },
        { id: 'command', label: 'command= (always run this)', kind: 'text', default: '', placeholder: '/usr/local/bin/backup' },
        { id: 'expiry', label: 'expiry-time= (stop working after)', kind: 'date', default: '' },
        { id: 'permitopen', label: 'permitopen= (allowed -L targets)', kind: 'text', default: '', placeholder: 'localhost:5432' },
        { id: 'noPortForwarding', label: 'no-port-forwarding', kind: 'toggle', default: false },
        { id: 'noAgentForwarding', label: 'no-agent-forwarding', kind: 'toggle', default: false },
        { id: 'noX11', label: 'no-X11-forwarding', kind: 'toggle', default: false },
        { id: 'noPty', label: 'no-pty', kind: 'toggle', default: false },
      ],
      help: {
        summary: 'Reads ~/.ssh/authorized_keys from a server: one row per key with its type, size, comment, SHA256 fingerprint and options. Findings cover duplicates, weak keys (RSA below 3072 bits, DSA), unknown or malformed options, expired keys and command= without restrict.',
        steps: ['Paste the file.', 'Check the findings.', 'To lock keys down, choose the lines and the restrictions: the edited file appears first, ready to copy.'],
        notes: [LOCAL, 'restrict is written first, so options after it (such as port-forwarding) re-allow a single thing.', 'The edited file keeps comments and every line you did not choose exactly as they were.'] },
      run: run('runAuthorizedKeys') },
    { id: 'known-hosts', name: 'known_hosts', description: 'Find a host in known_hosts (hashed lines included), list duplicates, conflicting keys and weak keys, hash the file and get removal commands.',
      keywords: ['known hosts checker', 'hashed known_hosts lookup', 'remote host identification has changed', 'ssh-keygen -F', 'ssh-keygen -H'],
      inputs: [{ id: 'hosts', kind: 'code', label: 'known_hosts', sample: KH_SAMPLE }],
      options: [
        { id: 'host', label: 'Find host', kind: 'text', default: 'github.com', placeholder: 'host name or IP address' },
        { id: 'port', label: 'Port', kind: 'number', default: 22, min: 1, max: 65535 },
        { id: 'hash', label: 'Hash the file (ssh-keygen -H)', kind: 'toggle', default: false },
      ],
      help: {
        summary: 'Shows which lines name a host, including hashed |1| lines (which cannot be read, only tested), wildcard and negated patterns and [host]:port entries, with the commands that remove them on Linux, macOS and Windows.',
        notes: [LOCAL, 'Two lines with different keys of the same type for one host are reported as a conflict: ssh then refuses with "REMOTE HOST IDENTIFICATION HAS CHANGED".', 'Hashing hides host names from anyone who reads the file; ssh still finds them.'] },
      run: run('runKnownHosts') },
  ],
  aliases: [
    { id: 'authorized-keys-editor', name: 'authorized_keys editor', mode: 'authorized-keys', nameOnly: true, keywords: ['authorized keys checker', 'authorized_keys options'] },
    { id: 'known-hosts-checker', name: 'known_hosts checker', mode: 'known-hosts', nameOnly: true, keywords: ['known hosts lookup', 'remove known host'] },
  ],
});
