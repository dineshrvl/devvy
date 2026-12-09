// Run functions of security.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { manyFiles, oneFile, rename } from '~/tools/_shared/files';
import { cell, columnKey, fillRow, readTable } from '~/tools/_shared/rows';
import { formatBytes } from '~/lib/util';
import { BackendDown, type ApiClient } from '~/platform/api';
import { drawnSize, MM, parsePageSpec } from './_pages';
import { pdfBackend, type PageRect, type SignatureCheck } from './_backend';
import { buildQueries, describeOutcome, findText, PATTERNS, pdfjsRasteriser, redactDocument, type Engine } from './_redact';
import { PRESETS } from './security';

/**
 * Pixel size for an image of w x h pixels that is drawn `drawnW` x `drawnH` points large, limited to `dpi`.
 * Never enlarges, and leaves the image alone when the change would be under 8%.
 */
export function targetSize(w: number, h: number, drawnW: number, drawnH: number, dpi: number): [number, number] {
  const current = Math.max(w / (Math.max(1, drawnW) / 72), h / (Math.max(1, drawnH) / 72));
  const s = Math.min(1, dpi / current);
  if (s > 0.92) return [w, h];
  return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
}

export function savingRows(before: number, after: number): KvRow[] {
  const saved = before - after;
  return [
    { label: 'Saved', value: before > 0 ? `${((saved / before) * 100).toFixed(1)}%` : '0%', hint: `${formatBytes(Math.max(0, saved))} smaller` },
    { label: 'Before', value: formatBytes(before) }, { label: 'After', value: formatBytes(after) },
  ];
}

export interface BackendCompressed { blob: Blob; engine: string; recompressed: number | null; found: number | null; linearized?: boolean }
/**
 * The backend's compress call. It is made here, not through `api.blob`, because the backend names the engine that
 * produced the file (pypdf and Pillow, or Ghostscript) in a response header. Swapped out in tests.
 */
export const backendCompress = {
  async post(api: ApiClient, form: FormData, signal?: AbortSignal): Promise<BackendCompressed> {
    let res: Response;
    try { res = await fetch(`${api.base}/api/studio/pdf/compress`, { method: 'POST', body: form, signal }); }
    catch (e) { if ((e as Error)?.name === 'AbortError') throw e; throw new BackendDown(); }
    if (!res.ok) {
      let detail = `${res.status} ${res.statusText}`;
      try { const j = await res.json(); if (j?.detail) detail = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail); } catch { /* not json */ }
      throw new Error(detail);
    }
    const count = (name: string) => { const v = res.headers.get(name); return v !== null && v !== '' && isFinite(Number(v)) ? Number(v) : null; };
    return { blob: await res.blob(), engine: res.headers.get('X-Compression-Engine') ?? '', recompressed: count('X-Images-Recompressed'), found: count('X-Images-Found'), linearized: res.headers.get('X-Linearized') === 'true' };
  },
};
/** The "Compressed with" text for the engine name the backend reports in X-Compression-Engine. */
export function engineLabel(engine: string): { value: string; hint?: string } {
  switch (engine.trim().toLowerCase()) {
    case 'ghostscript': return { value: 'Devvy backend (Ghostscript)', hint: 'Ghostscript gave a smaller file than pypdf and Pillow, so its result was returned.' };
    case 'pypdf+pillow': return { value: 'Devvy backend (pypdf and Pillow)' };
    case 'pypdf+pillow+qpdf': return { value: 'Devvy backend (pypdf, Pillow and qpdf)', hint: 'Pictures were re-encoded, then qpdf packed the file: compressed object streams, tighter Flate data and unused resources removed.' };
    case 'qpdf': return { value: 'Devvy backend (qpdf)', hint: 'No picture could be made smaller. qpdf packed the file: compressed object streams, tighter Flate data and unused resources removed.' };
    case 'ghostscript+qpdf': return { value: 'Devvy backend (Ghostscript and qpdf)', hint: 'Ghostscript gave the smallest file and qpdf packed it further.' };
    case 'none': return { value: 'Devvy backend (no engine made the file smaller)', hint: 'The original file was returned unchanged.' };
    case '': return { value: 'Devvy backend (engine not reported)', hint: 'This backend did not say which engine it used. It is probably an older version; restart it to update.' };
    default: return { value: `Devvy backend (${engine})` };
  }
}

async function post(ctx: RunContext, path: string, f: File, fields: Record<string, string | boolean>, suffix: string): Promise<Output> {
  const form = new FormData();
  form.append('file', f);
  for (const [k, v] of Object.entries(fields)) form.append(k, String(v));
  return { kind: 'files', files: [{ blob: await ctx.api.blob(`/studio/pdf/${path}`, form, ctx.signal), filename: rename(f.name, suffix, 'pdf') }] };
}

