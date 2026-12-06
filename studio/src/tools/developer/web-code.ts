import { defineTool, Idle, type OptionSpec, type Output } from '~/core/types';
import { prettierError, prettierFormat, prettierOptionSpecs, prettierOptionsFrom, sizeRows, type PrettierLang } from './_prettier';

const need = (s: string | undefined) => { if (!s?.trim()) throw new Idle(); return s; };
const mod = (m: any) => m?.default ?? m;

// ---------- CSS minifier (csso) ----------

export interface CssMinifyOptions {
  /** Merge and reorder rules where that is safe. Off keeps every rule where it was written. */
  restructure?: boolean;
  /** Keep comments that start with /*! (licence notices). */
  keepImportant?: boolean;
}

/** Minify CSS with csso: whitespace, comments, shorter colours and numbers, merged declarations and rules. */
export async function minifyCss(css: string, o: CssMinifyOptions = {}): Promise<string> {
  const csso = mod(await import('csso'));
  try {
    return csso.minify(css, { restructure: o.restructure !== false, comments: o.keepImportant === false ? false : 'exclamation' }).css;
  } catch (e) {
    const err = e as { message?: string; line?: number; column?: number };
    throw new Error(`This CSS could not be parsed: ${err.message ?? e}${err.line ? ` (line ${err.line}, column ${err.column})` : ''}`);
  }
}

// ---------- JavaScript minifier (terser) ----------

export interface JsMinifyOptions {
  compress?: boolean;
  mangle?: boolean;
  /** Also rename and drop unused top-level names. Only safe when nothing outside the file uses them. */
  toplevel?: boolean;
  sourceType?: 'auto' | 'script' | 'module';
  ecma?: 5 | 2015 | 2017 | 2020;
  /** Keep /*! ... *\/, @license and @preserve comments. */
  keepLicence?: boolean;
  dropConsole?: boolean;
  dropDebugger?: boolean;
  keepNames?: boolean;
  sourceMap?: boolean;
  filename?: string;
}

