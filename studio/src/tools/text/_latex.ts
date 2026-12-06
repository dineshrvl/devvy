/**
 * A light LaTeX reader for the live preview: it shows the document's text structure and renders its maths.
 * It is not a TeX engine. Figures, tables, citations and custom packages only appear in the compiled PDF.
 */

export interface MathRenderer { renderToString(tex: string, options: Record<string, unknown>): string }

export const LATEX_SAMPLE = String.raw`\documentclass{article}
\usepackage{amsmath, amssymb}
\newcommand{\R}{\mathbb{R}}

\title{A Short Note on Series}
\author{Ada Lovelace}
\date{\today}

\begin{document}
\maketitle

\section{Introduction}
The \textbf{Basel problem} asks for the sum of the reciprocals of the squares.
Euler showed that the answer is $\pi^2/6$, a result that still \emph{surprises} students.

\begin{equation}
  \sum_{n=1}^{\infty} \frac{1}{n^2} = \frac{\pi^2}{6}
\end{equation}

\section{Two more results}
For $x \in \R$ with $|x| < 1$ the geometric series converges:
\[
  \sum_{k=0}^{\infty} x^k = \frac{1}{1 - x}.
\]

\begin{align}
  e^{i\theta} &= \cos\theta + i\sin\theta \\
  \int_{-\infty}^{\infty} e^{-x^2}\,dx &= \sqrt{\pi}
\end{align}

\begin{itemize}
  \item The first identity is Euler's formula.
  \item The second is the Gaussian integral, where $\sqrt{\pi} \approx 1.7725$.
\end{itemize}

\end{document}
`;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Remove comments: everything after an unescaped % on a line. */
export function stripComments(src: string): string {
  return src.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/(^|[^\\])%.*$/, '$1')).join('\n');
}

/** Read a {...} group starting at `i` (which must point at "{"). Returns the inside and the index after the closing brace. */
export function readGroup(s: string, i: number): { body: string; end: number } | null {
  if (s[i] !== '{') return null;
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === '\\') { j++; continue; }
    if (s[j] === '{') depth++;
    else if (s[j] === '}' && --depth === 0) return { body: s.slice(i + 1, j), end: j + 1 };
  }
  return null;
}

