// Run functions of codes.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { loadBitmap, makeCanvas, canvasBlob } from '~/tools/_shared/image';
import { need } from './_util';
import { contrastRatio, relativeLuminance } from '~/tools/_shared/contrast';
import { bwipError, bwipOptions, gs1Rows, svgSize, symbology } from './_bwip';
import { checkUpce, code39Check, code93Checks, gs1CheckDigit, msiChecks, upcaToUpce } from './_barcode';
import { LABEL_TEMPLATES, MM, buildItems, customTemplate, labelSheet } from './_labels';
import { columnKey, readTable, templateFields } from '~/tools/_shared/rows';
import { emailPayload, eventPayload, geoPayload, qrShapes, qrSvg, smsPayload, telPayload, upiPayload, urlPayload, type DotStyle, type EyeStyle, type FrameStyle, type QrStyle, type Shape } from './_qr';
import { FORMATS } from './codes';

export { gs1CheckDigit };

// ---- Payloads ----------------------------------------------------------------------------------

const wifiEscape = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');
/** The text a phone camera reads to join a Wi-Fi network. */
export function wifiPayload(ssid: string, password: string, security: 'WPA' | 'WEP' | 'nopass', hidden = false): string {
  if (!ssid) throw new Idle('Enter the network name');
  if (security !== 'nopass' && !password) throw new Idle('Enter the Wi-Fi password, or set the security to "None"');
  if (security === 'WPA' && (password.length < 8 || password.length > 63)) throw new Error('A WPA password has 8 to 63 characters.');
  return `WIFI:T:${security};S:${wifiEscape(ssid)};${security === 'nopass' ? '' : `P:${wifiEscape(password)};`}${hidden ? 'H:true;' : ''};`;
}

export interface Contact { first?: string; last?: string; org?: string; title?: string; phone?: string; mobile?: string; email?: string; url?: string; street?: string; city?: string; region?: string; postcode?: string; country?: string; note?: string }
const vEscape = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
/** A vCard 3.0 contact, the version phone cameras read most reliably. */
export function vcard(c: Contact): string {
  const t = (k: keyof Contact) => vEscape(String(c[k] ?? '').trim());
  const name = [t('first'), t('last')].filter(Boolean).join(' ') || t('org');
  if (!name) throw new Idle('Enter a name or an organisation');
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', `N:${t('last')};${t('first')};;;`, `FN:${name}`];
  if (t('org')) lines.push(`ORG:${t('org')}`);
  if (t('title')) lines.push(`TITLE:${t('title')}`);
  if (t('mobile')) lines.push(`TEL;TYPE=CELL:${t('mobile')}`);
  if (t('phone')) lines.push(`TEL;TYPE=WORK,VOICE:${t('phone')}`);
  if (t('email')) lines.push(`EMAIL;TYPE=INTERNET:${t('email')}`);
  if (t('url')) lines.push(`URL:${String(c.url).trim()}`);
  if (['street', 'city', 'region', 'postcode', 'country'].some((k) => t(k as keyof Contact))) lines.push(`ADR;TYPE=WORK:;;${t('street')};${t('city')};${t('region')};${t('postcode')};${t('country')}`);
  if (t('note')) lines.push(`NOTE:${t('note')}`);
  lines.push('END:VCARD');
  return lines.join('\r\n');
}

// ---- Check digits ------------------------------------------------------------------------------

export interface Checked { code: string; kind: string; added: boolean; check: number }
function checked(src: string, lengths: Record<number, string>, name: string): Checked {
  const digits = String(src ?? '').replace(/[\s-]/g, '');
  if (!digits) throw new Idle(`Enter the ${name} digits`);
  if (!/^\d+$/.test(digits)) throw new Error(`${name} codes contain digits only.`);
  const full = Object.keys(lengths).map(Number);
  if (full.includes(digits.length)) {
    const want = gs1CheckDigit(digits.slice(0, -1)), got = Number(digits.slice(-1));
    if (want !== got) throw new Error(`The check digit is wrong: the last digit should be ${want}, not ${got}. Check the number for a typing mistake, or leave the last digit off and it will be worked out.`);
    return { code: digits, kind: lengths[digits.length], added: false, check: got };
  }
  if (full.includes(digits.length + 1)) { const c = gs1CheckDigit(digits); return { code: digits + c, kind: lengths[digits.length + 1], added: true, check: c }; }
  const ok = full.flatMap((n) => [n - 1, n]).sort((a, b) => a - b);
  throw new Error(`${name} needs ${ok.slice(0, -1).join(', ')} or ${ok[ok.length - 1]} digits. You entered ${digits.length}.`);
}
/** EAN-13 or EAN-8. Twelve or seven digits get their check digit added; full codes are verified. */
export const checkEan = (src: string) => checked(src, { 8: 'EAN-8', 13: 'EAN-13' }, 'EAN');
/** UPC-A. Eleven digits get their check digit added; twelve are verified. */
export const checkUpc = (src: string) => checked(src, { 12: 'UPC-A' }, 'UPC-A');

