/**
 * Key and host commands: ssh-keygen (generate, passphrase, comment, fingerprint, convert, sign
 * certificates, known_hosts), ssh-copy-id (and its manual equivalent), ssh-agent / ssh-add and ssh-keyscan.
 */
import { CmdBuilder, dest, getopt, lines, num, type Built, type Explain, type FlagSpec, type V, type Warn } from './_cmdCore';
import { homePath, localPath, type Os } from './_shell';
import { khName } from './_hostfiles';

// ---------------------------------------------------------------- ssh-keygen

export const KEYGEN_FLAGS: Record<string, FlagSpec> = {
  A: { text: 'Create any missing host keys (as sshd needs them).' }, a: { arg: true, text: 'KDF rounds protecting the private key (more is slower to brute-force; default 16).' },
  B: { text: 'Show the bubblebabble digest.' }, b: { arg: true, text: 'Key size in bits.' }, C: { arg: true, text: 'Comment stored in the key (usually you@machine).' },
  c: { text: 'Change the comment of a key.' }, D: { arg: true, text: 'Export public keys from a PKCS#11 library.' }, E: { arg: true, text: 'Fingerprint hash: sha256 (default) or md5.' },
  e: { text: 'Export a key to another format (RFC 4716 by default).' }, F: { arg: true, text: 'Find this host in known_hosts.' }, f: { arg: true, text: 'The key file (or known_hosts file).' },
  g: { text: 'Generic DNS format for -r.' }, H: { text: 'Hash the host names in known_hosts.' }, h: { text: 'Sign a host certificate (instead of a user certificate).' },
  I: { arg: true, text: 'Certificate identity (key ID), logged by the server when it is used.' }, i: { text: 'Import a key from another format.' },
  K: { text: 'Download keys from a FIDO security key.' }, k: { text: 'Make a key revocation list (KRL).' }, L: { text: 'Print the contents of a certificate.' },
  l: { text: 'Show the fingerprint of a key.' }, M: { arg: true, text: 'Moduli generation.' }, m: { arg: true, text: 'Key format for -e, -i, or new keys: PEM, PKCS8 or RFC4716.' },
  N: { arg: true, text: 'New passphrase ("" for none).' }, n: { arg: true, text: 'Principals (user or host names) the certificate is valid for, comma-separated.' },
  O: { arg: true, text: 'A certificate or key option (such as no-port-forwarding, force-command=..., source-address=..., or verify-required).' },
  P: { arg: true, text: 'Old passphrase.' }, p: { text: 'Change the passphrase of a key.' }, Q: { text: 'Test whether keys are revoked in a KRL.' }, q: { text: 'Quiet.' },
  R: { arg: true, text: 'Remove all keys of this host from known_hosts.' }, r: { arg: true, text: 'Print the SSHFP DNS record for this host.' },
  s: { arg: true, text: 'Sign a public key with this CA key, making a certificate.' }, t: { arg: true, text: 'Key type: ed25519, rsa, ecdsa, ed25519-sk, ecdsa-sk (or dsa, which is obsolete).' },
  U: { text: 'The CA key is in ssh-agent.' }, u: { text: 'Update a KRL.' }, V: { arg: true, text: 'Validity interval of the certificate, such as +52w or 20250101:20251231.' },
  v: { text: 'Verbose (with -l: also draw the randomart picture).' }, w: { arg: true, text: 'FIDO middleware library.' }, Y: { arg: true, text: 'Signature operation (sign, verify, find-principals...).' },
  y: { text: 'Print the public key of a private key file.' }, Z: { arg: true, text: 'Cipher for the private key file.' }, z: { arg: true, text: 'Serial number of the certificate.' },
};

export const KEYGEN_DEFAULTS = (): V => ({
  action: 'generate', type: 'ed25519', bits: '', comment: '', file: '~/.ssh/id_ed25519', newPass: '', oldPass: '', rounds: '', format: '', hashAlg: '', visual: false,
  caFile: '~/.ssh/ca', certId: '', principals: '', validity: '+52w', hostCert: false, serial: '', certOptions: '', pubFiles: '', host: '', port: '', quiet: false, newPassEmpty: false,
  more: [] as { flag: string; arg?: string }[], unknown: [] as string[],
});

const ACTION_FLAG: Record<string, string> = { s: 'sign', R: 'remove-host', F: 'find-host', H: 'hash-hosts', l: 'fingerprint', p: 'passphrase', c: 'comment', y: 'public', e: 'export', i: 'import', L: 'show-cert' };

