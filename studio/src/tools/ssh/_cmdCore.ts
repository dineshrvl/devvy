/**
 * Shared pieces of the SSH command builders and parser: what a built command looks like, the flag
 * tables' shape, a getopt that keeps unknown flags instead of dropping them, and word helpers.
 */
import { join, quote, shellOf, type Os, type Shell } from './_shell';

export type V = Record<string, any>;
export type Family = 'ssh' | 'scp' | 'rsync' | 'sftp' | 'sshfs' | 'ssh-keygen' | 'ssh-copy-id' | 'ssh-add' | 'ssh-keyscan' | 'none';

export interface Explain { token: string; text: string; unknown?: boolean }
export interface Warn { level: 'danger' | 'warn' | 'info'; text: string }
export interface Extra { title: string; code: string }
export interface Fwd { kind: 'L' | 'R' | 'D'; bind: string; listen: string; host: string; port: string }
export interface TunnelModel { hops: string[]; forwards: Fwd[]; target: string }
export interface Built {
  command: string;
  explain: Explain[];
  warnings: Warn[];
  extras: Extra[];
  /** Plain-language "after running this" sentences. */
  plain: string[];
  tunnel?: TunnelModel;
}

/** A piece of a command: its words (unquoted) and what they do. */
export interface Part { words: string[]; text: string }

export class CmdBuilder {
  parts: Part[] = [];
  warnings: Warn[] = [];
  extras: Extra[] = [];
  plain: string[] = [];
  constructor(readonly os: Os, readonly program: string, programText: string) { this.parts.push({ words: [program], text: programText }); }
  get shell(): Shell { return shellOf(this.os); }
  add(words: (string | number)[], text: string) { this.parts.push({ words: words.map(String), text }); return this; }
  warn(level: Warn['level'], text: string) { if (!this.warnings.some((w) => w.text === text)) this.warnings.push({ level, text }); return this; }
  done(tunnel?: TunnelModel, prefix = ''): Built {
    const sh = this.shell;
    const command = prefix + this.parts.map((p) => join(p.words, sh)).join(' ');
    return { command, explain: this.parts.map((p) => ({ token: join(p.words, sh), text: p.text })), warnings: this.warnings, extras: this.extras, plain: this.plain, tunnel };
  }
}

export interface FlagSpec { arg?: boolean; text: string }
export interface Flag { flag: string; arg?: string; known: boolean }

/**
 * Short-option parsing as getopt(3) does it ("-avz", "-p22", "-p 22"). Unknown letters are kept as
 * unknown flags. `permute`: options may follow positionals (GNU style); otherwise the first positional
 * ends them, except that `restartAfterFirst` lets options follow the first positional once (OpenSSH's ssh).
 */
export function getopt(words: string[], spec: Record<string, FlagSpec>, o: { permute?: boolean; restartAfterFirst?: boolean } = {}) {
  const flags: Flag[] = [];
  const positionals: string[] = [];
  let i = 0, stop = false;
  for (; i < words.length; i++) {
    const w = words[i];
    if (stop || w === '-' || !w.startsWith('-')) {
      positionals.push(w);
      if (!stop && !o.permute && !(o.restartAfterFirst && positionals.length === 1)) { positionals.push(...words.slice(i + 1)); break; }
      continue;
    }
    if (w === '--') { stop = true; continue; }
    for (let j = 1; j < w.length; j++) {
      const c = w[j];
      const s = spec[c];
      if (!s) { flags.push({ flag: `-${c}`, known: false }); continue; }
      if (s.arg) {
        let arg = w.slice(j + 1);
        if (!arg) { if (i + 1 < words.length) arg = words[++i]; else { flags.push({ flag: `-${c}`, known: true }); break; } }
        flags.push({ flag: `-${c}`, arg, known: true });
        break;
      }
      flags.push({ flag: `-${c}`, known: true });
    }
  }
  return { flags, positionals };
}

