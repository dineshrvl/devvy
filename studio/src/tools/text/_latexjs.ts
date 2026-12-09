/**
 * Preview engine for the LaTeX editor: latex.js (MIT) translates the document to HTML on the device, with KaTeX
 * for the maths. latex.js covers the core of LaTeX only, so the source is first rewritten into what it accepts:
 * numbered maths environments, tables, floats, footnotes, user macros and verbatim blocks. Every rewrite keeps
 * the line count, so the line in an error message is the line in the editor.
 *
 * It is a preview, not TeX: packages are not run and page layout is a web page. The Full TeX engine is the real thing.
 */
import { readGroup } from './_latex';

export interface Prepared { source: string; equations: number; figures: number; tables: number; footnotes: number; macros: number; dropped: string[] }

const KNOWN_PACKAGES = new Set(['color', 'xcolor', 'echo', 'gensymb', 'graphics', 'graphicx', 'hyperref', 'latexsym', 'multicol', 'stix', 'textcomp', 'textgreek']);
const KNOWN_CLASSES = new Set(['article', 'book', 'report']);
const DISPLAY = 'equation|align|gather|multline|eqnarray|alignat|flalign|displaymath';

const newlines = (s: string) => (s.match(/\n/g) ?? []).length;
/** `k` line ends that TeX does not see (a comment swallows the line end), so removed text keeps its line count without making a paragraph break. */
const pad = (k: number) => '%\n'.repeat(k);
/** Flatten text onto one line. */
const flat = (s: string) => s.replace(/\s*\n\s*/g, ' ');

/** Split at a separator that is not inside braces, maths or an inner environment. Separators are kept in `seps`. */
function splitTop(s: string, sep: RegExp): { parts: string[]; seps: string[] } {
  const parts: string[] = [], seps: string[] = [];
  let depth = 0, env = 0, math = false, last = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') {
      const rest = s.slice(i);
      if (/^\\begin\{/.test(rest)) env++;
      else if (/^\\end\{/.test(rest)) env = Math.max(0, env - 1);
      if (depth === 0 && env === 0 && !math) {
        const m = sep.exec(rest);
        if (m && m.index === 0) { parts.push(s.slice(last, i)); seps.push(m[0]); i += m[0].length - 1; last = i + 1; continue; }
      }
      i++; continue;
    }
    if (c === '{') depth++;
    else if (c === '}') depth = Math.max(0, depth - 1);
    else if (c === '$') math = !math;
    else if (depth === 0 && env === 0 && !math) {
      const m = sep.exec(s.slice(i, i + 2));
      if (m && m.index === 0) { parts.push(s.slice(last, i)); seps.push(m[0]); i += m[0].length - 1; last = i + 1; }
    }
  }
  parts.push(s.slice(last));
  return { parts, seps };
}