export type DrawnSizes = Map<string, { w: number; h: number }>;

/** Largest size in points at which images of each pixel size are drawn, read from the pages with pdf.js. */
async function drawnSizes(bytes: Uint8Array, signal: AbortSignal): Promise<DrawnSizes> {
  const sizes: DrawnSizes = new Map();
  const J = await import('./_pdfjs');
  const view = await J.openPdf(bytes);
  try {
    for (let i = 1; i <= view.numPages; i++) {
      signal.throwIfAborted();
      for (const p of await J.pageImagePlacements(await view.getPage(i), 1)) {
        if (!p.width || !p.height) continue;
        const d = drawnSize(p.matrix), key = `${p.width}x${p.height}`, old = sizes.get(key);
        sizes.set(key, old ? { w: Math.max(old.w, d.w), h: Math.max(old.h, d.h) } : d);
      }
    }
  } finally { await J.closePdf(view); }
  return sizes;
}

/** Downsample page images to the preset's DPI and re-encode them as JPEG. Returns how many were replaced. */
export async function recompressImages(doc: import('pdf-lib').PDFDocument, o: { quality: number; dpi: number; lossless: boolean; grayscale?: boolean }, sizes: DrawnSizes | null, signal: AbortSignal) {
  const [M, { PDFName, PDFNumber, PDFRawStream, PDFArray }] = await Promise.all([import('./_images'), import('pdf-lib')]);
  let replaced = 0, considered = 0;
  // Without placement data, an image is assumed to fill the largest page.
  const fallback = doc.getPages().reduce((m, p) => ({ w: Math.max(m.w, p.getWidth()), h: Math.max(m.h, p.getHeight()) }), { w: 1, h: 1 });
  for (const img of M.listImages(doc)) {
    signal.throwIfAborted();
    const d = img.stream.dict;
    if (img.stencil || img.bytes < 2048 || img.width < 16 || img.height < 16 || img.bpc === 1) continue;
    if (d.lookup(PDFName.of('Mask')) instanceof PDFArray) continue; // colour-key transparency does not survive JPEG
    const jpg = M.jpegBytes(img);
    let source: CanvasImageSource | null = null;
    if (jpg) {
      if (img.colorSpace.kind !== 'rgb' && img.colorSpace.kind !== 'gray') continue; // CMYK JPEGs are left untouched
      try { source = await createImageBitmap(new Blob([jpg as unknown as BlobPart], { type: 'image/jpeg' })); } catch { continue; }
    } else if (o.lossless) {
      const px = M.decodeImage(img, doc, false);
      if (px) source = M.rgbaToCanvas(px);
    }
    if (!source) continue;
    considered++;
    const drawn = sizes?.get(`${img.width}x${img.height}`) ?? (sizes ? null : fallback) ?? fallback;
    const [w, h] = targetSize(img.width, img.height, drawn.w, drawn.h, o.dpi);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#fff'; c.fillRect(0, 0, w, h);
    c.imageSmoothingQuality = 'high';
    if (o.grayscale) c.filter = 'grayscale(1)';
    c.drawImage(source, 0, 0, w, h);
    (source as ImageBitmap).close?.();
    const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', o.quality / 100));
    if (!blob || blob.type !== 'image/jpeg') continue;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (bytes.length >= img.bytes * 0.95) continue;
    const nd = d.clone(doc.context);
    nd.set(PDFName.of('Width'), PDFNumber.of(w)); nd.set(PDFName.of('Height'), PDFNumber.of(h));
    nd.set(PDFName.of('ColorSpace'), PDFName.of('DeviceRGB')); nd.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
    nd.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
    nd.delete(PDFName.of('DecodeParms')); nd.delete(PDFName.of('Decode'));
    doc.context.assign(img.ref, PDFRawStream.of(nd, bytes));
    replaced++;
  }
  return { replaced, considered };
}

/** Remove the information dictionary, XMP blocks and, when `deep`, private editing data and thumbnails. */
export async function stripMetadata(doc: import('pdf-lib').PDFDocument, deep: boolean): Promise<{ xmp: number; extra: number }> {
  const { PDFName, PDFDict, PDFStream, PDFRef } = await import('pdf-lib');
  const info = doc.context.trailerInfo.Info;
  if (info) { if (info instanceof PDFRef) doc.context.delete(info); doc.context.trailerInfo.Info = undefined; }
  let xmp = 0, extra = 0;
  const keys = ['Metadata', ...(deep ? ['PieceInfo', 'Thumb', 'LastModified'] : [])];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFDict ? obj : obj instanceof PDFStream ? obj.dict : null;
    if (!dict) continue;
    for (const k of keys) {
      const name = PDFName.of(k);
      if (!dict.has(name)) continue;
      const v = dict.get(name);
      if (v instanceof PDFRef) doc.context.delete(v);
      dict.delete(name);
      if (k === 'Metadata') xmp++; else extra++;
    }
  }
  return { xmp, extra };
}

