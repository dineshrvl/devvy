import { describeJsonError, sortKeys } from './_json';

export * from './_diffCore';

export interface PrepareOptions { json?: boolean; trimTrailing?: boolean; ignoreCase?: boolean }
export interface Prepared { left: string; right: string; error?: { side: 'Original' | 'Changed'; message: string } }

/** Sorted keys and two-space indentation, so only real changes in the data show up as differences. */
export function normalizeJson(text: string): string {
  if (!text.trim()) return '';
  let value: unknown;
  try { value = JSON.parse(text); } catch (e) { throw new Error(describeJsonError(text, e as Error)); }
  return JSON.stringify(sortKeys(value), null, 2);
}

/** Apply the chosen clean-ups to both sides before they are compared. */
export function prepare(left: string, right: string, o: PrepareOptions = {}): Prepared {
  let l = left.replace(/\r\n?/g, '\n'), r = right.replace(/\r\n?/g, '\n');
  if (o.json) {
    try { l = normalizeJson(l); } catch (e) { return { left: l, right: r, error: { side: 'Original', message: (e as Error).message } }; }
    try { r = normalizeJson(r); } catch (e) { return { left: l, right: r, error: { side: 'Changed', message: (e as Error).message } }; }
  }
  if (o.trimTrailing) { l = l.replace(/[ \t]+$/gm, ''); r = r.replace(/[ \t]+$/gm, ''); }
  if (o.ignoreCase) { l = l.toLowerCase(); r = r.toLowerCase(); }
  return { left: l, right: r };
}

export interface DiffStats { added: number; removed: number; unchanged: number; identical: boolean }

export async function diffStats(left: string, right: string): Promise<DiffStats> {
  const { diffLines } = await import('diff');
  let added = 0, removed = 0, unchanged = 0;
  for (const part of diffLines(left, right)) {
    const n = part.count ?? part.value.split('\n').length - (part.value.endsWith('\n') ? 1 : 0);
    if (part.added) added += n; else if (part.removed) removed += n; else unchanged += n;
  }
  return { added, removed, unchanged, identical: added === 0 && removed === 0 };
}

export async function unifiedPatch(left: string, right: string, nameA = 'original', nameB = 'changed'): Promise<string> {
  const { createTwoFilesPatch } = await import('diff');
  const nl = (s: string) => (s && !s.endsWith('\n') ? `${s}\n` : s);
  return createTwoFilesPatch(nameA, nameB, nl(left), nl(right), '', '', { context: 3 });
}
