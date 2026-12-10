/** Image to SVG, the run behind the mode: loaded only when a trace runs. */
import type { Output, RunContext } from '~/core/types';
import { oneFile, rename } from '~/tools/_shared/files';
import { canvasBlob, loadBitmap, makeCanvas } from '~/tools/_shared/image';
import { formatBytes } from '~/lib/util';
import { optimiseSvg, settingsFrom, trace, tracePdf, workingSide } from './_trace';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const base64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const svgUri = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** Original, traced, and the trace laid over the original at half strength, side by side. */
function compareDoc(original: string, svg: string): string {
  const s = esc(svgUri(svg)), o = esc(original);
  return `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;padding:12px;font:12px system-ui,sans-serif;color:#3f3f46;background:#fafafa;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
figure{margin:0;display:flex;flex-direction:column;gap:6px}figcaption{font-weight:600}
.box{position:relative;border:1px solid #e4e4e7;border-radius:8px;overflow:hidden;background:#fff;background-image:linear-gradient(45deg,#f4f4f5 25%,transparent 25%,transparent 75%,#f4f4f5 75%),linear-gradient(45deg,#f4f4f5 25%,transparent 25%,transparent 75%,#f4f4f5 75%);background-size:16px 16px;background-position:0 0,8px 8px}
.box img{display:block;width:100%;height:auto}.over{position:absolute;inset:0;opacity:.55;mix-blend-mode:multiply}
</style></head><body>
<figure><figcaption>Original</figcaption><div class="box"><img alt="Original picture" src="${o}"></div></figure>
<figure><figcaption>Traced</figcaption><div class="box"><img alt="Traced SVG" src="${s}"></div></figure>
<figure><figcaption>Overlay</figcaption><div class="box"><img alt="Original picture" src="${o}"><img class="over" alt="Traced SVG over the original" src="${s}"></div></figure>
</body></html>`;
}

export async function runImageToSvg(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx), s = settingsFrom(ctx.opt);
  const bmp = await loadBitmap(f);
  const W = bmp.width, H = bmp.height, side = workingSide(s.detail), k = Math.min(1, side / Math.max(W, H));
  const { canvas, ctx: c } = makeCanvas(W * k, H * k);
  c.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  const pixels = c.getImageData(0, 0, canvas.width, canvas.height);
  ctx.signal.throwIfAborted?.();
  const r = await trace(pixels, s, W, H);
  if (!r.layers.length) throw new Error(s.mode === 'bw'
    ? 'Nothing was traced: the whole picture fell on one side of the threshold. Move the threshold, or turn Invert on or off.'
    : 'Nothing was left after the background was removed. Turn off "Leave out the background" or add colours.');
  const svg = ctx.opt.optimise === false ? r.svg : await optimiseSvg(r.svg);
  const name = rename(f.name, '', 'svg');
  const pdf = await tracePdf(r, W, H);
  // A small copy of the original for the comparison tab.
  const thumbK = Math.min(1, 900 / Math.max(canvas.width, canvas.height)), t = makeCanvas(canvas.width * thumbK, canvas.height * thumbK);
  t.ctx.drawImage(canvas, 0, 0, t.canvas.width, t.canvas.height);
  const orig = await canvasBlob(t.canvas, 'png');
  const origUri = `data:image/png;base64,${base64(new Uint8Array(await orig.arrayBuffer()))}`;
  const svgBlob = new Blob([svg], { type: 'image/svg+xml' });
  return { kind: 'multi', parts: [
    { title: 'SVG', output: { kind: 'image', blob: svgBlob, filename: name } },
    { title: 'Compare', output: { kind: 'html', html: compareDoc(origUri, svg), source: svg, filename: name } },
    { title: 'Code', output: { kind: 'code', language: 'xml', value: svg, filename: name } },
    { title: 'PDF', output: { kind: 'files', files: [{ blob: new Blob([pdf as BlobPart], { type: 'application/pdf' }), filename: rename(f.name, '', 'pdf') }] } },
    { title: 'Details', output: { kind: 'kv', rows: [
      { label: 'Shapes', value: String(r.shapes), hint: 'Separate filled outlines, not counting holes.' },
      { label: 'Colours', value: r.layers.map((l) => l.color).join(', ') },
      ...(r.background ? [{ label: 'Background left out', value: r.background }] : []),
      { label: 'Traced at', value: `${r.width} × ${r.height} px`, hint: `The SVG displays at ${W} × ${H} and scales to any size.` },
      { label: 'SVG size', value: formatBytes(svgBlob.size) },
    ] } },
  ] };
}
