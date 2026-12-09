// Run functions of powerpoint-tools.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type Output, type RunContext } from '~/core/types';
import { manyFiles, oneFile, rename } from '~/tools/_shared/files';
import { formatBytes } from '~/lib/util';
import { blobOf, fileOut, scrubProps } from './_ooxml';
import { officeBlob } from './_kit';
const P = () => import('./_pptx');
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ALIGN = { left: 'l', center: 'ctr', right: 'r' } as const;

async function open(ctx: RunContext) {
  const file = oneFile(ctx);
  const M = await P();
  const deck = await M.openDeck(file);
  if (!deck.slides.length) throw new Error('This presentation has no slides.');
  return { file, M, deck };
}

/** Groups of slide positions for a split, one group per output file. */
export async function splitPlan(total: number, how: string, every: number, ranges: string): Promise<number[][]> {
  if (how === 'each') return Array.from({ length: total }, (_, i) => [i]);
  if (how === 'every') {
    const n = Math.floor(every);
    if (!(n >= 1)) throw new Error('Slides per file must be 1 or more.');
    const out: number[][] = [];
    for (let i = 0; i < total; i += n) out.push(Array.from({ length: Math.min(n, total - i) }, (_, k) => i + k));
    return out;
  }
  const { parsePageSpec } = await import('~/tools/pdf/_pages');
  const parts = ranges.split(/[;\n]+/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) throw new Error('Enter the slides for each file, one file per line, for example 1-3 on the first line and 4- on the second.');
  try { return parts.map((s) => parsePageSpec(s, total)); }
  catch (e) { throw new Error((e as Error).message.replace(/\bpage(s?)\b/g, 'slide$1').replace(/\bPage(s?)\b/g, 'Slide$1')); }
}

async function compressOnDevice(file: File, dpi: number, quality: number, signal: AbortSignal): Promise<{ blob: Blob; changed: number; total: number }> {
  const M = await P();
  const deck = await M.openDeck(file);
  const maxEdge = Math.round((Math.max(deck.width, deck.height) / M.EMU_IN) * dpi);
  let changed = 0, total = 0;
  for (const m of await M.listMedia(deck.zip, false)) {
    signal.throwIfAborted();
    const ext = m.name.split('.').pop()!.toLowerCase();
    const jpg = ext === 'jpg' || ext === 'jpeg';
    if (!jpg && ext !== 'png') continue;
    total++;
    try {
      const bmp = await createImageBitmap(blobOf(m.bytes, m.type));
      const f = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
      if (!jpg && f >= 1) continue;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bmp.width * f)); canvas.height = Math.max(1, Math.round(bmp.height * f));
      const c = canvas.getContext('2d')!;
      c.imageSmoothingQuality = 'high';
      c.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, jpg ? 'image/jpeg' : 'image/png', quality / 100));
      if (out && out.size < m.bytes.length * 0.95) { deck.zip.file(m.path, new Uint8Array(await out.arrayBuffer())); changed++; }
    } catch { /* a picture this browser cannot decode is left as it is */ }
  }
  return { blob: await M.saveDeck(deck), changed, total };
}

export async function runPptxMerge(ctx: RunContext): Promise<Output> {
  const files = manyFiles(ctx, 'files', 2);
  const M = await P();
  const dst = await M.openDeck(files[0]);
  const rows = [{ label: files[0].name, value: plural(dst.slides.length, 'slide') }];
  let differs = false;
  for (let i = 1; i < files.length; i++) {
    ctx.signal.throwIfAborted();
    const r = await M.appendDeck(dst, await M.openDeck(files[i]), `d${i + 1}`);
    differs ||= r.sizeDiffers;
    rows.push({ label: files[i].name, value: `${plural(r.slides, 'slide')}${r.sizeDiffers ? ' (different slide size)' : ''}` });
  }
  rows.unshift({ label: 'Slides in the merged deck', value: String(dst.slides.length) });
  if (differs) rows.push({ label: 'Warning', value: 'The decks do not share one slide size. The merged deck uses the size of the first; check the slides from the others.' });
  return fileOut({ blob: await M.saveDeck(dst), filename: rename(files[0].name, '-merged', 'pptx') }, rows, 'Presentation');
}

