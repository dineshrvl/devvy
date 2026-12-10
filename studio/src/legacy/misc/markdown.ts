/**
 * Markdown rendering for the Markdown Visualizer: GitHub-flavoured Markdown (tables, task
 * lists, strikethrough, autolinks) with footnotes, KaTeX maths, highlighted code, heading
 * anchors, a table of contents and YAML front matter. The HTML is sanitised with DOMPurify.
 */
import { Marked, type Tokens } from 'marked';
import DOMPurify from 'dompurify';
import katex from 'katex';
import hljs from 'highlight.js/lib/common';
import { load as loadYaml } from 'js-yaml';

export interface TocEntry { level: number; text: string; id: string; line: number }
export interface MdStats { words: number; characters: number; charactersNoSpaces: number; lines: number; readingMinutes: number }
export interface MdOptions {
  /** Render $...$ and $$...$$ with KaTeX. */
  math?: boolean;
  /** 'html' needs the KaTeX stylesheet; 'mathml' is drawn by the browser itself (used for exports). */
  mathOutput?: 'htmlAndMathml' | 'mathml';
  highlight?: boolean;
  /** Treat single line breaks as <br>. */
  breaks?: boolean;
  /** Wrap each top-level block in an element that carries its source line, for scroll sync. */
  lineAttrs?: boolean;
  /** Pasted images: id -> data URL, referenced in the text as devvy-img:id. */
  images?: Record<string, string>;
  sanitize?: boolean;
}
export interface MdResult { html: string; toc: TocEntry[]; frontMatter: Record<string, unknown> | null; frontMatterError?: string; footnotes: number }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** GitHub-style heading slug. */
export function slugify(text: string): string {
  return text.trim().toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-') || 'section';
}

export function splitFrontMatter(src: string): { body: string; raw: string | null; offsetLines: number } {
  const m = /^﻿?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(src);
  if (!m) return { body: src, raw: null, offsetLines: 0 };
  return { body: src.slice(m[0].length), raw: m[1], offsetLines: m[0].split('\n').length - 1 };
}

