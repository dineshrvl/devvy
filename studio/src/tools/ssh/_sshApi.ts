/**
 * The live SSH tools' calls to the local engine (backend/studio/ssh_routes.py), and the server list
 * they share: saved SSH servers from Connections, plus servers typed or pasted as CSV.
 *
 * Host keys: these tools never let the engine trust a new server on its own. A server is reached
 * with knownHosts "strict" until the person has seen its fingerprint (from /probe) and confirmed it;
 * then "accept-new" with that fingerprint, so the engine remembers it only if the key is the same.
 * A changed key is always refused.
 */
import { api } from '~/platform/api';
import { readConnections, resolveConnection } from '~/legacy/lib/connections';

export type Auth = 'agent' | 'keyfile' | 'password' | 'key';
export interface SshHost {
  id: string; name: string; host: string; port: number; user: string; auth: Auth;
  keyFile?: string; password?: string; privateKey?: string; passphrase?: string;
  /** From Connections (secrets resolved when used), or typed here. */
  source: 'connection' | 'adhoc';
}

export interface Target {
  host: string; port: number; user: string; auth: Auth; password: string; privateKey: string; keyFile: string; passphrase: string;
  knownHosts: 'accept-new' | 'strict'; timeout: number; expectFingerprint: string;
}

const CONFIRMED = 'devvy:ssh:confirmed-host-keys';
const hostKeyId = (h: { host: string; port: number }) => (h.port && h.port !== 22 ? `[${h.host}]:${h.port}` : h.host);

/** Fingerprints the person confirmed in this browser (not secret: they are public). */
export function confirmedFingerprint(h: { host: string; port: number }): string {
  try { return (JSON.parse(localStorage.getItem(CONFIRMED) || '{}') as Record<string, string>)[hostKeyId(h)] ?? ''; } catch { return ''; }
}
export function confirmFingerprint(h: { host: string; port: number }, fp: string): void {
  let all: Record<string, string> = {};
  try { all = JSON.parse(localStorage.getItem(CONFIRMED) || '{}'); } catch { /* start again */ }
  all[hostKeyId(h)] = fp;
  localStorage.setItem(CONFIRMED, JSON.stringify(all));
}

export function target(h: SshHost, timeout = 30): Target {
  const resolved = h.source === 'connection' ? resolveConnection(h).value : h;
  const fp = confirmedFingerprint(h);
  return {
    host: resolved.host.trim(), port: Math.round(Number(resolved.port) || 22), user: (resolved.user ?? '').trim(), auth: resolved.auth,
    password: resolved.password ?? '', privateKey: resolved.privateKey ?? '', keyFile: (resolved.keyFile ?? '').trim(), passphrase: resolved.passphrase ?? '',
    knownHosts: fp ? 'accept-new' : 'strict', expectFingerprint: fp, timeout: Math.min(600, Math.max(1, timeout)),
  };
}

export function savedHosts(): SshHost[] {
  const list = readConnections<any[]>('ssh_hosts', []);
  return (Array.isArray(list) ? list : []).filter((c) => c && c.host).map((c) => ({
    id: `conn:${c.id}`, name: String(c.name || c.host), host: String(c.host), port: Number(c.port) || 22, user: String(c.user ?? ''),
    auth: (['agent', 'keyfile', 'password', 'key'].includes(c.auth) ? c.auth : 'agent') as Auth,
    keyFile: c.keyFile, password: c.password, privateKey: c.privateKey, passphrase: c.passphrase, source: 'connection' as const,
  }));
}

/**
 * Servers from text: one per line, `user@host:port`, or CSV with a header naming host and optionally
 * name, user, port, auth, keyFile. Secrets are never read from CSV.
 */
export function parseHostList(text: string, defaults: { user?: string; auth?: Auth; keyFile?: string } = {}): { hosts: SshHost[]; errors: string[] } {
  const rows = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  const hosts: SshHost[] = [], errors: string[] = [];
  if (!rows.length) return { hosts, errors };
  const head = rows[0].toLowerCase().split(/[,;\t]/).map((s) => s.trim());
  const isCsv = head.includes('host') || head.includes('hostname');
  const make = (name: string, hostPart: string, user: string, port: number, auth?: string, keyFile?: string, line = 0) => {
    const host = hostPart.trim();
    if (!/^[A-Za-z0-9_.:%-]+$/.test(host) || host.length > 253) { errors.push(`Line ${line}: "${hostPart}" is not a host name or address.`); return; }
    if (!(port >= 1 && port <= 65535)) { errors.push(`Line ${line}: port ${port} is not valid.`); return; }
    hosts.push({ id: `adhoc:${user}@${host}:${port}`, name: name || host, host, port, user: user || defaults.user || '',
      auth: (['agent', 'keyfile', 'password', 'key'].includes(String(auth)) ? auth : defaults.auth ?? 'agent') as Auth,
      keyFile: keyFile || defaults.keyFile || '', source: 'adhoc' });
  };
  if (isCsv) {
    const col = (n: string) => head.indexOf(n);
    rows.slice(1).forEach((r, i) => {
      const c = r.split(/[,;\t]/).map((s) => s.trim().replace(/^"(.*)"$/, '$1'));
      const get = (...names: string[]) => { for (const n of names) if (col(n) >= 0) return c[col(n)] ?? ''; return ''; };
      make(get('name', 'alias'), get('host', 'hostname'), get('user', 'username'), Number(get('port') || 22), get('auth'), get('keyfile', 'identityfile', 'key'), i + 2);
    });
  } else {
    rows.forEach((r, i) => {
      for (const word of r.split(/[\s,]+/).filter(Boolean)) {
        const m = /^(?:([^@\s]+)@)?(\[[^\]]+\]|[^:\s]+)(?::(\d+))?$/.exec(word);
        if (!m) { errors.push(`Line ${i + 1}: cannot read "${word}".`); continue; }
        make('', m[2].replace(/^\[|\]$/g, ''), m[1] ?? '', Number(m[3] || 22), undefined, undefined, i + 1);
      }
    });
  }
  const seen = new Set<string>();
  return { hosts: hosts.filter((h) => (seen.has(h.id) ? false : (seen.add(h.id), true))), errors };
}

