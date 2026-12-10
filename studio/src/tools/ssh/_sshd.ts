/**
 * sshd_config hardening audit: what the server would use (first value wins, Match blocks only for the
 * hosts or users they name), findings with a weight, a score and the lines to change.
 */
import { RECOMMENDED, weakIn } from './_algos';

export interface SshdFinding { level: 'danger' | 'warn' | 'info' | 'good'; key: string; line: number; text: string; fix?: string; weight: number }
export interface SshdAudit { score: number; grade: string; findings: SshdFinding[]; effective: { key: string; value: string; line: number; isDefault: boolean }[]; snippet: string; matchBlocks: { line: number; criteria: string; settings: string[] }[] }

/** OpenSSH 9.x / 10.x defaults for what the audit looks at. */
const DEFAULTS: Record<string, string> = {
  PermitRootLogin: 'prohibit-password', PasswordAuthentication: 'yes', KbdInteractiveAuthentication: 'yes', PubkeyAuthentication: 'yes',
  PermitEmptyPasswords: 'no', X11Forwarding: 'no', AllowAgentForwarding: 'yes', AllowTcpForwarding: 'yes', GatewayPorts: 'no',
  PermitTunnel: 'no', MaxAuthTries: '6', LoginGraceTime: '120', ClientAliveInterval: '0', ClientAliveCountMax: '3', MaxSessions: '10',
  MaxStartups: '10:30:100', UsePAM: 'no', StrictModes: 'yes', HostbasedAuthentication: 'no', IgnoreRhosts: 'yes', PermitUserEnvironment: 'no',
  LogLevel: 'INFO', Port: '22', Compression: 'yes', UseDNS: 'no', PermitTTY: 'yes', AllowStreamLocalForwarding: 'yes', PerSourcePenalties: 'yes',
};
const CANON = new Map(Object.keys(DEFAULTS).concat(['ChallengeResponseAuthentication', 'Protocol', 'Ciphers', 'MACs', 'KexAlgorithms', 'HostKeyAlgorithms', 'PubkeyAcceptedAlgorithms', 'PubkeyAcceptedKeyTypes', 'AllowUsers', 'AllowGroups', 'DenyUsers', 'DenyGroups', 'HostKey', 'AuthorizedKeysFile', 'Banner', 'Subsystem', 'ListenAddress', 'UsePrivilegeSeparation', 'RSAAuthentication', 'RhostsRSAAuthentication', 'ServerKeyBits', 'KeyRegenerationInterval', 'RequiredRSASize', 'AuthenticationMethods', 'TrustedUserCAKeys', 'RevokedKeys', 'Include', 'AcceptEnv', 'PrintMotd', 'PrintLastLog', 'TCPKeepAlive', 'ForceCommand', 'ChrootDirectory']).map((k) => [k.toLowerCase(), k]));