// ---- Rendering ---------------------------------------------------------------------------------

const hex = (v: unknown, fallback: string) => (/^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : fallback);
const svgBlob = (svg: string) => new Blob([svg], { type: 'image/svg+xml' });
const rgb = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];

/** The file as a PNG data URL no larger than 512 px, which SVG, canvas and PDF can all embed. */
async function logoDataUrl(file: Blob): Promise<string> {
  const bmp = await loadBitmap(file);
  try {
    const scale = Math.min(1, 512 / Math.max(bmp.width, bmp.height));
    const { canvas, ctx } = makeCanvas(bmp.width * scale, bmp.height * scale);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } finally { bmp.close?.(); }
}

async function rasterise(svg: string, size: number): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(svgBlob(svg));
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error('The code could not be drawn on this device.')); img.src = url; });
    const { canvas, ctx } = makeCanvas(size, size);
    ctx.drawImage(img, 0, 0, size, size);
    return canvas;
  } finally { URL.revokeObjectURL(url); }
}

/** A one-page vector PDF of the code. Gradients are placed as a picture, because PDF shading needs a raster here. */
async function qrPdf(matrix: { size: number; get(r: number, c: number): boolean | number }, style: QrStyle, png: HTMLCanvasElement): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const n = matrix.size, total = n + style.margin * 2, side = Math.max(72, Math.min(1440, style.size * 0.75)), u = side / total;
  const doc = new jsPDF({ unit: 'pt', format: [side, side], compress: true });
  if (style.gradient) { doc.addImage(png.toDataURL('image/png'), 'PNG', 0, 0, side, side); return doc.output('blob'); }
  const at = (v: number) => (v + style.margin) * u;
  const draw = (s: Shape, colour: string) => {
    doc.setFillColor(...rgb(colour));
    if (s.t === 'circle') doc.circle(at(s.cx), at(s.cy), s.r * u, 'F');
    else if (s.r) doc.roundedRect(at(s.x), at(s.y), s.w * u, s.h * u, s.r * u, s.r * u, 'F');
    else doc.rect(at(s.x), at(s.y), s.w * u, s.h * u, 'F');
  };
  const paper = style.bg ?? '#ffffff';
  if (style.bg) draw({ t: 'rect', x: -style.margin, y: -style.margin, w: total, h: total }, style.bg);
  const shapes = qrShapes(matrix, style);
  for (const s of shapes.dots) draw(s, style.fg);
  for (const e of shapes.eyes) { draw(e.outer, style.eyeColor ?? style.fg); draw(e.hole, paper); draw(e.centre, style.eyeColor ?? style.fg); }
  if (shapes.hole && style.logo) { const p = 0.5, w = shapes.hole.size - p * 2; doc.addImage(style.logo.href, 'PNG', at(shapes.hole.x + p), at(shapes.hole.y + p), w * u, w * u); }
  return doc.output('blob');
}