export function mdStats(src: string): MdStats {
  const { body } = splitFrontMatter(src);
  const text = body.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#>*_~|-]+/g, ' ');
  const cjk = (text.match(/[぀-ヿ㐀-鿿가-힯]/g) ?? []).length;
  const words = (text.replace(/[぀-ヿ㐀-鿿가-힯]/g, ' ').match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length + cjk;
  return {
    words, characters: src.length, charactersNoSpaces: src.replace(/\s/g, '').length, lines: src ? src.split('\n').length : 0,
    readingMinutes: words ? Math.max(1, Math.round(words / 230)) : 0,
  };
}

function renderMath(tex: string, display: boolean, output: 'htmlAndMathml' | 'mathml'): string {
  try { return katex.renderToString(tex, { displayMode: display, throwOnError: false, output, strict: 'ignore' }); }
  catch (e) { return `<code class="md-math-error" title="${esc(String((e as Error).message))}">${esc(tex)}</code>`; }
}

export function highlightCode(code: string, lang: string): string {
  const name = (lang || '').trim().split(/\s+/)[0].toLowerCase();
  if (name && hljs.getLanguage(name)) { try { return hljs.highlight(code, { language: name, ignoreIllegals: true }).value; } catch { /* plain */ } }
  return esc(code);
}

export function renderMarkdown(src: string, opts: MdOptions = {}): MdResult {
  const { math = true, mathOutput = 'htmlAndMathml', highlight = true, breaks = false, lineAttrs = false, images = {}, sanitize = true } = opts;
  const fm = splitFrontMatter(src);
  let frontMatter: Record<string, unknown> | null = null; let frontMatterError: string | undefined;
  if (fm.raw !== null) {
    try { const v = loadYaml(fm.raw); frontMatter = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : { value: v }; }
    catch (e) { frontMatterError = String((e as Error).message).split('\n')[0]; }
  }

  const toc: TocEntry[] = []; const slugs = new Map<string, number>();
  const defs = new Map<string, Tokens.Generic[]>(); const order: string[] = []; const refCount = new Map<string, number>();
  let currentLine = 0;
  const md = new Marked({ gfm: true, breaks });

  const extensions: any[] = [
    {
      name: 'footnoteDef', level: 'block',
      start: (s: string) => s.match(/^\[\^[^\]\s]+\]:/m)?.index,
      tokenizer(this: any, s: string) {
        const m = /^\[\^([^\]\s]+)\]:[ \t]*([^\n]*(?:\n(?:[ \t]+[^\n]*|[ \t]*(?=\n[ \t]+\S)))*)(?:\n|$)/.exec(s);
        if (!m) return undefined;
        const text = m[2].replace(/\n[ \t]{1,4}/g, '\n');
        const token = { type: 'footnoteDef', raw: m[0], id: m[1], tokens: [] as Tokens.Generic[] };
        this.lexer.blockTokens(text, token.tokens);
        defs.set(m[1], token.tokens);
        return token;
      },
      renderer: () => '',
    },
    {
      name: 'footnoteRef', level: 'inline',
      start: (s: string) => s.indexOf('[^'),
      tokenizer(s: string) {
        const m = /^\[\^([^\]\s]+)\]/.exec(s);
        return m ? { type: 'footnoteRef', raw: m[0], id: m[1] } : undefined;
      },
      renderer(token: any) {
        if (!defs.has(token.id)) return esc(token.raw);
        if (!order.includes(token.id)) order.push(token.id);
        const n = order.indexOf(token.id) + 1; const k = (refCount.get(token.id) ?? 0) + 1; refCount.set(token.id, k);
        return `<sup class="md-fn-ref"><a href="#fn-${esc(token.id)}" id="fnref-${esc(token.id)}${k > 1 ? `-${k}` : ''}">${n}</a></sup>`;
      },
    },
  ];
  if (math) {
    extensions.push(
      {
        name: 'mathBlock', level: 'block',
        start: (s: string) => s.match(/^\$\$/m)?.index,
        tokenizer(s: string) {
          const m = /^\$\$[ \t]*\n?([\s\S]+?)\n?[ \t]*\$\$[ \t]*(?:\n|$)/.exec(s);
          return m ? { type: 'mathBlock', raw: m[0], text: m[1].trim() } : undefined;
        },
        renderer: (t: any) => `<div class="md-math">${renderMath(t.text, true, mathOutput)}</div>\n`,
      },
      {
        name: 'mathInline', level: 'inline',
        start: (s: string) => s.indexOf('$'),
        tokenizer(s: string) {
          // $x$ but not prices: no space after the opening $ or before the closing $, and no digit right after the closing $
          const m = /^\$\$([^$\n]+?)\$\$/.exec(s) ?? /^\$(?!\s)((?:\\.|[^$\\\n])+?)(?<!\s)\$(?!\d)/.exec(s);
          return m ? { type: 'mathInline', raw: m[0], text: m[1], display: m[0].startsWith('$$') } : undefined;
        },
        renderer: (t: any) => renderMath(t.text, !!t.display, mathOutput),
      },
    );
  }
  md.use({
    extensions,
    renderer: {
      heading(this: any, { tokens, depth }: Tokens.Heading) {
        const inner = this.parser.parseInline(tokens);
        const text = inner.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
        const base = slugify(text); const seen = slugs.get(base) ?? 0; slugs.set(base, seen + 1);
        const id = seen ? `${base}-${seen}` : base;
        toc.push({ level: depth, text, id, line: currentLine });
        return `<h${depth} id="${esc(id)}">${inner}<a class="md-anchor" href="#${esc(id)}" aria-label="Link to this heading">#</a></h${depth}>\n`;
      },
      code({ text, lang }: Tokens.Code) {
        const name = (lang || '').trim().split(/\s+/)[0];
        // Left plain for the Mermaid pass (tools/text/_mermaid.ts), which draws it as a diagram.
        if (name === 'mermaid') return `<pre><code class="language-mermaid">${esc(text)}\n</code></pre>\n`;
        const body = highlight ? highlightCode(text, name) : esc(text);
        return `<pre${name ? ` data-lang="${esc(name)}"` : ''}><code class="hljs${name ? ` language-${esc(name)}` : ''}">${body}\n</code></pre>\n`;
      },
      image({ href, title, text }: Tokens.Image) {
        const m = /^devvy-img:(.+)$/.exec(href ?? '');
        const url = m ? images[m[1]] ?? '' : href;
        return `<img src="${esc(url ?? '')}" alt="${esc(text ?? '')}"${title ? ` title="${esc(title)}"` : ''}${m ? ` data-devvy-img="${esc(m[1])}"` : ''} loading="lazy">`;
      },
      link(this: any, { href, title, tokens }: Tokens.Link) {
        const inner = this.parser.parseInline(tokens);
        const external = /^(?:https?:)?\/\//i.test(href ?? '');
        return `<a href="${esc(href ?? '')}"${title ? ` title="${esc(title)}"` : ''}${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${inner}</a>`;
      },
    } as any,
  });

  const tokens = md.lexer(fm.body);
  let html = '';
  if (lineAttrs) {
    let line = fm.offsetLines + 1;
    for (const tok of tokens) {
      const lines = (tok.raw.match(/\n/g) ?? []).length;
      if (tok.type !== 'space' && tok.type !== 'footnoteDef' && tok.type !== 'def') {
        currentLine = line;
        const one = Object.assign([tok], { links: (tokens as any).links });
        html += `<div data-line="${line}">${md.parser(one as any)}</div>`;
      }
      line += lines;
    }
  } else {
    // headings still need their source line for the table of contents
    const starts = new Map<object, number>(); let line = fm.offsetLines + 1;
    for (const tok of tokens) { starts.set(tok, line); line += (tok.raw.match(/\n/g) ?? []).length; }
    for (const tok of tokens) {
      if (tok.type === 'space') continue;
      currentLine = starts.get(tok)!;
      html += md.parser(Object.assign([tok], { links: (tokens as any).links }) as any);
    }
  }

  if (order.length) {
    html += '<section class="md-footnotes" role="doc-endnotes"><hr><ol>';
    for (const id of order) {
      const body = md.parser(Object.assign([...defs.get(id)!], { links: (tokens as any).links }) as any).trim();
      const back = ` <a href="#fnref-${esc(id)}" class="md-fn-back" aria-label="Back to the text">&#8617;</a>`;
      html += `<li id="fn-${esc(id)}">${body.endsWith('</p>') ? `${body.slice(0, -4)}${back}</p>` : body + back}</li>`;
    }
    html += '</ol></section>';
  }

  if (sanitize) {
    html = DOMPurify.sanitize(html, {
      USE_PROFILES: { html: true, mathMl: true, svg: true },
      ADD_ATTR: ['target', 'data-line', 'data-lang', 'data-devvy-img', 'encoding', 'display', 'xmlns', 'mathvariant', 'aria-hidden'],
      ADD_TAGS: ['semantics', 'annotation'],
    }) as string;
  }
  return { html, toc, frontMatter, frontMatterError, footnotes: order.length };
}