/** Macros from \newcommand, \renewcommand, \DeclareMathOperator and simple \def lines, in the form KaTeX accepts. */
export function readMacros(src: string): Record<string, string> {
  const macros: Record<string, string> = {};
  const re = /\\(?:re)?newcommand\*?\s*\{?\s*(\\[A-Za-z@]+)\s*\}?\s*(?:\[(\d)\])?\s*(?=\{)|\\DeclareMathOperator(\*?)\s*\{\s*(\\[A-Za-z@]+)\s*\}\s*(?=\{)|\\def\s*(\\[A-Za-z@]+)\s*(?=\{)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const g = readGroup(src, m.index + m[0].length);
    if (!g) continue;
    if (m[4]) macros[m[4]] = `\\operatorname${m[3] ? '*' : ''}{${g.body}}`;
    else macros[m[1] ?? m[5]] = g.body;
  }
  return macros;
}

const DISPLAY_ENVS = 'equation|align|gather|multline|eqnarray|alignat|flalign|displaymath|math|split';
const KATEX_ENVS = new Set(['equation', 'align', 'gather', 'alignat', 'split']);

export type Segment =
  | { kind: 'text'; value: string }
  | { kind: 'display'; tex: string; env?: string }
  | { kind: 'verbatim'; value: string };

/** Split the document body into display maths, verbatim blocks and ordinary text. */
export function segment(body: string): Segment[] {
  const re = new RegExp(String.raw`\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\begin\{(${DISPLAY_ENVS})(\*?)\}([\s\S]*?)\\end\{\3\4\}|\\begin\{(verbatim|lstlisting|minted)\*?\}(?:\[[^\]]*\])?(?:\{[^}]*\})?\n?([\s\S]*?)\\end\{\6\*?\}`, 'g');
  const out: Segment[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    if (m.index > last) out.push({ kind: 'text', value: body.slice(last, m.index) });
    if (m[6]) out.push({ kind: 'verbatim', value: m[7].replace(/\s+$/, '') });
    else if (m[3]) out.push({ kind: 'display', tex: m[5].trim(), env: m[3] + m[4] });
    else out.push({ kind: 'display', tex: (m[1] ?? m[2]).trim() });
    last = m.index + m[0].length;
  }
  if (last < body.length) out.push({ kind: 'text', value: body.slice(last) });
  return out;
}

/** The TeX handed to the maths renderer for a display block. */
export function displayTex(seg: Extract<Segment, { kind: 'display' }>): string {
  const tex = seg.tex.replace(/\\label\{[^}]*\}/g, '').trim();
  const env = seg.env?.replace('*', '');
  if (!env || env === 'displaymath' || env === 'math') return tex;
  if (KATEX_ENVS.has(env)) return env === 'split' ? `\\begin{split}${tex}\\end{split}` : `\\begin{${seg.env}}${tex}\\end{${seg.env}}`;
  if (env === 'multline') return `\\begin{gathered}${tex}\\end{gathered}`;
  if (env === 'flalign') return `\\begin{aligned}${tex}\\end{aligned}`;
  // eqnarray uses "& = &" around the relation; align uses a single "&".
  return `\\begin{aligned}${tex.replace(/&\s*([^&\\]*?)\s*&/g, '&$1 ')}\\end{aligned}`;
}

function renderMath(tex: string, display: boolean, katex: MathRenderer, macros: Record<string, string>): string {
  try {
    return katex.renderToString(tex, { displayMode: display, throwOnError: true, macros: { ...macros }, strict: 'ignore', trust: false });
  } catch (e) {
    const msg = String((e as Error)?.message ?? e).replace(/^KaTeX parse error:\s*/, '');
    return `<span class="dv-tex-error" title="${esc(msg)}">${esc(tex)}<small>${esc(msg)}</small></span>`;
  }
}

const SIMPLE: Record<string, [string, string]> = {
  textbf: ['<strong>', '</strong>'], textit: ['<em>', '</em>'], emph: ['<em>', '</em>'], textsl: ['<em>', '</em>'], underline: ['<u>', '</u>'],
  texttt: ['<code>', '</code>'], textsc: ['<span style="font-variant:small-caps">', '</span>'], textrm: ['', ''], textsf: ['', ''], text: ['', ''], mbox: ['', ''],
  footnote: ['<sup class="dv-tex-note">[', ']</sup>'], caption: ['<em>', '</em>'], url: ['<code>', '</code>'],
};
const DROP = new Set(['label', 'usepackage', 'documentclass', 'pagestyle', 'thispagestyle', 'bibliographystyle', 'bibliography', 'vspace', 'hspace', 'setlength', 'input', 'include', 'includegraphics', 'index', 'geometry', 'hypersetup']);
const DECL = /\\(?:maketitle|tableofcontents|newpage|clearpage|noindent|centering|par|bigskip|medskip|smallskip|hfill|vfill|item|appendix|small|large|Large|LARGE|huge|Huge|normalsize|footnotesize|tiny|bfseries|itshape|rmfamily|sffamily|ttfamily|today|quad|qquad)\b\*?/g;

/** Inline text (already HTML-escaped) with its formatting commands turned into tags. */
function inlineCommands(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '\\') { out += s[i]; continue; }
    const m = /^\\([A-Za-z]+)\*?/.exec(s.slice(i));
    if (!m) {
      const next = s[i + 1];
      if (next === '\\') { out += '<br>'; i++; if (s[i + 1] === '[') { const c = s.indexOf(']', i); if (c > 0) i = c; } }
      else if (next && '%&_#${} '.includes(next)) { out += next; i++; }
      else if (next === ',' || next === ';' || next === '!') { out += ' '; i++; }
      else out += '';
      continue;
    }
    const name = m[1];
    let j = i + m[0].length;
    // optional [..] arguments
    while (s[j] === '[') { const c = s.indexOf(']', j); if (c < 0) break; j = c + 1; }
    const g = readGroup(s, j);
    if (name === 'href' && g) { const g2 = readGroup(s, g.end); out += `<a href="${g.body.replace(/"/g, '&quot;')}" rel="noreferrer noopener" target="_blank">${inlineCommands(g2?.body ?? g.body)}</a>`; i = (g2?.end ?? g.end) - 1; continue; }
    if ((name === 'cite' || name === 'citep' || name === 'citet') && g) { out += `<span class="dv-tex-ref">[${g.body}]</span>`; i = g.end - 1; continue; }
    if ((name === 'ref' || name === 'eqref' || name === 'pageref' || name === 'autoref') && g) { out += `<span class="dv-tex-ref">(${g.body})</span>`; i = g.end - 1; continue; }
    if (name in SIMPLE && g) { out += SIMPLE[name][0] + inlineCommands(g.body) + SIMPLE[name][1]; i = g.end - 1; continue; }
    if (DROP.has(name)) { let end = g ? g.end : j; const g2 = g ? readGroup(s, end) : null; if (g2 && name === 'setlength') end = g2.end; i = end - 1; continue; }
    if (name === 'LaTeX' || name === 'TeX') { out += name; i = j - 1; if (s[j] === '{' && s[j + 1] === '}') i = j + 1; continue; }
    if (name === 'ldots' || name === 'dots') { out += '…'; i = j - 1; continue; }
    // Unknown command: keep its argument text, drop the command itself.
    if (g) { out += inlineCommands(g.body); i = g.end - 1; } else i = j - 1;
  }
  return out;
}