export async function runPdfProtect(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  if (!String(ctx.opt.user ?? '')) throw new Idle('Enter a password, then press Run');
  return post(ctx, 'protect', f, { user_password: ctx.opt.user, owner_password: ctx.opt.owner ?? '' }, '-protected');
}

export async function runPdfUnlock(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx), password = String(ctx.opt.password ?? '');
  // A wrong password is an expected outcome: check it here so it never shows up as a failed request.
  const check = await (await import('./_pdfjs')).passwordCheck(f, password);
  if (check === 'wrong') throw new Error('That password is not correct.');
  if (check === 'needed') throw new Error('This PDF is password protected. Enter its current password.');
  return post(ctx, 'unlock', f, { password }, '-unlocked');
}

export async function runPdfRestrict(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  if (!String(ctx.opt.owner ?? '')) throw new Idle('Enter an owner password, then press Run');
  return post(ctx, 'restrict', f, { owner_password: ctx.opt.owner, user_password: ctx.opt.user ?? '', password: ctx.opt.password ?? '', allow_print: !!ctx.opt.print, allow_copy: !!ctx.opt.copy,
    allow_modify: !!ctx.opt.modify, allow_annotate: !!ctx.opt.annotate, allow_forms: !!ctx.opt.forms, allow_assemble: !!ctx.opt.assemble }, '-restricted');
}

export async function runPdfChangePassword(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  if (!String(ctx.opt.next ?? '')) throw new Idle('Enter the new password, then press Run');
  return post(ctx, 'change-password', f, { old_password: ctx.opt.old ?? '', new_password: ctx.opt.next, new_owner_password: ctx.opt.owner ?? '' }, '-new-password');
}

export async function runPdfSignCertificate(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const cert = ctx.files.cert?.[0];
  if (!cert) throw new Idle('Add your certificate file (.p12 or .pfx), then press Run');
  let box: PageRect | undefined;
  if (ctx.opt.visible) {
    const n = (id: string, fallback: number) => (isFinite(Number(ctx.opt[id])) ? Number(ctx.opt[id]) : fallback);
    box = { page: Math.max(1, Math.round(n('page', 1))), x: n('x', 20) * MM, y: n('y', 20) * MM, w: n('w', 70) * MM, h: n('h', 25) * MM };
  }
  const { bytes, info } = await pdfBackend.sign(f, { certificate: cert, certPassword: String(ctx.opt.password ?? ''), name: String(ctx.opt.name ?? '').trim(), reason: String(ctx.opt.reason ?? '').trim(),
    location: String(ctx.opt.location ?? '').trim(), timestampUrl: String(ctx.opt.tsa ?? '').trim(), pdfPassword: String(ctx.opt.pdfPassword ?? ''), box }, ctx.signal, ctx.api);
  const rows: KvRow[] = info ? [
    { label: 'Signed by', value: info.subject, hint: info.subject_full },
    { label: 'Signature', value: `${info.level}, ${info.visible ? `visible on page ${box?.page}` : 'invisible'}`, hint: `Field ${info.field}. ${info.level === 'PAdES B-T' ? 'The time comes from the timestamp server.' : 'The time comes from the backend\'s own clock.'}` },
    { label: 'Certificate', value: info.self_signed ? 'Self-signed: not trusted by other people\'s readers' : `Issued by ${info.issuer}`,
      hint: info.self_signed ? 'The signature proves the file is unchanged, not who signed it. Readers will show the signer as not verified.' : 'Readers trust the signer if they trust this issuer.' },
    ...(info.valid_to ? [{ label: 'Certificate valid until', value: info.valid_to.slice(0, 10), hint: info.expired ? 'This certificate has expired. Readers will warn about the signature.' : undefined }] : []),
  ] : [{ label: 'Signed', value: 'Yes' }];
  return { kind: 'multi', parts: [
    { title: 'PDF', output: { kind: 'files', files: [{ blob: new Blob([bytes as unknown as BlobPart], { type: 'application/pdf' }), filename: rename(f.name, '-signed', 'pdf') }] } },
    { title: 'Result', output: { kind: 'kv', hero: true, rows } },
  ] };
}

