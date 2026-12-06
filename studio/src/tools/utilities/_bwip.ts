/**
 * Two-dimensional, GS1 and postal barcodes, drawn with bwip-js (Barcode Writer in Pure PostScript, MIT).
 * This file holds the list of symbologies with the options each one takes, GS1 element-string parsing for the
 * Details panel, and plain-English versions of the library's error messages.
 */
import type { KvRow } from '~/core/types';

export interface Symbology {
  id: string; label: string; group: '2d' | 'gs1' | 'postal';
  /** A value that draws, shown as the placeholder and used by the tests. */
  sample: string;
  /** What the value has to look like. */
  rule: string;
  /** True for symbols made of bars with a height the user sets. */
  linear?: boolean;
  /** True when the symbol can print its value underneath. */
  text?: boolean;
}

export const SYMBOLOGIES: Symbology[] = [
  { id: 'datamatrix', label: 'Data Matrix', group: '2d', sample: 'DEVVY-2026-0042', rule: 'Any text. Up to 2,335 letters and digits, or 1,556 bytes.' },
  { id: 'pdf417', label: 'PDF417', group: '2d', sample: 'DEVVY-2026-0042 Boarding pass or ID data', rule: 'Any text. Up to about 1,850 letters or 2,710 digits.' },
  { id: 'micropdf417', label: 'MicroPDF417', group: '2d', sample: 'DEVVY-0042', rule: 'Any text. Up to about 250 letters or 366 digits.' },
  { id: 'azteccode', label: 'Aztec', group: '2d', sample: 'DEVVY-2026-0042', rule: 'Any text. Up to about 3,000 letters or 3,800 digits. A rune holds a number from 0 to 255.' },
  { id: 'maxicode', label: 'MaxiCode', group: '2d', sample: 'DEVVY parcel 0042', rule: 'Up to about 93 characters. Modes 2 and 3 also need a postcode, country and service class.' },
  { id: 'qrcode', label: 'QR code (plain)', group: '2d', sample: 'https://example.com', rule: 'Any text. The QR code mode on this screen adds styles, logos and content types.' },
  { id: 'microqrcode', label: 'Micro QR code', group: '2d', sample: '0042', rule: 'Up to 35 digits or 21 letters and digits.' },
  { id: 'rectangularmicroqrcode', label: 'rMQR (rectangular Micro QR)', group: '2d', sample: 'DEVVY-0042', rule: 'Up to 361 digits or 219 letters and digits, depending on the size chosen.' },
  { id: 'hanxin', label: 'Han Xin', group: '2d', sample: 'DEVVY-2026-0042', rule: 'Any text, including Chinese (GB 18030).' },
  { id: 'dotcode', label: 'DotCode', group: '2d', sample: 'DEVVY-0042', rule: 'Any text. Made for high-speed inkjet and laser marking.' },
  { id: 'code16k', label: 'Code 16K (stacked)', group: '2d', sample: 'DEVVY-0042', rule: 'Plain keyboard characters, up to 77.' },
  { id: 'codablockf', label: 'Codablock F (stacked)', group: '2d', sample: 'DEVVY-2026-0042', rule: 'Plain keyboard characters.' },

  { id: 'gs1-128', label: 'GS1-128', group: 'gs1', linear: true, text: true, sample: '(01)09521234543213(17)271231(10)ABC123', rule: 'GS1 element strings: each application identifier in brackets, then its value. At most 48 characters.' },
  { id: 'sscc18', label: 'SSCC-18 (logistics unit)', group: 'gs1', linear: true, text: true, sample: '(00)09521234567890123', rule: '(00) and 17 digits (the check digit is added) or 18 digits (it is verified).' },
  { id: 'databaromni', label: 'GS1 DataBar Omnidirectional', group: 'gs1', linear: true, text: true, sample: '(01)09521234543213', rule: '(01) and a 14-digit GTIN.' },
  { id: 'databarstacked', label: 'GS1 DataBar Stacked', group: 'gs1', sample: '(01)09521234543213', rule: '(01) and a 14-digit GTIN.' },
  { id: 'databarstackedomni', label: 'GS1 DataBar Stacked Omnidirectional', group: 'gs1', sample: '(01)09521234543213', rule: '(01) and a 14-digit GTIN.' },
  { id: 'databartruncated', label: 'GS1 DataBar Truncated', group: 'gs1', linear: true, text: true, sample: '(01)09521234543213', rule: '(01) and a 14-digit GTIN.' },
  { id: 'databarlimited', label: 'GS1 DataBar Limited', group: 'gs1', linear: true, text: true, sample: '(01)09521234543213', rule: '(01) and a 14-digit GTIN that starts with 0 or 1.' },
  { id: 'databarexpanded', label: 'GS1 DataBar Expanded', group: 'gs1', linear: true, text: true, sample: '(01)09521234543213(3103)000123', rule: 'GS1 element strings, up to 74 digits or 41 letters.' },
  { id: 'databarexpandedstacked', label: 'GS1 DataBar Expanded Stacked', group: 'gs1', sample: '(01)09521234543213(3103)000123', rule: 'GS1 element strings, up to 74 digits or 41 letters.' },
  { id: 'gs1datamatrix', label: 'GS1 Data Matrix', group: 'gs1', sample: '(01)09521234543213(17)271231(10)ABC123(21)SN0042', rule: 'GS1 element strings.' },
  { id: 'gs1qrcode', label: 'GS1 QR code', group: 'gs1', sample: '(01)09521234543213(8200)https://example.com', rule: 'GS1 element strings.' },
  { id: 'gs1dotcode', label: 'GS1 DotCode', group: 'gs1', sample: '(01)09521234543213(10)ABC123', rule: 'GS1 element strings.' },

  { id: 'onecode', label: 'USPS Intelligent Mail (IMb)', group: 'postal', text: true, sample: '0123456709498765432101234567891', rule: '20 digits of tracking code, then a ZIP code of 0, 5, 9 or 11 digits. The second digit must be 0 to 4.' },
  { id: 'postnet', label: 'USPS POSTNET', group: 'postal', text: true, sample: '012345678', rule: 'A ZIP code of 5, 9 or 11 digits. The check digit is added.' },
  { id: 'planet', label: 'USPS PLANET', group: 'postal', text: true, sample: '01234567890', rule: '11 or 13 digits. The check digit is added.' },
  { id: 'royalmail', label: 'Royal Mail 4-State (RM4SCC)', group: 'postal', text: true, sample: 'LE28HS9Z', rule: 'Capital letters and digits: the postcode and delivery point, no spaces. The check character is added.' },
  { id: 'mailmark', label: 'Royal Mail Mailmark (2D)', group: 'postal', sample: 'JGB 012100123412345678AB19XY1A 0             www.xyz.com', rule: 'The 45-character Mailmark data, then optional customer text.' },
  { id: 'kix', label: 'PostNL KIX', group: 'postal', text: true, sample: '1231FZ13XHS', rule: 'Capital letters and digits: postcode, house number and addition.' },
  { id: 'auspost', label: 'Australia Post 4-State', group: 'postal', text: true, sample: '5956439111ABA 9', rule: 'A 2-digit format code (11, 45, 59 or 62), the 8-digit delivery point, then optional customer text.' },
  { id: 'japanpost', label: 'Japan Post 4-State', group: 'postal', text: true, sample: '6540123789-A-K-Z', rule: 'A 7-digit postcode followed by the address digits, letters and hyphens.' },
  { id: 'identcode', label: 'Deutsche Post Identcode', group: 'postal', linear: true, text: true, sample: '563102430313', rule: '11 digits (the check digit is added) or 12 digits.' },
  { id: 'leitcode', label: 'Deutsche Post Leitcode', group: 'postal', linear: true, text: true, sample: '21348075016401', rule: '13 digits (the check digit is added) or 14 digits.' },
];
export const symbology = (id: string): Symbology => SYMBOLOGIES.find((s) => s.id === id) ?? SYMBOLOGIES[0];
export const choicesFor = (group: Symbology['group']) => SYMBOLOGIES.filter((s) => s.group === group).map((s) => ({ value: s.id, label: s.label }));

