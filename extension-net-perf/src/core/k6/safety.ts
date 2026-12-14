/**
 * Load testing a server you do not own is an attack. Before a run bigger than a smoke test against a
 * host that is not this computer or a private network, the user confirms once per host that they own it
 * or may test it. These are the pure parts: which hosts a test reaches and which of them need asking.
 */
import { isIP } from 'node:net';
import type { TestSpec } from './model';
import { isSmokeSized } from './profiles';

/** Hosts of a test's steps (placeholders resolved from the variables where possible). */
export function hostsOfSpec(spec: TestSpec, vars: Record<string, string> = {}): string[] {
  const env = { ...Object.fromEntries(spec.env.map((e) => [e.name, e.value])), ...vars };
  const fill = (s: string) => s.replace(/\{\{\s*(?:env\.)?([\w.-]+)\s*\}\}/g, (_m, n: string) => env[n] ?? '');
  const out = new Set<string>();
  for (const s of spec.steps) {
    const raw = fill(s.type === 'grpc' ? s.address : s.url);
    const h = s.type === 'grpc' ? hostOfAddress(raw) : hostOfUrl(raw);
    if (h) out.add(h);
  }
  return [...out];
}

/** Hosts a script reaches: URLs written in it (http, https, ws, wss) and the variables' values. */
export function hostsOfScript(script: string, vars: Record<string, string> = {}): string[] {
  const out = new Set<string>();
  const text = `${script}\n${Object.values(vars).join('\n')}`;
  for (const m of text.matchAll(/\b(?:https?|wss?):\/\/[^\s'"`<>)]+/gi)) { const h = hostOfUrl(m[0]); if (h) out.add(h); }
  for (const m of script.matchAll(/\.connect\(\s*['"]([^'"]+)['"]/g)) { const h = /^\w+:\/\//.test(m[1]) ? hostOfUrl(m[1]) : hostOfAddress(m[1]); if (h) out.add(h); }
  return [...out];
}

export function hostOfUrl(u: string): string {
  try { return new URL(u).hostname.replace(/^\[|\]$/g, '').toLowerCase(); } catch { return ''; }
}

export function hostOfAddress(a: string): string {
  const s = a.trim().replace(/^\w+:\/\/\/*/, '');
  const m = /^\[([^\]]+)\]/.exec(s);
  if (m) return m[1].toLowerCase();
  return s.split('/')[0].replace(/:\d+$/, '').toLowerCase();
}

/** This computer or a private network: loopback, RFC 1918, link-local, ULA, CGNAT, and local-only names. */
export function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  if (!h) return false;
  if (h === 'localhost' || /\.(localhost|local|internal|lan|home\.arpa|test)$/.test(h) || h === 'host.docker.internal') return true;
  const v = isIP(h);
  if (v === 4) {
    const [a, b] = h.split('.').map(Number);
    return a === 127 || a === 10 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  }
  if (v === 6) {
    if (h === '::1' || h === '::') return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(h);
    if (mapped) return isPrivateHost(mapped[1]);
    return /^f[cd][0-9a-f]{2}:/.test(h) || /^fe[89ab][0-9a-f]:/.test(h);
  }
  return false;
}

/** The hosts to ask about: none for a smoke-sized run; else public hosts not confirmed before. */
export function hostsNeedingConfirmation(hosts: string[], smokeSized: boolean, confirmed: string[]): string[] {
  if (smokeSized) return [];
  const ok = new Set(confirmed.map((h) => h.toLowerCase()));
  return hosts.filter((h) => !isPrivateHost(h) && !ok.has(h.toLowerCase()));
}

export function specNeedsConfirmation(spec: TestSpec, confirmed: string[], vars: Record<string, string> = {}): string[] {
  return hostsNeedingConfirmation(hostsOfSpec(spec, vars), isSmokeSized(spec.load), confirmed);
}