export async function runPdfVerifySignatures(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const res = await pdfBackend.verify(f, ctx.files.roots ?? [], ctx.opt.system !== false, ctx.signal, ctx.api, String(ctx.opt.password ?? ''));
  if (!res.count) return { kind: 'kv', hero: true, rows: [{ label: 'Result', value: 'No certificate signatures', hint: 'This PDF is not digitally signed. A signature drawn or pasted onto a page as a picture is not a certificate signature.' }] };
  const when = (s: SignatureCheck) => (s.time ? s.time.replace('T', ' ').replace(/\.\d+/, '') : 'Not stated');
  const ok = res.signatures.filter((s) => s.intact && s.valid && s.changes_allowed !== false).length;
  const trusted = res.signatures.filter((s) => s.trusted).length;
  const summary: KvRow[] = [
    { label: 'Signatures', value: `${res.count}: ${ok} intact, ${trusted} trusted`, hint: res.note },
    ...res.signatures.map((s) => ({ label: s.field, value: s.summary, hint: [s.signer?.subject ? `Signer: ${s.signer.subject}.` : '', s.error ?? ''].filter(Boolean).join(' ') || undefined })),
    { label: 'Trusted roots used', value: [res.system_trust_store ? 'this computer\'s certificate store' : '', res.trust_roots_supplied ? `${res.trust_roots_supplied} you added` : ''].filter(Boolean).join(' and ') || 'none',
      hint: res.system_trust_store || res.trust_roots_supplied ? undefined : 'With no trusted root, no signature can be shown as trusted.' },
  ];
  const detail = (s: SignatureCheck): KvRow[] => (s.error ? [{ label: 'Result', value: s.summary, hint: s.error }] : [
    { label: 'Result', value: s.summary },
    { label: 'Signer', value: s.signer?.subject ?? 'Unknown', hint: s.signer?.subject_full },
    { label: 'Signed at', value: when(s), hint: s.time_source ? `According to ${s.time_source}.` : undefined },
    { label: 'Integrity', value: s.integrity ?? '', hint: s.coverage_text },
    { label: 'Trust', value: s.trusted ? 'Trusted' : 'Not established', hint: s.trust },
    { label: 'Issuer', value: s.signer?.self_signed ? 'Self-signed (the signer issued it to themselves)' : s.signer?.issuer ?? 'Unknown', hint: s.signer?.issuer_full },
    ...(s.signer?.valid_from && s.signer.valid_to ? [{ label: 'Certificate valid', value: `${s.signer.valid_from.slice(0, 10)} to ${s.signer.valid_to.slice(0, 10)}` }] : []),
    ...(s.timestamp ? [{ label: 'Timestamp', value: `${s.timestamp.time.replace('T', ' ').replace(/\.\d+/, '')} from ${s.timestamp.authority}`, hint: s.timestamp.trusted ? 'The timestamp server is trusted.' : 'The timestamp is intact, but trust in the timestamp server is not established.' }] : []),
    ...(s.reason ? [{ label: 'Reason', value: s.reason }] : []), ...(s.location ? [{ label: 'Location', value: s.location }] : []), ...(s.name ? [{ label: 'Name given', value: s.name }] : []),
    { label: 'Format', value: [s.kind, s.format, s.digest].filter(Boolean).join(', ') },
    { label: 'Revocation', value: 'Not checked', hint: s.revocation },
  ]);
  return { kind: 'multi', parts: [
    { title: 'Summary', output: { kind: 'kv', hero: true, rows: summary } },
    ...res.signatures.map((s) => ({ title: s.field, output: { kind: 'kv' as const, rows: detail(s) } })),
    { title: 'Table', output: { kind: 'table', columns: ['Field', 'Result', 'Signer', 'Signed at', 'Integrity', 'Trust'], filename: 'signatures.csv',
      rows: res.signatures.map((s) => [s.field, s.summary, s.signer?.subject ?? '', when(s), s.integrity ?? s.error ?? '', s.trusted ? 'Trusted' : 'Not established']) } },
  ] };
}

export async function runPdfTestCertificate(ctx: RunContext): Promise<Output> {
  const password = String(ctx.opt.password ?? '');
  if (!password) throw new Idle('Type a password for the certificate file, then press Run');
  const blob = await pdfBackend.testCertificate(String(ctx.opt.name ?? '').trim() || 'Test Signer', password, Math.round(Number(ctx.opt.days) || 365), ctx.signal, ctx.api);
  return { kind: 'multi', parts: [
    { title: 'Certificate', output: { kind: 'files', files: [{ blob, filename: 'test-certificate.p12' }] } },
    { title: 'About it', output: { kind: 'kv', rows: [
      { label: 'Kind', value: 'Self-signed test certificate', hint: 'Not trusted by other people\'s PDF readers. Signatures made with it show as not verified.' },
      { label: 'Name', value: String(ctx.opt.name ?? '').trim() || 'Test Signer' }, { label: 'Valid for', value: `${Math.round(Number(ctx.opt.days) || 365)} days` },
      { label: 'Kept on the backend', value: 'No', hint: 'The file exists only in this download. Keep it and its password if you want to sign with it again.' },
    ] } },
  ] };
}