/* ------------------------------------------------------------------------------------------ */
/* Styles and standalone export                                                                */
/* ------------------------------------------------------------------------------------------ */

/** Document styles. Colours come from --md-* variables so the same rules serve the app and exports. */
export const MD_CSS = `
.devvy-md { color: var(--md-fg); font-size: 14px; line-height: 1.65; word-wrap: break-word; }
.devvy-md > :first-child, .devvy-md > div:first-child > :first-child { margin-top: 0; }
.devvy-md h1, .devvy-md h2, .devvy-md h3, .devvy-md h4, .devvy-md h5, .devvy-md h6 { margin: 1.6em 0 0.6em; font-weight: 600; line-height: 1.3; color: var(--md-fg); position: relative; }
.devvy-md h1 { font-size: 1.9em; padding-bottom: 0.3em; border-bottom: 1px solid var(--md-line); }
.devvy-md h2 { font-size: 1.45em; padding-bottom: 0.25em; border-bottom: 1px solid var(--md-line); }
.devvy-md h3 { font-size: 1.2em; } .devvy-md h4 { font-size: 1.05em; } .devvy-md h5 { font-size: 0.95em; } .devvy-md h6 { font-size: 0.9em; color: var(--md-muted); }
.devvy-md .md-anchor { margin-left: 0.4em; color: var(--md-subtle); text-decoration: none; opacity: 0; font-weight: 400; }
.devvy-md h1:hover .md-anchor, .devvy-md h2:hover .md-anchor, .devvy-md h3:hover .md-anchor, .devvy-md h4:hover .md-anchor, .devvy-md h5:hover .md-anchor, .devvy-md h6:hover .md-anchor { opacity: 1; }
.devvy-md p, .devvy-md ul, .devvy-md ol, .devvy-md blockquote, .devvy-md table, .devvy-md pre, .devvy-md .md-math { margin: 0 0 1em; }
.devvy-md a { color: var(--md-accent); text-decoration: none; } .devvy-md a:hover { text-decoration: underline; }
.devvy-md strong { font-weight: 600; } .devvy-md del { color: var(--md-muted); }
.devvy-md ul, .devvy-md ol { padding-left: 1.7em; } .devvy-md ul { list-style: disc; } .devvy-md ol { list-style: decimal; }
.devvy-md ul ul { list-style: circle; } .devvy-md li { margin: 0.2em 0; } .devvy-md li > p { margin: 0.4em 0; }
.devvy-md li:has(> input[type="checkbox"]) { list-style: none; margin-left: -1.4em; }
.devvy-md li > input[type="checkbox"] { margin: 0 0.5em 0 0; vertical-align: middle; accent-color: var(--md-accent); }
.devvy-md blockquote { padding: 0.1em 1em; border-left: 3px solid var(--md-line-strong); color: var(--md-muted); }
.devvy-md blockquote > :last-child { margin-bottom: 0; }
.devvy-md code { font-family: "JetBrains Mono Variable", "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace; font-size: 0.88em; background: var(--md-code-bg); border-radius: 4px; padding: 0.15em 0.35em; }
.devvy-md pre { background: var(--md-code-bg); border: 1px solid var(--md-line); border-radius: 8px; padding: 12px 14px; overflow-x: auto; line-height: 1.5; }
.devvy-md pre code { background: none; padding: 0; font-size: 0.86em; white-space: pre; }
.devvy-md table { border-collapse: collapse; display: block; overflow-x: auto; max-width: 100%; }
.devvy-md th, .devvy-md td { border: 1px solid var(--md-line-strong); padding: 6px 12px; text-align: left; }
.devvy-md th { background: var(--md-code-bg); font-weight: 600; } .devvy-md tr:nth-child(2n) td { background: var(--md-stripe); }
.devvy-md img { max-width: 100%; height: auto; border-radius: 4px; }
.devvy-md hr { border: 0; border-top: 1px solid var(--md-line-strong); margin: 1.6em 0; }
.devvy-md kbd { font-family: inherit; font-size: 0.85em; border: 1px solid var(--md-line-strong); border-bottom-width: 2px; border-radius: 4px; padding: 0.1em 0.4em; background: var(--md-code-bg); }
.devvy-md .md-math { overflow-x: auto; text-align: center; } .devvy-md .md-math-error { color: var(--md-danger); }
.devvy-md .md-fn-ref a { padding: 0 0.15em; } .devvy-md .md-footnotes { font-size: 0.9em; color: var(--md-muted); } .devvy-md .md-fn-back { text-decoration: none; }
.devvy-md .hljs-comment, .devvy-md .hljs-quote, .devvy-md .hljs-meta { color: var(--md-hl-comment); font-style: italic; }
.devvy-md .hljs-keyword, .devvy-md .hljs-selector-tag, .devvy-md .hljs-literal, .devvy-md .hljs-doctag, .devvy-md .hljs-section, .devvy-md .hljs-name { color: var(--md-hl-keyword); }
.devvy-md .hljs-string, .devvy-md .hljs-regexp, .devvy-md .hljs-addition, .devvy-md .hljs-attribute, .devvy-md .hljs-template-string { color: var(--md-hl-string); }
.devvy-md .hljs-number, .devvy-md .hljs-symbol, .devvy-md .hljs-bullet, .devvy-md .hljs-link, .devvy-md .hljs-variable, .devvy-md .hljs-template-variable { color: var(--md-hl-number); }
.devvy-md .hljs-title, .devvy-md .hljs-title.function_, .devvy-md .hljs-title.class_, .devvy-md .hljs-built_in, .devvy-md .hljs-type, .devvy-md .hljs-selector-id, .devvy-md .hljs-selector-class { color: var(--md-hl-title); }
.devvy-md .hljs-attr, .devvy-md .hljs-property, .devvy-md .hljs-params { color: var(--md-hl-attr); }
.devvy-md .hljs-deletion { color: var(--md-danger); } .devvy-md .hljs-emphasis { font-style: italic; } .devvy-md .hljs-strong { font-weight: 600; }

figure.mermaid{margin:1em 0;text-align:center;break-inside:avoid}figure.mermaid svg{max-width:100%;height:auto}.mermaid-error{border:1px solid #cf222e;border-radius:6px;padding:10px 12px;margin:1em 0;font-size:.9em}.mermaid-error strong{color:#cf222e}.mermaid-error pre{margin:.5em 0 0;white-space:pre-wrap}
`;

