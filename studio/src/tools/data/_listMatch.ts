/**
 * Fuzzy matching of two lists (names, companies, addresses) and fuzzy dedupe within one list, for
 * Reconcile & Match. Builds on the same column lookup as Join two files and the same normalising,
 * similarity and clustering as the reconcile engine (_fuzzy.ts). Pure; runs in a worker for large files.
 */
import { columnIndex, type Table } from './_csv';
import { clusterValues, FuzzyIndex, ratio as ratioOf, tokenSortKey, type ClusterMethod } from './_fuzzy';
import { parseNumberList, type Sheet } from './_reconcile';

const cols = (t: Table, refs: string, label: string) => {
  const list = refs.split(',').map((r) => r.trim()).filter(Boolean);
  if (!list.length) throw new Error(`Name the column to match on in ${label}. Its columns are: ${t.columns.join(', ')}`);
  return list.map((r) => columnIndex(t, r));
};
const joined = (r: string[], c: number[]) => c.map((i) => r[i] ?? '').join(' ').trim();

export interface FuzzyMatchJob {
  a: Table; b: Table;
  /** Column(s) of each list to compare, comma-separated; several are joined with a space (first and last name). */
  keyA: string; keyB?: string;
  /** Lowest similarity (0 to 100) to suggest a pair. */
  threshold?: number;
  /** Drop Inc, Ltd, GmbH and the like before comparing. */
  legal?: boolean;
  /** Each row of B matches at most one row of A. Off: B works as a lookup table, as VLOOKUP does. */
  oneToOne?: boolean;
  /** Suggestions at or above this score are accepted without review. */
  acceptAbove?: number;
  accept?: string; reject?: string;
}
export interface MatchListOutput {
  summary: { label: string; value: string; hint?: string }[];
  sheets: { matched: Sheet; suggested: Sheet; unmatchedA: Sheet; unmatchedB: Sheet; joined: Sheet };
  counts: { exact: number; accepted: number; pending: number; rejected: number; unmatchedA: number; unmatchedB: number };
}

