/**
 * Files to the workbook model.
 *
 * .xlsx / .xlsm: SheetJS reads values, formulas, number formats, merges, column widths and row
 * heights. SheetJS (community build) does not read fonts, fills, borders, alignment or frozen
 * panes, so those are read here from the workbook's own XML (styles.xml, the sheet views).
 * Charts, pictures, defined names and the print set-up of an .xlsx are read from its XML too;
 * cell comments come from SheetJS.
 * .xls: values, formulas, formats, merges, widths, comments, and the cell fills SheetJS exposes.
 * .ods: the same, plus fonts, fills, alignment and borders read from the file's own styles.
 */
import { unzipSync, strFromU8 } from 'fflate';
import { withAstralCharacters } from './xml-chars';
import { XMLParser } from 'fast-xml-parser';
import * as XLSX from 'xlsx';
import { DEFAULT_COLS, DEFAULT_ROWS, excelWidthToPx, isDateFormat, parseRange, parseRef, ptToPx, type LCell, type LSheet, type Workbook } from './model';
import { chartsOf } from './charts';
import { bytesDataUrl, gridComment, gridImage, itemBox, readChartXml, readDrawingXml, sameSeries } from './xlsx-parts';
import { ICON_SETS } from './xlsx-write';
import { MARGIN_PRESETS, PAPER, type PageSize, type PrintSettings } from './print';

/* ---------------------------------- styles.xml ---------------------------------- */

interface Xf { numFmtId: number; fontId: number; fillId: number; borderId: number; alignment?: Record<string, string>; applyAlignment?: boolean }
interface FontDef { b?: boolean; i?: boolean; strike?: boolean; u?: boolean; sz?: number; color?: string; name?: string }
interface BorderDef { left?: Side; right?: Side; top?: Side; bottom?: Side }
interface Side { style: number; color: string }
export interface StyleSheet { xfs: Xf[]; fonts: FontDef[]; fills: (string | undefined)[]; borders: BorderDef[]; numFmts: Map<number, string>; defaultFont: FontDef; dxfs: { textColor?: string; cellColor?: string }[] }

const arr = <T,>(v: T | T[] | undefined | null): T[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', parseAttributeValue: false, parseTagValue: false, trimValues: false, removeNSPrefix: true });
const flag = (node: any) => node !== undefined && node !== null && (typeof node !== 'object' || (node.val !== '0' && node.val !== 'false'));

const INDEXED = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF',
  '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080', '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF',
  '000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF', '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99',
  '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696', '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333'];
/** Office theme colours in the order theme indexes use (lt1, dk1, lt2, dk2, accent1..6, hlink, folHlink). */
const OFFICE_THEME = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47', '0563C1', '954F72'];

export function parseTheme(text: string | undefined): string[] {
  if (!text) return OFFICE_THEME;
  try {
    const scheme = xml.parse(text)?.theme?.themeElements?.clrScheme;
    if (!scheme) return OFFICE_THEME;
    const pick = (n: any): string | undefined => n?.srgbClr?.val ?? n?.sysClr?.lastClr;
    const order = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
    return order.map((k, i) => String(pick(scheme[k]) ?? OFFICE_THEME[i]).toUpperCase());
  } catch { return OFFICE_THEME; }
}

/** Apply an Excel tint (-1..1) to RRGGBB by adjusting luminance in HLS, as Excel does. */
export function applyTint(hex: string, tint: number): string {
  if (!tint) return hex;
  const r = parseInt(hex.slice(0, 2), 16) / 255; const g = parseInt(hex.slice(2, 4), 16) / 255; const b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b); const min = Math.min(r, g, b);
  let h = 0; let s = 0; let l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
  const hue = (p: number, q: number, t: number) => { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; };
  let rr = l; let gg = l; let bb = l;
  if (s !== 0) { const q = l < 0.5 ? l * (1 + s) : l + s - l * s; const p = 2 * l - q; rr = hue(p, q, h + 1 / 3); gg = hue(p, q, h); bb = hue(p, q, h - 1 / 3); }
  return [rr, gg, bb].map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}

function colour(node: any, theme: string[]): string | undefined {
  if (!node || typeof node !== 'object') return undefined;
  if (node.rgb) { const v = String(node.rgb); return `#${(v.length === 8 ? v.slice(2) : v).toUpperCase()}`; }
  if (node.theme !== undefined) { const base = theme[Number(node.theme)]; return base ? `#${applyTint(base, Number(node.tint ?? 0))}` : undefined; }
  if (node.indexed !== undefined) { const v = INDEXED[Number(node.indexed)]; return v ? `#${v}` : undefined; }
  return undefined;
}

const BORDER_STYLES: Record<string, number> = { thin: 1, hair: 2, dotted: 3, dashed: 4, dashDot: 5, dashDotDot: 6, double: 7, medium: 8, mediumDashed: 9, mediumDashDot: 10, mediumDashDotDot: 11, slantDashDot: 12, thick: 13 };

