/** Line diff engine for the Diff screen. Depends only on the `diff` package so it can run inside a Web Worker. */
import { diffArrays, diffChars, diffWordsWithSpace } from 'diff';

export type Whitespace = 'exact' | 'trailing' | 'amount' | 'all';
export type Granularity = 'word' | 'char' | 'line';
export interface DiffOptions { whitespace?: Whitespace; ignoreCase?: boolean; ignoreBlankLines?: boolean; timeoutMs?: number }

/** `same`: on both sides. `del`: only in the original. `add`: only in the changed text. `mod`: a removed line paired with its replacement. */
export interface Row { kind: 'same' | 'del' | 'add' | 'mod'; left: number; right: number; hunk: number }
/** A run of neighbouring changed rows. Counts are in lines; starts are 0-based positions in each side. */
export interface Hunk { id: number; row: number; rows: number; leftStart: number; leftCount: number; rightStart: number; rightCount: number }
export interface LineStats { added: number; removed: number; modified: number; unchanged: number; identical: boolean; similarity: number }
export interface LineDiff { rows: Row[]; hunks: Hunk[]; stats: LineStats; leftCount: number; rightCount: number }

/** Lines of a text. A final line break does not create an empty last line. */
export function splitLines(text: string): string[] {
  if (text === '') return [];
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** What a line is compared as once the ignore options are applied. */
export function lineKey(line: string, o: DiffOptions = {}): string {
  let s = line;
  switch (o.whitespace) {
    case 'trailing': s = s.replace(/[ \t]+$/, ''); break;
    case 'amount': s = s.trim().replace(/\s+/g, ' '); break;
    case 'all': s = s.replace(/\s+/g, ''); break;
    default: break;
  }
  return o.ignoreCase ? s.toLowerCase() : s;
}

/** Compare two texts line by line. Throws when the texts are too different to finish within the time limit. */
export function computeDiff(left: string, right: string, o: DiffOptions = {}): LineDiff {
  const a = splitLines(left), b = splitLines(right);
  const plain = (!o.whitespace || o.whitespace === 'exact') && !o.ignoreCase;
  let ka = plain ? a : a.map((l) => lineKey(l, o));
  let kb = plain ? b : b.map((l) => lineKey(l, o));
  // Blank lines are taken out before comparing and put back afterwards as unchanged rows.
  let mapA: number[] | null = null, mapB: number[] | null = null;
  if (o.ignoreBlankLines) {
    mapA = []; mapB = [];
    const fa: string[] = [], fb: string[] = [];
    ka.forEach((k, i) => { if (k.trim() !== '') { fa.push(k); mapA!.push(i); } });
    kb.forEach((k, i) => { if (k.trim() !== '') { fb.push(k); mapB!.push(i); } });
    ka = fa; kb = fb;
  }
  const parts = diffArrays(ka, kb, { timeout: o.timeoutMs ?? 15_000 } as Parameters<typeof diffArrays>[2]) as unknown as { count?: number; added?: boolean; removed?: boolean; value: string[] }[] | undefined;
  if (!parts) throw new Error('The two texts are too different to compare in a reasonable time. Try smaller sections.');

  const rows: Row[] = [];
  const hunks: Hunk[] = [];
  let li = 0, ri = 0, added = 0, removed = 0, modified = 0, unchanged = 0;
  let open: Hunk | null = null;
  const L = (i: number) => (mapA ? mapA[i] : i), R = (i: number) => (mapB ? mapB[i] : i);
  let nextL = 0, nextR = 0; // real line positions already emitted
  const close = () => { if (open) { open.rows = rows.length - open.row; open = null; } };
  const begin = () => {
    if (!open) { open = { id: hunks.length, row: rows.length, rows: 0, leftStart: nextL, leftCount: 0, rightStart: nextR, rightCount: 0 }; hunks.push(open); }
    return open;
  };
  // Skipped blank lines that sit before the next compared line are shown as context.
  const flushBlanks = (toL: number, toR: number) => {
    while (nextL < toL || nextR < toR) {
      const hasL = nextL < toL, hasR = nextR < toR;
      if (hasL && hasR) { close(); rows.push({ kind: 'same', left: nextL++, right: nextR++, hunk: -1 }); unchanged++; }
      else if (hasL) { close(); rows.push({ kind: 'same', left: nextL++, right: -1, hunk: -1 }); }
      else { close(); rows.push({ kind: 'same', left: -1, right: nextR++, hunk: -1 }); }
    }
  };
  const emitChange = (dels: number, adds: number) => {
    const pairs = Math.min(dels, adds);
    for (let k = 0; k < Math.max(dels, adds); k++) {
      const hasL = k < dels, hasR = k < adds;
      if (mapA) flushBlanks(hasL ? L(li) : nextL, hasR ? R(ri) : nextR);
      const h = begin();
      if (k < pairs) { rows.push({ kind: 'mod', left: L(li++), right: R(ri++), hunk: h.id }); h.leftCount++; h.rightCount++; nextL++; nextR++; modified++; added++; removed++; }
      else if (hasL) { rows.push({ kind: 'del', left: L(li++), right: -1, hunk: h.id }); h.leftCount++; nextL++; removed++; }
      else { rows.push({ kind: 'add', left: -1, right: R(ri++), hunk: h.id }); h.rightCount++; nextR++; added++; }
    }
  };
  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    const n = part.count ?? part.value.length;
    if (part.removed) {
      const next = parts[p + 1];
      if (next?.added) { emitChange(n, next.count ?? next.value.length); p++; } else emitChange(n, 0);
    } else if (part.added) emitChange(0, n);
    else {
      for (let k = 0; k < n; k++) {
        if (mapA) flushBlanks(L(li), R(ri));
        close();
        rows.push({ kind: 'same', left: L(li++), right: R(ri++), hunk: -1 });
        nextL++; nextR++; unchanged++;
      }
    }
  }
  if (mapA) flushBlanks(a.length, b.length);
  close();
  const total = a.length + b.length;
  return {
    rows, hunks, leftCount: a.length, rightCount: b.length,
    stats: { added, removed, modified, unchanged, identical: added === 0 && removed === 0, similarity: total ? (2 * unchanged) / total : 1 },
  };
}

