/**
 * Syntax colours for the rows of the diff. Monaco (already loaded for the editors on the screen) tokenises the
 * whole text once and returns HTML whose spans carry its theme classes (mtk1, mtk5 ...); that is parsed into
 * per-line segments, which the row renderer overlays with the changed-word highlight.
 */
import type { Span } from './_diffCore';

export interface Seg { text: string; cls: string }
/** Above this many characters a side is shown without colours, to keep typing responsive. */
export const COLOUR_LIMIT = 400_000;

const unescape = (s: string) => s.replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/ /g, ' ');

/** Monaco's colorize() output, one list of segments per line. */
export function parseColorized(html: string): Seg[][] {
  return html.split(/<br\s*\/?>/).map((line) => {
    const segs: Seg[] = [];
    for (const m of line.matchAll(/<span class="([^"]*)">([^<]*)<\/span>/g)) {
      const text = unescape(m[2]);
      if (!text) continue;
      const cls = m[1].split(/\s+/).filter((c) => /^mtk/.test(c)).join(' ');
      const last = segs[segs.length - 1];
      if (last && last.cls === cls) last.text += text; else segs.push({ text, cls });
    }
    return segs;
  });
}

/** Tokenise a text in a language. Null when the language is plain text, the text is too large, or Monaco is not available. */
export async function colourLines(text: string, language: string): Promise<Seg[][] | null> {
  if (!text || language === 'plaintext' || text.length > COLOUR_LIMIT) return null;
  try {
    const { monaco } = await import('~/workbench/monaco');
    return parseColorized(await monaco.editor.colorize(text, language, { tabSize: 4 }));
  } catch { return null; }
}

export interface Piece { text: string; cls: string; changed: boolean }
/**
 * One line as pieces carrying both a colour class and whether the piece is a changed word. The colours are used
 * only when they describe exactly this line (Monaco expands tabs, so a line with tabs falls back to plain).
 */
export function paintLine(line: string, segs: Seg[] | undefined, spans: Span[] | null | undefined): Piece[] {
  let colour: Seg[] = [{ text: line, cls: '' }];
  if (segs && segs.length) { let joined = ''; for (const s of segs) joined += s.text; if (joined === line) colour = segs; }
  const change: Span[] = spans && spans.length && spans.map((s) => s.text).join('') === line ? spans : [{ text: line, changed: false }];
  const out: Piece[] = [];
  let ci = 0, co = 0, si = 0, so = 0;
  while (ci < colour.length && si < change.length) {
    const n = Math.min(colour[ci].text.length - co, change[si].text.length - so);
    if (n > 0) out.push({ text: colour[ci].text.slice(co, co + n), cls: colour[ci].cls, changed: change[si].changed });
    co += n; so += n;
    if (co >= colour[ci].text.length) { ci++; co = 0; }
    if (so >= change[si].text.length) { si++; so = 0; }
  }
  return out;
}
