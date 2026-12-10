/** Instagram grid and carousel splitting on a canvas. Loaded only when one of the two modes runs. */
import type { Output, RunContext } from '~/core/types';
import { oneFile, rename } from '~/tools/_shared/files';
import { canvasBlob, loadBitmap, makeCanvas } from '~/tools/_shared/image';
import { autoSlides, carouselPlan, cropToAspect, gridCrop, gridPlan, hiddenShare, shapeOf, type Plan } from './_split';

const baseName = (f: File) => rename(f.name, '', '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'image';

async function cut(ctx: RunContext, plan: Plan, src: ImageBitmap, ext: 'jpg' | 'png') {
  const o = ctx.opt, crop = cropToAspect(src.width, src.height, plan.total.w / plan.total.h, o.posX ?? 50, o.posY ?? 50);
  const k = plan.total.w / crop.w;
  const files: { blob: Blob; filename: string }[] = [];
  for (const t of [...plan.tiles].sort((a, b) => a.order - b.order)) {
    ctx.signal.throwIfAborted?.();
    const { canvas, ctx: c } = makeCanvas(t.rect.w, t.rect.h);
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, t.rect.w, t.rect.h);
    c.drawImage(src, crop.x + t.rect.x / k, crop.y + t.rect.y / k, t.rect.w / k, t.rect.h / k, 0, 0, t.rect.w, t.rect.h);
    files.push({ blob: await canvasBlob(canvas, ext, (Number(o.quality) || 92) / 100), filename: t.filename });
  }
  return { files, crop, upscale: k > 1 ? k : 0 };
}

/** The profile as people will see it: three columns, newest first, each tile cropped to 3:4, thin gaps. */
async function profilePreview(src: ImageBitmap, plan: Plan, shape: { w: number; h: number }, crop: { x: number; y: number; w: number; h: number }) {
  const cell = 240, gap = 3, cellH = cell * 4 / 3, cols = 3, rows = Math.max(...plan.tiles.map((t) => t.row)) + 1;
  const W = cols * cell + (cols - 1) * gap, H = rows * cellH + (rows - 1) * gap;
  const { canvas, ctx } = makeCanvas(W, H);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
  const vis = gridCrop(shape), k = plan.total.w / crop.w;
  for (const t of plan.tiles) {
    const x = (t.col - 1) * (cell + gap), y = (t.row - 1) * (cellH + gap);
    ctx.drawImage(src, crop.x + (t.rect.x + vis.x) / k, crop.y + (t.rect.y + vis.y) / k, vis.w / k, vis.h / k, x, y, cell, cellH);
  }
  // Older posts below the new grid, so the preview reads like a profile.
  const y0 = (rows - 1) * (cellH + gap);
  for (let c = 0; c < cols; c++) { ctx.fillStyle = c % 2 ? '#e4e4e7' : '#d4d4d8'; ctx.fillRect(c * (cell + gap), y0, cell, cellH); }
  ctx.fillStyle = '#71717a'; ctx.font = '600 14px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('Your older posts', W / 2, y0 + cellH / 2);
  return canvasBlob(canvas, 'png');
}

export async function runGrid(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx), src = await loadBitmap(f), shape = shapeOf(ctx.opt.shape), ext = ctx.opt.format === 'png' ? 'png' : 'jpg';
  const plan = gridPlan(Number(ctx.opt.rows) || 3, shape, 3, baseName(f), ext);
  const { files, crop, upscale } = await cut(ctx, plan, src, ext);
  const preview = await profilePreview(src, plan, shape, crop);
  const hidden = hiddenShare(shape);
  return { kind: 'multi', parts: [
    { title: 'Profile preview', output: { kind: 'image', blob: preview, filename: `${baseName(f)}-profile-preview.png` } },
    { title: `Tiles (${files.length})`, output: { kind: 'files', files } },
    { title: 'How to post', output: { kind: 'kv', rows: [
      { label: 'Post first', value: files[0].filename, hint: 'The bottom-right tile. Instagram puts each new post at the top left, so the grid fills from the bottom right.' },
      { label: 'Post last', value: files[files.length - 1].filename, hint: 'The top-left tile.' },
      { label: 'Tiles', value: `${files.length} at ${shape.w} × ${shape.h} px`, hint: 'File names start with the posting order, so sorting by name gives the order.' },
      ...(hidden > 0 ? [{ label: 'Hidden on the grid', value: `${Math.round(hidden * 100)}% of each tile's width`, hint: 'The profile grid shows a 3:4 crop of each post. Choose Portrait 3:4 for a grid with no missing strips.' }] : []),
      ...(upscale ? [{ label: 'Enlarged', value: `${upscale.toFixed(1)}×`, hint: 'The picture is smaller than the grid, so it was enlarged and may look soft.' }] : []),
      { label: 'Tip', value: 'Post the tiles one after another with nothing in between, or the grid shifts.' },
    ] } },
  ] };
}

export async function runCarousel(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx), src = await loadBitmap(f), shape = shapeOf(ctx.opt.shape), ext = ctx.opt.format === 'png' ? 'png' : 'jpg';
  const n = ctx.opt.slides === 'auto' || !ctx.opt.slides ? autoSlides(src.width / src.height, shape) : Number(ctx.opt.slides);
  const plan = carouselPlan(n, shape, baseName(f), ext);
  const { files, crop, upscale } = await cut(ctx, plan, src, ext);
  // A strip of all slides with the cut lines marked.
  const k = Math.min(1, 1600 / plan.total.w), { canvas, ctx: c } = makeCanvas(plan.total.w * k, plan.total.h * k);
  c.drawImage(src, crop.x, crop.y, crop.w, crop.h, 0, 0, canvas.width, canvas.height);
  c.strokeStyle = 'rgba(255,255,255,0.95)'; c.lineWidth = 2; c.setLineDash([8, 6]);
  for (let i = 1; i < plan.tiles.length; i++) { const x = i * shape.w * k; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, canvas.height); c.stroke(); }
  return { kind: 'multi', parts: [
    { title: 'Preview', output: { kind: 'image', blob: await canvasBlob(canvas, 'jpg', 0.85), filename: `${baseName(f)}-carousel-preview.jpg` } },
    { title: `Slides (${files.length})`, output: { kind: 'files', files } },
    { title: 'How to post', output: { kind: 'kv', rows: [
      { label: 'Slides', value: `${files.length} at ${shape.w} × ${shape.h} px`, hint: 'Add them to one carousel post in name order. Instagram allows up to 20.' },
      ...(upscale ? [{ label: 'Enlarged', value: `${upscale.toFixed(1)}×`, hint: 'The picture is smaller than the carousel, so it was enlarged and may look soft.' }] : []),
      { label: 'Tip', value: 'Keep faces and text away from the cut lines: each swipe shows one slide at a time.' },
    ] } },
  ] };
}
