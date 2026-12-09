// Run functions of organise.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type Output, type RunContext } from '~/core/types';
import { manyFiles, oneFile, rename } from '~/tools/_shared/files';
import { bookletOrder, interleaveOrder, isBlankPixels, MM, PAGE_SIZES, pagesOrAll, parsePageSpec, splitGroups } from './_pages';

/** "2-5" for a run of consecutive pages, otherwise a short list such as "1_4_9". */
export function groupLabel(g: number[]): string {
  if (g.length === 1) return String(g[0] + 1);
  const run = g.every((v, i) => i === 0 || v === g[i - 1] + 1);
  if (run) return `${g[0] + 1}-${g[g.length - 1] + 1}`;
  const s = g.slice(0, 6).map((v) => v + 1).join('_');
  return g.length > 6 ? `${s}_etc` : s;
}

/** Indexes left after removing `remove` from a document of `total` pages. */
export function without(total: number, remove: number[]): number[] {
  const gone = new Set(remove);
  return Array.from({ length: total }, (_, i) => i).filter((i) => !gone.has(i));
}

/** Order for the duplicate tool: each chosen page followed by its copies, or all copies at the end. */
export function duplicateOrder(total: number, chosen: number[], copies: number, where: 'after' | 'end'): number[] {
  const pick = new Set(chosen);
  const out: number[] = [];
  for (let i = 0; i < total; i++) {
    out.push(i);
    if (where === 'after' && pick.has(i)) for (let c = 0; c < copies; c++) out.push(i);
  }
  if (where === 'end') for (let c = 0; c < copies; c++) for (const i of chosen) out.push(i);
  return out;
}

const sheetSize = (name: string, landscape: boolean): [number, number] => {
  const [w, h] = PAGE_SIZES[name] ?? PAGE_SIZES.A4;
  return landscape ? [h, w] : [w, h];
};

export async function runPdfMerge(ctx: RunContext): Promise<Output> {
  const files = [...manyFiles(ctx, 'files', 2)];
  if (ctx.opt.order === 'name') files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const P = await import('./_pdf');
  const docs = [];
  for (const f of files) {
    try { docs.push(await P.loadDoc(f)); } catch (e) { throw new Error(`${f.name}: ${(e as Error).message}`); }
  }
  return P.pdfOut(await P.merge(docs), rename(files[0].name, '-merged', 'pdf'));
}

export async function runPdfSplit(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const P = await import('./_pdf');
  const doc = await P.loadDoc(f);
  const total = doc.getPageCount();
  const groups = splitGroups(total, ctx.opt.how, String(ctx.opt.ranges ?? ''), Number(ctx.opt.every));
  const pad = String(total).length;
  const files = [];
  for (let k = 0; k < groups.length; k++) {
    ctx.signal.throwIfAborted();
    const g = groups[k];
    const suffix = ctx.opt.how === 'each' ? `-page-${String(g[0] + 1).padStart(pad, '0')}` : `-pages-${groupLabel(g)}`;
    files.push(await P.pdfFile(await P.pick(doc, g), rename(f.name, suffix, 'pdf')));
  }
  return { kind: 'files', files };
}

