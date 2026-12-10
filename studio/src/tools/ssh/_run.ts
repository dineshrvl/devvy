/** The runs of the SSH config, key and host-file modes (loaded when one is first used). */
import { Idle, ToolError, type KvRow, type Output, type RunContext } from '~/core/types';
import { ALGOS, findAlgorithms, KIND_NAME, RECOMMENDED, type Algo, type AlgoKind } from './_algos';
import { formatConfig, hostTable, lintConfig, parseConfig, resolveHost, upsertHost } from './_config';
import { auditSshd } from './_sshd';
import { convertKey, describeKey, NeedPassphrase, OUT_FORMATS, readKey, type OutFormat } from './_keys';
import {
  AK_OPTIONS, applyRestrictions, formatAkLine, hashKnownHosts, khMatches, khName, lineSelection, parseAuthorizedKeys, parseKnownHosts, removalCommands,
} from './_hostfiles';

const LEVEL: Record<string, string> = { danger: 'Danger', error: 'Error', warn: 'Warning', info: 'Note', good: 'OK' };
const VERDICT: Record<Algo['verdict'], string> = { good: 'Good', ok: 'Acceptable', weak: 'Weak', broken: 'Broken' };
const need = (s: string | undefined, what: string) => { if (!String(s ?? '').trim()) throw new Idle(what); return String(s); };

// ---------------------------------------------------------------- ssh_config

export function runConfigLint(ctx: RunContext): Output {
  const text = need(ctx.input.config, 'Paste your ~/.ssh/config');
  const blocks = parseConfig(text);
  const findings = lintConfig(blocks);
  const parts: { title: string; output: Output }[] = [];
  const host = String(ctx.opt.host ?? '').trim();
  if (host) {
    const r = resolveHost(blocks, { host, user: String(ctx.opt.user ?? '').trim() || undefined });
    parts.push({ title: `ssh ${host}`, output: { kind: 'table', columns: ['Setting', 'Value', 'From'], rows: r.settings.map((s) => [s.key, s.value, s.isDefault ? 'default' : `line ${s.line}: ${s.from}`]), filename: `ssh-G-${host}.csv` } });
    parts.push({ title: 'Blocks that apply', output: { kind: 'table', columns: ['Order', 'Block'], rows: r.applied.map((a, i) => [i + 1, a.label]).concat(r.notes.map((n) => ['Note', n])) } });
  }
  parts.push({ title: `Findings (${findings.length})`, output: findings.length
    ? { kind: 'table', columns: ['Line', 'Level', 'Finding'], rows: findings.map((f) => [f.line || '', LEVEL[f.level], f.text]) }
    : { kind: 'kv', rows: [{ label: 'Result', value: 'No problems found.' }] } });
  parts.push({ title: 'Hosts', output: { kind: 'table', columns: ['Line', 'Block', 'HostName', 'User', 'Port', 'IdentityFile', 'Jump', 'Other settings'], rows: hostTable(blocks).map((h) => [h.line, h.block, h.hostName, h.user, h.port, h.identity, h.jump, h.other]) } });
  parts.push({ title: 'Tidied', output: { kind: 'code', value: formatConfig(blocks), language: 'properties', filename: 'config' } });
  return { kind: 'multi', parts };
}