export interface Span { text: string; changed: boolean }

/** Mark the parts of a replaced line that actually changed, by word or by character. */
export function inlineSpans(a: string, b: string, granularity: Granularity, ignoreCase = false): { left: Span[]; right: Span[] } {
  const whole = { left: [{ text: a, changed: true }], right: [{ text: b, changed: true }] };
  if (granularity === 'line' || a.length + b.length > 20_000) return whole;
  const opts = { ignoreCase, timeout: 250 } as never;
  const parts = (granularity === 'char' ? diffChars(a, b, opts) : diffWordsWithSpace(a, b, opts)) as unknown as { added?: boolean; removed?: boolean; value: string }[] | undefined;
  if (!parts) return whole;
  const left: Span[] = [], right: Span[] = [];
  let ai = 0, bi = 0, common = 0;
  const push = (list: Span[], text: string, changed: boolean) => {
    if (!text) return;
    const last = list[list.length - 1];
    if (last && last.changed === changed) last.text += text; else list.push({ text, changed });
  };
  for (const p of parts) {
    const n = p.value.length;
    // Text is taken from each side by position so an ignored case difference still shows that side's own letters.
    if (p.added) { push(right, b.slice(bi, bi + n), true); bi += n; }
    else if (p.removed) { push(left, a.slice(ai, ai + n), true); ai += n; }
    else { push(left, a.slice(ai, ai + n), false); push(right, b.slice(bi, bi + n), false); ai += n; bi += n; if (p.value.trim()) common += n; }
  }
  // Two lines with almost nothing in common read better as one removed and one added line.
  if (common * 5 < Math.min(a.trim().length, b.trim().length)) return whole;
  return { left, right };
}

/** Copy one changed block across: `toRight` puts the original lines into the changed text, `toLeft` the other way round. */
export function applyHunk(leftLines: string[], rightLines: string[], h: Hunk, dir: 'toRight' | 'toLeft'): string[] {
  if (dir === 'toRight') return [...rightLines.slice(0, h.rightStart), ...leftLines.slice(h.leftStart, h.leftStart + h.leftCount), ...rightLines.slice(h.rightStart + h.rightCount)];
  return [...leftLines.slice(0, h.leftStart), ...rightLines.slice(h.rightStart, h.rightStart + h.rightCount), ...leftLines.slice(h.leftStart + h.leftCount)];
}