function inlineHtml(text: string, katex: MathRenderer, macros: Record<string, string>): string {
  const re = /\\\(([\s\S]+?)\\\)|(?<!\\)\$([^$\n][^$]*?)(?<!\\)\$/g;
  let out = '', last = 0;
  const plain = (t: string) => inlineCommands(esc(t.replace(DECL, ' ')).replace(/---/g, '—').replace(/--/g, '–').replace(/``|''/g, '"').replace(/~/g, '\u00A0')).replace(/[{}]/g, '');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    out += plain(text.slice(last, m.index)) + renderMath((m[1] ?? m[2]).trim(), false, katex, macros);
    last = m.index + m[0].length;
  }
  return out + plain(text.slice(last));
}

const HEAD: Record<string, string> = { part: 'h1', chapter: 'h1', section: 'h2', subsection: 'h3', subsubsection: 'h4', paragraph: 'h5', subparagraph: 'h6' };

/** Find the end of an environment that starts at `from` (just after its \begin{name}), allowing nesting. */
function envEnd(s: string, name: string, from: number): number {
  const re = new RegExp(String.raw`\\(begin|end)\{${name}\}`, 'g');
  re.lastIndex = from;
  let depth = 1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) { depth += m[1] === 'begin' ? 1 : -1; if (depth === 0) return m.index; }
  return -1;
}

function textBlocks(text: string, katex: MathRenderer, macros: Record<string, string>): string {
  let html = '';
  const envRe = /\\begin\{([A-Za-z]+)\*?\}/g;
  let last = 0;
  let m: RegExpExecArray | null;
  const flush = (chunk: string) => {
    // Headings split paragraphs; blank lines separate paragraphs.
    const parts = chunk.split(/(\\(?:part|chapter|section|subsection|subsubsection|paragraph|subparagraph)\*?\s*(?:\[[^\]]*\])?\s*(?=\{))/);
    for (let i = 0; i < parts.length; i++) {
      const h = /^\\([a-z]+)/.exec(parts[i]);
      if (h && HEAD[h[1]] && i + 1 < parts.length) {
        const g = readGroup(parts[i + 1], 0);
        if (g) { html += `<${HEAD[h[1]]}>${inlineHtml(g.body, katex, macros)}</${HEAD[h[1]]}>`; parts[i + 1] = parts[i + 1].slice(g.end); continue; }
      }
      for (const para of parts[i].split(/\n\s*\n/)) {
        const p = inlineHtml(para, katex, macros).trim();
        if (p.replace(/<br>|\s|\u00A0/g, '')) html += `<p>${p}</p>`;
      }
    }
  };
  while ((m = envRe.exec(text))) {
    const name = m[1];
    const end = envEnd(text, name, envRe.lastIndex);
    if (end < 0) continue;
    flush(text.slice(last, m.index));
    let inner = text.slice(envRe.lastIndex, end);
    const closeLen = (text.slice(end).match(/^\\end\{[A-Za-z]+\*?\}/) ?? [''])[0].length;
    if (name === 'itemize' || name === 'enumerate' || name === 'description') {
      const tag = name === 'enumerate' ? 'ol' : 'ul';
      inner = inner.replace(/^\s*\[[^\]]*\]/, '');
      const items = splitItems(inner);
      html += `<${tag}>${items.map((it) => `<li>${it.label ? `<strong>${inlineHtml(it.label, katex, macros)}</strong> ` : ''}${stripP(textBlocks(it.body, katex, macros))}</li>`).join('')}</${tag}>`;
    } else if (name === 'abstract') html += `<blockquote><strong>Abstract.</strong> ${stripP(textBlocks(inner, katex, macros))}</blockquote>`;
    else if (name === 'quote' || name === 'quotation') html += `<blockquote>${textBlocks(inner, katex, macros)}</blockquote>`;
    else if (name === 'center' || name === 'flushleft' || name === 'flushright' || name === 'document' || name === 'minipage') html += textBlocks(inner.replace(/^\s*(\[[^\]]*\])?(\{[^}]*\})?/, ''), katex, macros);
    else if (/^(theorem|lemma|proposition|corollary|definition|remark|example|proof)$/.test(name)) html += `<blockquote><strong>${name[0].toUpperCase()}${name.slice(1)}.</strong> ${stripP(textBlocks(inner, katex, macros))}</blockquote>`;
    else if (name === 'figure' || name === 'table' || name === 'tabular' || name === 'tikzpicture' || name === 'thebibliography') {
      const cap = /\\caption\s*(?=\{)/.exec(inner);
      const g = cap ? readGroup(inner, cap.index + cap[0].length) : null;
      html += `<div class="dv-tex-skip">${name === 'thebibliography' ? 'Bibliography' : name === 'tabular' ? 'Table' : name[0].toUpperCase() + name.slice(1)}${g ? `: ${inlineHtml(g.body, katex, macros)}` : ''} <span>shown in the compiled PDF</span></div>`;
    } else html += textBlocks(inner, katex, macros);
    last = end + closeLen;
    envRe.lastIndex = last;
  }
  flush(text.slice(last));
  return html;
}
const stripP = (h: string) => (/^<p>[\s\S]*<\/p>$/.test(h) && h.indexOf('<p>', 1) < 0 ? h.slice(3, -4) : h);

