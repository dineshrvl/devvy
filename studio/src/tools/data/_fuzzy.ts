/**
 * Fuzzy text keys for Reconcile & Match: normalising names, token-sort similarity, a trigram index that
 * finds likely matches among 100,000+ values without comparing every pair, and clustering for dedupe
 * (key collision, n-gram fingerprint, phonetic and similarity, as OpenRefine names them). Pure; runs in a worker.
 */

/** Legal-form and filler words dropped when "Ignore legal suffixes" is on: Acme Inc. = ACME, Inc = Acme Ltd. */
const LEGAL = new Set([
  'inc', 'incorporated', 'ltd', 'limited', 'llc', 'llp', 'lp', 'plc', 'pvt', 'private', 'pte', 'co', 'corp', 'corporation', 'company', 'cie',
  'gmbh', 'ag', 'kg', 'ug', 'sa', 'sas', 'sarl', 'srl', 'spa', 'bv', 'nv', 'oy', 'ab', 'as', 'asa', 'aps', 'kk', 'pty', 'sl', 'sdn', 'bhd',
  'the', 'and', 'et', 'und', 'y',
]);

export interface NormOptions { legal?: boolean }

/** Lower case, accents folded, & read as "and", punctuation turned into spaces; legal forms dropped when asked. */
export function normTokens(s: string, o: NormOptions = {}): string[] {
  const t = String(s ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/&/g, ' and ')
    .replace(/(\p{L})\.(?=\p{L}\.)/gu, '$1').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (!t) return [];
  const tokens = t.split(' ');
  if (!o.legal) return tokens;
  const kept = tokens.filter((w) => !LEGAL.has(w));
  return kept.length ? kept : tokens;
}
/** Tokens sorted: word order no longer matters. */
export const tokenSortKey = (s: string, o: NormOptions = {}) => normTokens(s, o).sort().join(' ');
/** Unique tokens sorted (OpenRefine's fingerprint): order, case, punctuation and repeats no longer matter. */
export const fingerprint = (s: string, o: NormOptions = {}) => [...new Set(normTokens(s, o))].sort().join(' ');
/** Sorted unique character n-grams of the text without spaces: catches spacing and small typos ("Mc Donald" / "McDonald"). */
export function ngramFingerprint(s: string, n = 2, o: NormOptions = {}): string {
  const t = normTokens(s, o).join('');
  if (t.length <= n) return t;
  const g = new Set<string>();
  for (let i = 0; i + n <= t.length; i++) g.add(t.slice(i, i + n));
  return [...g].sort().join('');
}

const SOUNDEX: Record<string, string> = {};
for (const [d, letters] of [['1', 'bfpv'], ['2', 'cgjkqsxz'], ['3', 'dt'], ['4', 'l'], ['5', 'mn'], ['6', 'r']] as const) for (const c of letters) SOUNDEX[c] = d;
/** American Soundex of one word ("Robert" and "Rupert" are R163); digits are kept as they are. */
export function soundex(word: string): string {
  const w = word.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!w) return '';
  if (/^\d+$/.test(w)) return w;
  let out = w[0].toUpperCase(), last = SOUNDEX[w[0]] ?? '';
  for (let i = 1; i < w.length && out.length < 4; i++) {
    const c = w[i], d = SOUNDEX[c] ?? '';
    if (d && d !== last) out += d;
    if (c !== 'h' && c !== 'w') last = d;
  }
  return out.padEnd(4, '0');
}
export const phoneticKey = (s: string, o: NormOptions = {}) => [...new Set(normTokens(s, o).map(soundex))].sort().join(' ');