/** A unified patch built from the comparison, so ignored differences stay out of it. Context lines come from the original. */
export function patchFromDiff(d: LineDiff, leftLines: string[], rightLines: string[], nameA = 'original', nameB = 'changed', context = 3): string {
  if (d.stats.identical) return '';
  const out = [`--- ${nameA}`, `+++ ${nameB}`];
  const { rows } = d;
  // Expand every hunk by the context and merge the ones that touch.
  const ranges: [number, number][] = [];
  for (const h of d.hunks) {
    const from = Math.max(0, h.row - context), to = Math.min(rows.length, h.row + h.rows + context);
    const last = ranges[ranges.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to); else ranges.push([from, to]);
  }
  for (const [from, to] of ranges) {
    const body: string[] = [];
    let l0 = -1, r0 = -1, ln = 0, rn = 0;
    const adds: string[] = [];
    const flush = () => { body.push(...adds); adds.length = 0; };
    for (let i = from; i < to; i++) {
      const r = rows[i];
      if (r.left >= 0 && l0 < 0) l0 = r.left;
      if (r.right >= 0 && r0 < 0) r0 = r.right;
      if (r.kind === 'same' && r.left >= 0 && r.right >= 0) { flush(); body.push(` ${leftLines[r.left]}`); ln++; rn++; }
      else {
        if (r.left >= 0) { body.push(`-${leftLines[r.left]}`); ln++; }
        if (r.right >= 0) { adds.push(`+${rightLines[r.right]}`); rn++; }
      }
    }
    flush();
    // An empty side is written as line 0, as diff tools do.
    const before = (side: 'left' | 'right') => { for (let i = from - 1; i >= 0; i--) if (rows[i][side] >= 0) return rows[i][side] + 1; return 0; };
    const ls = ln ? l0 + 1 : before('left'), rs = rn ? r0 + 1 : before('right');
    out.push(`@@ -${ls},${ln} +${rs},${rn} @@`, ...body);
  }
  return `${out.join('\n')}\n`;
}

/** The three lists for the summary: lines only in the original, replaced lines, and lines only in the changed text. */
export function summarize(d: LineDiff, leftLines: string[], rightLines: string[], limit = 2000) {
  const removed: { line: number; text: string }[] = [], added: { line: number; text: string }[] = [];
  const changed: { left: number; right: number; before: string; after: string }[] = [];
  for (const r of d.rows) {
    if (r.kind === 'del' && removed.length < limit) removed.push({ line: r.left + 1, text: leftLines[r.left] });
    else if (r.kind === 'add' && added.length < limit) added.push({ line: r.right + 1, text: rightLines[r.right] });
    else if (r.kind === 'mod' && changed.length < limit) changed.push({ left: r.left + 1, right: r.right + 1, before: leftLines[r.left], after: rightLines[r.right] });
  }
  return { removed, changed, added };
}

// ---------- moved lines ----------

export interface Move { id: number; leftStart: number; rightStart: number; count: number }
export interface Moves { list: Move[]; /** Move id for each left line that was moved away, by line index. */ left: Map<number, number>; /** Move id for each right line that was moved in. */ right: Map<number, number> }

/**
 * Finds blocks of lines that were removed in one place and added, unchanged, in another. Only lines the
 * comparison reports as removed or added take part. A block counts as moved when it is at least two lines with
 * some substance, or one long line: single short lines such as "}" or "return;" recur everywhere and would give
 * false matches.
 */
export function findMoves(d: LineDiff, leftLines: string[], rightLines: string[], o: DiffOptions = {}): Moves {
  const removed = new Set<number>(), added: number[] = [];
  for (const r of d.rows) {
    if (r.kind === 'del' || r.kind === 'mod') removed.add(r.left);
    if (r.kind === 'add' || r.kind === 'mod') added.push(r.right);
  }
  const keyL = (i: number) => lineKey(leftLines[i] ?? '', o).trim(), keyR = (i: number) => lineKey(rightLines[i] ?? '', o).trim();
  const where = new Map<string, number[]>();
  for (const i of removed) { const k = keyL(i); if (!k) continue; const at = where.get(k); if (at) at.push(i); else where.set(k, [i]); }
  const addedSet = new Set(added), usedL = new Set<number>(), usedR = new Set<number>();
  const out: Moves = { list: [], left: new Map(), right: new Map() };
  for (const start of added) {
    if (usedR.has(start)) continue;
    const k = keyR(start);
    const candidates = k ? where.get(k) : undefined;
    if (!candidates) continue;
    let best = 0, bestAt = -1, bestWeight = 0;
    for (const c of candidates) {
      if (usedL.has(c)) continue;
      let n = 0, weight = 0;
      while (removed.has(c + n) && addedSet.has(start + n) && !usedL.has(c + n) && !usedR.has(start + n) && keyL(c + n) === keyR(start + n)) { weight += keyL(c + n).replace(/\s+/g, '').length; n++; }
      // Trailing blank lines do not belong to the block.
      while (n > 0 && !keyL(c + n - 1)) n--;
      if (n > best || (n === best && weight > bestWeight)) { best = n; bestAt = c; bestWeight = weight; }
    }
    if (bestAt < 0 || !((best >= 2 && bestWeight >= 8) || bestWeight >= 24)) continue;
    const id = out.list.length;
    out.list.push({ id, leftStart: bestAt, rightStart: start, count: best });
    for (let n = 0; n < best; n++) { usedL.add(bestAt + n); usedR.add(start + n); out.left.set(bestAt + n, id); out.right.set(start + n, id); }
  }
  return out;
}