function splitItems(inner: string): { label: string; body: string }[] {
  // Split on \item at nesting depth 0 only.
  const items: { label: string; body: string }[] = [];
  const re = /\\(begin|end)\{(?:itemize|enumerate|description)\}|\\item\b\s*(?:\[([^\]]*)\])?/g;
  let depth = 0, start = -1, label = '';
  let m: RegExpExecArray | null;
  while ((m = re.exec(inner))) {
    if (m[1]) { depth += m[1] === 'begin' ? 1 : -1; continue; }
    if (depth !== 0) continue;
    if (start >= 0) items.push({ label, body: inner.slice(start, m.index) });
    start = m.index + m[0].length; label = m[2] ?? '';
  }
  if (start >= 0) items.push({ label, body: inner.slice(start) });
  return items;
}

export interface LatexPreview { html: string; mathBlocks: number; inlineMath: number; hasDocument: boolean }

/** HTML preview of a LaTeX document. `katex` is passed in so this stays a pure function. */
export function latexPreview(source: string, katex: MathRenderer): LatexPreview {
  const src = stripComments(source);
  const macros = readMacros(src);
  const begin = src.indexOf('\\begin{document}');
  const endDoc = src.indexOf('\\end{document}');
  const hasDocument = begin >= 0;
  const preamble = hasDocument ? src.slice(0, begin) : '';
  let body = hasDocument ? src.slice(begin + 16, endDoc > begin ? endDoc : undefined) : src;
  if (!hasDocument) body = body.replace(/\\(?:re)?newcommand\*?[^\n]*\n?/g, '').replace(/\\DeclareMathOperator\*?[^\n]*\n?/g, '');
  const meta = (name: string) => { const m = new RegExp(String.raw`\\${name}\s*(?=\{)`).exec(preamble + body); const g = m ? readGroup(preamble + body, m.index + m[0].length) : null; return g?.body ?? ''; };
  let html = '';
  if (/\\maketitle\b/.test(body)) {
    const title = meta('title'), author = meta('author'), date = meta('date');
    if (title) html += `<h1 class="dv-tex-title">${inlineHtml(title, katex, macros)}</h1>`;
    const by = [author && inlineHtml(author.replace(/\\and\b/g, ', '), katex, macros), date && !/\\today/.test(date) ? inlineHtml(date, katex, macros) : ''].filter(Boolean).join(' · ');
    if (by) html += `<p class="dv-tex-by">${by}</p>`;
  }
  body = body.replace(/\\(title|author|date)\s*(?=\{)/g, '\\label');
  // Display maths and verbatim blocks are rendered first and put back after the text is laid out,
  // so that a formula inside a list or a theorem stays inside it.
  let mathBlocks = 0;
  const stash: string[] = [];
  let work = '';
  for (const seg of segment(body)) {
    if (seg.kind === 'text') { work += seg.value; continue; }
    if (seg.kind === 'display') { mathBlocks++; stash.push(`<div class="dv-tex-display">${renderMath(displayTex(seg), true, katex, macros)}</div>`); }
    else stash.push(`<pre><code>${esc(seg.value)}</code></pre>`);
    work += `\n\n@@DV${stash.length - 1}@@\n\n`;
  }
  html += textBlocks(work, katex, macros).replace(/<p>@@DV(\d+)@@<\/p>|@@DV(\d+)@@/g, (_, a, b) => stash[Number(a ?? b)]);
  const inlineMath = (body.replace(/\$\$[\s\S]+?\$\$/g, '').match(/\\\([\s\S]+?\\\)|(?<!\\)\$[^$\n][^$]*?(?<!\\)\$/g) ?? []).length;
  return { html, mathBlocks, inlineMath, hasDocument };
}
