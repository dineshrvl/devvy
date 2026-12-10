/**
 * authorized_keys and known_hosts: parse, lint and rewrite, on the device.
 * Formats as sshd(8) "AUTHORIZED_KEYS FILE FORMAT" and "SSH_KNOWN_HOSTS FILE FORMAT" describe them.
 */
import { b64decode, b64encode, hmac, utf8 } from './_wire';
import { fingerprintSha256, keyStrength, readPublicBlob, shortType } from './_keys';

// ---------------------------------------------------------------- authorized_keys

export const AK_OPTIONS: Record<string, { value: boolean; what: string }> = {
  'agent-forwarding': { value: false, what: 'Allow agent forwarding (undoes restrict).' },
  'cert-authority': { value: false, what: 'The key is a certificate authority: accept user certificates it signed.' },
  command: { value: true, what: 'Run only this command, whatever the client asks for (a forced command).' },
  environment: { value: true, what: 'Set an environment variable (only if PermitUserEnvironment is on in sshd_config).' },
  'expiry-time': { value: true, what: 'Stop accepting the key after this time (YYYYMMDD[HHMM[SS]], local time; Z suffix for UTC).' },
  from: { value: true, what: 'Accept the key only from these client addresses or host names (patterns, ! to exclude).' },
  'no-agent-forwarding': { value: false, what: 'No agent forwarding.' },
  'no-port-forwarding': { value: false, what: 'No -L, -R or -D tunnels.' },
  'no-pty': { value: false, what: 'No terminal: interactive shells are refused.' },
  'no-user-rc': { value: false, what: 'Do not run ~/.ssh/rc.' },
  'no-X11-forwarding': { value: false, what: 'No X11 forwarding.' },
  permitlisten: { value: true, what: 'Allow remote forwarding (-R) only to listen on this [host:]port.' },
  permitopen: { value: true, what: 'Allow local forwarding (-L) only to this host:port.' },
  'port-forwarding': { value: false, what: 'Allow port forwarding (undoes restrict).' },
  principals: { value: true, what: 'With cert-authority: the certificate must name one of these principals.' },
  pty: { value: false, what: 'Allow a terminal (undoes restrict).' },
  'no-touch-required': { value: false, what: 'Security keys: do not require a touch for each login.' },
  'verify-required': { value: false, what: 'Security keys: require PIN or biometric verification.' },
  restrict: { value: false, what: 'Turn off everything (forwarding, terminal, ~/.ssh/rc). Then allow back only what is listed after it.' },
  tunnel: { value: true, what: 'Force this tun device for -w tunnels.' },
  'user-rc': { value: false, what: 'Run ~/.ssh/rc (undoes restrict).' },
  'X11-forwarding': { value: false, what: 'Allow X11 forwarding (undoes restrict).' },
};
const AK_LOWER = new Map(Object.keys(AK_OPTIONS).map((k) => [k.toLowerCase(), k]));

export interface AkOption { name: string; value?: string }
export interface AkLine {
  line: number; raw: string; options: AkOption[]; type: string; key: string; comment: string;
  bits: number; label: string; fingerprint?: string; error?: string; issues: string[];
}

/** Split "a,b="x,y",c" respecting double quotes; returns the options and the rest of the line. */
function splitOptions(s: string): { options: AkOption[]; rest: string } {
  const options: AkOption[] = [];
  let i = 0, name = '', value: string | undefined, inQ = false;
  const push = () => { if (name) options.push(value === undefined ? { name } : { name, value }); name = ''; value = undefined; };
  for (; i < s.length; i++) {
    const c = s[i];
    if (inQ) {
      if (c === '\\' && s[i + 1] === '"') { value += '"'; i++; continue; }
      if (c === '"') { inQ = false; continue; }
      value += c;
      continue;
    }
    if (c === '"' && value !== undefined) { inQ = true; continue; }
    if (c === '=' && value === undefined) { value = ''; continue; }
    if (c === ',') { push(); continue; }
    if (c === ' ' || c === '\t') break;
    if (value !== undefined) value += c; else name += c;
  }
  if (inQ) throw new Error('An option value has an opening quote and no closing quote.');
  push();
  return { options, rest: s.slice(i).trim() };
}