export async function runPdfSplitText(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const P = await import('./_pdf');
  const J = await import('./_pdfjs');
  const { planTextSplit, matcher } = await import('./_textSplit');
  const doc = await P.loadDoc(f);
  const view = await J.openPdf(f);
  let texts: string[];
  try { texts = await J.allText(view, ctx.signal); } finally { await J.closePdf(view); }
  const how = (['match', 'change', 'every'].includes(ctx.opt.how) ? ctx.opt.how : 'every') as 'match' | 'change' | 'every';
  if (how === 'match' && !String(ctx.opt.start ?? '').trim()) throw new Idle('Enter the phrase that starts each new file');
  if (how === 'change' && !String(ctx.opt.name ?? '').trim()) throw new Idle('Enter what to read from each page in Name each file from');
  const plan = planTextSplit(texts, {
    how, every: Number(ctx.opt.every) || 1, name: String(ctx.opt.name ?? ''), matchCase: !!ctx.opt.matchCase,
    start: how === 'match' ? matcher(String(ctx.opt.start), ctx.opt.kind === 'regex' ? 'regex' : 'contains', !!ctx.opt.matchCase) : undefined,
    fileName: String(ctx.opt.fileName ?? ''), original: f.name,
  });
  const files = [];
  for (const p of plan.files) { ctx.signal.throwIfAborted(); files.push(await P.pdfFile(await P.pick(doc, p.pages), p.filename)); }
  const noValue = String(ctx.opt.name ?? '').trim() ? plan.files.filter((p) => !p.value).length : 0;
  const notes: Output[] = [];
  if (plan.blankPages === texts.length) notes.push({ kind: 'kv', rows: [{ label: 'No text found', value: 'None of the pages has text that can be read', hint: 'This looks like a scanned PDF. Run PDF OCR on it first, then split the result.' }] });
  return { kind: 'multi', parts: [
    { title: `Files (${files.length})`, output: { kind: 'files', files } },
    { title: 'Summary', output: { kind: 'table', filename: 'split-summary.csv', columns: ['File', 'Pages', 'Value found'], rows: plan.files.map((p) => [p.filename, groupLabel(p.pages), p.value ?? (String(ctx.opt.name ?? '').trim() ? 'not found' : '')]) } },
    ...(noValue ? [{ title: 'Check', output: { kind: 'kv' as const, rows: [{ label: 'Files without a value', value: String(noValue), hint: 'The naming pattern was not found on their pages; they are named no-match. Compare the pattern with the Page text tab.' }] } }] : []),
    ...notes.map((n) => ({ title: 'Note', output: n })),
    { title: 'Page text', output: { kind: 'table', columns: ['Page', 'Text read from the page'], rows: texts.map((t, i) => [i + 1, t.replace(/\s+/g, ' ').slice(0, 400) || '(no text)']) } },
  ] };
}

export async function runPdfSplitSize(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const P = await import('./_pdf');
  const { planBySize, toBytes } = await import('./_textSplit');
  const { formatBytes } = await import('~/lib/util');
  const limit = toBytes(Number(ctx.opt.max) || 0, ctx.opt.unit === 'kb' ? 'kb' : 'mb');
  if (limit < 1024) throw new Idle('Enter the largest size a part may have');
  if (f.size <= limit) return { kind: 'kv', hero: true, rows: [{ label: 'Already under the limit', value: formatBytes(f.size), hint: `The whole PDF is under ${formatBytes(limit)}, so there is nothing to split.` }] };
  const doc = await P.loadDoc(f);
  const total = doc.getPageCount();
  const made = new Map<string, Uint8Array>();
  const size = async (s: number, e: number) => {
    const key = `${s}-${e}`;
    let b = made.get(key);
    if (!b) { b = await (await P.pick(doc, Array.from({ length: e - s }, (_, k) => s + k))).save({ useObjectStreams: true }); made.set(key, b); }
    return b.length;
  };
  const { parts, oversize } = await planBySize(total, limit, size, ctx.signal);
  const files: { blob: Blob; filename: string }[] = [];
  for (let k = 0; k < parts.length; k++) {
    const [s, e] = parts[k];
    await size(s, e);
    files.push({ blob: P.toBlob(made.get(`${s}-${e}`)!), filename: rename(f.name, `-part-${k + 1}`, 'pdf') });
  }
  const rows = parts.map(([s, e], k) => [files[k].filename, groupLabel(Array.from({ length: e - s }, (_, i) => s + i)), formatBytes(files[k].blob.size), oversize.includes(s) ? 'One page over the limit' : '']);
  return { kind: 'multi', parts: [
    { title: `Parts (${files.length})`, output: { kind: 'files', files } },
    { title: 'Summary', output: { kind: 'table', filename: 'parts.csv', columns: ['File', 'Pages', 'Size', 'Note'], rows } },
  ] };
}