export const MD_LIGHT = '--md-fg:#16181d;--md-muted:#525866;--md-subtle:#808694;--md-line:#e4e6eb;--md-line-strong:#d0d4dc;--md-accent:#0e7490;--md-code-bg:#f4f5f7;--md-stripe:#fafafb;--md-danger:#dc2626;--md-bg:#ffffff;'
  + '--md-hl-comment:#6b7280;--md-hl-keyword:#9333ea;--md-hl-string:#047857;--md-hl-number:#b45309;--md-hl-title:#1d4ed8;--md-hl-attr:#be185d;';
export const MD_DARK = '--md-fg:#e8eaee;--md-muted:#a0a6b2;--md-subtle:#6e7482;--md-line:#22252b;--md-line-strong:#30343c;--md-accent:#22d3ee;--md-code-bg:#16181c;--md-stripe:#121316;--md-danger:#f87171;--md-bg:#0f1013;'
  + '--md-hl-comment:#6e7482;--md-hl-keyword:#c084fc;--md-hl-string:#6ee7b7;--md-hl-number:#fbbf24;--md-hl-title:#93c5fd;--md-hl-attr:#f9a8d4;';

export type ExportTheme = 'light' | 'dark' | 'auto';

export function tocHtml(toc: TocEntry[]): string {
  if (!toc.length) return '';
  const min = Math.min(...toc.map((t) => t.level));
  return `<nav class="md-toc"><strong>Contents</strong><ul>${toc.map((t) => `<li style="margin-left:${(t.level - min) * 1.2}em"><a href="#${esc(t.id)}">${esc(t.text)}</a></li>`).join('')}</ul></nav>`;
}

