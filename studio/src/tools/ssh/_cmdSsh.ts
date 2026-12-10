/**
 * The ssh command (and autossh): one model for connecting, tunnels, multiplexing and -W, built into a
 * command for Linux, macOS or Windows, and parsed back from any pasted ssh/autossh line. Every option that
 * has both a short flag and an -o form is kept in the same field, so a command can be rewritten in either
 * style (and -J as a ProxyCommand) without losing anything; unknown flags are kept and reported.
 */
import { weakIn } from './_algos';
import {
  CmdBuilder, SERVICE, WEB_PORTS, dest, forwardSpec, forwardText, getopt, lines, num, parseForward, splitDest, yes,
  type Built, type Explain, type FlagSpec, type Fwd, type V, type Warn,
} from './_cmdCore';
import { homePath, localPath, tokenize, type Os } from './_shell';

export const SSH_FLAGS: Record<string, FlagSpec> = {
  '4': { text: 'Use IPv4 addresses only.' }, '6': { text: 'Use IPv6 addresses only.' },
  A: { text: 'Forward the SSH agent: programs on the server can use the keys loaded in your agent while you are connected.' },
  a: { text: 'Do not forward the agent (the default).' },
  B: { arg: true, text: 'Bind to the address of this network interface.' },
  b: { arg: true, text: 'Use this local address as the source of the connection.' },
  C: { text: 'Compress the data (helps on slow links, costs CPU on fast ones).' },
  c: { arg: true, text: 'Ciphers to offer, in order of preference.' },
  D: { arg: true, text: 'Dynamic forward: a SOCKS proxy on this computer.' },
  E: { arg: true, text: 'Write debug output to this file instead of the terminal.' },
  e: { arg: true, text: 'Escape character for the session (default ~; "none" turns escapes off).' },
  F: { arg: true, text: 'Read this configuration file instead of ~/.ssh/config.' },
  f: { text: 'Go to the background after logging in (use with -N for a tunnel).' },
  G: { text: 'Print the configuration that would be used for this host and exit (like the SSH Config tool\'s effective settings).' },
  g: { text: 'Let other machines connect to local forwarded ports (GatewayPorts).' },
  I: { arg: true, text: 'Use this PKCS#11 library (smart card or token) for keys.' },
  i: { arg: true, text: 'Identity file: the private key to log in with.' },
  J: { arg: true, text: 'Jump host(s): connect through these servers first (ProxyJump), comma-separated in order.' },
  K: { text: 'GSSAPI (Kerberos) authentication and credential forwarding.' },
  k: { text: 'Do not forward GSSAPI (Kerberos) credentials.' },
  L: { arg: true, text: 'Local forward.' },
  l: { arg: true, text: 'User name to log in as.' },
  M: { text: 'Master mode for connection sharing (ControlMaster).' },
  m: { arg: true, text: 'MAC algorithms to offer, in order of preference.' },
  N: { text: 'Do not run a remote command: only forward ports.' },
  n: { text: 'Read stdin from /dev/null (needed when ssh runs in the background from a script).' },
  O: { arg: true, text: 'Send a command to a running master connection: check, forward, cancel, exit or stop.' },
  o: { arg: true, text: 'Set a configuration option, as in ~/.ssh/config.' },
  P: { arg: true, text: 'Tag for Match tagged in the configuration.' },
  p: { arg: true, text: 'Port the SSH server listens on.' },
  Q: { arg: true, text: 'List the algorithms of a kind this ssh supports (cipher, mac, kex, key...) and exit.' },
  q: { text: 'Quiet: hide warnings and diagnostics.' },
  R: { arg: true, text: 'Remote forward.' },
  S: { arg: true, text: 'Control socket path for connection sharing (ControlPath).' },
  s: { text: 'Run a subsystem on the server (the command is the subsystem name, such as sftp).' },
  T: { text: 'Do not allocate a terminal.' },
  t: { text: 'Allocate a terminal (twice, -tt, to force one even without a local terminal).' },
  V: { text: 'Print the ssh version and exit.' },
  v: { text: 'Verbose: print debugging messages (repeat for more, up to -vvv).' },
  W: { arg: true, text: 'Forward stdin and stdout to host:port through the server (netcat mode, for ProxyCommand).' },
  w: { arg: true, text: 'Tunnel device forwarding (layer 2/3 VPN through tun devices).' },
  X: { text: 'X11 forwarding: show graphical programs from the server on this screen (with security restrictions).' },
  x: { text: 'No X11 forwarding.' },
  Y: { text: 'Trusted X11 forwarding: like -X without the restrictions.' },
  y: { text: 'Send log output to syslog.' },
  '1': { text: 'Protocol 1 (removed from OpenSSH long ago).' }, '2': { text: 'Protocol 2 (the only one; has no effect).' },
};

