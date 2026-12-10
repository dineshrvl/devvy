/**
 * ~/.ssh/config: parse it, work out which Host and Match blocks apply to a host and the settings that win
 * (what `ssh -G host` prints), lint it, and write a Host block into it cleanly.
 */
import { weakIn } from './_algos';
import { DEPRECATED_OPTIONS } from './_cmdSsh';

const KEYWORDS = `AddKeysToAgent AddressFamily BatchMode BindAddress BindInterface CanonicalDomains CanonicalizeFallbackLocal CanonicalizeHostname
CanonicalizeMaxDots CanonicalizePermittedCNAMEs CASignatureAlgorithms CertificateFile ChannelTimeout CheckHostIP Ciphers ClearAllForwardings Compression
ConnectionAttempts ConnectTimeout ControlMaster ControlPath ControlPersist DynamicForward EnableEscapeCommandline EnableSSHKeysign EscapeChar
ExitOnForwardFailure FingerprintHash ForkAfterAuthentication ForwardAgent ForwardX11 ForwardX11Timeout ForwardX11Trusted GatewayPorts GlobalKnownHostsFile
GSSAPIAuthentication GSSAPIDelegateCredentials HashKnownHosts Host HostbasedAcceptedAlgorithms HostbasedAuthentication HostKeyAlgorithms HostKeyAlias
Hostname IdentitiesOnly IdentityAgent IdentityFile IgnoreUnknown Include IPQoS KbdInteractiveAuthentication KbdInteractiveDevices KexAlgorithms
KnownHostsCommand LocalCommand LocalForward LogLevel LogVerbose MACs Match NoHostAuthenticationForLocalhost NumberOfPasswordPrompts ObscureKeystrokeTiming
PasswordAuthentication PermitLocalCommand PermitRemoteOpen PKCS11Provider Port PreferredAuthentications ProxyCommand ProxyJump ProxyUseFdpass
PubkeyAcceptedAlgorithms PubkeyAuthentication RefuseConnection RekeyLimit RemoteCommand RemoteForward RequestTTY RequiredRSASize RevokedHostKeys
SecurityKeyProvider SendEnv ServerAliveCountMax ServerAliveInterval SessionType SetEnv StdinNull StreamLocalBindMask StreamLocalBindUnlink
StrictHostKeyChecking SyslogFacility Tag TCPKeepAlive Tunnel TunnelDevice UpdateHostKeys UseKeychain User UserKnownHostsFile VerifyHostKeyDNS
VersionAddendum VisualHostKey XAuthLocation Protocol UseRoaming Cipher RSAAuthentication RhostsRSAAuthentication UsePrivilegedPort CompressionLevel
PubkeyAcceptedKeyTypes ChallengeResponseAuthentication DSAAuthentication GSSAPIKeyExchange GSSAPITrustDns GSSAPIClientIdentity`.split(/\s+/).filter(Boolean);
export const CANON = new Map(KEYWORDS.map((k) => [k.toLowerCase(), k === 'Hostname' ? 'HostName' : k]));
CANON.set('hostname', 'HostName');
const MULTI = new Set(['identityfile', 'certificatefile', 'localforward', 'remoteforward', 'dynamicforward', 'sendenv']);

export interface CfgLine { n: number; key: string; canon: string; value: string; raw: string }
export interface CfgBlock { kind: 'global' | 'host' | 'match'; n: number; patterns: string[]; criteria: string; lines: CfgLine[]; raw: string }
export interface CfgFinding { level: 'danger' | 'warn' | 'info' | 'error'; line: number; text: string }