export function parseStyles(text: string | undefined, theme: string[]): StyleSheet | null {
  if (!text) return null;
  let root: any;
  try { root = xml.parse(text)?.styleSheet; } catch { return null; }
  if (!root) return null;
  const numFmts = new Map<number, string>();
  for (const n of arr<any>(root.numFmts?.numFmt)) numFmts.set(Number(n.numFmtId), String(n.formatCode ?? 'General'));
  const fonts: FontDef[] = arr<any>(root.fonts?.font).map((f) => ({
    b: flag(f.b), i: flag(f.i), strike: flag(f.strike), u: f.u !== undefined && (typeof f.u !== 'object' || f.u.val !== 'none'),
    sz: f.sz?.val !== undefined ? Number(f.sz.val) : undefined, color: colour(f.color, theme), name: f.name?.val ?? f.rFont?.val,
  }));
  const fills = arr<any>(root.fills?.fill).map((f) => {
    const p = f.patternFill;
    if (!p || !p.patternType || p.patternType === 'none') return undefined;
    return colour(p.fgColor, theme) ?? (p.patternType === 'solid' ? colour(p.bgColor, theme) : undefined);
  });
  const side = (s: any): Side | undefined => (s && s.style && BORDER_STYLES[s.style] ? { style: BORDER_STYLES[s.style], color: colour(s.color, theme) ?? '#000000' } : undefined);
  const borders: BorderDef[] = arr<any>(root.borders?.border).map((b) => ({ left: side(b.left ?? b.start), right: side(b.right ?? b.end), top: side(b.top), bottom: side(b.bottom) }));
  const xfs: Xf[] = arr<any>(root.cellXfs?.xf).map((x) => ({
    numFmtId: Number(x.numFmtId ?? 0), fontId: Number(x.fontId ?? 0), fillId: Number(x.fillId ?? 0), borderId: Number(x.borderId ?? 0),
    alignment: x.alignment && typeof x.alignment === 'object' ? x.alignment : undefined,
  }));
  const dxfs = arr<any>(root.dxfs?.dxf).map((d) => ({ textColor: colour(d.font?.color, theme), cellColor: colour(d.fill?.patternFill?.bgColor, theme) ?? colour(d.fill?.patternFill?.fgColor, theme) }));
  return { xfs, fonts, fills, borders, numFmts, defaultFont: fonts[0] ?? {}, dxfs };
}

/** Style properties of the grid for a cell with style index `s`. */
function styleFor(sheet: StyleSheet, s: number, cache: Map<number, { cell: Partial<LCell>; border?: BorderDef }>) {
  const hit = cache.get(s);
  if (hit) return hit;
  const out: Partial<LCell> = {};
  const xf = sheet.xfs[s];
  let border: BorderDef | undefined;
  if (xf) {
    const f = sheet.fonts[xf.fontId];
    const base = sheet.defaultFont;
    if (f) {
      if (f.b) out.bl = 1;
      if (f.i) out.it = 1;
      if (f.strike) out.cl = 1;
      if (f.u) out.un = 1;
      if (f.sz && f.sz !== base.sz) out.fs = f.sz;
      if (f.color && f.color !== '#000000' && (xf.fontId !== 0)) out.fc = f.color;
      if (f.name && f.name !== base.name) out.ff = f.name;
    }
    const fill = sheet.fills[xf.fillId];
    if (fill) out.bg = fill;
    const a = xf.alignment;
    if (a) {
      if (a.horizontal === 'center' || a.horizontal === 'centerContinuous') out.ht = 0; else if (a.horizontal === 'left') out.ht = 1; else if (a.horizontal === 'right') out.ht = 2;
      if (a.vertical === 'center') out.vt = 0; else if (a.vertical === 'top') out.vt = 1; else if (a.vertical === 'bottom') out.vt = 2;
      if (a.wrapText === '1' || a.wrapText === 'true') out.tb = 2;
      const rot = Number(a.textRotation ?? 0);
      if (rot === 255) out.tr = 3; else if (rot === 45) out.tr = 1; else if (rot === 135) out.tr = 2; else if (rot === 90) out.tr = 4; else if (rot === 180) out.tr = 5;
      else if (rot > 0 && rot <= 180) out.rt = rot;
    }
    const b = sheet.borders[xf.borderId];
    if (b && (b.left || b.right || b.top || b.bottom)) border = b;
  }
  const res = { cell: out, border };
  cache.set(s, res);
  return res;
}

/* ---------------------------------- sheet XML ---------------------------------- */

interface SheetExtras {
  styleOf: Map<string, number>;
  frozen?: LSheet['frozen'];
  showGridLines?: boolean;
  tabColor?: string;
  zoom?: number;
  hyperlinks: { ref: string; target?: string; location?: string; tooltip?: string }[];
  validations: { sqref: string; type: string; operator?: string; f1?: string; f2?: string; prompt?: string; allowBlank?: boolean }[];
  conditional: { sqref: string; rule: string; inner: string }[];
  print?: Partial<PrintSettings>;
}

const attr = (tag: string, name: string): string | undefined => { const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag); return m ? decodeXml(m[1]) : undefined; };
const decodeXml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');

export function frozenFromPane(xSplit: number, ySplit: number): LSheet['frozen'] {
  if (xSplit > 0 && ySplit > 0) return xSplit === 1 && ySplit === 1 ? { type: 'both' } : { type: 'rangeBoth', range: { row_focus: ySplit - 1, column_focus: xSplit - 1 } };
  if (ySplit > 0) return ySplit === 1 ? { type: 'row' } : { type: 'rangeRow', range: { row_focus: ySplit - 1, column_focus: 0 } };
  if (xSplit > 0) return xSplit === 1 ? { type: 'column' } : { type: 'rangeColumn', range: { row_focus: 0, column_focus: xSplit - 1 } };
  return undefined;
}

