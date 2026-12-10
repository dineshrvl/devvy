/** The http(s) URL at a column of a line: the one the cursor is in, else the first on the line. */
const URL_RE = /https?:\/\/[^\s"'`<>()[\]{}]+/gi;

export function urlAt(line: string, column: number): string | undefined {
  let first: string | undefined;
  for (const m of line.matchAll(URL_RE)) {
    const url = m[0].replace(/[.,;:!?]+$/, '');
    const start = m.index ?? 0;
    first ??= url;
    if (column >= start && column <= start + url.length) return url;
  }
  return first;
}