export function runConfigHost(ctx: RunContext): Output {
  const o = ctx.opt;
  const alias = String(o.alias ?? '').trim();
  if (!alias) throw new Idle('Enter the Host name: the short name you will type after ssh');
  if (/\s/.test(alias) && !/^[\w.*?!-]+( [\w.*?!-]+)*$/.test(alias)) throw new ToolError('A Host name cannot contain quotes.');
  const settings: [string, string][] = [
    ['HostName', String(o.hostName ?? '')], ['User', String(o.user ?? '')], ['Port', Number(o.port) && Number(o.port) !== 22 ? String(o.port) : ''],
    ['IdentityFile', String(o.identityFile ?? '')], ['IdentitiesOnly', o.identitiesOnly ? 'yes' : ''], ['ProxyJump', String(o.proxyJump ?? '')],
    ['ForwardAgent', o.forwardAgent ? 'yes' : ''], ['ServerAliveInterval', Number(o.keepalive) ? String(o.keepalive) : ''],
    ...String(o.localForward ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => ['LocalForward', l.replace(/^-L\s*/, '').replace(/^(\d+):/, '$1 ')] as [string, string]),
    ...(o.multiplex ? [['ControlMaster', 'auto'], ['ControlPath', '~/.ssh/cm-%C'], ['ControlPersist', '10m']] as [string, string][] : []),
    ...String(o.extra ?? '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => { const m = /^(\S+?)(?:\s*=\s*|\s+)(.*)$/.exec(l); return [m?.[1] ?? l, m?.[2] ?? ''] as [string, string]; }),
  ];
  const r = upsertHost(String(ctx.input.config ?? ''), { alias, settings });
  const findings = lintConfig(parseConfig(r.text));
  const parts: { title: string; output: Output }[] = [{ title: 'config', output: { kind: 'code', value: r.text, language: 'properties', filename: 'config' } }];
  const rows: KvRow[] = [{ label: r.replaced ? 'Replaced' : 'Added', value: `Host ${alias} at line ${r.line}`, hint: r.replaced ? 'The block with this name was rewritten; the rest of the file is unchanged.' : 'Put before any Host * block, so its settings are not shadowed.' },
    { label: 'Connect with', value: `ssh ${alias.split(/\s+/)[0]}` }];
  parts.push({ title: 'Summary', output: { kind: 'kv', rows } });
  if (findings.length) parts.push({ title: `Findings (${findings.length})`, output: { kind: 'table', columns: ['Line', 'Level', 'Finding'], rows: findings.map((f) => [f.line || '', LEVEL[f.level], f.text]) } });
  return { kind: 'multi', parts };
}

// ---------------------------------------------------------------- sshd_config and algorithms

export function runSshdAudit(ctx: RunContext): Output {
  const a = auditSshd(need(ctx.input.config, 'Paste your sshd_config, or the output of sudo sshd -T'));
  const bad = a.findings.filter((f) => f.level !== 'good');
  return { kind: 'multi', parts: [
    { title: 'Score', output: { kind: 'kv', hero: true, rows: [
      { label: 'Score', value: `${a.score} / 100 (${a.grade})`, hint: `${a.findings.filter((f) => f.level === 'danger').length} serious, ${a.findings.filter((f) => f.level === 'warn').length} warnings, ${a.findings.filter((f) => f.level === 'info').length} notes` },
      ...(a.matchBlocks.length ? [{ label: 'Match blocks', value: a.matchBlocks.map((m) => `line ${m.line}: Match ${m.criteria}`).join('; '), hint: 'Settings inside apply only to matching connections.' }] : []),
    ] } },
    { title: `Findings (${bad.length})`, output: { kind: 'table', columns: ['Level', 'Setting', 'Line', 'Finding', 'Change to'], rows: a.findings.map((f) => [LEVEL[f.level], f.key, f.line || 'default', f.text, f.fix ?? '']) } },
    { title: 'Recommended', output: { kind: 'code', value: a.snippet, language: 'properties', filename: '00-hardening.conf' } },
    { title: 'Effective', output: { kind: 'table', columns: ['Setting', 'Value', 'Where'], rows: a.effective.map((e) => [e.key, e.value, e.isDefault ? 'default' : `line ${e.line}`]) } },
  ] };
}

export function runAlgorithms(ctx: RunContext): Output {
  const text = String(ctx.input.list ?? '');
  const kindFilter = String(ctx.opt.kind ?? 'all') as AlgoKind | 'all';
  const { found, unknown } = text.trim() ? findAlgorithms(text) : { found: ALGOS.filter((x) => !x.name.endsWith('-')), unknown: [] as string[] };
  const rows = found.filter((x) => kindFilter === 'all' || x.kind === kindFilter)
    .sort((a, b) => ['broken', 'weak', 'ok', 'good'].indexOf(a.verdict) - ['broken', 'weak', 'ok', 'good'].indexOf(b.verdict))
    .map((x) => [x.name, KIND_NAME[x.kind], VERDICT[x.verdict], x.note]);
  const bad = found.filter((x) => x.verdict === 'weak' || x.verdict === 'broken');
  const parts: { title: string; output: Output }[] = [
    { title: text.trim() ? `Found (${rows.length})` : `All known (${rows.length})`, output: { kind: 'table', columns: ['Algorithm', 'Kind', 'Verdict', 'Why'], rows } },
  ];
  if (unknown.length) parts.push({ title: 'Not recognised', output: { kind: 'table', columns: ['Name'], rows: unknown.map((u) => [u]) } });
  const rec = Object.entries(RECOMMENDED).map(([k, v]) => `${k} ${v}`).join('\n');
  parts.push({ title: 'Recommended', output: { kind: 'code', language: 'properties', filename: 'algorithms.conf', value: `# For sshd_config (server) or ~/.ssh/config (client). Check what your OpenSSH supports: ssh -Q kex, ssh -Q cipher, ssh -Q mac, ssh -Q key\n${bad.length ? `# Removes: ${bad.map((b) => b.name).join(', ')}\n` : ''}${rec}\n` } });
  return { kind: 'multi', parts };
}

// ---------------------------------------------------------------- keys

const locked = (e: unknown) => e instanceof NeedPassphrase;

export async function runKeyInspect(ctx: RunContext): Promise<Output> {
  const text = need(ctx.input.key, 'Paste a public or private key (OpenSSH, PEM, PuTTY .ppk or RFC 4716)');
  const k = await readKey(text, String(ctx.opt.passphrase ?? '') || undefined);
  const d = await describeKey(k);
  const rows: KvRow[] = [
    { label: 'Type', value: `${d.label}${d.bits ? ` ${d.bits} bits` : ''}${d.curve ? ` (${d.curve})` : ''}`, hint: d.type },
    { label: 'Fingerprint (SHA256)', value: d.sha256 ?? (d.locked ? 'Enter the passphrase to see it' : ''), hint: 'What ssh shows when you connect and ssh-keygen -lf prints.' },
    { label: 'Fingerprint (MD5)', value: d.md5 ?? '', hint: 'The older form (ssh-keygen -E md5 -lf), still shown by some services.' },
    { label: 'Format', value: d.format },
    { label: 'Private key', value: d.isPrivate ? (d.encrypted ? (d.locked ? 'Yes, encrypted with a passphrase (locked)' : 'Yes, encrypted with a passphrase (unlocked here)') : 'Yes, NOT protected by a passphrase') : 'No (public key)',
      hint: d.isPrivate && !d.encrypted ? 'Anyone who gets this file can use it. Add a passphrase: ssh-keygen -p -f keyfile' : undefined },
    { label: 'Comment', value: d.comment || '(none)' },
  ];
  if (d.strength) rows.push({ label: 'Strength', value: { good: 'Good', ok: 'Acceptable', weak: 'Weak', broken: 'Broken' }[d.strength.level], hint: d.strength.why || undefined });
  if (k.locked) rows.push({ label: 'Encryption', value: `${k.locked.cipher}, ${k.locked.kdf}` });
  const parts: { title: string; output: Output }[] = [{ title: 'Key', output: { kind: 'kv', hero: true, rows } }];
  if (d.cert) {
    const c = d.cert;
    parts.push({ title: 'Certificate', output: { kind: 'kv', rows: [
      { label: 'Certificate type', value: c.certType }, { label: 'Key ID', value: c.keyId }, { label: 'Serial', value: c.serial },
      { label: 'Principals', value: c.principals.join(', ') || '(any: no principals listed)' }, { label: 'Valid', value: `${c.validAfter} to ${c.validBefore}` },
      { label: 'Critical options', value: c.criticalOptions.join(', ') || '(none)' }, { label: 'Extensions', value: c.extensions.join(', ') || '(none)' },
      { label: 'Signed by', value: `${c.signingKeyType} ${c.signingKeyFingerprint ?? ''}` },
    ] } });
  }
  if (d.art) parts.push({ title: 'Randomart', output: { kind: 'code', value: d.art, filename: 'randomart.txt' } });
  return { kind: 'multi', parts };
}

export async function runKeyConvert(ctx: RunContext): Promise<Output> {
  const text = need(ctx.input.key, 'Paste the key to convert');
  const to = String(ctx.opt.to ?? 'openssh-public') as OutFormat;
  const fmt = OUT_FORMATS.find((f) => f.value === to) ?? OUT_FORMATS[0];
  let k;
  try { k = await readKey(text, String(ctx.opt.passphrase ?? '') || undefined); } catch (e) { throw locked(e) ? new ToolError('This key is protected by a passphrase: enter it under Passphrase. It is used only on this device.') : e; }
  if (fmt.private && !k.priv) throw new ToolError(k.locked ? 'This key is protected by a passphrase: enter it under Passphrase to convert it.' : 'This is a public key: it can only become another public key format.');
  const out = await convertKey(k, to);
  const parts: { title: string; output: Output }[] = [{ title: fmt.label, output: { kind: 'code', value: out, filename: fmt.file(k.comment) } }];
  if (fmt.private) parts.push({ title: 'Note', output: { kind: 'kv', rows: [
    { label: 'Passphrase', value: 'The converted key is NOT encrypted.', hint: to.startsWith('ppk') ? 'Add a passphrase in PuTTYgen (Load, Key passphrase, Save private key).' : 'Add one before you store it: ssh-keygen -p -f keyfile' },
    { label: 'Permissions', value: 'chmod 600 keyfile', hint: 'ssh refuses private keys that others can read. On Windows: icacls keyfile /inheritance:r /grant:r "%USERNAME%":R' },
  ] } });
  return { kind: 'multi', parts };
}

// ---------------------------------------------------------------- authorized_keys and known_hosts

export async function runAuthorizedKeys(ctx: RunContext): Promise<Output> {
  const text = need(ctx.input.keys, 'Paste an authorized_keys file');
  const o = ctx.opt;
  const rows = await parseAuthorizedKeys(text);
  const pick = lineSelection(String(o.lines ?? ''));
  const restricting = !!(o.restrict || o.from || o.command || o.expiry || o.permitopen || o.noPortForwarding || o.noAgentForwarding || o.noX11 || o.noPty);
  const out = text.split(/\r?\n/).map((raw, i) => {
    const r = rows.find((x) => x.line === i + 1);
    if (!r || r.error || !restricting || !pick(r.line)) return raw;
    return formatAkLine({ ...r, options: applyRestrictions(r.options, { restrict: !!o.restrict, from: o.from, command: o.command, expiry: o.expiry, permitopen: o.permitopen, noPortForwarding: !!o.noPortForwarding, noAgentForwarding: !!o.noAgentForwarding, noX11: !!o.noX11, noPty: !!o.noPty }) });
  });
  const issues = rows.flatMap((r) => [...(r.error ? [[r.line, 'Error', r.error]] : []), ...r.issues.map((x) => [r.line, 'Warning', x])]) as (string | number)[][];
  const parts: { title: string; output: Output }[] = [
    { title: `Keys (${rows.length})`, output: { kind: 'table', columns: ['Line', 'Type', 'Bits', 'Comment', 'Fingerprint', 'Options'], rows: rows.map((r) => [r.line, r.label || r.type, r.bits || '', r.comment, r.fingerprint ?? '', r.options.map((x) => (x.value === undefined ? x.name : `${x.name}="${x.value}"`)).join(', ')]) } },
    { title: `Findings (${issues.length})`, output: issues.length ? { kind: 'table', columns: ['Line', 'Level', 'Finding'], rows: issues } : { kind: 'kv', rows: [{ label: 'Result', value: 'No problems found.' }] } },
  ];
  if (restricting) parts.unshift({ title: 'authorized_keys', output: { kind: 'code', value: `${out.join('\n').replace(/\n*$/, '')}\n`, filename: 'authorized_keys' } });
  parts.push({ title: 'Options', output: { kind: 'table', columns: ['Option', 'Takes a value', 'What it does'], rows: Object.entries(AK_OPTIONS).map(([k, v]) => [k, v.value ? 'yes' : '', v.what]) } });
  return { kind: 'multi', parts };
}

export async function runKnownHosts(ctx: RunContext): Promise<Output> {
  const text = need(ctx.input.hosts, 'Paste a known_hosts file');
  const host = String(ctx.opt.host ?? '').trim().toLowerCase();
  const port = Math.round(Number(ctx.opt.port) || 22);
  const rows = await parseKnownHosts(text);
  const parts: { title: string; output: Output }[] = [];
  if (host) {
    const hits: typeof rows = [];
    for (const r of rows) if (!r.error && await khMatches(r.hosts, host, port)) hits.push(r);
    parts.push({ title: `${khName(host, port)} (${hits.length})`, output: hits.length
      ? { kind: 'table', columns: ['Line', 'Marker', 'Type', 'Fingerprint', 'Stored as'], rows: hits.map((r) => [r.line, r.marker, r.label || r.type, r.fingerprint ?? '', r.hashed ? 'hashed' : r.hosts]) }
      : { kind: 'kv', rows: [{ label: 'Result', value: `${khName(host, port)} is not in this file.`, hint: 'ssh will ask to trust it on first connect. Hashed lines were checked too.' }] } });
    parts.push({ title: 'Remove', output: { kind: 'table', columns: ['Where', 'Command'], rows: removalCommands(host, port, hits.map((h) => h.line)).map((c) => [c.os, c.command]) } });
  }
  const issues = rows.flatMap((r) => [...(r.error ? [[r.line, 'Error', r.error]] : []), ...r.issues.map((x) => [r.line, 'Warning', x])]) as (string | number)[][];
  parts.push({ title: `Entries (${rows.length})`, output: { kind: 'table', columns: ['Line', 'Hosts', 'Marker', 'Type', 'Fingerprint'], rows: rows.map((r) => [r.line, r.hashed ? '(hashed)' : r.hosts, r.marker, r.label || r.type, r.fingerprint ?? '']) } });
  parts.push({ title: `Findings (${issues.length})`, output: issues.length ? { kind: 'table', columns: ['Line', 'Level', 'Finding'], rows: issues } : { kind: 'kv', rows: [{ label: 'Result', value: 'No duplicates, conflicts or weak keys.' }] } });
  if (ctx.opt.hash) parts.push({ title: 'Hashed', output: { kind: 'code', value: `${await hashKnownHosts(text)}\n`, filename: 'known_hosts' } });
  return { kind: 'multi', parts };
}