const KEY_START = /^(?:ssh|ecdsa|sk)-[\w.@-]+\s+AAAA/;

export function parseExpiry(v: string): Date | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2})(\d{2})?)?(Z)?$/.exec(v.trim());
  if (!m) return null;
  const [, y, mo, d, h = '00', mi = '00', se = '00', z] = m;
  const parts = [Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(se)] as const;
  return z ? new Date(Date.UTC(...parts)) : new Date(...parts);
}

export async function parseAuthorizedKeys(text: string, now = new Date()): Promise<AkLine[]> {
  const out: AkLine[] = [];
  const lines = text.split(/\r?\n/);
  for (let n = 0; n < lines.length; n++) {
    const raw = lines[n];
    const t = raw.trim();
    if (!t || t.startsWith('#')) continue;
    const row: AkLine = { line: n + 1, raw, options: [], type: '', key: '', comment: '', bits: 0, label: '', issues: [] };
    try {
      let rest = t;
      if (!KEY_START.test(t)) ({ options: row.options, rest } = splitOptions(t));
      const m = /^(\S+)\s+(\S+)(?:\s+(.*))?$/.exec(rest);
      if (!m) throw new Error('No key type and key were found after the options.');
      row.type = m[1]; row.key = m[2]; row.comment = (m[3] ?? '').trim();
      const blob = b64decode(row.key);
      const info = readPublicBlob(blob);
      if (info.type !== row.type) throw new Error(`The line says ${row.type} but the key inside is ${info.type}.`);
      row.bits = info.bits; row.label = shortType(info.type);
      row.fingerprint = await fingerprintSha256(blob);
      const s = keyStrength(info.type, info.bits);
      if (s.level === 'weak' || s.level === 'broken') row.issues.push(s.why);
      for (const o of row.options) {
        const known = AK_LOWER.get(o.name.toLowerCase());
        if (!known) { row.issues.push(`Unknown option "${o.name}": sshd refuses the whole line.`); continue; }
        if (AK_OPTIONS[known].value && o.value === undefined) row.issues.push(`${known} needs a value in double quotes.`);
        if (known === 'expiry-time' && o.value) {
          const d = parseExpiry(o.value);
          if (!d) row.issues.push(`expiry-time "${o.value}" is not YYYYMMDD[HHMM[SS]].`);
          else if (d < now) row.issues.push(`Expired on ${d.toISOString().slice(0, 16).replace('T', ' ')}: sshd no longer accepts this key.`);
        }
      }
      const names = new Set(row.options.map((o) => o.name.toLowerCase()));
      if (names.has('command') && !names.has('restrict') && !names.has('no-port-forwarding')) row.issues.push('A forced command alone still allows port forwarding: add restrict (or no-port-forwarding, no-agent-forwarding, no-X11-forwarding, no-pty).');
      if (names.has('principals') && !names.has('cert-authority')) row.issues.push('principals only has an effect together with cert-authority.');
    } catch (e) {
      row.error = (e as Error).message;
    }
    out.push(row);
  }
  // The same key on two lines: only the first one counts.
  const seen = new Map<string, number>();
  for (const r of out) {
    if (!r.key || r.error) continue;
    const first = seen.get(r.key);
    if (first) r.issues.push(`The same key as line ${first}. sshd uses the first matching line, so this one's options never apply.`);
    else seen.set(r.key, r.line);
  }
  return out;
}

const quoteVal = (v: string) => `"${v.replace(/"/g, '\\"')}"`;
export const formatOptions = (opts: AkOption[]) => opts.map((o) => (o.value === undefined ? o.name : `${o.name}=${quoteVal(o.value)}`)).join(',');
export const formatAkLine = (r: Pick<AkLine, 'options' | 'type' | 'key' | 'comment'>) =>
  [r.options.length ? formatOptions(r.options) : '', r.type, r.key, r.comment].filter(Boolean).join(' ');

