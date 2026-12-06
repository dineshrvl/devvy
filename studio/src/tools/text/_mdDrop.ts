/**
 * What the Markdown editor does with a dropped file. A picture is always inserted as an image, never opened
 * as text: small ones are embedded as they are, large ones are scaled down on a canvas first. A file that is
 * neither a picture nor text is refused, so binary content never replaces the document.
 */
import { canvasBlob, loadBitmap, makeCanvas } from '~/tools/_shared/image';

/** Pictures below this size are embedded unchanged. Larger ones are scaled down until they fit under it. */
export const EMBED_LIMIT = 1_500_000;
/** Longest side, in pixels, of a picture that had to be scaled down. */
export const MAX_EDGE = 1600;

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|bmp|svg|ico|heic|heif|tiff?)$/i;
export const isImageFile = (f: File) => f.type.startsWith('image/') || (!f.type && IMAGE_EXT.test(f.name));

/** Whether the start of a file reads as UTF-8 text: no NUL bytes and no invalid sequences (a character cut off at the end is allowed). */
export function looksLikeText(bytes: Uint8Array, cutOff = false): boolean {
  if (bytes.includes(0)) return false;
  for (let cut = 0; cut <= (cutOff ? 3 : 0) && cut <= bytes.length; cut++) {
    try { new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, bytes.length - cut)); return true; } catch { /* try without a possibly cut-off last character */ }
  }
  return false;
}

const headBytes = (f: File, n: number): Promise<Uint8Array> => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
  r.onerror = () => reject(r.error ?? new Error('The file could not be read.'));
  r.readAsArrayBuffer(f.slice(0, n));
});

export type DropKind = 'image' | 'text' | 'other';
/** Decide by content, not by name: a picture by its type, text by its first bytes, anything else is refused. */
export async function classifyDrop(f: File): Promise<DropKind> {
  if (isImageFile(f)) return 'image';
  if (/^(audio|video|font)\//.test(f.type)) return 'other';
  return looksLikeText(await headBytes(f, 65_536), f.size > 65_536) ? 'text' : 'other';
}

/** The largest size with the same shape whose longest side is at most `max`. Never enlarges. */
export function fitWithin(w: number, h: number, max: number): { width: number; height: number } {
  const k = Math.min(1, max / Math.max(w, h, 1));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

const dataUri = (b: Blob): Promise<string> => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(r.error ?? new Error('The file could not be read.'));
  r.readAsDataURL(b);
});

export interface Shrunk { blob: Blob; width: number; height: number; fromWidth: number; fromHeight: number }
/** Redraw a picture smaller until the encoded file is under `limit`. JPEG stays JPEG; everything else becomes PNG to keep transparency. */
export async function shrinkImage(f: Blob, limit = EMBED_LIMIT, maxEdge = MAX_EDGE): Promise<Shrunk> {
  const bmp = await loadBitmap(f);
  try {
    const type = f.type === 'image/jpeg' ? 'jpg' : 'png';
    for (let edge = maxEdge; ; edge = Math.round(edge * 0.75)) {
      const { width, height } = fitWithin(bmp.width, bmp.height, edge);
      const { canvas, ctx } = makeCanvas(width, height);
      ctx.drawImage(bmp, 0, 0, width, height);
      const blob = await canvasBlob(canvas, type, 0.85);
      canvas.width = canvas.height = 0;
      if (blob.size < limit || edge <= 64) return { blob, width, height, fromWidth: bmp.width, fromHeight: bmp.height };
    }
  } finally { bmp.close?.(); }
}

const mb = (n: number) => `${(n / 1_000_000).toFixed(1)} MB`;
export interface DroppedImage { markdown: string; scaled: boolean; note: string }
/** Markdown for a dropped picture, embedded as a data URI. `shrink` is replaceable for tests. */
export async function imageMarkdown(f: File, o: { limit?: number; shrink?: (f: Blob, limit: number) => Promise<Shrunk> } = {}): Promise<DroppedImage> {
  const limit = o.limit ?? EMBED_LIMIT;
  const alt = f.name.replace(/\.[^.]+$/, '').replace(/[[\]\\]/g, ' ').trim() || 'image';
  if (f.size < limit) return { markdown: `![${alt}](${await dataUri(f)})`, scaled: false, note: '' };
  let s: Shrunk;
  try { s = await (o.shrink ?? shrinkImage)(f, limit); }
  catch { throw new Error(`${f.name} is ${mb(f.size)}, too large to embed as it is, and this browser could not read it to scale it down. Link to the picture by its address instead.`); }
  const first = f.type === 'image/gif' ? ' Only the first frame of an animation is kept.' : '';
  return { markdown: `![${alt}](${await dataUri(s.blob)})`, scaled: true,
    note: `${f.name} (${mb(f.size)}, ${s.fromWidth} x ${s.fromHeight}) was scaled down to ${s.width} x ${s.height} so it could be embedded.${first} To keep the original quality, link to the picture by its address instead.` };
}

export interface DropPlan { insert: string; open: File | null; notes: string[] }
/** Work out what a drop does: Markdown to insert at the cursor, a text file to open, and the notes to show. */
export async function planDrop(files: File[], o: Parameters<typeof imageMarkdown>[1] = {}): Promise<DropPlan> {
  const kinds = await Promise.all(files.map(classifyDrop));
  const notes: string[] = [], parts: string[] = [];
  for (let i = 0; i < files.length; i++) {
    if (kinds[i] !== 'image') continue;
    try { const r = await imageMarkdown(files[i], o); parts.push(r.markdown); if (r.note) notes.push(r.note); }
    catch (e) { notes.push(String((e as Error)?.message ?? e)); }
  }
  const refused = files.filter((_, i) => kinds[i] === 'other');
  if (refused.length) notes.push(`${refused.map((f) => f.name).join(', ')} ${refused.length === 1 ? 'is' : 'are'} not text or a picture, so ${refused.length === 1 ? 'it was' : 'they were'} not opened. The editor takes Markdown and other plain-text files, and pictures to insert.`);
  const hasImage = kinds.includes('image');
  const texts = files.filter((_, i) => kinds[i] === 'text');
  // A text file replaces the document, so it is opened only when it was dropped on its own.
  if (texts.length && (hasImage || texts.length > 1 || refused.length)) notes.push(hasImage ? `${texts.map((f) => f.name).join(', ')} was not opened because it was dropped together with pictures. Drop a text file on its own to open it.` : texts.length > 1 ? `Only ${texts[0].name} was opened. Drop one text file at a time.` : '');
  return { insert: parts.join('\n\n'), open: hasImage ? null : texts[0] ?? null, notes: notes.filter(Boolean) };
}
