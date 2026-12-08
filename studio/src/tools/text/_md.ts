import { MERMAID_CSS } from './_mermaid';
import { NeedsAppError, withoutPage } from '~/platform/page';
/** Markdown helpers shared by the Markdown modes and the Markdown editor. Heavy libraries load on first use. */

export interface MdOptions {
  gfm?: boolean; breaks?: boolean; sanitize?: boolean;
  /** Colour code blocks with highlight.js. On by default. */
  highlight?: boolean;
  /** Draw ```mermaid blocks as inline SVG diagrams. Off unless set; pass the theme to draw with. */
  mermaid?: boolean | 'default' | 'dark' | 'neutral' | 'forest' | 'base';
  /** Give headings GitHub-style id anchors so links and tables of contents work. */
  headingIds?: boolean;
  /** Footnotes written as [^1] with a "[^1]: text" definition. On by default with gfm. */
  footnotes?: boolean;
}

const escapeText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface Footnotes { body: string; notes: { id: string; text: string }[] }
/**
 * Take "[^id]: text" definitions out of a document (code blocks are left alone). Continuation lines
 * indented by four spaces or a tab belong to the note. Notes are returned in order of first reference.
 */
export function extractFootnotes(md: string): Footnotes {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const defs = new Map<string, string>();
  const out: string[] = [];
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const f = l.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; out.push(l); continue; }
    const d = !fence && l.match(/^ {0,3}\[\^([^\]\s]+)\]:\s?(.*)$/);
    if (!d) { out.push(l); continue; }
    const parts = [d[2]];
    while (i + 1 < lines.length && (/^( {4}|\t)\S/.test(lines[i + 1]) || (lines[i + 1].trim() === '' && /^( {4}|\t)\S/.test(lines[i + 2] ?? '')))) {
      parts.push(lines[++i].replace(/^( {4}|\t)/, ''));
    }
    if (!defs.has(d[1])) defs.set(d[1], parts.join('\n').trim());
  }
  if (!defs.size) return { body: md, notes: [] };
  const body = out.join('\n');
  const order: string[] = [];
  const scan = body.replace(/(`{3,}|~{3,})[\s\S]*?\1/g, '').replace(/`[^`\n]*`/g, '');
  for (const m of scan.matchAll(/\[\^([^\]\s]+)\]/g)) if (defs.has(m[1]) && !order.includes(m[1])) order.push(m[1]);
  return { body, notes: order.map((id) => ({ id, text: defs.get(id)! })) };
}

const HL_ALIASES: Record<string, string> = { sh: 'bash', shell: 'bash', zsh: 'bash', js: 'javascript', ts: 'typescript', py: 'python', yml: 'yaml', html: 'xml', 'c++': 'cpp', rb: 'ruby', md: 'markdown', text: 'plaintext', txt: 'plaintext' };
/** Highlighted HTML for a code block, or null when the language is unknown (the caller then escapes the code). */
export async function highlightCode(code: string, lang: string): Promise<string | null> {
  const hljs = (await import('highlight.js/lib/common')).default;
  const name = HL_ALIASES[lang.toLowerCase()] ?? lang.toLowerCase();
  if (!name || name === 'plaintext' || !hljs.getLanguage(name)) return null;
  try { return hljs.highlight(code, { language: name, ignoreIllegals: true }).value; } catch { return null; }
}

