/**
 * Reading barcodes from pictures and video frames. The reader is ZXing (zxing-cpp compiled to WebAssembly, loaded
 * from the app bundle): QR, Micro QR, rMQR, Data Matrix, PDF417, Aztec, MaxiCode and the common linear codes,
 * several codes per frame. The small bundled QR reader (jsQR) is kept as a fallback if the WebAssembly reader
 * cannot start.
 */
import zxingWasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { inHost } from '~/platform/host';

export interface ScanHit {
  text: string;
  /** The symbology in plain words: "QR code", "Data Matrix", "EAN-13". */
  format: string;
  version?: number | string;
  /** Error correction level, where the symbology has one. */
  ecLevel?: string;
  /** "GS1" when the code carries GS1 element strings, "Binary" for raw bytes, and so on. */
  content?: string;
  /** Corner points in the scanned frame's pixels, for drawing an outline. */
  corners?: { x: number; y: number }[];
}

const FORMAT_NAMES: Record<string, string> = {
  QRCode: 'QR code', QRCodeModel1: 'QR code (model 1)', QRCodeModel2: 'QR code', MicroQRCode: 'Micro QR code', RMQRCode: 'rMQR code', DataMatrix: 'Data Matrix',
  PDF417: 'PDF417', CompactPDF417: 'Compact PDF417', MicroPDF417: 'MicroPDF417', Aztec: 'Aztec', AztecCode: 'Aztec', AztecRune: 'Aztec Rune', MaxiCode: 'MaxiCode',
  EAN13: 'EAN-13', EAN8: 'EAN-8', EAN5: 'EAN-5 add-on', EAN2: 'EAN-2 add-on', ISBN: 'ISBN (EAN-13)', UPCA: 'UPC-A', UPCE: 'UPC-E', EANUPC: 'EAN/UPC',
  Code128: 'Code 128', Code39: 'Code 39', Code39Std: 'Code 39', Code39Ext: 'Code 39 Extended', Code32: 'Code 32 (Italian Pharmacode)', PZN: 'PZN', Code93: 'Code 93', Codabar: 'Codabar',
  ITF: 'ITF (Interleaved 2 of 5)', ITF14: 'ITF-14', DataBar: 'GS1 DataBar', DataBarOmni: 'GS1 DataBar Omnidirectional', DataBarStk: 'GS1 DataBar Stacked', DataBarStkOmni: 'GS1 DataBar Stacked Omnidirectional',
  DataBarLtd: 'GS1 DataBar Limited', DataBarExp: 'GS1 DataBar Expanded', DataBarExpStk: 'GS1 DataBar Expanded Stacked', Telepen: 'Telepen', TelepenAlpha: 'Telepen', TelepenNumeric: 'Telepen Numeric', DXFilmEdge: 'DX film edge',
};
export const formatName = (f: string): string => FORMAT_NAMES[f] ?? f;
/** What the reader recognises, for the "Reads:" line. */
export const READABLE = 'QR, Micro QR, rMQR, Data Matrix, PDF417, Aztec, MaxiCode, EAN, UPC, Code 128, Code 39, Code 93, Codabar, ITF, GS1 DataBar';

type Pixels = { data: Uint8ClampedArray; width: number; height: number };
type ZxRead = (input: Pixels, options?: Record<string, unknown>) => Promise<any[]>;
let zxing: Promise<ZxRead | null> | null = null;
let zxingOverrides: Record<string, unknown> | null = null;
/** For tests and unusual hosts: hand the reader its WebAssembly file directly instead of fetching the bundled asset. */
export function setZxingOverrides(o: Record<string, unknown> | null) { zxingOverrides = o; zxing = null; }
/** The ZXing reader, or null when WebAssembly cannot start here. */
export function loadZxing(): Promise<ZxRead | null> {
  zxing ??= (async () => {
    try {
      const mod = await import('zxing-wasm/reader');
      mod.prepareZXingModule({ overrides: zxingOverrides ?? { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? zxingWasmUrl : prefix + path) } });
      await mod.getZXingModule();
      return ((input, options) => mod.readBarcodes(input as unknown as ImageData, options as any)) as ZxRead;
    } catch { return null; }
  })();
  return zxing;
}

