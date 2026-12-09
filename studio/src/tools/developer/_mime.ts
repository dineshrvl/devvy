/** Media type lookup over the bundled mime-db list (loaded on first use). */
export interface MimeRow { type: string; extensions: string[]; compressible?: boolean; charset?: string; source?: string }

let mimeCache: MimeRow[] | null = null;
export async function mimeTable(): Promise<MimeRow[]> {
  if (!mimeCache) {
    const db = (await import('mime-db/db.json')).default as unknown as Record<string, { extensions?: string[]; compressible?: boolean; charset?: string; source?: string }>;
    mimeCache = Object.entries(db).map(([type, v]) => ({ type, extensions: v.extensions ?? [], compressible: v.compressible, charset: v.charset, source: v.source }));
  }
  return mimeCache;
}

// Registered types first, vendor and experimental types last.
const rank = (r: MimeRow) => (r.source === 'iana' ? 0 : r.source === 'apache' ? 1 : 2) + (/\/(x-|vnd\.)/.test(r.type) ? 1 : 0);

/** Look up by extension ("png", ".png", "photo.png"), by full type, or by any part of a type. */
export async function mimeLookup(q: string, onlyWithExt = false): Promise<MimeRow[]> {
  const all = (await mimeTable()).filter((r) => !onlyWithExt || r.extensions.length);
  const s = q.trim().toLowerCase();
  if (!s) return all.filter((r) => r.extensions.length);
  if (s.includes('/')) return all.filter((r) => r.type.includes(s));
  const ext = s.includes('.') ? s.slice(s.lastIndexOf('.') + 1) : s;
  const exact = all.filter((r) => r.extensions.includes(ext));
  if (exact.length) return exact.sort((a, b) => rank(a) - rank(b));
  return all.filter((r) => r.type.includes(s) || r.extensions.some((e) => e.includes(s)));
}