export const RMQR_SIZES = ['R7x43', 'R7x59', 'R7x77', 'R7x99', 'R7x139', 'R9x43', 'R9x59', 'R9x77', 'R9x99', 'R9x139', 'R11x27', 'R11x43', 'R11x59', 'R11x77', 'R11x99', 'R11x139',
  'R13x27', 'R13x43', 'R13x59', 'R13x77', 'R13x99', 'R13x139', 'R15x43', 'R15x59', 'R15x77', 'R15x99', 'R15x139', 'R17x43', 'R17x59', 'R17x77', 'R17x99', 'R17x139'];

/** The bwip-js options for a symbology and the values on the form. Only options that the symbology takes are set. */
export function bwipOptions(id: string, value: string, o: Record<string, any>): Record<string, unknown> {
  const s = symbology(id);
  const colour = (v: unknown, fallback: string) => (/^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : fallback).slice(1);
  const scale = Math.max(1, Math.min(20, Math.round(Number(o.scale) || 3)));
  const pad = Math.max(0, Math.min(60, Math.round(Number(o.margin ?? 4))));
  const out: Record<string, unknown> = { bcid: id, text: value, scale, paddingwidth: pad, paddingheight: pad, barcolor: colour(o.fg, '#000000'), rotate: ['N', 'R', 'I', 'L'].includes(o.rotate) ? o.rotate : 'N' };
  if (!o.clear) out.backgroundcolor = colour(o.bg, '#ffffff');
  // bwip-js takes the bar height in millimetres at 72 px per inch, times the scale; the form gives pixels.
  if (s.linear) out.height = Math.max(20, Math.min(1200, Number(o.height) || 100)) * 25.4 / 72 / scale;
  if (s.text && o.text !== false) { out.includetext = true; out.textxalign = 'center'; }
  if (id === 'datamatrix') {
    if (o.dmShape === 'rectangle') out.format = 'rectangle';
    if (o.dmShape === 'dmre') { out.format = 'rectangle'; out.dmre = true; }
  } else if (id === 'pdf417') {
    const cols = Math.round(Number(o.columns) || 0);
    if (cols >= 1 && cols <= 30) out.columns = cols;
    if (o.pdfEc !== undefined && o.pdfEc !== 'auto') out.eclevel = Number(o.pdfEc);
    out.rowmult = Math.max(2, Math.min(10, Number(o.rowHeight) || 3));
    if (o.compact) out.bcid = 'pdf417compact';
  } else if (id === 'micropdf417') {
    const cols = Math.round(Number(o.columns) || 0);
    if (cols >= 1 && cols <= 4) out.columns = cols;
  } else if (id === 'azteccode') {
    if (o.aztec === 'compact') out.format = 'compact';
    else if (o.aztec === 'rune') { out.bcid = 'aztecrune'; }
    if (o.aztec !== 'rune') out.eclevel = Math.max(5, Math.min(95, Number(o.aztecEc) || 23));
  } else if (id === 'maxicode') {
    const mode = [2, 3, 4, 5, 6].includes(Number(o.maxiMode)) ? Number(o.maxiMode) : 4;
    out.mode = mode;
    if (mode === 2 || mode === 3) {
      const three = (v: unknown) => String(v ?? '').replace(/\D/g, '').padStart(3, '0').slice(-3);
      const post = String(o.maxiPost ?? '').replace(mode === 2 ? /\D/g : /[^0-9A-Za-z ]/g, '').toUpperCase();
      // Postcode, country and service class travel in the primary message; the text is the secondary message.
      out.text = `${post}^029${three(o.maxiCountry)}^029${three(o.maxiService)}^029${value.replace(/\^/g, '^094')}`;
      out.parse = true;
    }
  } else if (id === 'qrcode' || id === 'microqrcode' || id === 'gs1qrcode') {
    if (['L', 'M', 'Q', 'H'].includes(o.qrEc)) out.eclevel = o.qrEc;
  } else if (id === 'rectangularmicroqrcode') {
    out.version = RMQR_SIZES.includes(o.rmqr) ? o.rmqr : 'R13x77';
  } else if (id === 'mailmark') {
    out.type = ['7', '9', '29'].includes(String(o.mailmark)) ? String(o.mailmark) : '9';
  } else if (id === 'databarexpandedstacked') {
    out.segments = Math.max(2, Math.min(22, Math.round((Number(o.segments) || 4) / 2) * 2));
  }
  return out;
}