export async function runPdfExtract(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const P = await import('./_pdf');
  const doc = await P.loadDoc(f);
  const pages = parsePageSpec(String(ctx.opt.pages ?? ''), doc.getPageCount());
  if (!pages.length) throw new Idle('Enter the pages to keep');
  return P.pdfOut(await P.pick(doc, pages), rename(f.name, `-pages-${groupLabel(pages)}`, 'pdf'));
}

export async function runPdfDeletePages(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const P = await import('./_pdf');
  const doc = await P.loadDoc(f);
  const remove = [...new Set(parsePageSpec(String(ctx.opt.pages ?? ''), doc.getPageCount()))].sort((a, b) => b - a);
  if (!remove.length) throw new Idle('Enter the pages to delete');
  if (remove.length >= doc.getPageCount()) throw new Error('That would delete every page. Leave at least one.');
  for (const i of remove) doc.removePage(i);
  return P.pdfOut(doc, rename(f.name, '-trimmed', 'pdf'));
}

export async function runPdfReorder(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const P = await import('./_pdf');
  const doc = await P.loadDoc(f);
  const total = doc.getPageCount();
  const order = parsePageSpec(String(ctx.opt.pages ?? ''), total);
  if (!order.length) throw new Idle('Enter the new page order');
  if (ctx.opt.rest) order.push(...without(total, order));
  return P.pdfOut(await P.pick(doc, order), rename(f.name, '-reordered', 'pdf'));
}

export async function runPdfReverse(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const P = await import('./_pdf');
  const doc = await P.loadDoc(f);
  return P.pdfOut(await P.pick(doc, doc.getPageIndices().reverse()), rename(f.name, '-reversed', 'pdf'));
}

export async function runPdfRotate(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const P = await import('./_pdf');
  const doc = await P.loadDoc(f);
  const add = Number(ctx.opt.angle);
  for (const i of new Set(pagesOrAll(ctx.opt.pages, doc.getPageCount()))) {
    const page = doc.getPage(i);
    page.setRotation(P.lib.degrees((page.getRotation().angle + add) % 360));
  }
  return P.pdfOut(doc, rename(f.name, '-rotated', 'pdf'));
}

export async function runPdfDuplicate(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const P = await import('./_pdf');
  const doc = await P.loadDoc(f);
  const total = doc.getPageCount();
  const copies = Math.min(50, Math.max(1, Math.floor(Number(ctx.opt.copies) || 1)));
  const chosen = [...new Set(pagesOrAll(ctx.opt.pages, total))].sort((a, b) => a - b);
  return P.pdfOut(await P.pick(doc, duplicateOrder(total, chosen, copies, ctx.opt.where)), rename(f.name, '-duplicated', 'pdf'));
}

export async function runPdfExtractOddEven(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const P = await import('./_pdf');
  const doc = await P.loadDoc(f);
  const total = doc.getPageCount();
  const files = [];
  for (const w of ctx.opt.which === 'both' ? ['odd', 'even'] : [String(ctx.opt.which)]) {
    const pages = parsePageSpec(w, total);
    if (!pages.length) { if (ctx.opt.which !== 'both') throw new Error('This document has a single page, so there are no even pages.'); continue; }
    files.push(await P.pdfFile(await P.pick(doc, pages), rename(f.name, `-${w}`, 'pdf')));
  }
  return { kind: 'files', files };
}

export async function runPdfInterleave(ctx: RunContext): Promise<Output> {
  const a = oneFile(ctx, 'a'), b = oneFile(ctx, 'b');
  const P = await import('./_pdf');
  const da = await P.loadDoc(a), db = await P.loadDoc(b);
  const out = await P.lib.PDFDocument.create();
  // Copy each source once, then add pages in alternating order.
  const pa = await out.copyPages(da, da.getPageIndices()), pb = await out.copyPages(db, db.getPageIndices());
  for (const s of interleaveOrder(pa.length, pb.length, !!ctx.opt.reverse)) out.addPage(s.src === 0 ? pa[s.i] : pb[s.i]);
  return P.pdfOut(out, rename(a.name, '-interleaved', 'pdf'));
}