export function auditSshd(text: string): SshdAudit {
  const first = new Map<string, { value: string; line: number }>();
  const all: { key: string; value: string; line: number }[] = [];
  const matchBlocks: SshdAudit['matchBlocks'] = [];
  let inMatch: SshdAudit['matchBlocks'][number] | null = null;
  text.split(/\r?\n/).forEach((raw, i) => {
    const t = raw.trim();
    if (!t || t.startsWith('#')) return;
    const m = /^(\S+?)(?:\s*=\s*|\s+)(.*)$/.exec(t) ?? [t, t, ''];
    const key = CANON.get(m[1].toLowerCase()) ?? m[1];
    const value = (m[2] ?? '').trim().replace(/^"(.*)"$/, '$1');
    if (key.toLowerCase() === 'match') { inMatch = { line: i + 1, criteria: value, settings: [] }; matchBlocks.push(inMatch); return; }
    if (inMatch) { inMatch.settings.push(`${key} ${value}`); return; }
    all.push({ key, value, line: i + 1 });
    if (!first.has(key.toLowerCase())) first.set(key.toLowerCase(), { value, line: i + 1 });
  });
  const get = (k: string) => first.get(k.toLowerCase())?.value ?? DEFAULTS[k];
  const line = (k: string) => first.get(k.toLowerCase())?.line ?? 0;
  const is = (k: string, ...v: string[]) => v.includes((get(k) ?? '').toLowerCase());
  const findings: SshdFinding[] = [];
  const f = (level: SshdFinding['level'], key: string, weight: number, text: string, fix?: string) => findings.push({ level, key, line: line(key), text, fix, weight });

  // Authentication
  const pam = is('UsePAM', 'yes');
  const kbd = first.has('kbdinteractiveauthentication') ? is('KbdInteractiveAuthentication', 'yes') : first.has('challengeresponseauthentication') ? /^yes$/i.test(first.get('challengeresponseauthentication')!.value) : true;
  const passwords = is('PasswordAuthentication', 'yes') || (pam && kbd);
  const authMethods = get('AuthenticationMethods') ?? '';
  const keysRequired = /publickey/.test(authMethods) && authMethods.split(/\s+/).every((m) => m.includes('publickey'));
  if (is('PermitRootLogin', 'yes')) f('danger', 'PermitRootLogin', 20, 'root can log in, with a password too. Attackers try root first.', 'PermitRootLogin no');
  else if (is('PermitRootLogin', 'prohibit-password', 'without-password')) f('info', 'PermitRootLogin', 4, 'root can log in with a key (the default). Log in as yourself and use sudo, so that actions are traceable.', 'PermitRootLogin no');
  else if (is('PermitRootLogin', 'forced-commands-only')) f('good', 'PermitRootLogin', 0, 'root can only run the forced command of a key.');
  else f('good', 'PermitRootLogin', 0, 'root cannot log in directly.');
  if (passwords && !keysRequired) {
    const why = is('PasswordAuthentication', 'yes') ? (first.has('passwordauthentication') ? 'PasswordAuthentication is yes' : 'PasswordAuthentication is not set, and the default is yes') : 'PasswordAuthentication is no, but UsePAM yes with keyboard-interactive still asks PAM for a password';
    f('danger', is('PasswordAuthentication', 'yes') ? 'PasswordAuthentication' : 'KbdInteractiveAuthentication', 18, `Passwords are accepted (${why}). Password guessing is the most common attack on SSH. Make sure your key works first, then turn passwords off.`, 'PasswordAuthentication no\nKbdInteractiveAuthentication no');
  } else f('good', 'PasswordAuthentication', 0, keysRequired ? `AuthenticationMethods ${authMethods}: a key is always required.` : 'Passwords are off: only keys (or certificates) log in.');
  if (is('PermitEmptyPasswords', 'yes')) f('danger', 'PermitEmptyPasswords', 20, 'Accounts with an empty password can log in.', 'PermitEmptyPasswords no');
  if (is('PubkeyAuthentication', 'no')) f('warn', 'PubkeyAuthentication', 8, 'Key login is off, so users are pushed to passwords.', 'PubkeyAuthentication yes');
  if (is('HostbasedAuthentication', 'yes')) f('warn', 'HostbasedAuthentication', 8, 'Host-based login trusts whole client machines.', 'HostbasedAuthentication no');
  if (is('IgnoreRhosts', 'no')) f('danger', 'IgnoreRhosts', 10, '.rhosts and .shosts files are honoured.', 'IgnoreRhosts yes');
  if (is('PermitUserEnvironment', 'yes')) f('warn', 'PermitUserEnvironment', 6, 'Users can set environment variables such as LD_PRELOAD through ~/.ssh/environment, which can get around restrictions.', 'PermitUserEnvironment no');
  if (is('StrictModes', 'no')) f('warn', 'StrictModes', 6, 'sshd does not check the permissions of users\' .ssh files, so a world-writable authorized_keys is used.', 'StrictModes yes');
  const tries = Number(get('MaxAuthTries'));
  if (tries > 4) f('warn', 'MaxAuthTries', 4, `MaxAuthTries ${tries}: each connection gets ${tries} guesses.`, 'MaxAuthTries 3');
  const grace = parseTime(get('LoginGraceTime'));
  if (grace === 0 || grace > 60) f('info', 'LoginGraceTime', 2, `LoginGraceTime ${get('LoginGraceTime')}: unauthenticated connections are held ${grace === 0 ? 'forever' : `${grace} seconds`}.`, 'LoginGraceTime 30');
  if (!first.has('allowusers') && !first.has('allowgroups')) f('info', 'AllowUsers', 3, 'No AllowUsers or AllowGroups: every account with a shell may log in. Listing who may log in limits the damage of a forgotten account.', 'AllowGroups ssh-users');
  // Forwarding
  if (is('X11Forwarding', 'yes')) f('warn', 'X11Forwarding', 4, 'X11 forwarding is on. Turn it off unless people need graphical programs.', 'X11Forwarding no');
  if (is('AllowAgentForwarding', 'yes')) f('info', 'AllowAgentForwarding', 2, 'Agent forwarding is allowed (the default): root on this server can use the keys of anyone who forwards their agent.', 'AllowAgentForwarding no');
  if (is('AllowTcpForwarding', 'yes', 'all')) f('info', 'AllowTcpForwarding', 2, 'Port forwarding is allowed (the default): users can tunnel through this server. Turn it off on servers that are not jump hosts.', 'AllowTcpForwarding no');
  if (is('GatewayPorts', 'yes', 'clientspecified')) f('warn', 'GatewayPorts', 5, 'GatewayPorts lets remote forwards listen on every interface, exposing them to the network.', 'GatewayPorts no');
  if (is('PermitTunnel', 'yes', 'point-to-point', 'ethernet')) f('warn', 'PermitTunnel', 4, 'Users can create tun/tap VPN devices through SSH.', 'PermitTunnel no');
  // Sessions
  if (Number(get('ClientAliveInterval')) === 0) f('info', 'ClientAliveInterval', 2, 'Idle or dead sessions are never closed by the server.', 'ClientAliveInterval 300\nClientAliveCountMax 2');
  if (is('LogLevel', 'quiet', 'fatal', 'error')) f('warn', 'LogLevel', 5, `LogLevel ${get('LogLevel')} hides failed logins.`, 'LogLevel VERBOSE');
  else if (is('LogLevel', 'info')) f('info', 'LogLevel', 1, 'LogLevel INFO does not log which key was used. VERBOSE logs its fingerprint.', 'LogLevel VERBOSE');
  if (is('UseDNS', 'yes')) f('info', 'UseDNS', 1, 'UseDNS yes slows logins and lets a DNS server influence host-based rules.', 'UseDNS no');
  // Obsolete
  for (const [k, msg] of [['Protocol', 'Protocol is ignored since OpenSSH 7.4 (only version 2 exists).'], ['UsePrivilegeSeparation', 'UsePrivilegeSeparation was removed in OpenSSH 7.5 (it is always on).'], ['RSAAuthentication', 'RSAAuthentication was an SSH-1 setting, removed.'], ['RhostsRSAAuthentication', 'RhostsRSAAuthentication was an SSH-1 setting, removed.'], ['ServerKeyBits', 'ServerKeyBits was an SSH-1 setting, removed.'], ['KeyRegenerationInterval', 'KeyRegenerationInterval was an SSH-1 setting, removed.'], ['ChallengeResponseAuthentication', 'ChallengeResponseAuthentication is the old name of KbdInteractiveAuthentication (OpenSSH 8.7).'], ['PubkeyAcceptedKeyTypes', 'PubkeyAcceptedKeyTypes is the old name of PubkeyAcceptedAlgorithms (OpenSSH 8.5).']] as const) {
    if (first.has(k.toLowerCase())) f('info', k, 0, msg);
  }
  if (first.has('protocol') && /1/.test(get('Protocol') ?? '')) f('danger', 'Protocol', 15, 'Protocol 1 is broken. Modern OpenSSH ignores it, but an old server that honours it is exposed.', 'Protocol 2');
  // Algorithms
  const algoKeys = ['Ciphers', 'MACs', 'KexAlgorithms', 'HostKeyAlgorithms', 'PubkeyAcceptedAlgorithms'] as const;
  for (const k of algoKeys) {
    const v = get(k);
    if (!v) continue;
    const bad = weakIn(v.replace(/^[+^-]/, ''));
    if (v.startsWith('-')) { f('good', k, 0, `${k} removes ${v.slice(1)} from the defaults.`); continue; }
    const broken = bad.filter((a) => a.verdict === 'broken'), weak = bad.filter((a) => a.verdict === 'weak');
    if (broken.length) f('danger', k, 12, `${k} allows ${broken.map((a) => a.name).join(', ')}: ${broken[0].note}`, `${k} ${(RECOMMENDED as Record<string, string>)[k] ?? ''}`.trim());
    if (weak.length) f('warn', k, 6, `${k} allows ${weak.map((a) => a.name).join(', ')}: ${weak[0].note}`, `${k} ${(RECOMMENDED as Record<string, string>)[k] ?? ''}`.trim());
    if (!bad.length) f('good', k, 0, `${k}: nothing weak.`);
  }
  if (!first.has('kexalgorithms')) f('info', 'KexAlgorithms', 0, 'No algorithm lists set: the defaults of the installed OpenSSH apply, which are good from OpenSSH 8.x on. Check them with ssh -Q or ssh-audit.');
  const hostKeys = all.filter((a) => a.key === 'HostKey');
  for (const h of hostKeys) if (/dsa/i.test(h.value) && !/ecdsa/i.test(h.value)) findings.push({ level: 'danger', key: 'HostKey', line: h.line, text: `HostKey ${h.value}: DSA host keys are broken and no longer supported (OpenSSH 9.8 removed DSA).`, fix: '# remove this HostKey line', weight: 8 });
  const rsaSize = Number(get('RequiredRSASize') ?? 1024);
  if (first.has('requiredrsasize') && rsaSize < 2048) f('warn', 'RequiredRSASize', 4, `RequiredRSASize ${rsaSize} accepts weak RSA keys.`, 'RequiredRSASize 3072');
  // Match blocks
  for (const m of matchBlocks) for (const s of m.settings) {
    const [k, v = ''] = s.split(/\s+/, 2);
    if (/^passwordauthentication$/i.test(k) && /^yes$/i.test(v)) findings.push({ level: 'warn', key: 'Match', line: m.line, text: `Match ${m.criteria} turns passwords back on for those connections.`, weight: 4 });
    if (/^permitrootlogin$/i.test(k) && /^yes$/i.test(v)) findings.push({ level: 'danger', key: 'Match', line: m.line, text: `Match ${m.criteria} lets root log in with a password.`, weight: 8 });
  }
  if (all.some((a) => a.key === 'Include')) findings.push({ level: 'info', key: 'Include', line: all.find((a) => a.key === 'Include')!.line, text: 'Include files are not read here. On many systems /etc/ssh/sshd_config.d/*.conf comes first and wins: paste those too, or check the real values with sudo sshd -T.', weight: 0 });

  const lost = findings.reduce((s, x) => s + x.weight, 0);
  const score = Math.max(0, 100 - lost);
  const grade = score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 65 ? 'C' : score >= 50 ? 'D' : 'F';
  const levelOrder = { danger: 0, warn: 1, info: 2, good: 3 };
  findings.sort((a, b) => levelOrder[a.level] - levelOrder[b.level] || b.weight - a.weight);

  const fixes = new Map<string, string>();
  for (const x of findings) if (x.fix && x.level !== 'good') for (const l of x.fix.split('\n')) if (!l.startsWith('#')) fixes.set(l.split(/\s+/)[0], l);
  const snippet = fixes.size
    ? ['# Put this in /etc/ssh/sshd_config.d/00-hardening.conf (read first, so it wins),', '# or near the top of sshd_config. Check with: sudo sshd -t && sudo sshd -T | grep -i <keyword>', '# then reload: sudo systemctl reload ssh   (sshd on RHEL/Fedora). Keep a session open while you test.', ...fixes.values()].join('\n')
    : '# Nothing to change.';
  const effective = Object.keys(DEFAULTS).concat(['Ciphers', 'MACs', 'KexAlgorithms', 'AllowUsers', 'AllowGroups', 'AuthenticationMethods']).filter((k) => first.has(k.toLowerCase()) || DEFAULTS[k] != null)
    .map((k) => ({ key: k, value: get(k) ?? '', line: line(k), isDefault: !first.has(k.toLowerCase()) }));
  return { score, grade, findings, effective, snippet, matchBlocks };
}

function parseTime(v: string | undefined): number {
  if (!v) return 120;
  let total = 0;
  const re = /(\d+)\s*([smhdw]?)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(v))) total += Number(m[1]) * ({ '': 1, s: 1, m: 60, h: 3600, d: 86400, w: 604800 } as Record<string, number>)[m[2].toLowerCase()];
  return total;
}

export const HARDENED_SAMPLE = `# /etc/ssh/sshd_config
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