export interface Restrictions {
  restrict?: boolean; from?: string; command?: string; expiry?: string; permitopen?: string; permitlisten?: string;
  noPortForwarding?: boolean; noAgentForwarding?: boolean; noX11?: boolean; noPty?: boolean; allowPty?: boolean; allowPortForwarding?: boolean;
}

/** Options for a line from the restriction form, merged with the ones it has (the form's values win). */
export function applyRestrictions(existing: AkOption[], r: Restrictions): AkOption[] {
  const set = new Map(existing.map((o) => [o.name.toLowerCase(), o]));
  const put = (name: string, value?: string) => set.set(name.toLowerCase(), value === undefined ? { name } : { name, value });
  if (r.restrict) put('restrict');
  if (r.noPortForwarding) put('no-port-forwarding');
  if (r.noAgentForwarding) put('no-agent-forwarding');
  if (r.noX11) put('no-X11-forwarding');
  if (r.noPty) put('no-pty');
  if (r.allowPty) put('pty');
  if (r.allowPortForwarding) put('port-forwarding');
  if (r.from?.trim()) put('from', r.from.trim());
  if (r.command?.trim()) put('command', r.command.trim());
  if (r.expiry?.trim()) put('expiry-time', r.expiry.trim().replace(/[\sT:-]/g, ''));
  for (const v of (r.permitopen ?? '').split(/[\s,]+/).filter(Boolean)) set.set(`permitopen:${v}`, { name: 'permitopen', value: v });
  for (const v of (r.permitlisten ?? '').split(/[\s,]+/).filter(Boolean)) set.set(`permitlisten:${v}`, { name: 'permitlisten', value: v });
  // restrict first: options after it re-allow things.
  const list = [...set.values()];
  return [...list.filter((o) => o.name === 'restrict'), ...list.filter((o) => o.name !== 'restrict')];
}

/** Which lines a "1,3-5" list names (empty or "all": every line). */
export function lineSelection(spec: string): (line: number) => boolean {
  const t = spec.trim().toLowerCase();
  if (!t || t === 'all' || t === '*') return () => true;
  const ranges = t.split(/[\s,]+/).filter(Boolean).map((p) => { const [a, b] = p.split('-').map(Number); return [a, Number.isFinite(b) ? b : a] as const; });
  return (n) => ranges.some(([a, b]) => n >= a && n <= b);
}

// ---------------------------------------------------------------- known_hosts

export interface KhLine {
  line: number; raw: string; marker: string; hosts: string; hashed: boolean; type: string; key: string; comment: string;
  label: string; fingerprint?: string; error?: string; issues: string[];
}

export function parseKnownHostsSync(text: string): KhLine[] {
  const out: KhLine[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const t = raw.trim();
    if (!t || t.startsWith('#')) return;
    const parts = t.split(/\s+/);
    const marker = parts[0].startsWith('@') ? parts.shift()! : '';
    const row: KhLine = { line: i + 1, raw, marker, hosts: parts[0] ?? '', hashed: (parts[0] ?? '').startsWith('|1|'), type: parts[1] ?? '', key: parts[2] ?? '', comment: parts.slice(3).join(' '), label: '', issues: [] };
    if (marker && marker !== '@cert-authority' && marker !== '@revoked') row.error = `Unknown marker ${marker}: only @cert-authority and @revoked exist.`;
    else if (parts.length < 3) row.error = 'A line needs host patterns, a key type and a key.';
    out.push(row);
  });
  return out;
}