export async function runPdfSearchRedact(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const terms = String(ctx.opt.terms ?? '').split('\n').map((t) => t.trim()).filter(Boolean);
  const kinds = Object.keys(PATTERNS).filter((k) => ctx.opt[k]);
  const queries = buildQueries({ terms, kinds, regex: String(ctx.opt.regex ?? ''), matchCase: !!ctx.opt.case, wholeWord: !!ctx.opt.whole });
  if (!queries.length) throw new Idle('Type a word or phrase, or turn on a pattern');
  const engine = (['auto', 'backend', 'device'].includes(ctx.opt.engine) ? ctx.opt.engine : 'auto') as Engine;
  const bytes = new Uint8Array(await f.arrayBuffer());
  const found = await findText(bytes, queries, engine, ctx.signal, ctx.api);
  const P = await import('./_pdf');
  const pageCount = (await P.loadDoc(bytes)).getPageCount();
  const only = String(ctx.opt.pages ?? '').trim() ? new Set(parsePageSpec(String(ctx.opt.pages), pageCount).map((i) => i + 1)) : null;
  const matches = found.matches.filter((m) => !only || only.has(m.page));
  const rects: PageRect[] = matches.flatMap((m) => m.rects.map((r) => ({ page: m.page, ...r })));
  const label = (k: string) => (k === 'text' ? 'Word or phrase' : k === 'regex' ? 'Pattern' : PATTERNS[k]?.label ?? k);
  const table: Output = { kind: 'table', columns: ['Page', 'Kind', 'Found', 'Areas', 'x (pt)', 'y (pt)', 'Width', 'Height'], filename: 'redaction-matches.csv',
    rows: matches.map((m) => [m.page, label(m.kind), m.text, m.rects.length, Math.round(m.rects[0].x), Math.round(m.rects[0].y), Math.round(m.rects[0].w), Math.round(m.rects[0].h)]) };
  const foundBy: KvRow = { label: 'Found by', value: found.engine === 'backend' ? 'Devvy backend' : 'This device', hint: found.engine === 'backend' ? 'From the exact position of each letter.' : 'Positions are estimated from the width of each line, so the boxes are slightly larger.' };
  const unread: KvRow[] = found.unread_pages.map((u) => ({ label: `Page ${u.page} not searched`, value: 'Check it by eye', hint: `Its text could not be followed: ${u.reason}.` }));
  const pagesHit = new Set(matches.map((m) => m.page)).size;
  if (!matches.length) return { kind: 'kv', hero: true, rows: [{ label: 'Matches', value: 'None found', hint: 'Nothing matched. Scanned pages have no text to search.' }, foundBy, ...unread] };
  if (!ctx.opt.apply) {
    return { kind: 'multi', parts: [
      { title: 'Matches', output: table },
      { title: 'Review', output: { kind: 'kv', hero: true, rows: [
        { label: 'To be redacted', value: `${matches.length} match${matches.length === 1 ? '' : 'es'} on ${pagesHit} page${pagesHit === 1 ? '' : 's'}`, hint: 'Nothing has been changed yet. Check the Matches tab, then turn on Apply the redactions.' },
        foundBy, ...(found.truncated ? [{ label: 'List cut short', value: 'Only the first 5000 matches are listed' }] : []), ...unread,
      ] } },
    ] };
  }
  const shots = pdfjsRasteriser(bytes);
  try {
    const done = await redactDocument(bytes, rects, { engine, stripMetadata: !!ctx.opt.strip, removeHiddenLayers: !!ctx.opt.layers, rasterise: shots.rasterise, pageCount, signal: ctx.signal, api: ctx.api });
    let out = done.bytes;
    if (done.engine === 'device' && ctx.opt.strip) { const doc = await P.loadDoc(out); await stripMetadata(doc, true); out = await doc.save(); }
    const rows: KvRow[] = [
      { label: 'Redacted', value: `${matches.length} match${matches.length === 1 ? '' : 'es'} on ${pagesHit} page${pagesHit === 1 ? '' : 's'}`, hint: describeOutcome(done) },
      { label: 'Method', value: done.engine === 'backend' ? (done.picturePages.length ? 'Devvy backend: text removed, some pages as pictures' : 'Devvy backend: text removed from the file') : 'This device: pages replaced with pictures' },
      ...(done.textPages.length ? [{ label: 'Pages still selectable', value: done.textPages.join(', ') }] : []),
      ...done.picturePages.map((p) => ({ label: `Page ${p.page} is now a picture`, value: 'Its text can no longer be selected', hint: `Because ${p.reason}.` })),
      ...(done.report ? [{ label: 'Removed', value: `${done.report.pages.reduce((n, p) => n + (p.glyphs ?? 0), 0)} letters, ${done.report.pages.reduce((n, p) => n + (p.images_cropped ?? 0) + (p.images_removed ?? 0), 0)} pictures, ${done.report.pages.reduce((n, p) => n + (p.annotations ?? 0), 0)} links or annotations` }] : []),
      ...(done.report?.layers_removed ? [{ label: 'Hidden layers removed', value: String(done.report.layers_removed) }] : []),
      foundBy, ...unread,
    ];
    return { kind: 'multi', parts: [
      { title: 'PDF', output: { kind: 'files', files: [{ blob: new Blob([out as unknown as BlobPart], { type: 'application/pdf' }), filename: rename(f.name, '-redacted', 'pdf') }] } },
      { title: 'Result', output: { kind: 'kv', hero: true, rows } },
      { title: 'Matches', output: table },
    ] };
  } finally { await shots.close(); }
}

