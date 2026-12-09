/**
 * Certificate generator logic: a background (a picture or the first page of a PDF), text fields placed on it and
 * filled from each row of a list, one PDF per row plus one PDF with every row, packed in a ZIP. No UI here.
 */
import type { PDFDocument, PDFFont } from 'pdf-lib';
import { fillRow, safeFileName, uniqueNames, type Row } from '~/tools/_shared/rows';

export type Align = 'left' | 'center' | 'right';
export interface CertField {
  id: string;
  /** Text with {column} placeholders, as in the other list tools. */
  text: string;
  /** Position of the anchor (left, centre or right of the baseline) as fractions of the page, from the top left. */
  x: number; y: number;
  /** Font size in points. */
  size: number;
  color: string;
  font: string;
  align: Align;
  /** Longest the text may be, as a fraction of the page width; longer text is made smaller to fit. */
  maxWidth: number;
}

export interface Background { kind: 'image' | 'pdf'; name: string; bytes: Uint8Array; type: string; /** Page size in points. */ width: number; height: number }

export const FONT_CHOICES = [
  { value: 'helvetica', label: 'Helvetica' }, { value: 'helvetica-bold', label: 'Helvetica Bold' }, { value: 'times', label: 'Times' },
  { value: 'times-bold', label: 'Times Bold' }, { value: 'times-italic', label: 'Times Italic' }, { value: 'courier', label: 'Courier' },
];
/** CSS for the preview, matching the PDF's standard fonts. */
export const CSS_FONT: Record<string, { family: string; weight: number; style: string }> = {
  helvetica: { family: 'Helvetica, Arial, sans-serif', weight: 400, style: 'normal' },
  'helvetica-bold': { family: 'Helvetica, Arial, sans-serif', weight: 700, style: 'normal' },
  times: { family: '"Times New Roman", Times, serif', weight: 400, style: 'normal' },
  'times-bold': { family: '"Times New Roman", Times, serif', weight: 700, style: 'normal' },
  'times-italic': { family: '"Times New Roman", Times, serif', weight: 400, style: 'italic' },
  courier: { family: '"Courier New", Courier, monospace', weight: 400, style: 'normal' },
};

let counter = 0;
export const newField = (p: Partial<CertField> = {}): CertField => ({ id: `f${Date.now().toString(36)}${(counter++).toString(36)}`, text: '{name}', x: 0.5, y: 0.5, size: 32, color: '#1f2937', font: 'times-bold', align: 'center', maxWidth: 0.8, ...p });

/** The fields a new certificate starts with: a name in the middle and a line below it. */
export const starterFields = (columns: string[]): CertField[] => {
  const name = columns.find((c) => /name/i.test(c)) ?? columns[0] ?? 'name';
  const other = columns.find((c) => c !== name && /course|event|title|program|training|award/i.test(c));
  const date = columns.find((c) => /date/i.test(c));
  const out = [newField({ text: `{${name}}`, y: 0.5 })];
  if (other) out.push(newField({ text: `for completing {${other}}`, y: 0.6, size: 16, font: 'times', color: '#374151' }));
  if (date) out.push(newField({ text: `{${date}}`, y: 0.78, x: 0.25, size: 12, font: 'helvetica', color: '#374151', maxWidth: 0.3 }));
  return out;
};

/** Read a background: a PNG, JPEG or other picture, or a PDF (its first page). */
export async function readBackground(file: File): Promise<Background> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const name = file.name;
  if (/\.pdf$/i.test(name) || file.type === 'application/pdf') {
    const { PDFDocument } = await import('pdf-lib');
    let doc: PDFDocument;
    try { doc = await PDFDocument.load(bytes, { updateMetadata: false }); } catch (e) {
      throw new Error(/encrypt/i.test(String((e as Error)?.message)) ? 'This PDF is password protected. Unlock it first.' : 'This file could not be read as a PDF.');
    }
    if (!doc.getPageCount()) throw new Error('This PDF has no pages.');
    const { width, height } = doc.getPage(0).getSize();
    return { kind: 'pdf', name, bytes, type: 'application/pdf', width, height };
  }
  if (!/^image\//.test(file.type) && !/\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(name)) throw new Error('Use a picture (PNG or JPEG) or a PDF as the background.');
  const [w, h] = await imageSize(file, bytes);
  // A4 on its long or short side, with the picture's own proportions, so it is printed without distortion.
  const width = w >= h ? 842 : 595;
  return { kind: 'image', name, bytes, type: file.type || 'image/png', width, height: Math.round(width * (h / w) * 100) / 100 };
}