interface Macro { name: string; args: number; body: string }
/** Take \newcommand, \renewcommand, \providecommand, \DeclareMathOperator and simple \def out of the source. */
function takeMacros(src: string): { rest: string; macros: Macro[] } {
  const macros: Macro[] = [];
  const re = /\\(?:re|provide)?newcommand\*?\s*\{?\s*(\\[A-Za-z@]+)\s*\}?\s*(?:\[(\d)\])?\s*(?:\[[^\]]*\])?\s*(?=\{)|\\DeclareMathOperator(\*?)\s*\{\s*(\\[A-Za-z@]+)\s*\}\s*(?=\{)|\\def\s*(\\[A-Za-z@]+)((?:#\d)*)\s*(?=\{)/g;
  let out = '', last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const g = readGroup(src, m.index + m[0].length);
    if (!g) continue;
    if (m[4]) macros.push({ name: m[4], args: 0, body: `\\operatorname${m[3] ? '*' : ''}{${flat(g.body)}}` });
    else macros.push({ name: m[1] ?? m[5], args: m[1] ? Number(m[2] ?? 0) : (m[6] ?? '').length / 2, body: flat(g.body) });
    out += src.slice(last, m.index) + pad(newlines(src.slice(m.index, g.end)));
    last = re.lastIndex = g.end;
  }
  return { rest: out + src.slice(last), macros };
}
function expandMacros(src: string, macros: Macro[]): string {
  if (!macros.length) return src;
  const byName = new Map(macros.map((m) => [m.name, m]));
  const re = new RegExp(`(${macros.map((m) => m.name.replace(/\\/g, '\\\\')).join('|')})(?![A-Za-z@])`, 'g');
  let s = src;
  for (let pass = 0; pass < 6; pass++) {
    let changed = false, out = '', last = 0, m: RegExpExecArray | null;
    re.lastIndex = 0;
    while ((m = re.exec(s))) {
      const def = byName.get(m[1])!;
      let end = m.index + m[0].length;
      const args: string[] = [];
      let ok = true;
      for (let k = 0; k < def.args; k++) {
        let j = end;
        while (/\s/.test(s[j] ?? '')) j++;
        const g = readGroup(s, j);
        if (!g) { ok = false; break; }
        args.push(g.body); end = g.end;
      }
      if (!ok) continue;
      const used = new Set<number>();
      // An argument keeps its line breaks the first time it is used and is flattened after that, so lines still match.
      let body = def.body.replace(/#(\d)/g, (_all, d) => { const i = Number(d) - 1; const a = args[i] ?? ''; if (used.has(i)) return flat(a); used.add(i); return a; });
      args.forEach((a, i) => { if (!used.has(i)) body += pad(newlines(a)); });
      // A letter after a zero-argument macro would otherwise join the expansion.
      out += s.slice(last, m.index) + (def.args === 0 && /[A-Za-z]$/.test(body) && /[A-Za-z]/.test(s[end] ?? '') ? `${body} ` : def.args === 0 ? `{${body}}` : body);
      last = re.lastIndex = end; changed = true;
    }
    s = out + s.slice(last);
    if (!changed) break;
  }
  return s;
}

const TEXT_ESCAPE: Record<string, string> = { '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', $: '\\$', '&': '\\&', '#': '\\#', _: '\\_', '%': '\\%', '^': '\\textasciicircum{}', '~': '\\textasciitilde{}' };
function verbatim(body: string): string {
  const lines = body.replace(/^\n/, '').replace(/\n[ \t]*$/, '').split('\n');
  return lines.map((l, i) => {
    const t = l.replace(/[\\{}$&#_%^~]/g, (c) => TEXT_ESCAPE[c]).replace(/^ +/, (sp) => '~'.repeat(sp.length)).replace(/ {2,}/g, (sp) => ` ${'~'.repeat(sp.length - 1)}`);
    return `\\texttt{${t || '~'}}${i < lines.length - 1 ? '\\\\' : ''}`;
  }).join('\n');
}

/** A table cell for a maths array: prose goes in \\text{}, and $...$ inside it stays maths. */
function cellTex(cell: string): string {
  if (!cell) return '';
  return cell.split(/(\$[^$]*\$)/).map((part) => (part.startsWith('$') && part.endsWith('$') && part.length > 1 ? `{${part.slice(1, -1)}}` : part ? `\\text{${part}}` : '')).join('');
}

/** A tabular as a KaTeX array: every cell is text, rules become \hline. */
function tabular(spec: string, body: string): string {
  const cols = spec.replace(/@\{[^}]*\}|[<>]\{[^}]*\}|!\{[^}]*\}/g, '').replace(/\*\{(\d+)\}\{([^}]*)\}/g, (_a, n, x) => String(x).repeat(Number(n)))
    .replace(/[pmb]\{[^}]*\}|[XLCRSJ]/g, 'l').replace(/[^lcr|]/g, '') || 'l';
  const rows = splitTop(body, /^\\\\(?:\[[^\]]*\])?/);
  let out = '';
  rows.parts.forEach((row, r) => {
    const cells = splitTop(row, /^&/);
    cells.parts.forEach((cell, c) => {
      const lead = cell.match(/^\s*/)![0], tail = cell.match(/\s*$/)![0];
      let core = cell.slice(lead.length, cell.length - tail.length || undefined);
      if (cell.trim() === '') core = '';
      let rules = '';
      // Rules sit at the start of a row.
      core = core.replace(/^(?:\s*\\(?:hline|toprule|midrule|bottomrule)(?:\[[^\]]*\])?|\s*\\(?:cline|cmidrule)(?:\([^)]*\))?\{[^}]*\}|\s*\\addlinespace(?:\[[^\]]*\])?)+/, (all) => {
        rules = `${(all.match(/\\(?:hline|toprule|midrule|bottomrule)/g) ?? []).map(() => '\\hline').join('')}${pad(0)}`;
        return all.replace(/[^\n]+/g, '');
      });
      let extra = '';
      core = core.replace(/\\multicolumn\s*\{(\d+)\}\s*\{[^}]*\}\s*(?=\{)/, (_all, n) => { extra = '&'.repeat(Math.max(0, Number(n) - 1)); return ''; });
      const text = core.trim();
      const inner = extra && text.startsWith('{') ? (readGroup(text, 0)?.body ?? text) : text;
      const leadNl = core.match(/^\s*/)![0];
      out += `${lead}${rules}${leadNl}${cellTex(inner)}${extra}${tail}${c < cells.seps.length ? '&' : ''}`;
    });
    if (r < rows.seps.length) out += '\\\\';
  });
  return `$\\begin{array}{${cols}}${out}\\end{array}$`;
}

