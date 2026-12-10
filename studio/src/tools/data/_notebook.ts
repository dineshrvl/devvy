/**
 * Jupyter notebooks (.ipynb, nbformat 4, and 3 read as 4): parse the JSON and render it to one HTML
 * document, which the Notebook Viewer shows in a sandboxed frame (no scripts run) and exports as an
 * HTML file or a PDF.
 *
 * Markdown cells are rendered (GitHub flavour) and sanitised, with images attached to the cell inlined.
 * Code cells are highlighted in the notebook's language. Outputs: text streams, results and displays
 * (HTML, SVG, PNG, JPEG, GIF, Markdown, LaTeX source, JSON, plain text, best first) and errors with
 * their traceback (terminal colours kept). HTML from outputs is sanitised (no scripts, no event
 * handlers, no frames, no forms); SVG is shown as an image so nothing in it can run.
 */
import { highlightCode, hljsCss, mdToHtml } from '~/tools/text/_md';

export type CellType = 'markdown' | 'code' | 'raw';
export interface NbOutput {
  output_type: 'stream' | 'execute_result' | 'display_data' | 'error' | 'update_display_data' | string;
  name?: string; text?: string | string[];
  data?: Record<string, unknown>; metadata?: Record<string, unknown>;
  ename?: string; evalue?: string; traceback?: string[];
  execution_count?: number | null;
}
export interface NbCell { cell_type: CellType; source: string; outputs: NbOutput[]; execution_count: number | null; attachments?: Record<string, Record<string, string>> }
export interface Notebook { cells: NbCell[]; language: string; kernel: string; nbformat: number; title: string }

const join = (v: unknown): string => (Array.isArray(v) ? v.join('') : typeof v === 'string' ? v : v == null ? '' : String(v));