export function buildKeygen(v0: V, os: Os): Built {
  const v = { ...KEYGEN_DEFAULTS(), ...v0 };
  const b = new CmdBuilder(os, 'ssh-keygen', 'OpenSSH\'s key tool.');
  const file = localPath(v.file, os);
  const pass = (flag: string, value: string, text: string) => {
    b.add([flag, os === 'windows' && value === '' ? '""' : value], text);
    if (value) b.warn('warn', `The passphrase on the command line ends up in your shell history and in the process list. Leave ${flag} out to be asked for it instead.`);
  };
  const khFile = () => { if (v.file && v.file !== '~/.ssh/known_hosts') b.add(['-f', file], `The known_hosts file (${v.file}).`); };
  switch (v.action) {
    case 'generate': {
      b.add(['-t', v.type], `${KEYGEN_FLAGS.t.text} Here ${v.type}${v.type === 'ed25519' ? ' (recommended)' : ''}.`);
      if (num(v.bits)) b.add(['-b', num(v.bits)], `${num(v.bits)}-bit key.`);
      if (num(v.rounds)) b.add(['-a', num(v.rounds)], KEYGEN_FLAGS.a.text);
      if (v.format) b.add(['-m', v.format], `Save the private key in ${v.format} format instead of OpenSSH's own.`);
      if (v.comment) b.add(['-C', v.comment], KEYGEN_FLAGS.C.text);
      b.add(['-f', file], `Save the private key as ${v.file} and the public key as ${v.file}.pub.`);
      if (v.newPass !== '' || v.newPassEmpty) pass('-N', v.newPass, v.newPass ? KEYGEN_FLAGS.N.text : 'No passphrase: the key works without one (fine for automation, risky on a laptop).');
      if (v.quiet) b.add(['-q'], KEYGEN_FLAGS.q.text);
      if (v.type === 'dsa') b.warn('danger', 'DSA keys are obsolete and refused by current OpenSSH. Use ed25519.');
      if (v.type === 'rsa' && num(v.bits) && Number(v.bits) < 3072) b.warn('warn', `RSA ${v.bits} bits is below the 3072 now recommended.`);
      if (v.type === 'ecdsa' && num(v.bits) && !['256', '384', '521'].includes(num(v.bits))) b.warn('warn', 'ECDSA keys are 256, 384 or 521 bits.');
      if (/-sk$/.test(v.type)) b.warn('info', 'A -sk key lives on a FIDO2 security key (YubiKey and similar): plug it in and touch it when asked. Add -O resident to store it on the key.');
      b.plain.push(`Creates ${v.file} (keep it private) and ${v.file}.pub (copy this one to servers, for example with ssh-copy-id).`);
      break;
    }
    case 'passphrase':
      b.add(['-p'], KEYGEN_FLAGS.p.text);
      b.add(['-f', file], `The key file (${v.file}).`);
      if (v.oldPass) pass('-P', v.oldPass, KEYGEN_FLAGS.P.text);
      if (v.newPass || v.newPassEmpty) pass('-N', v.newPass, v.newPass ? KEYGEN_FLAGS.N.text : 'Remove the passphrase.');
      if (num(v.rounds)) b.add(['-a', num(v.rounds)], KEYGEN_FLAGS.a.text);
      b.plain.push('The key stays the same (same fingerprint, no need to update servers); only its protection changes. Old-format keys are rewritten in the OpenSSH format.');
      break;
    case 'comment':
      b.add(['-c'], KEYGEN_FLAGS.c.text);
      b.add(['-C', v.comment], 'The new comment.');
      b.add(['-f', file], `The key file (${v.file}).`);
      break;
    case 'fingerprint':
      b.add([v.visual ? '-lv' : '-l'], v.visual ? 'Show the fingerprint and the randomart picture.' : KEYGEN_FLAGS.l.text);
      if (v.hashAlg) b.add(['-E', v.hashAlg], `${v.hashAlg === 'md5' ? 'MD5 (the old colon-separated form some tools still show)' : 'SHA-256'} fingerprint.`);
      b.add(['-f', file], 'The key file (a public key, private key or known_hosts file; - reads stdin).');
      break;
    case 'public':
      b.add(['-y'], KEYGEN_FLAGS.y.text);
      b.add(['-f', file], 'The private key file.');
      b.extras.push({ title: 'Save it as the .pub file', code: `ssh-keygen -y -f ${file} > ${file}.pub` });
      break;
    case 'export': case 'import':
      b.add([v.action === 'export' ? '-e' : '-i'], KEYGEN_FLAGS[v.action === 'export' ? 'e' : 'i'].text);
      if (v.format) b.add(['-m', v.format], `Format: ${v.format}.`);
      b.add(['-f', file], 'The key file.');
      b.plain.push(v.action === 'export' ? 'Prints the converted key. The Key Converter tool on this page does the same on this device, including .ppk.' : 'Prints the key in OpenSSH format.');
      break;
    case 'sign': {
      b.add(['-s', localPath(v.caFile, os)], `${KEYGEN_FLAGS.s.text} (${v.caFile}).`);
      b.add(['-I', v.certId || 'cert-id'], KEYGEN_FLAGS.I.text);
      if (v.hostCert) b.add(['-h'], KEYGEN_FLAGS.h.text);
      if (v.principals) b.add(['-n', v.principals], `${KEYGEN_FLAGS.n.text} Here: ${v.principals}.`);
      if (v.validity) b.add(['-V', v.validity], `${KEYGEN_FLAGS.V.text} Here: ${v.validity}.`);
      if (num(v.serial)) b.add(['-z', num(v.serial)], KEYGEN_FLAGS.z.text);
      for (const o of lines(v.certOptions)) b.add(['-O', o], `Certificate option: ${o}.`);
      const pubs = lines(v.pubFiles);
      (pubs.length ? pubs : ['~/.ssh/id_ed25519.pub']).forEach((p) => b.add([localPath(p, os)], `The public key to sign; the certificate is written next to it as ${p.replace(/\.pub$/, '')}-cert.pub.`));
      if (!v.principals) b.warn('danger', 'No principals (-n): the certificate is valid for every user or host name the server accepts. Always list them.');
      if (!v.validity || /forever|always/i.test(v.validity)) b.warn('warn', 'No validity limit: the certificate never expires. Give -V, such as +52w.');
      b.plain.push(v.hostCert ? 'Clients trust it with a line "@cert-authority *.example.com <CA public key>" in known_hosts; the server sets HostCertificate in sshd_config.' : 'The server trusts it with TrustedUserCAKeys /etc/ssh/ca.pub in sshd_config. Check it with ssh-keygen -L -f <file>-cert.pub.');
      break;
    }
    case 'show-cert':
      b.add(['-L'], KEYGEN_FLAGS.L.text);
      b.add(['-f', file], 'The certificate file (…-cert.pub).');
      break;
    case 'remove-host': case 'find-host': {
      const name = khName(v.host || 'host', Number(v.port) || 22);
      b.add([v.action === 'remove-host' ? '-R' : '-F', name], v.action === 'remove-host' ? `Remove every key of ${name} from known_hosts (hashed lines too). The old file is kept as known_hosts.old.` : `Show the known_hosts lines for ${name}.`);
      khFile();
      if (v.action === 'remove-host') b.plain.push('The next ssh to this host shows its key fingerprint and asks again. Check the fingerprint with the server\'s owner before you accept: a changed key can mean an attack.');
      break;
    }
    case 'hash-hosts':
      b.add(['-H'], 'Replace host names in known_hosts with hashes, so the file does not reveal which servers you use. The old file is kept as known_hosts.old.');
      khFile();
      break;
  }
  if (v.quiet && v.action !== 'generate') b.add(['-q'], KEYGEN_FLAGS.q.text);
  if (v.visual && v.action !== 'fingerprint') b.add(['-v'], KEYGEN_FLAGS.v.text);
  for (const m of v.more as { flag: string; arg?: string }[]) b.add(m.arg !== undefined ? [m.flag, m.arg] : [m.flag], KEYGEN_FLAGS[m.flag.slice(1)]?.text ?? 'Option.');
  if ((v.unknown as string[]).length) b.parts.push({ words: v.unknown, text: 'Not recognised: passed as written.' });
  return b.done();
}