export async function mdToHtml(md: string, o: MdOptions = {}): Promise<string> {
  const { Marked } = await import('marked');
  const gfm = o.gfm !== false;
  const useNotes = gfm && o.footnotes !== false;
  const { body, notes } = useNotes ? extractFootnotes(md) : { body: md, notes: [] };
  const index = new Map(notes.map((n, i) => [n.id, i + 1]));
  const seen = new Map<string, number>();
  const m = new Marked({ gfm, breaks: !!o.breaks });

  // Highlighting needs an async import, so code is coloured up front and looked up while rendering.
  const coloured = new Map<string, string>();
  if (o.highlight !== false) {
    const walk = async (tokens: any[]) => {
      for (const t of tokens) {
        if (t.type === 'code' && t.lang) {
          const lang = String(t.lang).trim().split(/\s+/)[0];
          const h = await highlightCode(t.text, lang);
          if (h !== null) coloured.set(`${lang}\u0000${t.text}`, h);
        }
        if (t.tokens) await walk(t.tokens);
        if (t.items) await walk(t.items);
      }
    };
    await walk(m.lexer(body) as any[]);
  }
  const usedIds = new Map<string, number>();
  m.use({
    extensions: notes.length ? [{
      name: 'footnoteRef', level: 'inline',
      start: (src: string) => src.indexOf('[^'),
      tokenizer(src: string) {
        const hit = /^\[\^([^\]\s]+)\]/.exec(src);
        if (hit && index.has(hit[1])) return { type: 'footnoteRef', raw: hit[0], id: hit[1] };
        return undefined;
      },
      renderer(t: any) {
        const n = index.get(t.id)!;
        const k = (seen.get(t.id) ?? 0) + 1;
        seen.set(t.id, k);
        return `<sup class="footnote-ref"><a href="#fn-${n}" id="fnref-${n}${k > 1 ? `-${k}` : ''}">${n}</a></sup>`;
      },
    }] : [],
    renderer: {
      code(t: any) {
        const lang = String(t.lang ?? '').trim().split(/\s+/)[0];
        const h = coloured.get(`${lang}\u0000${t.text}`);
        const cls = lang ? ` class="${h !== undefined ? 'hljs ' : ''}language-${escapeText(lang)}"` : '';
        return `<pre><code${cls}>${h ?? escapeText(t.text)}\n</code></pre>\n`;
      },
      ...(o.headingIds ? { heading(this: any, t: any) {
        const base = slugify(plainInline(t.text)) || 'section';
        const n = usedIds.get(base) ?? 0;
        usedIds.set(base, n + 1);
        return `<h${t.depth} id="${escapeText(n ? `${base}-${n}` : base)}">${this.parser.parseInline(t.tokens)}</h${t.depth}>\n`;
      } } : {}),
    } as any,
  });
  let html = m.parse(body, { async: false }) as string;
  if (notes.length) {
    const items = notes.map((n, i) => {
      const inner = (m.parse(n.text, { async: false }) as string).trim();
      const back = ` <a href="#fnref-${i + 1}" class="footnote-back" aria-label="Back to the text">↩</a>`;
      return `<li id="fn-${i + 1}">${inner.endsWith('</p>') ? `${inner.slice(0, -4)}${back}</p>` : inner + back}</li>`;
    }).join('\n');
    html += `<section class="footnotes">\n<hr>\n<ol>\n${items}\n</ol>\n</section>\n`;
  }
  if (o.sanitize !== false) {
    // The sanitiser needs a page; without one (scheduled runs) say so instead of failing oddly.
    if (withoutPage()) throw new NeedsAppError('Making HTML safe needs a web page.');
    const DOMPurify = (await import('dompurify')).default;
    html = DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, ADD_ATTR: ['target'] });
  }
  // Diagrams are drawn after sanitising: Mermaid cleans its own output (securityLevel strict), and the
  // sanitiser's HTML profile would strip the SVG.
  if (o.mermaid && html.includes('language-mermaid">')) {
    const { mermaidInHtml } = await import('./_mermaid');
    html = await mermaidInHtml(html, o.mermaid === true ? 'default' : o.mermaid);
  }
  return html;
}

