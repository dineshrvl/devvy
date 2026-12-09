import { defineTool, Idle, type KvRow, type OptionSpec, type Output } from '~/core/types';
import { loadBitmap, makeCanvas, canvasBlob } from '~/tools/_shared/image';
import { need } from './_util';
import { contrastRatio, relativeLuminance } from '~/tools/_shared/contrast';
import { RMQR_SIZES, bwipError, bwipOptions, choicesFor, gs1Rows, svgSize, symbology } from './_bwip';
import { checkUpce, code39Check, code93Checks, gs1CheckDigit, msiChecks, upcaToUpce } from './_barcode';
import { CODE_TYPES, LABEL_TEMPLATES, MM, SAMPLE_LABELS, buildItems, customTemplate, labelSheet } from './_labels';
import { columnKey, readTable, templateFields } from '~/tools/_shared/rows';
import { emailPayload, eventPayload, geoPayload, qrShapes, qrSvg, smsPayload, telPayload, upiPayload, urlPayload, type DotStyle, type EyeStyle, type FrameStyle, type QrStyle, type Shape } from './_qr';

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

/** What kind of content a scanned code holds. */
export function describeQr(text: string): KvRow[] {
  const rows: KvRow[] = [];
  const type = (v: string) => rows.push({ label: 'Kind of content', value: v });
  if (/^WIFI:/i.test(text)) {
    type('Wi-Fi network');
    const get = (k: string) => (text.match(new RegExp(`(?:^WIFI:|;)${k}:((?:\\\\.|[^;\\\\])*)`, 'i'))?.[1] ?? '').replace(/\\(.)/g, '$1');
    rows.push({ label: 'Network name', value: get('S') }, { label: 'Security', value: get('T') || 'None' });
    if (get('P')) rows.push({ label: 'Password', value: get('P') });
  } else if (/^BEGIN:VCARD/i.test(text)) {
    type('Contact card (vCard)');
    for (const [k, label] of [['FN', 'Name'], ['ORG', 'Organisation'], ['TEL', 'Phone'], ['EMAIL', 'Email'], ['URL', 'Website']]) {
      const m = text.match(new RegExp(`^${k}(?:;[^:]*)?:(.*)$`, 'im'));
      if (m?.[1].trim()) rows.push({ label, value: m[1].trim().replace(/\\([,;])/g, '$1') });
    }
  } else if (/^https?:\/\//i.test(text)) {
    type('Web address');
    try { rows.push({ label: 'Site', value: new URL(text).hostname }); } catch { /* not a full URL */ }
  } else if (/^mailto:/i.test(text)) type('Email address');
  else if (/^tel:/i.test(text)) type('Phone number');
  else if (/^(sms|smsto):/i.test(text)) type('Text message');
  else if (/^geo:/i.test(text)) type('Map location');
  else if (/^upi:\/\/pay/i.test(text)) {
    type('UPI payment request');
    try {
      const q = new URLSearchParams(text.slice(text.indexOf('?') + 1));
      if (q.get('pa')) rows.push({ label: 'Pay to', value: q.get('pa')! });
      if (q.get('pn')) rows.push({ label: 'Name', value: q.get('pn')! });
      if (q.get('am')) rows.push({ label: 'Amount', value: `${q.get('am')} ${q.get('cu') ?? 'INR'}` });
    } catch { /* leave as is */ }
  }
  else if (/^BEGIN:VEVENT/im.test(text)) type('Calendar event');
  else if (/^otpauth:/i.test(text)) type('Authenticator secret (keep this private)');
  else type(/^\d+$/.test(text) ? 'Number' : 'Plain text');
  return rows;
}

// ---- Rendering ---------------------------------------------------------------------------------

const hex = (v: unknown, fallback: string) => (/^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : fallback);
const svgBlob = (svg: string) => new Blob([svg], { type: 'image/svg+xml' });
const rgb = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];

const qrOptions: OptionSpec[] = [
  { id: 'size', label: 'Size', kind: 'number', default: 512, min: 64, max: 4096, step: 16, unit: 'px', help: 'Width and height of the PNG. The SVG and PDF stay sharp at any size.' },
  { id: 'ecc', label: 'Error correction', kind: 'select', default: 'M', help: 'Higher levels survive more damage or a logo on top, but make a denser code. With a logo the level is raised to High.',
    choices: [{ value: 'L', label: 'Low (7 %)' }, { value: 'M', label: 'Medium (15 %)' }, { value: 'Q', label: 'Quartile (25 %)' }, { value: 'H', label: 'High (30 %)' }] },
  { id: 'margin', label: 'Quiet zone', kind: 'number', default: 4, min: 0, max: 20, step: 1, unit: 'modules', help: 'The blank border around the code. A module is one small square of the code. Scanners need this border; keep 4 unless space is very tight.' },
  { id: 'dots', label: 'Dot style', kind: 'select', default: 'square', choices: [{ value: 'square', label: 'Squares' }, { value: 'rounded', label: 'Rounded, joined' }, { value: 'dots', label: 'Dots' }, { value: 'gapped', label: 'Small squares' }] },
  { id: 'frame', label: 'Corner frame', kind: 'select', default: 'square', help: 'The outline of the three large corner markers that scanners use to find the code.', choices: [{ value: 'square', label: 'Square' }, { value: 'rounded', label: 'Rounded' }, { value: 'circle', label: 'Circle' }] },
  { id: 'eye', label: 'Corner centre', kind: 'select', default: 'square', help: 'The solid shape in the middle of each corner marker.', choices: [{ value: 'square', label: 'Square' }, { value: 'rounded', label: 'Rounded' }, { value: 'dot', label: 'Dot' }] },
  { id: 'fg', label: 'Code colour', kind: 'color', default: '#000000' },
  { id: 'gradient', label: 'Gradient', kind: 'select', default: 'none', choices: [{ value: 'none', label: 'None' }, { value: 'linear', label: 'Linear' }, { value: 'radial', label: 'Radial' }] },
  { id: 'fg2', label: 'Gradient end colour', kind: 'color', default: '#1d4ed8', showIf: (o) => o.gradient && o.gradient !== 'none' },
  { id: 'angle', label: 'Gradient angle', kind: 'range', default: 45, min: 0, max: 360, step: 5, unit: '°', showIf: (o) => o.gradient === 'linear' },
  { id: 'eyeOwn', label: 'Separate colour for the corners', kind: 'toggle' },
  { id: 'eyeColor', label: 'Corner colour', kind: 'color', default: '#000000', showIf: (o) => !!o.eyeOwn },
  { id: 'bg', label: 'Background', kind: 'color', default: '#ffffff' },
  { id: 'clear', label: 'Transparent background', kind: 'toggle' },
  { id: 'logoSize', label: 'Logo size', kind: 'range', default: 22, min: 10, max: 30, step: 1, unit: '%', help: 'Share of the code’s width. Applies when a logo picture is added. Above 25 % many scanners struggle.' },
  { id: 'logoClear', label: 'Clear the dots behind the logo', kind: 'toggle', default: true },
];
const logoInput = [{ id: 'logo', kind: 'file' as const, label: 'Logo for the centre (optional)', accept: 'image/*', hint: 'Optional. A square PNG or SVG with a plain background works best.' }];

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

