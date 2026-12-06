import { defineTool, Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { oneFile, rename } from '~/tools/_shared/files';
import { formatBytes } from '~/lib/util';
import { BackendDown, type ApiClient } from '~/platform/api';
import { COMPRESS_PRESETS, drawnSize } from './_pages';

const pdf = { id: 'file', kind: 'file' as const, accept: '.pdf,application/pdf', label: 'PDF' };

export const PRESETS = COMPRESS_PRESETS;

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

export interface BackendCompressed { blob: Blob; engine: string; recompressed: number | null; found: number | null }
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
    return { blob: await res.blob(), engine: res.headers.get('X-Compression-Engine') ?? '', recompressed: count('X-Images-Recompressed'), found: count('X-Images-Found') };
  },
};
/** The "Compressed with" text for the engine name the backend reports in X-Compression-Engine. */
export function engineLabel(engine: string): { value: string; hint?: string } {
  switch (engine.trim().toLowerCase()) {
    case 'ghostscript': return { value: 'Devvy backend (Ghostscript)', hint: 'Ghostscript gave a smaller file than pypdf and Pillow, so its result was returned.' };
    case 'pypdf+pillow': return { value: 'Devvy backend (pypdf and Pillow)' };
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

export default defineTool({
  id: 'pdf-security', name: 'PDF Security and Size', category: 'pdf', icon: 'FileLock2',
  description: 'Password protect, unlock and restrict PDFs, strip metadata and make files smaller.',
  keywords: ['pdf', 'password', 'encrypt', 'decrypt', 'permissions', 'compress', 'privacy'],
  modes: [
    { id: 'pdf-protect', name: 'Protect', description: 'Require a password to open a PDF (AES-256).', keywords: ['encrypt', 'password', 'lock'], runsOn: 'backend',
      inputs: [pdf],
      options: [
        { id: 'user', label: 'Password to open', kind: 'text', placeholder: 'Required' },
        { id: 'owner', label: 'Owner password', kind: 'text', placeholder: 'Optional', help: 'A second password that also allows changing the protection. Defaults to the password above.' },
      ],
      help: {
        summary: 'Encrypts a PDF with AES-256 so that it cannot be opened without the password.',
        steps: [
          'Add the PDF and type the password people will need to open it.',
          'Optionally set a different owner password. It also opens the file and allows the protection to be changed later.',
          'Press Run and download the file ending in -protected.',
        ],
        notes: [
          'A forgotten password cannot be recovered. Keep a note of it, or keep the unprotected original.',
          'A PDF that is already protected is refused; use Change password instead.',
          'Very old PDF readers do not support AES-256 and cannot open the result.',
          'The PDF and the passwords you type are sent to your Devvy backend, which does the work. There is no on-device version: if the backend is not running, the tool stops with "Backend not connected".',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        if (!String(ctx.opt.user ?? '')) throw new Idle('Enter a password, then press Run');
        return post(ctx, 'protect', f, { user_password: ctx.opt.user, owner_password: ctx.opt.owner ?? '' }, '-protected');
      } },

    { id: 'pdf-unlock', name: 'Unlock', description: 'Remove the password and restrictions from a PDF you can open.', keywords: ['decrypt', 'remove password'], runsOn: 'backend',
      inputs: [pdf],
      options: [{ id: 'password', label: 'Current password', kind: 'text', placeholder: 'Leave empty if the PDF opens without one', help: 'PDFs that open freely but block printing or copying need no password here.' }],
      help: {
        summary: 'Removes the password and any limits on printing, copying or editing, giving an ordinary PDF. You must be able to open the file: this does not find out unknown passwords.',
        steps: [
          'Add the PDF.',
          'Type the current password if one is needed to open it. Leave the box empty for a PDF that opens freely but blocks printing or copying.',
          'Press Run and download the file ending in -unlocked.',
        ],
        notes: [
          'Unlock only documents you have the right to use without restrictions.',
          'The PDF and the passwords you type are sent to your Devvy backend, which does the work. There is no on-device version: if the backend is not running, the tool stops with "Backend not connected".',
        ],
      },
      run: async (ctx) => post(ctx, 'unlock', oneFile(ctx), { password: ctx.opt.password ?? '' }, '-unlocked') },

    { id: 'pdf-restrict', name: 'Restrict', description: 'Let anyone open the PDF but limit printing, copying and editing.', keywords: ['permissions', 'no print', 'no copy'], runsOn: 'backend',
      inputs: [pdf],
      options: [
        { id: 'owner', label: 'Owner password', kind: 'text', placeholder: 'Required', help: 'Needed later to lift the restrictions.' },
        { id: 'print', label: 'Allow printing', kind: 'toggle', default: true },
        { id: 'copy', label: 'Allow copying text and images', kind: 'toggle', default: false },
        { id: 'modify', label: 'Allow editing the content', kind: 'toggle', default: false },
        { id: 'annotate', label: 'Allow comments and annotations', kind: 'toggle', default: false },
        { id: 'forms', label: 'Allow filling in forms', kind: 'toggle', default: true },
        { id: 'assemble', label: 'Allow inserting, deleting and rotating pages', kind: 'toggle', default: false },
        { id: 'user', label: 'Password to open', kind: 'text', placeholder: 'Optional', help: 'Leave empty so anyone can open the PDF.' },
        { id: 'password', label: 'Current password', kind: 'text', placeholder: 'Only if the PDF is already protected' },
      ],
      help: {
        summary: 'Lets anyone open the PDF but switches off chosen actions such as printing, copying text or editing. The owner password is needed to lift the limits later.',
        steps: [
          'Add the PDF and type an owner password.',
          'Turn on the actions you want to allow and turn off the rest.',
          'Optionally add a password to open, and give the current password if the PDF is already protected.',
          'Press Run and download the file ending in -restricted.',
        ],
        notes: [
          'Restrictions are honoured by well-behaved PDF readers but are not strong protection. Anyone who can open the file can still retype or photograph it, and some software ignores the limits.',
          'Screen readers keep access to the text even when copying is turned off.',
          'If you set a password to open, it must differ from the owner password.',
          'The file is encrypted with AES-256.',
          'A forgotten password cannot be recovered. Keep a note of it, or keep the unprotected original.',
          'The PDF and the passwords you type are sent to your Devvy backend, which does the work. There is no on-device version: if the backend is not running, the tool stops with "Backend not connected".',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        if (!String(ctx.opt.owner ?? '')) throw new Idle('Enter an owner password, then press Run');
        return post(ctx, 'restrict', f, { owner_password: ctx.opt.owner, user_password: ctx.opt.user ?? '', password: ctx.opt.password ?? '', allow_print: !!ctx.opt.print, allow_copy: !!ctx.opt.copy,
          allow_modify: !!ctx.opt.modify, allow_annotate: !!ctx.opt.annotate, allow_forms: !!ctx.opt.forms, allow_assemble: !!ctx.opt.assemble }, '-restricted');
      } },

    { id: 'pdf-change-password', name: 'Change password', description: 'Replace the password of a protected PDF.', runsOn: 'backend',
      inputs: [pdf],
      options: [
        { id: 'old', label: 'Current password', kind: 'text' },
        { id: 'next', label: 'New password', kind: 'text', placeholder: 'Required' },
        { id: 'owner', label: 'New owner password', kind: 'text', placeholder: 'Optional', help: 'Defaults to the new password.' },
      ],
      help: {
        summary: 'Replaces the password of a protected PDF with a new one.',
        notes: [
          'You need the current password.',
          'Limits on printing, copying or editing in the old file are not carried over: anyone with the new password can use the file fully. Run Restrict afterwards if you need them.',
          'A forgotten password cannot be recovered. Keep a note of it, or keep the unprotected original.',
          'The PDF and the passwords you type are sent to your Devvy backend, which does the work. There is no on-device version: if the backend is not running, the tool stops with "Backend not connected".',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        if (!String(ctx.opt.next ?? '')) throw new Idle('Enter the new password, then press Run');
        return post(ctx, 'change-password', f, { old_password: ctx.opt.old ?? '', new_password: ctx.opt.next, new_owner_password: ctx.opt.owner ?? '' }, '-new-password');
      } },

    { id: 'pdf-remove-metadata', name: 'Remove metadata', description: 'Strip the title, author, software names, dates and hidden XMP data.', keywords: ['privacy', 'clean', 'strip', 'exif', 'xmp'],
      inputs: [pdf],
      options: [{ id: 'deep', label: 'Also remove editing-app private data and page thumbnails', kind: 'toggle', default: true, help: 'Design and office apps can store their own working data and small page previews in a PDF. Neither is needed to view or print it.' }],
      help: {
        summary: 'Removes the information a PDF carries about itself: title, author, the software that made it, creation and change dates, and XMP metadata (a hidden block of descriptive data). Use it before sharing a file publicly.',
        notes: [
          'The Removed tab lists what was found and taken out.',
          'This does not touch what is on the pages. Names in the text, comments, attachments and data inside embedded photos all stay. To remove visible content, use Redact in PDF Studio.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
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
      } },

    { id: 'pdf-compress', name: 'Compress', usesBackendWhenAvailable: true, keywords: ['reduce size', 'shrink', 'optimize', 'smaller', 'downsample', 'screen', 'ebook', 'print'],
      description: 'Make a PDF smaller: pictures are downsampled to the chosen resolution and re-encoded, page content is repacked and unused data removed. '
        + 'The Devvy backend handles every image type and removes duplicates; this device handles JPEG and plain lossless images.',
      inputs: [pdf],
      options: [
        { id: 'preset', label: 'Quality', kind: 'select', default: 'ebook', choices: [...Object.entries(PRESETS).map(([value, p]) => ({ value, label: p.label })), { value: 'custom', label: 'Custom' }],
          help: 'The resolution is what a picture keeps at the size it is shown on the page. Pictures already below it are not enlarged.' },
        { id: 'dpi', label: 'Picture resolution', kind: 'number', default: 120, min: 36, max: 600, step: 10, unit: 'DPI', showIf: (o) => o.preset === 'custom' },
        { id: 'quality', label: 'JPEG quality', kind: 'range', default: 65, min: 10, max: 95, unit: '%', help: 'Lower gives a smaller file with more visible blur and blockiness in pictures.', showIf: (o) => o.preset === 'custom' },
        { id: 'grayscale', label: 'Convert pictures to grayscale', kind: 'toggle', default: false, help: 'Removes colour from the pictures for a further saving. Coloured text and drawings are not changed.' },
        { id: 'strip', label: 'Remove metadata (title, author, XMP, thumbnails)', kind: 'toggle', default: false },
        { id: 'engine', label: 'Compress with', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Best available' }, { value: 'backend', label: 'Devvy backend' }, { value: 'device', label: 'This device only' }],
          help: 'Best available uses the backend when it is running and this device otherwise. The file never leaves your machine unless your backend is hosted elsewhere.' },
        { id: 'lossless', label: 'Also convert lossless pictures to JPEG', kind: 'toggle', default: true, help: 'Big savings for scans and photos. Turn off to keep screenshots and line art pixel-exact.', showIf: (o) => o.engine === 'device' },
        { id: 'rebuild', label: 'Drop unused data (also drops bookmarks and form fields)', kind: 'toggle', default: false, showIf: (o) => o.engine === 'device' },
      ],
      help: {
        summary: 'Makes a PDF smaller, mostly by reducing its pictures: each one is scaled down to the chosen resolution for the size it is shown at, and saved again as JPEG. Use it to get a file under an email or upload limit.',
        steps: [
          'Pick a quality: Screen for the smallest file, Ebook for a balance, Print to keep pictures sharp on paper.',
          'Leave Compress with on Best available, or choose where the work is done.',
          'Compare Before and After in the Result tab, then download the file ending in -compressed.',
        ],
        notes: [
          'DPI (dots per inch) here is how many picture pixels are kept per inch of page. Pictures already below the target are left alone.',
          'This is lossy: picture detail that is removed cannot be brought back, so keep the original. Text and line drawings stay sharp at every setting.',
          'On the backend: every image type is handled, including pictures with transparency; page content is repacked; duplicate and unused data is removed. If Ghostscript is installed there and you use a plain preset (no custom values, grayscale or metadata removal), it is tried as well and the smaller result is returned. This usually gives the smallest file. The PDF is uploaded to the backend. The Result tab names the engine that produced the file you got: "Devvy backend (pypdf and Pillow)" or "Devvy backend (Ghostscript)".',
          'On this device: only ordinary JPEG pictures and plainly stored lossless pictures are re-encoded. One-bit scans, CMYK JPEGs, colour-keyed and very small pictures are left as they are, and duplicates are not merged, so the saving is usually smaller. Each picture is decoded and re-encoded in the browser, which can be slow on large scans. Bookmarks and form fields are kept unless you turn on Drop unused data.',
          'When the backend is offline: Best available switches to this device without asking, and the Result tab shows "Compressed with: This device". Choosing Devvy backend stops with "Backend not connected". The two device-only options can be changed only while This device only is selected; in the automatic fallback their current values apply (by default lossless pictures are converted and unused data is kept).',
          'If the result would not be smaller, no file is made and the result says the PDF is already compact.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const P = await import('./_pdf');
        const named = PRESETS[ctx.opt.preset as string];
        const dpi = named ? named.dpi : Math.min(600, Math.max(36, Number(ctx.opt.dpi) || 120));
        const quality = named ? named.quality : Math.min(95, Math.max(10, Number(ctx.opt.quality) || 65));
        const settings: KvRow = { label: 'Settings', value: `${dpi} DPI, JPEG quality ${quality}${ctx.opt.grayscale ? ', grayscale' : ''}${ctx.opt.strip ? ', metadata removed' : ''}` };
        const result = (blob: Blob, engine: { value: string; hint?: string }, details: KvRow[]): Output => {
          const by: KvRow = { label: 'Compressed with', ...engine };
          const rows: KvRow[] = [...savingRows(f.size, blob.size), settings, by, ...details];
          if (blob.size >= f.size && !ctx.opt.strip && !ctx.opt.grayscale) {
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
          try {
            const r = await backendCompress.post(ctx.api, form, ctx.signal);
            // Ghostscript rewrites the whole file, so the picture count from the pypdf pass does not describe its result.
            const pictures: KvRow[] = r.engine === 'pypdf+pillow' && r.found !== null && r.recompressed !== null ? [{ label: 'Pictures re-encoded', value: `${r.recompressed} of ${r.found} found` }] : [];
            return result(r.blob, engineLabel(r.engine), pictures);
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
          hint: sizes ? undefined : 'Picture sizes on the page could not be read, so each picture was treated as filling a page.' }]);
      } },
  ],
});
