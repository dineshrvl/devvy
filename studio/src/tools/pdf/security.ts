import { defineTool, Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { manyFiles, oneFile, rename } from '~/tools/_shared/files';
import { cell, columnKey, fillRow, FILTER_HELP, readTable } from '~/tools/_shared/rows';
import { formatBytes } from '~/lib/util';
import { BackendDown, type ApiClient } from '~/platform/api';
import { COMPRESS_PRESETS, drawnSize, MM, parsePageSpec } from './_pages';
import { pdfBackend, type PageRect, type SignatureCheck } from './_backend';
import { buildQueries, describeOutcome, findText, PATTERNS, pdfjsRasteriser, redactDocument, type Engine } from './_redact';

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

export default defineTool({
  id: 'pdf-security', name: 'PDF Security and Size', category: 'pdf', icon: 'FileLock2',
  description: 'Password protect (one file or a batch, each with its own password), unlock and restrict PDFs, sign them with a certificate and check signatures, search and redact text, strip metadata and make files smaller, down to a size you choose.',
  keywords: ['pdf', 'password', 'encrypt', 'decrypt', 'permissions', 'compress', 'privacy', 'signature', 'certificate', 'redact'],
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
      run: async (ctx) => {
        const f = oneFile(ctx), password = String(ctx.opt.password ?? '');
        // A wrong password is an expected outcome: check it here so it never shows up as a failed request.
        const check = await (await import('./_pdfjs')).passwordCheck(f, password);
        if (check === 'wrong') throw new Error('That password is not correct.');
        if (check === 'needed') throw new Error('This PDF is password protected. Enter its current password.');
        return post(ctx, 'unlock', f, { password }, '-unlocked');
      } },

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

    { id: 'pdf-sign-certificate', name: 'Sign with certificate', runsOn: 'backend', keywords: ['digital signature', 'p12', 'pfx', 'pkcs12', 'pades', 'certificate', 'timestamp', 'sign pdf'],
      description: 'Add a certificate signature (PAdES) to a PDF with a .p12 or .pfx certificate. It proves the file has not changed since it was signed.',
      inputs: [pdf, { id: 'cert', kind: 'file', accept: '.p12,.pfx,application/x-pkcs12', label: 'Certificate (.p12 or .pfx)' }],
      options: [
        { id: 'password', label: 'Certificate password', kind: 'text', placeholder: 'The password of the .p12 or .pfx file', help: 'Sent to your Devvy backend with the certificate for this one signing. Neither is stored or written to any log.' },
        { id: 'name', label: 'Name to show', kind: 'text', placeholder: 'Optional. Defaults to the name in the certificate' },
        { id: 'reason', label: 'Reason', kind: 'text', placeholder: 'Optional, for example Approved' },
        { id: 'location', label: 'Location', kind: 'text', placeholder: 'Optional, for example Pune' },
        { id: 'tsa', label: 'Timestamp server', kind: 'text', placeholder: 'Optional, https://...', help: 'The address of an RFC 3161 timestamp server, often given by whoever issued your certificate. With one, the signature also proves when it was made, from the server\'s clock instead of this computer\'s. The server receives a fingerprint of the signature, not the document.' },
        { id: 'visible', label: 'Show a signature box on a page', kind: 'toggle', default: false, help: 'Without it the signature is invisible on the pages and shows only in the reader\'s signature panel. To place the box by dragging, use Certificate in PDF Studio.' },
        { id: 'page', label: 'Page', kind: 'number', default: 1, min: 1, showIf: (o) => !!o.visible },
        { id: 'x', label: 'From the left edge', kind: 'number', default: 20, min: 0, unit: 'mm', showIf: (o) => !!o.visible },
        { id: 'y', label: 'From the top edge', kind: 'number', default: 20, min: 0, unit: 'mm', showIf: (o) => !!o.visible },
        { id: 'w', label: 'Width', kind: 'number', default: 70, min: 8, unit: 'mm', showIf: (o) => !!o.visible },
        { id: 'h', label: 'Height', kind: 'number', default: 25, min: 4, unit: 'mm', showIf: (o) => !!o.visible },
        { id: 'pdfPassword', label: 'PDF password', kind: 'text', placeholder: 'Only if the PDF is protected' },
      ],
      help: {
        summary: 'Signs a PDF with a digital certificate. Unlike a drawn signature, this is a cryptographic seal: any PDF reader can check that the file has not been changed since signing and see which certificate signed it. The signature follows the PAdES standard used for electronic signatures in the EU and elsewhere.',
        steps: [
          'Add the PDF and your certificate file (.p12 or .pfx, also called PKCS#12), and type the certificate\'s password.',
          'Optionally add a name, reason and location, and the address of a timestamp server.',
          'For a signature that shows on a page, turn on the signature box and give its page, position and size. To place it by dragging, open the PDF in PDF Studio and choose Certificate.',
          'Press Run and download the file ending in -signed. Check it with Verify signatures.',
        ],
        notes: [
          'The PDF, the certificate file and its password are sent to your Devvy backend, which signs the file with pyHanko. They are held in memory for that one request, are not written to disk, kept or logged. There is no on-device version: without the backend the tool stops with "Backend not connected".',
          'Whether other people\'s readers show the signer as trusted depends on the certificate. One issued by a recognised certificate authority is trusted; a self-signed or test certificate shows as "validity unknown" or "not verified", because anyone can make one. The Result tab says which kind yours is.',
          'No certificate? Create a test certificate makes a self-signed one for trying this out. It is not trusted by others.',
          'The signature is added to the end of the file without rewriting it, so signatures already on the PDF stay valid. Sign last: editing the file afterwards, other than adding more signatures or filling form fields, makes the signature show as invalid.',
          'Without a timestamp server the level is PAdES B-B and the time comes from the backend\'s own clock. With one it is PAdES B-T. Long-term validation data (B-LT, B-LTA) is not added.',
          'On a page that is stored rotated, the signature box is placed where you ask but its text follows the page\'s own direction.',
        ],
      },
      run: async (ctx) => {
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
      } },

    { id: 'pdf-verify-signatures', name: 'Verify signatures', runsOn: 'backend', keywords: ['check signature', 'validate', 'digital signature', 'signed pdf', 'certificate', 'tampered', 'integrity'],
      description: 'Check the certificate signatures in a PDF: who signed, when, whether the document was changed afterwards, and whether the signer is trusted.',
      inputs: [pdf, { id: 'roots', kind: 'file', accept: '.pem,.crt,.cer,.der', multiple: true, label: 'Trusted root certificates (optional)', hint: 'PEM or DER files of certificate authorities you trust' }],
      options: [
        { id: 'system', label: 'Also trust this computer\'s certificate store', kind: 'toggle', default: true, help: 'The certificate authorities trusted by the operating system where the Devvy backend runs. Turn off to trust only the root certificates you add here.' },
        { id: 'password', label: 'PDF password', kind: 'text', placeholder: 'Only if the PDF is protected' },
      ],
      help: {
        summary: 'Reads every certificate signature in a PDF and reports, for each one, who signed it, when, whether the document was changed after signing, and whether the signer\'s identity can be trusted.',
        steps: [
          'Add the signed PDF and press Run.',
          'Read the Summary tab first, then the tab for each signature.',
          'To check a signer that your computer does not already trust, add the root certificate of their certificate authority and run again.',
        ],
        notes: [
          'Integrity and trust are separate. Integrity: the signed content has not been altered. Trust: the certificate chains to a root you trust, so the name in it means something. A signature can be intact and still untrusted.',
          'Trust is not established without a trusted root. A self-signed or test certificate always shows "Trust is not established": it proves the file is unchanged since signing, but not who signed it, because anyone can make such a certificate.',
          'Changes after signing are reported in three grades: none; changes that signing allows (filling form fields, adding further signatures or timestamps); and changes that it does not allow, which are shown as a problem. If the signed bytes themselves were altered the signature is reported as broken.',
          'The signing time is proof only when it comes from a timestamp server. Otherwise it is whatever the signer\'s computer clock said.',
          'Revocation is not checked: the check works offline and does not ask the issuer whether a certificate has been withdrawn since.',
          'A drawn or typed signature placed as a picture is not a certificate signature and is not listed here.',
          'The PDF is sent to your Devvy backend, which checks it with pyHanko. There is no on-device version.',
        ],
      },
      run: async (ctx) => {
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
      } },

    { id: 'pdf-test-certificate', name: 'Create a test certificate', runsOn: 'backend', keywords: ['self-signed', 'p12', 'pfx', 'pkcs12', 'make certificate', 'try signing'],
      description: 'Make a self-signed certificate (.p12) for trying out certificate signing. It is not trusted by other people.',
      options: [
        { id: 'name', label: 'Name in the certificate', kind: 'text', default: 'Test Signer' },
        { id: 'password', label: 'Password for the certificate file', kind: 'text', placeholder: 'At least 4 characters', help: 'You will need it each time you sign with this certificate.' },
        { id: 'days', label: 'Valid for', kind: 'number', default: 365, min: 1, max: 3650, unit: 'days' },
      ],
      help: {
        summary: 'Makes a self-signed certificate and private key in one password-protected .p12 file, so you can try Sign with certificate without buying a certificate.',
        steps: ['Type a name and a password.', 'Press Run and download test-certificate.p12.', 'Use the file and the password in Sign with certificate, or with Certificate in PDF Studio.'],
        notes: [
          'Not trusted by others. Anyone can make a certificate like this with any name in it, so a PDF reader will show signatures made with it as "validity unknown" or "signer not verified". It still proves that the file has not changed since it was signed.',
          'For signatures that other people\'s software accepts, get a certificate from a recognised certificate authority or your organisation.',
          'The certificate is made on your Devvy backend (RSA 2048-bit, SHA-256) and returned as a file. Nothing is kept there: if you lose the file or its password, make a new one.',
        ],
      },
      run: async (ctx) => {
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
      } },

    { id: 'pdf-search-redact', name: 'Search and redact', usesBackendWhenAvailable: true, keywords: ['find and redact', 'remove text', 'black out', 'emails', 'phone numbers', 'card numbers', 'pattern', 'regex', 'true redaction', 'sanitize'],
      description: 'Find every occurrence of words, phrases or patterns such as email addresses, phone numbers and card numbers, review the list, then remove them from the PDF. '
        + 'The Devvy backend takes the text out of the file and keeps the rest of the page as real text; this device alone turns each affected page into a picture.',
      inputs: [pdf],
      options: [
        { id: 'terms', label: 'Words or phrases, one per line', kind: 'text', multiline: true, placeholder: 'Jane Doe\nProject Falcon' },
        { id: 'email', label: 'Email addresses', kind: 'toggle', default: false },
        { id: 'phone', label: 'Phone numbers', kind: 'toggle', default: false, help: PATTERNS.phone.hint + '. Other long numbers written with spaces or dashes can match too, so review the list.' },
        { id: 'card', label: 'Card numbers', kind: 'toggle', default: false, help: PATTERNS.card.hint + '.' },
        { id: 'ssn', label: 'US social security numbers', kind: 'toggle', default: false },
        { id: 'iban', label: 'IBAN account numbers', kind: 'toggle', default: false },
        { id: 'date', label: 'Dates written in digits', kind: 'toggle', default: false, help: PATTERNS.date.hint + '.' },
        { id: 'regex', label: 'Pattern (regular expression)', kind: 'text', placeholder: 'INV-\\d{6}', help: 'For anything with a fixed shape, such as invoice or case numbers.' },
        { id: 'case', label: 'Match capitals exactly', kind: 'toggle', default: false },
        { id: 'whole', label: 'Whole words only', kind: 'toggle', default: false, help: 'So that "art" does not match inside "party".' },
        { id: 'pages', label: 'Pages', kind: 'text', placeholder: 'All pages', help: 'Leave empty for every page, or list pages such as 1-3, 7, 10-.' },
        { id: 'apply', label: 'Apply the redactions', kind: 'toggle', default: false, help: 'Off: only list what was found, so that you can review it. On: make the redacted PDF.' },
        { id: 'engine', label: 'Method', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Remove text (backend), else picture' }, { value: 'backend', label: 'Remove text: Devvy backend only' }, { value: 'device', label: 'Page becomes a picture: this device' }],
          help: 'Remove text takes the covered letters out of the file and leaves the rest of the page selectable. Page becomes a picture replaces each affected page with an image of itself, which also removes the content but loses the selectable text of that page.' },
        { id: 'strip', label: 'Also remove metadata (title, author, XMP)', kind: 'toggle', default: false },
        { id: 'layers', label: 'Also remove hidden layers', kind: 'toggle', default: false, help: 'Deletes the content of layers that are switched off, which a reader could switch back on. Needs the Devvy backend.' },
      ],
      help: {
        summary: 'Finds text throughout a PDF and removes it for good. First it lists every match so that you can review them; when you turn on Apply, each match is covered with a black box and the text underneath is removed from the file itself, not just hidden.',
        steps: [
          'Add the PDF. Type the words or phrases to remove, one per line, and turn on any ready-made patterns.',
          'Read the Matches tab: page, what was found and where. Adjust the search until the list is what you want removed.',
          'Turn on Apply the redactions and download the file ending in -redacted.',
          'Open the result and search it for the words, to see for yourself that they are gone.',
        ],
        notes: [
          'With the Devvy backend (pikepdf and qpdf): the PDF is uploaded to it. Under each box the letters are deleted from the page content, pictures are cropped so the covered part is painted over, vector shapes wholly inside are deleted, and links, comments and form fields are removed. The rest of the page stays real text that can be selected and searched. After editing, the page is read back as a text extractor would read it; if any covered letter is still found, the page is not trusted and is turned into a picture instead.',
          'A page the backend cannot edit safely is replaced with a 200 DPI picture of itself with the boxes painted in, and the Result tab names the page and the reason. This happens for text in legacy Asian or vertical encodings, fonts without size information, pictures stored as stencils or in formats that cannot be rewritten (such as JBIG2 or JPEG 2000 with unusual colour), and damaged page content.',
          'Without the backend: Best available falls back to this device, which cannot edit page content. Every page with a match is replaced with a picture, so its covered content is gone but so is its selectable text. The search on this device estimates where a match sits from the width of its line, so the boxes are made slightly larger.',
          'When any page is replaced with a picture the file is rebuilt, and bookmarks, fillable form fields and attachments are not kept. When the backend edits every page, they are kept.',
          'What the search can miss: text inside pictures and scans (run OCR first, or draw boxes by hand in PDF Studio), text that the PDF stores in an order different from how it reads, and words broken by a hyphen at a line end. Phrases are matched across a line break. Always review the list.',
          'Card numbers are listed only when their check digit is valid, which filters out most other long numbers. Phone numbers are 7 to 15 digits with common separators and will also match other numbers of that shape.',
          'Not searched: bookmarks, attachments, form field names and the file name. Remove metadata clears the title, author and XMP block. A certificate signature on the file stops being valid once the file is changed.',
          'To choose areas by eye, or to drop individual matches before applying, use Redact in PDF Studio: Mark matches there makes each match a box you can delete.',
        ],
      },
      run: async (ctx) => {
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
      } },

    { id: 'pdf-remove-metadata', name: 'Remove metadata', description: 'Strip the title, author, software names, dates and hidden XMP data.', keywords: ['privacy', 'clean', 'strip', 'exif', 'xmp'],
      inputs: [pdf],
      options: [{ id: 'deep', label: 'Also remove editing-app private data and page thumbnails', kind: 'toggle', default: true, help: 'Design and office apps can store their own working data and small page previews in a PDF. Neither is needed to view or print it.' }],
      help: {
        summary: 'Removes the information a PDF carries about itself: title, author, the software that made it, creation and change dates, and XMP metadata (a hidden block of descriptive data). Use it before sharing a file publicly.',
        notes: [
          'The Removed tab lists what was found and taken out.',
          'This does not touch what is on the pages. Names in the text, comments, attachments and data inside embedded photos all stay. To remove visible content, use Search and redact, or Redact in PDF Studio.',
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

    { id: 'pdf-compress', name: 'Compress', usesBackendWhenAvailable: true, keywords: ['reduce size', 'shrink', 'optimize', 'smaller', 'downsample', 'screen', 'ebook', 'print', 'linearize', 'fast web view', 'pdf/a', 'pdfa', 'archive'],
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
        { id: 'linearize', label: 'Fast web view (linearise)', kind: 'toggle', default: false, help: 'Arranges the file so a browser can show the first page before the whole file has downloaded. Useful for PDFs served from a website. Done on the Devvy backend only; it adds a little to the size.' },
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
          'On the backend: every image type is handled, including pictures with transparency; page content is repacked; duplicate and unused data is removed. Then qpdf packs the file: objects go into compressed object streams, Flate data is squeezed at the highest level, and fonts and pictures that no page uses are dropped. The PDF is uploaded to the backend. The Result tab names the engines that produced the file you got, for example "Devvy backend (pypdf, Pillow and qpdf)".',
          'Fast web view (linearise) reorders the file so that the first page can be shown while the rest is still downloading. It needs the backend and makes the file slightly larger; turn it on for PDFs that are opened from a website.',
          'Ghostscript is not part of Devvy (its licence, AGPL, does not allow it to be shipped with this app). If you have installed it yourself where the backend runs, a plain preset also tries it and the smaller result is returned.',
          'PDF/A conversion is not offered. PDF/A is the archival form of PDF: fonts embedded, colours tied to a colour profile, no encryption or scripts. Converting an existing file to it reliably means re-rendering fonts and colours, which needs Ghostscript or a commercial engine, and Devvy includes neither. A file that is already PDF/A keeps its PDF/A marker through compression only when its pictures are left untouched.',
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
      } },

    { id: 'pdf-compress-target', name: 'Compress to a size', usesBackendWhenAvailable: true, live: false,
      description: 'Make a PDF smaller than a size you choose, such as under 1 MB or 200 KB for an upload portal: stronger settings are tried until the file fits, keeping the best quality that does.',
      keywords: ['compress pdf to 1mb', 'compress pdf to 100kb', 'compress pdf to 200kb', 'compress pdf to 2mb', 'compress pdf under', 'reduce pdf size to', 'target size', 'portal upload', 'kb', 'mb'],
      inputs: [pdf],
      options: [
        { id: 'target', label: 'Make it smaller than', kind: 'number', default: 1, min: 0.01, step: 0.1 },
        { id: 'unit', label: 'Unit', kind: 'select', default: 'mb', choices: [{ value: 'mb', label: 'MB' }, { value: 'kb', label: 'KB' }] },
        { id: 'grayscale', label: 'Allow grayscale pictures if needed', kind: 'toggle', default: false, help: 'When colour pictures at the lowest quality are still too big, try them in grayscale too.' },
        { id: 'strip', label: 'Remove metadata (title, author, XMP, thumbnails)', kind: 'toggle', default: true },
        { id: 'engine', label: 'Compress with', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Best available' }, { value: 'backend', label: 'Devvy backend' }, { value: 'device', label: 'This device only' }],
          help: 'Best available uses the backend when it is running and this device otherwise.' },
      ],
      help: {
        summary: 'Shrinks a PDF to fit under a size limit, such as the 1 MB, 500 KB or 200 KB that government, exam, visa and job portals ask for. It tries picture settings from gentle to strong and gives you the best-looking file that fits.',
        steps: ['Add the PDF.', 'Enter the limit, such as 1 MB or 200 KB.', 'Press Run. The Result tab shows the size reached, the setting used and how many tries it took. Download the file ending in -under-1MB (or your limit).'],
        notes: [
          'It reuses Compress: each try scales pictures down to a resolution (150 DPI down to 40 DPI) and saves them as JPEG at a lower quality. A binary search over the steps finds the gentlest one that fits in a few tries.',
          'Only pictures can be squeezed this way. A PDF that is mostly text, fonts or vector drawings may not get much smaller; if the limit cannot be reached you still get the smallest file found, with a note. Split by size in PDF Organise can then cut it into parts under the limit.',
          'MB and KB are counted as portals and Windows count them: 1 KB is 1,024 bytes and 1 MB is 1,024 KB.',
          'On the Devvy backend every picture type is handled; on this device only JPEG and plain lossless pictures are re-encoded, so the backend usually gets further. The Result tab names the engine.',
          'Password-protected PDFs must be unlocked first.',
        ],
      },
      run: async (ctx) => {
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
      } },

    { id: 'pdf-protect-bulk', name: 'Protect each file from a list', runsOn: 'backend',
      description: 'Password-protect many PDFs at once, each with its own password made from a row of a CSV or Excel list, such as the employee PAN or date of birth (AES-256).',
      keywords: ['password protect multiple pdf', 'bulk pdf password', 'different password for each pdf', 'payslip password', 'pan password', 'date of birth password', 'ddmmyyyy', 'batch encrypt pdf', 'aes-256', 'form 16 password'],
      inputs: [
        { id: 'files', kind: 'file', accept: '.pdf,application/pdf', multiple: true, label: 'PDFs', hint: 'For example the files from Split by text' },
        { id: 'list', kind: 'file', accept: '.csv,.tsv,.txt,.xlsx,.xlsm,.xls,.ods,.json', label: 'List (CSV, Excel or JSON)', hint: 'One row per file, with the values the passwords are made from' },
        { id: 'src', kind: 'code', language: 'csv', label: 'Or paste the list as CSV', sample: 'file,employee_id,name,pan,dob\n1001.pdf,1001,Asha Rao,ABCPR1234K,1990-03-12\n1002.pdf,1002,Vikram Shah,BCDPS2345L,14/07/1988' },
      ],
      options: [
        { id: 'by', label: 'Match files to rows', kind: 'select', default: 'name', choices: [{ value: 'name', label: 'By a column holding the file name or ID' }, { value: 'order', label: 'In order (first file, first row)' }] },
        { id: 'column', label: 'Column with the file name or ID', kind: 'text', default: '', placeholder: 'file  (empty: found for you)', showIf: (o) => o.by !== 'order',
          help: 'A value may be the whole file name (1001.pdf or 1001) or a word in it: 1001 finds payslip-1001-march.pdf.' },
        { id: 'password', label: 'Password', kind: 'text', default: '', placeholder: '{pan|upper}', help: `Columns in curly braces, with filters: {dob|date:DDMMYYYY}, {name|upper|first:4}{dob|date:DDMM}. ${FILTER_HELP}` },
        { id: 'owner', label: 'Owner password', kind: 'text', secret: true, placeholder: 'Optional, the same for every file', help: 'A second password that also opens the files and allows the protection to be changed. Each file\'s own password is used when empty. Not saved with the tab.' },
        { id: 'show', label: 'Show the passwords in the report', kind: 'toggle', default: false, help: 'Off: each password is shown as its first and last character, so you can check it was made without it being on screen.' },
      ],
      help: {
        summary: 'Locks a batch of PDFs, such as payslips or Form 16 certificates, so that each one opens only with its own password, made from that person\'s row in a list: their PAN, date of birth, employee ID or a mix. Encryption is AES-256.',
        steps: [
          'Add the PDFs and the list (CSV, Excel or JSON), or paste the list. Press Sample to see one.',
          'Choose how files are matched to rows: by a column holding the file name or an ID that appears in it, or simply in order.',
          'Write the password pattern, such as {pan|upper} or {dob|date:DDMMYYYY}, or {name|upper|first:4}{dob|date:DDMM} for the common "first four letters of the name and day and month of birth".',
          'Press Run. Check the Report tab, then download all files as a ZIP. Each file keeps its name.',
        ],
        example: { input: 'File 1001.pdf, row: file=1001.pdf, dob=1990-03-12. Password: {dob|date:DDMMYYYY}', output: '1001.pdf, which opens with 12031990' },
        notes: [
          'Dates are read from 1990-03-12, 12/03/1990, 12-03-1990, 12.03.1990, 12 Mar 1990 and Excel dates. Dates with slashes or dashes are read day first; a date such as 03/25/1990, which cannot be day first, is read month first.',
          'A file that matches no row, or more than one, is not protected and is listed in the Report with the reason. A row that makes an empty password is refused.',
          'Files that are already password protected are refused; unlock them first.',
          'pdf-lib, which does the other PDF work on this device, cannot encrypt. The PDFs, the list values used and the passwords are sent to your Devvy backend, which encrypts each file with pypdf (AES-256) and keeps nothing. If the backend is not running, the tool stops with "Backend not connected".',
          'Very old PDF readers do not support AES-256. A forgotten password cannot be recovered, so keep the list.',
        ],
      },
      run: async (ctx) => {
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
      } },
  ],
});