export function parseKeygenWords(words: string[]): { v: V; explain: Explain[]; warnings: Warn[] } {
  const v = KEYGEN_DEFAULTS();
  Object.assign(v, { file: '', type: '', validity: '', caFile: '' });
  const explain: Explain[] = [{ token: words[0], text: 'OpenSSH\'s key tool.' }];
  const { flags, positionals } = getopt(words.slice(1), KEYGEN_FLAGS, { permute: true });
  for (const f of flags) {
    const c = f.flag.slice(1);
    if (!f.known) { v.unknown.push(f.flag); explain.push({ token: f.flag, text: 'Unknown ssh-keygen option.', unknown: true }); continue; }
    explain.push({ token: f.arg !== undefined ? `${f.flag} ${f.arg}` : f.flag, text: KEYGEN_FLAGS[c].text });
    if (ACTION_FLAG[c]) {
      v.action = ACTION_FLAG[c];
      if (c === 'R' || c === 'F') { const m = /^\[(.*)\]:(\d+)$/.exec(f.arg ?? ''); v.host = m ? m[1] : f.arg; v.port = m ? m[2] : ''; }
      if (c === 's') v.caFile = homePath(f.arg ?? '');
      continue;
    }
    switch (c) {
      case 't': v.type = f.arg; break;
      case 'b': v.bits = f.arg; break;
      case 'C': v.comment = f.arg; break;
      case 'f': v.file = homePath(f.arg ?? ''); break;
      case 'N': v.newPass = f.arg === '""' ? '' : f.arg; if (!v.newPass) v.newPassEmpty = true; break;
      case 'P': v.oldPass = f.arg; break;
      case 'a': v.rounds = f.arg; break;
      case 'm': v.format = f.arg; break;
      case 'E': v.hashAlg = f.arg; break;
      case 'v': v.visual = true; break;
      case 'I': v.certId = f.arg; break;
      case 'n': v.principals = f.arg; break;
      case 'V': v.validity = f.arg; break;
      case 'h': v.hostCert = true; break;
      case 'z': v.serial = f.arg; break;
      case 'O': v.certOptions = [...lines(v.certOptions), f.arg].join('\n'); break;
      case 'q': v.quiet = true; break;
      default: v.more.push(f.arg !== undefined ? { flag: f.flag, arg: f.arg } : { flag: f.flag });
    }
  }
  if (v.action === 'sign') { v.pubFiles = positionals.map(homePath).join('\n'); positionals.forEach((p) => explain.push({ token: p, text: 'Public key to sign.' })); }
  else positionals.forEach((p) => { v.unknown.push(p); explain.push({ token: p, text: 'Unexpected argument.', unknown: true }); });
  if (v.action === 'generate' && !v.type) v.type = 'rsa';
  if (v.action === 'fingerprint' && v.more.some((m: { flag: string }) => m.flag === '-v')) v.visual = true;
  return { v, explain, warnings: v.action === 'generate' && !flags.some((f) => f.flag === '-t') ? [{ level: 'info', text: 'No -t: older ssh-keygen versions make an RSA key, OpenSSH 9.5 and later an Ed25519 key.' }] : [] };
}