export async function runPdfRemoveMetadata(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const [P, I] = await Promise.all([import('./_pdf'), import('./_inspect')]);
  const doc = await P.loadDoc(f);
  const removed: KvRow[] = I.metadata(doc).filter((m) => m.value).map((m) => ({ label: m.label, value: m.value }));
  const { xmp, extra } = await stripMetadata(doc, !!ctx.opt.deep);
  if (xmp) removed.push({ label: 'XMP metadata blocks', value: String(xmp) });
  if (extra) removed.push({ label: 'Private data and thumbnails', value: String(extra) });
  return { kind: 'multi', parts: [
    { title: 'PDF', output: await P.pdfOut(doc, rename(f.name, '-clean', 'pdf')) },
    { title: 'Removed', output: { kind: 'kv', rows: removed.length ? removed : [{ label: 'Result', value: 'This PDF had no metadata to remove' }] } },
  ] };
}

export async function runPdfCompress(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const P = await import('./_pdf');
  const named = PRESETS[ctx.opt.preset as string];
  const dpi = named ? named.dpi : Math.min(600, Math.max(36, Number(ctx.opt.dpi) || 120));
  const quality = named ? named.quality : Math.min(95, Math.max(10, Number(ctx.opt.quality) || 65));
  const settings: KvRow = { label: 'Settings', value: `${dpi} DPI, JPEG quality ${quality}${ctx.opt.grayscale ? ', grayscale' : ''}${ctx.opt.strip ? ', metadata removed' : ''}` };
  const result = (blob: Blob, engine: { value: string; hint?: string }, details: KvRow[], keep = false): Output => {
    const by: KvRow = { label: 'Compressed with', ...engine };
    const rows: KvRow[] = [...savingRows(f.size, blob.size), settings, by, ...details];
    if (blob.size >= f.size && !ctx.opt.strip && !ctx.opt.grayscale && !keep) {
      return { kind: 'kv', hero: true, rows: [{ label: 'Saved', value: '0%', hint: 'This PDF is already compact at this setting. Try a lower quality preset.' }, { label: 'Size', value: formatBytes(f.size) }, settings, by, ...details] };
    }
    return { kind: 'multi', parts: [{ title: 'PDF', output: { kind: 'files', files: [{ blob, filename: rename(f.name, '-compressed', 'pdf') }] } }, { title: 'Result', output: { kind: 'kv', hero: true, rows } }] };
  };
  if (ctx.opt.engine !== 'device') {
    const form = new FormData();
    form.append('file', f);
    form.append('preset', named ? String(ctx.opt.preset) : 'ebook');
    if (!named) { form.append('dpi', String(dpi)); form.append('quality', String(quality)); }
    form.append('grayscale', String(!!ctx.opt.grayscale)); form.append('strip_metadata', String(!!ctx.opt.strip));
    if (ctx.opt.linearize) form.append('linearize', 'true');
    try {
      const r = await backendCompress.post(ctx.api, form, ctx.signal);
      // Ghostscript rewrites the whole file, so the picture count from the pypdf pass does not describe its result.
      const pictures: KvRow[] = !/ghostscript|^none$|^$/.test(r.engine) && r.found !== null && r.recompressed !== null ? [{ label: 'Pictures re-encoded', value: `${r.recompressed} of ${r.found} found` }] : [];
      if (ctx.opt.linearize) pictures.push({ label: 'Fast web view', value: r.linearized ? 'Yes, the file is linearised' : 'No', hint: r.linearized ? undefined : 'This backend did not linearise the file. It is probably an older version; restart it to update.' });
      return result(r.blob, engineLabel(r.engine), pictures, !!r.linearized);
    } catch (e) {
      // A backend that is not running is the only failure worth hiding behind the device fallback.
      if ((e as Error)?.name === 'AbortError' || ctx.opt.engine === 'backend' || !/backend not connected|no backend/i.test((e as Error).message)) throw e;
    }
  }
  const bytes = await P.readBytes(f);
  let doc = await P.loadDoc(bytes);
  const sizes = await drawnSizes(bytes, ctx.signal).catch((e) => { if ((e as Error)?.name === 'AbortError') throw e; return null; });
  const { replaced, considered } = await recompressImages(doc, { dpi, quality, lossless: ctx.opt.lossless !== false, grayscale: !!ctx.opt.grayscale }, sizes, ctx.signal);
  if (ctx.opt.strip) await stripMetadata(doc, true);
  if (ctx.opt.rebuild) doc = await P.pick(doc, doc.getPageIndices());
  const out = await doc.save({ useObjectStreams: true });
  return result(P.toBlob(out), { value: 'This device' }, [{ label: 'Pictures re-encoded', value: `${replaced} of ${considered} candidates`,
    hint: sizes ? undefined : 'Picture sizes on the page could not be read, so each picture was treated as filling a page.' },
    ...(ctx.opt.linearize ? [{ label: 'Fast web view', value: 'No', hint: 'Linearising is done on the Devvy backend, which was not used for this file.' }] : [])]);
}