/** Options known to be deprecated or removed, as they appear in -o or ssh_config. */
export const DEPRECATED_OPTIONS: Record<string, string> = {
  protocol: 'Protocol is ignored: only SSH protocol 2 exists in current OpenSSH.',
  useroaming: 'UseRoaming was removed in OpenSSH 7.2 (it leaked keys, CVE-2016-0777).',
  cipher: 'Cipher (singular) was for protocol 1. Use Ciphers.',
  rsaauthentication: 'RSAAuthentication was for protocol 1 and is ignored.',
  rhostsrsaauthentication: 'RhostsRSAAuthentication was for protocol 1 and is ignored.',
  useprivilegedport: 'UsePrivilegedPort was removed in OpenSSH 7.4.',
  compressionlevel: 'CompressionLevel was for protocol 1 and is ignored.',
  pubkeyacceptedkeytypes: 'PubkeyAcceptedKeyTypes was renamed PubkeyAcceptedAlgorithms in OpenSSH 8.5 (the old name still works).',
  challengeresponseauthentication: 'ChallengeResponseAuthentication is a deprecated alias of KbdInteractiveAuthentication.',
  dsaauthentication: 'DSAAuthentication is an old alias of PubkeyAuthentication.',
};

export const SSH_DEFAULTS = (): V => ({
  program: 'ssh', user: '', host: '', port: '', identity: '', identitiesOnly: false, jump: '', jumpStyle: 'J', agent: false, x11: '', keepalive: '', keepaliveMax: '',
  strict: '', knownHostsFile: '', compression: false, verbose: 0, quiet: false, command: '', tty: '', forwards: [] as Fwd[], background: false, noCommand: false,
  exitOnFail: false, gateway: false, ipv: '', configFile: '', controlMaster: '', controlPath: '', controlPersist: '', ctl: '', stdio: '',
  autossh: false, monitor: '0', style: 'short', options: '', more: [] as { flag: string; arg?: string }[], unknown: [] as string[], env: [] as string[],
});

const isLong = (v: V) => v.style === 'long';

function optText(key: string, value: string): string {
  const k = key.toLowerCase();
  const T: Record<string, string> = {
    stricthostkeychecking: value === 'no' ? 'Accept any host key without checking: anyone in the middle can impersonate the server.' : value === 'accept-new' ? 'Trust a server seen for the first time and remember its key; refuse a changed key.' : value === 'yes' ? 'Only connect to servers already in known_hosts.' : 'How to treat unknown or changed host keys.',
    userknownhostsfile: /^(\/dev\/null|NUL)$/i.test(value) ? 'Do not remember or check host keys at all (known_hosts is the empty file).' : 'Read and write host keys in this file instead of ~/.ssh/known_hosts.',
    serveraliveinterval: `Send a keepalive through the encrypted channel every ${value} seconds, so idle connections are not dropped by firewalls and dead ones are noticed.`,
    serveralivecountmax: `Give up after ${value} keepalives go unanswered.`,
    exitonforwardfailure: 'Exit if a port forward cannot be set up (for example the port is in use), instead of carrying on without it.',
    identitiesonly: 'Offer only the identity files given, not every key in the agent (avoids "Too many authentication failures").',
    controlmaster: `Connection sharing: ${value === 'auto' ? 'use a running master connection if there is one, else become the master' : value === 'yes' ? 'become the master connection' : value}.`,
    controlpath: 'Where the master connection\'s socket lives (%r user, %h host, %p port, %C a hash of them).',
    controlpersist: `Keep the master connection open in the background for ${value === 'yes' ? 'ever' : value} after the last session closes.`,
    proxycommand: 'Run this command to reach the server instead of connecting directly.',
    proxyjump: 'Connect through these jump hosts first.',
    addressfamily: 'Which IP version to use.',
    hostkeyalgorithms: 'Host key algorithms to accept, in order.',
    pubkeyacceptedalgorithms: 'Public key signature algorithms the client may use.',
    ciphers: 'Ciphers to offer.', macs: 'MAC algorithms to offer.', kexalgorithms: 'Key exchange algorithms to offer.',
    batchmode: 'Never ask for a password or passphrase (for scripts); fail instead.',
    connecttimeout: `Give up connecting after ${value} seconds.`,
    loglevel: 'How much ssh logs.', sendenv: 'Send these local environment variables to the server.', setenv: 'Set these environment variables on the server.',
    hostname: 'The real host name to connect to.', addkeystoagent: 'Add the key to the agent after it is first used.', usekeychain: 'macOS: keep the passphrase in the Keychain.',
    forwardagent: yes(value) ? 'Forward the SSH agent.' : 'Agent forwarding setting.', requesttty: 'Whether to ask for a terminal.', permitlocalcommand: 'Allow LocalCommand.',
  };
  return T[k] ?? DEPRECATED_OPTIONS[k] ?? `Set ${key} to ${value}.`;
}