export const KEYGEN_TASK_OF = (v: V) => (v.action === 'sign' || v.action === 'show-cert' ? 'ssh-cert' : ['remove-host', 'find-host', 'hash-hosts'].includes(v.action) ? 'known-hosts-cmd' : 'ssh-keygen');

// ---------------------------------------------------------------- ssh-copy-id

export const COPYID_FLAGS: Record<string, FlagSpec> = {
  i: { arg: true, text: 'The public key to install (default: the newest ~/.ssh/id_*.pub).' }, p: { arg: true, text: 'Port of the SSH server.' },
  o: { arg: true, text: 'ssh option.' }, f: { text: 'Force: install even if the key seems to be there already.' }, n: { text: 'Dry run: show which keys would be installed.' },
  s: { text: 'Use sftp (for servers that allow only sftp).' }, t: { arg: true, text: 'Path of authorized_keys on the server.' }, x: { text: 'Debug output.' },
  F: { arg: true, text: 'ssh configuration file.' }, h: { text: 'Help.' },
};
export const COPYID_DEFAULTS = (): V => ({ user: '', host: '', port: '', identity: '~/.ssh/id_ed25519.pub', force: false, dryRun: false, jump: '', options: '', more: [] as { flag: string; arg?: string }[], unknown: [] as string[] });