export function parseSheetXml(text: string, rels: Map<string, string>, theme: string[]): SheetExtras {
  const out: SheetExtras = { styleOf: new Map(), hyperlinks: [], validations: [], conditional: [] };
  const dataStart = text.indexOf('<sheetData');
  const head = dataStart >= 0 ? text.slice(0, dataStart) : text;
  const dataEnd = text.lastIndexOf('</sheetData>');
  const tail = dataEnd >= 0 ? text.slice(dataEnd) : '';

  const view = /<sheetView\b[^>]*>/.exec(head)?.[0];
  if (view) {
    if (attr(view, 'showGridLines') === '0' || attr(view, 'showGridLines') === 'false') out.showGridLines = false;
    const z = Number(attr(view, 'zoomScale'));
    if (z && z !== 100) out.zoom = z / 100;
  }
  const pane = /<pane\b[^>]*>/.exec(head)?.[0];
  if (pane && /frozen/i.test(attr(pane, 'state') ?? '')) out.frozen = frozenFromPane(Number(attr(pane, 'xSplit') ?? 0), Number(attr(pane, 'ySplit') ?? 0));
  const tab = /<tabColor\b[^>]*>/.exec(head)?.[0];
  if (tab) out.tabColor = colour({ rgb: attr(tab, 'rgb'), theme: attr(tab, 'theme'), tint: attr(tab, 'tint'), indexed: attr(tab, 'indexed') }, theme);

  // Style index of every styled cell. A scan is much faster than a full parse on big sheets.
  const cellTag = /<c\b([^>]*?)\/?>/g;
  const body = dataStart >= 0 ? text.slice(dataStart, dataEnd >= 0 ? dataEnd : undefined) : '';
  for (let m = cellTag.exec(body); m; m = cellTag.exec(body)) {
    const s = /\ss="(\d+)"/.exec(m[1]);
    if (!s || s[1] === '0') continue;
    const r = /\sr="([A-Z]+\d+)"/.exec(m[1]);
    if (r) out.styleOf.set(r[1], Number(s[1]));
  }

  // Page set-up.
  const setup = /<pageSetup\b[^>]*>/.exec(tail)?.[0];
  const options = /<printOptions\b[^>]*>/.exec(tail)?.[0];
  if (setup || options) {
    const print: Partial<PrintSettings> = {};
    if (setup) {
      const paper = Number(attr(setup, 'paperSize'));
      const size = (Object.keys(PAPER) as PageSize[]).find((k) => PAPER[k].excel === paper);
      if (size) print.pageSize = size;
      print.landscape = attr(setup, 'orientation') === 'landscape';
      const fitPage = /<pageSetUpPr\b[^>]*fitToPage="(1|true)"/.test(head);
      const sc = Number(attr(setup, 'scale'));
      if (fitPage) print.scale = attr(setup, 'fitToHeight') === '0' ? 'fit-width' : 'fit-page';
      else if (sc && sc !== 100) print.scale = sc;
    }
    if (options) { print.gridlines = attr(options, 'gridLines') === '1'; print.headings = attr(options, 'headings') === '1'; }
    const margins = /<pageMargins\b[^>]*>/.exec(tail)?.[0];
    if (margins) { const mm = (k: string, d: number) => { const v = Number(attr(margins, k)); return isFinite(v) && attr(margins, k) !== undefined ? Math.round(v * 25.4 * 10) / 10 : d; }; print.margins = { top: mm('top', MARGIN_PRESETS.normal.top), right: mm('right', MARGIN_PRESETS.normal.right), bottom: mm('bottom', MARGIN_PRESETS.normal.bottom), left: mm('left', MARGIN_PRESETS.normal.left) }; }
    const breaks = /<rowBreaks\b[^>]*>([\s\S]*?)<\/rowBreaks>/.exec(tail)?.[1];
    if (breaks) print.breaks = [...breaks.matchAll(/<brk\b[^>]*>/g)].map((b) => Number(attr(b[0], 'id'))).filter((n) => n > 0);
    out.print = print;
  }

  for (const m of tail.matchAll(/<hyperlink\b[^>]*>/g)) {
    const ref = attr(m[0], 'ref'); if (!ref) continue;
    const id = attr(m[0], 'r:id') ?? attr(m[0], 'id');
    out.hyperlinks.push({ ref, target: id ? rels.get(id) : undefined, location: attr(m[0], 'location'), tooltip: attr(m[0], 'tooltip') });
  }
  for (const m of tail.matchAll(/<conditionalFormatting\b([^>]*)>([\s\S]*?)<\/conditionalFormatting>/g)) {
    const sqref = attr(`<x ${m[1]}>`, 'sqref'); if (!sqref) continue;
    for (const r of m[2].matchAll(/<cfRule\b([^>]*?)(?:\/>|>([\s\S]*?)<\/cfRule>)/g)) out.conditional.push({ sqref, rule: `<x ${r[1]}>`, inner: r[2] ?? '' });
  }
  for (const m of tail.matchAll(/<dataValidation\b([^>]*)(?:\/>|>([\s\S]*?)<\/dataValidation>)/g)) {
    const tag = `<x ${m[1]}>`;
    const sqref = attr(tag, 'sqref'); if (!sqref) continue;
    const inner = m[2] ?? '';
    const f = (n: string) => { const x = new RegExp(`<formula${n}>([\\s\\S]*?)</formula${n}>`).exec(inner); return x ? decodeXml(x[1]) : undefined; };
    out.validations.push({ sqref, type: attr(tag, 'type') ?? 'none', operator: attr(tag, 'operator'), f1: f('1'), f2: f('2'), prompt: attr(tag, 'prompt'), allowBlank: attr(tag, 'allowBlank') === '1' });
  }
  return out;
}