export interface ExecResult { stdout: string; stderr: string; exitCode: number | null; durationMs: number; timedOut: boolean; truncated: boolean }
export const sshExec = (t: Target, command: string, signal?: AbortSignal) => api.json<ExecResult>('POST', '/studio/ssh/exec', { ...t, command }, signal);

export interface ProbeStep { id: string; ok: boolean; ms?: number; text: string }
export interface ProbeResult {
  steps: ProbeStep[]; hints: string[]; banner: string;
  hostKey: { type: string; fingerprint: string; known: 'match' | 'changed' | 'new' } | null;
  authMethods: string[]; offered: Partial<Record<'kex' | 'hostKey' | 'cipher' | 'mac' | 'compression', string[]>>;
  negotiated: Partial<Record<'kex' | 'hostKey' | 'cipher' | 'mac', string>>;
  login: { ok: boolean; ms?: number; text: string } | null;
}
export const sshProbe = (t: Target, login: boolean, signal?: AbortSignal) => api.json<ProbeResult>('POST', '/studio/ssh/probe', { ...t, login }, signal);

export interface SftpEntry { name: string; type: 'dir' | 'file' | 'link' | 'other'; size: number; mode: string; mtime: number; link?: string; linkType?: string }
export const sftp = {
  list: (t: Target, path: string, signal?: AbortSignal) => api.json<{ cwd: string; entries: SftpEntry[]; truncated: boolean }>('POST', '/studio/ssh/sftp/list', { ...t, path }, signal),
  mkdir: (t: Target, path: string) => api.json('POST', '/studio/ssh/sftp/mkdir', { ...t, path }),
  rename: (t: Target, path: string, to: string) => api.json('POST', '/studio/ssh/sftp/rename', { ...t, path, to }),
  remove: (t: Target, path: string) => api.json('POST', '/studio/ssh/sftp/delete', { ...t, path }),
  chmod: (t: Target, path: string, mode: string) => api.json('POST', '/studio/ssh/sftp/chmod', { ...t, path, mode }),
  read: (t: Target, path: string) => api.json<{ text: string; size: number }>('POST', '/studio/ssh/sftp/read', { ...t, path }),
  write: (t: Target, path: string, text: string) => api.json<{ size: number }>('POST', '/studio/ssh/sftp/write', { ...t, path, text }),
  upload: (t: Target, remotePath: string, contentBase64: string) => api.json<{ size: number }>('POST', '/studio/ssh/upload', { ...t, remotePath, contentBase64 }),
  download: (t: Target, remotePath: string) => api.json<{ name: string; size: number; contentBase64: string }>('POST', '/studio/ssh/download', { ...t, remotePath }),
};

/** The message of a refused call, without the engine's status prefix. */
export const errText = (e: unknown) => String((e as Error)?.message ?? e).replace(/^\d{3} /, '');
/** The engine refused because the server is not known yet. */
export const needsTrust = (e: unknown) => /not a known server/i.test(errText(e));

/** Group identical outputs: [{output, hosts}] with the most common first. */
export function groupOutputs<T extends { host: string; text: string }>(rows: T[]): { text: string; hosts: string[] }[] {
  const by = new Map<string, string[]>();
  for (const r of rows) by.set(r.text, [...(by.get(r.text) ?? []), r.host]);
  return [...by.entries()].map(([text, hosts]) => ({ text, hosts })).sort((a, b) => b.hosts.length - a.hosts.length);
}

/** Run `fn` on every item, at most `limit` at a time, in order of the list. */
export async function pool<T>(items: T[], limit: number, fn: (item: T, i: number) => Promise<void>, signal?: AbortSignal): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length && !signal?.aborted) {
      const i = next++;
      await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
}