export function buildCopyId(v0: V, os: Os): Built {
  const v = { ...COPYID_DEFAULTS(), ...v0 };
  const pub = v.identity || '~/.ssh/id_ed25519.pub';
  const manual = (o: Os) => {
    const sshArgs = [...(num(v.port) ? ['-p', num(v.port)] : []), ...(v.jump ? ['-J', v.jump] : []), dest(v.user, v.host)].join(' ');
    const remote = '"umask 077; mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys"';
    return o === 'windows' ? `Get-Content ${localPath(pub, 'windows').includes(' ') ? `"${localPath(pub, 'windows')}"` : localPath(pub, 'windows')} | ssh ${sshArgs} ${remote}` : `cat ${pub} | ssh ${sshArgs} ${remote}`;
  };
  if (os === 'windows') {
    const b = new CmdBuilder(os, 'Get-Content', 'Windows has no ssh-copy-id: read the public key...');
    b.add([localPath(pub, os)], 'The public key file.');
    b.parts.push({ words: ['|'], text: '...and pipe it to ssh...' });
    b.add(['ssh', ...(num(v.port) ? ['-p', num(v.port)] : []), ...(v.jump ? ['-J', v.jump] : []), dest(v.user, v.host)], 'Log in to the server once (with a password).');
    b.add(['umask 077; mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys'], 'On the server: create ~/.ssh with private permissions and append the key to authorized_keys.');
    const out = b.done();
    out.command = manual('windows');
    out.warnings.push({ level: 'info', text: 'This appends the key even if it is there already; check ~/.ssh/authorized_keys for duplicates (the authorized_keys editor finds them).' });
    out.plain.push('After this, ssh logs in with the key instead of a password.');
    return out;
  }
  const b = new CmdBuilder(os, 'ssh-copy-id', 'Install your public key in the server\'s ~/.ssh/authorized_keys.');
  if (v.identity) b.add(['-i', localPath(pub, os)], `${COPYID_FLAGS.i.text} Here ${pub}.`);
  if (num(v.port)) b.add(['-p', num(v.port)], COPYID_FLAGS.p.text);
  if (v.jump) b.add(['-o', `ProxyJump=${v.jump}`], `Connect through ${v.jump}.`);
  for (const o of lines(v.options)) b.add(['-o', o], `ssh option ${o}.`);
  if (v.force) b.add(['-f'], COPYID_FLAGS.f.text);
  if (v.dryRun) b.add(['-n'], COPYID_FLAGS.n.text);
  for (const m of v.more as { flag: string; arg?: string }[]) b.add(m.arg !== undefined ? [m.flag, m.arg] : [m.flag], COPYID_FLAGS[m.flag.slice(1)]?.text ?? 'Option.');
  if ((v.unknown as string[]).length) b.parts.push({ words: v.unknown, text: 'Not recognised.' });
  b.add([dest(v.user, v.host)], 'The server and user whose account gets the key.');
  if (!pub.endsWith('.pub')) b.warn('warn', 'Give the public key (.pub). ssh-copy-id adds .pub itself if you name the private key, but never copy a private key to a server.');
  const out = b.done();
  out.extras.push({ title: 'Manual equivalent', code: manual(os) });
  out.plain.push('You log in once with your password; after that ssh uses the key. If it still asks for a password, check the permissions: ~/.ssh 700 and authorized_keys 600 on the server.');
  return out;
}

export function parseCopyIdWords(words: string[]): { v: V; explain: Explain[]; warnings: Warn[] } {
  const v = COPYID_DEFAULTS();
  v.identity = '';
  const explain: Explain[] = [{ token: words[0], text: 'Install your public key on the server.' }];
  const { flags, positionals } = getopt(words.slice(1), COPYID_FLAGS);
  for (const f of flags) {
    const c = f.flag.slice(1);
    if (!f.known) { v.unknown.push(f.flag); explain.push({ token: f.flag, text: 'Unknown option.', unknown: true }); continue; }
    explain.push({ token: f.arg !== undefined ? `${f.flag} ${f.arg}` : f.flag, text: COPYID_FLAGS[c].text });
    if (c === 'i') v.identity = homePath(f.arg ?? '');
    else if (c === 'p') v.port = f.arg;
    else if (c === 'f') v.force = true;
    else if (c === 'n') v.dryRun = true;
    else if (c === 'o' && /^ProxyJump[=\s]/i.test(f.arg ?? '')) v.jump = (f.arg ?? '').replace(/^ProxyJump[=\s]+/i, '');
    else if (c === 'o') v.options = [...lines(v.options), f.arg].join('\n');
    else v.more.push(f.arg !== undefined ? { flag: f.flag, arg: f.arg } : { flag: f.flag });
  }
  if (positionals[0]) {
    const at = positionals[0].lastIndexOf('@');
    v.user = at >= 0 ? positionals[0].slice(0, at) : ''; v.host = positionals[0].slice(at + 1);
    explain.push({ token: positionals[0], text: 'The server and user.' });
  }
  return { v, explain, warnings: [] };
}

// ---------------------------------------------------------------- ssh-agent / ssh-add