/** The library's error, in words a person can act on. */
export function bwipError(e: unknown, s: Symbology): string {
  const raw = String((e as Error)?.message ?? e);
  const m = /^bwipp?\.([A-Za-z0-9]+)(?:#\d+)?:\s*(.*)$/s.exec(raw);
  const detail = (m ? m[2] : raw).trim().replace(/\.$/, '');
  return `This value cannot be drawn as ${s.label}: ${detail || 'the value is not valid for this code'}. ${s.rule}`;
}

// ---------- GS1 element strings ----------

/** [title, kind]: kind "date" is YYMMDD; "dN" marks an identifier whose 4th digit is the number of decimal places. */
const AIS: Record<string, [string, string?]> = {
  '00': ['SSCC (logistics unit)'], '01': ['GTIN (product number)'], '02': ['GTIN of contained items'], '10': ['Batch or lot'], '11': ['Production date', 'date'], '12': ['Due date', 'date'],
  '13': ['Packaging date', 'date'], '15': ['Best before date', 'date'], '16': ['Sell by date', 'date'], '17': ['Expiry date', 'date'], '20': ['Variant'], '21': ['Serial number'], '22': ['Consumer product variant'],
  '235': ['Third-party controlled serial (TPX)'], '240': ['Additional product identification'], '241': ['Customer part number'], '242': ['Made-to-order variation'], '243': ['Packaging component number'],
  '250': ['Secondary serial number'], '251': ['Reference to source entity'], '253': ['Global Document Type Identifier'], '254': ['GLN extension'], '255': ['Global Coupon Number'],
  '30': ['Variable count'], '37': ['Count of contained items'],
  '310': ['Net weight, kg', 'd'], '311': ['Length, m', 'd'], '312': ['Width, m', 'd'], '313': ['Height, m', 'd'], '314': ['Area, m²', 'd'], '315': ['Net volume, l', 'd'], '316': ['Net volume, m³', 'd'],
  '320': ['Net weight, lb', 'd'], '330': ['Gross weight, kg', 'd'], '340': ['Gross weight, lb', 'd'], '390': ['Amount payable', 'd'], '391': ['Amount payable with currency', 'd'], '392': ['Price', 'd'], '393': ['Price with currency', 'd'],
  '400': ['Customer purchase order number'], '401': ['Consignment number (GINC)'], '402': ['Shipment number (GSIN)'], '403': ['Routing code'],
  '410': ['Ship to (GLN)'], '411': ['Bill to (GLN)'], '412': ['Purchased from (GLN)'], '413': ['Ship for (GLN)'], '414': ['Physical location (GLN)'], '415': ['Invoicing party (GLN)'], '416': ['Production location (GLN)'],
  '420': ['Ship-to postcode'], '421': ['Ship-to postcode with country'], '422': ['Country of origin'], '423': ['Country of initial processing'], '424': ['Country of processing'], '426': ['Country of full process'],
  '7001': ['NATO stock number'], '7003': ['Expiry date and time'], '7007': ['Harvest date'], '8001': ['Roll products'], '8002': ['Mobile phone identifier'], '8003': ['Returnable asset (GRAI)'], '8004': ['Individual asset (GIAI)'],
  '8005': ['Price per unit'], '8006': ['Piece of a trade item (ITIP)'], '8008': ['Production date and time'], '8010': ['Component / part identifier'], '8012': ['Software version'], '8013': ['Global Model Number'],
  '8017': ['Service relation, provider (GSRN)'], '8018': ['Service relation, recipient (GSRN)'], '8020': ['Payment slip reference'], '8200': ['Extended packaging URL'],
  '90': ['Mutually agreed information'], '91': ['Company internal'], '92': ['Company internal'], '93': ['Company internal'], '94': ['Company internal'], '95': ['Company internal'], '96': ['Company internal'], '97': ['Company internal'], '98': ['Company internal'], '99': ['Company internal'],
};

export interface Gs1Element { ai: string; value: string; title: string; shown: string }
/** Split "(01)0952…(10)ABC" into its elements, with the name of each identifier and dates and decimals made readable. */
export function parseGs1(text: string): Gs1Element[] {
  const src = text.trim();
  if (!src.startsWith('(')) throw new Error('GS1 data starts with an application identifier in brackets, for example (01)09521234543213.');
  const out: Gs1Element[] = [];
  const re = /\((\d{2,4})\)([^(]*)/g;
  let m: RegExpExecArray | null, end = 0;
  while ((m = re.exec(src))) {
    if (m.index !== end) break;
    end = re.lastIndex;
    const ai = m[1], value = m[2];
    if (!value) throw new Error(`Application identifier (${ai}) has no value after it.`);
    const known = AIS[ai] ?? (ai.length === 4 ? AIS[ai.slice(0, 3)] : undefined);
    let shown = value;
    if (known?.[1] === 'date' && /^\d{6}$/.test(value)) {
      const yy = Number(value.slice(0, 2)), year = yy >= 51 ? 1900 + yy : 2000 + yy;
      shown = `${year}-${value.slice(2, 4)}-${value.slice(4, 6) === '00' ? 'end of month' : value.slice(4, 6)}`;
    } else if (known?.[1] === 'd' && ai.length === 4 && /^\d+$/.test(value)) {
      const places = Number(ai[3]);
      const digits = ai.startsWith('391') || ai.startsWith('393') ? value.slice(3) : value;
      const n = (Number(digits) / 10 ** places).toFixed(places);
      shown = ai.startsWith('391') || ai.startsWith('393') ? `${n} (currency ${value.slice(0, 3)})` : n;
    }
    out.push({ ai, value, title: known?.[0] ?? 'Application identifier not in the built-in list', shown });
  }
  if (!out.length || end !== src.length) throw new Error('GS1 data is written as (identifier)value pairs, for example (01)09521234543213(10)ABC123. Put every identifier in brackets.');
  return out;
}
export const gs1Rows = (text: string): KvRow[] => parseGs1(text).map((e) => ({ label: `(${e.ai}) ${e.title}`, value: e.shown, hint: e.shown !== e.value ? `Encoded as ${e.value}` : undefined }));

/** Width and height in px from the viewBox of an SVG that bwip-js drew. */
export function svgSize(svg: string): { width: number; height: number } {
  const m = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  return { width: m ? Number(m[1]) : 0, height: m ? Number(m[2]) : 0 };
}