export async function runPptxSplit(ctx: RunContext): Promise<Output> {
  const file = oneFile(ctx);
  const M = await P();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const total = (await M.openDeck(bytes)).slides.length;
  if (!total) throw new Error('This presentation has no slides.');
  const groups = await splitPlan(total, String(ctx.opt.how), Number(ctx.opt.every), String(ctx.opt.ranges ?? ''));
  if (groups.length > 500) throw new Error('That would make more than 500 files. Use larger parts.');
  const digits = String(total).length, pad = (n: number) => String(n + 1).padStart(digits, '0');
  const files: { blob: Blob; filename: string }[] = [];
  for (const g of groups) {
    ctx.signal.throwIfAborted();
    const deck = await M.openDeck(bytes);
    await M.arrangeSlides(deck, g);
    await M.prune(deck);
    const label = g.length === 1 ? pad(g[0]) : g.every((v, i) => i === 0 || v === g[i - 1] + 1) ? `${pad(g[0])}-${pad(g[g.length - 1])}` : `part-${files.length + 1}`;
    files.push({ blob: await M.saveDeck(deck), filename: rename(file.name, `-${g.length === 1 ? 'slide' : 'slides'}-${label}`, 'pptx') });
  }
  return { kind: 'files', files };
}

export async function runPptxExtractMedia(ctx: RunContext): Promise<Output> {
  const { deck, M } = await open(ctx);
  const media = await M.listMedia(deck.zip, !!ctx.opt.embedded);
  if (!media.length) throw new Error('This presentation has no pictures or media files.');
  const where = new Map<string, number[]>();
  for (const s of await M.readSlides(deck)) for (const img of s.images) where.set(img, [...new Set([...(where.get(img) ?? []), s.index + 1])]);
  return { kind: 'multi', parts: [
    { title: 'Files', output: { kind: 'files', files: media.map((m) => ({ blob: blobOf(m.bytes, m.type), filename: m.name })) } },
    { title: 'List', output: { kind: 'table', columns: ['File', 'Kind', 'Size', 'Pixels', 'On slides'], rows: media.map((m) => { const s = m.kind === 'image' ? M.imageSize(m.bytes) : null; return [m.name, m.kind, formatBytes(m.bytes.length), s ? `${s.width} x ${s.height}` : '', (where.get(m.path) ?? []).join(', ')]; }) } },
  ] };
}

export async function runPptxExtractText(ctx: RunContext): Promise<Output> {
  const { deck, M, file } = await open(ctx);
  const rows: (string | number)[][] = [];
  for (const s of await M.readSlides(deck)) {
    if (s.title) rows.push([s.index + 1, 'Title', '', s.title]);
    for (const p of s.paras) rows.push([s.index + 1, p.bullet ? 'Bullet' : 'Text', p.level, p.text]);
    for (const t of s.tables) for (const r of t) rows.push([s.index + 1, 'Table row', '', r.join(' | ')]);
    if (ctx.opt.notes && s.notes.trim()) rows.push([s.index + 1, 'Notes', '', s.notes]);
  }
  if (!rows.length) throw new Error('No text was found in this presentation.');
  return { kind: 'table', columns: ['Slide', 'Kind', 'Level', 'Text'], rows, filename: rename(file.name, '-text', 'csv') };
}

export async function runPptxFindReplace(ctx: RunContext): Promise<Output> {
  const file = oneFile(ctx);
  if (!String(ctx.opt.find ?? '')) throw new Idle('Enter the text to find');
  const M = await P();
  const deck = await M.openDeck(file);
  const re = M.buildPattern(String(ctx.opt.find), { regex: !!ctx.opt.regex, matchCase: !!ctx.opt.case, wholeWord: !!ctx.opt.word });
  const report = await M.replaceText(deck, re, String(ctx.opt.replace ?? ''), { literal: !ctx.opt.regex, notes: !!ctx.opt.notes });
  const total = report.reduce((n, r) => n + r.count, 0);
  if (!total) throw new Error(`"${ctx.opt.find}" was not found in this presentation.`);
  return { kind: 'multi', parts: [
    { title: 'Presentation', output: { kind: 'files', files: [{ blob: await M.saveDeck(deck), filename: rename(file.name, '-replaced', 'pptx') }] } },
    { title: 'Changes', output: { kind: 'table', columns: ['Slide', 'Where', 'Replacements'], rows: [...report.map((r) => [r.slide, r.where === 'notes' ? 'Speaker notes' : 'Slide', r.count]), ['Total', '', total]] } },
  ] };
}

