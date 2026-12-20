/**
 * Extra hosts a preview (the playground, an HTML output, another frame in a Devvy view) may load
 * from: the devvy.previewHosts setting. Kept free of the `vscode` module so it can be tested on
 * its own. The app's copy of the same rules is studio/src/lib/previewHosts.ts.
 */

/**
 * One setting entry as a CSP source: an origin (scheme, host and optional port), https only,
 * except http on this computer (localhost and 127.0.0.1). Anything else - another scheme, a path,
 * a query, credentials, a wildcard - is rejected, not trimmed: the setting says where, not what.
 */
export function previewHost(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const s = raw.trim();
  if (!s || s.length > 300) return undefined;
  let u: URL;
  try { u = new URL(s); } catch { return undefined; }
  if (u.username || u.password || u.search || u.hash || u.pathname !== '/') return undefined;
  if (!u.hostname || u.hostname.includes('*')) return undefined;
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return undefined;
  // origin is lower-case and drops a default port (https://CDN.Example:443 -> https://cdn.example).
  return u.origin;
}

/** The valid entries of a devvy.previewHosts value (an array, or a comma or newline separated list), without repeats. */
export function previewHostList(raw: unknown): string[] {
  const entries = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[\s,]+/) : [];
  const out: string[] = [];
  for (const e of entries) {
    const h = previewHost(e);
    if (h && !out.includes(h)) out.push(h);
  }
  return out;
}