/** An Excel conditional-format rule as one of the grid's, for the kinds the grid has. */
function conditionalFor(c: SheetExtras['conditional'][number], styles: StyleSheet | null, theme: string[]): Record<string, unknown> | null {
  const cellrange = c.sqref.split(/\s+/).map((p) => { const a = parseRange(p); return { row: [a.s.r, a.e.r], column: [a.s.c, a.e.c] }; });
  const type = attr(c.rule, 'type');
  const colors = [...c.inner.matchAll(/<color\b[^>]*>/g)].map((m) => colour({ rgb: attr(m[0], 'rgb'), theme: attr(m[0], 'theme'), tint: attr(m[0], 'tint'), indexed: attr(m[0], 'indexed') }, theme) ?? '#FFFFFF');
  if (type === 'colorScale' && colors.length >= 2) return { type: 'colorGradation', cellrange, format: [...colors].reverse() };
  if (type === 'dataBar' && colors.length) return { type: 'dataBar', cellrange, format: [colors[0], '#ffffff'] };
  const dxf = styles?.dxfs[Number(attr(c.rule, 'dxfId') ?? -1)];
  const format = { textColor: dxf?.textColor ?? '#000000', cellColor: dxf?.cellColor ?? '#ffffff' };
  const formulas = [...c.inner.matchAll(/<formula>([\s\S]*?)<\/formula>/g)].map((m) => { const t = decodeXml(m[1]); const q = /^"([\s\S]*)"$/.exec(t); return q ? q[1].replace(/""/g, '"') : isFinite(Number(t)) && t.trim() !== '' ? Number(t) : t; });
  const rule = (conditionName: string, conditionValue: unknown[]) => ({ type: 'default', cellrange, format, conditionName, conditionRange: [], conditionValue });
  const op = attr(c.rule, 'operator');
  if (type === 'iconSet') {
    const name = /<iconSet\b[^>]*>/.exec(c.inner)?.[0];
    const set = (name && attr(name, 'iconSet')) || '3TrafficLights1';
    const key = Object.keys(ICON_SETS).find((k) => ICON_SETS[k] === set);
    if (!key) return null;
    const [len, top, leftMin] = key.split('_');
    return { type: 'icons', cellrange, format: { len, leftMin, top } };
  }
  if (type === 'expression' && formulas.length) return rule('formula', [`=${String(formulas[0]).replace(/^=/, '')}`]);
  if (type === 'cellIs') {
    if (op === 'greaterThan' || op === 'lessThan' || op === 'equal') return rule(op, [formulas[0]]);
    if (op === 'between') return rule('betweenness', [formulas[0], formulas[1]]);
    return null;
  }
  if (type === 'containsText') return rule('textContains', [attr(c.rule, 'text') ?? '']);
  if (type === 'duplicateValues') return rule('duplicateValue', ['0']);
  if (type === 'uniqueValues') return rule('duplicateValue', ['1']);
  if (type === 'top10') return rule(`${attr(c.rule, 'bottom') === '1' ? 'last10' : 'top10'}${attr(c.rule, 'percent') === '1' ? '%' : ''}`, [Number(attr(c.rule, 'rank') ?? 10)]);
  if (type === 'aboveAverage') return attr(c.rule, 'aboveAverage') === '0' ? rule('SubAverage', ['SubAverage']) : rule('AboveAverage', ['AboveAverage']);
  return null;
}

const DV_OPERATORS: Record<string, string> = { between: 'bw', notBetween: 'nb', equal: 'eq', notEqual: 'ne', greaterThan: 'gt', lessThan: 'lt', greaterThanOrEqual: 'gte', lessThanOrEqual: 'lte' };
const DV_DATE_OPERATORS: Record<string, string> = { between: 'bw', notBetween: 'nb', equal: 'eq', notEqual: 'ne', greaterThan: 'af', lessThan: 'bf', greaterThanOrEqual: 'naf', lessThanOrEqual: 'nbf' };

function validationFor(v: SheetExtras['validations'][number]): Record<string, unknown> | null {
  const base = { type2: null as string | null, value1: '', value2: '', checked: false, remote: false, prohibitInput: true, hintShow: !!v.prompt, hintText: v.prompt ?? '' };
  const op = v.operator ?? 'between';
  switch (v.type) {
    case 'list': {
      const f = (v.f1 ?? '').trim();
      const literal = /^"([\s\S]*)"$/.exec(f);
      return { ...base, type: 'dropdown', value1: literal ? literal[1] : f.replace(/\$/g, '') };
    }
    case 'whole': return { ...base, type: 'number_integer', type2: DV_OPERATORS[op] ?? 'bw', value1: v.f1 ?? '', value2: v.f2 ?? '' };
    case 'decimal': return { ...base, type: 'number_decimal', type2: DV_OPERATORS[op] ?? 'bw', value1: v.f1 ?? '', value2: v.f2 ?? '' };
    case 'textLength': return { ...base, type: 'text_length', type2: DV_OPERATORS[op] ?? 'bw', value1: v.f1 ?? '', value2: v.f2 ?? '' };
    case 'date': return { ...base, type: 'date', type2: DV_DATE_OPERATORS[op] ?? 'bw', value1: serialToIso(v.f1), value2: serialToIso(v.f2) };
    default: return null;
  }
}
function serialToIso(v: string | undefined): string {
  const n = Number(v);
  if (!v || !isFinite(n)) return v ?? '';
  return new Date(Date.UTC(1899, 11, 30) + n * 86_400_000).toISOString().slice(0, 10);
}

/* ---------------------------------- workbook ---------------------------------- */

function unzipParts(bytes: Uint8Array): Record<string, string> | null {
  try {
    const files = unzipSync(bytes, { filter: (f) => /^xl\/(styles\.xml|workbook\.xml|_rels\/workbook\.xml\.rels|theme\/theme\d*\.xml|worksheets\/[^/]+\.xml|worksheets\/_rels\/[^/]+\.rels|drawings\/[^/]+\.xml|drawings\/_rels\/[^/]+\.rels|charts\/[^/]+\.xml)$/.test(f.name) });
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(files)) out[k] = strFromU8(v);
    return out;
  } catch { return null; }
}

function relsOf(text: string | undefined): Map<string, string> {
  const map = new Map<string, string>();
  if (!text) return map;
  for (const m of text.matchAll(/<Relationship\b[^>]*>/g)) { const id = attr(m[0], 'Id'); const t = attr(m[0], 'Target'); if (id && t) map.set(id, t); }
  return map;
}