export async function runPptxSlideNumbers(ctx: RunContext): Promise<Output> {
  const { file, M, deck } = await open(ctx);
  const o = ctx.opt, W = deck.width, H = deck.height;
  const size = Math.min(48, Math.max(6, Number(o.size) || 12));
  const h = size * 1.6 * M.EMU_PT, w = W * 0.3, margin = W * 0.03;
  const skip = (n: number) => !!o.skipFirst && n === 1;
  const at = (pos: string) => ({ ...M.placeBox(`bottom-${pos}`, W, H, w, h, margin), w, h, align: ALIGN[pos as keyof typeof ALIGN] ?? 'ctr', sizePt: size, color: String(o.color || '#808080') });
  const total = deck.slides.length;
  const fmt = String(o.numberFormat || '{n}');
  const num = await M.stampText(deck, 'Slide Number', o.number === 'none' ? null : (n) => (skip(n) ? null : { ...at(o.number), name: '', text: fmt.replace(/\{total\}/g, String(total)) }));
  const footer = String(o.footer ?? '').trim();
  const foot = await M.stampText(deck, 'Footer', !footer ? null : (n) => (skip(n) ? null : { ...at(o.footerAt), name: '', text: footer.replace(/\{n\}|\{date\}/g, (m) => m.slice(1, -1)) }));
  const dateText = o.date === 'auto' ? '{date}' : (String(o.dateText ?? '').trim() || new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })).replace(/\{n\}|\{date\}/g, '');
  const date = await M.stampText(deck, 'Date', o.date === 'none' ? null : (n) => (skip(n) ? null : { ...at(o.dateAt), name: '', text: dateText }));
  const removed = num.removed + foot.removed + date.removed;
  if (!num.added && !foot.added && !date.added && !removed) throw new Error('Nothing to add: choose a position for the slide number, type a footer, or choose a date.');
  return fileOut({ blob: await M.saveDeck(deck), filename: rename(file.name, '-numbered', 'pptx') }, [
    { label: 'Slide numbers added', value: String(num.added) }, { label: 'Footers added', value: String(foot.added) }, { label: 'Dates added', value: String(date.added) },
    { label: 'Earlier boxes from this tool replaced or removed', value: String(removed) }], 'Presentation');
}

export async function runPptxWatermark(ctx: RunContext): Promise<Output> {
  const { file, M, deck } = await open(ctx);
  const o = ctx.opt, W = deck.width, H = deck.height;
  const skip = (n: number) => !!o.skipFirst && n === 1;
  const opacity = Math.min(1, Math.max(0.05, (Number(o.opacity) || 25) / 100));
  if (o.kind === 'remove') {
    const a = await M.stampText(deck, 'Watermark', null), b = await M.stampText(deck, 'Logo', null);
    if (!a.removed && !b.removed) throw new Error('This presentation has no watermark or logo that was added here.');
    return fileOut({ blob: await M.saveDeck(deck), filename: rename(file.name, '-clean', 'pptx') }, [{ label: 'Removed', value: plural(a.removed + b.removed, 'shape') }], 'Presentation');
  }
  if (o.kind === 'image') {
    const img = ctx.files.image?.[0];
    if (!img) throw new Idle('Add the logo picture');
    const bytes = new Uint8Array(await img.arrayBuffer());
    const size = M.imageSize(bytes);
    if (!size || !size.width || !size.height || !['png', 'jpg', 'gif'].includes(size.type)) throw new Error('The logo must be a PNG, JPEG or GIF picture.');
    const w = (W * Math.min(100, Math.max(2, Number(o.width) || 12))) / 100, h = (w * size.height) / size.width;
    const added = await M.stampImage(deck, 'Logo', bytes, size.type, (n) => (skip(n) ? null : { ...M.placeBox(String(o.position), W, H, w, h, W * 0.025), w, h, opacity }), !!o.behind);
    return fileOut({ blob: await M.saveDeck(deck), filename: rename(file.name, '-logo', 'pptx') }, [{ label: 'Slides with the logo', value: String(added) }, { label: 'Logo', value: `${size.width} x ${size.height} px, ${formatBytes(bytes.length)}` }], 'Presentation');
  }
  const text = String(o.text ?? '').trim();
  if (!text) throw new Idle('Enter the watermark text');
  const sizePt = Math.min(400, Math.max(8, Number(o.fontSize) || 96));
  const h = sizePt * 1.4 * M.EMU_PT, w = Math.min(W * 0.96, Math.max(W * 0.2, text.length * sizePt * 0.62 * M.EMU_PT));
  const pos = String(o.position), align = /left$/.test(pos) ? 'l' : /right$/.test(pos) ? 'r' : 'ctr';
  const r = await M.stampText(deck, 'Watermark', (n) => (skip(n) ? null : { ...M.placeBox(pos, W, H, w, h, W * 0.03), w, h, name: '', align, sizePt, color: String(o.color || '#808080'), opacity, bold: true, rotate: Number(o.angle) || 0, text: text.replace(/\{n\}|\{date\}/g, (m) => m.slice(1, -1)) }), !!o.behind);
  return fileOut({ blob: await M.saveDeck(deck), filename: rename(file.name, '-watermarked', 'pptx') }, [{ label: 'Slides watermarked', value: String(r.added) }, { label: 'Earlier watermark replaced', value: r.removed ? 'Yes' : 'No' }], 'Presentation');
}