/** Rewrite a document into the subset latex.js reads. The result has exactly as many lines as the input. */
export function prepareLatex(input: string): Prepared {
  let src = input.replace(/\r\n?/g, '\n');
  const dropped = new Set<string>();
  const labels = new Map<string, string>();

  // Verbatim blocks first, so nothing inside them is touched by the later steps.
  const held: string[] = [];
  const hold = (s: string) => `\u0001${held.push(s) - 1}\u0002${pad(newlines(s))}`;
  src = src.replace(/\\begin\{(verbatim|lstlisting|minted)(\*?)\}(?:\[[^\]\n]*\])?(?:\{[^}\n]*\})?([\s\S]*?)\\end\{\1\2\}/g, (_all, _e, _s, body: string) => {
    const v = verbatim(body);
    const lead = body.startsWith('\n') ? 1 : 0;
    return `\\begin{quote}${'\n'.repeat(lead)}${hold(v).replace(/(%\n)+$/, '')}${'\n'.repeat(Math.max(0, newlines(body) - lead - newlines(v)))}\\end{quote}`;
  });

  // Classes and packages latex.js does not have are dropped; the document is shown in the article style.
  src = src.replace(/\\documentclass\s*(\[[^\]]*\])?\s*\{([^}]*)\}/, (all, _o, cls: string) => (KNOWN_CLASSES.has(cls.trim()) ? all : (dropped.add(`class ${cls.trim()}`), `\\documentclass{article}${pad(newlines(all))}`)));
  src = src.replace(/\\(?:usepackage|RequirePackage)\s*(\[[^\]]*\])?\s*\{([^}]*)\}/g, (all, _o, names: string) => {
    const keep = names.split(',').map((n) => n.trim()).filter((n) => KNOWN_PACKAGES.has(n));
    return `${keep.length ? `\\usepackage{${keep.join(',')}}` : ''}${pad(newlines(all))}`;
  });
  src = src.replace(/\\(?:geometry|hypersetup|pagestyle|thispagestyle|bibliographystyle|setlength|setcounter|allowdisplaybreaks|numberwithin|theoremstyle|graphicspath|captionsetup|lstset|usetikzlibrary|pgfplotsset|linespread|frenchspacing|raggedbottom|sloppy)\b\s*(?:\[[^\]]*\])?((?:\s*\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\})*)/g, (all) => pad(newlines(all)));

  const theorems = new Map<string, string>();
  src = src.replace(/\\newtheorem\*?\s*\{([^}]*)\}\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}\s*(?:\[[^\]]*\])?/g, (all, name: string, title: string) => { theorems.set(name, title); return pad(newlines(all)); });

  const taken = takeMacros(src);
  src = expandMacros(taken.rest, taken.macros);

  // Floats: the content stays in place and the caption becomes a numbered, centred line.
  let figures = 0, tables = 0;
  src = src.replace(/\\begin\{(figure|table|wrapfigure|subfigure)(\*?)\}\s*(?:\[[^\]\n]*\])?((?:\{[^}\n]*\})*)([\s\S]*?)\\end\{\1\2\}/g, (_all, env: string, _s, _a, body: string) => {
    const isTable = env === 'table';
    const n = isTable ? ++tables : ++figures;
    let b = body.replace(/\\centering\b/g, '');
    b = b.replace(/\\label\{([^}]*)\}/g, (_l, id: string) => { labels.set(id, String(n)); return ''; });
    for (;;) {
      const at = b.search(/\\caption\*?\s*(?:\[[^\]]*\])?\s*\{/);
      if (at < 0) break;
      const open = b.indexOf('{', at);
      const g = readGroup(b, open);
      if (!g) break;
      b = `${b.slice(0, at)}\\begin{center}\\small ${isTable ? 'Table' : 'Figure'} ${n}: ${g.body}\\end{center}${b.slice(g.end)}`;
    }
    return `\\begin{center}${b}\\end{center}`;
  });

  // Tables.
  for (let guard = 0; guard < 200; guard++) {
    const m = /\\begin\{(tabular\*?|tabularx|longtable|array)\}/.exec(src);
    if (!m || m[1] === 'array') break;
    const env = m[1];
    let i = m.index + m[0].length;
    if (env === 'tabular*' || env === 'tabularx') { const w = readGroup(src, i); if (w) i = w.end; }
    while (src[i] === '[') i = src.indexOf(']', i) + 1;
    const spec = readGroup(src, i);
    const close = src.indexOf(`\\end{${env}}`, spec ? spec.end : i);
    if (!spec || close < 0) break;
    const head = src.slice(m.index, spec.end);
    src = `${src.slice(0, m.index)}${pad(newlines(head))}${tabular(spec.body, src.slice(spec.end, close))}${src.slice(close + `\\end{${env}}`.length)}`;
  }

  // Display maths environments become \[ ... \] with explicit equation numbers.
  let equations = 0;
  src = src.replace(new RegExp(String.raw`\\begin\{(${DISPLAY})(\*?)\}((?:\{[^}\n]*\})?)([\s\S]*?)\\end\{\1\2\}`, 'g'), (_all, env: string, star: string, arg: string, body: string) => {
    const numbered = !star && env !== 'displaymath';
    const rows = env === 'equation' || env === 'multline' || env === 'displaymath' ? { parts: [body], seps: [] as string[] } : splitTop(body, /^\\\\(?:\[[^\]]*\])?/);
    let tex = '';
    rows.parts.forEach((row, r) => {
      let skip = false;
      let t = row.replace(/\\(?:nonumber|notag)\b/g, () => { skip = true; return ''; });
      const ids: string[] = [];
      t = t.replace(/\\label\{([^}]*)\}/g, (_l, id: string) => { ids.push(id); return ''; });
      if (env === 'eqnarray') t = t.replace(/&\s*([^&]*?)\s*&/, '&$1 ');
      const hasTag = /\\tag\*?\{/.test(t);
      if (numbered && !skip && !hasTag && t.trim()) {
        const n = String(++equations);
        ids.forEach((id) => labels.set(id, n));
        // The tag goes before trailing white space so it stays on the row's last line.
        t = t.replace(/\s*$/, (ws) => ` \\tag{${n}}${ws}`);
      }
      tex += t + (r < rows.seps.length ? '\\\\' : '');
    });
    const inner = env === 'equation' || env === 'displaymath' ? tex
      : env === 'multline' ? `\\begin{gathered}${tex}\\end{gathered}`
      : env === 'gather' ? `\\begin{gather${numbered ? '' : '*'}}${tex}\\end{gather${numbered ? '' : '*'}}`
      : env === 'alignat' ? `\\begin{alignat${numbered ? '' : '*'}}${arg}${tex}\\end{alignat${numbered ? '' : '*'}}`
      : `\\begin{align${numbered ? '' : '*'}}${tex}\\end{align${numbered ? '' : '*'}}`;
    return `\\[${inner}\\]`;
  });
  src = src.replace(/\$\$([\s\S]+?)\$\$/g, (_all, body: string) => `\\[${body}\\]`);

  // Theorem-like environments.
  const counters = new Map<string, number>();
  for (const [name, title] of theorems) {
    src = src.replace(new RegExp(String.raw`\\begin\{${name}\*?\}(?:\[([^\]]*)\])?`, 'g'), (_all, note?: string) => {
      const n = (counters.get(name) ?? 0) + 1;
      counters.set(name, n);
      return `\\par\\medskip\\noindent\\textbf{${title} ${n}${note ? ` (${note})` : ''}.} \\itshape{}`;
    }).replace(new RegExp(String.raw`\\end\{${name}\*?\}`, 'g'), '\\upshape\\par\\medskip{}');
  }
  src = src.replace(/\\begin\{proof\}(?:\[([^\]]*)\])?/g, (_all, t?: string) => `\\par\\noindent\\textit{${t || 'Proof'}.} `).replace(/\\end\{proof\}/g, ' $\\square$\\par\\medskip{}');

  // References to things numbered here; section references are left to latex.js.
  src = src.replace(/\\(eqref|ref|autoref|cref|Cref)\{([^}]*)\}/g, (all, cmd: string, id: string) => {
    const n = labels.get(id.trim());
    if (n === undefined) return cmd === 'eqref' ? `(\\ref{${id}})` : cmd === 'ref' ? all : `\\ref{${id}}`;
    return cmd === 'eqref' ? `(${n})` : n;
  });

  // Footnotes: a raised number in the text and the notes at the end.
  const notes: string[] = [];
  for (let guard = 0; guard < 500; guard++) {
    const at = src.search(/\\footnote\s*\{/);
    if (at < 0) break;
    const g = readGroup(src, src.indexOf('{', at));
    if (!g) break;
    notes.push(flat(g.body));
    src = `${src.slice(0, at)}$^{${notes.length}}$${pad(newlines(src.slice(at, g.end)))}${src.slice(g.end)}`;
  }
  if (notes.length) {
    const list = `\\bigskip{\\small ${notes.map((n, i) => `\\noindent $^{${i + 1}}$ ${n}\\par `).join('')}}`;
    const end = src.lastIndexOf('\\end{document}');
    src = end >= 0 ? `${src.slice(0, end)}${list}${src.slice(end)}` : `${src}${list}`;
  }

  src = src.replace(/\\textsuperscript\s*\{([^{}]*)\}/g, '$^{\\text{$1}}$').replace(/\\textsubscript\s*\{([^{}]*)\}/g, '$_{\\text{$1}}$');
  src = src.replace(/\\(?:cite[pt]?|citep|citet|parencite|textcite)\*?\s*(?:\[[^\]]*\])*\{([^}]*)\}/g, '[$1]');
  src = src.replace(/\\(?:bibliography|printbibliography|addbibresource|listoffigures|listoftables|appendix|clearpage|cleardoublepage|newpage|pagebreak|linebreak|nopagebreak|FloatBarrier|null|index\{[^}]*\})\b(?:\{[^}]*\})?/g, (all) => (/\\(bibliography|printbibliography)/.test(all) ? (dropped.add('bibliography'), '') : ''));
  // Commands that live in packages latex.js has: load them when the document uses them without saying so.
  const need = [/\\includegraphics\b/.test(src) && !/\\usepackage\{[^}]*graphicx/.test(src) ? 'graphicx' : '', /\\(?:url|href)\b/.test(src) && !/\\usepackage\{[^}]*hyperref/.test(src) ? 'hyperref' : '',
    /\\(?:textcolor|color)\b/.test(src) && !/\\usepackage\{[^}]*x?color/.test(src) ? 'xcolor' : ''].filter(Boolean);
  if (need.length) {
    const at = src.indexOf('\\begin{document}');
    if (at >= 0) src = `${src.slice(0, at)}\\usepackage{${need.join(',')}}${src.slice(at)}`;
    else src = `\\documentclass{article}\\usepackage{${need.join(',')}}\\begin{document}${src}\n\\end{document}`;
  }
  // eslint-disable-next-line no-control-regex
  src = src.replace(/\u0001(\d+)\u0002/g, (_all, i) => held[Number(i)]).replace(/(\\texttt\{[^\n]*\}(?:\\\\)?\n)((?:%\n)+)/g, '$1');
  return { source: src, equations, figures, tables, footnotes: notes.length, macros: taken.macros.length, dropped: [...dropped] };
}