function sshWarnings(v: V, os: Os, b: CmdBuilder) {
  if (v.strict === 'no') b.warn('danger', 'StrictHostKeyChecking=no accepts any host key: an attacker between you and the server can read everything, including your password. Use accept-new for first connections instead.');
  if (/^(\/dev\/null|NUL)$/i.test(v.knownHostsFile)) b.warn('danger', 'UserKnownHostsFile=/dev/null throws host keys away, so a changed (possibly fake) server is never noticed.');
  if (v.agent) b.warn('warn', v.jump ? 'Agent forwarding is not needed to hop through the jump host: -J already does that without exposing your agent. Forward the agent only if you run ssh or git on the target itself.' : 'Agent forwarding (-A): while you are connected, anyone with root on the server can use your loaded keys to log in elsewhere as you. Use it only on servers you trust, and prefer -J for hopping.');
  if (v.x11 === 'Y') b.warn('warn', 'Trusted X11 forwarding (-Y) lets programs on the server read your keystrokes and screen. Use -X unless a program needs -Y.');
  if (v.gateway) b.warn('warn', '-g lets other machines on your network use your forwarded ports.');
  for (const f of v.forwards as Fwd[]) {
    if (['*', '0.0.0.0', '::', ''].includes(f.bind) && f.bind !== '') b.warn('warn', `Forward ${forwardSpec(f)} listens on every network interface: anyone who can reach this ${f.kind === 'R' ? 'server' : 'computer'} can use the tunnel.`);
    if (f.kind === 'R' && f.bind && !['localhost', '127.0.0.1', '::1'].includes(f.bind)) b.warn('info', `The server only honours the bind address of -R ${forwardSpec(f)} if its sshd_config has GatewayPorts clientspecified (or yes).`);
    if ((f.kind === 'L' || f.kind === 'D') && Number(f.listen) > 0 && Number(f.listen) < 1024 && os !== 'windows') b.warn('warn', `Port ${f.listen} is below 1024: on Linux only root may listen there. Pick a port of 1024 or more.`);
    if (f.kind === 'R' && Number(f.listen) > 0 && Number(f.listen) < 1024) b.warn('warn', `Port ${f.listen} on the server is below 1024: only root may listen there.`);
  }
  if (v.background && !v.noCommand && !v.command && !v.stdio) b.warn('warn', '-f needs a remote command or -N; on its own ssh refuses to go to the background.');
  if (v.background && os === 'windows') b.warn('warn', 'OpenSSH on Windows does not support -f (going to the background). Run it in its own window: Start-Process ssh -ArgumentList \'...\' -WindowStyle Hidden.');
  if ((v.forwards as Fwd[]).length && !v.exitOnFail && (v.background || v.autossh)) b.warn('info', 'Add ExitOnForwardFailure=yes so a tunnel that cannot open its port exits instead of running without it.');
  if ((v.controlMaster || v.controlPath || v.ctl) && os === 'windows') b.warn('warn', 'Connection sharing (ControlMaster) is not supported by OpenSSH on Windows.');
  if (v.autossh && os === 'windows') b.warn('warn', 'autossh is not available on Windows. The extra snippet below restarts ssh in a loop instead.');
  if (v.verbose > 0) b.warn('info', 'Verbose output goes to the terminal (stderr). It shows which keys are tried and why a login fails, but no passwords.');
  if (v.agent && os === 'windows') b.warn('info', 'Agent forwarding on Windows needs the ssh-agent service running (see the ssh-agent task).');
  for (const o of lines(v.options)) {
    const [k, val = ''] = o.split(/[=\s]+/, 2);
    const dep = DEPRECATED_OPTIONS[k.toLowerCase()];
    if (dep) b.warn('warn', dep);
    if (/^(ciphers|macs|kexalgorithms|hostkeyalgorithms|pubkeyacceptedalgorithms|pubkeyacceptedkeytypes)$/i.test(k)) for (const a of weakIn(val)) b.warn(a.verdict === 'broken' ? 'danger' : 'warn', `${a.name}: ${a.note}`);
    if (/^forwardagent$/i.test(k) && yes(val)) b.warn('warn', 'ForwardAgent=yes: see the warning about agent forwarding.');
  }
  for (const m of v.more as { flag: string; arg?: string }[]) {
    if ((m.flag === '-c' || m.flag === '-m') && m.arg) for (const a of weakIn(m.arg)) b.warn(a.verdict === 'broken' ? 'danger' : 'warn', `${a.name}: ${a.note}`);
    if (m.flag === '-1') b.warn('danger', 'Protocol 1 is insecure and no longer exists in OpenSSH.');
  }
  if ((v.unknown as string[]).length) b.warn('warn', `Not recognised, kept as written: ${(v.unknown as string[]).join(' ')}`);
}