export const ADD_FLAGS: Record<string, FlagSpec> = {
  c: { text: 'Confirm: ask on this computer each time the key is used (needs ssh-askpass).' }, C: { text: 'Add certificates only.' },
  D: { text: 'Remove every key from the agent.' }, d: { text: 'Remove this key from the agent.' }, E: { arg: true, text: 'Fingerprint hash (sha256 or md5).' },
  e: { arg: true, text: 'Remove keys of a PKCS#11 provider.' }, H: { arg: true, text: 'known_hosts file for destination constraints.' },
  h: { arg: true, text: 'Destination constraint: the key may only be used to log in to this host (OpenSSH 8.9+).' }, K: { text: 'Load resident keys from a FIDO security key (or, on old macOS, store the passphrase in the Keychain).' },
  k: { text: 'Plain keys only, no certificates.' }, L: { text: 'List the public keys in the agent.' }, l: { text: 'List the fingerprints of the keys in the agent.' },
  q: { text: 'Quiet.' }, S: { arg: true, text: 'FIDO middleware.' }, s: { arg: true, text: 'Add keys of a PKCS#11 provider (smart card).' },
  T: { arg: true, text: 'Test the key by signing with it.' }, t: { arg: true, text: 'Lifetime: remove the key from the agent after this time (seconds, or 30m, 8h, 1d).' },
  v: { text: 'Verbose.' }, X: { text: 'Unlock the agent.' }, x: { text: 'Lock the agent with a password.' },
};
export const AGENT_DEFAULTS = (): V => ({ action: 'add', files: '~/.ssh/id_ed25519', lifetime: '', confirm: false, keychain: false, hostConstraint: '', quiet: false, more: [] as { flag: string; arg?: string }[], unknown: [] as string[] });

export function buildAgent(v0: V, os: Os): Built {
  const v = { ...AGENT_DEFAULTS(), ...v0 };
  if (v.action === 'start') {
    if (os === 'windows') {
      const b = new CmdBuilder(os, 'Get-Service', 'Windows runs ssh-agent as a service.');
      b.add(['ssh-agent'], 'The OpenSSH Authentication Agent service.');
      const out = b.done();
      out.command = 'Get-Service ssh-agent | Set-Service -StartupType Automatic; Start-Service ssh-agent';
      out.explain.push({ token: 'Set-Service -StartupType Automatic', text: 'Start it with Windows from now on (needs an administrator PowerShell once).' }, { token: 'Start-Service ssh-agent', text: 'Start it now.' });
      out.plain.push('Then add your key with ssh-add. Windows keeps added keys across restarts (protected by your Windows login), so add them once.');
      return out;
    }
    const b = new CmdBuilder(os, 'eval', 'Run what ssh-agent prints, which sets SSH_AUTH_SOCK and SSH_AGENT_PID in this shell.');
    const out = b.done();
    out.command = `eval "$(ssh-agent -s${num(v.lifetime) || v.lifetime ? ` -t ${v.lifetime}` : ''})"`;
    out.explain.push({ token: 'ssh-agent -s', text: 'Start an agent and print the shell commands that point ssh at it (-s: Bourne-shell syntax; -c for csh).' });
    if (v.lifetime) out.explain.push({ token: `-t ${v.lifetime}`, text: 'Default lifetime of keys added to this agent.' });
    if (os === 'macos') out.warnings.push({ level: 'info', text: 'macOS already runs an agent for you (launchd); you normally only need ssh-add.' });
    out.plain.push('The agent lives as long as it is not killed; other terminals do not see it unless they get the same SSH_AUTH_SOCK.');
    return out;
  }
  const b = new CmdBuilder(os, 'ssh-add', 'Manage the keys held by ssh-agent.');
  const files = lines(v.files);
  switch (v.action) {
    case 'add':
      if (v.lifetime) b.add(['-t', v.lifetime], ADD_FLAGS.t.text);
      if (v.confirm) b.add(['-c'], ADD_FLAGS.c.text);
      if (v.keychain && os === 'macos') b.add(['--apple-use-keychain'], 'macOS: store the passphrase in the Keychain, so the key loads without asking after a restart (add UseKeychain yes to ~/.ssh/config).');
      for (const h of lines(v.hostConstraint)) b.add(['-h', h], ADD_FLAGS.h.text);
      files.forEach((f) => b.add([localPath(f, os)], 'The private key to load.'));
      if (v.confirm && os === 'windows') b.warn('info', 'Confirmation (-c) needs an askpass program, which Windows does not have by default.');
      if (!v.lifetime) b.plain.push('The key stays loaded until the agent stops or you remove it. Add -t 8h to limit that.');
      break;
    case 'list': b.add(['-l'], ADD_FLAGS.l.text); break;
    case 'listFull': b.add(['-L'], ADD_FLAGS.L.text); break;
    case 'delete': b.add(['-d'], ADD_FLAGS.d.text); files.forEach((f) => b.add([localPath(f, os)], 'The key (its .pub is read to find it).')); break;
    case 'deleteAll': b.add(['-D'], ADD_FLAGS.D.text); break;
    case 'lock': b.add(['-x'], ADD_FLAGS.x.text); break;
    case 'unlock': b.add(['-X'], ADD_FLAGS.X.text); break;
  }
  if (v.quiet) b.add(['-q'], ADD_FLAGS.q.text);
  for (const m of v.more as { flag: string; arg?: string }[]) b.add(m.arg !== undefined ? [m.flag, m.arg] : [m.flag], ADD_FLAGS[m.flag.slice(1)]?.text ?? 'Option.');
  if ((v.unknown as string[]).length) b.parts.push({ words: v.unknown, text: 'Not recognised.' });
  return b.done();
}