/** Pixel size of a PNG or JPEG from its header; other formats through the browser. */
export async function imageSize(file: Blob, bytes: Uint8Array): Promise<[number, number]> {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    const v = new DataView(bytes.buffer, bytes.byteOffset);
    return [v.getUint32(16), v.getUint32(20)];
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) { i++; continue; }
      const m = bytes[i + 1], len = (bytes[i + 2] << 8) | bytes[i + 3];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [(bytes[i + 7] << 8) | bytes[i + 8], (bytes[i + 5] << 8) | bytes[i + 6]];
      i += 2 + len;
    }
  }
  const bmp = await createImageBitmap(file);
  const out: [number, number] = [bmp.width, bmp.height];
  bmp.close();
  return out;
}

const hex = (c: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(c.trim());
  const n = m ? parseInt(m[1], 16) : 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

/** The size at which `text` fits in `max` points, at most `size`. */
export function fitSize(width: (size: number) => number, size: number, max: number): number {
  const w = width(size);
  return w <= max || w <= 0 ? size : Math.max(4, Math.floor((size * max) / w * 10) / 10);
}

/** The left edge of text `w` wide for an anchor at `x`. */
export const leftEdge = (x: number, w: number, align: Align) => (align === 'center' ? x - w / 2 : align === 'right' ? x - w : x);

export interface BuildResult { files: { filename: string; bytes: Uint8Array }[]; combined: Uint8Array }

/** One PDF per row and one with every row. Each row's file name comes from `pattern` ({column}, {n}). */
export async function buildCertificates(bg: Background, fields: CertField[], rows: Row[], pattern: string, onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<BuildResult> {
  if (!rows.length) throw new Error('The list has no rows.');
  const { PDFDocument, rgb } = await import('pdf-lib');
  const { embedFontFor } = await import('~/tools/pdf/_pdf');
  // Fill every text first, so a wrong column name stops the run before any file is made.
  const texts = rows.map((r, i) => fields.map((f) => fillRow(f.text, r, i + 1)));
  const names = uniqueNames(rows.map((r, i) => `${safeFileName(fillRow(pattern.trim() || 'certificate-{n}', r, i + 1), `certificate-${i + 1}`)}.pdf`));
  const combined = await PDFDocument.create();
  combined.setTitle('Certificates'); combined.setCreator('Devvy');
  const files: BuildResult['files'] = [];
  for (let i = 0; i < rows.length; i++) {
    signal?.throwIfAborted();
    const doc = await PDFDocument.create();
    doc.setTitle(names[i].replace(/\.pdf$/, '')); doc.setCreator('Devvy');
    const page = doc.addPage([bg.width, bg.height]);
    if (bg.kind === 'pdf') {
      const [p] = await doc.embedPdf(bg.bytes, [0]);
      page.drawPage(p, { x: 0, y: 0, width: bg.width, height: bg.height });
    } else {
      const { embedImage } = await import('~/tools/pdf/_pdf');
      const img = await embedImage(doc, new Blob([bg.bytes as BlobPart], { type: bg.type }));
      page.drawImage(img, { x: 0, y: 0, width: bg.width, height: bg.height });
    }
    const fonts = new Map<string, PDFFont>();
    for (let k = 0; k < fields.length; k++) {
      const f = fields[k], text = texts[i][k].replace(/\s*\n\s*/g, ' ').trim();
      if (!text) continue;
      let font = fonts.get(f.font);
      if (!font) {
        font = f.font === 'times-italic' ? await doc.embedFont((await import('pdf-lib')).StandardFonts.TimesRomanItalic) : await embedFontFor(doc, f.font, texts.map((t) => t[k]));
        fonts.set(f.font, font);
      }
      const safe = drawableText(font, text);
      const size = fitSize((s) => font!.widthOfTextAtSize(safe, s), f.size, f.maxWidth * bg.width);
      const w = font.widthOfTextAtSize(safe, size);
      const [r, g, b] = hex(f.color);
      page.drawText(safe, { x: leftEdge(f.x * bg.width, w, f.align), y: bg.height * (1 - f.y), size, font, color: rgb(r, g, b) });
    }
    const bytes = await doc.save();
    files.push({ filename: names[i], bytes });
    const [copy] = await combined.copyPages(doc, [0]);
    combined.addPage(copy);
    onProgress?.(i + 1, rows.length);
    if (i % 10 === 9) await new Promise((res) => setTimeout(res));
  }
  return { files, combined: await combined.save() };
}

function drawableText(font: PDFFont, s: string): string {
  try { font.widthOfTextAtSize(s, 10); return s; } catch { /* some characters are missing */ }
  return [...s].map((ch) => { try { font.widthOfTextAtSize(ch, 10); return ch; } catch { return '?'; } }).join('');
}

/** A ZIP with one PDF per row in a folder and the combined PDF at the top. */
export async function certificateZip(r: BuildResult, combinedName = 'all-certificates.pdf'): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const z = new JSZip();
  z.file(combinedName, r.combined);
  for (const f of r.files) z.file(`certificates/${f.filename}`, f.bytes);
  return new Blob([await z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }) as BlobPart], { type: 'application/zip' });
}