/** Sheet name -> path of its XML part, from workbook.xml and its relationships. */
function sheetPaths(parts: Record<string, string>): Map<string, string> {
  const out = new Map<string, string>();
  const rels = relsOf(parts['xl/_rels/workbook.xml.rels']);
  for (const m of (parts['xl/workbook.xml'] ?? '').matchAll(/<sheet\b[^>]*>/g)) {
    const name = attr(m[0], 'name'); const id = attr(m[0], 'r:id');
    const target = id ? rels.get(id) : undefined;
    if (name && target) out.set(name, target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`);
  }
  return out;
}

/** A relationship target as a path inside the package. */
export function resolveTarget(basePart: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = basePart.split('/').slice(0, -1);
  for (const seg of target.split('/')) { if (seg === '..') parts.pop(); else if (seg !== '.' && seg !== '') parts.push(seg); }
  return parts.join('/');
}

/** Pictures and charts of a sheet, from its drawing part. */
function readDrawings(sheet: LSheet, sheetPath: string, parts: Record<string, string>, bytes: Uint8Array, warnings: string[]) {
  const relPath = sheetPath.replace(/([^/]+)$/, '_rels/$1.rels');
  const relText = parts[relPath];
  if (!relText) return;
  for (const m of relText.matchAll(/<Relationship\b[^>]*>/g)) {
    if (!/\/relationships\/drawing$/.test(attr(m[0], 'Type') ?? '')) continue;
    const drawingPath = resolveTarget(sheetPath, attr(m[0], 'Target') ?? '');
    const text = parts[drawingPath];
    if (!text) continue;
    const rels = relsOf(parts[drawingPath.replace(/([^/]+)$/, '_rels/$1.rels')]);
    const items = readDrawingXml(text);
    const media = new Map<string, string>();
    for (const it of items) if (it.kind === 'image') { const t = rels.get(it.rid); if (t) media.set(it.rid, resolveTarget(drawingPath, t)); }
    let blobs: Record<string, Uint8Array> = {};
    if (media.size) { const wanted = new Set(media.values()); try { blobs = unzipSync(bytes, { filter: (f) => wanted.has(f.name) }); } catch { blobs = {}; } }
    let skipped = 0;
    for (const it of items) {
      const box = itemBox(sheet, it);
      if (it.kind === 'image') {
        const path = media.get(it.rid); const data = path ? blobs[path] : undefined;
        if (!data || !path) continue;
        const images = ((sheet as any).images ??= {}) as Record<string, unknown>;
        images[`img_${Object.keys(images).length + 1}_${sheet.index}`] = gridImage({ src: bytesDataUrl(data, path.split('.').pop() ?? 'png'), ...box });
      } else {
        const target = rels.get(it.rid);
        const read = target ? readChartXml(parts[resolveTarget(drawingPath, target)] ?? '') : null;
        if (!read || (read.sheetName && read.sheetName !== sheet.name)) { skipped++; continue; }
        const chart = { ...read.chart, ...box };
        if (!sameSeries(sheet, chart, read.valueRefs)) warnings.push(`${sheet.name}: a chart's series are not one block of cells; it was rebuilt from ${chart.range} and may show more or fewer series than in Excel.`);
        (sheet as any).dvCharts = [...chartsOf(sheet), chart];
      }
    }
    if (skipped) warnings.push(`${sheet.name}: ${skipped} chart${skipped === 1 ? ' is' : 's are'} of a kind SheetVue does not draw (radar, stock, surface, bubble, or data on another sheet) and ${skipped === 1 ? 'was' : 'were'} left out.`);
  }
}

/* ---------------------------------- .ods styles ---------------------------------- */