// ---- QR content --------------------------------------------------------------------------------

export const QR_TYPES = [
  { value: 'text', label: 'Link or text' }, { value: 'url', label: 'Web address' }, { value: 'email', label: 'Email' }, { value: 'sms', label: 'Text message (SMS)' },
  { value: 'phone', label: 'Phone call' }, { value: 'geo', label: 'Map location' }, { value: 'event', label: 'Calendar event' }, { value: 'upi', label: 'UPI payment' },
];
const when = (t: string) => (o: Record<string, any>) => (o.type ?? 'text') === t;
const contentOptions: OptionSpec[] = [
  { id: 'type', label: 'Content', kind: 'select', default: 'text', choices: QR_TYPES, help: 'Wi-Fi and contact cards have their own modes on this screen.' },
  { id: 'content', label: 'Link or text', kind: 'text', multiline: true, default: 'https://example.com', showIf: when('text') },
  { id: 'url', label: 'Web address', kind: 'text', default: 'example.com/menu', help: 'https:// is added when you leave it off.', showIf: when('url') },
  { id: 'emailTo', label: 'Send to', kind: 'text', default: 'hello@example.com', showIf: when('email') },
  { id: 'emailSubject', label: 'Subject', kind: 'text', default: 'Hello', showIf: when('email') },
  { id: 'emailBody', label: 'Message', kind: 'text', multiline: true, showIf: when('email') },
  { id: 'smsTo', label: 'Phone number', kind: 'text', default: '+1 555 010 0199', showIf: when('sms') },
  { id: 'smsBody', label: 'Message', kind: 'text', multiline: true, default: 'Hello', showIf: when('sms') },
  { id: 'tel', label: 'Phone number', kind: 'text', default: '+1 555 010 0199', help: 'Include the country code so the code works abroad.', showIf: when('phone') },
  { id: 'lat', label: 'Latitude', kind: 'text', default: '48.8584', showIf: when('geo') },
  { id: 'lng', label: 'Longitude', kind: 'text', default: '2.2945', showIf: when('geo') },
  { id: 'place', label: 'Place name', kind: 'text', showIf: when('geo') },
  { id: 'evTitle', label: 'Event title', kind: 'text', default: 'Team offsite', showIf: when('event') },
  { id: 'evStart', label: 'Starts', kind: 'date', withTime: true, default: '2027-01-15T09:00', showIf: when('event') },
  { id: 'evEnd', label: 'Ends', kind: 'date', withTime: true, default: '2027-01-15T17:00', help: 'One hour after the start when left empty.', showIf: when('event') },
  { id: 'evAllDay', label: 'All day', kind: 'toggle', showIf: when('event') },
  { id: 'evPlace', label: 'Location', kind: 'text', showIf: when('event') },
  { id: 'evNotes', label: 'Notes', kind: 'text', multiline: true, showIf: when('event') },
  { id: 'upiId', label: 'UPI ID', kind: 'text', default: 'shop@okhdfcbank', showIf: when('upi') },
  { id: 'upiName', label: 'Payee name', kind: 'text', default: 'Example Store', showIf: when('upi') },
  { id: 'upiAmount', label: 'Amount', kind: 'text', default: '', placeholder: 'Empty lets the payer type it', help: 'In rupees. Leave empty for an open amount.', showIf: when('upi') },
  { id: 'upiNote', label: 'Note', kind: 'text', showIf: when('upi') },
  { id: 'upiRef', label: 'Reference', kind: 'text', help: 'An order or invoice number, sent as the transaction reference.', showIf: when('upi') },
];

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

// ---- Barcodes ----------------------------------------------------------------------------------

const C39_RULE = 'capital letters, digits, spaces and - . $ / + % only.';
export const FORMATS: Record<string, { label: string; rule: string; test?: (s: string) => boolean }> = {
  CODE128: { label: 'Code 128', rule: 'Code 128 takes letters, digits and common punctuation (ASCII only).', test: (s) => /^[\x00-\x7f]+$/.test(s) },
  CODE39: { label: 'Code 39', rule: `Code 39 takes ${C39_RULE}`, test: (s) => /^[0-9A-Z\-. $/+%]+$/.test(s) },
  CODE93: { label: 'Code 93', rule: `Code 93 takes ${C39_RULE}`, test: (s) => /^[0-9A-Z\-. $/+%]+$/.test(s) },
  ITF: { label: 'ITF (interleaved 2 of 5)', rule: 'ITF takes an even number of digits.', test: (s) => /^(\d\d)+$/.test(s) },
  ITF14: { label: 'ITF-14', rule: 'ITF-14 takes 13 digits (the check digit is added) or 14 digits with a correct check digit.', test: (s) => /^\d{13}$/.test(s) || (/^\d{14}$/.test(s) && gs1CheckDigit(s.slice(0, 13)) === Number(s[13])) },
  MSI: { label: 'MSI (no check digit)', rule: 'MSI takes digits only.', test: (s) => /^\d+$/.test(s) },
  MSI10: { label: 'MSI with Mod 10 check', rule: 'MSI takes digits only.', test: (s) => /^\d+$/.test(s) },
  MSI11: { label: 'MSI with Mod 11 check', rule: 'MSI takes digits only.', test: (s) => /^\d+$/.test(s) },
  MSI1010: { label: 'MSI with two Mod 10 checks', rule: 'MSI takes digits only.', test: (s) => /^\d+$/.test(s) },
  MSI1110: { label: 'MSI with Mod 11 and Mod 10 checks', rule: 'MSI takes digits only.', test: (s) => /^\d+$/.test(s) },
  codabar: { label: 'Codabar', rule: 'Codabar takes digits and - $ : / . +, optionally wrapped in a start and stop letter A to D.', test: (s) => /^[A-D]?[0-9\-$:/.+]+[A-D]?$/.test(s) },
  pharmacode: { label: 'Pharmacode', rule: 'Pharmacode takes a whole number from 3 to 131070.', test: (s) => /^\d+$/.test(s) && Number(s) >= 3 && Number(s) <= 131070 },
  EAN13: { label: 'EAN-13', rule: '' }, EAN8: { label: 'EAN-8', rule: '' }, UPC: { label: 'UPC-A', rule: '' }, UPCE: { label: 'UPC-E', rule: '' },
};