export function fuzzyMatchTables(job: FuzzyMatchJob): MatchListOutput {
  const { a, b } = job;
  const ka = cols(a, job.keyA, 'list A'), kb = cols(b, job.keyB?.trim() ? job.keyB : job.keyA, 'list B');
  const threshold = Math.min(100, Math.max(1, job.threshold ?? 85)), norm = { legal: !!job.legal }, oneToOne = job.oneToOne !== false;
  const keyA = a.rows.map((r) => tokenSortKey(joined(r, ka), norm)), keyB = b.rows.map((r) => tokenSortKey(joined(r, kb), norm));
  const usedB = new Uint8Array(b.rows.length);
  const best: ({ j: number; score: number; exact: boolean } | null)[] = new Array(a.rows.length).fill(null);

  // Same after normalising: case, accents, punctuation, word order (and legal forms when asked).
  const byKey = new Map<string, number[]>();
  keyB.forEach((k, j) => { if (!k) return; const l = byKey.get(k); if (l) l.push(j); else byKey.set(k, [j]); });
  keyA.forEach((k, i) => {
    if (!k) return;
    const l = byKey.get(k);
    if (!l) return;
    const j = oneToOne ? l.find((x) => !usedB[x]) : l[0];
    if (j === undefined) return;
    usedB[j] = 1; best[i] = { j, score: 100, exact: true };
  });
  // Similar: trigram candidates, scored, best pairs first.
  const index = new FuzzyIndex(keyB);
  const cands: { i: number; j: number; score: number }[] = [];
  keyA.forEach((k, i) => {
    if (!k || best[i]) return;
    for (const j of index.candidates(k, 8, oneToOne ? (id) => !!usedB[id] : undefined)) {
      const s = ratioOf(k, keyB[j], threshold);
      if (s >= threshold) cands.push({ i, j, score: s });
    }
  });
  cands.sort((x, y) => y.score - x.score || x.i - y.i || x.j - y.j);
  const pend: { i: number; j: number; score: number }[] = [];
  for (const c of cands) {
    if (best[c.i] || (oneToOne && usedB[c.j])) continue;
    usedB[c.j] = 1; best[c.i] = { j: c.j, score: c.score, exact: false }; pend.push(c);
  }
  pend.sort((x, y) => x.i - y.i);
  const accept = parseNumberList(job.accept, pend.length), reject = parseNumberList(job.reject, pend.length);
  const acceptAbove = job.acceptAbove ?? 101;
  const status = pend.map((p, k) => {
    const n = k + 1;
    if (reject === 'all' || reject.has(n)) return 'rejected';
    if (accept === 'all' || accept.has(n) || p.score >= acceptAbove) return 'accepted';
    return 'pending';
  });
  const pendOf = new Map(pend.map((p, k) => [p.i, k]));
  pend.forEach((p, k) => { if (status[k] === 'rejected') best[p.i] = null; });

  const colsA = a.columns.map((c) => `A: ${c}`), colsB = b.columns.map((c) => `B: ${c}`);
  const matchedRows: string[][] = [];
  best.forEach((m, i) => {
    if (!m) return;
    const k = m.exact ? -1 : pendOf.get(i)!;
    if (!m.exact && status[k] !== 'accepted') return;
    matchedRows.push([String(i + 2), String(m.j + 2), m.exact ? 'Same after normalising' : `Suggestion ${k + 1}, accepted`, String(m.score), ...a.rows[i], ...b.rows[m.j]]);
  });
  const suggestedRows = pend.map((p, k) => [String(k + 1), status[k], String(p.score), joined(a.rows[p.i], ka), joined(b.rows[p.j], kb), String(p.i + 2), String(p.j + 2), ...a.rows[p.i], ...b.rows[p.j]]);
  const matchedA = new Set<number>(), matchedB = new Set<number>();
  best.forEach((m, i) => { if (m) { matchedA.add(i); matchedB.add(m.j); } });
  const onlyA = a.rows.map((r, i) => [String(i + 2), ...r]).filter((_, i) => !matchedA.has(i));
  const onlyB = b.rows.map((r, j) => [String(j + 2), ...r]).filter((_, j) => !matchedB.has(j));
  // A with its match (accepted, exact, or still to review) beside it: the file to take away.
  const joinedRows = a.rows.map((r, i) => {
    const m = best[i];
    const k = m && !m.exact ? pendOf.get(i)! : -1;
    const how = !m ? '' : m.exact ? 'exact' : status[k] === 'accepted' ? 'accepted' : 'to review';
    return [...r, how, m ? String(m.score) : '', ...(m ? b.rows[m.j] : b.columns.map(() => ''))];
  });
  const exact = best.filter((m) => m?.exact).length;
  const counts = { exact, accepted: status.filter((s) => s === 'accepted').length, pending: status.filter((s) => s === 'pending').length, rejected: status.filter((s) => s === 'rejected').length, unmatchedA: onlyA.length, unmatchedB: onlyB.length };
  return {
    summary: [
      { label: 'Matched', value: String(exact + counts.accepted), hint: `${exact} the same after normalising, ${counts.accepted} accepted suggestions` },
      { label: 'Suggested pairs to review', value: String(counts.pending), hint: `similarity ${threshold} or more; ${counts.rejected} rejected` },
      { label: 'Only in A', value: String(onlyA.length) },
      { label: 'Only in B', value: String(onlyB.length) },
      { label: 'Compared', value: `A: ${ka.map((i) => a.columns[i]).join(' + ')}`, hint: `B: ${kb.map((i) => b.columns[i]).join(' + ')}` },
    ],
    sheets: {
      matched: { name: 'Matched', columns: ['A row', 'B row', 'How', 'Score', ...colsA, ...colsB], rows: matchedRows },
      suggested: { name: 'Suggested', columns: ['Suggestion', 'Status', 'Score', 'A value', 'B value', 'A row', 'B row', ...colsA, ...colsB], rows: suggestedRows },
      unmatchedA: { name: 'Only in A', columns: ['Row', ...a.columns], rows: onlyA },
      unmatchedB: { name: 'Only in B', columns: ['Row', ...b.columns], rows: onlyB },
      joined: { name: 'A with matches', columns: [...a.columns, 'Match', 'Score', ...b.columns.map((c) => (a.columns.includes(c) ? `${c} (B)` : c))], rows: joinedRows },
    },
    counts,
  };
}