/** highlight.js token colours (GitHub light). `scope` prefixes every rule, `dark` adds a dark set under `.dark`. */
export function hljsCss(scope = '', dark = false): string {
  const rule = (pre: string, c: Record<string, string>) => [
    `${pre} .hljs-comment,${pre} .hljs-quote{color:${c.comment};font-style:italic}`,
    `${pre} .hljs-keyword,${pre} .hljs-selector-tag,${pre} .hljs-doctag,${pre} .hljs-meta .hljs-keyword,${pre} .hljs-template-tag,${pre} .hljs-type{color:${c.keyword}}`,
    `${pre} .hljs-string,${pre} .hljs-regexp,${pre} .hljs-meta .hljs-string{color:${c.string}}`,
    `${pre} .hljs-number,${pre} .hljs-literal,${pre} .hljs-attr,${pre} .hljs-attribute,${pre} .hljs-variable,${pre} .hljs-operator,${pre} .hljs-selector-attr,${pre} .hljs-selector-class,${pre} .hljs-selector-id{color:${c.number}}`,
    `${pre} .hljs-title,${pre} .hljs-title.class_,${pre} .hljs-title.function_,${pre} .hljs-section{color:${c.title}}`,
    `${pre} .hljs-built_in,${pre} .hljs-symbol,${pre} .hljs-bullet{color:${c.builtin}}`,
    `${pre} .hljs-name,${pre} .hljs-selector-pseudo,${pre} .hljs-tag{color:${c.tag}}`,
    `${pre} .hljs-meta{color:${c.meta}}`,
    `${pre} .hljs-addition{color:${c.add};background:${c.addBg}}${pre} .hljs-deletion{color:${c.del};background:${c.delBg}}`,
    `${pre} .hljs-emphasis{font-style:italic}${pre} .hljs-strong{font-weight:600}`,
  ].join('\n');
  const light = rule(scope, HL_LIGHT);
  return dark ? `${light}\n${rule(`.dark ${scope}`.trim(), HL_DARK)}` : light;
}
export const HL_LIGHT: Record<string, string> = { comment: '#6e7781', keyword: '#cf222e', string: '#0a3069', number: '#0550ae', title: '#8250df', builtin: '#953800', tag: '#116329', meta: '#6e7781', add: '#116329', addBg: '#dafbe1', del: '#82071e', delBg: '#ffebe9' };
const HL_DARK: Record<string, string> = { comment: '#8b949e', keyword: '#ff7b72', string: '#a5d6ff', number: '#79c0ff', title: '#d2a8ff', builtin: '#ffa657', tag: '#7ee787', meta: '#8b949e', add: '#aff5b4', addBg: '#033a16', del: '#ffdcd7', delBg: '#67060c' };