async function qrOutput(text: string, opt: Record<string, any>, name: string, extra: { title: string; output: Output }[] = [], logoFile?: File): Promise<Output> {
  const QR = (await import('qrcode')).default;
  const size = Math.round(need(opt, 'size', 'the size'));
  if (size < 64 || size > 4096) throw new Error('The size must be between 64 and 4096 px.');
  const dark = hex(opt.fg, '#000000'), bg = opt.clear ? null : hex(opt.bg, '#ffffff'), paper = bg ?? '#ffffff';
  const margin = Math.max(0, Math.min(20, Math.round(Number(opt.margin) || 0)));
  const level = (logoFile ? 'H' : opt.ecc) as 'L' | 'M' | 'Q' | 'H';
  let info;
  try { info = QR.create(text, { errorCorrectionLevel: level }); }
  catch (e) {
    if (/too big|too long|data/i.test(String((e as Error)?.message))) throw new Error(`This is too much text for one QR code at this error correction level${logoFile ? ' (a logo needs the High level)' : ''}. Shorten it${logoFile ? ', remove the logo' : ''} or choose a lower level.`);
    throw e;
  }
  const style: QrStyle = {
    size, margin, fg: dark, bg, dots: opt.dots as DotStyle, frame: opt.frame as FrameStyle, eye: opt.eye as EyeStyle,
    eyeColor: opt.eyeOwn ? hex(opt.eyeColor, dark) : undefined,
    gradient: opt.gradient === 'linear' || opt.gradient === 'radial' ? { type: opt.gradient, to: hex(opt.fg2, dark), angle: Number(opt.angle) || 0 } : undefined,
    logo: logoFile ? { href: await logoDataUrl(logoFile), ratio: (Number(opt.logoSize) || 22) / 100, clear: opt.logoClear !== false } : undefined,
  };
  const svg = qrSvg(info.modules, style);
  const canvas = await rasterise(svg, size);
  const png = await canvasBlob(canvas, 'png');
  const pdf = await qrPdf(info.modules, style, canvas);

  // Read the finished picture back with the built-in reader, the way a scanner would.
  let readBack: KvRow;
  try {
    const jsQR = (await import('jsqr')).default;
    const { canvas: flat, ctx } = makeCanvas(Math.min(size, 1024), Math.min(size, 1024));
    ctx.fillStyle = paper; ctx.fillRect(0, 0, flat.width, flat.height); ctx.drawImage(canvas, 0, 0, flat.width, flat.height);
    const img = ctx.getImageData(0, 0, flat.width, flat.height);
    const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
    const same = !!hit && (hit.data || new TextDecoder().decode(new Uint8Array(hit.binaryData))) === text;
    readBack = same ? { label: 'Test read', value: 'Passed', hint: 'The finished picture was read back and matches the content.' }
      : { label: 'Test read', value: 'Not readable by the built-in reader', hint: 'Phone cameras are more tolerant, but test this code before printing. A simpler dot style, more contrast or a smaller logo helps.' };
  } catch { readBack = { label: 'Test read', value: 'Not run on this device' }; }

  const colours = [dark, ...(style.gradient ? [style.gradient.to] : []), ...(style.eyeColor ? [style.eyeColor] : [])];
  const contrast = Math.min(...colours.map((c) => contrastRatio(c, paper)));
  const px = size / (info.modules.size + margin * 2);
  const shapes = qrShapes(info.modules, style);
  return { kind: 'multi', parts: [
    { title: 'PNG', output: { kind: 'image', blob: png, filename: `${name}.png` } },
    { title: 'SVG', output: { kind: 'image', blob: svgBlob(svg), filename: `${name}.svg` } },
    { title: 'PDF', output: { kind: 'files', files: [{ blob: pdf, filename: `${name}.pdf` }] } },
    ...extra,
    { title: 'Details', output: { kind: 'kv', rows: [
      readBack,
      { label: 'Version', value: `${info.version} (${info.modules.size} x ${info.modules.size} modules)` },
      { label: 'Error correction', value: ({ L: 'Low (7 %)', M: 'Medium (15 %)', Q: 'Quartile (25 %)', H: 'High (30 %)' })[level], hint: logoFile && opt.ecc !== 'H' ? 'Raised to High because a logo covers part of the code' : undefined },
      { label: 'Characters encoded', value: String([...text].length) },
      { label: 'Module size', value: `${px.toFixed(1)} px`, hint: px < 3 ? 'Very small. Increase the size or shorten the content so cameras can resolve the dots.' : undefined },
      { label: 'Colour contrast', value: `${contrast.toFixed(1)} : 1`, hint: contrast < 4 ? 'Low contrast. Many scanners will fail; use a darker code or a lighter background.' : 'Good for scanning' },
      ...(colours.some((c) => relativeLuminance(c) > relativeLuminance(paper)) ? [{ label: 'Warning', value: 'The code is lighter than its background. Some scanners cannot read inverted codes.' }] : []),
      ...(shapes.hole ? [{ label: 'Logo covers', value: `${((shapes.hole.size ** 2 / info.modules.size ** 2) * 100).toFixed(1)} % of the code`, hint: 'High error correction recovers up to 30 %, less what dirt and print damage use up.' }] : []),
      { label: 'PDF', value: style.gradient ? 'Picture inside a PDF page (gradients are not drawn as vectors)' : 'Vector shapes, sharp at any print size' },
    ] } },
  ] };
}

export { contrastRatio };