/** Keep only well-formed fields from saved state. */
export function cleanFields(v: unknown): CertField[] {
  if (!Array.isArray(v)) return [];
  return v.filter((f) => f && typeof f === 'object' && typeof f.text === 'string').map((f) => newField({
    text: String(f.text), x: clamp01(f.x), y: clamp01(f.y), size: Math.max(4, Math.min(300, Number(f.size) || 24)), color: /^#[0-9a-f]{6}$/i.test(f.color) ? f.color : '#1f2937',
    font: CSS_FONT[f.font] ? f.font : 'helvetica', align: ['left', 'center', 'right'].includes(f.align) ? f.align : 'center', maxWidth: Math.max(0.05, Math.min(1, Number(f.maxWidth) || 0.8)),
  }));
}
const clamp01 = (v: unknown) => Math.max(0, Math.min(1, Number(v) || 0));

export const SAMPLE_CERT_CSV = `name,course,date,email
Asha Rao,Fire Safety Training,12 March 2026,asha@example.com
Vikram Shah,Fire Safety Training,12 March 2026,vikram@example.com
Maria Garcia,First Aid Level 2,14 March 2026,maria@example.com`;

/** A plain certificate background drawn with pdf-lib, for the sample. */
export async function sampleBackground(): Promise<File> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const page = doc.addPage([842, 595]);
  const gold = rgb(0.72, 0.56, 0.24), ink = rgb(0.12, 0.16, 0.23);
  page.drawRectangle({ x: 18, y: 18, width: 806, height: 559, borderColor: gold, borderWidth: 6 });
  page.drawRectangle({ x: 32, y: 32, width: 778, height: 531, borderColor: gold, borderWidth: 1.2 });
  const title = await doc.embedFont(StandardFonts.TimesRomanBold), body = await doc.embedFont(StandardFonts.TimesRoman);
  const centre = (t: string, y: number, size: number, f = body, c = ink) => page.drawText(t, { x: 421 - f.widthOfTextAtSize(t, size) / 2, y, size, font: f, color: c });
  centre('CERTIFICATE OF COMPLETION', 455, 34, title, gold);
  centre('This is to certify that', 360, 16);
  page.drawLine({ start: { x: 220, y: 285 }, end: { x: 622, y: 285 }, thickness: 0.8, color: gold });
  page.drawLine({ start: { x: 120, y: 120 }, end: { x: 300, y: 120 }, thickness: 0.8, color: ink });
  page.drawLine({ start: { x: 542, y: 120 }, end: { x: 722, y: 120 }, thickness: 0.8, color: ink });
  page.drawText('Date', { x: 196, y: 102, size: 11, font: body, color: ink });
  page.drawText('Signature', { x: 610, y: 102, size: 11, font: body, color: ink });
  return new File([await doc.save() as BlobPart], 'sample-certificate.pdf', { type: 'application/pdf' });
}