export const DOC_CSS: string = `body{font:16px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;color:#1f2328;background:#fff;max-width:780px;margin:0 auto;padding:32px 24px}
h1,h2,h3,h4,h5,h6{line-height:1.25;margin:1.5em 0 .6em;font-weight:600}h1{font-size:2em;border-bottom:1px solid #d8dee4;padding-bottom:.3em}h2{font-size:1.5em;border-bottom:1px solid #d8dee4;padding-bottom:.3em}h3{font-size:1.25em}
p,ul,ol,blockquote,pre,table{margin:0 0 1em}a{color:#0969da}img{max-width:100%}hr{border:0;border-top:1px solid #d8dee4;margin:1.5em 0}
code{font:.875em ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:#eff1f3;padding:.15em .35em;border-radius:4px}
pre{background:#f6f8fa;padding:14px 16px;border-radius:8px;overflow:auto}pre code{background:none;padding:0}
blockquote{border-left:4px solid #d0d7de;color:#59636e;padding:0 1em;margin-left:0}
table{border-collapse:collapse}th,td{border:1px solid #d0d7de;padding:6px 12px;text-align:left}th{background:#f6f8fa}[align=right]{text-align:right}[align=center]{text-align:center}
li>input[type=checkbox]{margin-right:.4em}li:has(>input[type=checkbox]){list-style:none;margin-left:-1.4em}
.footnotes{font-size:.88em;color:#59636e}.footnote-ref a,.footnote-back{text-decoration:none}
${MERMAID_CSS}
${hljsCss()}`;

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export function htmlDocument(body: string, title = 'Document'): string {
  return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapeHtml(title)}</title>\n<style>\n${DOC_CSS}\n</style>\n</head>\n<body>\n${body.trim()}\n</body>\n</html>\n`;
}

/** First heading of a document, for use as a title or file name. */
export function firstHeading(md: string): string {
  const m = md.match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/m);
  return m ? plainInline(m[1]) : '';
}

/** Heading text with inline Markdown removed. */
export function plainInline(s: string): string {
  return s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(\*|_)(.+?)\1/g, '$2')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/<[^>]+>/g, '')
    .trim();
}

export interface Heading { level: number; text: string; slug: string; line: number }
/** Anchor name in the style used by GitHub: lower case, punctuation dropped, spaces to hyphens. */
export function slugify(text: string): string {
  return text.toLowerCase().trim().replace(/[^\p{L}\p{N}\p{M} _-]/gu, '').replace(/ /g, '-');
}
export function headings(md: string): Heading[] {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out: Heading[] = [];
  const used = new Map<string, number>();
  let fence: string | null = null;
  const push = (level: number, raw: string, line: number) => {
    const text = plainInline(raw);
    if (!text) return;
    const base = slugify(text);
    const n = used.get(base) ?? 0;
    used.set(base, n + 1);
    out.push({ level, text, slug: n ? `${base}-${n}` : base, line });
  };
  lines.forEach((l, i) => {
    const f = l.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; return; }
    if (fence) return;
    const atx = l.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (atx) return push(atx[1].length, atx[2], i + 1);
    const next = lines[i + 1] ?? '';
    if (l.trim() && !/^\s*([-*+>]|\d+[.)])\s/.test(l) && (lines[i - 1] ?? '').trim() === '' && /^\s{0,3}(=+|-{2,})\s*$/.test(next)) push(next.trim()[0] === '=' ? 1 : 2, l.trim(), i + 1);
  });
  return out;
}

export interface TocOptions { min?: number; max?: number; style?: 'bullets' | 'numbers'; links?: boolean; indent?: number }
export function markdownToc(md: string, o: TocOptions = {}): string {
  const min = o.min ?? 1, max = o.max ?? 6;
  const list = headings(md).filter((h) => h.level >= min && h.level <= max);
  if (!list.length) return '';
  const top = Math.min(...list.map((h) => h.level));
  const counters: number[] = [];
  return list.map((h) => {
    const depth = h.level - top;
    counters.length = depth + 1;
    counters[depth] = (counters[depth] ?? 0) + 1;
    for (let i = 0; i < depth; i++) counters[i] = counters[i] ?? 1;
    const marker = o.style === 'numbers' ? `${counters[depth]}.` : '-';
    const pad = ' '.repeat(depth * (o.indent ?? (o.style === 'numbers' ? 3 : 2)));
    return `${pad}${marker} ${o.links === false ? h.text : `[${h.text.replace(/([[\]])/g, '\\$1')}](#${h.slug})`}`;
  }).join('\n');
}

export interface PrintOptions { title?: string; font?: 'helvetica' | 'times' | 'courier'; fontSize?: number; lineHeight?: number; pageNumbers?: boolean;
  size?: string; landscape?: boolean; marginMm?: number; pre?: boolean }
const FONT_STACK: Record<string, string> = {
  helvetica: '"Helvetica Neue",Helvetica,Arial,"Noto Sans","Segoe UI",sans-serif',
  times: '"Times New Roman",Times,"Noto Serif",Georgia,serif',
  courier: '"Courier New",Courier,"Noto Sans Mono",monospace',
};
const PAGE_NAME: Record<string, string> = { a4: 'A4', letter: 'Letter', legal: 'Legal', a5: 'A5', a3: 'A3' };
/**
 * A page made for printing: page size, margins and page numbers come from CSS @page rules, headings stay with
 * the text that follows, and tables, code blocks and pictures are not cut in half where that can be avoided.
 */
export function printDocument(body: string, o: PrintOptions = {}): string {
  const size = PAGE_NAME[String(o.size ?? 'a4').toLowerCase()] ?? 'A4';
  const pt = Math.min(72, Math.max(4, o.fontSize ?? 11));
  const lh = Math.min(3, Math.max(1, o.lineHeight ?? 1.45));
  const numbers = o.pageNumbers ? `@bottom-center{content:counter(page) " / " counter(pages);font:8.5pt ${FONT_STACK.helvetica};color:#787e88}` : '';
  const css = `@page{size:${size}${o.landscape ? ' landscape' : ''};margin:${Math.max(0, o.marginMm ?? 20)}mm;${numbers}}
*{box-sizing:border-box}html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:${pt}pt/${lh} ${FONT_STACK[o.font ?? 'helvetica'] ?? FONT_STACK.helvetica};color:#14171c;background:#fff;margin:0;overflow-wrap:anywhere}
h1,h2,h3,h4,h5,h6{line-height:1.25;margin:1.3em 0 .5em;font-weight:600;break-after:avoid;page-break-after:avoid}
body>:first-child{margin-top:0}
h1{font-size:1.9em;border-bottom:.75pt solid #d0d7de;padding-bottom:.25em}h2{font-size:1.5em;border-bottom:.75pt solid #d0d7de;padding-bottom:.25em}h3{font-size:1.25em}h4{font-size:1.1em}h5{font-size:1em}h6{font-size:.9em;color:#59636e}
p,ul,ol,blockquote,pre,table,figure{margin:0 0 .8em}p{orphans:3;widows:3}
ul,ol{padding-left:1.7em}li{margin:.15em 0}li>ul,li>ol{margin-bottom:0}
li:has(>input[type=checkbox]){list-style:none;margin-left:-1.4em}li>input[type=checkbox]{margin:0 .4em 0 0;vertical-align:-1pt}
a{color:#0969da;text-decoration:none}img{max-width:100%;height:auto;break-inside:avoid}hr{border:0;border-top:.75pt solid #d0d7de;margin:1.2em 0}
code{font:.88em "SF Mono","JetBrains Mono",Menlo,Consolas,"Courier New",monospace;background:#eef0f3;padding:.1em .3em;border-radius:3pt}
pre{background:#f4f6f8;border:.5pt solid #e3e7eb;padding:9pt 11pt;border-radius:4pt;white-space:pre-wrap;word-break:break-word;break-inside:avoid-page;line-height:1.45}
pre code{background:none;padding:0;font-size:.86em}
blockquote{border-left:2.5pt solid #c8cdd4;color:#5a636e;padding:0 0 0 1em;margin-left:0}
table{border-collapse:collapse;width:auto;max-width:100%;font-size:.94em}thead{display:table-header-group}tr{break-inside:avoid}
th,td{border:.5pt solid #d0d7de;padding:4pt 8pt;text-align:left;vertical-align:top}th{background:#f4f6f8;font-weight:600}[align=right]{text-align:right}[align=center]{text-align:center}
.footnotes{font-size:.86em;color:#59636e}.footnote-ref a{text-decoration:none}.footnote-back{display:none}
pre.plain{background:none;border:0;padding:0;border-radius:0;font:inherit;break-inside:auto;tab-size:4}
${MERMAID_CSS}
${hljsCss()}`;
  return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>${escapeHtml(o.title || 'Document')}</title>\n<style>\n${css}\n</style>\n</head>\n<body>\n${body.trim()}\n</body>\n</html>\n`;
}

export interface FormatOptions { bullet?: '-' | '*' | '+'; numbering?: 'sequence' | 'ones'; tables?: boolean; hardBreaks?: boolean;
  /** How prose is wrapped by the Prettier engine. */
  wrap?: 'preserve' | 'always' | 'never'; width?: number; engine?: 'prettier' | 'light' }

/**
 * Format Markdown with Prettier (the formatter used by most editors and repositories). It parses the document,
 * so nested lists, tables, code blocks, front matter and embedded code are all handled by the real grammar.
 */
export async function prettierMarkdown(md: string, o: FormatOptions = {}): Promise<string> {
  const [prettier, markdown, babel, estree, postcss, html, yaml, typescript] = await Promise.all([
    import('prettier/standalone'), import('prettier/plugins/markdown'), import('prettier/plugins/babel'), import('prettier/plugins/estree'),
    import('prettier/plugins/postcss'), import('prettier/plugins/html'), import('prettier/plugins/yaml'), import('prettier/plugins/typescript'),
  ]);
  const plugins = [markdown, babel, estree, postcss, html, yaml, typescript].map((p: any) => p.default ?? p);
  let out = await prettier.format(md, { parser: 'markdown', plugins, proseWrap: o.wrap ?? 'preserve', printWidth: Math.min(400, Math.max(20, o.width ?? 80)),
    tabWidth: 2, embeddedLanguageFormatting: 'auto' });
  // Prettier always writes "-" bullets and decides numbering from the first two items. Apply the chosen style on its output.
  const bullet = o.bullet ?? '-';
  if (bullet !== '-' || o.numbering === 'ones' || o.numbering === 'sequence') {
    let fence: string | null = null;
    const counters = new Map<number, number>();
    out = out.split('\n').map((l) => {
      const f = l.match(/^\s*(`{3,}|~{3,})/);
      if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; return l; }
      if (fence) return l;
      const ul = l.match(/^(\s*)- (.*)$/);
      if (ul && !/^\s*(- ){2,}-?\s*$/.test(l)) { for (const k of [...counters.keys()]) if (k > ul[1].length) counters.delete(k); return bullet === '-' ? l : `${ul[1]}${bullet} ${ul[2]}`; }
      const ol = l.match(/^(\s*)(\d+)([.)])(\s+)(.*)$/);
      if (ol && o.numbering) {
        const depth = ol[1].length;
        for (const k of [...counters.keys()]) if (k > depth) counters.delete(k);
        const prev = counters.get(depth);
        const n = o.numbering === 'ones' ? 1 : prev === undefined ? Number(ol[2]) : prev + 1;
        counters.set(depth, n);
        return `${ol[1]}${n}${ol[3]}${ol[4]}${ol[5]}`;
      }
      if (l.trim() && !/^\s/.test(l)) counters.clear();
      return l;
    }).join('\n');
  }
  return out;
}