/** The text to encode for the chosen content type, and a short file name. */
export function qrContent(opt: Record<string, any>): { text: string; name: string } {
  switch (opt.type ?? 'text') {
    case 'url': return { text: urlPayload(opt.url), name: 'qr-link' };
    case 'email': return { text: emailPayload(opt.emailTo, String(opt.emailSubject ?? ''), String(opt.emailBody ?? '')), name: 'qr-email' };
    case 'sms': return { text: smsPayload(opt.smsTo, String(opt.smsBody ?? '')), name: 'qr-sms' };
    case 'phone': return { text: telPayload(opt.tel), name: 'qr-phone' };
    case 'geo': return { text: geoPayload(opt.lat, opt.lng, String(opt.place ?? '')), name: 'qr-location' };
    case 'event': return { text: eventPayload({ title: opt.evTitle, start: opt.evStart, end: opt.evEnd, allDay: !!opt.evAllDay, location: opt.evPlace, notes: opt.evNotes }), name: 'qr-event' };
    case 'upi': return { text: upiPayload({ vpa: opt.upiId, name: opt.upiName, amount: opt.upiAmount, note: opt.upiNote, ref: opt.upiRef }), name: 'qr-upi' };
    default: {
      const t = String(opt.content ?? '');
      if (!t.trim()) throw new Idle('Enter a link or some text');
      return { text: t, name: 'qr-code' };
    }
  }
}

