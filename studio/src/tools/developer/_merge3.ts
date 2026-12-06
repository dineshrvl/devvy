/**
 * Three-way merge of text by lines (the diff3 algorithm that git, Mercurial and the diff3 command use).
 * Base is the common ancestor; mine and theirs are two edits of it. A region changed on one side only, or
 * changed the same way on both, is merged automatically. A region changed differently on both sides is a conflict.
 */
import { computeDiff, splitLines } from './_diffCore';

export type Region =
  | { kind: 'same'; lines: string[] }
  /** Merged automatically. `from` says whose lines were taken. */
  | { kind: 'auto'; from: 'mine' | 'theirs' | 'both'; lines: string[]; base: string[] }
  | { kind: 'conflict'; id: number; mine: string[]; base: string[]; theirs: string[] };
export type Choice = 'mine' | 'theirs' | 'mine-theirs' | 'theirs-mine' | 'base';
export interface Merge3 { regions: Region[]; conflicts: number; auto: { mine: number; theirs: number; both: number } }

const same = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);
/** For each base line, the line of the other text it matches in the longest common subsequence, or -1. */
function matches(base: string, other: string, n: number): Int32Array {
  const m = new Int32Array(n).fill(-1);
  for (const r of computeDiff(base, other).rows) if (r.kind === 'same' && r.left >= 0 && r.right >= 0) m[r.left] = r.right;
  return m;
}

export function merge3(baseText: string, mineText: string, theirsText: string): Merge3 {
  const O = splitLines(baseText), A = splitLines(mineText), B = splitLines(theirsText);
  const mA = matches(baseText, mineText, O.length), mB = matches(baseText, theirsText, O.length);
  const regions: Region[] = [];
  const out: Merge3 = { regions, conflicts: 0, auto: { mine: 0, theirs: 0, both: 0 } };
  const unstable = (mine: string[], base: string[], theirs: string[]) => {
    if (!mine.length && !base.length && !theirs.length) return;
    if (same(mine, theirs)) { if (same(mine, base)) pushSame(mine); else { regions.push({ kind: 'auto', from: 'both', lines: mine, base }); out.auto.both++; } }
    else if (same(mine, base)) { regions.push({ kind: 'auto', from: 'theirs', lines: theirs, base }); out.auto.theirs++; }
    else if (same(theirs, base)) { regions.push({ kind: 'auto', from: 'mine', lines: mine, base }); out.auto.mine++; }
    else {
      // Lines that both sides kept at the start and end of the region are not part of the disagreement.
      let head = 0;
      while (head < mine.length && head < theirs.length && mine[head] === theirs[head]) head++;
      let tail = 0;
      while (tail < mine.length - head && tail < theirs.length - head && mine[mine.length - 1 - tail] === theirs[theirs.length - 1 - tail]) tail++;
      if (head) pushSame(mine.slice(0, head));
      regions.push({ kind: 'conflict', id: out.conflicts++, mine: mine.slice(head, mine.length - tail), base, theirs: theirs.slice(head, theirs.length - tail) });
      if (tail) pushSame(mine.slice(mine.length - tail));
    }
  };
  const pushSame = (lines: string[]) => {
    if (!lines.length) return;
    const last = regions[regions.length - 1];
    if (last?.kind === 'same') last.lines.push(...lines); else regions.push({ kind: 'same', lines: lines.slice() });
  };
  let o = 0, a = 0, b = 0;
  for (;;) {
    let n = 0;
    while (o + n < O.length && mA[o + n] === a + n && mB[o + n] === b + n) n++;
    if (n) { pushSame(O.slice(o, o + n)); o += n; a += n; b += n; continue; }
    let next = o;
    while (next < O.length && (mA[next] < a || mB[next] < b)) next++;
    if (next >= O.length) { unstable(A.slice(a), O.slice(o), B.slice(b)); break; }
    unstable(A.slice(a, mA[next]), O.slice(o, next), B.slice(b, mB[next]));
    o = next; a = mA[next]; b = mB[next];
  }
  return out;
}

export interface MergeLabels { mine?: string; base?: string; theirs?: string }
/**
 * The merged text. A conflict with a choice is replaced by the chosen lines; one without is written with
 * git-style conflict markers (diff3 style, with the base between ||||||| and =======).
 */
export function mergedText(m: Merge3, choices: Record<number, Choice> = {}, labels: MergeLabels = {}, trailingNewline = true): { text: string; unresolved: number; conflictLines: Map<number, number> } {
  const lines: string[] = [];
  const conflictLines = new Map<number, number>();
  let unresolved = 0;
  for (const r of m.regions) {
    if (r.kind === 'same' || r.kind === 'auto') { lines.push(...r.lines); continue; }
    conflictLines.set(r.id, lines.length + 1);
    const c = choices[r.id];
    if (c === 'mine') lines.push(...r.mine);
    else if (c === 'theirs') lines.push(...r.theirs);
    else if (c === 'mine-theirs') lines.push(...r.mine, ...r.theirs);
    else if (c === 'theirs-mine') lines.push(...r.theirs, ...r.mine);
    else if (c === 'base') lines.push(...r.base);
    else {
      unresolved++;
      lines.push(`<<<<<<< ${labels.mine ?? 'mine'}`, ...r.mine, `||||||| ${labels.base ?? 'base'}`, ...r.base, '=======', ...r.theirs, `>>>>>>> ${labels.theirs ?? 'theirs'}`);
    }
  }
  return { text: lines.join('\n') + (lines.length && trailingNewline ? '\n' : ''), unresolved, conflictLines };
}