const barOptions: OptionSpec[] = [
  { id: 'bar', label: 'Bar width', kind: 'number', default: 2, min: 1, max: 8, step: 1, unit: 'px', help: 'Width of the narrowest bar in the PNG. The whole barcode gets wider as this goes up.' },
  { id: 'height', label: 'Bar height', kind: 'number', default: 100, min: 20, max: 600, step: 5, unit: 'px' },
  { id: 'margin', label: 'Margin', kind: 'number', default: 10, min: 0, max: 100, step: 1, unit: 'px', help: 'Blank space around the bars. Scanners need some on the left and right.' },
  { id: 'text', label: 'Show the digits below', kind: 'toggle', default: true },
  { id: 'fg', label: 'Bar colour', kind: 'color', default: '#000000' },
  { id: 'bg', label: 'Background', kind: 'color', default: '#ffffff' },
];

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

async function symbolOutput(id: string, raw: string, opt: Record<string, any>, details: KvRow[] = []): Promise<Output> {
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

const symbolLook: OptionSpec[] = [
  { id: 'scale', label: 'Module size', kind: 'number', default: 3, min: 1, max: 20, step: 1, unit: 'px', help: 'Width of the narrowest bar or of one dot in the PNG. The SVG and PDF scale to any size.' },
  { id: 'margin', label: 'Margin', kind: 'number', default: 4, min: 0, max: 60, step: 1, unit: 'px', help: 'Blank space around the symbol, multiplied by the module size. Scanners need a clear border.' },
  { id: 'rotate', label: 'Rotation', kind: 'select', default: 'N', choices: [{ value: 'N', label: 'None' }, { value: 'R', label: '90° clockwise' }, { value: 'I', label: '180°' }, { value: 'L', label: '90° anticlockwise' }] },
  { id: 'fg', label: 'Code colour', kind: 'color', default: '#000000' },
  { id: 'bg', label: 'Background', kind: 'color', default: '#ffffff' },
  { id: 'clear', label: 'Transparent background', kind: 'toggle' },
];
const isType = (...ids: string[]) => (o: Record<string, any>) => ids.includes(String(o.type));
const LINEAR_GS1 = ['gs1-128', 'sscc18', 'databaromni', 'databartruncated', 'databarlimited', 'databarexpanded'];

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

export default defineTool({
  id: 'codes', name: 'QR and Barcodes', category: 'utilities', icon: 'QrCode',
  description: 'Make styled QR codes for links, Wi-Fi, contacts, email, SMS, calls, locations, calendar events and UPI payments, retail and stock barcodes with their check digits, and print-ready label sheets of codes from a list, as PNG, SVG and PDF. Everything is made on this device.',
  keywords: ['qr', 'barcode', 'code', 'logo qr', 'upi qr', 'labels', 'barcode generator free', 'gs1 barcode', 'ean 13 generator'],
  modes: [
    { id: 'qr-generator', name: 'QR code',
      help: {
        summary: 'Makes a QR code, the square barcode that phone cameras read. It can hold a web link, plain text, a ready-to-send email or text message, a phone number, a map location, a calendar event or a UPI payment request, and you can style it and put a logo in the centre.',
        steps: [
          'Choose the kind of content and fill in its fields.',
          'Optional: set the size, colours and dot style, and add a logo picture.',
          'Open Details and check that Test read says Passed.',
          'Download the PNG for screens, or the SVG or PDF for print.',
        ],
        notes: [
          'The content is stored in the code itself. It does not pass through any server, never expires and cannot be tracked, but it also cannot be changed after printing.',
          'The more text a code holds, the smaller its squares become. Keep links short for codes that will be printed small.',
          'Adding a logo raises error correction to High so the covered part can be recovered, which makes the code denser. Keep the logo at 25 % or less.',
          'Styled dots, pale colours, gradients and logos all make a code harder to read. Check the Test read row under Details, and scan a printed sample with a phone before printing in bulk.',
          'Web address adds https:// if you leave it off. Event times are read in this device\'s time zone. UPI payment codes are for Indian payment apps, with the amount in rupees.',
          'With a gradient, the PDF holds a picture of the code instead of vector shapes.',
        ],
      },
      description: 'A QR code for a link, text, email, text message, phone call, map location, calendar event or UPI payment, with dot and corner styles, gradient colours and an optional logo, as PNG, SVG and PDF. The finished picture is read back to confirm it scans.',
      keywords: ['qr code maker', 'link to qr', 'url qr', 'logo', 'gradient', 'email qr', 'sms qr', 'phone qr', 'location qr', 'geo', 'event qr', 'calendar', 'upi', 'payment qr', 'bhim'],
      inputs: logoInput, options: [...contentOptions, ...qrOptions],
      run: (ctx) => {
        const { text, name } = qrContent(ctx.opt);
        const multi = /[\r\n]/.test(text) || (ctx.opt.type ?? 'text') !== 'text';
        return qrOutput(text, ctx.opt, name, multi ? [{ title: 'Encoded text', output: { kind: 'code', value: text, filename: ctx.opt.type === 'event' ? 'event.ics' : undefined } }] : [], ctx.files?.logo?.[0]);
      } },

    { id: 'wifi-qr', name: 'Wi-Fi QR code',
      help: {
        summary: 'Makes a QR code that connects a phone to a Wi-Fi network when scanned, so guests do not have to type the password. Print it for a home, office, cafe or rental.',
        steps: [
          'Enter the network name exactly as it appears, including capitals and spaces.',
          'Enter the password and choose the security type. Most networks use WPA.',
          'Download the code and test it with a phone before printing.',
        ],
        example: { input: 'Network name Guest Network, password welcome-2026, security WPA', output: 'WIFI:T:WPA;S:Guest Network;P:welcome-2026;;', note: 'This is the text stored in the code, shown under Encoded text.' },
        notes: [
          'The password is stored in the code as readable text. Anyone who scans or photographs it can read it, so use it for a guest network and not one you need to keep private.',
          'A WPA password has 8 to 63 characters. Choose None for an open network with no password.',
          'Most phone cameras offer to join the network when they see the code. Some older phones need a QR reader app.',
          'Styled dots, pale colours, gradients and logos all make a code harder to read. Check the Test read row under Details, and scan a printed sample with a phone before printing in bulk.',
        ],
      },
      description: 'A QR code that lets a phone join a Wi-Fi network without typing the password. Made on this device only.', keywords: ['wifi', 'wireless password', 'guest network'],
      inputs: logoInput,
      options: [{ id: 'ssid', label: 'Network name (SSID)', kind: 'text', default: 'Guest Network' }, { id: 'password', label: 'Password', kind: 'text', default: 'welcome-2026' },
        { id: 'security', label: 'Security', kind: 'select', default: 'WPA', choices: [{ value: 'WPA', label: 'WPA / WPA2 / WPA3' }, { value: 'WEP', label: 'WEP' }, { value: 'nopass', label: 'None' }] },
        { id: 'hidden', label: 'Hidden network', kind: 'toggle', help: 'Turn on only if the router does not broadcast its name.' }, ...qrOptions],
      run: (ctx) => {
        const { opt } = ctx;
        const payload = wifiPayload(String(opt.ssid ?? ''), String(opt.password ?? ''), opt.security, !!opt.hidden);
        return qrOutput(payload, opt, `wifi-${String(opt.ssid).replace(/[^\w-]+/g, '_')}`, [{ title: 'Encoded text', output: { kind: 'code', value: payload } }], ctx.files?.logo?.[0]);
      } },

    { id: 'vcard-qr', name: 'Contact QR code',
      help: {
        summary: 'Makes a QR code that adds a person or business to a phone\'s contacts when scanned. The details are stored as a vCard, the standard contact card format (.vcf file). Use it on business cards, badges and email signatures.',
        steps: [
          'Fill in the details you want to share. A name or an organisation is required.',
          'Download the code, or open "vCard file" to save the same contact as contact.vcf for sending by email.',
        ],
        notes: [
          'Every field you fill in makes the code denser. For a small print such as a business card, keep to name, phone, email and website.',
          'The contact is stored in the code itself, so it cannot be updated after printing.',
          'A photo cannot be included. The address is saved as a work address.',
          'Styled dots, pale colours, gradients and logos all make a code harder to read. Check the Test read row under Details, and scan a printed sample with a phone before printing in bulk.',
        ],
      },
      description: 'A QR code that adds a contact to a phone’s address book, with the vCard file as well.', keywords: ['vcard', 'business card', 'contact card', 'vcf'],
      inputs: logoInput,
      options: [{ id: 'first', label: 'First name', kind: 'text', default: 'Alex' }, { id: 'last', label: 'Last name', kind: 'text', default: 'Morgan' },
        { id: 'org', label: 'Organisation', kind: 'text', default: 'Example Ltd' }, { id: 'title', label: 'Job title', kind: 'text', default: 'Product Designer' },
        { id: 'mobile', label: 'Mobile', kind: 'text', default: '+1 555 010 0199' }, { id: 'phone', label: 'Work phone', kind: 'text' },
        { id: 'email', label: 'Email', kind: 'text', default: 'alex@example.com' }, { id: 'url', label: 'Website', kind: 'text', default: 'https://example.com' },
        { id: 'street', label: 'Street', kind: 'text' }, { id: 'city', label: 'City', kind: 'text' }, { id: 'region', label: 'State or region', kind: 'text' }, { id: 'postcode', label: 'Postcode', kind: 'text' }, { id: 'country', label: 'Country', kind: 'text' },
        { id: 'note', label: 'Note', kind: 'text' }, ...qrOptions],
      run: (ctx) => {
        const card = vcard(ctx.opt as Contact);
        return qrOutput(card, ctx.opt, 'contact', [{ title: 'vCard file', output: { kind: 'code', value: card, filename: 'contact.vcf' } }], ctx.files?.logo?.[0]);
      } },

    { id: 'barcode-generator', name: 'Barcode',
      help: {
        summary: 'Draws a one-dimensional barcode, the row of bars read by laser and camera scanners, in the format you choose. Use Code 128 for general labels with letters and digits, ITF-14 for shipping cartons, and EAN or UPC for retail products.',
        steps: [
          'Enter the value and choose the format. Your scanner or the system you are labelling for decides which one.',
          'Read Details to see the check digit that was added or verified.',
          'Download the SVG or PDF for print, or the PNG for screens.',
        ],
        example: { input: 'Value 590123412345, format EAN-13', output: 'Encoded value 5901234123457\nCheck digit 7 (worked out and added for you)' },
        notes: [
          'A check digit is an extra character worked out from the others, so a scanner can detect a misread. It is added when you leave it off and verified when you include it.',
          'Each format takes only certain characters. Code 128: any plain keyboard character, no accented letters. Code 39 and Code 93: capitals, digits, space and - . $ / + %. ITF: an even number of digits. MSI: digits. Codabar: digits and - $ : / . +. Pharmacode: a number from 3 to 131070.',
          'Codabar gets the start and stop letter A added when you do not give one.',
          'This draws the bars only. Product numbers for use in shops have to be issued by GS1, the organisation that allocates them.',
          'Print from the SVG or PDF so the bars stay sharp, and do not crop the blank margin at the sides.',
        ],
      },
      description: 'Barcodes in Code 128, Code 39, Code 93, ITF and ITF-14, MSI, Codabar, Pharmacode, EAN, UPC-A and UPC-E, as PNG, SVG and vector PDF. Check digits are added, or verified when you include them.',
      keywords: ['code 128', 'code 39', 'code 93', 'itf-14', 'codabar', 'msi', 'pharmacode', 'upc-e', 'label', 'check digit', 'mod 43', 'mod 10'],
      options: [{ id: 'value', label: 'Value', kind: 'text', default: 'DEVVY-2026-0042' },
        { id: 'format', label: 'Format', kind: 'select', default: 'CODE128', choices: Object.entries(FORMATS).map(([value, f]) => ({ value, label: f.label })) },
        { id: 'mod43', label: 'Add a Mod 43 check character', kind: 'toggle', help: 'Optional in Code 39. Some industries (health care, defence, automotive labels) require it.', showIf: (o) => o.format === 'CODE39' },
        { id: 'hasCheck', label: 'The value already ends with its check', kind: 'toggle', help: 'Verify the check instead of adding one.', showIf: (o) => (o.format === 'CODE39' && !!o.mod43) || /^MSI1/.test(String(o.format)) },
        ...barOptions],
      run: ({ opt }) => { const p = planBarcode(opt.value, String(opt.format), { mod43: !!opt.mod43, hasCheck: !!opt.hasCheck }); return barcodeOutput(p.value, p.format, opt, p.details, p.more); } },

    { id: 'barcode-2d', name: '2D barcode',
      help: {
        summary: 'Draws a two-dimensional barcode: Data Matrix, PDF417, Aztec, MaxiCode, Micro QR, rMQR, Han Xin, DotCode and the stacked codes Code 16K and Codablock F. These hold far more than a row of bars and are what part marking, boarding passes, ID cards, tickets and parcel labels use.',
        steps: [
          'Choose the type your scanner or the receiving system asks for, and enter the value.',
          'Set the options that appear for that type, such as the Data Matrix shape, PDF417 columns and error correction, or the MaxiCode mode.',
          'Download the SVG or PDF for print, or the PNG for screens.',
        ],
        example: { input: 'Type Data Matrix, value DEVVY-2026-0042', output: 'A 16 x 16 module square Data Matrix symbol as PNG, SVG and PDF' },
        notes: [
          'Data Matrix: small square or rectangular symbols for parts and electronics. "Rectangle, extended sizes" uses the newer DMRE sizes, which older scanners may not read.',
          'PDF417: a wide stacked symbol used on boarding passes, driving licences and shipping labels. More columns make it wider and shorter. Error correction 0 to 8: each level doubles the repair data. Compact PDF417 drops the right-hand columns to save width; use it only where the label is clean.',
          'Aztec: needs no blank border, so it suits tickets and phone screens. Compact holds up to about 90 characters. A rune is a tiny symbol holding a number from 0 to 255.',
          'MaxiCode: the hexagon code on UPS parcels. Modes 2 (numeric postcode, up to 9 digits) and 3 (letters and digits, up to 6) carry the postcode, 3-digit ISO country number and 3-digit service class in a protected part; mode 4 is free text; mode 5 is free text with stronger error correction; mode 6 programs a scanner. MaxiCode has one fixed size, about 28 x 27 mm, and must be printed at that size.',
          'Micro QR holds very little (35 digits at most) and has one corner marker. rMQR is a strip-shaped QR code for narrow spaces; pick a size large enough for the value.',
          'The QR code mode on this screen is the place for ordinary QR codes: it adds content types, colours and a logo.',
          'A value that does not fit or uses characters the type cannot hold is refused with the reason.',
          'Check a printed sample with the scanner you will use. The Barcode scanner screen in this app reads Data Matrix, PDF417, Aztec, MaxiCode, Micro QR and rMQR, but not DotCode, Han Xin, Code 16K or Codablock F.',
        ],
      },
      description: 'Data Matrix, PDF417, MicroPDF417, Aztec, MaxiCode, Micro QR, rMQR, Han Xin, DotCode, Code 16K and Codablock F as PNG, SVG and vector PDF, each with its own options.',
      keywords: ['data matrix', 'datamatrix', 'pdf417', 'aztec', 'maxicode', 'micro qr', 'rmqr', 'han xin', 'dotcode', 'code 16k', 'codablock', '2d barcode', 'matrix code', 'boarding pass'],
      options: [
        { id: 'type', label: 'Type', kind: 'select', default: 'datamatrix', choices: choicesFor('2d') },
        { id: 'value', label: 'Value', kind: 'text', multiline: true, default: 'DEVVY-2026-0042' },
        { id: 'dmShape', label: 'Shape', kind: 'select', default: 'square', choices: [{ value: 'square', label: 'Square' }, { value: 'rectangle', label: 'Rectangle' }, { value: 'dmre', label: 'Rectangle, extended sizes (DMRE)' }], showIf: isType('datamatrix') },
        { id: 'columns', label: 'Columns', kind: 'number', default: 0, min: 0, max: 30, step: 1, help: 'Data columns across. 0 chooses automatically. PDF417 takes 1 to 30, MicroPDF417 1 to 4.', showIf: isType('pdf417', 'micropdf417') },
        { id: 'pdfEc', label: 'Error correction', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Automatic (by amount of data)' }, ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: String(n), label: `Level ${n} (${2 ** (n + 1)} repair codewords)` }))], showIf: isType('pdf417') },
        { id: 'rowHeight', label: 'Row height', kind: 'number', default: 3, min: 2, max: 10, step: 1, unit: 'modules', help: 'Height of each row as a multiple of the module width. 3 is the usual minimum for reliable reading.', showIf: isType('pdf417') },
        { id: 'compact', label: 'Compact PDF417 (truncated)', kind: 'toggle', showIf: isType('pdf417') },
        { id: 'aztec', label: 'Format', kind: 'select', default: 'full', choices: [{ value: 'full', label: 'Automatic (compact when it fits)' }, { value: 'compact', label: 'Compact only' }, { value: 'rune', label: 'Rune (a number 0 to 255)' }], showIf: isType('azteccode') },
        { id: 'aztecEc', label: 'Error correction', kind: 'range', default: 23, min: 5, max: 95, step: 1, unit: '%', help: 'Share of the symbol given to repair data. 23 % is the standard recommendation.', showIf: (o) => o.type === 'azteccode' && o.aztec !== 'rune' },
        { id: 'maxiMode', label: 'Mode', kind: 'select', default: '4', choices: [{ value: '4', label: '4: free text' }, { value: '5', label: '5: free text, stronger error correction' }, { value: '2', label: '2: carrier label, numeric postcode' }, { value: '3', label: '3: carrier label, letters-and-digits postcode' }, { value: '6', label: '6: scanner programming' }], showIf: isType('maxicode') },
        { id: 'maxiPost', label: 'Postcode', kind: 'text', default: '152382802', help: 'Mode 2: up to 9 digits. Mode 3: up to 6 letters and digits.', showIf: (o) => o.type === 'maxicode' && (o.maxiMode === '2' || o.maxiMode === '3') },
        { id: 'maxiCountry', label: 'Country (ISO 3166 number)', kind: 'text', default: '840', help: 'Three digits: 840 is the United States, 826 the United Kingdom, 276 Germany, 356 India.', showIf: (o) => o.type === 'maxicode' && (o.maxiMode === '2' || o.maxiMode === '3') },
        { id: 'maxiService', label: 'Service class', kind: 'text', default: '001', help: 'Three digits set by the carrier.', showIf: (o) => o.type === 'maxicode' && (o.maxiMode === '2' || o.maxiMode === '3') },
        { id: 'qrEc', label: 'Error correction', kind: 'select', default: 'M', choices: [{ value: 'L', label: 'Low (7 %)' }, { value: 'M', label: 'Medium (15 %)' }, { value: 'Q', label: 'Quartile (25 %)' }, { value: 'H', label: 'High (30 %)' }], help: 'Micro QR offers fewer levels at its smallest sizes; a level that does not fit is refused.', showIf: isType('qrcode', 'microqrcode') },
        { id: 'rmqr', label: 'Size (rows x columns)', kind: 'select', default: 'R13x77', choices: RMQR_SIZES.map((v) => ({ value: v, label: v.slice(1).replace('x', ' x ') })), showIf: isType('rectangularmicroqrcode') },
        ...symbolLook],
      run: ({ opt }) => symbolOutput(String(opt.type), opt.value, opt) },

    { id: 'gs1-barcode', name: 'GS1 barcode',
      help: {
        summary: 'Draws the barcodes of the GS1 system, which carry labelled data rather than one number: GS1-128 for cartons and pallets, GS1 DataBar for fresh food and coupons, GS1 Data Matrix for medicines and medical devices, and GS1 QR. Each piece of data is introduced by an application identifier (AI), a 2 to 4 digit code that says what follows, such as (01) product number, (10) batch, (17) expiry date.',
        steps: [
          'Choose the symbol your trading partner or regulation asks for.',
          'Type the data as application identifiers in brackets, each followed by its value: (01)09521234543213(17)271231(10)ABC123.',
          'Read Details: each identifier is named and its value shown readably (dates as year-month-day, weights with their decimal point).',
          'Download the SVG or PDF for print.',
        ],
        example: { input: '(01)09521234543213(17)271231(10)ABC123', output: '(01) GTIN (product number): 09521234543213\n(17) Expiry date: 2027-12-31\n(10) Batch or lot: ABC123' },
        notes: [
          'The data is checked against the GS1 rules before drawing: unknown identifiers, wrong lengths, a wrong GTIN or SSCC check digit, an impossible date and identifiers that may not appear together are refused with the reason.',
          'Dates are YYMMDD. A day of 00 means the end of the month. Identifiers such as (3103) carry the number of decimal places in their last digit: (3103)000123 is 0.123 kg.',
          'The brackets are not encoded. Variable-length values are closed with the FNC1 separator automatically where the next identifier needs it.',
          'GS1 DataBar Omnidirectional, Truncated, Stacked and Limited hold a GTIN only, written as (01) and 14 digits. Limited needs a GTIN that starts with 0 or 1. Expanded and Expanded Stacked take other identifiers too; "Segments per row" sets how wide the stacked form is.',
          'SSCC-18 takes (00) and 17 digits and adds the check digit, or 18 digits and verifies it.',
          'Details names about 100 common identifiers. One that is valid but not in that list is still drawn and marked as not in the built-in list.',
          'Product and company numbers must be issued by GS1. This tool draws the symbol; it does not allocate numbers.',
        ],
      },
      description: 'GS1-128, SSCC-18, the GS1 DataBar family, GS1 Data Matrix, GS1 QR and GS1 DotCode from application identifiers such as (01)…(17)…(10)…, checked against the GS1 rules.',
      keywords: ['gs1-128', 'ean-128', 'ucc-128', 'application identifier', 'ai', 'gtin', 'sscc', 'databar', 'rss-14', 'gs1 datamatrix', 'gs1 qr', 'batch', 'expiry', 'udi', 'fnc1'],
      options: [
        { id: 'type', label: 'Symbol', kind: 'select', default: 'gs1-128', choices: choicesFor('gs1') },
        { id: 'value', label: 'GS1 data', kind: 'text', multiline: true, default: '(01)09521234543213(17)271231(10)ABC123', help: 'Application identifiers in brackets, each followed by its value.' },
        { id: 'height', label: 'Bar height', kind: 'number', default: 100, min: 20, max: 1200, step: 5, unit: 'px', help: 'Height of the bars in the PNG. On a printed GS1-128 carton label the bars are normally 32 mm tall.', showIf: (o) => LINEAR_GS1.includes(String(o.type)) },
        { id: 'text', label: 'Show the data below the bars', kind: 'toggle', default: true, showIf: (o) => LINEAR_GS1.includes(String(o.type)) },
        { id: 'segments', label: 'Segments per row', kind: 'number', default: 4, min: 2, max: 22, step: 2, help: 'An even number. Fewer segments make a narrower, taller symbol.', showIf: isType('databarexpandedstacked') },
        { id: 'qrEc', label: 'Error correction', kind: 'select', default: 'M', choices: [{ value: 'L', label: 'Low (7 %)' }, { value: 'M', label: 'Medium (15 %)' }, { value: 'Q', label: 'Quartile (25 %)' }, { value: 'H', label: 'High (30 %)' }], showIf: isType('gs1qrcode') },
        ...symbolLook],
      run: async ({ opt }) => {
        const v = String(opt.value ?? '').trim();
        if (!v) throw new Idle('Enter GS1 data such as (01)09521234543213');
        return symbolOutput(String(opt.type), v, opt, gs1Rows(v));
      } },

    { id: 'postal-barcode', name: 'Postal barcode',
      help: {
        summary: 'Draws the barcodes that postal services print on envelopes and parcels to sort mail by machine: USPS Intelligent Mail, POSTNET and PLANET, Royal Mail 4-State and Mailmark, PostNL KIX, Australia Post, Japan Post, and Deutsche Post Identcode and Leitcode.',
        steps: [
          'Choose the postal code type and enter the value in the form shown under the Value box for that type.',
          'Download the SVG or PDF and place it on the mail piece at the size the postal service specifies.',
        ],
        example: { input: 'Type USPS POSTNET, value 012345678', output: 'A POSTNET symbol for ZIP+4 01234-5678 with its check digit added' },
        notes: [
          'USPS Intelligent Mail: 20 digits (2-digit barcode identifier whose second digit is 0 to 4, 3-digit service type, 6 or 9-digit mailer ID, then the serial number), followed by the ZIP code as 0, 5, 9 or 11 digits.',
          'POSTNET takes a 5, 9 or 11-digit ZIP code; PLANET takes 11 or 13 digits. Both get their check digit added. USPS replaced them with Intelligent Mail in 2013; use them only for systems that still ask for them.',
          'Royal Mail 4-State (RM4SCC): the postcode without its space followed by the two-character delivery point, in capitals. KIX is the Dutch form of the same code without a check character.',
          'Australia Post: a 2-digit format code (11 standard, 59 customer barcode 2, 62 customer barcode 3, 45 reply paid), the 8-digit delivery point identifier, then customer text for formats 59 and 62.',
          'Identcode takes 11 digits and Leitcode 13; the check digit is added. With 12 or 14 digits it is used as given.',
          'These symbols have exact printed sizes and positions set by each postal service. The drawing is to the standard proportions; check the service’s specification before a mailing.',
          'The Barcode scanner screen in this app does not read 4-state postal codes.',
        ],
      },
      description: 'USPS Intelligent Mail, POSTNET and PLANET, Royal Mail 4-State and Mailmark, PostNL KIX, Australia Post, Japan Post, Deutsche Post Identcode and Leitcode.',
      keywords: ['intelligent mail', 'imb', 'onecode', 'postnet', 'planet', 'rm4scc', 'royal mail', 'mailmark', 'kix', 'australia post', 'japan post', 'identcode', 'leitcode', 'usps', 'zip', '4-state'],
      options: [
        { id: 'type', label: 'Type', kind: 'select', default: 'onecode', choices: choicesFor('postal') },
        { id: 'value', label: 'Value', kind: 'text', default: '0123456709498765432101234567891', help: 'Intelligent Mail: 20 digits then the ZIP code. POSTNET: 5, 9 or 11 digits. Royal Mail and KIX: capitals and digits without spaces. Identcode: 11 digits. Leitcode: 13 digits.' },
        { id: 'mailmark', label: 'Mailmark size', kind: 'select', default: '9', choices: [{ value: '7', label: 'Type 7 (24 x 24 modules)' }, { value: '9', label: 'Type 9 (32 x 32 modules)' }, { value: '29', label: 'Type 29 (16 x 48 modules)' }], showIf: isType('mailmark') },
        { id: 'text', label: 'Show the value below', kind: 'toggle', default: false, showIf: (o) => o.type !== 'mailmark' },
        { id: 'height', label: 'Bar height', kind: 'number', default: 100, min: 20, max: 1200, step: 5, unit: 'px', showIf: isType('identcode', 'leitcode') },
        ...symbolLook],
      run: ({ opt }) => symbolOutput(String(opt.type), String(opt.value ?? '').trim(), opt) },

    { id: 'barcode-labels', name: 'Label sheet from a list', live: false,
      description: 'Barcodes or QR codes with text, one label per row of a CSV or Excel list, laid out on Avery and A4 label sheets, thermal roll sizes or your own grid, as a print-ready PDF.',
      keywords: ['bulk barcode generator', 'bulk qr code generator', 'barcode labels', 'print barcode labels from excel', 'avery 5160 template', 'avery l7160', 'label sheet', 'address labels from excel', 'mailing labels', 'asset tag qr code generator', 'asset tags', 'thermal label', '50x25', '4x6 label', 'sticker sheet', 'csv to barcode', 'excel to qr'],
      help: {
        summary: 'Turns a list into a sheet of labels to print: each row becomes a label with a barcode or QR code and a few lines of text, placed exactly on an Avery or A4 label sheet, a thermal roll label or a grid you measure yourself. Use it for stock and shelf labels, asset tags, QR stickers and address labels.',
        steps: [
          'Add a CSV, Excel or JSON file, or paste CSV with a header row. Press Sample to see one.',
          'Choose the label sheet. Thermal sizes make one label per page, for label printers such as Zebra, TSC or Brother.',
          'Choose the code type and say what goes in it, such as {sku} or https://example.com/asset/{id}. Leave it empty to use the first column.',
          'Write the text lines, one per line, such as {name} and Price {price}. Leave it empty to print the other columns.',
          'Press Run and download the PDF. Print it at 100 % (Actual size), never Fit to page, so the labels line up.',
        ],
        example: { input: 'sku,name\nSKU-10001,Blue mug\nSKU-10002,Green mug', output: 'A PDF with two labels on the first L7160 sheet: a QR code holding SKU-10001 next to the text "Blue mug", and the same for SKU-10002.' },
        notes: [
          'Placeholders name a column in curly braces: {name}. Capitals, spaces and punctuation in column names are ignored, so {employee id} finds "Employee_ID". {n} is the row number. Filters change a value: {name|upper}, {code|first:6}, {date|date:DD-MM-YYYY}.',
          'Copies prints each row several times. Copies from a column takes the count from that column instead, for example a quantity.',
          'Labels already used on the first sheet: the number of positions to leave blank at the top left, so a partly used sheet can go back in the printer. Positions are counted along each row.',
          'Codes are drawn as vector shapes, so they stay sharp on any printer. Linear barcodes stretch to the label width; keep them wide enough for your scanner (about 0.25 mm per bar or more). A value a code cannot hold, such as letters in an EAN-13, is listed under Problems and that label is left without a code.',
          'Text shrinks to fit the label, down to 4 pt. Characters the built-in fonts do not have print as question marks.',
          'Check the first sheet on plain paper held against a label sheet before printing a whole batch. Printers differ by a millimetre or so; the custom grid lets you adjust the margins.',
          'Everything is made on this device; the list is not uploaded.',
        ],
      },
      inputs: [
        { id: 'data', kind: 'file', accept: '.csv,.tsv,.txt,.xlsx,.xlsm,.xls,.ods,.json', label: 'List (CSV, Excel or JSON)', hint: 'One label per row. The first row names the columns.' },
        { id: 'src', kind: 'code', language: 'csv', label: 'Or paste CSV', sample: SAMPLE_LABELS, placeholder: 'sku,name\nSKU-1,Blue mug' },
      ],
      options: [
        { id: 'template', label: 'Label sheet', kind: 'select', default: 'avery-l7160', choices: [...LABEL_TEMPLATES.map((t) => ({ value: t.id, label: t.label })), { value: 'custom', label: 'Custom grid (measure your sheet)' }] },
        { id: 'page', label: 'Page size', kind: 'select', default: 'a4', choices: [{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'US Letter' }, { value: 'a5', label: 'A5' }, { value: 'legal', label: 'US Legal' }, { value: 'custom', label: 'Custom' }], showIf: (o) => o.template === 'custom' },
        { id: 'pageW', label: 'Page width', kind: 'number', default: 210, min: 10, unit: 'mm', showIf: (o) => o.template === 'custom' && o.page === 'custom' },
        { id: 'pageH', label: 'Page height', kind: 'number', default: 297, min: 10, unit: 'mm', showIf: (o) => o.template === 'custom' && o.page === 'custom' },
        { id: 'cols', label: 'Labels across', kind: 'number', default: 3, min: 1, max: 20, step: 1, showIf: (o) => o.template === 'custom' },
        { id: 'rows', label: 'Labels down', kind: 'number', default: 8, min: 1, max: 40, step: 1, showIf: (o) => o.template === 'custom' },
        { id: 'w', label: 'Label width', kind: 'number', default: 70, min: 5, step: 0.1, unit: 'mm', showIf: (o) => o.template === 'custom' },
        { id: 'h', label: 'Label height', kind: 'number', default: 37, min: 5, step: 0.1, unit: 'mm', showIf: (o) => o.template === 'custom' },
        { id: 'top', label: 'Top margin', kind: 'number', default: 0.5, min: 0, step: 0.1, unit: 'mm', showIf: (o) => o.template === 'custom' },
        { id: 'left', label: 'Left margin', kind: 'number', default: 0, min: 0, step: 0.1, unit: 'mm', showIf: (o) => o.template === 'custom' },
        { id: 'gapX', label: 'Gap between columns', kind: 'number', default: 0, min: 0, step: 0.1, unit: 'mm', showIf: (o) => o.template === 'custom' },
        { id: 'gapY', label: 'Gap between rows', kind: 'number', default: 0, min: 0, step: 0.1, unit: 'mm', showIf: (o) => o.template === 'custom' },
        { id: 'type', label: 'Code', kind: 'select', default: 'qrcode', choices: CODE_TYPES.map(({ value, label }) => ({ value, label })) },
        { id: 'code', label: 'Code value', kind: 'text', default: '', placeholder: '{sku}  (empty: the first column)', help: 'Columns in curly braces. Text around them is kept, for example https://example.com/asset/{id}.', showIf: (o) => o.type !== 'none' },
        { id: 'text', label: 'Text lines', kind: 'text', multiline: true, default: '', placeholder: '{name}\nPrice {price}', help: 'One line per line. Empty: the other columns, up to three.' },
        { id: 'humanText', label: 'Print the value under the bars', kind: 'toggle', default: true, showIf: (o) => !['qrcode', 'datamatrix', 'none'].includes(o.type) },
        { id: 'layout', label: 'Code position', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Automatic' }, { value: 'side', label: 'Code on the left, text on the right' }, { value: 'stack', label: 'Code on top, text below' }], showIf: (o) => o.type !== 'none' },
        { id: 'fontSize', label: 'Text size', kind: 'number', default: 10, min: 4, max: 72, step: 0.5, unit: 'pt', help: 'The largest size; longer text is made smaller to fit.' },
        { id: 'align', label: 'Text alignment', kind: 'select', default: 'center', choices: [{ value: 'center', label: 'Centred' }, { value: 'left', label: 'Left' }] },
        { id: 'bold', label: 'Bold text', kind: 'toggle', default: false },
        { id: 'copies', label: 'Copies of each row', kind: 'number', default: 1, min: 1, max: 1000, step: 1 },
        { id: 'copiesColumn', label: 'Copies from a column', kind: 'text', default: '', placeholder: 'qty  (optional)', help: 'The name of a column holding how many labels each row needs. Overrides Copies.' },
        { id: 'skip', label: 'Labels already used on the first sheet', kind: 'number', default: 0, min: 0, step: 1 },
        { id: 'pad', label: 'Inner margin', kind: 'number', default: 2, min: 0, max: 20, step: 0.5, unit: 'mm', help: 'Blank space kept inside each label edge.' },
        { id: 'outline', label: 'Draw label outlines', kind: 'toggle', default: false, help: 'Thin grey borders: useful on a test print on plain paper, and as cut lines.' },
      ],
      run: async (ctx) => {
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
      } },

    { id: 'ean-barcode', name: 'EAN barcode',
      help: {
        summary: 'Draws an EAN barcode, the product code on retail goods in most of the world (also called GTIN). EAN-13 has 13 digits; EAN-8 is a short 8-digit form for small packs. Books use it too, as ISBN.',
        steps: [
          'Type the digits. Leave the last (check) digit off to have it worked out, or include it to have it checked.',
          'Read Details for the check digit, then download the SVG or PDF for print.',
        ],
        example: { input: '590123412345', output: 'Encoded value 5901234123457\nCheck digit 7 (worked out and added for you)' },
        notes: [
          'The check digit is worked out by weighting the digits 3 and 1 in turn from the right, adding them up, and taking what is needed to reach the next multiple of 10.',
          'If the last digit of a full code is wrong you get an error naming the digit it should be, which usually points to a typing mistake.',
          'The length decides the type: 7 or 8 digits make EAN-8, 12 or 13 make EAN-13. Spaces and hyphens are ignored.',
          'Details also says when a number is an ISBN (starts 978 or 979), an ISSN (977) or an in-store code (starts with 2).',
          'To sell in shops, the number has to be issued to you by GS1. This tool only draws it.',
        ],
      },
      description: 'EAN-13 and EAN-8 retail barcodes. The check digit is added if you leave it off and verified if you include it.', keywords: ['ean-13', 'ean-8', 'gtin', 'isbn barcode', 'check digit'],
      options: [{ id: 'value', label: 'Digits', kind: 'text', default: '590123412345', help: '12 or 13 digits for EAN-13, 7 or 8 for EAN-8.' }, ...barOptions],
      run: ({ opt }) => { const c = checkEan(opt.value); return barcodeOutput(c.code, c.kind === 'EAN-13' ? 'EAN13' : 'EAN8', opt, [...checkRows(c), ...eanNotes(c.code)]); } },

    { id: 'upc-barcode', name: 'UPC barcode',
      help: {
        summary: 'Draws a UPC barcode, the 12-digit product code used on retail goods in the United States and Canada (UPC-A), or its compressed 8-digit form for small packs (UPC-E).',
        steps: [
          'Type the digits. For UPC-A, enter 11 digits to have the check digit added, or all 12 to have it checked.',
          'For the short form, set Symbol to UPC-E. You can enter the UPC-E digits, or a full UPC-A number to have it shortened.',
        ],
        example: { input: '03600029145', output: 'Encoded value 036000291452\nCheck digit 2 (worked out and added for you)' },
        notes: [
          'UPC-E is not a different number. It is the same UPC-A number with a run of zeros squeezed out, so only numbers with zeros in the right places have one. Details shows the full UPC-A number it stands for.',
          'UPC-E takes 6 digits, 7 (a leading 0 or 1, then 6 digits) or 8 with the check digit.',
          'A UPC-A number is the same as an EAN-13 with a 0 in front. Details shows that form.',
          'To sell in shops, the number has to be issued to you by GS1. This tool only draws it.',
        ],
      },
      description: 'UPC-A barcodes as used on products in North America, or the short UPC-E form, with the check digit added or verified.', keywords: ['upc-a', 'upc-e', 'gtin-12', 'product code', 'check digit'],
      options: [{ id: 'value', label: 'Digits', kind: 'text', default: '03600029145', help: 'UPC-A: 11 digits, or 12 with the check digit. UPC-E: 6, 7 or 8 digits.' },
        { id: 'kind', label: 'Symbol', kind: 'select', default: 'A', choices: [{ value: 'A', label: 'UPC-A' }, { value: 'E', label: 'UPC-E (short form)' }] }, ...barOptions],
      run: ({ opt }) => {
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
      } },
  ],
});