/** Read a notebook file's text. Throws a plain message when it is not a notebook. */
export function parseNotebook(text: string): Notebook {
  let raw: any;
  try { raw = JSON.parse(text); } catch { throw new Error('This is not a Jupyter notebook: the file is not valid JSON.'); }
  if (!raw || typeof raw !== 'object') throw new Error('This is not a Jupyter notebook.');
  const meta = raw.metadata ?? {};
  const language = String(meta.language_info?.name ?? meta.kernelspec?.language ?? 'python').toLowerCase();
  const kernel = String(meta.kernelspec?.display_name ?? meta.kernelspec?.name ?? '');
  let cells: any[];
  if (Array.isArray(raw.cells)) cells = raw.cells;
  else if (Array.isArray(raw.worksheets)) cells = raw.worksheets.flatMap((w: any) => w?.cells ?? []); // nbformat 3
  else throw new Error('This is not a Jupyter notebook: it has no cells.');
  const out: NbCell[] = cells.map((c) => {
    const type: CellType = c.cell_type === 'markdown' || c.cell_type === 'heading' ? 'markdown' : c.cell_type === 'code' ? 'code' : 'raw';
    let source = join(c.source ?? c.input);
    if (c.cell_type === 'heading') source = `${'#'.repeat(Math.min(6, Number(c.level) || 1))} ${source}`;
    const outputs: NbOutput[] = (Array.isArray(c.outputs) ? c.outputs : []).map((o: any) => {
      if (raw.nbformat === 3) { // v3 kept mime data at the top level under short names
        if (o.output_type === 'pyout' || o.output_type === 'display_data') {
          const data: Record<string, unknown> = {};
          for (const [k, mime] of [['text', 'text/plain'], ['html', 'text/html'], ['png', 'image/png'], ['jpeg', 'image/jpeg'], ['svg', 'image/svg+xml'], ['latex', 'text/latex'], ['json', 'application/json']] as const) if (o[k] != null) data[mime] = o[k];
          return { output_type: o.output_type === 'pyout' ? 'execute_result' : 'display_data', data, execution_count: o.prompt_number ?? null };
        }
        if (o.output_type === 'stream') return { output_type: 'stream', name: o.stream ?? 'stdout', text: o.text };
        if (o.output_type === 'pyerr') return { output_type: 'error', ename: o.ename, evalue: o.evalue, traceback: o.traceback };
      }
      return o as NbOutput;
    });
    return { cell_type: type, source, outputs, execution_count: c.execution_count ?? c.prompt_number ?? null, attachments: c.attachments };
  });
  const firstHeading = out.find((c) => c.cell_type === 'markdown' && /^#\s+\S/m.test(c.source))?.source.match(/^#\s+(.+)$/m)?.[1]?.trim();
  return { cells: out, language, kernel, nbformat: Number(raw.nbformat) || 4, title: String(meta.title ?? firstHeading ?? 'Notebook') };
}

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

// ---------------------------------------------------------------- terminal colours in tracebacks

const ANSI_COLOURS = ['#000000', '#b91c1c', '#15803d', '#a16207', '#1d4ed8', '#a21caf', '#0e7490', '#6b7280'];
const ANSI_BRIGHT = ['#4b5563', '#dc2626', '#16a34a', '#ca8a04', '#2563eb', '#c026d3', '#0891b2', '#111827'];
/** Text with ANSI colour codes as escaped HTML with coloured spans; other escape codes are dropped. */
export function ansiToHtml(text: string): string {
  let out = '', fg = '', bold = false, open = false;
  // eslint-disable-next-line no-control-regex
  const parts = text.split(/(\x1b\[[0-9;]*[A-Za-z])/);
  for (const part of parts) {
    // eslint-disable-next-line no-control-regex
    const m = /^\x1b\[([0-9;]*)([A-Za-z])$/.exec(part);
    if (!m) {
      if (!part) continue;
      if ((fg || bold) && !open) { out += `<span style="${fg ? `color:${fg};` : ''}${bold ? 'font-weight:600;' : ''}">`; open = true; }
      out += esc(part);
      continue;
    }
    if (m[2] !== 'm') continue;
    if (open) { out += '</span>'; open = false; }
    const codes = m[1] === '' ? [0] : m[1].split(';').map(Number);
    for (let i = 0; i < codes.length; i++) {
      const c = codes[i];
      if (c === 0) { fg = ''; bold = false; } else if (c === 1) bold = true; else if (c === 22) bold = false;
      else if (c >= 30 && c <= 37) fg = ANSI_COLOURS[c - 30]; else if (c >= 90 && c <= 97) fg = ANSI_BRIGHT[c - 90]; else if (c === 39) fg = '';
      else if (c === 38 && codes[i + 1] === 5) { const n = codes[i + 2] ?? 0; fg = n < 8 ? ANSI_COLOURS[n] : n < 16 ? ANSI_BRIGHT[n - 8] : ''; i += 2; }
      else if (c === 38 && codes[i + 1] === 2) { fg = `rgb(${codes[i + 2] ?? 0},${codes[i + 3] ?? 0},${codes[i + 4] ?? 0})`; i += 4; }
    }
  }
  if (open) out += '</span>';
  return out;
}

// ---------------------------------------------------------------- rendering

export interface RenderOptions { showCode?: boolean; showOutputs?: boolean; showPrompts?: boolean; dark?: boolean }

const IMAGE_MIME = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const PREFERRED = ['text/html', 'image/svg+xml', ...IMAGE_MIME, 'text/markdown', 'text/latex', 'application/json', 'text/plain'];

async function sanitize(html: string): Promise<string> {
  const DOMPurify = (await import('dompurify')).default;
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true, svg: false }, FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe', 'object', 'embed'], FORBID_ATTR: ['style'] });
}

const dataUri = (mime: string, v: unknown) => {
  const s = join(v).replace(/\s+/g, '');
  return /^[A-Za-z0-9+/=]*$/.test(s) ? `data:${mime};base64,${s}` : '';
};

/** One output as HTML. */
export async function outputHtml(o: NbOutput): Promise<string> {
  if (o.output_type === 'stream') {
    const cls = o.name === 'stderr' ? 'out stream stderr' : 'out stream';
    return `<pre class="${cls}">${ansiToHtml(join(o.text))}</pre>`;
  }
  if (o.output_type === 'error') {
    const tb = (o.traceback ?? []).join('\n') || `${o.ename ?? 'Error'}: ${o.evalue ?? ''}`;
    return `<pre class="out error" data-kind="error">${ansiToHtml(tb)}</pre>`;
  }
  const data = o.data ?? {};
  if (data['application/vnd.jupyter.widget-view+json'] && !Object.keys(data).some((k) => k !== 'application/vnd.jupyter.widget-view+json' && k !== 'text/plain')) {
    return '<div class="out note">An interactive widget: it needs a running notebook and is not shown here.</div>';
  }
  const mime = PREFERRED.find((m) => data[m] != null);
  if (!mime) return Object.keys(data).length ? `<div class="out note">Output of type ${esc(Object.keys(data)[0])}, which cannot be shown here.</div>` : '';
  const v = data[mime];
  if (mime === 'text/html') return `<div class="out html" data-kind="html">${await sanitize(join(v))}</div>`;
  if (mime === 'image/svg+xml') {
    const svg = join(v);
    return `<div class="out image" data-kind="svg"><img alt="Figure" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}"></div>`;
  }
  if (IMAGE_MIME.includes(mime)) {
    const src = dataUri(mime, v);
    const md = (o.metadata?.[mime] ?? {}) as { width?: number; height?: number };
    const size = `${md.width ? ` width="${Number(md.width)}"` : ''}${md.height ? ` height="${Number(md.height)}"` : ''}`;
    return src ? `<div class="out image" data-kind="image"><img alt="Figure" src="${src}"${size}></div>` : '';
  }
  if (mime === 'text/markdown') return `<div class="out md">${await mdToHtml(join(v), { sanitize: true })}</div>`;
  if (mime === 'text/latex') return `<pre class="out latex">${esc(join(v))}</pre>`;
  if (mime === 'application/json') return `<pre class="out json">${esc(JSON.stringify(v, null, 2))}</pre>`;
  return `<pre class="out text" data-kind="text">${ansiToHtml(join(v))}</pre>`;
}

/** A markdown cell: images attached to the cell ("attachment:plot.png") become data URIs. */
export async function markdownCellHtml(c: NbCell): Promise<string> {
  let src = c.source;
  if (c.attachments) {
    src = src.replace(/attachment:([^\s)"']+)/g, (whole, name: string) => {
      const a = c.attachments?.[decodeURIComponent(name)] ?? c.attachments?.[name];
      if (!a) return whole;
      const mime = Object.keys(a).find((k) => k.startsWith('image/'));
      return mime ? dataUri(mime, a[mime]) || whole : whole;
    });
  }
  return mdToHtml(src, { sanitize: true, highlight: true });
}

export const NOTEBOOK_CSS = `
body{font:14px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;color:#1f2328;background:#fff;margin:0;padding:24px}
main{max-width:980px;margin:0 auto}
.cell{display:grid;grid-template-columns:72px minmax(0,1fr);gap:0 8px;margin:0 0 14px}
.cell.no-prompts{grid-template-columns:minmax(0,1fr)}.cell.no-prompts .prompt{display:none}
.prompt{font:12px/1.5 ui-monospace,"JetBrains Mono",Menlo,monospace;color:#6e7781;text-align:right;padding-top:8px;white-space:nowrap}
.prompt.outp{color:#bc4c00}
.src{background:#f6f8fa;border:1px solid #d0d7de;border-radius:6px;padding:8px 10px;margin:0;overflow:auto;font:12.5px/1.5 ui-monospace,"JetBrains Mono",Menlo,monospace;white-space:pre}
.md{padding:0 4px;overflow-wrap:anywhere}.md img{max-width:100%}.md pre{background:#f6f8fa;padding:8px 10px;border-radius:6px;overflow:auto}
.md table,.out.html table{border-collapse:collapse;font-size:12.5px}.md th,.md td,.out.html th,.out.html td{border:1px solid #d0d7de;padding:3px 8px}.out.html thead th{background:#f6f8fa}
.out{margin:6px 0 0;overflow:auto}pre.out{font:12.5px/1.45 ui-monospace,"JetBrains Mono",Menlo,monospace;white-space:pre-wrap;word-break:break-word;margin:6px 0 0;padding:2px 4px}
.out.stderr{background:#fff8f0}.out.error{background:#fff0f0;border-left:3px solid #cf222e;padding:6px 10px}
.out.image img{max-width:100%;height:auto}.out.note{color:#6e7781;font-style:italic;font-size:12.5px}
.raw{color:#6e7781;white-space:pre-wrap;font:12.5px/1.5 ui-monospace,monospace}
h1,h2,h3{line-height:1.25}h1{font-size:1.8em}h2{font-size:1.4em}
@media print{body{padding:0}.cell{break-inside:avoid}}
${hljsCss('.src')}
`;

/** The whole notebook as one HTML document. */
export async function renderNotebook(nb: Notebook, o: RenderOptions = {}): Promise<string> {
  const showCode = o.showCode !== false, showOutputs = o.showOutputs !== false, prompts = o.showPrompts !== false;
  const parts: string[] = [];
  for (const [i, c] of nb.cells.entries()) {
    const cls = `cell ${c.cell_type}${prompts ? '' : ' no-prompts'}`;
    if (c.cell_type === 'markdown') {
      parts.push(`<section class="${cls}" data-cell="${i}"><div class="prompt"></div><div class="md">${await markdownCellHtml(c)}</div></section>`);
    } else if (c.cell_type === 'raw') {
      if (c.source.trim()) parts.push(`<section class="${cls}" data-cell="${i}"><div class="prompt"></div><pre class="raw">${esc(c.source)}</pre></section>`);
    } else {
      const n = c.execution_count == null ? ' ' : String(c.execution_count);
      if (showCode) {
        const h = await highlightCode(c.source, nb.language);
        parts.push(`<section class="${cls}" data-cell="${i}"><div class="prompt">In [${esc(n)}]:</div><pre class="src"><code class="hljs">${h ?? esc(c.source)}</code></pre></section>`);
      }
      if (showOutputs && c.outputs.length) {
        const outs = (await Promise.all(c.outputs.map(outputHtml))).join('');
        const label = c.outputs.some((x) => x.output_type === 'execute_result') ? `Out[${esc(n)}]:` : '';
        parts.push(`<section class="${cls} outputs" data-cell="${i}"><div class="prompt outp">${label}</div><div>${outs}</div></section>`);
      }
    }
  }
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>${esc(nb.title)}</title><style>${NOTEBOOK_CSS}</style></head>
<body><main>
${parts.join('\n')}
</main></body></html>`;
}

/** Counts for the status line: cells by type, outputs, errors and images. */
export function notebookStats(nb: Notebook) {
  const outputs = nb.cells.flatMap((c) => c.outputs);
  return {
    cells: nb.cells.length,
    code: nb.cells.filter((c) => c.cell_type === 'code').length,
    markdown: nb.cells.filter((c) => c.cell_type === 'markdown').length,
    outputs: outputs.length,
    errors: outputs.filter((o) => o.output_type === 'error').length,
    images: outputs.filter((o) => o.data && Object.keys(o.data).some((k) => k.startsWith('image/'))).length,
  };
}

/** The code cells as a script (a .py file for a Python notebook), markdown as comments. */
export function notebookToScript(nb: Notebook): string {
  const comment = nb.language === 'r' || nb.language === 'python' || nb.language === 'julia' ? '#' : '//';
  return nb.cells.map((c) => (c.cell_type === 'code' ? c.source : c.source.split('\n').map((l) => `${comment} ${l}`.trimEnd()).join('\n'))).join('\n\n') + '\n';
}