/** Minify JavaScript with terser. "auto" treats code with import or export statements as a module. */
export async function minifyJs(js: string, o: JsMinifyOptions = {}): Promise<{ code: string; map?: string; module: boolean }> {
  const { minify } = await import('terser');
  const build = (module: boolean) => minify({ [o.filename ?? 'input.js']: js }, {
    module, ecma: o.ecma ?? 2020, toplevel: !!o.toplevel,
    compress: o.compress === false ? false : { drop_console: !!o.dropConsole, drop_debugger: o.dropDebugger !== false, passes: 2 },
    mangle: o.mangle === false ? false : {},
    keep_fnames: !!o.keepNames, keep_classnames: !!o.keepNames,
    format: { comments: o.keepLicence === false ? false : 'some' },
    sourceMap: o.sourceMap ? { filename: 'output.min.js', url: 'output.min.js.map' } : false,
  });
  const fail = (e: unknown) => {
    const err = e as { message?: string; line?: number; col?: number };
    return new Error(`This JavaScript could not be parsed: ${err.message ?? e}${err.line ? ` (line ${err.line}, column ${(err.col ?? 0) + 1})` : ''}. TypeScript and JSX must be compiled to JavaScript first.`);
  };
  // terser accepts import and export in a classic script without complaint, so look for them first.
  const looksModule = /^\s*(?:import\s*(?:[\w{*"']|\()|export\s+(?:default|const|let|var|function|class|async|\{|\*))/m.test(js) || /\bimport\.meta\b/.test(js);
  const order = o.sourceType === 'module' ? [true] : o.sourceType === 'script' ? [false] : looksModule ? [true, false] : [false, true];
  let first: unknown;
  for (const module of order) {
    try {
      const r = await build(module);
      return { code: r.code ?? '', map: typeof r.map === 'string' ? r.map : r.map ? JSON.stringify(r.map) : undefined, module };
    } catch (e) { first ??= e; }
  }
  throw fail(first);
}

// ---------- HTML minifier ----------

export interface HtmlMinifyOptions {
  /** Remove comments. Conditional comments and server-side includes are always kept. */
  comments?: boolean;
  /**
   * conservative: runs of whitespace become one space.
   * smart (default): also removes whitespace next to block-level tags, where browsers ignore it.
   * aggressive: also removes whitespace between any two tags, which can close gaps between inline elements.
   */
  whitespace?: 'conservative' | 'smart' | 'aggressive';
  /** Minify style blocks and style attributes with csso. */
  css?: boolean;
  /** Minify script blocks and on* handlers with terser, and compact JSON blocks. */
  js?: boolean;
  /** disabled="disabled" becomes disabled. */
  booleans?: boolean;
  /** Drop type="text/javascript" and type="text/css", which are the defaults. */
  redundant?: boolean;
  /** Remove quotes around attribute values that do not need them. */
  quotes?: boolean;
}

interface Attr { name: string; value: string | null; quote: string }
interface Tag { name: string; close: boolean; attrs: Attr[]; selfClose: boolean; end: number }
type Tok =
  | { t: 'text'; v: string }
  | { t: 'tag'; v: string; block: boolean }
  /** Kept as written: comments, CDATA, script, style, pre and textarea. `through` means whitespace rules look past it. */
  | { t: 'raw'; v: string; block: boolean; through: boolean };

const WS = /[ \t\n\r\f]/;
const BLOCK = new Set(('html head body title meta link base script style noscript template address article aside blockquote body br caption center col colgroup dd details dialog dir div dl dt '
  + 'fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 header hgroup hr legend li main menu nav ol optgroup option p pre search section summary table tbody td tfoot th thead tr ul').split(' '));
const BOOLEAN = new Set(('allowfullscreen async autofocus autoplay checked controls default defer disabled formnovalidate hidden inert ismap itemscope loop multiple muted nomodule novalidate open '
  + 'playsinline readonly required reversed selected').split(' '));
const JS_TYPES = new Set(['', 'text/javascript', 'application/javascript', 'text/ecmascript', 'application/ecmascript', 'module']);
const JSON_TYPES = new Set(['application/json', 'application/ld+json', 'importmap', 'speculationrules']);

/** Read one tag starting at `i` (which points at "<"). Returns null when it is not a complete tag. */
export function parseTag(s: string, i: number): Tag | null {
  let j = i + 1;
  const close = s[j] === '/';
  if (close) j++;
  const start = j;
  while (j < s.length && !WS.test(s[j]) && s[j] !== '>' && s[j] !== '/') j++;
  const name = s.slice(start, j);
  if (!/^[a-zA-Z][^\s/>]*$/.test(name)) return null;
  const attrs: Attr[] = [];
  let selfClose = false;
  for (;;) {
    while (j < s.length && WS.test(s[j])) j++;
    if (j >= s.length) return null;
    if (s[j] === '>') return { name, close, attrs, selfClose, end: j + 1 };
    if (s[j] === '/') { selfClose = s[j + 1] === '>'; j++; continue; }
    const a = j;
    // A "=" as the very first character is part of the name, as the HTML parser treats it.
    j++;
    while (j < s.length && !WS.test(s[j]) && s[j] !== '=' && s[j] !== '>' && s[j] !== '/') j++;
    const attr: Attr = { name: s.slice(a, j), value: null, quote: '' };
    let k = j;
    while (k < s.length && WS.test(s[k])) k++;
    if (s[k] === '=') {
      k++;
      while (k < s.length && WS.test(s[k])) k++;
      if (s[k] === '"' || s[k] === "'") {
        const q = s[k], e = s.indexOf(q, k + 1);
        if (e < 0) return null;
        attr.value = s.slice(k + 1, e); attr.quote = q; j = e + 1;
      } else {
        const b = k;
        while (k < s.length && !WS.test(s[k]) && s[k] !== '>') k++;
        attr.value = s.slice(b, k); j = k;
      }
    }
    attrs.push(attr);
  }
}

interface Jobs { css: boolean; js: boolean; notes: string[]; o: HtmlMinifyOptions }

async function writeTag(tag: Tag, jobs: Jobs): Promise<string> {
  const { o } = jobs;
  if (tag.close) return `</${tag.name}>`;
  const lower = tag.name.toLowerCase();
  let out = `<${tag.name}`;
  let lastUnquoted = false;
  const rel = tag.attrs.find((a) => a.name.toLowerCase() === 'rel')?.value?.toLowerCase() ?? '';
  for (const a of tag.attrs) {
    const n = a.name.toLowerCase();
    let v = a.value;
    if (v !== null && o.redundant !== false) {
      const t = v.trim().toLowerCase();
      if (lower === 'script' && ((n === 'type' && (t === 'text/javascript' || t === 'application/javascript')) || (n === 'language' && t === 'javascript'))) continue;
      if ((lower === 'style' || (lower === 'link' && rel === 'stylesheet')) && n === 'type' && t === 'text/css') continue;
    }
    if (v !== null && o.booleans !== false && BOOLEAN.has(n) && (v === '' || v.toLowerCase() === n)) v = null;
    if (v !== null && n === 'class') v = v.split(/[ \t\n\r\f]+/).filter(Boolean).join(' ');
    if (v !== null && n === 'style' && jobs.css && v.trim() && !v.includes('&')) {
      try { v = mod(await import('csso')).minifyBlock(v).css; } catch { /* keep as written */ }
    }
    if (v !== null && jobs.js && /^on[a-z]+$/.test(n) && v.trim() && !v.includes('&')) {
      try {
        const { minify } = await import('terser');
        const r = await minify(v, { parse: { bare_returns: true }, compress: false, mangle: false, format: { quote_style: a.quote === "'" ? 2 : 1, semicolons: true } });
        if (r.code) v = r.code.replace(/;$/, '');
      } catch { /* keep as written */ }
    }
    if (v === null) { out += ` ${a.name}`; lastUnquoted = false; continue; }
    let q = a.quote;
    if (q && v.includes(q)) {
      const other = q === '"' ? "'" : '"';
      if (v.includes(other)) v = a.value!; else q = other;
    }
    if (!q && (v === '' || /[\s"'`=<>]/.test(v))) q = v.includes('"') ? "'" : '"';
    if (q && o.quotes && v !== '' && /^[^\s"'`=<>]+$/.test(v)) q = '';
    out += ` ${a.name}=${q}${v}${q}`;
    lastUnquoted = !q;
  }
  if (tag.selfClose) out += lastUnquoted ? ' /' : '/';
  return `${out}>`;
}

async function writeScript(tag: Tag, body: string, jobs: Jobs, index: number): Promise<string> {
  const type = (tag.attrs.find((a) => a.name.toLowerCase() === 'type')?.value ?? '').trim().toLowerCase();
  if (!jobs.js || !body.trim()) return jobs.js && !body.trim() ? '' : body;
  if (JSON_TYPES.has(type)) {
    try { return JSON.stringify(JSON.parse(body)).replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '\\u003c!--'); }
    catch { jobs.notes.push(`JSON block ${index} is not valid JSON and was left as written.`); return body; }
  }
  if (!JS_TYPES.has(type)) return body;
  try { return (await minifyJs(body, { sourceType: type === 'module' ? 'module' : 'script' })).code; }
  catch (e) { jobs.notes.push(`Script block ${index} was left as written. ${(e as Error).message}`); return body; }
}

/**
 * Minify HTML. The document is read tag by tag, so attribute values, pre, textarea, comments that
 * must stay and unknown script types are never touched. Style blocks and style attributes go
 * through csso; script blocks and event handlers go through terser. A block that fails to parse is
 * left exactly as written and reported in `notes`.
 */
export async function minifyHtml(html: string, o: HtmlMinifyOptions = {}): Promise<{ html: string; notes: string[] }> {
  const jobs: Jobs = { css: o.css !== false, js: o.js !== false, notes: [], o };
  const mode = o.whitespace ?? 'smart';
  const toks: Tok[] = [];
  const text = (v: string) => { const last = toks[toks.length - 1]; if (last?.t === 'text') last.v += v; else if (v) toks.push({ t: 'text', v }); };
  let i = 0, scripts = 0, styles = 0;
  const s = html;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) { text(s.slice(i)); break; }
    if (lt > i) text(s.slice(i, lt));
    i = lt;
    if (s.startsWith('<!--', i)) {
      let e = s.indexOf('-->', i + 4); e = e < 0 ? s.length : e + 3;
      const c = s.slice(i, e);
      if (o.comments === false || /^<!--(\[if |<!\[endif|#|\s*\/?ko\s)/.test(c)) toks.push({ t: 'raw', v: c, block: false, through: true });
      i = e; continue;
    }
    if (s.startsWith('<![CDATA[', i)) {
      let e = s.indexOf(']]>', i); e = e < 0 ? s.length : e + 3;
      toks.push({ t: 'raw', v: s.slice(i, e), block: false, through: false });
      i = e; continue;
    }
    if (s[i + 1] === '!' || s[i + 1] === '?') {
      let e = s.indexOf('>', i); e = e < 0 ? s.length : e + 1;
      toks.push({ t: 'tag', v: s.slice(i, e).replace(/[ \t\n\r\f]+/g, ' ').replace(/ >$/, '>'), block: true });
      i = e; continue;
    }
    const tag = parseTag(s, i);
    if (!tag) { text('<'); i++; continue; }
    const lower = tag.name.toLowerCase();
    i = tag.end;
    if (!tag.close && !tag.selfClose && (lower === 'script' || lower === 'style' || lower === 'pre' || lower === 'textarea')) {
      const re = new RegExp(`</${lower}[ \\t\\n\\r\\f]*>`, 'ig');
      re.lastIndex = i;
      const m = re.exec(s);
      const bodyEnd = m ? m.index : s.length, end = m ? m.index + m[0].length : s.length;
      let body = s.slice(i, bodyEnd);
      if (lower === 'script') body = await writeScript(tag, body, jobs, ++scripts);
      else if (lower === 'style' && jobs.css && body.trim()) {
        styles++;
        try { body = (await minifyCss(body)).replace(/<\/(style)/gi, '<\\/$1'); }
        catch (e) { jobs.notes.push(`Style block ${styles} was left as written. ${(e as Error).message}`); }
      }
      const raw = lower === 'script' || lower === 'style';
      toks.push({ t: 'raw', v: `${await writeTag(tag, jobs)}${body}${m ? `</${tag.name}>` : ''}`, block: lower === 'pre', through: raw });
      i = end; continue;
    }
    toks.push({ t: 'tag', v: await writeTag(tag, jobs), block: BLOCK.has(lower) });
  }
  // Whitespace: decide for each text run by looking at its real neighbours.
  const edge = (from: number, step: 1 | -1): Tok | undefined => {
    for (let k = from + step; k >= 0 && k < toks.length; k += step) { const t = toks[k]; if (!(t.t === 'raw' && t.through)) return t; }
    return undefined;
  };
  const isBlock = (t: Tok | undefined) => !t || (t.t !== 'text' && t.block);
  let out = '';
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.t !== 'text') { out += t.v; continue; }
    let v = t.v.replace(/[ \t\n\r\f]+/g, ' ');
    if (mode !== 'conservative') {
      const prev = edge(k, -1), next = edge(k, 1);
      if (isBlock(prev)) v = v.replace(/^ /, '');
      if (isBlock(next)) v = v.replace(/ $/, '');
      if (mode === 'aggressive' && v === ' ' && prev?.t !== 'text' && next?.t !== 'text') v = '';
    }
    out += v;
  }
  return { html: mode === 'conservative' ? out.trim() : out, notes: jobs.notes };
}

// ---------- formatting ----------

const beautify = async () => mod(await import('js-beautify'));
const beautifyOpts = (opt: Record<string, any>) => ({
  ...(opt.useTabs ? { indent_with_tabs: true, indent_size: 1 } : { indent_size: Number(opt.tabWidth) || 2, indent_char: ' ' }),
  wrap_line_length: Number(opt.printWidth) || 0, end_with_newline: true, preserve_newlines: true, max_preserve_newlines: 2,
});
const isPrettier = (o: Record<string, any>) => o.engine !== 'beautify';
const engine = (what: string): OptionSpec => ({ id: 'engine', label: 'Formatter', kind: 'select', default: 'prettier',
  help: `Prettier gives the standard layout but needs ${what} that parses. js-beautify only re-indents, so it also works on broken or partial code.`,
  choices: [{ value: 'prettier', label: 'Prettier' }, { value: 'beautify', label: 'js-beautify (tolerant)' }] });

async function withPrettier(src: string, lang: PrettierLang, opt: Record<string, any>, what: string, hint = ''): Promise<string> {
  try { return await prettierFormat(src, lang, prettierOptionsFrom(opt)); }
  catch (e) { const err = prettierError(e, what); throw new Error(hint ? `${err.message}\n\n${hint}` : err.message); }
}
const TOLERANT_HINT = 'To re-indent code that does not parse, set Formatter to js-beautify.';

const minified = async (src: string, out: string, language: string, filename: string, extra: { title: string; output: Output }[] = []): Promise<Output> => ({
  kind: 'multi', parts: [
    { title: 'Minified', output: { kind: 'code', language, value: out, filename } },
    { title: 'Size', output: { kind: 'kv', hero: true, rows: await sizeRows(src, out) } },
    ...extra,
  ] });

const HTML_SAMPLE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Demo page</title>
<style type="text/css">
  body { margin: 0px; font-family: system-ui, sans-serif; color: #ff0000; }
  .card > h1:hover { color: #00aa77; }
</style>
<script type="text/javascript">
  function greet(name) {
    const message = "Hello, " + name + "!";
    console.log(message);
    return message;
  }
  document.addEventListener("DOMContentLoaded", function () { greet("world"); });
</script>
</head>
<body>
<!-- main content -->
<main class="card   wide"   id="app"><h1>Hello,   world</h1>
<p style="margin: 0px 0px 8px 0px; color: #ffffff">Some <b>bold</b> and <i>italic</i> text.</p>
<input type="text" disabled="disabled" value="x">
<pre>
  spacing   stays
</pre>
</main>
</body>
</html>`;
const CSS_SAMPLE = `/* layout */
.card , .panel{ margin : 0px auto ; padding: 12px 16px 12px 16px; background: url( img/bg.png ) no-repeat , #ffffff; }
.card > h1 :hover { color : #00AA77 !important; font: 600 14px/1.4 "Inter", sans-serif }
.panel { color: #ff0000; }
.panel { font-weight: bold; }
@media (min-width: 600px) and (max-width: 900px) { .card{ width: calc(100% - 2 * 16px) } }
a::after{content:" > ";}`;
const JS_SAMPLE = `// Group orders by customer and total them
import { formatMoney } from "./money.js";

export async function loadTotals(url, {retries = 3, currency = 'USD'} = {}) {
  let lastError
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const response = await fetch(url, {headers: {Accept: "application/json"}});
      if (!response.ok) throw new Error(\`Request failed: \${response.status}\`)
      const orders = await response.json();
      const totals = orders.reduce((byCustomer, order) => { byCustomer[order.customer] = (byCustomer[order.customer] ?? 0) + order.amount; return byCustomer }, {})
      return Object.entries(totals).map(([customer, amount]) => ({customer, total: formatMoney(amount, currency)}))
    } catch (error) { lastError = error; console.debug("retrying", attempt) }
  }
  throw lastError
}`;
const TS_SAMPLE = `type Status = "open"|"closed"|"draft"
interface Ticket<T extends object = {}> { id: number; title: string; status: Status; meta?: T, tags: readonly string[] }

export enum Priority { Low, Medium, High }

export class TicketStore<T extends object> {
  private items = new Map<number, Ticket<T>>()
  constructor(private readonly onChange?: (ticket: Ticket<T>) => void) {}
  add(ticket: Ticket<T>): this { this.items.set(ticket.id, ticket); this.onChange?.(ticket); return this }
  byStatus(status: Status): Ticket<T>[] { return [...this.items.values()].filter((t): t is Ticket<T> => t.status === status) }
}

export const isOpen = <T extends object>(t: Ticket<T>): boolean => t.status === "open" satisfies boolean`;

export default defineTool({
  id: 'web-code', name: 'HTML, CSS & JavaScript', category: 'developer', icon: 'CodeXml',
  description: 'Format HTML, CSS, JavaScript and TypeScript with Prettier. Minify with csso and terser, with sizes before and after.',
  keywords: ['html', 'css', 'javascript', 'typescript', 'js', 'ts', 'scss', 'less', 'jsx', 'tsx', 'prettier', 'beautify', 'prettify', 'compress', 'uglify', 'terser', 'csso'],
  modes: [
    { id: 'html-formatter', name: 'Format HTML',
      help: {
        summary: 'Re-indents HTML so the nesting of tags is easy to follow. The CSS inside <style> and the JavaScript inside <script> are formatted too. Use it on minified or hand-edited pages.',
        example: { input: '<ul><li>One</li><li>Two</li></ul>', output: '<ul>\n  <li>One</li>\n  <li>Two</li>\n</ul>' },
        notes: [
          'Prettier stops with an error on HTML it cannot parse, such as an unclosed tag. Set Formatter to js-beautify to re-indent broken or partial HTML.',
          'With js-beautify, only Print width, Tab width and Indent with tabs apply.',
          'Template languages (PHP, Jinja, Handlebars, ERB) are not understood and may be rearranged. Check the result.',
          'The formatter code is loaded the first time you use it, so the first run takes a moment longer.',
        ],
      },
      keywords: ['beautify', 'pretty', 'indent', 'prettier', 'vue'],
      description: 'Formats HTML with Prettier, including the CSS and JavaScript inside style and script tags.',
      inputs: [{ id: 'src', kind: 'code', language: 'html', label: 'HTML', sample: HTML_SAMPLE }],
      options: [
        engine('markup'),
        { id: 'syntax', label: 'Syntax', kind: 'select', default: 'html', showIf: isPrettier, choices: [{ value: 'html', label: 'HTML' }, { value: 'vue', label: 'Vue single-file component' }] },
        ...prettierOptionSpecs([]),
        ...prettierOptionSpecs(['html'], isPrettier).slice(3),
      ],
      run: async ({ input, opt }) => {
        const src = need(input.src);
        if (!isPrettier(opt)) return { kind: 'code', language: 'html', value: (await beautify()).html(src, { ...beautifyOpts(opt), indent_inner_html: true, extra_liners: [] }) };
        return { kind: 'code', language: 'html', value: await withPrettier(src, opt.syntax === 'vue' ? 'vue' : 'html', opt, 'HTML', TOLERANT_HINT) };
      } },

    { id: 'css-formatter', name: 'Format CSS',
      help: {
        summary: 'Lays out a stylesheet with one declaration per line and consistent spacing. Also formats SCSS and Less, two languages that compile to CSS.',
        example: { input: 'a{color:red;margin:0}', output: 'a {\n  color: red;\n  margin: 0;\n}' },
        notes: [
          'Only the layout changes. Values, colours and the order of rules stay as written.',
          'Set Syntax to SCSS or Less for those files; as plain CSS some of their syntax will not parse.',
          'The indented Sass syntax (.sass files) is not supported.',
        ],
      },
      keywords: ['beautify', 'pretty', 'indent', 'prettier', 'scss', 'sass', 'less'],
      description: 'Formats CSS, SCSS and Less with Prettier.',
      inputs: [{ id: 'src', kind: 'code', language: 'css', label: 'CSS', sample: CSS_SAMPLE }],
      options: [
        engine('a stylesheet'),
        { id: 'syntax', label: 'Syntax', kind: 'select', default: 'css', showIf: isPrettier, choices: [{ value: 'css', label: 'CSS' }, { value: 'scss', label: 'SCSS' }, { value: 'less', label: 'Less' }] },
        ...prettierOptionSpecs([]),
        ...prettierOptionSpecs(['quotes'], isPrettier).slice(3),
      ],
      run: async ({ input, opt }) => {
        const src = need(input.src);
        if (!isPrettier(opt)) return { kind: 'code', language: 'css', value: (await beautify()).css(src, { ...beautifyOpts(opt), selector_separator_newline: true, newline_between_rules: true }) };
        const lang = (['css', 'scss', 'less'] as const).find((l) => l === opt.syntax) ?? 'css';
        return { kind: 'code', language: lang, value: await withPrettier(src, lang, opt, lang === 'css' ? 'CSS' : lang === 'scss' ? 'SCSS' : 'Less', TOLERANT_HINT) };
      } },

    { id: 'javascript-formatter', name: 'Format JavaScript',
      help: {
        summary: 'Rewrites JavaScript in a consistent, readable layout. Use it to tidy your own code or to read a minified file. JSX (the HTML-like syntax used by React) is accepted.',
        example: { input: 'const a={b:1,c:[1,2]};function f(x){return x*2}', output: 'const a = { b: 1, c: [1, 2] };\nfunction f(x) {\n  return x * 2;\n}' },
        notes: [
          'Formatting minified code restores the layout only. Shortened variable names stay short.',
          'Prettier needs code that parses. Set Formatter to js-beautify to re-indent a fragment or code with a syntax error.',
          'TypeScript will not parse here. Use Format TypeScript.',
        ],
      },
      keywords: ['js', 'jsx', 'beautify', 'pretty', 'prettier', 'ecmascript', 'react', 'unminify'],
      description: 'Formats JavaScript and JSX with Prettier. Also a quick way to read minified code.',
      inputs: [{ id: 'src', kind: 'code', language: 'javascript', label: 'JavaScript', sample: JS_SAMPLE }],
      options: [
        engine('code'),
        ...prettierOptionSpecs([]),
        ...prettierOptionSpecs(['quotes', 'semi', 'commas', 'js'], isPrettier).slice(3),
        { id: 'jsxSingleQuote', label: 'Single quotes in JSX', kind: 'toggle', showIf: isPrettier },
      ],
      run: async ({ input, opt }) => {
        const src = need(input.src);
        if (!isPrettier(opt)) return { kind: 'code', language: 'javascript', value: (await beautify()).js(src, { ...beautifyOpts(opt), e4x: true }) };
        return { kind: 'code', language: 'javascript', value: await withPrettier(src, 'javascript', opt, 'JavaScript', TOLERANT_HINT) };
      } },

    { id: 'typescript-formatter', name: 'Format TypeScript',
      help: {
        summary: 'Rewrites TypeScript in a consistent, readable layout. TSX (TypeScript with React markup) is accepted.',
        example: { input: 'type A={id:number;name?:string}', output: 'type A = { id: number; name?: string };' },
        notes: [
          'The code is formatted, not compiled or type-checked. Type errors are not reported; only syntax errors stop it.',
          'There is no tolerant fallback here: the code must parse.',
        ],
      },
      keywords: ['ts', 'tsx', 'beautify', 'pretty', 'prettier', 'react'],
      description: 'Formats TypeScript and TSX with Prettier.',
      inputs: [{ id: 'src', kind: 'code', language: 'typescript', label: 'TypeScript', sample: TS_SAMPLE }],
      options: prettierOptionSpecs(['quotes', 'semi', 'commas', 'js']),
      run: async ({ input, opt }) => ({ kind: 'code', language: 'typescript', value: await withPrettier(need(input.src), 'typescript', opt, 'TypeScript') }) },

    { id: 'html-minifier', name: 'Minify HTML',
      help: {
        summary: 'Makes an HTML file smaller without changing how the page looks or works, by removing comments and whitespace the browser ignores and minifying the CSS and JavaScript inside it. Shows the size before and after, plain and gzipped.',
        steps: [
          'Paste the HTML.',
          'Leave Whitespace on Smart unless you know the page needs otherwise.',
          'Check the Size tab, and the Notes tab if one appears: it lists any style or script block that could not be minified and was left as written.',
        ],
        notes: [
          'The contents of <pre> and <textarea>, and scripts of unknown types (templates, for example), are never changed.',
          'The HTML is not validated or repaired. Unclosed tags stay unclosed.',
          'Linked .css and .js files are not fetched. Minify those with the other tools on this screen.',
          'Test the page after using Aggressive whitespace or "Remove attribute quotes".',
        ],
      },
      keywords: ['compress', 'shrink', 'inline css', 'inline js'],
      description: 'Removes comments and whitespace browsers ignore, minifies style blocks and style attributes with csso and script blocks with terser. pre, textarea and unknown script types are left exactly as they are.',
      inputs: [{ id: 'src', kind: 'code', language: 'html', label: 'HTML', sample: HTML_SAMPLE }],
      options: [
        { id: 'whitespace', label: 'Whitespace', kind: 'select', default: 'smart',
          help: 'Smart is safe unless CSS turns a block element inline or sets white-space: pre. Aggressive can close the gap between inline elements such as links and buttons.',
          choices: [{ value: 'conservative', label: 'Conservative: collapse to one space' }, { value: 'smart', label: 'Smart: also remove around block tags' }, { value: 'aggressive', label: 'Aggressive: remove between all tags' }] },
        { id: 'comments', label: 'Remove comments', kind: 'toggle', default: true, help: 'Conditional comments and server-side includes are always kept.' },
        { id: 'css', label: 'Minify inline CSS', kind: 'toggle', default: true, help: 'Style blocks and style attributes, with csso.' },
        { id: 'js', label: 'Minify inline JavaScript', kind: 'toggle', default: true, help: 'Script blocks and on* handlers, with terser. JSON blocks are compacted. Top-level names are kept so other scripts can still use them.' },
        { id: 'booleans', label: 'Shorten boolean attributes', kind: 'toggle', default: true, help: 'disabled="disabled" becomes disabled.' },
        { id: 'redundant', label: 'Remove default type attributes', kind: 'toggle', default: true, help: 'type="text/javascript" on script and type="text/css" on style and stylesheet links.' },
        { id: 'quotes', label: 'Remove attribute quotes where safe', kind: 'toggle', help: 'class="card" becomes class=card. Valid HTML, but some older tools and XML parsers reject it.' },
      ],
      run: async ({ input, opt }) => {
        const src = need(input.src);
        const r = await minifyHtml(src, { whitespace: opt.whitespace, comments: !!opt.comments, css: !!opt.css, js: !!opt.js, booleans: !!opt.booleans, redundant: !!opt.redundant, quotes: !!opt.quotes });
        return minified(src, r.html, 'html', 'index.min.html', r.notes.length ? [{ title: `Notes (${r.notes.length})`, output: { kind: 'code', value: r.notes.join('\n\n') } }] : []);
      } },

    { id: 'css-minifier', name: 'Minify CSS',
      help: {
        summary: 'Makes a stylesheet as small as possible without changing what it does: removes whitespace and comments, shortens colours and numbers, and merges rules. Shows the size before and after, plain and gzipped.',
        example: { input: 'a { color: #ff0000; margin: 0px; }', output: 'a{color:red;margin:0}' },
        notes: [
          'Plain CSS only. Compile SCSS or Less to CSS first.',
          'Merging can change the order of rules. If the page looks different afterwards, turn off "Merge and reorder rules".',
          'CSS that cannot be parsed is an error; some invalid declarations are dropped without one.',
        ],
      },
      keywords: ['compress', 'shrink', 'csso', 'optimise', 'optimize'],
      description: 'Minifies CSS with csso: whitespace and comments, shorter colours, numbers and shorthands, and merged rules.',
      inputs: [{ id: 'src', kind: 'code', language: 'css', label: 'CSS', sample: CSS_SAMPLE }],
      options: [
        { id: 'restructure', label: 'Merge and reorder rules', kind: 'toggle', default: true, help: 'Combines rules with the same selector or the same declarations. Turn off to keep every rule where it was written.' },
        { id: 'keepImportant', label: 'Keep /*! ... */ comments', kind: 'toggle', default: true, help: 'These usually hold licence notices.' },
      ],
      run: async ({ input, opt }) => {
        const src = need(input.src);
        return minified(src, await minifyCss(src, { restructure: !!opt.restructure, keepImportant: !!opt.keepImportant }), 'css', 'styles.min.css');
      } },

    { id: 'javascript-minifier', name: 'Minify JavaScript',
      help: {
        summary: 'Makes a JavaScript file smaller for delivery to browsers: removes whitespace, comments and unreachable code, shortens expressions and renames local variables to single letters. Shows the size before and after, plain and gzipped.',
        example: { input: 'function add(first, second) {\n  return first + second;\n}\nconsole.log(add(1, 2));', output: 'function add(d,n){return d+n}console.log(add(1,2));', note: 'The exact short names can differ.' },
        notes: [
          'Plain JavaScript only. TypeScript and JSX must be compiled first.',
          'Minified code is hard to read but is not protected. Formatting it brings the structure back.',
          'With "Source type" on Detect, code containing import or export is treated as a module, where top-level names may be renamed.',
          'A source map is a second file that lets browser developer tools show the original code. It appears in its own tab; save it as output.min.js.map next to the minified file.',
        ],
      },
      keywords: ['js', 'compress', 'shrink', 'uglify', 'terser', 'mangle', 'source map'],
      description: 'Minifies JavaScript with terser: dead-code removal, shorter expressions and renamed local variables. TypeScript and JSX must be compiled first.',
      inputs: [{ id: 'src', kind: 'code', language: 'javascript', label: 'JavaScript', sample: JS_SAMPLE }],
      options: [
        { id: 'compress', label: 'Compress', kind: 'toggle', default: true, help: 'Removes dead code and rewrites expressions into shorter forms.' },
        { id: 'mangle', label: 'Rename local variables', kind: 'toggle', default: true, help: 'Shortens the names of variables and functions that cannot be seen outside their scope. Usually the largest saving.' },
        { id: 'toplevel', label: 'Rename and drop top-level names too', kind: 'toggle', help: 'Only safe when no other script uses this file\'s global functions or variables. Modules are always treated this way.' },
        { id: 'sourceType', label: 'Source type', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Detect' }, { value: 'script', label: 'Classic script' }, { value: 'module', label: 'ES module' }] },
        { id: 'ecma', label: 'Output syntax', kind: 'select', default: '2020', help: 'The newest syntax terser may use to shorten code. Existing newer syntax is not converted down.',
          choices: [{ value: '5', label: 'ES5' }, { value: '2015', label: 'ES2015' }, { value: '2017', label: 'ES2017' }, { value: '2020', label: 'ES2020 and later' }] },
        { id: 'keepLicence', label: 'Keep licence comments', kind: 'toggle', default: true, help: 'Comments starting with /*! or containing @license or @preserve.' },
        { id: 'dropConsole', label: 'Remove console calls', kind: 'toggle' },
        { id: 'dropDebugger', label: 'Remove debugger statements', kind: 'toggle', default: true },
        { id: 'keepNames', label: 'Keep function and class names', kind: 'toggle', help: 'For code that reads fn.name or prints stack traces.' },
        { id: 'sourceMap', label: 'Source map', kind: 'toggle', help: 'Also produce a map from the minified code back to the original, for debugging.' },
      ],
      run: async ({ input, opt }) => {
        const src = need(input.src);
        const r = await minifyJs(src, { compress: !!opt.compress, mangle: !!opt.mangle, toplevel: !!opt.toplevel, sourceType: opt.sourceType, ecma: (Number(opt.ecma) || 2020) as 5 | 2015 | 2017 | 2020,
          keepLicence: !!opt.keepLicence, dropConsole: !!opt.dropConsole, dropDebugger: !!opt.dropDebugger, keepNames: !!opt.keepNames, sourceMap: !!opt.sourceMap });
        return minified(src, r.code, 'javascript', 'output.min.js', r.map ? [{ title: 'Source map', output: { kind: 'code', language: 'json', value: r.map, filename: 'output.min.js.map' } }] : []);
      } },
  ],
});