const corners = (p: any): ScanHit['corners'] => (p ? [p.topLeft, p.topRight, p.bottomRight, p.bottomLeft].filter(Boolean).map((c: any) => ({ x: c.x, y: c.y })) : undefined);
/** Read every code in one frame of pixels with ZXing. `thorough` spends more time: rotated, inverted, small and damaged codes. */
export async function scanFrame(read: ZxRead, img: Pixels, thorough = true): Promise<ScanHit[]> {
  const found = await read(img, { formats: [], tryHarder: thorough, tryRotate: thorough, tryInvert: thorough, tryDownscale: thorough, tryDenoise: thorough, maxNumberOfSymbols: thorough ? 64 : 8, textMode: 'HRI' });
  const out: ScanHit[] = [];
  for (const r of found) {
    if (!r.isValid && !r.text) continue;
    const text = r.text || new TextDecoder().decode(r.bytes ?? new Uint8Array());
    if (out.some((h) => h.text === text && h.format === formatName(r.format))) continue;
    out.push({ text, format: formatName(r.format), version: r.version || undefined, ecLevel: r.ecLevel || undefined,
      content: r.contentType && r.contentType !== 'Text' ? String(r.contentType) : undefined, corners: corners(r.position) });
  }
  return out;
}

type JsQr = typeof import('jsqr').default;
let jsqr: JsQr | null = null;
export async function loadJsQr(): Promise<JsQr> { return (jsqr ??= (await import('jsqr')).default); }

/** Read one frame of pixels with the bundled QR reader. */
export function scanPixels(read: JsQr, img: { data: Uint8ClampedArray; width: number; height: number }, both = true): ScanHit | null {
  const hit = read(img.data, img.width, img.height, { inversionAttempts: both ? 'attemptBoth' : 'dontInvert' });
  if (!hit) return null;
  const text = hit.data || new TextDecoder().decode(new Uint8Array(hit.binaryData));
  const l = hit.location;
  return { text, format: 'QR code', version: hit.version, corners: [l.topLeftCorner, l.topRightCorner, l.bottomRightCorner, l.bottomLeftCorner] };
}

/** The scale factors worth trying for a picture whose longer side is `longest` px. Big photos read better reduced. */
export function scalesFor(longest: number): number[] {
  const out: number[] = [];
  for (const target of [1200, 2400, 700, 400]) { const s = Math.min(1, target / longest); if (!out.includes(s)) out.push(s); }
  return out;
}

/** Read every code in a picture. ZXing reads it at full size first, then reduced (large photos often read better smaller). */
export async function scanImage(source: Blob): Promise<{ hits: ScanHit[]; width: number; height: number }> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(source); } catch { throw new Error('This file could not be read as a picture.'); }
  try {
    const zx = await loadZxing();
    const read = zx ? null : await loadJsQr();
    for (const scale of zx ? [1, ...scalesFor(Math.max(bmp.width, bmp.height)).filter((x) => x < 1).slice(0, 2)] : scalesFor(Math.max(bmp.width, bmp.height))) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bmp.width * scale)); canvas.height = Math.max(1, Math.round(bmp.height * scale));
      const c = canvas.getContext('2d', { willReadFrequently: true });
      if (!c) throw new Error('This device cannot read pictures here.');
      // A transparent background would read as black; codes need their light surround.
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, canvas.width, canvas.height);
      c.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const img = c.getImageData(0, 0, canvas.width, canvas.height);
      const unscale = (h: ScanHit): ScanHit => ({ ...h, corners: h.corners?.map((p) => ({ x: p.x / scale, y: p.y / scale })) });
      if (zx) { const hits = await scanFrame(zx, img); if (hits.length) return { hits: hits.map(unscale), width: bmp.width, height: bmp.height }; }
      else { const hit = scanPixels(read!, img); if (hit) return { hits: [unscale(hit)], width: bmp.width, height: bmp.height }; }
    }
    return { hits: [], width: bmp.width, height: bmp.height };
  } finally { bmp.close?.(); }
}

/** A plain explanation for a camera that would not start. */
export function cameraError(e: unknown, inEditor = inHost()): string {
  const name = (e as { name?: string })?.name ?? '';
  if ((name === 'NotAllowedError' || name === 'SecurityError') && inEditor) return 'VS Code does not let extensions use the camera. Read the code from a picture or the clipboard instead, or use the camera in the Devvy desktop app or a browser.';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Camera access is blocked. Allow the camera for this app in the address bar or in your system privacy settings, then press Start camera again.';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'No camera was found on this device. You can still read a code from a picture or the clipboard.';
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return 'The camera is in use by another app or could not be started. Close other apps that use it and try again.';
  if (name === 'OverconstrainedError') return 'The chosen camera is no longer available. Pick another camera.';
  if (name === 'NoCameraApi') return 'This window cannot use the camera. Camera access needs a secure (https) page or the desktop app. You can still read a code from a picture or the clipboard.';
  return `The camera could not be started${(e as Error)?.message ? `: ${(e as Error).message}` : '.'}`;
}