/** A vector PDF page from the SVG that the barcode library drew: bars as rectangles, digits as text. */
async function barcodePdf(svgEl: SVGElement, w: number, h: number): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const k = 0.75, doc = new jsPDF({ unit: 'pt', format: [Math.max(w * k, 10), Math.max(h * k, 10)], orientation: w >= h ? 'landscape' : 'portrait', compress: true });
  const colour = (v: string, fallback: string) => rgb(hex(v, fallback));
  const walk = (el: Element, tx: number, ty: number, fill: string) => {
    const m = /translate\(\s*([-\d.]+)[ ,]+([-\d.]+)/.exec(el.getAttribute('transform') ?? '');
    if (m) { tx += Number(m[1]); ty += Number(m[2]); }
    const style = el.getAttribute('style') ?? '';
    const own = /fill:\s*(#[0-9a-f]{6})/i.exec(style)?.[1] ?? (/^#[0-9a-f]{6}$/i.test(el.getAttribute('fill') ?? '') ? el.getAttribute('fill')! : fill);
    const tag = el.tagName.toLowerCase();
    if (tag === 'rect') {
      doc.setFillColor(...colour(own, '#000000'));
      const rw = el.getAttribute('width') ?? '0', rh = el.getAttribute('height') ?? '0';
      doc.rect((tx + Number(el.getAttribute('x') ?? 0)) * k, (ty + Number(el.getAttribute('y') ?? 0)) * k, (rw.endsWith('%') ? w : Number(rw)) * k, (rh.endsWith('%') ? h : Number(rh)) * k, 'F');
    } else if (tag === 'text') {
      doc.setFont('courier', 'normal'); doc.setTextColor(...colour(own, '#000000'));
      doc.setFontSize((parseFloat(el.getAttribute('font-size') ?? '') || 18) * k);
      const anchor = el.getAttribute('text-anchor');
      doc.text(el.textContent ?? '', (tx + Number(el.getAttribute('x') ?? 0)) * k, (ty + Number(el.getAttribute('y') ?? 0)) * k, { align: anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left' });
    }
    for (const child of Array.from(el.children)) walk(child, tx, ty, own);
  };
  walk(svgEl, 0, 0, '#000000');
  return doc.output('blob');
}

async function barcodeOutput(value: string, format: string, opt: Record<string, any>, details: KvRow[] = [], more: Record<string, unknown> = {}): Promise<Output> {
  const JsBarcode = (await import('jsbarcode')).default;
  const o = { format, width: Math.max(1, Math.min(8, Math.round(Number(opt.bar) || 2))), height: Math.max(20, Math.min(600, Number(opt.height) || 100)), margin: Math.max(0, Math.min(100, Number(opt.margin) || 0)),
    displayValue: !!opt.text, lineColor: hex(opt.fg, '#000000'), background: hex(opt.bg, '#ffffff'), font: 'monospace', fontSize: 18, ...more };
  const canvas = document.createElement('canvas');
  const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  try { JsBarcode(canvas, value, o); JsBarcode(svgEl, value, o); }
  catch { throw new Error(`This value cannot be drawn as ${FORMATS[format]?.label ?? format}. ${FORMATS[format]?.rule ?? ''}`.trim()); }
  const svg = new XMLSerializer().serializeToString(svgEl);
  const name = `barcode-${value.replace(/[^\w-]+/g, '_').slice(0, 40)}`;
  const parts: { title: string; output: Output }[] = [
    { title: 'PNG', output: { kind: 'image', blob: await canvasBlob(canvas, 'png'), filename: `${name}.png` } },
    { title: 'SVG', output: { kind: 'image', blob: svgBlob(svg), filename: `${name}.svg` } },
  ];
  try { parts.push({ title: 'PDF', output: { kind: 'files', files: [{ blob: await barcodePdf(svgEl, canvas.width, canvas.height), filename: `${name}.pdf` }] } }); } catch { /* PDF is an extra; PNG and SVG still work */ }
  parts.push({ title: 'Details', output: { kind: 'kv', rows: [{ label: 'Encoded value', value }, { label: 'Format', value: FORMATS[format]?.label ?? format }, ...details,
    { label: 'Image size', value: `${canvas.width} x ${canvas.height} px` }, { label: 'Printing tip', value: 'Use the SVG or PDF for print so the bars stay sharp at any size, and keep the blank margin on both sides.' }] } });
  return { kind: 'multi', parts };
}

// ---------- 2D, GS1 and postal symbols (bwip-js) ----------

/** A vector PDF page from the paths that bwip-js drew. Text is already outlines, so no font is needed. */
async function bwipPdf(svg: string, w: number, h: number, bg: string | null): Promise<Blob> {
  const { PDFDocument, rgb: pdfRgb } = await import('pdf-lib');
  const k = 0.75, pdf = await PDFDocument.create(), page = pdf.addPage([Math.max(w * k, 10), Math.max(h * k, 10)]);
  const colour = (v: string) => { const [r, g, b] = rgb(v); return pdfRgb(r / 255, g / 255, b / 255); };
  if (bg) page.drawRectangle({ x: 0, y: 0, width: w * k, height: h * k, color: colour(bg) });
  for (const m of svg.matchAll(/<path\b([^>]*)>/g)) {
    const d = /\sd="([^"]+)"/.exec(m[1])?.[1];
    if (!d) continue;
    const fill = /\sfill="(#[0-9a-f]{6})"/i.exec(m[1])?.[1], stroke = /\sstroke="(#[0-9a-f]{6})"/i.exec(m[1])?.[1];
    const sw = Number(/\sstroke-width="([\d.]+)"/.exec(m[1])?.[1] ?? 1);
    page.drawSvgPath(d, { x: 0, y: h * k, scale: k, ...(fill ? { color: colour(fill) } : {}), ...(stroke ? { borderColor: colour(stroke), borderWidth: sw * k } : {}), ...(!fill && !stroke ? { color: pdfRgb(0, 0, 0) } : {}) });
  }
  return new Blob([await pdf.save() as BlobPart], { type: 'application/pdf' });
}

export async function drawSymbol(id: string, raw: string, opt: Record<string, any>): Promise<{ svg: string; width: number; height: number; options: Record<string, unknown> }> {
  const value = String(raw ?? '');
  if (!value.trim()) throw new Idle('Enter a value to encode');
  const s = symbology(id), options = bwipOptions(id, s.group === '2d' ? value : value.trim(), opt);
  const bwip: any = await import('bwip-js/browser');
  const lib = bwip.default ?? bwip;
  let svg: string;
  try { svg = lib.toSVG(options); } catch (e) { throw new Error(bwipError(e, s)); }
  return { svg, ...svgSize(svg), options };
}

export async function symbolOutput(id: string, raw: string, opt: Record<string, any>, details: KvRow[] = []): Promise<Output> {
  const s = symbology(id);
  const { svg, width, height, options } = await drawSymbol(id, raw, opt);
  const name = `${id}-${String(raw).trim().replace(/[^\w-]+/g, '_').slice(0, 40) || 'code'}`;
  const parts: { title: string; output: Output }[] = [];
  try {
    const bwip: any = await import('bwip-js/browser');
    const lib = bwip.default ?? bwip;
    const canvas = document.createElement('canvas');
    lib.toCanvas(canvas, options);
    parts.push({ title: 'PNG', output: { kind: 'image', blob: await canvasBlob(canvas, 'png'), filename: `${name}.png` } });
  } catch { /* no canvas here: the SVG and PDF below are complete */ }
  parts.push({ title: 'SVG', output: { kind: 'image', blob: svgBlob(svg), filename: `${name}.svg` } });
  try { parts.push({ title: 'PDF', output: { kind: 'files', files: [{ blob: await bwipPdf(svg, width, height, opt.clear ? null : hex(opt.bg, '#ffffff')), filename: `${name}.pdf` }] } }); } catch { /* PDF is an extra */ }
  parts.push({ title: 'Details', output: { kind: 'kv', rows: [{ label: 'Symbology', value: s.label }, { label: 'Encoded value', value: String(raw).trim() }, ...details,
    { label: 'Image size', value: `${width} x ${height} px`, hint: `One module (the narrowest bar or one dot) is ${options.scale} px` },
    { label: 'Printing tip', value: 'Use the SVG or PDF for print so the edges stay sharp, and keep the blank margin around the symbol.' }] } });
  return { kind: 'multi', parts };
}

const checkRows = (c: Checked): KvRow[] => [{ label: 'Check digit', value: String(c.check), hint: c.added ? 'Worked out and added for you' : 'Verified as correct' }];

export interface BarcodePlan { value: string; format: string; details: KvRow[]; more?: Record<string, unknown> }
/** Validate a value for a format, add or verify its check characters, and say how it will be drawn. */
export function planBarcode(raw: string, f: string, opt: { mod43?: boolean; hasCheck?: boolean } = {}): BarcodePlan {
  const v = String(raw ?? '').trim();
  if (!v) throw new Idle('Enter a value to encode');
  if (f === 'EAN13' || f === 'EAN8') {
    const len = v.replace(/[\s-]/g, '').length, want = f === 'EAN13' ? [12, 13] : [7, 8];
    if (/^[\d\s-]+$/.test(v) && !want.includes(len)) throw new Error(`${FORMATS[f].label} needs ${want[0]} or ${want[1]} digits. You entered ${len}.`);
    const c = checkEan(v);
    return { value: c.code, format: f, details: [...checkRows(c), ...eanNotes(c.code)] };
  }
  if (f === 'UPC') { const c = checkUpc(v); return { value: c.code, format: f, details: [...checkRows(c), ...upcNotes(c.code)] }; }
  if (f === 'UPCE') {
    const c = checkUpce(v);
    return { value: c.code, format: f, details: [{ label: 'Check digit', value: String(c.check), hint: c.added ? 'Worked out from the full UPC-A number and added' : 'Verified as correct' }, { label: 'Full UPC-A number', value: c.upca }] };
  }
  if (FORMATS[f]?.test && !FORMATS[f].test!(v)) throw new Error(FORMATS[f].rule);
  if (f === 'ITF14') {
    const code = v.length === 13 ? v + gs1CheckDigit(v) : v;
    return { value: code, format: f, details: [{ label: 'Check digit', value: code[13], hint: v.length === 13 ? 'Worked out and added for you' : 'Verified as correct' }, { label: 'Packaging indicator', value: code[0] }, { label: 'Contained GTIN-13', value: code.slice(1, 13) + gs1CheckDigit(code.slice(1, 13)) }] };
  }
  if (f === 'CODE39' && opt.mod43) {
    if (opt.hasCheck) {
      if (v.length < 2) throw new Error('Enter the data followed by its check character.');
      const want = code39Check(v.slice(0, -1));
      if (want !== v.slice(-1)) throw new Error(`The check character is wrong: the last character should be "${want}", not "${v.slice(-1)}".`);
      return { value: v, format: f, details: [{ label: 'Check character (Mod 43)', value: want, hint: 'Verified as correct' }] };
    }
    return { value: v, format: f, more: { mod43: true }, details: [{ label: 'Check character (Mod 43)', value: code39Check(v), hint: 'Worked out and added after the data' }] };
  }
  if (f === 'CODE93') return { value: v, format: f, details: [{ label: 'Check characters (C, K)', value: code93Checks(v).text, hint: 'Always part of Code 93; added in the bars, not shown in the text' }] };
  if (f === 'CODE128') return { value: v, format: f, details: [{ label: 'Check character', value: 'Built in (Mod 103)', hint: 'Every Code 128 symbol carries one; scanners verify it for you' }, ...(/^\d{4,}$/.test(v) && v.length % 2 === 0 ? [{ label: 'Encoding', value: 'Digit pairs (code set C), the most compact form' }] : [])] };
  if (/^MSI1/.test(f)) {
    const scheme = f as 'MSI10' | 'MSI11' | 'MSI1010' | 'MSI1110', count = scheme.length > 5 ? 2 : 1;
    if (opt.hasCheck) {
      if (v.length <= count) throw new Error('Enter the digits followed by the check digits.');
      const body = v.slice(0, -count), want = msiChecks(body, scheme);
      if (want !== v.slice(-count)) throw new Error(`The check ${count > 1 ? 'digits are' : 'digit is'} wrong: the number should end in ${want}, not ${v.slice(-count)}.`);
      return { value: v, format: 'MSI', details: [{ label: count > 1 ? 'Check digits' : 'Check digit', value: want, hint: 'Verified as correct' }] };
    }
    return { value: v, format: f, details: [{ label: count > 1 ? 'Check digits' : 'Check digit', value: msiChecks(v, scheme), hint: 'Worked out and added after the digits' }] };
  }
  if (f === 'codabar') return { value: /^[A-D]/.test(v) ? v : `A${v}A`, format: f, details: [{ label: 'Start and stop', value: /^[A-D]/.test(v) ? `${v[0]} and ${v.slice(-1)}` : 'A and A (added)', hint: 'Codabar has no required check digit' }] };
  if (f === 'pharmacode') return { value: v, format: f, details: [{ label: 'Check digit', value: 'None', hint: 'Pharmacode has no check digit; it is read in one direction by its bar pattern' }] };
  return { value: v, format: f, details: [] };
}

function eanNotes(code: string): KvRow[] {
  if (code.length !== 13) return [];
  const rows: KvRow[] = [];
  if (/^97[89]/.test(code)) rows.push({ label: 'Kind', value: code.startsWith('9790') ? 'ISMN (printed music)' : 'ISBN-13 (book)' });
  else if (code.startsWith('977')) rows.push({ label: 'Kind', value: 'ISSN (periodical)' });
  else if (/^2/.test(code)) rows.push({ label: 'Kind', value: 'Restricted circulation', hint: 'Prefixes 20 to 29 are for use inside a shop or company, such as priced-by-weight items' });
  if (code[0] === '0') { rows.push({ label: 'As UPC-A', value: code.slice(1) }); }
  return rows;
}
function upcNotes(code: string): KvRow[] {
  const e = upcaToUpce(code);
  return [{ label: 'As EAN-13', value: `0${code}` }, { label: 'Short form (UPC-E)', value: e ? `${code[0]}${e}${code[11]}` : 'None', hint: e ? undefined : 'Only numbers with a run of zeros in the right place can be shortened' }];
}

export function runQrGenerator(ctx: RunContext): Output | Promise<Output> {
  const { text, name } = qrContent(ctx.opt);
  const multi = /[\r\n]/.test(text) || (ctx.opt.type ?? 'text') !== 'text';
  return qrOutput(text, ctx.opt, name, multi ? [{ title: 'Encoded text', output: { kind: 'code', value: text, filename: ctx.opt.type === 'event' ? 'event.ics' : undefined } }] : [], ctx.files?.logo?.[0]);
}

export function runWifiQr(ctx: RunContext): Output | Promise<Output> {
  const { opt } = ctx;
  const payload = wifiPayload(String(opt.ssid ?? ''), String(opt.password ?? ''), opt.security, !!opt.hidden);
  return qrOutput(payload, opt, `wifi-${String(opt.ssid).replace(/[^\w-]+/g, '_')}`, [{ title: 'Encoded text', output: { kind: 'code', value: payload } }], ctx.files?.logo?.[0]);
}

export function runVcardQr(ctx: RunContext): Output | Promise<Output> {
  const card = vcard(ctx.opt as Contact);
  return qrOutput(card, ctx.opt, 'contact', [{ title: 'vCard file', output: { kind: 'code', value: card, filename: 'contact.vcf' } }], ctx.files?.logo?.[0]);
}

export function runBarcodeGenerator({ opt }: RunContext): Output | Promise<Output> { const p = planBarcode(opt.value, String(opt.format), { mod43: !!opt.mod43, hasCheck: !!opt.hasCheck }); return barcodeOutput(p.value, p.format, opt, p.details, p.more); }

export async function runGs1Barcode({ opt }: RunContext): Promise<Output> {
  const v = String(opt.value ?? '').trim();
  if (!v) throw new Idle('Enter GS1 data such as (01)09521234543213');
  return symbolOutput(String(opt.type), v, opt, gs1Rows(v));
}

export async function runBarcodeLabels(ctx: RunContext): Promise<Output> {
  const file = ctx.files.data?.[0];
  const pasted = (ctx.input.src ?? '').trim();
  if (!file && !pasted) throw new Idle('Add a list, or paste CSV with a header row');
  const table = await readTable(file ?? pasted);
  if (!table.rows.length) throw new Error('The list has no rows below the header row.');
  const o = ctx.opt;
  const template = o.template === 'custom'
    ? customTemplate({ page: String(o.page ?? 'a4'), pageW: Number(o.pageW), pageH: Number(o.pageH), cols: Number(o.cols) || 1, rows: Number(o.rows) || 1, w: Number(o.w) || 70, h: Number(o.h) || 37, top: Number(o.top) || 0, left: Number(o.left) || 0, gapX: Number(o.gapX) || 0, gapY: Number(o.gapY) || 0 })
    : LABEL_TEMPLATES.find((t) => t.id === o.template) ?? LABEL_TEMPLATES[0];
  const type = String(o.type ?? 'qrcode');
  const codeTpl = type === 'none' ? '' : String(o.code ?? '').trim() || `{${table.columns[0]}}`;
  const used = new Set(templateFields(codeTpl).map(columnKey));
  const textTpl = String(o.text ?? '').trim() || table.columns.filter((c) => !used.has(columnKey(c))).slice(0, 3).map((c) => `{${c}}`).join('\n');
  const copiesColumn = String(o.copiesColumn ?? '').trim();
  const items = buildItems(table.rows, { code: codeTpl, text: textTpl, copies: Number(o.copies) || 1, copiesColumn: copiesColumn || undefined });
  if (!items.length) throw new Error('Every row has 0 copies, so there is nothing to print.');
  const r = await labelSheet(items, { template, type, layout: (['side', 'stack'].includes(o.layout) ? o.layout : 'auto'), fontSize: Number(o.fontSize) || 10, padMm: Number(o.pad ?? 2),
    align: o.align === 'left' ? 'left' : 'center', bold: !!o.bold, outline: !!o.outline, humanText: o.humanText !== false, skip: Number(o.skip) || 0 }, ctx.signal);
  const rows: KvRow[] = [
    { label: 'Labels', value: String(r.labels), hint: `From ${table.rows.length} row${table.rows.length === 1 ? '' : 's'}` },
    { label: template.thermal ? 'Pages (one label each)' : 'Sheets', value: String(r.pages) },
    { label: 'Label sheet', value: template.label, hint: template.thermal ? undefined : `${template.cols * template.rows} per sheet, each ${(template.w / MM).toFixed(1)} x ${(template.h / MM).toFixed(1)} mm` },
    { label: 'Code value', value: codeTpl || 'None' },
    { label: 'Text lines', value: textTpl.replace(/\n/g, ' / ') || 'None' },
    { label: 'Printing', value: 'Print at 100 % (Actual size), not Fit to page.' },
  ];
  if (table.note) rows.push({ label: 'Data', value: table.note });
  const parts: { title: string; output: Output }[] = [
    { title: 'PDF', output: { kind: 'files', files: [{ blob: new Blob([r.pdf as BlobPart], { type: 'application/pdf' }), filename: `labels-${template.id}.pdf` }] } },
    { title: 'Summary', output: { kind: 'kv', hero: true, rows } },
  ];
  if (r.failed.length) parts.push({ title: `Problems (${r.failed.length})`, output: { kind: 'table', columns: ['Label', 'Value', 'Why the code was left out'], rows: r.failed.map((f) => [f.index + 1, f.value, f.error]) } });
  return { kind: 'multi', parts };
}

export function runEanBarcode({ opt }: RunContext): Output | Promise<Output> { const c = checkEan(opt.value); return barcodeOutput(c.code, c.kind === 'EAN-13' ? 'EAN13' : 'EAN8', opt, [...checkRows(c), ...eanNotes(c.code)]); }

export function runUpcBarcode({ opt }: RunContext): Output | Promise<Output> {
  if (opt.kind === 'E') {
    const d = String(opt.value ?? '').replace(/[\s-]/g, '');
    if (!d) throw new Idle('Enter the UPC digits');
    // A full UPC-A number is shortened when it has a short form.
    if (/^\d{11,12}$/.test(d)) {
      const a = checkUpc(d), e = upcaToUpce(a.code);
      if (!e) throw new Error('This UPC-A number has no UPC-E short form. Only numbers with a run of zeros in the right place can be shortened.');
      const p = planBarcode(`${a.code[0]}${e}${a.code[11]}`, 'UPCE');
      return barcodeOutput(p.value, p.format, opt, p.details);
    }
    const p = planBarcode(d, 'UPCE');
    return barcodeOutput(p.value, p.format, opt, p.details);
  }
  const c = checkUpc(opt.value);
  return barcodeOutput(c.code, 'UPC', opt, [...checkRows(c), ...upcNotes(c.code)]);
}