export async function parseKnownHosts(text: string): Promise<KhLine[]> {
  const rows = parseKnownHostsSync(text);
  for (const r of rows) {
    if (r.error) continue;
    try {
      const blob = b64decode(r.key);
      const info = readPublicBlob(blob);
      if (info.type !== r.type) throw new Error(`The line says ${r.type} but the key inside is ${info.type}.`);
      r.label = shortType(info.type);
      r.fingerprint = await fingerprintSha256(blob);
      if (info.type === 'ssh-dss' || (info.type === 'ssh-rsa' && info.bits < 2048)) r.issues.push(keyStrength(info.type, info.bits).why);
    } catch (e) { r.error = (e as Error).message; }
  }
  // Same host name and key type with different keys: ssh reports "host key has changed" for one of them.
  const byHostType = new Map<string, KhLine>();
  const byExact = new Map<string, KhLine>();
  for (const r of rows) {
    if (r.error || r.marker) continue;
    const exact = `${r.hosts}|${r.type}|${r.key}`;
    const dup = byExact.get(exact);
    if (dup) { r.issues.push(`Duplicate of line ${dup.line}.`); continue; }
    byExact.set(exact, r);
    if (r.hashed) continue;
    for (const h of r.hosts.split(',')) {
      if (/[*?!]/.test(h)) continue;
      const k = `${h.toLowerCase()}|${r.type}`;
      const other = byHostType.get(k);
      if (other && other.key !== r.key) r.issues.push(`${h} also has a different ${shortType(r.type)} key on line ${other.line}: one of them is stale.`);
      else if (other) r.issues.push(`${h} is already listed with this key on line ${other.line}.`);
      else byHostType.set(k, r);
    }
  }
  return rows;
}

/** The name known_hosts stores for a host: "host" on port 22, "[host]:port" otherwise. */
export const khName = (host: string, port = 22) => (port && port !== 22 ? `[${host}]:${port}` : host);

/** Whether one host-pattern field (comma list, ! negation, * and ? wildcards, |1| hashes) names the host. */
export async function khMatches(field: string, host: string, port = 22): Promise<boolean> {
  const name = khName(host.toLowerCase(), port);
  let hit = false;
  for (const raw of field.split(',')) {
    const neg = raw.startsWith('!');
    const pat = neg ? raw.slice(1) : raw;
    let m: boolean;
    if (pat.startsWith('|1|')) {
      const [, , salt, hash] = pat.split('|');
      try { m = b64encode(await hmac('SHA-1', b64decode(salt), utf8(name))) === hash; } catch { m = false; }
    } else {
      const rx = new RegExp(`^${pat.toLowerCase().replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);
      m = rx.test(name);
    }
    if (m && neg) return false;
    hit = hit || m;
  }
  return hit;
}

/** OpenSSH's hashed host name (ssh-keygen -H): |1|base64(salt)|base64(HMAC-SHA1(salt, name)). */
export async function hashHostName(name: string, salt = crypto.getRandomValues(new Uint8Array(20))): Promise<string> {
  return `|1|${b64encode(salt)}|${b64encode(await hmac('SHA-1', salt, utf8(name)))}`;
}

/** The file with every plain host name hashed, one line per name as ssh-keygen -H writes it; wildcard patterns stay as they are. */
export async function hashKnownHosts(text: string): Promise<string> {
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const t = raw.trim();
    const parts = t.split(/\s+/);
    if (!t || t.startsWith('#') || parts[0].startsWith('@') || parts.length < 3) { out.push(raw); continue; }
    const hosts = parts[0].split(',');
    if (hosts.some((h) => /[*?!]/.test(h) || h.startsWith('|1|'))) { out.push(raw); continue; }
    for (const h of hosts) out.push([await hashHostName(h.toLowerCase()), ...parts.slice(1)].join(' '));
  }
  return out.join('\n');
}

export function removalCommands(host: string, port: number, lines: number[], file = '~/.ssh/known_hosts'): { os: string; command: string }[] {
  const name = khName(host, port);
  const arg = port && port !== 22 ? `"${name}"` : name;
  const out = [
    { os: 'Any (OpenSSH)', command: `ssh-keygen -R ${arg}${file !== '~/.ssh/known_hosts' ? ` -f ${file}` : ''}` },
  ];
  if (lines.length) {
    const expr = lines.map((l) => `${l}d`).join(';');
    out.push({ os: 'Linux (these lines only)', command: `sed -i.bak '${expr}' ${file}` });
    out.push({ os: 'macOS (these lines only)', command: `sed -i '' '${expr}' ${file}` });
    out.push({ os: 'Windows PowerShell (these lines only)', command: `$f = "$env:USERPROFILE\\.ssh\\known_hosts"; $skip = @(${lines.join(',')}); $n = 0; (Get-Content $f) | Where-Object { $n++; $skip -notcontains $n } | Set-Content $f` });
  }
  return out;
}