/** A complete HTML document with the styles embedded: no network, no external files. */
export function standaloneHtml(bodyHtml: string, o: { title?: string; theme?: ExportTheme; toc?: TocEntry[]; print?: boolean } = {}): string {
  const theme = o.theme ?? 'light';
  const vars = theme === 'dark' ? `:root{${MD_DARK}}` : theme === 'auto' ? `:root{${MD_LIGHT}}@media (prefers-color-scheme: dark){:root{${MD_DARK}}}` : `:root{${MD_LIGHT}}`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(o.title || 'Document')}</title>
<style>
${vars}
html { background: var(--md-bg); }
body { margin: 0; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; background: var(--md-bg); }
main { max-width: 820px; margin: 0 auto; padding: ${o.print ? '0' : '40px 24px 80px'}; }
.md-toc { margin: 0 0 2em; padding: 12px 16px; border: 1px solid var(--md-line); border-radius: 8px; font-size: 13px; color: var(--md-fg); }
.md-toc ul { list-style: none; padding: 0; margin: 8px 0 0; } .md-toc a { color: var(--md-accent); text-decoration: none; }
${MD_CSS}
.devvy-md .md-anchor { display: none; }
@media print { main { max-width: none; padding: 0; } .devvy-md pre, .devvy-md table, .devvy-md img, .devvy-md blockquote { break-inside: avoid; } .devvy-md h1, .devvy-md h2, .devvy-md h3 { break-after: avoid; } .devvy-md pre code { white-space: pre-wrap; } }
</style>
</head>
<body>
<main>
${o.toc?.length ? tocHtml(o.toc) : ''}<article class="devvy-md">
${bodyHtml}
</article>
</main>
</body>
</html>
`;
}

/** Put pasted images back into the text as data URLs, so the .md file stands alone. */
export function inlineImages(src: string, images: Record<string, string>): string {
  return src.replace(/\(devvy-img:([\w-]+)\)/g, (whole, id) => (images[id] ? `(${images[id]})` : whole));
}

/* Editing helpers (pure, so they can be tested without an editor) */

/** Wrap or unwrap a selection with a marker such as ** or `. Returns the new text and selection. */
export function toggleWrap(text: string, start: number, end: number, mark: string, placeholder = 'text'): { text: string; start: number; end: number } {
  const sel = text.slice(start, end); const n = mark.length;
  if (sel.length >= 2 * n && sel.startsWith(mark) && sel.endsWith(mark)) return { text: text.slice(0, start) + sel.slice(n, -n) + text.slice(end), start, end: end - 2 * n };
  if (text.slice(start - n, start) === mark && text.slice(end, end + n) === mark) return { text: text.slice(0, start - n) + sel + text.slice(end + n), start: start - n, end: end - n };
  const inner = sel || placeholder;
  return { text: text.slice(0, start) + mark + inner + mark + text.slice(end), start: start + n, end: start + n + inner.length };
}