export interface DedupeJob {
  t: Table;
  /** Column(s) to compare, comma-separated; several are joined with a space. */
  column: string;
  method?: ClusterMethod;
  threshold?: number;
  legal?: boolean;
  /** Cluster numbers to keep apart (not the same thing after all). */
  reject?: string;
  /** Write the representative into the compared column instead of adding a column. */
  replace?: boolean;
}
export interface DedupeOutput {
  summary: { label: string; value: string; hint?: string }[];
  sheets: { clusters: Sheet; rows: Sheet };
  counts: { clusters: number; rowsInClusters: number; distinct: number };
}

export function dedupeTable(job: DedupeJob): DedupeOutput {
  const { t } = job;
  const c = cols(t, job.column, 'the file');
  const values = t.rows.map((r) => joined(r, c));
  const res = clusterValues(values, { method: job.method, threshold: job.threshold, legal: job.legal });
  // Only clusters with more than one spelling or more than one row are duplicates; the rest are unique values.
  const dupes = res.clusters.filter((k) => k.variants.length > 1 || k.rows > 1);
  const rejected = parseNumberList(job.reject, res.clusters.length);
  const keptApart = (id: number) => rejected === 'all' || rejected.has(id);
  const byId = new Map(res.clusters.map((k) => [k.id, k]));
  const clusterRows: string[][] = [];
  for (const k of dupes) {
    if (k.variants.length < 2) continue;
    k.variants.forEach((v, n) => clusterRows.push([n ? '' : String(k.id), n ? '' : (keptApart(k.id) ? 'kept apart' : 'merge'), n ? '' : String(k.rows), n ? '' : k.representative, v.value, String(v.rows), String(v.score)]));
  }
  const single = c.length === 1 ? c[0] : -1;
  const rows = t.rows.map((r, i) => {
    const id = res.clusterOf[i];
    const k = id ? byId.get(id)! : null;
    const apart = k && keptApart(k.id);
    const rep = !k ? '' : apart ? values[i] : k.representative;
    const cluster = !k ? '' : apart ? `${k.id}.${k.variants.findIndex((v) => v.value === values[i].trim()) + 1}` : String(k.id);
    const size = !k ? '' : apart ? String(k.variants.find((v) => v.value === values[i].trim())?.rows ?? 1) : String(k.rows);
    if (job.replace && single >= 0) { const out = [...r]; if (rep) out[single] = rep; return [...out, cluster, size]; }
    return [...r, cluster, size, rep];
  });
  const columns = job.replace && single >= 0 ? [...t.columns, 'Cluster', 'Cluster size'] : [...t.columns, 'Cluster', 'Cluster size', 'Representative'];
  const fuzzy = dupes.filter((k) => k.variants.length > 1);
  const rowsInClusters = dupes.reduce((s, k) => s + k.rows, 0);
  return {
    summary: [
      { label: 'Clusters of different spellings', value: String(fuzzy.length), hint: `${fuzzy.reduce((s, k) => s + k.variants.length, 0)} spellings to review` },
      { label: 'Rows that have a duplicate', value: String(rowsInClusters), hint: `${dupes.length - fuzzy.length} values repeated exactly` },
      { label: 'Distinct values', value: String(res.clusters.reduce((s, k) => s + k.variants.length, 0)), hint: `${res.clusters.length} after merging clusters` },
      { label: 'Compared', value: c.map((i) => t.columns[i]).join(' + ') },
    ],
    sheets: {
      clusters: { name: 'Clusters', columns: ['Cluster', 'Decision', 'Rows', 'Representative', 'Spelling', 'Rows with it', 'Similarity'], rows: clusterRows },
      rows: { name: 'Rows with cluster', columns, rows },
    },
    counts: { clusters: fuzzy.length, rowsInClusters, distinct: res.clusters.length },
  };
}
