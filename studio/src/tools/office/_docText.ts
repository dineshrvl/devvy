/**
 * HTML from a document reader (Word, OpenDocument, RTF, email) to Markdown and plain text, shared by the
 * converters so every format gives the same kind of Markdown and text. Import inside `run`.
 */

/** Turndown with GitHub tables and strikethrough, which the base library leaves as HTML. */
export async function htmlToMarkdown(html: string): Promise<string> {
  const { default: Turndown } = await import('turndown');
  const td = new Turndown({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*', hr: '---' });
  td.addRule('strike', { filter: ['del', 's'] as any, replacement: (c) => `~~${c}~~` });
  td.addRule('table', {
    filter: 'table',
    replacement: (_c, node) => {
      const el = node as HTMLElement;
      const rows = Array.from(el.querySelectorAll('tr')).filter((tr) => tr.closest('table') === el).map((tr) => Array.from(tr.children).filter((c) => /^(TD|TH)$/.test(c.tagName))
        .map((c) => td.turndown((c as HTMLElement).innerHTML).replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>').replace(/\|/g, '\\|').trim()));
      if (!rows.length) return '';
      const cols = Math.max(...rows.map((r) => r.length));
      const line = (r: string[]) => `| ${Array.from({ length: cols }, (_, i) => r[i] ?? '').join(' | ')} |`;
      return `\n\n${line(rows[0])}\n| ${Array(cols).fill('---').join(' | ')} |\n${rows.slice(1).map(line).join('\n')}\n\n`;
    },
  });
  return td.turndown(html).replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

const BLOCK = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'TR', 'PRE', 'BLOCKQUOTE', 'DIV', 'TABLE', 'UL', 'OL', 'HR', 'SECTION', 'ARTICLE', 'DT', 'DD', 'FIGCAPTION']);

/** Plain text from HTML: one line per paragraph, list items marked with "- ", table cells separated by tabs. */
export function htmlToText(html: string): string {
  const root = new DOMParser().parseFromString(`<!doctype html><body>${html}`, 'text/html').body;
  const out: string[] = [];
  let line = '';
  const flush = () => { out.push(line.replace(/[ \t]+$/g, '')); line = ''; };
  const walk = (n: Node, depth: number) => {
    if (n.nodeType === 3) { line += (n.textContent ?? '').replace(/\s+/g, ' '); return; }
    if (n.nodeType !== 1) return;
    const el = n as HTMLElement;
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'HEAD') return;
    if (tag === 'BR') { flush(); return; }
    if (tag === 'PRE') { if (line.trim()) flush(); out.push(...(el.textContent ?? '').replace(/\n$/, '').split('\n')); return; }
    if (tag === 'TD' || tag === 'TH') {
      if (el.previousElementSibling) line += '\t';
      const inner = htmlToText(el.innerHTML).replace(/\n+/g, ' ').trim();
      line += inner;
      return;
    }
    if (BLOCK.has(tag) && line.trim()) flush();
    if (tag === 'LI') line += `${'  '.repeat(Math.max(0, depth - 1))}- `;
    const inList = tag === 'UL' || tag === 'OL';
    for (const c of Array.from(el.childNodes)) walk(c, depth + (inList ? 1 : 0));
    if (BLOCK.has(tag)) { if (line.trim()) flush(); if (/^(P|H[1-6]|TABLE|BLOCKQUOTE|PRE)$/.test(tag)) out.push(''); }
  };
  walk(root, 0);
  if (line.trim()) flush();
  return out.join('\n').replace(/^ +| +$/gm, (m) => (m.includes('\t') ? m : '')).replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A complete HTML page around converted content, with the same small stylesheet the Word converter uses. */
export function htmlPage(body: string, title = 'Document'): string {
  const css = 'body{font:11pt/1.5 Calibri,Arial,sans-serif;max-width:48em;margin:2em auto;padding:0 1em;color:#1a1a1a}h1,h2,h3{line-height:1.25}table{border-collapse:collapse;margin:1em 0}td,th{border:1px solid #999;padding:4px 8px;vertical-align:top}img{max-width:100%;height:auto}blockquote{border-left:3px solid #ccc;margin-left:0;padding-left:1em;color:#444}pre{background:#f5f5f5;padding:8px;overflow:auto}';
  return `<!doctype html>\n<html><head><meta charset="utf-8"><title>${escHtml(title)}</title><style>${css}</style></head><body>\n${body}\n</body></html>\n`;
}