export async function runPdfDeleteBlank(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const [P, J] = await Promise.all([import('./_pdf'), import('./_pdfjs')]);
  const bytes = await P.readBytes(f);
  const doc = await P.loadDoc(bytes);
  const view = await J.openPdf(bytes);
  const blank: number[] = [];
  for (let i = 1; i <= view.numPages; i++) {
    ctx.signal.throwIfAborted();
    const page = await view.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    const canvas = await J.renderPage(page, Math.min(1, 320 / Math.max(vp.width, vp.height)));
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    if (isBlankPixels(data, Number(ctx.opt.tolerance), Number(ctx.opt.ink) / 100)) blank.push(i - 1);
  }
  await J.closePdf(view);
  const total = doc.getPageCount();
  const summary: Output = { kind: 'kv', hero: true, rows: [
    { label: 'Blank pages found', value: String(blank.length) },
    { label: 'Blank page numbers', value: blank.length ? blank.map((i) => i + 1).join(', ') : 'None' },
    { label: 'Pages before', value: String(total) }, { label: 'Pages after', value: String(total - blank.length) },
  ] };
  if (!blank.length) return summary;
  if (blank.length === total) throw new Error('Every page looks blank, so nothing would be left. Lower the tolerance settings.');
  for (const i of [...blank].reverse()) doc.removePage(i);
  return { kind: 'multi', parts: [{ title: 'PDF', output: await P.pdfOut(doc, rename(f.name, '-no-blanks', 'pdf')) }, { title: 'Summary', output: summary }] };
}

export async function runPdfBooklet(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const P = await import('./_pdf');
  const doc = await P.loadDoc(f);
  const out = await P.lib.PDFDocument.create();
  const items = await P.embedForImposition(out, doc.getPages());
  const [w, h] = sheetSize(ctx.opt.sheet, true);
  const gutter = Math.max(0, Number(ctx.opt.gutter) || 0) * MM;
  const cw = (w - gutter) / 2;
  for (const pair of bookletOrder(items.length)) {
    const sheet = out.addPage([w, h]);
    const [l, r] = ctx.opt.rtl ? [pair[1], pair[0]] : pair;
    if (l !== null) P.drawFit(sheet, items[l], 0, 0, cw, h);
    if (r !== null) P.drawFit(sheet, items[r], cw + gutter, 0, cw, h);
  }
  return P.pdfOut(out, rename(f.name, '-booklet', 'pdf'));
}

export async function runPdfNUp(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const P = await import('./_pdf');
  const doc = await P.loadDoc(f);
  const out = await P.lib.PDFDocument.create();
  const items = await P.embedForImposition(out, doc.getPages());
  const [cols, rows] = String(ctx.opt.grid).split('x').map(Number);
  const landscape = ctx.opt.orient === 'auto' ? cols > rows : ctx.opt.orient === 'landscape';
  const [w, h] = sheetSize(ctx.opt.sheet, landscape);
  const margin = Math.max(0, Number(ctx.opt.margin) || 0) * MM, gap = Math.max(0, Number(ctx.opt.gap) || 0) * MM;
  const cw = (w - 2 * margin - gap * (cols - 1)) / cols, ch = (h - 2 * margin - gap * (rows - 1)) / rows;
  if (cw <= 10 || ch <= 10) throw new Error('The margin and gap leave no room for the pages. Make them smaller.');
  let sheet = null as ReturnType<typeof out.addPage> | null;
  items.forEach((item, i) => {
    const k = i % (cols * rows);
    if (k === 0) sheet = out.addPage([w, h]);
    const col = k % cols, row = Math.floor(k / cols);
    P.drawFit(sheet!, item, margin + col * (cw + gap), h - margin - (row + 1) * ch - row * gap, cw, ch, !!ctx.opt.border);
  });
  return P.pdfOut(out, rename(f.name, `-${cols * rows}up`, 'pdf'));
}