export async function runPptxResize(ctx: RunContext): Promise<Output> {
  const { file, M, deck } = await open(ctx);
  const o = ctx.opt;
  let w: number, h: number, type: string | undefined;
  if (o.preset === 'custom') { w = (Number(o.w) / 2.54) * M.EMU_IN; h = (Number(o.h) / 2.54) * M.EMU_IN; }
  else { const s = M.SLIDE_SIZES[String(o.preset)] ?? M.SLIDE_SIZES['16:9']; [w, h] = o.portrait ? [s.h, s.w] : [s.w, s.h]; type = o.portrait ? undefined : s.type; }
  if (!isFinite(w) || !isFinite(h)) throw new Idle('Enter the width and height');
  const inches = (a: number, b: number) => `${(a / M.EMU_IN).toFixed(2)} x ${(b / M.EMU_IN).toFixed(2)} in (${((a / M.EMU_IN) * 2.54).toFixed(2)} x ${((b / M.EMU_IN) * 2.54).toFixed(2)} cm)`;
  const before = inches(deck.width, deck.height);
  if (Math.round(w) === deck.width && Math.round(h) === deck.height) throw new Error(`This presentation already has that slide size: ${before}.`);
  const r = await M.resizeDeck(deck, w, h, o.content === 'stretch' ? 'stretch' : o.content === 'keep' ? 'keep' : 'fit', type);
  return fileOut({ blob: await M.saveDeck(deck), filename: rename(file.name, '-resized', 'pptx') },
    [{ label: 'New size', value: inches(deck.width, deck.height) }, { label: 'Old size', value: before }, { label: 'Shapes moved and scaled', value: String(r.shapes) }, { label: 'Slides, layouts and masters updated', value: String(r.parts) }], 'Presentation');
}

export async function runPptxRemoveNotes(ctx: RunContext): Promise<Output> {
  const { file, M, deck } = await open(ctx);
  const withText = (await M.readSlides(deck)).filter((s) => s.notes.trim()).length;
  const n = await M.removeNotes(deck);
  if (!n) throw new Error('This presentation has no speaker notes.');
  return fileOut({ blob: await M.saveDeck(deck), filename: rename(file.name, '-no-notes', 'pptx') }, [{ label: 'Notes pages removed', value: String(n) }, { label: 'Of which held text', value: String(withText) }], 'Presentation');
}

export async function runPptxRemoveMetadata(ctx: RunContext): Promise<Output> {
  const { file, M, deck } = await open(ctx);
  const fields = await scrubProps(deck.zip);
  const comments = ctx.opt.comments ? await M.removeComments(deck) : 0;
  const thumb = ctx.opt.thumbnail ? await M.removeRootPart(deck, 'thumbnail') : false;
  return fileOut({ blob: await M.saveDeck(deck), filename: rename(file.name, '-clean', 'pptx') }, [
    { label: 'Properties cleared', value: fields.length ? fields.join(', ') : 'None held a value' },
    { label: 'Comment pages removed', value: ctx.opt.comments ? String(comments) : 'Kept' },
    { label: 'Preview thumbnail', value: !ctx.opt.thumbnail ? 'Kept' : thumb ? 'Removed' : 'There was none' }], 'Presentation');
}

export async function runPptxCompressImages(ctx: RunContext): Promise<Output> {
  const file = oneFile(ctx);
  const dpi = Number(ctx.opt.dpi) || 150, quality = Math.min(95, Math.max(40, Number(ctx.opt.quality) || 80));
  const viaBackend = await officeBlob(ctx, '/pptx/compress', { file, dpi, quality, png_to_jpeg: !!ctx.opt.pngToJpeg });
  let blob: Blob, engine: string, extra: { label: string; value: string }[] = [];
  if (viaBackend) { blob = viaBackend; engine = 'Devvy backend (python-pptx and Pillow): pictures sized for where they are shown.'; }
  else {
    const r = await compressOnDevice(file, dpi, quality, ctx.signal);
    blob = r.blob; engine = 'This device: pictures limited to full-slide size. Start the backend for a stronger result.';
    extra = [{ label: 'Pictures made smaller', value: `${r.changed} of ${r.total}` }];
  }
  const saved = file.size - blob.size;
  const rows = [{ label: 'New size', value: formatBytes(blob.size) }, { label: 'Original size', value: formatBytes(file.size) },
    { label: 'Saved', value: saved > 0 ? `${formatBytes(saved)} (${Math.round((saved / file.size) * 100)}%)` : 'Nothing: the pictures were already small enough' }, ...extra, { label: 'Engine', value: engine }];
  return fileOut({ blob: saved > 0 ? blob : file, filename: rename(file.name, '-compressed', 'pptx') }, rows, 'Presentation') as Output;
}