function jumpList(v: V) { return String(v.jump ?? '').split(',').map((x) => x.trim()).filter(Boolean); }

/** ProxyCommand form of a jump chain: ssh [-J first,...] [-p port] -W %h:%p last. */
export function proxyCommandOf(jump: string): string {
  const hops = jump.split(',').map((x) => x.trim()).filter(Boolean);
  const last = hops.pop() ?? '';
  const m = /^(.*):(\d+)$/.exec(last);
  return ['ssh', ...(hops.length ? ['-J', hops.join(',')] : []), ...(m ? ['-p', m[2]] : []), '-W', '%h:%p', m ? m[1] : last].join(' ');
}

/** Build the ssh (or autossh) command. */
export function buildSsh(v0: V, os: Os): Built {
  const v = { ...SSH_DEFAULTS(), ...v0 };
  const auto = !!v.autossh;
  const b = new CmdBuilder(os, auto ? 'autossh' : 'ssh', auto ? 'autossh: starts ssh and restarts it when the connection drops.' : 'The OpenSSH client.');
  const L = isLong(v);
  const o = (key: string, value: string, text = optText(key, value)) => b.add(['-o', `${key}=${value}`], text);
  if (auto) {
    b.add(['-M', v.monitor || '0'], v.monitor && v.monitor !== '0' ? `autossh checks the link by sending data around ports ${v.monitor} and ${Number(v.monitor) + 1}.` : 'Turn off autossh\'s own monitoring port and rely on ServerAliveInterval to detect a dead link (the recommended set-up).');
    if (v.background) b.add(['-f'], 'autossh goes to the background before starting ssh.');
  }
  if (v.ipv) L ? o('AddressFamily', v.ipv === '4' ? 'inet' : 'inet6', `Use IPv${v.ipv} only.`) : b.add([`-${v.ipv}`], SSH_FLAGS[v.ipv].text);
  if (v.verbose > 0) b.add([`-${'v'.repeat(Math.min(3, v.verbose))}`], SSH_FLAGS.v.text);
  if (v.quiet) L ? o('LogLevel', 'QUIET', SSH_FLAGS.q.text) : b.add(['-q'], SSH_FLAGS.q.text);
  if (v.compression) L ? o('Compression', 'yes', SSH_FLAGS.C.text) : b.add(['-C'], SSH_FLAGS.C.text);
  if (v.agent) L ? o('ForwardAgent', 'yes', SSH_FLAGS.A.text) : b.add(['-A'], SSH_FLAGS.A.text);
  if (v.x11 === 'X') L ? o('ForwardX11', 'yes', SSH_FLAGS.X.text) : b.add(['-X'], SSH_FLAGS.X.text);
  if (v.x11 === 'Y') L ? (o('ForwardX11', 'yes', SSH_FLAGS.X.text), o('ForwardX11Trusted', 'yes', SSH_FLAGS.Y.text)) : b.add(['-Y'], SSH_FLAGS.Y.text);
  if (v.tty === 't') L ? o('RequestTTY', 'yes', SSH_FLAGS.t.text) : b.add(['-t'], 'Allocate a terminal on the server, so interactive programs (sudo, top, vim) work when a command is given.');
  if (v.tty === 'tt') L ? o('RequestTTY', 'force', SSH_FLAGS.t.text) : b.add(['-tt'], 'Force a terminal even when this side has none (scripts, cron).');
  if (v.tty === 'T') L ? o('RequestTTY', 'no', SSH_FLAGS.T.text) : b.add(['-T'], SSH_FLAGS.T.text);
  if (v.background && !auto) L ? o('ForkAfterAuthentication', 'yes', SSH_FLAGS.f.text) : b.add(['-f'], SSH_FLAGS.f.text);
  if (v.noCommand) L ? o('SessionType', 'none', SSH_FLAGS.N.text) : b.add(['-N'], SSH_FLAGS.N.text);
  if (v.gateway) L ? o('GatewayPorts', 'yes', SSH_FLAGS.g.text) : b.add(['-g'], SSH_FLAGS.g.text);
  if (v.configFile) b.add(['-F', localPath(v.configFile, os)], SSH_FLAGS.F.text);
  for (const id of lines(v.identity)) L ? o('IdentityFile', localPath(id, os), SSH_FLAGS.i.text) : b.add(['-i', localPath(id, os)], `${SSH_FLAGS.i.text} (${id})`);
  if (v.identitiesOnly) o('IdentitiesOnly', 'yes');
  const hops = jumpList(v);
  if (hops.length) {
    if (v.jumpStyle === 'proxycommand') o('ProxyCommand', proxyCommandOf(hops.join(',')), `Reach the server through ${hops.join(' then ')} with ssh -W (the older equivalent of -J, for OpenSSH before 7.3).`);
    else L ? o('ProxyJump', hops.join(','), `Connect through ${hops.join(' then ')} first.`) : b.add(['-J', hops.join(',')], `Jump host${hops.length > 1 ? 's' : ''}: connect through ${hops.join(' then ')} first; the connection to the server is end-to-end encrypted through ${hops.length > 1 ? 'them' : 'it'}.`);
  }
  if (num(v.port)) L ? o('Port', num(v.port), SSH_FLAGS.p.text) : b.add(['-p', num(v.port)], `${SSH_FLAGS.p.text} (${num(v.port)}; the default is 22).`);
  for (const f of v.forwards as Fwd[]) {
    const key = f.kind === 'L' ? 'LocalForward' : f.kind === 'R' ? 'RemoteForward' : 'DynamicForward';
    L ? o(key, forwardSpec(f, true), forwardText(f)) : b.add([`-${f.kind}`, forwardSpec(f)], forwardText(f));
  }
  if (v.exitOnFail) o('ExitOnForwardFailure', 'yes');
  if (num(v.keepalive)) o('ServerAliveInterval', num(v.keepalive));
  if (num(v.keepaliveMax)) o('ServerAliveCountMax', num(v.keepaliveMax));
  if (v.strict) o('StrictHostKeyChecking', v.strict);
  if (v.knownHostsFile) o('UserKnownHostsFile', localPath(v.knownHostsFile, os));
  if (v.controlMaster) (v.controlMaster === 'yes' && !L) ? b.add(['-M'], SSH_FLAGS.M.text) : o('ControlMaster', v.controlMaster);
  if (v.controlPath) L ? o('ControlPath', v.controlPath) : b.add(['-S', v.controlPath], SSH_FLAGS.S.text);
  if (v.controlPersist) o('ControlPersist', v.controlPersist);
  if (v.ctl) b.add(['-O', v.ctl], `${SSH_FLAGS.O.text} Here: ${v.ctl}.`);
  if (v.stdio) b.add(['-W', v.stdio], `${SSH_FLAGS.W.text} Target: ${v.stdio}.`);
  for (const line of lines(v.options)) { const m = /^([^=\s]+)[=\s]+(.*)$/.exec(line); if (m) o(m[1], m[2]); else b.add(['-o', line], 'Configuration option.'); }
  for (const m of v.more as { flag: string; arg?: string }[]) b.add(m.arg !== undefined ? [m.flag, m.arg] : [m.flag], SSH_FLAGS[m.flag.slice(1)]?.text ?? 'Option.');
  if ((v.unknown as string[]).length) b.parts.push({ words: v.unknown, text: 'Not recognised: passed to ssh as written.' });
  b.add([dest(v.user, v.host)], `Log in${v.user ? ` as ${v.user}` : ''} to ${v.host || 'the server'}.`);
  if (v.command) b.add([v.command], `Run this command on the server instead of opening a shell. ${os === 'windows' ? 'In PowerShell it is in single quotes, so $ and quotes reach the server unchanged.' : 'It is quoted so the server\'s shell, not yours, interprets it.'}`);
  sshWarnings(v, os, b);
  if (!v.host) b.warn('info', 'Enter the server (host) to connect to.');

  const target = v.host || 'server';
  const fwds = v.forwards as Fwd[];
  const tunnel = fwds.length || v.stdio ? { hops: ['Your computer', ...hops.map((h) => splitDest(h.replace(/:(\d+)$/, '')).host || h), target], forwards: fwds, target } : undefined;
  for (const f of fwds) {
    const svc = SERVICE[f.port] ? ` (${SERVICE[f.port]})` : '';
    const seenFrom = f.host === 'localhost' || f.host === '127.0.0.1' ? `${target} itself` : `${f.host}, as seen from ${target}`;
    if (f.kind === 'L') b.plain.push(`Open ${WEB_PORTS.has(f.port) || WEB_PORTS.has(f.listen) ? `http://localhost:${f.listen}` : `localhost:${f.listen}`} on this computer to reach port ${f.port}${svc} on ${seenFrom}${hops.length ? `, via ${hops.join(' and ')}` : ''}.`);
    else if (f.kind === 'R') b.plain.push(f.host ? `Programs on ${target} can connect to localhost:${f.listen} there to reach ${f.host === 'localhost' ? 'this computer' : f.host}:${f.port}${svc}${f.host === 'localhost' ? '' : ' (as seen from this computer)'}.` : `Programs on ${target} can use localhost:${f.listen} as a SOCKS proxy that leaves from this computer.`);
    else b.plain.push(`Set your browser or app to use the SOCKS5 proxy localhost:${f.listen}: its traffic then leaves from ${target}.`);
  }
  if (fwds.length && !v.background && !v.autossh) b.plain.push(v.noCommand ? 'The tunnel stays open while ssh runs; press Ctrl+C to close it.' : 'The tunnel stays open while the session is open.');
  if (v.stdio) b.plain.push(`ssh connects to ${target} and joins its stdin/stdout to ${v.stdio}. Use it as a ProxyCommand for another ssh.`);

  if (auto && os === 'windows' && !v._inner) {
    const inner = buildSsh({ ...v, autossh: false, background: false }, os).command;
    b.extras.push({ title: 'Windows: restart in a loop (no autossh)', code: `while ($true) { ${inner}; Start-Sleep -Seconds 5 }` });
  }
  if (auto && os !== 'windows' && !v._inner) b.extras.push({ title: 'As a systemd service (Linux)', code: `[Unit]\nDescription=SSH tunnel to ${target}\nAfter=network-online.target\n\n[Service]\nEnvironment=AUTOSSH_GATETIME=0\nExecStart=/usr/bin/${buildSsh({ ...v, background: false, _inner: true }, 'linux').command}\nRestart=always\nRestartSec=5\n\n[Install]\nWantedBy=multi-user.target` });
  const env = (v.env as string[]).length && os !== 'windows' ? `${(v.env as string[]).join(' ')} ` : '';
  const built = b.done(tunnel, env);
  if (env) built.explain.unshift({ token: env.trim(), text: 'Environment variables set for this command only.' });
  return built;
}

/** Map one -o option into the model. Returns false when it is not one of the modelled options. */
function applyOption(v: V, raw: string, explain: Explain[], hits: { long: number }): void {
  const m = /^\s*([A-Za-z][\w]*)\s*(?:=\s*|\s+)(.*)$/s.exec(raw);
  if (!m) { v.options = [...lines(v.options), raw].join('\n'); return; }
  const key = m[1], k = key.toLowerCase();
  const val = m[2].trim().replace(/^"(.*)"$/s, '$1');
  explain.push({ token: `-o ${raw}`, text: optText(key, val) });
  const keep = () => { v.options = [...lines(v.options), `${key}=${val}`].join('\n'); };
  const L = () => { hits.long++; };
  switch (k) {
    case 'port': if (/^\d+$/.test(val)) { v.port = val; L(); } else keep(); return;
    case 'user': v.user = val; return;
    case 'identityfile': v.identity = [...lines(v.identity), homePath(val)].join('\n'); L(); return;
    case 'identitiesonly': if (yes(val)) v.identitiesOnly = true; else keep(); return;
    case 'proxyjump': v.jump = val; v.jumpStyle = 'J'; L(); return;
    case 'proxycommand': {
      const inner = parseSshWords(tokenize(val).map((w) => w.text));
      if (inner && /^%h:%p$/.test(inner.v.stdio) && inner.v.host) {
        const hop = `${dest(inner.v.user, inner.v.host)}${inner.v.port ? `:${inner.v.port}` : ''}`;
        v.jump = inner.v.jump ? `${inner.v.jump},${hop}` : hop; v.jumpStyle = 'proxycommand';
      } else keep();
      return;
    }
    case 'forwardagent': if (yes(val)) { v.agent = true; L(); } else keep(); return;
    case 'compression': if (yes(val)) { v.compression = true; L(); } else keep(); return;
    case 'forwardx11': if (yes(val)) { if (v.x11 !== 'Y') v.x11 = 'X'; L(); } else keep(); return;
    case 'forwardx11trusted': if (yes(val)) { v.x11 = 'Y'; } else keep(); return;
    case 'requesttty': { const t = ({ yes: 't', force: 'tt', no: 'T' } as Record<string, string>)[val.toLowerCase()]; if (t) { v.tty = t; L(); } else keep(); return; }
    case 'forkafterauthentication': if (yes(val)) { v.background = true; L(); } else keep(); return;
    case 'sessiontype': if (val.toLowerCase() === 'none') { v.noCommand = true; L(); } else keep(); return;
    case 'gatewayports': if (yes(val)) { v.gateway = true; L(); } else keep(); return;
    case 'localforward': case 'remoteforward': case 'dynamicforward': {
      const f = parseForward(k === 'localforward' ? 'L' : k === 'remoteforward' ? 'R' : 'D', val);
      if (f) { v.forwards = [...v.forwards, f]; L(); } else keep();
      return;
    }
    case 'exitonforwardfailure': if (yes(val)) v.exitOnFail = true; else keep(); return;
    case 'serveraliveinterval': if (/^\d+$/.test(val)) v.keepalive = val; else keep(); return;
    case 'serveralivecountmax': if (/^\d+$/.test(val)) v.keepaliveMax = val; else keep(); return;
    case 'stricthostkeychecking': v.strict = ({ yes: 'yes', no: 'no', off: 'no', 'accept-new': 'accept-new', ask: 'ask' } as Record<string, string>)[val.toLowerCase()] ?? val; return;
    case 'userknownhostsfile': v.knownHostsFile = homePath(val); return;
    case 'controlmaster': v.controlMaster = val.toLowerCase(); return;
    case 'controlpath': v.controlPath = val; L(); return;
    case 'controlpersist': v.controlPersist = val; return;
    case 'addressfamily': if (val === 'inet' || val === 'inet6') { v.ipv = val === 'inet' ? '4' : '6'; L(); } else keep(); return;
    case 'loglevel': if (val.toUpperCase() === 'QUIET') { v.quiet = true; L(); } else keep(); return;
    default: keep();
  }
}

export interface Parsed { v: V; explain: Explain[]; warnings: Warn[] }

/** Parse the words after `ssh` (or of a whole `ssh ...` line when the first word is ssh). */
export function parseSshWords(words: string[]): Parsed | null {
  const v = SSH_DEFAULTS();
  const explain: Explain[] = [];
  const warnings: Warn[] = [];
  let w = [...words];
  while (w.length && /^[A-Z_][A-Z0-9_]*=/.test(w[0])) { v.env.push(w[0]); explain.push({ token: w[0], text: 'Environment variable for this command.' }); w.shift(); }
  const prog = (w[0] ?? '').replace(/\.exe$/i, '').split(/[\\/]/).pop()!.toLowerCase();
  if (prog === 'ssh' || prog === 'autossh') {
    w.shift();
    explain.push({ token: words[v.env.length], text: prog === 'autossh' ? 'autossh: starts ssh and restarts it when the connection drops.' : 'The OpenSSH client.' });
  }
  if (prog === 'autossh') {
    v.autossh = true;
    // autossh's own options come first: -M port, -f, -V.
    while (w.length && /^-[MfV]/.test(w[0])) {
      const f = w.shift()!;
      if (f.startsWith('-M')) { v.monitor = f.length > 2 ? f.slice(2) : (w.shift() ?? '0'); explain.push({ token: `-M ${v.monitor}`, text: v.monitor === '0' ? 'No autossh monitoring port: rely on ServerAliveInterval.' : `autossh monitoring port ${v.monitor}.` }); }
      else if (f === '-f') { v.background = true; explain.push({ token: '-f', text: 'autossh goes to the background.' }); }
      else explain.push({ token: f, text: 'Print the autossh version.' });
    }
  }
  const hits = { long: 0, short: 0 };
  const { flags, positionals } = getopt(w, SSH_FLAGS, { restartAfterFirst: true });
  for (const f of flags) {
    const c = f.flag.slice(1);
    if (!f.known) { v.unknown.push(f.flag); explain.push({ token: f.flag, text: 'Unknown ssh option: ssh will refuse it ("illegal option").', unknown: true }); continue; }
    const text = SSH_FLAGS[c]?.text ?? '';
    const tok = f.arg !== undefined ? `${f.flag} ${f.arg}` : f.flag;
    if (c !== 'o') explain.push({ token: tok, text: c === 'L' || c === 'R' || c === 'D' ? (parseForward(c, f.arg ?? '') ? forwardText(parseForward(c, f.arg ?? '')!) : `${text} (not understood: ${f.arg})`) : text });
    const S = () => { hits.short++; };
    switch (c) {
      case '4': case '6': v.ipv = c; S(); break;
      case 'A': v.agent = true; S(); break;
      case 'C': v.compression = true; S(); break;
      case 'f': if (!v.autossh) v.background = true; else v.more.push({ flag: '-f' }); S(); break;
      case 'g': v.gateway = true; S(); break;
      case 'N': v.noCommand = true; S(); break;
      case 'q': v.quiet = true; S(); break;
      case 't': v.tty = v.tty === 't' ? 'tt' : 't'; S(); break;
      case 'T': v.tty = 'T'; S(); break;
      case 'v': v.verbose = Math.min(3, v.verbose + 1); break;
      case 'X': if (v.x11 !== 'Y') v.x11 = 'X'; S(); break;
      case 'Y': v.x11 = 'Y'; S(); break;
      case 'M': v.controlMaster = v.controlMaster === 'yes' ? 'ask' : 'yes'; S(); break;
      case 'i': v.identity = [...lines(v.identity), homePath(f.arg ?? '')].join('\n'); S(); break;
      case 'l': v.user = f.arg ?? ''; break;
      case 'p': if (/^\d+$/.test(f.arg ?? '')) { v.port = f.arg; S(); } else v.more.push({ flag: '-p', arg: f.arg }); break;
      case 'J': v.jump = f.arg ?? ''; v.jumpStyle = 'J'; S(); break;
      case 'F': v.configFile = homePath(f.arg ?? ''); break;
      case 'L': case 'R': case 'D': { const fw = parseForward(c, f.arg ?? ''); if (fw) { v.forwards.push(fw); S(); } else v.more.push({ flag: f.flag, arg: f.arg }); break; }
      case 'o': applyOption(v, f.arg ?? '', explain, hits); break;
      case 'S': v.controlPath = f.arg ?? ''; S(); break;
      case 'O': v.ctl = f.arg ?? ''; break;
      case 'W': v.stdio = f.arg ?? ''; break;
      default: v.more.push(f.arg !== undefined ? { flag: f.flag, arg: f.arg } : { flag: f.flag });
    }
  }
  if (positionals.length) {
    const d = splitDest(positionals[0]);
    if (!v.user || d.user) v.user = d.user || v.user;
    v.host = d.host;
    if (d.port) v.port = d.port;
    explain.push({ token: positionals[0], text: `The server${v.user ? ` and user (${v.user})` : ''}.` });
    if (positionals.length > 1) {
      v.command = positionals.slice(1).join(' ');
      explain.push({ token: positionals.slice(1).join(' '), text: v.more.some((m: { flag: string }) => m.flag === '-s') ?'The subsystem to run.' : 'The command to run on the server. ssh joins the words with spaces and the server\'s shell runs them.' });
    }
  }
  v.style = hits.long > hits.short ? 'long' : 'short';
  return { v, explain, warnings };
}

export const SSH_TASK_OF = (v: V): string =>
  v.ctl || v.controlMaster || v.controlPersist ? 'ssh-multiplex' : v.stdio ? 'ssh-stdio' : (v.forwards as Fwd[]).length || v.autossh ? 'ssh-tunnel' : 'ssh-connect';