export function parseAgentWords(words: string[]): { v: V; explain: Explain[]; warnings: Warn[] } {
  const v = AGENT_DEFAULTS();
  v.files = '';
  const prog = words[0].replace(/\.exe$/i, '').toLowerCase();
  const explain: Explain[] = [];
  if (prog === 'eval' || prog === 'ssh-agent' || /^(start|get)-service$/i.test(prog)) {
    v.action = 'start';
    const m = /-t\s+(\S+)/.exec(words.join(' '));
    if (m) v.lifetime = m[1].replace(/[)"]+$/, '');
    explain.push({ token: words.join(' '), text: 'Start ssh-agent and point this shell at it.' });
    return { v, explain, warnings: [] };
  }
  explain.push({ token: words[0], text: 'Manage the keys held by ssh-agent.' });
  const rest = words.slice(1).filter((w) => {
    if (w === '--apple-use-keychain') { v.keychain = true; explain.push({ token: w, text: 'macOS: keep the passphrase in the Keychain.' }); return false; }
    if (w === '--apple-load-keychain') { v.more.push({ flag: w }); explain.push({ token: w, text: 'macOS: load the keys whose passphrases are in the Keychain.' }); return false; }
    return true;
  });
  const { flags, positionals } = getopt(rest, ADD_FLAGS, { permute: true });
  for (const f of flags) {
    const c = f.flag.slice(1);
    if (!f.known) { v.unknown.push(f.flag); explain.push({ token: f.flag, text: 'Unknown ssh-add option.', unknown: true }); continue; }
    explain.push({ token: f.arg !== undefined ? `${f.flag} ${f.arg}` : f.flag, text: ADD_FLAGS[c].text });
    switch (c) {
      case 't': v.lifetime = f.arg; break;
      case 'c': v.confirm = true; break;
      case 'h': v.hostConstraint = [...lines(v.hostConstraint), f.arg].join('\n'); break;
      case 'l': v.action = 'list'; break;
      case 'L': v.action = 'listFull'; break;
      case 'd': v.action = 'delete'; break;
      case 'D': v.action = 'deleteAll'; break;
      case 'x': v.action = 'lock'; break;
      case 'X': v.action = 'unlock'; break;
      case 'q': v.quiet = true; break;
      case 'K': v.keychain = true; break;
      default: v.more.push(f.arg !== undefined ? { flag: f.flag, arg: f.arg } : { flag: f.flag });
    }
  }
  v.files = positionals.map(homePath).join('\n');
  positionals.forEach((p) => explain.push({ token: p, text: 'A key file.' }));
  const warnings: Warn[] = flags.some((f) => f.flag === '-K') ? [{ level: 'info', text: '-K meant "use the Keychain" on macOS before Monterey; now it loads FIDO resident keys. Use --apple-use-keychain on macOS.' }] : [];
  return { v, explain, warnings };
}

// ---------------------------------------------------------------- ssh-keyscan

export const KEYSCAN_FLAGS: Record<string, FlagSpec> = {
  '4': { text: 'IPv4 only.' }, '6': { text: 'IPv6 only.' }, c: { text: 'Fetch certificates instead of plain keys.' }, D: { text: 'Print SSHFP DNS records.' },
  f: { arg: true, text: 'Read hosts from this file.' }, H: { text: 'Hash the host names in the output.' }, O: { arg: true, text: 'Option (hashalg=sha1|sha256 for -D).' },
  p: { arg: true, text: 'Port.' }, T: { arg: true, text: 'Timeout in seconds.' }, t: { arg: true, text: 'Key types to fetch (ed25519, ecdsa, rsa; comma-separated).' }, v: { text: 'Verbose.' },
};
export const KEYSCAN_DEFAULTS = (): V => ({ hosts: '', port: '', types: '', hashed: false, timeout: '', append: false, fingerprints: true, more: [] as { flag: string; arg?: string }[], unknown: [] as string[] });

export function buildKeyscan(v0: V, os: Os): Built {
  const v = { ...KEYSCAN_DEFAULTS(), ...v0 };
  const b = new CmdBuilder(os, 'ssh-keyscan', 'Fetch the public host keys of servers.');
  if (num(v.port)) b.add(['-p', num(v.port)], KEYSCAN_FLAGS.p.text);
  if (v.types) b.add(['-t', v.types], KEYSCAN_FLAGS.t.text);
  if (num(v.timeout)) b.add(['-T', num(v.timeout)], KEYSCAN_FLAGS.T.text);
  if (v.hashed) b.add(['-H'], KEYSCAN_FLAGS.H.text);
  for (const m of v.more as { flag: string; arg?: string }[]) b.add(m.arg !== undefined ? [m.flag, m.arg] : [m.flag], KEYSCAN_FLAGS[m.flag.slice(1)]?.text ?? 'Option.');
  if ((v.unknown as string[]).length) b.parts.push({ words: v.unknown, text: 'Not recognised.' });
  const hosts = lines(v.hosts).flatMap((h) => h.split(/[\s,]+/)).filter(Boolean);
  (hosts.length ? hosts : ['host']).forEach((h) => b.add([h], 'A server to ask.'));
  const out = b.done();
  const kh = os === 'windows' ? '$env:USERPROFILE\\.ssh\\known_hosts' : '~/.ssh/known_hosts';
  if (v.fingerprints) { out.command += ' | ssh-keygen -lf -'; out.explain.push({ token: '| ssh-keygen -lf -', text: 'Show the fingerprints, to compare with what the server\'s owner tells you.' }); }
  else if (v.append) { out.command += os === 'windows' ? ` | Add-Content ${kh}` : ` >> ${kh}`; out.explain.push({ token: os === 'windows' ? '| Add-Content' : '>>', text: 'Append the keys to known_hosts.' }); }
  out.warnings.push({ level: v.append && !v.fingerprints ? 'danger' : 'info', text: 'ssh-keyscan trusts whatever answers: on a hostile network it shows the attacker\'s key. Compare the fingerprints with ones you got another way (the provider\'s console, the server\'s own ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub) before adding them.' });
  if (v.append && v.fingerprints) out.extras.push({ title: 'Then add them to known_hosts', code: `${buildKeyscan({ ...v, fingerprints: false }, os).command}` });
  return out;
}

export function parseKeyscanWords(words: string[], pipe: string[]): { v: V; explain: Explain[]; warnings: Warn[] } {
  const v = KEYSCAN_DEFAULTS();
  v.fingerprints = false;
  const explain: Explain[] = [{ token: words[0], text: 'Fetch public host keys.' }];
  const { flags, positionals } = getopt(words.slice(1), KEYSCAN_FLAGS, { permute: true });
  for (const f of flags) {
    const c = f.flag.slice(1);
    if (!f.known) { v.unknown.push(f.flag); explain.push({ token: f.flag, text: 'Unknown option.', unknown: true }); continue; }
    explain.push({ token: f.arg !== undefined ? `${f.flag} ${f.arg}` : f.flag, text: KEYSCAN_FLAGS[c].text });
    if (c === 'p') v.port = f.arg; else if (c === 't') v.types = f.arg; else if (c === 'T') v.timeout = f.arg; else if (c === 'H') v.hashed = true;
    else v.more.push(f.arg !== undefined ? { flag: f.flag, arg: f.arg } : { flag: f.flag });
  }
  v.hosts = positionals.join('\n');
  positionals.forEach((p) => explain.push({ token: p, text: 'A server to ask.' }));
  const ops = pipe.join(' ');
  if (/\|\s*ssh-keygen\s+-lf?\s*-?/.test(ops) || /\|\s*ssh-keygen\b.*-l/.test(ops)) { v.fingerprints = true; explain.push({ token: '| ssh-keygen -lf -', text: 'Show fingerprints.' }); }
  if (/>>|Add-Content/i.test(ops)) { v.append = true; explain.push({ token: '>> known_hosts', text: 'Append to known_hosts.' }); }
  return { v, explain, warnings: [] };
}