const cellWidth = (s: string) => Array.from(s).length;
function splitRow(line: string): string[] {
  const t = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return t.split(/(?<!\\)\|/).map((c) => c.trim());
}
export function formatTable(rows: string[]): string[] {
  const cells = rows.map(splitRow);
  const cols = Math.max(...cells.map((r) => r.length));
  const align = Array.from({ length: cols }, (_, i) => { const c = cells[1][i] ?? '---'; return c.startsWith(':') && c.endsWith(':') ? 'c' : c.endsWith(':') ? 'r' : c.startsWith(':') ? 'l' : ''; });
  const width = Array.from({ length: cols }, (_, i) => Math.max(3, ...cells.filter((_, r) => r !== 1).map((r) => cellWidth(r[i] ?? ''))));
  const pad = (s: string, i: number) => {
    const gap = width[i] - cellWidth(s);
    if (align[i] === 'r') return ' '.repeat(gap) + s;
    if (align[i] === 'c') return ' '.repeat(Math.floor(gap / 2)) + s + ' '.repeat(Math.ceil(gap / 2));
    return s + ' '.repeat(gap);
  };
  return cells.map((r, ri) => `| ${Array.from({ length: cols }, (_, i) => {
    if (ri !== 1) return pad(r[i] ?? '', i);
    const w = width[i];
    return align[i] === 'c' ? `:${'-'.repeat(w - 2)}:` : align[i] === 'r' ? `${'-'.repeat(w - 1)}:` : align[i] === 'l' ? `:${'-'.repeat(w - 1)}` : '-'.repeat(w);
  }).join(' | ')} |`);
}