const odsAttr = (tag: string, name: string): string | undefined => { const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag); return m ? decodeXml(m[1]) : undefined; };
const ODS_BORDER = (v: string | undefined) => { if (!v || v === 'none') return undefined; const m = /([\d.]+)(pt|mm|cm|in)?\s+(\w+)\s+(#[0-9a-fA-F]{6})/.exec(v); if (!m) return undefined; const pt = Number(m[1]) * (m[2] === 'mm' ? 2.835 : m[2] === 'cm' ? 28.35 : m[2] === 'in' ? 72 : 1); return { style: m[3] === 'double' ? 7 : m[3] === 'dashed' ? 4 : m[3] === 'dotted' ? 3 : pt >= 2 ? 13 : pt >= 1.2 ? 8 : 1, color: m[4].toUpperCase() }; };

/** Cell styles of an .ods file by sheet name: "r_c" -> the grid's style properties and borders. SheetJS does not read these. */
export function readOdsStyles(bytes: Uint8Array, limit: (sheet: string) => { rows: number; cols: number }): Map<string, Map<string, { cell: Partial<LCell>; border?: any }>> {
  const out = new Map<string, Map<string, { cell: Partial<LCell>; border?: any }>>();
  let content: string;
  try { const f = unzipSync(bytes, { filter: (x) => x.name === 'content.xml' })['content.xml']; if (!f) return out; content = strFromU8(f); } catch { return out; }
  const styles = new Map<string, { cell: Partial<LCell>; border?: any }>();
  for (const m of content.matchAll(/<style:style\b([^>]*)>([\s\S]*?)<\/style:style>/g)) {
    const head = `<x ${m[1]}>`;
    if (odsAttr(head, 'style:family') !== 'table-cell') continue;
    const name = odsAttr(head, 'style:name'); if (!name) continue;
    const cellP = /<style:table-cell-properties\b[^>]*>/.exec(m[2])?.[0] ?? ''; const textP = /<style:text-properties\b[^>]*>/.exec(m[2])?.[0] ?? ''; const paraP = /<style:paragraph-properties\b[^>]*>/.exec(m[2])?.[0] ?? '';
    const cell: Partial<LCell> = {};
    const bg = odsAttr(cellP, 'fo:background-color'); if (bg && /^#[0-9a-fA-F]{6}$/.test(bg)) cell.bg = bg.toUpperCase();
    if (odsAttr(textP, 'fo:font-weight') === 'bold') cell.bl = 1;
    if (odsAttr(textP, 'fo:font-style') === 'italic') cell.it = 1;
    const ul = odsAttr(textP, 'style:text-underline-style'); if (ul && ul !== 'none') cell.un = 1;
    const st = odsAttr(textP, 'style:text-line-through-style'); if (st && st !== 'none') cell.cl = 1;
    const fc = odsAttr(textP, 'fo:color'); if (fc && /^#[0-9a-fA-F]{6}$/.test(fc) && fc !== '#000000') cell.fc = fc.toUpperCase();
    const fs = /^([\d.]+)pt$/.exec(odsAttr(textP, 'fo:font-size') ?? ''); if (fs && Number(fs[1]) !== 10) cell.fs = Number(fs[1]);
    const ff = odsAttr(textP, 'style:font-name') ?? odsAttr(textP, 'fo:font-family'); if (ff) cell.ff = ff.replace(/^'|'$/g, '');
    const ta = odsAttr(paraP, 'fo:text-align'); if (ta === 'center') cell.ht = 0; else if (ta === 'start' || ta === 'left') cell.ht = 1; else if (ta === 'end' || ta === 'right') cell.ht = 2;
    const va = odsAttr(cellP, 'style:vertical-align'); if (va === 'middle') cell.vt = 0; else if (va === 'top') cell.vt = 1; else if (va === 'bottom') cell.vt = 2;
    if (odsAttr(cellP, 'fo:wrap-option') === 'wrap') cell.tb = 2;
    const all = ODS_BORDER(odsAttr(cellP, 'fo:border'));
    const border = { l: ODS_BORDER(odsAttr(cellP, 'fo:border-left')) ?? all, r: ODS_BORDER(odsAttr(cellP, 'fo:border-right')) ?? all, t: ODS_BORDER(odsAttr(cellP, 'fo:border-top')) ?? all, b: ODS_BORDER(odsAttr(cellP, 'fo:border-bottom')) ?? all };
    const hasBorder = border.l || border.r || border.t || border.b;
    if (Object.keys(cell).length || hasBorder) styles.set(name, { cell, border: hasBorder ? border : undefined });
  }
  if (!styles.size) return out;
  for (const t of content.matchAll(/<table:table\b([^>]*)>([\s\S]*?)<\/table:table>/g)) {
    const sheetName = odsAttr(`<x ${t[1]}>`, 'table:name'); if (!sheetName) continue;
    const max = limit(sheetName);
    const map = new Map<string, { cell: Partial<LCell>; border?: any }>();
    let r = 0; let c = 0; let rowRepeat = 1; let rowCells: [number, number, { cell: Partial<LCell>; border?: any }][] = [];
    for (const m of t[2].matchAll(/<table:table-row\b([^>]*?)(\/?)>|<\/table:table-row>|<table:(?:covered-)?table-cell\b([^>]*?)\/?>/g)) {
      if (m[0].startsWith('<table:table-row')) {
        rowRepeat = Number(odsAttr(`<x ${m[1]}>`, 'table:number-rows-repeated') ?? 1) || 1; c = 0; rowCells = [];
        if (m[2] === '/') r += rowRepeat;
      } else if (m[0] === '</table:table-row>') {
        for (let k = 0; k < rowRepeat && r + k <= max.rows; k++) for (const [c1, c2, st] of rowCells) for (let cc = c1; cc <= Math.min(c2, max.cols); cc++) map.set(`${r + k}_${cc}`, st);
        r += rowRepeat;
      } else {
        const tag = `<x ${m[3]}>`;
        const rep = Number(odsAttr(tag, 'table:number-columns-repeated') ?? 1) || 1;
        const st = styles.get(odsAttr(tag, 'table:style-name') ?? '');
        if (st && c <= max.cols) rowCells.push([c, c + rep - 1, st]);
        c += rep;
      }
      if (r > max.rows) break;
    }
    if (map.size) out.set(sheetName, map);
  }
  return out;
}

/** The fill colour in the cell-style object SheetJS gives for a format it reads no other styles from (.xls). */
export function sheetJsFill(style: any): string | undefined {
  const rgb = style && style.patternType && style.patternType !== 'none' ? style.fgColor?.rgb : undefined;
  return typeof rgb === 'string' && /^[0-9a-fA-F]{6}$/.test(rgb) && rgb.toUpperCase() !== 'FFFFFF' ? `#${rgb.toUpperCase()}` : undefined;
}

const typeOf = (cell: XLSX.CellObject, fmt: string): string => (cell.t === 'n' ? (isDateFormat(fmt) ? 'd' : 'n') : cell.t === 'b' ? 'b' : cell.t === 'e' ? 'e' : fmt === '@' ? 's' : 'g');

function convertSheet(ws: XLSX.WorkSheet, name: string, order: number, extras: SheetExtras | null, styles: StyleSheet | null, theme: string[], warnings: string[], ods?: Map<string, { cell: Partial<LCell>; border?: any }>): LSheet {
  const noStyles = !styles && !ods;
  const index = String(order);
  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
  const celldata: NonNullable<LSheet['celldata']> = [];
  const calcChain: any[] = [];
  const at = new Map<string, LCell>();
  const borderInfo: any[] = [];
  const cache = new Map<number, { cell: Partial<LCell>; border?: any }>();
  const put = (r: number, c: number, cell: LCell) => { at.set(`${r}_${c}`, cell); celldata.push({ r, c, v: cell }); };

  for (const key of Object.keys(ws)) {
    if (key[0] === '!') continue;
    const cell = ws[key] as XLSX.CellObject;
    const note = Array.isArray(cell?.c) && cell.c.length ? cell.c.map((x: any) => String(x?.t ?? '')).join('\n').trim() : '';
    // A formula saved without its result (openpyxl and other generators write <v></v>) reads as type 'z': it is still a formula.
    const noValue = cell ? cell.v === undefined || cell.t === 'z' : true;
    if (!cell || (noValue && !cell.f && !note && !(noStyles && sheetJsFill((cell as any).s)))) continue;
    const { r, c } = XLSX.utils.decode_cell(key);
    const fmt = typeof cell.z === 'string' ? cell.z : cell.z !== undefined ? XLSX.SSF.get_table()[cell.z as number] ?? 'General' : 'General';
    const value = noValue ? undefined : cell.v instanceof Date ? (cell.w ?? cell.v.toISOString()) : cell.t === 'e' ? (cell.w ?? '#ERROR!') : cell.v;
    const blank = noValue && !cell.f;
    // The grid calculates a formula with no saved result when it loads; until then it shows nothing.
    const kind = noValue ? (fmt === 'General' || fmt === '@' ? 'g' : isDateFormat(fmt) ? 'd' : 'n') : typeOf(cell, fmt);
    const entry: LCell = blank ? {} : { v: value as LCell['v'], m: noValue ? '' : cell.w ?? (value === undefined ? '' : String(value)), ct: { fa: fmt, t: kind } };
    if (note) entry.ps = gridComment(note);
    // Formats SheetJS reads no fonts or borders from (.xls): the cell fill is what it exposes.
    if (noStyles) { const bg = sheetJsFill((cell as any).s); if (bg) entry.bg = bg; }
    if (cell.f) {
      entry.f = `=${cell.f}`;
      calcChain.push({ r, c, index, func: [true, value, entry.f], color: 'w', parent: null, chidren: {}, times: 0 });
    }
    put(r, c, entry);
  }

  // Fonts, fills, alignment and borders, including on cells that hold no value.
  if (extras && styles) {
    for (const [ref, s] of extras.styleOf) {
      const { r, c } = parseRef(ref);
      const st = styleFor(styles, s, cache);
      const keys = Object.keys(st.cell);
      if (keys.length) {
        let cell = at.get(`${r}_${c}`);
        if (!cell) { cell = {}; put(r, c, cell); }
        Object.assign(cell, st.cell);
      }
      if (st.border) {
        const value: any = { row_index: r, col_index: c };
        if (st.border.left) value.l = st.border.left;
        if (st.border.right) value.r = st.border.right;
        if (st.border.top) value.t = st.border.top;
        if (st.border.bottom) value.b = st.border.bottom;
        borderInfo.push({ rangeType: 'cell', value });
      }
    }
  }

  if (ods) {
    for (const [key, st] of ods) {
      const [r, c] = key.split('_').map(Number);
      if (Object.keys(st.cell).length) { let cell = at.get(key); if (!cell) { cell = {}; put(r, c, cell); } Object.assign(cell, st.cell); }
      if (st.border) { const value: any = { row_index: r, col_index: c }; for (const k of ['l', 'r', 't', 'b']) if (st.border[k]) value[k] = st.border[k]; borderInfo.push({ rangeType: 'cell', value }); }
    }
  }

  const config: LSheet['config'] = {};
  const merges = ws['!merges'] || [];
  if (merges.length) {
    config.merge = {};
    for (const m of merges) {
      const rs = m.e.r - m.s.r + 1; const cs = m.e.c - m.s.c + 1;
      config.merge[`${m.s.r}_${m.s.c}`] = { r: m.s.r, c: m.s.c, rs, cs };
      for (let r = m.s.r; r <= m.e.r; r++) for (let c = m.s.c; c <= m.e.c; c++) {
        const main = r === m.s.r && c === m.s.c;
        let cell = at.get(`${r}_${c}`);
        if (!cell) { cell = {}; put(r, c, cell); }
        if (main) cell.mc = { r: m.s.r, c: m.s.c, rs, cs };
        else { for (const k of ['v', 'm', 'f', 'ct']) delete cell[k]; cell.mc = { r: m.s.r, c: m.s.c }; }
      }
    }
  }
  const cols = ws['!cols'] || [];
  cols.forEach((col, i) => {
    if (!col) return;
    if (col.hidden) (config.colhidden ??= {})[i] = 0;
    // `width` is the value in the file; SheetJS's own pixel figure assumes a narrower font than Excel's default.
    const px = col.width !== undefined ? excelWidthToPx(col.width) : col.wch !== undefined ? excelWidthToPx(col.wch) : col.wpx;
    if (px && px > 0) (config.columnlen ??= {})[i] = Math.round(px);
  });
  const rows = ws['!rows'] || [];
  rows.forEach((row, i) => {
    if (!row) return;
    if (row.hidden) (config.rowhidden ??= {})[i] = 0;
    const px = row.hpt !== undefined ? ptToPx(row.hpt) : row.hpx;
    if (px && px > 0) (config.rowlen ??= {})[i] = Math.round(px);
  });
  if (borderInfo.length) config.borderInfo = borderInfo;

  const sheet: LSheet = {
    name, index, order, status: order === 0 ? 1 : 0, color: extras?.tabColor ?? '',
    row: Math.max(DEFAULT_ROWS, range.e.r + 21), column: Math.max(DEFAULT_COLS, range.e.c + 6),
    celldata, calcChain, config,
  };
  if (extras?.frozen) sheet.frozen = extras.frozen;
  if (extras?.showGridLines === false) sheet.showGridLines = 0;
  if (extras?.zoom) sheet.zoomRatio = extras.zoom;
  if (extras?.print) (sheet as any).dvPrint = extras.print;
  const af = ws['!autofilter']?.ref;
  if (af) { const a = parseRange(af); sheet.filter_select = { row: [a.s.r, a.e.r], column: [a.s.c, a.e.c] }; }
  if (extras?.hyperlinks.length) {
    sheet.hyperlink = {};
    for (const h of extras.hyperlinks) {
      const a = parseRange(h.ref);
      const link = h.target ? { linkType: 'external', linkAddress: h.target, linkTooltip: h.tooltip ?? '' } : h.location ? { linkType: 'internal', linkAddress: h.location, linkTooltip: h.tooltip ?? '' } : null;
      if (!link) continue;
      for (let r = a.s.r; r <= a.e.r; r++) for (let c = a.s.c; c <= a.e.c; c++) {
        sheet.hyperlink[`${r}_${c}`] = link;
        const cell = at.get(`${r}_${c}`);
        if (cell) { cell.fc ??= '#0563C1'; cell.un ??= 1; }
      }
    }
  }
  if (extras?.conditional.length) {
    const rules = extras.conditional.map((c) => conditionalFor(c, styles, theme));
    const kept = rules.filter(Boolean);
    if (kept.length) sheet.luckysheet_conditionformat_save = kept;
    if (kept.length < rules.length) warnings.push(`${name}: ${rules.length - kept.length} conditional-format rule${rules.length - kept.length === 1 ? ' is' : 's are'} of a kind the grid does not have (for example "not between" or date rules) and ${rules.length - kept.length === 1 ? 'was' : 'were'} left out.`);
  }
  if (extras?.validations.length) {
    const dv: Record<string, unknown> = {};
    for (const v of extras.validations) {
      const rule = validationFor(v);
      if (!rule) continue;
      for (const part of v.sqref.split(/\s+/)) {
        const a = parseRange(part);
        // A rule on whole columns would make a million entries; keep it to the used area.
        const lastRow = Math.min(a.e.r, Math.max(range.e.r + 200, 999));
        for (let r = a.s.r; r <= lastRow; r++) for (let c = a.s.c; c <= Math.min(a.e.c, 255); c++) dv[`${r}_${c}`] = rule;
      }
    }
    if (Object.keys(dv).length) sheet.dataVerification = dv;
  }
  return sheet;
}

const hiddenState = (wb: XLSX.WorkBook, i: number) => (wb.Workbook?.Sheets?.[i]?.Hidden ? 1 : 0);

/** Read a spreadsheet file (anything SheetJS reads; styles and frozen panes for .xlsx / .xlsm). */
export function readSpreadsheet(bytes: Uint8Array, fileName = ''): Workbook {
  const warnings: string[] = [];
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && !/\.(ods|fods|numbers)$/i.test(fileName)) bytes = withAstralCharacters(bytes);
  const wb = XLSX.read(bytes, { type: 'array', cellFormula: true, cellNF: true, cellStyles: true, cellDates: false });
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const ooxml = isZip && !/\.(ods|fods|numbers)$/i.test(fileName);
  const parts = ooxml ? unzipParts(bytes) : null;
  const theme = parseTheme(parts ? Object.entries(parts).find(([k]) => k.startsWith('xl/theme/'))?.[1] : undefined);
  const styles = parts ? parseStyles(parts['xl/styles.xml'], theme) : null;
  const paths = parts ? sheetPaths(parts) : new Map<string, string>();
  const isOds = isZip && /\.(ods|fods)$/i.test(fileName);
  const odsStyles = isOds ? readOdsStyles(bytes, (n) => { const ref = wb.Sheets[n]?.['!ref']; const e = ref ? XLSX.utils.decode_range(ref).e : { r: 0, c: 0 }; return { rows: e.r, cols: e.c }; }) : null;
  if (isOds) warnings.push('OpenDocument file: values, formulas, number formats, merged cells, fonts, fills, alignment and borders were read. Frozen panes, conditional formatting, charts and pictures are not read from .ods.');
  else if (!parts || !styles) warnings.push(/\.xls$/i.test(fileName)
    ? 'Old .xls format: values, formulas, number formats, merged cells, column widths, comments and cell fill colours were read. Fonts, borders, alignment and frozen panes are not available from .xls here (SheetJS does not expose them).'
    : 'Cell styles and frozen panes could not be read from this file format; values, formulas and number formats were.');

  const sheets = wb.SheetNames.map((name, i) => {
    let extras: SheetExtras | null = null;
    const path = paths.get(name);
    if (parts && path && parts[path]) {
      const relPath = path.replace(/([^/]+)$/, '_rels/$1.rels');
      try { extras = parseSheetXml(parts[path], relsOf(parts[relPath]), theme); } catch { extras = null; }
    }
    const sheet = convertSheet(wb.Sheets[name], name, i, extras, styles, theme, warnings, odsStyles?.get(name));
    if (hiddenState(wb, i)) sheet.hide = 1;
    if (parts && path && parts[path]) { try { readDrawings(sheet, path, parts, bytes, warnings); } catch { warnings.push(`${name}: its pictures and charts could not be read.`); } }
    return sheet;
  });
  // The first visible sheet is the active one.
  const first = sheets.find((s) => !s.hide) ?? sheets[0];
  sheets.forEach((s) => { s.status = s === first ? 1 : 0; });
  // Defined names, and the print area and repeated rows Excel keeps as names.
  const names: Record<string, string> = {};
  for (const n of wb.Workbook?.Names ?? []) {
    if (!n?.Name || typeof n.Ref !== 'string') continue;
    const target = n.Sheet !== undefined && n.Sheet !== null ? sheets[Number(n.Sheet)] : undefined;
    if (/^_xlnm\.Print_Area$/i.test(n.Name)) { const area = n.Ref.replace(/^.*!/, '').replace(/[$]/g, ''); if (target && /^[A-Za-z]+\d+(:[A-Za-z]+\d+)?$/.test(area)) (target as any).dvPrint = { ...((target as any).dvPrint ?? {}), area }; continue; }
    if (/^_xlnm\.Print_Titles$/i.test(n.Name)) { const m = /\$?(\d+):\$?(\d+)/.exec(n.Ref.replace(/^.*!/, '')); if (target && m && m[1] === '1') (target as any).dvPrint = { ...((target as any).dvPrint ?? {}), repeatRows: Number(m[2]) }; continue; }
    if (/^_xlnm\./i.test(n.Name) || /^#REF!/.test(n.Ref)) continue;
    if (/^(?:(?:'(?:[^']|'')+'|[^!']+)!)?\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?$/.test(n.Ref)) names[n.Name] = n.Ref;
  }
  const result: Workbook = { sheets: sheets.length ? sheets : [], warnings };
  if (Object.keys(names).length) result.names = names;
  return result;
}