export type Rendered =
  | { ok: true; body: string; rootStyle: string; title: string; prepared: Prepared; documentClass: string }
  | { ok: false; message: string; line: number | null; column: number | null; prepared: Prepared };

/** Translate a document with latex.js. Errors come back with the line in the user's source. */
export async function renderLatex(input: string): Promise<Rendered> {
  const prepared = prepareLatex(input);
  const { parse, HtmlGenerator } = await import('latex.js');
  let source = prepared.source;
  // A fragment without \documentclass is shown as the body of an article. The wrapper adds no lines.
  if (!/\\begin\{document\}/.test(source)) source = `\\documentclass{article}\\begin{document}${source}\n\\end{document}`;
  const quiet = console.error;
  try {
    // latex.js reports every package it does not know on the console; that is expected here.
    console.error = (...a: unknown[]) => { if (!/error loading package/.test(String(a[0]))) quiet(...a); };
    const gen = parse(source, { generator: new HtmlGenerator({ hyphenate: false }) }) as any;
    // gen.htmlDocument() without its <base> and the stylesheet links it adds: a <base> is refused where the page's
    // policy limits base-uri (the editor extension's webview), and only the body and the root's lengths are used.
    const doc: Document = document.implementation.createHTMLDocument(gen.documentTitle);
    doc.body.appendChild(gen.domFragment());
    gen.applyLengthsAndGeometryToDom(doc.documentElement);
    return { ok: true, body: doc.body.innerHTML, rootStyle: doc.documentElement.getAttribute('style') ?? '', title: doc.title || '',
      prepared, documentClass: /\\documentclass(?:\[[^\]]*\])?\{(book|report)\}/.exec(source)?.[1] ?? 'article' };
  } catch (e: any) {
    const line = typeof e?.location?.start?.line === 'number' ? e.location.start.line : null;
    return { ok: false, message: explain(String(e?.message ?? e)), line, column: line ? e.location.start.column : null, prepared };
  } finally { console.error = quiet; }
}

function explain(msg: string): string {
  const m = msg.replace(/^SyntaxError:\s*/, '');
  if (/^unknown macro: /.test(m)) return `${m.replace('unknown macro: ', 'The preview engine does not know the command ')}. It may come from a package; the Full TeX engine can compile it.`;
  if (/^unknown environment: /.test(m)) return `${m.replace('unknown environment: ', 'The preview engine does not know the environment "')}". The Full TeX engine can compile it.`;
  return m.charAt(0).toUpperCase() + m.slice(1);
}