export async function runPdfCompressTarget(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const { LADDER, searchLadder, withGrayscale } = await import('./_bulk');
  const unit = ctx.opt.unit === 'kb' ? 'kb' : 'mb';
  const amount = Number(ctx.opt.target) || 0;
  const target = Math.round(amount * (unit === 'kb' ? 1024 : 1024 * 1024));
  if (target < 1024) throw new Idle('Enter the size the PDF must be under');
  const label = `${amount}${unit === 'kb' ? 'KB' : 'MB'}`;
  if (f.size <= target) return { kind: 'kv', hero: true, rows: [{ label: 'Already under the limit', value: formatBytes(f.size), hint: `The PDF is already smaller than ${label}; nothing was changed.` }] };
  const steps = ctx.opt.grayscale ? withGrayscale() : LADDER;
  let engine = ctx.opt.engine === 'device' ? 'device' : ctx.opt.engine === 'backend' ? 'backend' : 'auto';
  let device: { bytes: Uint8Array; sizes: DrawnSizes | null } | null = null;
  const attempt = async (i: number) => {
    const s = steps[i];
    if (engine !== 'device') {
      const form = new FormData();
      form.append('file', f); form.append('preset', 'ebook'); form.append('dpi', String(s.dpi)); form.append('quality', String(s.quality));
      form.append('grayscale', String(!!s.grayscale)); form.append('strip_metadata', String(!!ctx.opt.strip));
      try {
        const r = await backendCompress.post(ctx.api, form, ctx.signal);
        engine = 'backend';
        const blob = r.blob.size < f.size ? r.blob : f;
        return { size: blob.size, blob, by: engineLabel(r.engine) };
      } catch (e) {
        if ((e as Error)?.name === 'AbortError' || engine === 'backend' || !/backend not connected|no backend/i.test((e as Error).message)) throw e;
        engine = 'device';
      }
    }
    const P = await import('./_pdf');
    if (!device) { const bytes = await P.readBytes(f); device = { bytes, sizes: await drawnSizes(bytes, ctx.signal).catch((e) => { if ((e as Error)?.name === 'AbortError') throw e; return null; }) }; }
    const doc = await P.loadDoc(device.bytes);
    await recompressImages(doc, { dpi: s.dpi, quality: s.quality, lossless: true, grayscale: !!s.grayscale }, device.sizes, ctx.signal);
    if (ctx.opt.strip) await stripMetadata(doc, true);
    const blob = P.toBlob(await doc.save({ useObjectStreams: true }));
    return { size: blob.size, blob, by: { value: 'This device' } as { value: string; hint?: string } };
  };
  const r = await searchLadder(steps.length, target, attempt, ctx.signal);
  const s = steps[r.index];
  const rows: KvRow[] = [
    r.reached ? { label: 'Size', value: formatBytes(r.best.size), hint: `Under ${label}, from ${formatBytes(f.size)}` }
      : { label: 'Could not reach the limit', value: formatBytes(r.best.size), hint: `The smallest file found is still over ${label}. Allow grayscale, remove pages, or use Split by size in PDF Organise to cut it into parts under ${label}.` },
    { label: 'Setting used', value: `${s.dpi} DPI, JPEG quality ${s.quality}${s.grayscale ? ', grayscale' : ''}`, hint: r.index === 0 ? 'The gentlest setting was enough.' : undefined },
    { label: 'Tries', value: String(r.tries) },
    { label: 'Compressed with', ...r.best.by },
  ];
  if (r.best.size >= f.size) return { kind: 'kv', hero: true, rows: [{ label: 'Could not make it smaller', value: formatBytes(f.size), hint: 'No setting made this PDF smaller. It is probably mostly text, fonts or drawings rather than pictures. Split by size in PDF Organise can cut it into parts.' }, rows[3]] };
  return { kind: 'multi', parts: [
    { title: 'PDF', output: { kind: 'files', files: [{ blob: r.best.blob, filename: rename(f.name, r.reached ? `-under-${label}` : '-compressed', 'pdf') }] } },
    { title: 'Result', output: { kind: 'kv', hero: true, rows } },
  ] };
}