/** Tidy Markdown: consistent headings, list markers, numbering, spacing and table alignment. Code blocks are left as they are. */
export function formatMarkdown(md: string, o: FormatOptions = {}): string {
  const bullet = o.bullet ?? '-';
  const src = md.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  const blank = () => { if (out.length && out[out.length - 1] !== '') out.push(''); };
  let counters = new Map<number, number>();
  let i = 0;
  if (src[0]?.trim() === '---') {
    const end = src.indexOf('---', 1);
    if (end > 0) { out.push(...src.slice(0, end + 1), ''); i = end + 1; }
  }
  for (; i < src.length; i++) {
    const raw = src[i];
    const fence = raw.match(/^(\s*)(`{3,}|~{3,})/);
    if (fence) {
      const isListChild = fence[1].length >= 2;
      if (!isListChild) blank();
      out.push(raw.trimEnd());
      for (i++; i < src.length; i++) {
        out.push(src[i].trimEnd());
        const close = src[i].match(/^\s*(`{3,}|~{3,})\s*$/);
        if (close && close[1][0] === fence[2][0] && close[1].length >= fence[2].length) break;
      }
      if (!isListChild) out.push('');
      continue;
    }
    if (/^( {4,}|\t)/.test(raw) && (out[out.length - 1] ?? '') === '' && !counters.size) { out.push(raw.trimEnd()); continue; }
    const hard = o.hardBreaks !== false && / {2,}$/.test(raw) && raw.trim() !== '';
    let line = raw.trimEnd();
    if (line.trim() === '') { if (out.length && out[out.length - 1] !== '') out.push(''); continue; }

    const next = src[i + 1] ?? '';
    if (/^\s{0,3}(=+|-{2,})\s*$/.test(next) && !/^\s*([-*+>#|]|\d+[.)]\s)/.test(line) && (next.trim()[0] === '=' || (src[i - 1] ?? '').trim() === '')) {
      blank(); out.push(`${next.trim()[0] === '=' ? '#' : '##'} ${line.trim()}`, ''); i++; counters = new Map(); continue;
    }
    // "##Title" (no space) is a common slip; a single "#word" is left alone because it may be a tag.
    const atx = line.match(/^\s{0,3}(#{1,6})(?:\s+(.*?))?\s*#*\s*$/) ?? line.match(/^\s{0,3}(#{2,6})([^#\s].*?)\s*#*\s*$/) ?? line.match(/^(#)(\p{Lu}.*?)\s*#*\s*$/u);
    if (atx && (atx[2] !== undefined || /^\s{0,3}#{1,6}$/.test(line))) {
      blank(); out.push(`${atx[1]} ${(atx[2] ?? '').trim()}`.trimEnd(), ''); counters = new Map(); continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { blank(); out.push('---', ''); counters = new Map(); continue; }

    if (o.tables !== false && line.includes('|') && /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/.test(next) && next.includes('-') && (next.includes('|') || line.trim().startsWith('|'))) {
      const rows = [line, next];
      let j = i + 2;
      while (j < src.length && src[j].trim() !== '' && src[j].includes('|')) rows.push(src[j++]);
      blank(); out.push(...formatTable(rows), ''); i = j - 1; counters = new Map(); continue;
    }

    const ul = line.match(/^(\s*)[-*+]\s+(.*)$/);
    const ol = line.match(/^(\s*)(\d+)([.)])\s+(.*)$/);
    if (ul) {
      const depth = ul[1].replace(/\t/g, '    ').length;
      for (const k of [...counters.keys()]) if (k > depth) counters.delete(k);
      if (!counters.has(depth)) counters.set(depth, 0);
      line = `${ul[1]}${bullet} ${ul[2]}`;
    } else if (ol) {
      const depth = ol[1].replace(/\t/g, '    ').length;
      for (const k of [...counters.keys()]) if (k > depth) counters.delete(k);
      const first = !counters.get(depth);
      const n = first ? (o.numbering === 'ones' ? 1 : Number(ol[2]) || 1) : o.numbering === 'ones' ? 1 : counters.get(depth)! + 1;
      counters.set(depth, n);
      line = `${ol[1]}${n}${ol[3]} ${ol[4]}`;
    } else if (!/^\s/.test(line)) counters = new Map();
    out.push(hard ? `${line}  ` : line);
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.join('\n').replace(/\n{3,}/g, '\n\n') + '\n';
}

export async function htmlToMd(html: string, o: { heading?: 'atx' | 'setext'; bullet?: '-' | '*' | '+'; code?: 'fenced' | 'indented'; em?: '_' | '*'; links?: 'inlined' | 'referenced' } = {}): Promise<string> {
  const Turndown = (await import('turndown')).default;
  const td = new Turndown({ headingStyle: o.heading ?? 'atx', bulletListMarker: o.bullet ?? '-', codeBlockStyle: o.code ?? 'fenced', emDelimiter: o.em ?? '_', linkStyle: o.links ?? 'inlined', hr: '---' });
  td.remove(['script', 'style', 'noscript'] as any);
  td.addRule('strike', { filter: ['del', 's', 'strike'] as any, replacement: (c) => `~~${c}~~` });
  td.addRule('task', { filter: (n) => n.nodeName === 'INPUT' && (n as HTMLInputElement).type === 'checkbox' && n.parentNode?.nodeName === 'LI',
    replacement: (_c, n) => ((n as HTMLInputElement).checked ? '[x] ' : '[ ] ') });
  const cellText = (el: Element) => td.turndown(el.innerHTML).replace(/\s*\n+\s*/g, ' ').replace(/\|/g, '\\|').trim();
  td.addRule('table', { filter: 'table', replacement: (_c, node) => {
    const rows = Array.from((node as HTMLTableElement).querySelectorAll('tr')).filter((r) => r.closest('table') === node);
    if (!rows.length) return '';
    const grid = rows.map((r) => Array.from(r.children).filter((c) => /^T[HD]$/.test(c.nodeName)).map(cellText));
    const cols = Math.max(...grid.map((r) => r.length));
    const full = grid.map((r) => Array.from({ length: cols }, (_, i) => r[i] ?? ''));
    const lines = [`| ${full[0].join(' | ')} |`, `| ${full[0].map(() => '---').join(' | ')} |`, ...full.slice(1).map((r) => `| ${r.join(' | ')} |`)];
    return `\n\n${formatTable(lines).join('\n')}\n\n`;
  } });
  return td.turndown(html).trim() + '\n';
}

/** Styles for rendered documents shown inside the app. Scoped to `.dv-prose` and built on the theme tokens. */
export const PROSE_CSS: string = `.dv-prose{font-size:14px;line-height:1.7;color:rgb(var(--fg));max-width:820px;margin:0 auto;padding:20px 28px 48px;overflow-wrap:anywhere}
.dv-prose h1,.dv-prose h2,.dv-prose h3,.dv-prose h4,.dv-prose h5,.dv-prose h6{font-weight:600;line-height:1.3;margin:1.4em 0 .5em}
.dv-prose>:first-child{margin-top:0}
.dv-prose h1{font-size:1.85em;padding-bottom:.25em;border-bottom:1px solid rgb(var(--line))}
.dv-prose h2{font-size:1.45em;padding-bottom:.25em;border-bottom:1px solid rgb(var(--line))}
.dv-prose h3{font-size:1.2em}.dv-prose h4{font-size:1.05em}.dv-prose h5,.dv-prose h6{font-size:.95em;color:rgb(var(--fg-muted))}
.dv-prose p,.dv-prose ul,.dv-prose ol,.dv-prose blockquote,.dv-prose pre,.dv-prose table{margin:0 0 1em}
.dv-prose ul{list-style:disc;padding-left:1.6em}.dv-prose ol{list-style:decimal;padding-left:1.6em}.dv-prose li{margin:.2em 0}
.dv-prose li>ul,.dv-prose li>ol{margin-bottom:0}.dv-prose li:has(>input[type=checkbox]){list-style:none;margin-left:-1.3em}
.dv-prose li>input[type=checkbox]{margin-right:.45em;vertical-align:-1px}
.dv-prose a{color:rgb(var(--accent));text-decoration:underline;text-underline-offset:2px}
.dv-prose strong{font-weight:600}.dv-prose img{max-width:100%;border-radius:6px}
.dv-prose hr{border:0;border-top:1px solid rgb(var(--line-strong));margin:1.6em 0}
.dv-prose code{font-family:"JetBrains Mono Variable","JetBrains Mono",Menlo,monospace;font-size:.86em;background:rgb(var(--raised));border:1px solid rgb(var(--line));padding:.1em .35em;border-radius:4px}
.dv-prose pre{background:rgb(var(--raised));border:1px solid rgb(var(--line));padding:12px 14px;border-radius:8px;overflow:auto}
.dv-prose pre code{background:none;border:0;padding:0;font-size:.85em;line-height:1.6}
.dv-prose blockquote{border-left:3px solid rgb(var(--line-strong));color:rgb(var(--fg-muted));padding:0 0 0 1em}
.dv-prose table{border-collapse:collapse;display:block;overflow-x:auto;max-width:100%}
.dv-prose th,.dv-prose td{border:1px solid rgb(var(--line-strong));padding:5px 11px;text-align:left}
.dv-prose th{background:rgb(var(--raised));font-weight:600}.dv-prose [align=right]{text-align:right}.dv-prose [align=center]{text-align:center}
.dv-prose .footnotes{font-size:.9em;color:rgb(var(--fg-muted))}.dv-prose .footnote-ref a,.dv-prose .footnote-back{text-decoration:none}
.dv-prose kbd{font-family:inherit;font-size:.85em;border:1px solid rgb(var(--line-strong));border-bottom-width:2px;border-radius:4px;padding:0 .35em}
${MERMAID_CSS}
${hljsCss('.dv-prose', true)}`;