/** Levenshtein distance; stops early and returns max + 1 once the distance must exceed `max`. */
export function levenshtein(a: string, b: string, max = Infinity): number {
  if (a === b) return 0;
  if (a.length > b.length) [a, b] = [b, a];
  const la = a.length, lb = b.length;
  if (lb - la > max) return max + 1;
  if (!la) return lb;
  let prev = new Uint32Array(la + 1), cur = new Uint32Array(la + 1);
  for (let i = 0; i <= la; i++) prev[i] = i;
  for (let j = 1; j <= lb; j++) {
    cur[0] = j;
    let rowMin = j;
    const cb = b.charCodeAt(j - 1);
    for (let i = 1; i <= la; i++) {
      const cost = a.charCodeAt(i - 1) === cb ? 0 : 1;
      const v = Math.min(prev[i] + 1, cur[i - 1] + 1, prev[i - 1] + cost);
      cur[i] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    [prev, cur] = [cur, prev];
  }
  return prev[la];
}
/** Similarity of two strings, 0 to 100: 100 minus the edit distance as a share of the longer one. */
export function ratio(a: string, b: string, atLeast = 0): number {
  if (a === b) return 100;
  const len = Math.max(a.length, b.length);
  if (!len) return 100;
  const max = Math.floor((len * (100 - atLeast)) / 100 + 1e-9);
  const d = levenshtein(a, b, max);
  return d > max ? 0 : Math.round(100 * (1 - d / len));
}
/** Token-sort similarity of two raw strings (normalised here). */
export const similarity = (a: string, b: string, o: NormOptions = {}) => ratio(tokenSortKey(a, o), tokenSortKey(b, o));

/**
 * Finds the values most like a query among many, by counting shared three-letter pieces (trigrams),
 * then scoring only the best few candidates. Very common trigrams are skipped so 100,000 names stay fast.
 */
export class FuzzyIndex {
  private grams = new Map<string, number[]>();
  private counts: Int32Array;
  readonly keys: string[];
  /** `budget`: most index entries read for one query. */
  constructor(keys: string[], private budget = 6000) {
    this.keys = keys;
    this.counts = new Int32Array(keys.length);
    keys.forEach((k, id) => { if (k) for (const g of trigrams(k)) { const l = this.grams.get(g); if (l) l.push(id); else this.grams.set(g, [id]); } });
  }
  /** Ids of the values sharing the most trigrams with `q`, best first. */
  candidates(q: string, limit = 8, skip?: (id: number) => boolean): number[] {
    if (!q) return [];
    const lists = [...trigrams(q)].map((g) => this.grams.get(g)).filter((l): l is number[] => !!l);
    if (!lists.length) return [];
    // Rarest trigrams first, until the work budget is spent: common ones ("ing", " th") say little and cost the most.
    lists.sort((x, y) => x.length - y.length);
    const use: number[][] = [];
    let work = 0;
    for (const l of lists) {
      if (use.length >= 3 && work + l.length > this.budget) break;
      const part = l.length > this.budget ? l.slice(0, this.budget) : l;
      use.push(part); work += part.length;
    }
    const touched: number[] = [];
    const c = this.counts;
    for (const l of use) for (const id of l) { if (c[id] === 0) touched.push(id); c[id]++; }
    const need = Math.max(1, Math.ceil(use.length * 0.25));
    const out: { id: number; n: number }[] = [];
    for (const id of touched) { if (c[id] >= need && !(skip && skip(id))) out.push({ id, n: c[id] }); c[id] = 0; }
    out.sort((x, y) => y.n - x.n || x.id - y.id);
    return out.slice(0, limit).map((x) => x.id);
  }
  /** The best value scoring at least `threshold` (0 to 100) against `q`, by token-sort similarity of the stored keys. */
  best(q: string, threshold: number, skip?: (id: number) => boolean, limit = 8): { id: number; score: number } | null {
    let best: { id: number; score: number } | null = null;
    for (const id of this.candidates(q, limit, skip)) {
      const s = ratio(q, this.keys[id], threshold);
      if (s >= threshold && (!best || s > best.score)) best = { id, score: s };
    }
    return best;
  }
}
function trigrams(k: string): Set<string> {
  const s = ` ${k} `;
  const out = new Set<string>();
  for (let i = 0; i + 3 <= s.length; i++) out.add(s.slice(i, i + 3));
  return out;
}

// ---- clustering ----------------------------------------------------------------------------------

export type ClusterMethod = 'similarity' | 'fingerprint' | 'ngram' | 'phonetic';
export interface Cluster {
  /** 1-based, largest cluster first. */
  id: number;
  /** The most common spelling (the first seen on a tie). */
  representative: string;
  /** Distinct spellings with how many rows use each, most common first, and their similarity to the representative. */
  variants: { value: string; rows: number; score: number }[];
  rows: number;
}
export interface Clustering { clusters: Cluster[]; /** Per input value: its cluster id, or 0 when empty. */ clusterOf: Int32Array }

/** Group values that are probably the same thing. Each distinct spelling joins one cluster; single spellings form clusters of their own. */
export function clusterValues(values: string[], o: { method?: ClusterMethod; threshold?: number; legal?: boolean; signal?: { aborted?: boolean } } = {}): Clustering {
  const method = o.method ?? 'similarity', threshold = o.threshold ?? 88, norm = { legal: !!o.legal };
  const distinct = new Map<string, { n: number; first: number }>();
  values.forEach((v, i) => { const k = String(v ?? '').trim(); if (!k) return; const d = distinct.get(k); if (d) d.n++; else distinct.set(k, { n: 1, first: i }); });
  const raw = [...distinct.keys()];
  const keyOf = (s: string) => (method === 'ngram' ? ngramFingerprint(s, 2, norm) : method === 'phonetic' ? phoneticKey(s, norm) : fingerprint(s, norm));
  const keys = raw.map(keyOf);
  // Union-find over distinct spellings.
  const parent = Int32Array.from(raw.keys());
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const union = (a: number, b: number) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb); };
  const byKey = new Map<string, number>();
  keys.forEach((k, i) => { const j = byKey.get(k); if (j === undefined) byKey.set(k, i); else union(i, j); });
  if (method === 'similarity') {
    const uniq = [...byKey.entries()];
    const index = new FuzzyIndex(uniq.map(([k]) => k));
    uniq.forEach(([k, i], u) => {
      if (o.signal?.aborted) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' });
      for (const c of index.candidates(k, 10, (id) => id <= u)) {
        if (ratio(k, index.keys[c], threshold) >= threshold) union(i, uniq[c][1]);
      }
    });
  }
  const groups = new Map<number, number[]>();
  raw.forEach((_, i) => { const r = find(i); const g = groups.get(r); if (g) g.push(i); else groups.set(r, [i]); });
  const list = [...groups.values()].map((members) => {
    members.sort((a, b) => distinct.get(raw[b])!.n - distinct.get(raw[a])!.n || distinct.get(raw[a])!.first - distinct.get(raw[b])!.first);
    const rep = raw[members[0]], repKey = tokenSortKey(rep, norm);
    return {
      members, rows: members.reduce((s, m) => s + distinct.get(raw[m])!.n, 0), first: distinct.get(rep)!.first,
      representative: rep,
      variants: members.map((m) => ({ value: raw[m], rows: distinct.get(raw[m])!.n, score: m === members[0] ? 100 : ratio(repKey, tokenSortKey(raw[m], norm)) })),
    };
  });
  list.sort((a, b) => b.members.length - a.members.length || b.rows - a.rows || a.first - b.first);
  const idOf = new Map<string, number>();
  const clusters: Cluster[] = list.map((g, i) => { for (const v of g.variants) idOf.set(v.value, i + 1); return { id: i + 1, representative: g.representative, variants: g.variants, rows: g.rows }; });
  const clusterOf = new Int32Array(values.length);
  values.forEach((v, i) => { clusterOf[i] = idOf.get(String(v ?? '').trim()) ?? 0; });
  return { clusters, clusterOf };
}