/** Add or remove a line prefix (#, >, -, 1., - [ ]) on every selected line. */
export function toggleLinePrefix(lines: string[], prefix: string): string[] {
  const ordered = prefix === '1. ';
  const has = (l: string) => (ordered ? /^\d+\. /.test(l) : l.startsWith(prefix));
  const all = lines.filter((l) => l.trim()).every(has) && lines.some((l) => l.trim());
  let n = 0;
  return lines.map((l) => {
    if (all) return ordered ? l.replace(/^\d+\. /, '') : l.slice(prefix.length);
    if (!l.trim() && lines.length > 1) return l;
    const bare = /^#{1,6} /.test(prefix) ? l.replace(/^#{1,6} /, '') : l;
    return (ordered ? `${++n}. ` : prefix) + bare;
  });
}

export const MD_SAMPLE = `---
title: Release notes
author: Devvy
---

# Release notes

A short tour of what this preview renders: **bold**, *italic*, ~~struck~~, \`inline code\`, a [link](https://example.com) and an autolink https://example.org.

## Tasks

- [x] Tables, task lists and footnotes[^gfm]
- [x] Maths with KaTeX
- [ ] Your content

## Table

| Feature | Supported | Notes |
| :------ | :-------: | ----: |
| Tables  | yes       | alignment per column |
| Maths   | yes       | \`$...$\` and \`$$...$$\` |

## Code

\`\`\`ts
export function greet(name: string): string {
  return \`Hello, \${name}\`;
}
\`\`\`

## Maths

Inline $e^{i\\pi} + 1 = 0$ and a block:

$$
\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}
$$

> Quotes, images and horizontal rules work as well.

[^gfm]: GitHub-flavoured Markdown, plus footnotes like this one.
`;