export const lines = (s: unknown): string[] => String(s ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
export const num = (s: unknown): string => { const t = String(s ?? '').trim(); return /^\d+$/.test(t) ? t : ''; };
export const yes = (v: string | undefined) => /^(yes|true|on)$/i.test(String(v ?? '').trim());
export const q = (v: string, os: Os) => quote(v, shellOf(os));

/** "[user@]host" or "ssh://[user@]host[:port]". `@` in a user name is allowed: the last @ splits. */
export function splitDest(dest: string): { user: string; host: string; port: string } {
  let d = dest.trim(), port = '';
  const uri = /^(?:ssh|sftp|scp):\/\/([^/]*)(\/.*)?$/i.exec(d);
  if (uri) {
    d = uri[1];
    const pm = /^(.*?):(\d+)$/.exec(d);
    if (pm && !/^\[.*\]$/.test(d)) { d = pm[1]; port = pm[2]; }
  }
  const at = d.lastIndexOf('@');
  return { user: at >= 0 ? d.slice(0, at) : '', host: at >= 0 ? d.slice(at + 1) : d, port };
}
export const dest = (user: string, host: string) => `${user ? `${user}@` : ''}${host || 'host'}`;

/** Split a forward spec on colons, keeping [IPv6] brackets together. */
export function splitColons(s: string): string[] {
  const out: string[] = [];
  let cur = '', br = false;
  for (const c of s) {
    if (c === '[') br = true;
    if (c === ']') br = false;
    if (c === ':' && !br) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  out.push(cur);
  return out.map((p) => p.replace(/^\[(.*)\]$/, '$1'));
}
export const bracket = (h: string) => (h.includes(':') ? `[${h}]` : h);

/** -L / -R spec ("[bind:]listen:host:port", or "[bind:]listen host:port" in -o form) or -D ("[bind:]port"). */
export function parseForward(kind: Fwd['kind'], spec: string): Fwd | null {
  const t = spec.trim().replace(/^"(.*)"$/, '$1');
  if (kind === 'D' || (kind === 'R' && splitColons(t.replace(/\s+/, ':')).length <= 2)) {
    const p = splitColons(t);
    if (p.length > 2 || !/^\d+$/.test(p[p.length - 1])) return null;
    return { kind, bind: p.length === 2 ? p[0] : '', listen: p[p.length - 1], host: '', port: '' };
  }
  const p = splitColons(t.replace(/\s+/, ':'));
  if (p.length === 3 && /^\d+$/.test(p[0]) && /^\d+$/.test(p[2])) return { kind, bind: '', listen: p[0], host: p[1], port: p[2] };
  if (p.length === 4 && /^\d+$/.test(p[1]) && /^\d+$/.test(p[3])) return { kind, bind: p[0], listen: p[1], host: p[2], port: p[3] };
  return null;
}
export function forwardSpec(f: Fwd, oForm = false): string {
  const l = `${f.bind ? `${bracket(f.bind)}:` : ''}${f.listen}`;
  if (f.kind === 'D' || !f.host) return l;
  return oForm ? `${l} ${bracket(f.host)}:${f.port}` : `${l}:${bracket(f.host)}:${f.port}`;
}

export function forwardText(f: Fwd): string {
  const where = f.bind && !['localhost', '127.0.0.1', '::1'].includes(f.bind) ? `${f.bind === '*' || f.bind === '0.0.0.0' ? 'every network interface' : f.bind}` : 'localhost only';
  if (f.kind === 'L') return `Local forward: listen on port ${f.listen} of this computer (${where}) and send each connection through SSH to ${f.host}:${f.port}, as seen from the server.`;
  if (f.kind === 'R') return f.host
    ? `Remote forward: the server listens on port ${f.listen} (${f.bind ? where : 'its localhost only, unless GatewayPorts allows more'}) and sends each connection back through SSH to ${f.host}:${f.port}, as seen from this computer.`
    : `Remote SOCKS proxy: the server listens on port ${f.listen} as a SOCKS proxy whose connections leave from this computer.`;
  return `Dynamic forward: a SOCKS5 proxy on port ${f.listen} of this computer (${where}); each connection through it leaves from the server.`;
}

export const WEB_PORTS = new Set(['80', '443', '3000', '5000', '5173', '8000', '8080', '8443', '8888', '9000', '9090', '15672', '5601', '3001']);
export const SERVICE: Record<string, string> = { 22: 'SSH', 80: 'HTTP', 443: 'HTTPS', 3306: 'MySQL', 5432: 'PostgreSQL', 6379: 'Redis', 27017: 'MongoDB', 9200: 'Elasticsearch', 5672: 'RabbitMQ', 1433: 'SQL Server', 1521: 'Oracle', 3389: 'Remote Desktop', 5900: 'VNC', 8080: 'HTTP', 8443: 'HTTPS', 2375: 'Docker API', 6443: 'Kubernetes API', 9090: 'Prometheus', 3000: 'web app', 5601: 'Kibana', 15672: 'RabbitMQ admin', 11211: 'memcached', 9092: 'Kafka', 2181: 'ZooKeeper' };
