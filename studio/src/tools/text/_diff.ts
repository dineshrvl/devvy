/** Pure diff helpers for the Text Diff view. */
import { diffArrays, diffWordsWithSpace } from 'diff';

export interface DiffOptions { ignoreCase?: boolean; ignoreWhitespace?: boolean; context?: number }
export interface DiffStats { added: number; removed: number; unchanged: number; identical: boolean; similarity: number }
export interface LineOp { type: ' ' | '-' | '+'; text: string }

const toLines = (s: string) => { const t = s.replace(/\r\n?/g, '\n'); return t === '' ? [] : t.replace(/\n$/, '').split('\n'); };

/** Line-by-line edit script from `a` to `b`. */
export function lineOps(a: string, b: string, o: DiffOptions = {}): LineOp[] {
  const key = (l: string) => { let k = o.ignoreWhitespace ? l.replace(/\s+/g, ' ').trim() : l; if (o.ignoreCase) k = k.toLowerCase(); return k; };
  const plainCompare = !o.ignoreCase && !o.ignoreWhitespace;
  const parts = diffArrays(toLines(a), toLines(b), plainCompare ? {} : { comparator: (x, y) => key(x) === key(y) });
  const ops: LineOp[] = [];
  for (const p of parts) for (const text of p.value) ops.push({ type: p.added ? '+' : p.removed ? '-' : ' ', text });
  return ops;
}

export function diffStats(a: string, b: string, o: DiffOptions = {}): DiffStats {
  let added = 0, removed = 0, unchanged = 0;
  for (const op of lineOps(a, b, o)) { if (op.type === '+') added++; else if (op.type === '-') removed++; else unchanged++; }
  const total = unchanged * 2 + added + removed;
  return { added, removed, unchanged, identical: added + removed === 0, similarity: total ? (unchanged * 2) / total : 1 };
}

/** A unified diff (the format used by `diff -u` and git). Empty string when there are no differences. */
export function unifiedDiff(a: string, b: string, o: DiffOptions & { nameA?: string; nameB?: string } = {}): string {
  const ops = lineOps(a, b, o);
  const ctx = Math.max(0, o.context ?? 3);
  const changed = ops.map((op, i) => (op.type === ' ' ? -1 : i)).filter((i) => i >= 0);
  if (!changed.length) return '';
  // Group changes whose context windows touch into one hunk.
  const groups: [number, number][] = [];
  for (const i of changed) {
    const last = groups[groups.length - 1];
    if (last && i - last[1] <= ctx * 2 + 1) last[1] = i; else groups.push([i, i]);
  }
  // Line numbers in each file before every op.
  const posA: number[] = [], posB: number[] = [];
  let la = 0, lb = 0;
  for (const op of ops) { posA.push(la); posB.push(lb); if (op.type !== '+') la++; if (op.type !== '-') lb++; }
  const out = [`--- ${o.nameA ?? 'original'}`, `+++ ${o.nameB ?? 'changed'}`];
  for (const [first, last] of groups) {
    const from = Math.max(0, first - ctx), to = Math.min(ops.length - 1, last + ctx);
    const slice = ops.slice(from, to + 1);
    const lenA = slice.filter((x) => x.type !== '+').length, lenB = slice.filter((x) => x.type !== '-').length;
    const range = (start: number, len: number) => (len === 1 ? `${start + 1}` : `${len === 0 ? start : start + 1},${len}`);
    out.push(`@@ -${range(posA[from], lenA)} +${range(posB[from], lenB)} @@`);
    for (const op of slice) out.push(`${op.type}${op.text}`);
  }
  return out.join('\n') + '\n';
}

/** Words added and removed, for the summary line. */
export function wordChanges(a: string, b: string): { added: number; removed: number } {
  let added = 0, removed = 0;
  for (const p of diffWordsWithSpace(a.replace(/\r\n?/g, '\n'), b.replace(/\r\n?/g, '\n'))) {
    const n = (p.value.match(/\S+/g) ?? []).length;
    if (p.added) added += n; else if (p.removed) removed += n;
  }
  return { added, removed };
}