export async function runPdfProtectBulk(ctx: RunContext): Promise<Output> {
  const pdfs = manyFiles(ctx, 'files');
  const listFile = ctx.files.list?.[0];
  const pasted = (ctx.input.src ?? '').trim();
  if (!listFile && !pasted) throw new Idle('Add the list the passwords are made from');
  const tpl = String(ctx.opt.password ?? '').trim();
  if (!tpl) throw new Idle('Enter the password pattern, such as {pan|upper}');
  const { guessFileColumn, matchFiles, mask } = await import('./_bulk');
  const table = await readTable(listFile ?? pasted);
  if (!table.rows.length) throw new Error('The list has no rows below the header row.');
  const by = ctx.opt.by === 'order' ? 'order' : 'name';
  const column = by === 'name' ? String(ctx.opt.column ?? '').trim() || guessFileColumn(table.columns, table.rows) : undefined;
  if (by === 'name' && !column) throw new Error(`Say which column holds the file name or ID. Columns: ${table.columns.join(', ')}.`);
  if (column && !table.columns.some((c) => columnKey(c) === columnKey(column))) throw new Error(`There is no column named "${column}". Columns: ${table.columns.join(', ')}.`);
  // Passwords are made for every file before anything is sent, so a mistake in the pattern stops the run early.
  const plan = matchFiles(pdfs.map((p) => p.name), table.rows, { by, column: column ?? undefined }).map((m, i) => {
    if (!m.row) return { ...m, pdf: pdfs[i], password: '', why: m.why };
    const password = fillRow(tpl, m.row, m.index + 1);
    return { ...m, pdf: pdfs[i], password, why: password ? undefined : 'The password pattern gave an empty password for this row' };
  });
  const files: { blob: Blob; filename: string }[] = [];
  const report: (string | number)[][] = [];
  for (const p of plan) {
    ctx.signal.throwIfAborted();
    const rowLabel = p.row ? (column ? `${cell(p.row, column) ?? ''}` : `Row ${p.index + 1}`) : '';
    if (!p.row || !p.password) { report.push([p.file, rowLabel, '', p.why ?? '']); continue; }
    const form = new FormData();
    form.append('file', p.pdf); form.append('user_password', p.password); form.append('owner_password', String(ctx.opt.owner ?? '') || p.password);
    try {
      files.push({ blob: await ctx.api.blob('/studio/pdf/protect', form, ctx.signal), filename: p.file });
      report.push([p.file, rowLabel, ctx.opt.show ? p.password : mask(p.password), 'Protected']);
    } catch (e) {
      if ((e as Error)?.name === 'AbortError' || /backend not connected|no backend/i.test((e as Error).message)) throw e;
      report.push([p.file, rowLabel, '', (e as Error).message]);
    }
  }
  const failed = report.length - files.length;
  return { kind: 'multi', parts: [
    { title: `Protected (${files.length})`, output: files.length ? { kind: 'files', files } : { kind: 'kv', rows: [{ label: 'Protected', value: '0', hint: 'No file could be protected. See the Report tab.' }] } },
    { title: failed ? `Report (${failed} not protected)` : 'Report', output: { kind: 'table', filename: 'protect-report.csv', columns: ['File', column ? `Matched ${column}` : 'Matched row', 'Password', 'Result'], rows: report } },
  ] };
}
