/**
 * Stylesheets, fonts and the layout script that ship inside the latex.js package, gathered into one self-contained
 * stylesheet (fonts as data URIs). Self-contained so the same HTML works in the sandboxed preview frame and when
 * the backend's browser engine prints it to PDF. Loaded on first use and cached.
 */
const sheets = import.meta.glob('/node_modules/latex.js/dist/{css/*.css,fonts/katex.css,fonts/{Serif,Sans,Typewriter,Serif Slanted}/*.css}', { query: '?raw', import: 'default', exhaustive: true }) as Record<string, () => Promise<string>>;
const fonts = import.meta.glob('/node_modules/latex.js/dist/fonts/{KaTeX_*.woff2,{Serif,Sans,Typewriter,Serif Slanted}/*.woff}', { query: '?url', import: 'default', exhaustive: true }) as Record<string, () => Promise<string>>;
const scripts = import.meta.glob('/node_modules/latex.js/dist/js/base.js', { query: '?raw', import: 'default', exhaustive: true }) as Record<string, () => Promise<string>>;

const ROOT = '/node_modules/latex.js/dist/';
export const assetKeys = () => ({ sheets: Object.keys(sheets), fonts: Object.keys(fonts), scripts: Object.keys(scripts) });

async function dataUri(url: string, mime: string): Promise<string> {
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(bin)}`;
}

/** A stylesheet from the package with its url() references to fonts replaced by data URIs and its @imports removed. */
async function inlined(key: string): Promise<string> {
  const css = await sheets[key]();
  const dir = key.slice(0, key.lastIndexOf('/') + 1);
  const refs = [...new Set([...css.matchAll(/url\(\s*['"]?([^'")]+\.woff2?)['"]?\s*\)/g)].map((m) => m[1]))];
  let out = css.replace(/@import\s+url\([^)]*\);?/g, '');
  for (const ref of refs) {
    const load = fonts[dir + ref.replace(/^\.\//, '')];
    if (!load) continue;
    const uri = await dataUri(await load(), ref.endsWith('2') ? 'font/woff2' : 'font/woff');
    out = out.split(ref).join(uri);
  }
  return out;
}

export interface LatexAssets { css: string; articleCss: string; bookCss: string; js: string }
let cache: Promise<LatexAssets> | null = null;
export function latexAssets(): Promise<LatexAssets> {
  cache ??= (async () => {
    const families = Object.keys(sheets).filter((k) => /\/fonts\/[^/]+\/[^/]+\.css$/.test(k)).sort();
    const parts = await Promise.all([...families, `${ROOT}fonts/katex.css`, `${ROOT}css/katex.css`, `${ROOT}css/base.css`].map(inlined));
    const [articleCss, bookCss] = await Promise.all([inlined(`${ROOT}css/article.css`), inlined(`${ROOT}css/book.css`)]);
    return { css: parts.join('\n'), articleCss, bookCss, js: await scripts[`${ROOT}js/base.js`]() };
  })();
  cache.catch(() => { cache = null; });
  return cache;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// A closing script tag inside inline script text would end the element early.
const safeScript = (js: string) => js.replace(/<\/script/gi, '<\\/script');

/** Reading layout for the preview pane: the text column uses most of the pane instead of a paper-width page. */
const SCREEN_CSS = `html{--textwidth:86%!important;--marginleftwidth:7%!important;--marginrightwidth:7%!important;background:#fff;color:#111}
body{max-width:none!important;min-width:0!important;padding:28px 0 60px!important}
img{max-width:100%}.katex-display{overflow-x:auto;overflow-y:hidden;padding:2px 0}`;

/**
 * The page inside the preview frame. It is loaded once; each new render arrives as a message and replaces the
 * body, so fonts are not parsed again and the scroll position is kept.
 */
export function previewShell(a: LatexAssets): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${a.css}</style><style id="cls">${a.articleCss}</style><style>${SCREEN_CSS}</style>
<script>${safeScript(a.js)}</script>
<script>
var sheets = ${JSON.stringify({ article: a.articleCss, book: a.bookCss, report: a.bookCss }).replace(/</g, '\\u003c')};
window.addEventListener('message', function (e) {
  var d = e.data;
  if (!d || d.type !== 'dv-latex') return;
  var y = window.scrollY;
  document.documentElement.setAttribute('style', d.rootStyle || '');
  document.getElementById('cls').textContent = sheets[d.cls] || sheets.article;
  document.body.innerHTML = d.body;
  window.scrollTo(0, y);
});
document.addEventListener('click', function (e) {
  var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
  if (!a) return;
  e.preventDefault();
  var h = a.getAttribute('href') || '';
  if (h.charAt(0) === '#') { var t = document.getElementById(decodeURIComponent(h.slice(1))); if (t) t.scrollIntoView(); }
});
parent.postMessage({ type: 'dv-latex-ready' }, '*');
</script></head><body></body></html>`;
}

/** A complete page for printing the preview to PDF with the browser engine. */
export function printPage(a: LatexAssets, r: { body: string; rootStyle: string; title: string; documentClass: string }, o: { size?: 'A4' | 'Letter'; marginMm?: number; pageNumbers?: boolean } = {}): string {
  const numbers = o.pageNumbers === false ? '' : '@bottom-center{content:counter(page);font:9pt "Computer Modern Serif",serif;color:#333}';
  const print = `@page{size:${o.size ?? 'A4'};margin:${o.marginMm ?? 25}mm;${numbers}}
html{--textwidth:100%!important;--marginleftwidth:0%!important;--marginrightwidth:0%!important;--size:10pt!important;-webkit-print-color-adjust:exact;print-color-adjust:exact;background:#fff;color:#000}
body{max-width:none!important;min-width:0!important}
h1,h2,h3,h4{break-after:avoid}.katex-display,img,table{break-inside:avoid}img{max-width:100%}`;
  return `<!doctype html><html style="${esc(r.rootStyle)}"><head><meta charset="utf-8"><title>${esc(r.title || 'Document')}</title>
<style>${a.css}</style><style>${r.documentClass === 'article' ? a.articleCss : a.bookCss}</style><style>${print}</style>
<script>${safeScript(a.js)}</script></head><body>${r.body}</body></html>`;
}