export function parseConfig(text: string): CfgBlock[] {
  const blocks: CfgBlock[] = [{ kind: 'global', n: 0, patterns: [], criteria: '', lines: [], raw: '' }];
  text.split(/\r?\n/).forEach((raw, i) => {
    const t = raw.trim();
    if (!t || t.startsWith('#')) return;
    const m = /^(\S+?)(?:\s*=\s*|\s+)(.*)$/.exec(t) ?? [t, t, ''];
    const key = m[1], value = (m[2] ?? '').trim();
    const k = key.toLowerCase();
    if (k === 'host') { blocks.push({ kind: 'host', n: i + 1, patterns: splitWords(value), criteria: '', lines: [], raw }); return; }
    if (k === 'match') { blocks.push({ kind: 'match', n: i + 1, patterns: [], criteria: value, lines: [], raw }); return; }
    blocks[blocks.length - 1].lines.push({ n: i + 1, key, canon: CANON.get(k) ?? key, value, raw });
  });
  return blocks;
}
function splitWords(s: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out.push(m[1] ?? m[2]);
  return out;
}
const unquote = (v: string) => v.replace(/^"(.*)"$/, '$1');

export function patternMatch(pattern: string, name: string): boolean {
  const rx = new RegExp(`^${pattern.toLowerCase().replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);
  return rx.test(name.toLowerCase());
}
/** ssh_config's pattern lists: any positive match, and no negated match. */
export function patternListMatch(patterns: string[], name: string): boolean {
  let hit = false;
  for (const raw of patterns.flatMap((p) => p.split(','))) {
    const neg = raw.startsWith('!');
    if (patternMatch(neg ? raw.slice(1) : raw, name)) { if (neg) return false; hit = true; }
  }
  return hit;
}

export interface Ctx { host: string; user?: string; localUser?: string }
/** Whether a Match line applies; `unknown` criteria (exec, localnetwork...) are reported and treated as not matching. */
function matchApplies(criteria: string, alias: string, hostname: string, user: string, localUser: string, notes: string[]): boolean {
  const words = splitWords(criteria);
  for (let i = 0; i < words.length; i++) {
    let w = words[i].toLowerCase();
    const neg = w.startsWith('!');
    if (neg) w = w.slice(1);
    let ok: boolean;
    if (w === 'all') ok = true;
    else if (w === 'canonical' || w === 'final') ok = true;
    else {
      const arg = words[++i] ?? '';
      const list = arg.split(',');
      if (w === 'host') ok = patternListMatch(list, hostname);
      else if (w === 'originalhost') ok = patternListMatch(list, alias);
      else if (w === 'user') ok = patternListMatch(list, user);
      else if (w === 'localuser') ok = patternListMatch(list, localUser);
      else { notes.push(`Match ${w} ${arg} cannot be evaluated here (it depends on this computer); treated as not matching.`); ok = false; }
    }
    if (neg ? ok : !ok) return false;
  }
  return true;
}

export interface Effective { key: string; value: string; line: number; from: string; isDefault?: boolean }
export interface Resolution { applied: { block: CfgBlock; label: string }[]; settings: Effective[]; notes: string[] }

/** What `ssh -G host` would use: the first value of each keyword in file order, IdentityFile and forwards accumulated. */
export function resolveHost(blocks: CfgBlock[], ctx: Ctx): Resolution {
  const alias = ctx.host.trim();
  const got = new Map<string, Effective>();
  const multi: Effective[] = [];
  const applied: Resolution['applied'] = [];
  const notes: string[] = [];
  const labelOf = (b: CfgBlock) => (b.kind === 'global' ? 'Before any Host line' : b.kind === 'host' ? `Host ${b.patterns.join(' ')} (line ${b.n})` : `Match ${b.criteria} (line ${b.n})`);
  for (const b of blocks) {
    const hostname = got.get('hostname')?.value.replace(/%h/g, alias) || alias;
    const user = got.get('user')?.value || ctx.user || '';
    const applies = b.kind === 'global' ? b.lines.length > 0 : b.kind === 'host' ? patternListMatch(b.patterns, alias) : matchApplies(b.criteria, alias, hostname, user, ctx.localUser ?? 'you', notes);
    if (!applies) continue;
    applied.push({ block: b, label: labelOf(b) });
    for (const l of b.lines) {
      const k = l.canon.toLowerCase();
      if (k === 'include') { notes.push(`Include ${l.value} (line ${l.n}) is not followed: paste the included file too to see its settings.`); continue; }
      const e: Effective = { key: l.canon, value: unquote(l.value), line: l.n, from: labelOf(b) };
      if (MULTI.has(k)) multi.push(e);
      else if (!got.has(k)) got.set(k, e);
    }
  }
  const settings = [...got.values(), ...multi];
  const has = (k: string) => got.has(k.toLowerCase()) || multi.some((m) => m.key.toLowerCase() === k.toLowerCase());
  const def = (key: string, value: string) => { if (!has(key)) settings.push({ key, value, line: 0, from: 'default', isDefault: true }); };
  def('HostName', alias);
  def('Port', '22');
  def('User', ctx.localUser ? ctx.localUser : '(your local user name)');
  def('IdentityFile', '~/.ssh/id_rsa, id_ecdsa, id_ecdsa_sk, id_ed25519, id_ed25519_sk');
  def('StrictHostKeyChecking', 'ask');
  def('ForwardAgent', 'no');
  for (const s of settings) s.value = s.value.replace(/%h/g, got.get('hostname')?.value ?? alias).replace(/%n/g, alias).replace(/%p/g, got.get('port')?.value ?? '22').replace(/%r/g, got.get('user')?.value ?? ctx.localUser ?? 'you');
  return { applied, settings, notes };
}

export function lintConfig(blocks: CfgBlock[]): CfgFinding[] {
  const out: CfgFinding[] = [];
  const seenPatterns = new Map<string, number>();
  const catchAll: { block: CfgBlock; keys: Map<string, number> }[] = [];
  for (const b of blocks) {
    if (b.kind === 'host') {
      const key = [...b.patterns].sort().join(' ').toLowerCase();
      const prev = seenPatterns.get(key);
      if (prev) out.push({ level: 'info', line: b.n, text: `Host ${b.patterns.join(' ')} repeats the block on line ${prev}. Both apply, the earlier one wins for each setting; merge them to avoid surprises.` });
      else seenPatterns.set(key, b.n);
      const pats = b.patterns.flatMap((p) => p.split(','));
      if (!b.patterns.length) out.push({ level: 'error', line: b.n, text: 'Host with no pattern.' });
      else if (pats.every((p) => p.startsWith('!'))) out.push({ level: 'warn', line: b.n, text: `Host ${b.patterns.join(' ')} has only negated patterns, so it never matches anything. Add a positive pattern such as *.` });
      if (!b.lines.length) out.push({ level: 'info', line: b.n, text: `Host ${b.patterns.join(' ')} has no settings.` });
    }
    const isCatchAll = b.kind === 'global' || (b.kind === 'host' && b.patterns.includes('*') && !b.patterns.some((p) => p.startsWith('!'))) || (b.kind === 'match' && /^all$/i.test(b.criteria.trim()));
    // A setting already decided by an earlier catch-all block never applies here.
    for (const l of b.lines) {
      const k = l.canon.toLowerCase();
      if (MULTI.has(k)) continue;
      const shadow = catchAll.find((c) => c.keys.has(k));
      if (shadow && b !== shadow.block) out.push({ level: 'warn', line: l.n, text: `${l.canon} here never takes effect: line ${shadow.keys.get(k)} (${shadow.block.kind === 'global' ? 'before any Host' : `in ${shadow.block.kind === 'host' ? `Host ${shadow.block.patterns.join(' ')}` : 'Match all'}`}) already set it for every host, and ssh keeps the first value. Move the catch-all block to the end of the file.` });
    }
    if (isCatchAll) catchAll.push({ block: b, keys: new Map(b.lines.filter((l) => !MULTI.has(l.canon.toLowerCase())).map((l) => [l.canon.toLowerCase(), l.n])) });
    const scope = isCatchAll ? 'every host' : b.kind === 'host' ? `Host ${b.patterns.join(' ')}` : `Match ${b.criteria}`;
    const wide = isCatchAll || b.patterns.some((p) => /^\*\.?$|^\*\.[a-z]+$/i.test(p));
    for (const l of b.lines) {
      const k = l.canon.toLowerCase(), v = unquote(l.value);
      if (!CANON.has(k)) out.push({ level: 'error', line: l.n, text: `Unknown keyword "${l.key}": ssh stops with "Bad configuration option" (unless it is listed in IgnoreUnknown).` });
      if (!v && k !== 'include') out.push({ level: 'error', line: l.n, text: `${l.canon} has no value.` });
      if (DEPRECATED_OPTIONS[k]) out.push({ level: 'warn', line: l.n, text: DEPRECATED_OPTIONS[k] });
      if (k === 'forwardagent' && /^yes$/i.test(v)) out.push({ level: wide ? 'danger' : 'info', line: l.n, text: wide ? `ForwardAgent yes for ${scope}: every server you log in to can use your keys while you are connected. Turn it on only in the Host blocks of servers you trust (or use ProxyJump).` : `ForwardAgent yes for ${scope}: fine if you trust these servers; anyone with root there can use your keys while you are connected.` });
      if (k === 'stricthostkeychecking' && /^(no|off)$/i.test(v)) out.push({ level: 'danger', line: l.n, text: `StrictHostKeyChecking no for ${scope}: changed host keys are accepted silently, so a man-in-the-middle goes unnoticed. Use accept-new.` });
      if (k === 'userknownhostsfile' && /^(\/dev\/null|NUL)$/i.test(v)) out.push({ level: 'danger', line: l.n, text: `UserKnownHostsFile ${v} for ${scope}: host keys are never remembered or checked.` });
      if (k === 'forwardx11trusted' && /^yes$/i.test(v)) out.push({ level: 'warn', line: l.n, text: 'ForwardX11Trusted yes: programs on the server can watch your keyboard and screen.' });
      if (k === 'permitlocalcommand' && /^yes$/i.test(v)) out.push({ level: 'info', line: l.n, text: 'PermitLocalCommand yes runs LocalCommand on this computer after each login.' });
      if (k === 'identityfile' && /\.pub$/i.test(v)) out.push({ level: 'warn', line: l.n, text: 'IdentityFile should name the private key, not the .pub file (ssh then looks for the private key next to it, which only works if it is there).' });
      if (k === 'checkhostip' && /^no$/i.test(v)) out.push({ level: 'info', line: l.n, text: 'CheckHostIP no is the default since OpenSSH 8.5.' });
      if (['ciphers', 'macs', 'kexalgorithms', 'hostkeyalgorithms', 'pubkeyacceptedalgorithms', 'pubkeyacceptedkeytypes', 'casignaturealgorithms'].includes(k)) {
        for (const a of weakIn(v)) out.push({ level: a.verdict === 'broken' ? 'danger' : 'warn', line: l.n, text: `${a.name}: ${a.note}` });
      }
      if (k === 'passwordauthentication' && /^yes$/i.test(v) && wide) out.push({ level: 'info', line: l.n, text: 'PasswordAuthentication yes for every host: prefer keys; set it per host where you really need a password.' });
    }
  }
  if (blocks.length > 2) {
    const firstStar = blocks.findIndex((b) => b.kind === 'host' && b.patterns.includes('*'));
    if (firstStar > 0 && firstStar < blocks.length - 1) out.push({ level: 'warn', line: blocks[firstStar].n, text: 'Host * is not the last block. ssh keeps the first value it finds, so a catch-all block belongs at the end; otherwise its settings override the specific blocks after it.' });
  }
  return out.sort((a, b) => a.line - b.line);
}

/** Every Host block with what it sets, for the table. */
export function hostTable(blocks: CfgBlock[]): { line: number; block: string; hostName: string; user: string; port: string; identity: string; jump: string; other: string }[] {
  return blocks.filter((b) => b.lines.length || b.kind !== 'global').map((b) => {
    const get = (k: string) => b.lines.filter((l) => l.canon.toLowerCase() === k).map((l) => unquote(l.value)).join(', ');
    const known = new Set(['hostname', 'user', 'port', 'identityfile', 'proxyjump']);
    return {
      line: b.n, block: b.kind === 'global' ? '(global)' : b.kind === 'host' ? `Host ${b.patterns.join(' ')}` : `Match ${b.criteria}`,
      hostName: get('hostname'), user: get('user'), port: get('port'), identity: get('identityfile'), jump: get('proxyjump') || (get('proxycommand') ? `ProxyCommand ${get('proxycommand')}` : ''),
      other: b.lines.filter((l) => !known.has(l.canon.toLowerCase())).map((l) => `${l.canon} ${l.value}`).join('; '),
    };
  });
}

const blockText = (b: CfgBlock, indent: string): string[] => {
  const head = b.kind === 'global' ? [] : [b.kind === 'host' ? `Host ${b.patterns.map((p) => (/\s/.test(p) ? `"${p}"` : p)).join(' ')}` : `Match ${b.criteria}`];
  return [...head, ...b.lines.map((l) => `${b.kind === 'global' ? '' : indent}${l.canon} ${l.value}`)];
};

/** The whole file rewritten: canonical keyword names, one indentation, a blank line between blocks. Comments are dropped. */
export function formatConfig(blocks: CfgBlock[], indent = '  '): string {
  return blocks.filter((b) => b.kind !== 'global' || b.lines.length).map((b) => blockText(b, indent).join('\n')).join('\n\n') + '\n';
}

export interface HostEntry { alias: string; settings: [string, string][] }

/**
 * Add a Host block, or replace the one whose patterns are exactly `alias`. A new block goes before the
 * first catch-all (Host *) so it is not shadowed. The rest of the file is kept line for line.
 */
export function upsertHost(text: string, entry: HostEntry, indent = '  '): { text: string; replaced: boolean; line: number } {
  const alias = entry.alias.trim();
  if (!alias) throw new Error('Enter the Host name (the short name you will type after ssh).');
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const body = [`Host ${alias}`, ...entry.settings.filter(([, v]) => String(v).trim() !== '').map(([k, v]) => `${indent}${k} ${v}`)];
  const blocks = parseConfig(text);
  const existing = blocks.find((b) => b.kind === 'host' && b.patterns.join(' ').toLowerCase() === alias.toLowerCase());
  if (existing) {
    const start = existing.n - 1;
    const next = blocks.find((b) => b.n > existing.n && b.kind !== 'global');
    let end = next ? next.n - 1 : lines.length;
    // Keep blank lines and comments that belong to the next block.
    while (end > start + 1 && /^\s*(#.*)?$/.test(lines[end - 1])) end--;
    lines.splice(start, end - start, ...body);
    return { text: lines.join('\n').replace(/\n*$/, '\n'), replaced: true, line: existing.n };
  }
  const star = blocks.find((b) => b.kind !== 'global' && ((b.kind === 'host' && b.patterns.includes('*')) || (b.kind === 'match' && /^all$/i.test(b.criteria.trim()))));
  if (star) {
    let at = star.n - 1;
    while (at > 0 && /^\s*#/.test(lines[at - 1])) at--;
    lines.splice(at, 0, ...body, '');
    return { text: lines.join('\n').replace(/\n*$/, '\n'), replaced: false, line: at + 1 };
  }
  const trimmed = text.replace(/\s+$/, '');
  const out = `${trimmed}${trimmed ? '\n\n' : ''}${body.join('\n')}\n`;
  return { text: out, replaced: false, line: trimmed ? trimmed.split('\n').length + 2 : 1 };
}
