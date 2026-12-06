/**
 * The workbook model to a real .xlsx file.
 *
 * Written here rather than with SheetJS because its community build cannot write cell styles
 * or frozen panes. This writer produces: values, formulas (with their cached results), number
 * formats, fonts, fills, borders, alignment, column widths, row heights, hidden rows and
 * columns, merged cells, frozen panes, grid-line and zoom settings, tab colours, hidden
 * sheets, auto-filter ranges, hyperlinks, data validation and conditional formatting (value
 * rules, top/bottom, above/below average, duplicates, colour scales, data bars, icon sets,
 * formula rules), cell comments, pictures, charts as real Excel charts, defined names and the
 * print set-up. A pivot table is written as the values it shows, with a note: pivot caches are
 * not written.
 */
import { zipSync, strToU8 } from 'fflate';
import { cellRef, cellRaw, colName, fontName, forEachCell, pxToExcelWidth, pxToPt, toHex6, type LCell, type LSheet } from './model';
import { chartData, chartsOf } from './charts';
import { chartXml, commentsOf, commentsVml, commentsXml, dataUrlBytes, drawingXml, imagesOf, type SheetComment } from './xlsx-parts';
import { PAPER, printSettings, type PrintSettings } from './print';

const esc = (s: unknown) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Element text: quotes need no escaping there. */
const escT = (s: unknown) => esc(s).replace(/&quot;/g, '"');
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const BUILTIN_FORMATS: Record<string, number> = {
  General: 0, '0': 1, '0.00': 2, '#,##0': 3, '#,##0.00': 4, '0%': 9, '0.00%': 10, '0.00E+00': 11, '# ?/?': 12, '# ??/??': 13,
  'mm-dd-yy': 14, 'm/d/yy': 14, 'd-mmm-yy': 15, 'd-mmm': 16, 'mmm-yy': 17, 'h:mm AM/PM': 18, 'h:mm:ss AM/PM': 19, 'h:mm': 20, 'h:mm:ss': 21, 'm/d/yy h:mm': 22,
  '#,##0 ;(#,##0)': 37, '#,##0 ;[Red](#,##0)': 38, '#,##0.00;(#,##0.00)': 39, '#,##0.00;[Red](#,##0.00)': 40, 'mm:ss': 45, '[h]:mm:ss': 46, 'mmss.0': 47, '##0.0E+0': 48, '@': 49,
};
const BORDER_NAMES = ['', 'thin', 'hair', 'dotted', 'dashed', 'dashDot', 'dashDotDot', 'double', 'medium', 'mediumDashed', 'mediumDashDot', 'mediumDashDotDot', 'slantDashDot', 'thick'];

interface Side { style: number; color: string }
interface CellBorder { l?: Side; r?: Side; t?: Side; b?: Side }

/** Borders per cell from the grid's borderInfo (single cells and range commands, applied in order). */
export function bordersOf(sheet: LSheet): Map<string, CellBorder> {
  const map = new Map<string, CellBorder>();
  const get = (r: number, c: number) => { const k = `${r}_${c}`; let b = map.get(k); if (!b) { b = {}; map.set(k, b); } return b; };
  for (const info of sheet.config?.borderInfo ?? []) {
    if (!info) continue;
    if (info.rangeType === 'cell' && info.value) {
      const b = get(Number(info.value.row_index), Number(info.value.col_index));
      for (const k of ['l', 'r', 't', 'b'] as const) { const s = info.value[k]; if (s && s.style) b[k] = { style: Number(s.style), color: s.color ?? '#000000' }; else if (s === null) delete b[k]; }
    } else if (info.rangeType === 'range') {
      const side: Side = { style: Number(info.style ?? 1), color: info.color ?? '#000000' };
      for (const rg of info.range ?? []) {
        const [r1, r2] = rg.row; const [c1, c2] = rg.column;
        if ((r2 - r1 + 1) * (c2 - c1 + 1) > 400_000) continue;
        for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) {
          const b = get(r, c);
          const top = r === r1; const bottom = r === r2; const left = c === c1; const right = c === c2;
          switch (info.borderType) {
            case 'border-all': b.l = side; b.r = side; b.t = side; b.b = side; break;
            case 'border-outside': if (top) b.t = side; if (bottom) b.b = side; if (left) b.l = side; if (right) b.r = side; break;
            case 'border-inside': if (!top) b.t = side; if (!bottom) b.b = side; if (!left) b.l = side; if (!right) b.r = side; break;
            case 'border-horizontal': if (!top) b.t = side; if (!bottom) b.b = side; break;
            case 'border-vertical': if (!left) b.l = side; if (!right) b.r = side; break;
            case 'border-left': if (left) b.l = side; break;
            case 'border-right': if (right) b.r = side; break;
            case 'border-top': if (top) b.t = side; break;
            case 'border-bottom': if (bottom) b.b = side; break;
            case 'border-none': delete b.l; delete b.r; delete b.t; delete b.b; break;
            default: break;
          }
        }
      }
    }
  }
  for (const [k, b] of map) if (!b.l && !b.r && !b.t && !b.b) map.delete(k);
  return map;
}

class Styles {
  private fonts = ['<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>'];
  private fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  private borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
  private numFmts: string[] = [];
  private xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  private index = new Map<string, number>();
  private memo = new Map<string, number>();
  private dxfs: string[] = [];

  /** Differential style of a conditional-format rule: text colour and fill. */
  dxf(textColor: string | undefined, cellColor: string | undefined): number {
    const fc = toHex6(textColor); const bg = toHex6(cellColor);
    return this.add(this.dxfs, `<dxf>${fc ? `<font><color rgb="FF${fc}"/></font>` : ''}${bg ? `<fill><patternFill patternType="solid"><fgColor rgb="FF${bg}"/><bgColor rgb="FF${bg}"/></patternFill></fill>` : ''}</dxf>`);
  }

  private add(list: string[], xmlText: string, offset = 0): number {
    const key = `${offset}|${list === this.fonts ? 'f' : list === this.fills ? 'l' : list === this.borders ? 'b' : list === this.numFmts ? 'n' : list === this.dxfs ? 'd' : 'x'}|${xmlText}`;
    const hit = this.index.get(key);
    if (hit !== undefined) return hit;
    list.push(xmlText);
    const i = list.length - 1 + offset;
    this.index.set(key, i);
    return i;
  }
  private numFmtId(code: string | undefined): number {
    if (!code || code === 'General') return 0;
    if (BUILTIN_FORMATS[code] !== undefined) return BUILTIN_FORMATS[code];
    return this.add(this.numFmts, code, 164);
  }
  fontXml(cell: Pick<LCell, 'bl' | 'it' | 'cl' | 'un' | 'fs' | 'fc' | 'ff'>, tag = 'font', nameTag = 'name'): string | null {
    const color = toHex6(cell.fc as string);
    const name = fontName(cell.ff);
    if (!Number(cell.bl) && !Number(cell.it) && !Number(cell.cl) && !Number(cell.un) && !cell.fs && !color && !name) return null;
    return `<${tag}>${Number(cell.bl) ? '<b/>' : ''}${Number(cell.it) ? '<i/>' : ''}${Number(cell.cl) ? '<strike/>' : ''}${Number(cell.un) ? '<u/>' : ''}`
      + `<sz val="${Number(cell.fs) || 11}"/>${color ? `<color rgb="FF${color}"/>` : ''}<${nameTag} val="${esc(name ?? 'Calibri')}"/></${tag}>`;
  }
  /** Style index for a cell (0 when it has no formatting). */
  xf(cell: LCell | null, border: CellBorder | undefined): number {
    // A formula whose text result the grid marked as text must not become a Text-format cell: Excel would show the formula itself.
    const fmt = cell?.ct?.fa === '@' && typeof cell.f === 'string' ? undefined : cell?.ct?.fa;
    const key = cell || border ? JSON.stringify([fmt, cell?.bl, cell?.it, cell?.cl, cell?.un, cell?.fs, cell?.fc, cell?.ff, cell?.bg, cell?.ht, cell?.vt, cell?.tb, cell?.tr, cell?.rt, border]) : '';
    if (!key) return 0;
    const memo = this.memo.get(key);
    if (memo !== undefined) return memo;
    const numFmtId = this.numFmtId(fmt);
    const fontXml = cell ? this.fontXml(cell) : null;
    const fontId = fontXml ? this.add(this.fonts, fontXml) : 0;
    const bg = toHex6(cell?.bg as string);
    const fillId = bg ? this.add(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${bg}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    let borderId = 0;
    if (border) {
      const side = (tag: string, s?: Side) => (s && BORDER_NAMES[s.style] ? `<${tag} style="${BORDER_NAMES[s.style]}"><color rgb="FF${toHex6(s.color) ?? '000000'}"/></${tag}>` : `<${tag}/>`);
      borderId = this.add(this.borders, `<border>${side('left', border.l)}${side('right', border.r)}${side('top', border.t)}${side('bottom', border.b)}<diagonal/></border>`);
    }
    const al: string[] = [];
    if (cell) {
      const ht = cell.ht === undefined || cell.ht === null || cell.ht === '' ? NaN : Number(cell.ht);
      const vt = cell.vt === undefined || cell.vt === null || cell.vt === '' ? NaN : Number(cell.vt);
      if (ht === 0) al.push('horizontal="center"'); else if (ht === 1) al.push('horizontal="left"'); else if (ht === 2) al.push('horizontal="right"');
      if (vt === 0) al.push('vertical="center"'); else if (vt === 1) al.push('vertical="top"'); else if (vt === 2) al.push('vertical="bottom"');
      if (Number(cell.tb) === 2) al.push('wrapText="1"');
      const tr = Number(cell.tr);
      const rot = tr === 1 ? 45 : tr === 2 ? 135 : tr === 3 ? 255 : tr === 4 ? 90 : tr === 5 ? 180 : Number(cell.rt) > 0 ? Math.min(180, Number(cell.rt)) : 0;
      if (rot) al.push(`textRotation="${rot}"`);
    }
    const xfXml = `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"`
      + `${numFmtId ? ' applyNumberFormat="1"' : ''}${fontId ? ' applyFont="1"' : ''}${fillId ? ' applyFill="1"' : ''}${borderId ? ' applyBorder="1"' : ''}`
      + (al.length ? ` applyAlignment="1"><alignment ${al.join(' ')}/></xf>` : '/>');
    const id = xfXml === this.xfs[0] ? 0 : this.add(this.xfs, xfXml);
    this.memo.set(key, id);
    return id;
  }
  xml(): string {
    return `${HEAD}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
      + (this.numFmts.length ? `<numFmts count="${this.numFmts.length}">${this.numFmts.map((c, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(c)}"/>`).join('')}</numFmts>` : '')
      + `<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts><fills count="${this.fills.length}">${this.fills.join('')}</fills>`
      + `<borders count="${this.borders.length}">${this.borders.join('')}</borders>`
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + `<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>`
      + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
      + (this.dxfs.length ? `<dxfs count="${this.dxfs.length}">${this.dxfs.join('')}</dxfs>` : '') + '</styleSheet>';
  }
}

class Strings {
  list: string[] = []; private index = new Map<string, number>(); count = 0;
  add(xmlText: string): number {
    this.count++;
    const hit = this.index.get(xmlText);
    if (hit !== undefined) return hit;
    this.list.push(xmlText);
    this.index.set(xmlText, this.list.length - 1);
    return this.list.length - 1;
  }
  plain(text: string) { return this.add(`<t xml:space="preserve">${esc(text)}</t>`); }
  xml() { return `${HEAD}<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${this.count}" uniqueCount="${this.list.length}">${this.list.map((s) => `<si>${s}</si>`).join('')}</sst>`; }
}

/** Excel sheet names: at most 31 characters, none of \ / ? * [ ] :, unique without regard to case. */
export function safeSheetNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((raw, i) => {
    const base = (String(raw ?? '').replace(/[\\/?*[\]:]/g, ' ').replace(/^'+|'+$/g, '').trim() || `Sheet${i + 1}`).slice(0, 31);
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) { const suffix = ` (${n})`; name = base.slice(0, 31 - suffix.length) + suffix; }
    used.add(name.toLowerCase());
    return name;
  });
}

export function paneXml(frozen: LSheet['frozen']): string {
  if (!frozen || frozen.type === 'cancel') return '';
  let x = 0; let y = 0;
  const rf = Number(frozen.range?.row_focus ?? 0); const cf = Number(frozen.range?.column_focus ?? 0);
  switch (frozen.type) {
    case 'row': y = 1; break;
    case 'column': x = 1; break;
    case 'both': x = 1; y = 1; break;
    case 'rangeRow': y = rf + 1; break;
    case 'rangeColumn': x = cf + 1; break;
    case 'rangeBoth': x = cf + 1; y = rf + 1; break;
    default: return '';
  }
  if (!x && !y) return '';
  const active = x && y ? 'bottomRight' : y ? 'bottomLeft' : 'topRight';
  return `<pane${x ? ` xSplit="${x}"` : ''}${y ? ` ySplit="${y}"` : ''} topLeftCell="${cellRef(y, x)}" activePane="${active}" state="frozen"/>`
    + `<selection pane="${active}" activeCell="${cellRef(y, x)}" sqref="${cellRef(y, x)}"/>`;
}

const DV_OPERATORS: Record<string, string> = { bw: 'between', nb: 'notBetween', eq: 'equal', ne: 'notEqual', gt: 'greaterThan', lt: 'lessThan', gte: 'greaterThanOrEqual', lte: 'lessThanOrEqual', bf: 'lessThan', nbf: 'greaterThanOrEqual', af: 'greaterThan', naf: 'lessThanOrEqual' };
const isoToSerial = (v: unknown) => { const t = Date.parse(String(v)); return isNaN(t) ? String(v ?? '') : String(Math.round((t - Date.UTC(1899, 11, 30)) / 86_400_000)); };

/** Group cells that share one validation rule into as few ranges as possible (runs down each column). */
function validationXml(dv: Record<string, any> | undefined): string {
  if (!dv) return '';
  const groups = new Map<string, { rule: any; cells: [number, number][] }>();
  for (const [key, rule] of Object.entries(dv)) {
    if (!rule) continue;
    const [r, c] = key.split('_').map(Number);
    const sig = JSON.stringify([rule.type, rule.type2, rule.value1, rule.value2, rule.hintText]);
    let g = groups.get(sig);
    if (!g) { g = { rule, cells: [] }; groups.set(sig, g); }
    g.cells.push([r, c]);
  }
  const out: string[] = [];
  for (const { rule, cells } of groups.values()) {
    cells.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    const refs: string[] = [];
    let start = cells[0]; let prev = cells[0];
    for (let i = 1; i <= cells.length; i++) {
      const cur = cells[i];
      if (cur && cur[1] === prev[1] && cur[0] === prev[0] + 1) { prev = cur; continue; }
      refs.push(start === prev ? cellRef(start[0], start[1]) : `${cellRef(start[0], start[1])}:${cellRef(prev[0], prev[1])}`);
      start = cur; prev = cur;
    }
    let type = ''; let f1 = ''; let f2 = ''; let op = '';
    const v1 = String(rule.value1 ?? ''); const v2 = String(rule.value2 ?? '');
    if (rule.type === 'dropdown') { type = 'list'; f1 = /^[A-Za-z$]+\d+:[A-Za-z$]+\d+$|!/.test(v1) ? v1 : `"${v1.replace(/"/g, '""')}"`; }
    else if (rule.type === 'number_integer' || rule.type === 'number') { type = 'whole'; f1 = v1; f2 = v2; op = DV_OPERATORS[rule.type2] ?? 'between'; }
    else if (rule.type === 'number_decimal') { type = 'decimal'; f1 = v1; f2 = v2; op = DV_OPERATORS[rule.type2] ?? 'between'; }
    else if (rule.type === 'text_length') { type = 'textLength'; f1 = v1; f2 = v2; op = DV_OPERATORS[rule.type2] ?? 'between'; }
    else if (rule.type === 'date') { type = 'date'; f1 = isoToSerial(v1); f2 = isoToSerial(v2); op = DV_OPERATORS[rule.type2] ?? 'between'; }
    else continue;
    const two = op === 'between' || op === 'notBetween';
    out.push(`<dataValidation type="${type}"${op ? ` operator="${op}"` : ''} allowBlank="1" showInputMessage="1" showErrorMessage="1"${rule.hintShow && rule.hintText ? ` prompt="${esc(rule.hintText)}"` : ''} sqref="${refs.join(' ')}">`
      + `<formula1>${escT(f1)}</formula1>${two && f2 !== '' ? `<formula2>${escT(f2)}</formula2>` : ''}</dataValidation>`);
  }
  return out.length ? `<dataValidations count="${out.length}">${out.join('')}</dataValidations>` : '';
}

/**
 * The grid draws icon sets from one sprite sheet: `format` gives the row (`top`) and column
 * (`leftMin`) of the set in it and how many icons it has. The rows, top to bottom, with the
 * Excel set each column pair stands for.
 */
export const ICON_SETS: Record<string, string> = {
  '3_0_0': '3Arrows', '3_0_5': '3ArrowsGray', '4_1_5': '4ArrowsGray', '4_2_0': '4Arrows', '5_2_5': '5ArrowsGray', '5_3_0': '5Arrows',
  '3_4_0': '3TrafficLights1', '3_4_5': '3TrafficLights2', '3_5_0': '3Signs', '4_5_5': '4TrafficLights', '4_6_0': '4RedToBlack',
  '3_7_0': '3Symbols', '3_7_5': '3Symbols2', '3_8_0': '3Flags', '4_9_5': '4Rating', '5_10_0': '5Quarters', '5_10_5': '5Rating',
  // Triangles, stars and boxes exist only in a newer extension of the file format: the nearest classic set is written.
  '3_1_0': '3Arrows', '3_9_0': '3Flags', '5_11_0': '5Quarters',
};
function iconSetName(format: any): { name: string; count: number } | null {
  const count = Number(format.len);
  const name = ICON_SETS[`${count}_${Number(format.top)}_${Number(format.leftMin)}`] ?? (count === 3 ? '3TrafficLights1' : count === 4 ? '4Arrows' : count === 5 ? '5Arrows' : null);
  return name ? { name, count } : null;
}

const cfOperand = (v: unknown) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && isFinite(Number(v))) ? String(v) : `"${String(v ?? '').replace(/"/g, '""')}"`);

/** The grid's conditional-format rules as Excel rules. Icon sets and date-occurrence rules have no counterpart written here. */
function conditionalXml(rules: any[] | undefined, styles: Styles): string {
  if (!Array.isArray(rules) || !rules.length) return '';
  const out: string[] = [];
  let priority = 0;
  for (const rule of rules) {
    const ranges = (rule?.cellrange ?? []).filter((g: any) => g?.row && g?.column);
    if (!ranges.length) continue;
    const sqref = ranges.map((g: any) => `${cellRef(g.row[0], g.column[0])}:${cellRef(g.row[1], g.column[1])}`).join(' ');
    const top = cellRef(ranges[0].row[0], ranges[0].column[0]);
    let body = '';
    if (rule.type === 'colorGradation' && Array.isArray(rule.format) && rule.format.length >= 2) {
      const colors = [...rule.format].reverse().map((c: string) => toHex6(c) ?? 'FFFFFF'); // the grid lists the colour of the highest value first
      const cfvo = colors.length >= 3 ? '<cfvo type="min"/><cfvo type="percentile" val="50"/><cfvo type="max"/>' : '<cfvo type="min"/><cfvo type="max"/>';
      body = `<cfRule type="colorScale" priority="${++priority}"><colorScale>${cfvo}${colors.slice(0, 3).map((c) => `<color rgb="FF${c}"/>`).join('')}</colorScale></cfRule>`;
    } else if (rule.type === 'dataBar' && Array.isArray(rule.format)) {
      body = `<cfRule type="dataBar" priority="${++priority}"><dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="FF${toHex6(rule.format[0]) ?? '638EC6'}"/></dataBar></cfRule>`;
    } else if (rule.type === 'icons' && rule.format) {
      const set = iconSetName(rule.format);
      if (set) body = `<cfRule type="iconSet" priority="${++priority}"><iconSet iconSet="${set.name}">${Array.from({ length: set.count }, (_, i) => `<cfvo type="percent" val="${Math.round((100 / set.count) * i)}"/>`).join('')}</iconSet></cfRule>`;
    } else if (rule.type === 'default') {
      const dxf = styles.dxf(rule.format?.textColor, rule.format?.cellColor);
      const v = Array.isArray(rule.conditionValue) ? rule.conditionValue : [];
      const head = (attrs: string) => `<cfRule ${attrs} dxfId="${dxf}" priority="${++priority}"`;
      switch (rule.conditionName) {
        case 'greaterThan': case 'lessThan': case 'equal': body = `${head(`type="cellIs" operator="${rule.conditionName}"`)}><formula>${escT(cfOperand(v[0]))}</formula></cfRule>`; break;
        case 'betweenness': body = `${head('type="cellIs" operator="between"')}><formula>${escT(cfOperand(v[0]))}</formula><formula>${escT(cfOperand(v[1]))}</formula></cfRule>`; break;
        case 'textContains': body = `${head(`type="containsText" operator="containsText" text="${esc(v[0])}"`)}><formula>NOT(ISERROR(SEARCH(${escT(cfOperand(String(v[0] ?? '')))},${top})))</formula></cfRule>`; break;
        case 'duplicateValue': body = `${head(`type="${String(v[0]) === '1' ? 'uniqueValues' : 'duplicateValues'}"`)}/>`; break;
        case 'top10': case 'top10%': case 'last10': case 'last10%':
          body = `${head(`type="top10" rank="${Number(v[0]) || 10}"${rule.conditionName.endsWith('%') ? ' percent="1"' : ''}${rule.conditionName.startsWith('last') ? ' bottom="1"' : ''}`)}/>`; break;
        case 'formula': { const f = String(v[0] ?? '').replace(/^=/, ''); if (f) body = `${head('type="expression"')}><formula>${escT(f)}</formula></cfRule>`; break; }
        case 'AboveAverage': body = `${head('type="aboveAverage"')}/>`; break;
        case 'SubAverage': body = `${head('type="aboveAverage" aboveAverage="0"')}/>`; break;
        default: break;
      }
    }
    if (body) out.push(`<conditionalFormatting sqref="${sqref}">${body}</conditionalFormatting>`);
  }
  return out.join('');
}

interface SheetParts { xml: string; rels: string; files: Record<string, Uint8Array>; overrides: string[]; extensions: string[] }
interface Counters { drawing: number; chart: number; image: number; comments: number }

function sheetXml(sheet: LSheet, styles: Styles, strings: Strings, tabSelected: boolean, n: Counters): SheetParts {
  const borders = bordersOf(sheet);
  const rows = new Map<number, Map<number, LCell | null>>();
  const rowOf = (r: number) => { let m = rows.get(r); if (!m) { m = new Map(); rows.set(r, m); } return m; };
  forEachCell(sheet, (r, c, cell) => { rowOf(r).set(c, cell); });
  for (const key of borders.keys()) { const [r, c] = key.split('_').map(Number); const row = rowOf(r); if (!row.has(c)) row.set(c, null); }
  const cfg = sheet.config ?? {};
  for (const r of Object.keys(cfg.rowlen ?? {})) rowOf(Number(r));
  for (const r of Object.keys(cfg.rowhidden ?? {})) rowOf(Number(r));

  let maxR = 0; let maxC = 0;
  const rowXml: string[] = [];
  for (const r of [...rows.keys()].sort((a, b) => a - b)) {
    const cells = rows.get(r)!;
    const parts: string[] = [];
    for (const c of [...cells.keys()].sort((a, b) => a - b)) {
      const cell = cells.get(c) ?? null;
      const s = styles.xf(cell, borders.get(`${r}_${c}`));
      const ref = cellRef(r, c);
      const sAttr = s ? ` s="${s}"` : '';
      const formula = cell && typeof cell.f === 'string' && cell.f.startsWith('=') && cell.f.length > 1 ? `<f>${escT(cell.f.slice(1))}</f>` : '';
      const raw = cellRaw(cell);
      let body = '';
      let t = '';
      if (cell?.ct && Array.isArray(cell.ct.s) && cell.ct.s.length && !formula) {
        const runs = cell.ct.s.map((run) => `<r>${styles.fontXml(run, 'rPr', 'rFont') ?? ''}<t xml:space="preserve">${esc(run.v ?? '')}</t></r>`).join('');
        t = 's'; body = `<v>${strings.add(runs)}</v>`;
      } else if (raw === null) {
        if (!formula && !s) continue;
      } else if (typeof raw === 'number' && isFinite(raw)) body = `<v>${raw}</v>`;
      else if (typeof raw === 'boolean') { t = 'b'; body = `<v>${raw ? 1 : 0}</v>`; }
      else if (cell?.ct?.t === 'b' && /^(true|false)$/i.test(String(raw))) { t = 'b'; body = `<v>${/^true$/i.test(String(raw)) ? 1 : 0}</v>`; }
      else if (cell?.ct?.t === 'e' || (formula && /^#(DIV\/0!|N\/A|NAME\?|NULL!|NUM!|REF!|VALUE!)$/.test(String(raw)))) { t = 'e'; body = `<v>${esc(raw)}</v>`; }
      else if (formula) { t = 'str'; body = `<v>${esc(raw)}</v>`; }
      else { t = 's'; body = `<v>${strings.plain(String(raw))}</v>`; }
      parts.push(`<c r="${ref}"${sAttr}${t ? ` t="${t}"` : ''}>${formula}${body}</c>`);
      if (c > maxC) maxC = c;
    }
    const px = cfg.rowlen?.[r];
    const hidden = cfg.rowhidden && r in cfg.rowhidden;
    if (!parts.length && !px && !hidden) continue;
    rowXml.push(`<row r="${r + 1}"${px ? ` ht="${pxToPt(Number(px))}" customHeight="1"` : ''}${hidden ? ' hidden="1"' : ''}>${parts.join('')}</row>`);
    if (parts.length && r > maxR) maxR = r;
  }

  const colIdx = new Set<number>([...Object.keys(cfg.columnlen ?? {}), ...Object.keys(cfg.colhidden ?? {})].map(Number));
  const colsXml = [...colIdx].sort((a, b) => a - b).map((c) => {
    const px = cfg.columnlen?.[c];
    const hidden = cfg.colhidden && c in cfg.colhidden;
    return `<col min="${c + 1}" max="${c + 1}" width="${px ? pxToExcelWidth(Number(px)) : 8.43}"${px ? ' customWidth="1"' : ''}${hidden ? ' hidden="1"' : ''}/>`;
  }).join('');

  const merges = Object.values(cfg.merge ?? {}).filter((m) => m && (m.rs > 1 || m.cs > 1)).map((m) => `<mergeCell ref="${cellRef(m.r, m.c)}:${cellRef(m.r + m.rs - 1, m.c + m.cs - 1)}"/>`);
  const tab = toHex6(sheet.color);
  const grid = sheet.showGridLines === 0 || sheet.showGridLines === '0' ? ' showGridLines="0"' : '';
  const zoom = sheet.zoomRatio && Number(sheet.zoomRatio) !== 1 ? ` zoomScale="${Math.round(Math.max(0.1, Math.min(4, Number(sheet.zoomRatio))) * 100)}"` : '';
  const filter = sheet.filter_select && sheet.filter_select.row && sheet.filter_select.column
    ? `<autoFilter ref="${cellRef(sheet.filter_select.row[0], sheet.filter_select.column[0])}:${cellRef(sheet.filter_select.row[1], sheet.filter_select.column[1])}"/>` : '';

  const linkRels: string[] = [];
  const links: string[] = [];
  for (const [key, link] of Object.entries(sheet.hyperlink ?? {})) {
    if (!link || !link.linkAddress) continue;
    const [r, c] = key.split('_').map(Number);
    const tip = link.linkTooltip ? ` tooltip="${esc(link.linkTooltip)}"` : '';
    if (link.linkType === 'external') {
      const id = `rId${linkRels.length + 1}`;
      linkRels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${esc(link.linkAddress)}" TargetMode="External"/>`);
      links.push(`<hyperlink ref="${cellRef(r, c)}" r:id="${id}"${tip}/>`);
    } else links.push(`<hyperlink ref="${cellRef(r, c)}" location="${esc(link.linkAddress)}"${tip}/>`);
  }

  // Comments, pictures and charts are parts of their own, tied to the sheet by relationships.
  const files: Record<string, Uint8Array> = {};
  const overrides: string[] = [];
  const extensions: string[] = [];
  const rel = (type: string, target: string) => { const id = `rId${linkRels.length + 1}`; linkRels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`); return id; };
  const comments: SheetComment[] = commentsOf(sheet, (fn) => forEachCell(sheet, fn));
  if ((sheet as any).isPivotTable) {
    const at = comments.find((c) => c.r === 0 && c.c === 0);
    if (at) at.text = `${PIVOT_NOTE}\n${at.text}`; else comments.unshift({ r: 0, c: 0, text: PIVOT_NOTE });
  }
  const images = imagesOf(sheet).map((im) => ({ im, data: dataUrlBytes(im.src) })).filter((x) => x.data);
  const charts = chartsOf(sheet).filter((c) => c && c.range);
  let drawingTag = ''; let legacyTag = '';
  if (images.length || charts.length) {
    const no = ++n.drawing;
    const dRels: string[] = [];
    const imageRids = images.map(({ data }) => {
      const k = ++n.image; const name = `image${k}.${data!.ext}`;
      files[`xl/media/${name}`] = data!.bytes; extensions.push(data!.ext);
      dRels.push(`<Relationship Id="rId${dRels.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${name}"/>`);
      return `rId${dRels.length}`;
    });
    const chartRids = charts.map((ch) => {
      const k = ++n.chart;
      files[`xl/charts/chart${k}.xml`] = strToU8(chartXml(ch, chartData(sheet, ch)));
      overrides.push(`<Override PartName="/xl/charts/chart${k}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`);
      dRels.push(`<Relationship Id="rId${dRels.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart${k}.xml"/>`);
      return `rId${dRels.length}`;
    });
    files[`xl/drawings/drawing${no}.xml`] = strToU8(drawingXml(sheet, images.map((x) => x.im), imageRids, charts, chartRids));
    files[`xl/drawings/_rels/drawing${no}.xml.rels`] = strToU8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${dRels.join('')}</Relationships>`);
    overrides.push(`<Override PartName="/xl/drawings/drawing${no}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
    drawingTag = `<drawing r:id="${rel('drawing', `../drawings/drawing${no}.xml`)}"/>`;
  }
  if (comments.length) {
    const no = ++n.comments;
    files[`xl/comments${no}.xml`] = strToU8(commentsXml(comments));
    files[`xl/drawings/vmlDrawing${no}.vml`] = strToU8(commentsVml(comments));
    overrides.push(`<Override PartName="/xl/comments${no}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/>`);
    extensions.push('vml');
    legacyTag = `<legacyDrawing r:id="${rel('vmlDrawing', `../drawings/vmlDrawing${no}.vml`)}"/>`;
    rel('comments', `../comments${no}.xml`);
  }

  const print = printSettings(sheet);
  const custom = !!(sheet as any).dvPrint;
  const fit = print.scale === 'fit-width' || print.scale === 'fit-page';
  const inch = (v: number) => Math.round((v / 25.4) * 1000) / 1000;
  const printXml = (custom && (print.gridlines || print.headings) ? `<printOptions${print.headings ? ' headings="1"' : ''}${print.gridlines ? ' gridLines="1"' : ''}/>` : '')
    + (custom ? `<pageMargins left="${inch(print.margins.left)}" right="${inch(print.margins.right)}" top="${inch(print.margins.top)}" bottom="${inch(print.margins.bottom)}" header="0.3" footer="0.3"/>` : '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>')
    + (custom ? `<pageSetup paperSize="${PAPER[print.pageSize].excel}" orientation="${print.landscape ? 'landscape' : 'portrait'}"${fit ? ` fitToWidth="1" fitToHeight="${print.scale === 'fit-page' ? 1 : 0}"` : typeof print.scale === 'number' ? ` scale="${Math.max(10, Math.min(400, Math.round(print.scale)))}"` : ''}/>` : '')
    + (custom && print.breaks.length ? `<rowBreaks count="${print.breaks.length}" manualBreakCount="${print.breaks.length}">${print.breaks.map((r) => `<brk id="${r}" max="16383" man="1"/>`).join('')}</rowBreaks>` : '');
  const sheetPr = tab || (custom && fit) ? `<sheetPr>${tab ? `<tabColor rgb="FF${tab}"/>` : ''}${custom && fit ? '<pageSetUpPr fitToPage="1"/>' : ''}</sheetPr>` : '';

  const xmlText = `${HEAD}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
    + sheetPr
    + `<dimension ref="A1${maxR || maxC ? `:${colName(maxC)}${maxR + 1}` : ''}"/>`
    + `<sheetViews><sheetView workbookViewId="0"${tabSelected ? ' tabSelected="1"' : ''}${grid}${zoom}>${paneXml(sheet.frozen)}</sheetView></sheetViews>`
    + `<sheetFormatPr defaultRowHeight="${sheet.defaultRowHeight ? pxToPt(Number(sheet.defaultRowHeight)) : 15}"/>`
    + (colsXml ? `<cols>${colsXml}</cols>` : '')
    + `<sheetData>${rowXml.join('')}</sheetData>`
    + filter
    + (merges.length ? `<mergeCells count="${merges.length}">${merges.join('')}</mergeCells>` : '')
    + conditionalXml(sheet.luckysheet_conditionformat_save, styles)
    + validationXml(sheet.dataVerification)
    + (links.length ? `<hyperlinks>${links.join('')}</hyperlinks>` : '')
    + printXml + drawingTag + legacyTag + '</worksheet>';
  const rels = linkRels.length ? `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${linkRels.join('')}</Relationships>` : '';
  return { xml: xmlText, rels, files, overrides, extensions };
}

export const PIVOT_NOTE = 'Pivot table: written as the values it showed when the file was saved. SheetVue does not write pivot caches, so Excel sees ordinary cells here.';
export interface BookExtras {
  /** Defined names, e.g. { TaxRate: "Sheet1!$B$1" }. */
  names?: Record<string, string>;
}
const quoteName = (name: string) => `'${name.replace(/'/g, "''")}'`;
const absCell = (ref: string) => ref.replace(/^([A-Za-z]+)(\d+)$/, (_, c, r) => `$${String(c).toUpperCase()}$${r}`);

/** Build the bytes of an .xlsx file from the workbook's sheets. */
export function writeXlsx(input: LSheet[], book: BookExtras = {}): Uint8Array {
  const sheets = [...input].sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));
  if (!sheets.length) throw new Error('The workbook has no sheets.');
  const names = safeSheetNames(sheets.map((s) => s.name));
  const styles = new Styles();
  const strings = new Strings();
  let active = sheets.findIndex((s) => Number(s.status) === 1 && !s.hide);
  if (active < 0) active = Math.max(0, sheets.findIndex((s) => !s.hide));
  const files: Record<string, Uint8Array> = {};
  const overrides: string[] = [];
  const wbRels: string[] = [];
  const sheetTags: string[] = [];
  const names2: string[] = [];
  const counters: Counters = { drawing: 0, chart: 0, image: 0, comments: 0 };
  const extensions = new Set<string>();
  for (const [name, ref] of Object.entries(book.names ?? {})) if (name && ref) names2.push(`<definedName name="${esc(name)}">${escT(String(ref).replace(/^=/, ''))}</definedName>`);
  sheets.forEach((sheet, i) => {
    const parts = sheetXml(sheet, styles, strings, i === active, counters);
    const { xml: body, rels } = parts;
    Object.assign(files, parts.files);
    overrides.push(...parts.overrides);
    parts.extensions.forEach((x) => extensions.add(x));
    if ((sheet as any).dvPrint) {
      const print: PrintSettings = printSettings(sheet);
      if (print.area) { const [from, to] = print.area.replace(/[$]/g, '').split(':'); names2.push(`<definedName name="_xlnm.Print_Area" localSheetId="${i}">${esc(quoteName(names[i]))}!${absCell(from)}${to ? `:${absCell(to)}` : ''}</definedName>`); }
      if (print.repeatRows > 0) names2.push(`<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${esc(quoteName(names[i]))}!$1:$${print.repeatRows}</definedName>`);
    }
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(body);
    if (rels) files[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`] = strToU8(rels);
    overrides.push(`<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);
    wbRels.push(`<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`);
    sheetTags.push(`<sheet name="${esc(names[i])}" sheetId="${i + 1}" r:id="rId${i + 1}"${sheet.hide ? ' state="hidden"' : ''}/>`);
    const f = sheet.filter_select;
    if (f && f.row && f.column) names2.push(`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${esc(names[i].replace(/'/g, "''"))}'!$${colName(f.column[0])}$${f.row[0] + 1}:$${colName(f.column[1])}$${f.row[1] + 1}</definedName>`);
  });
  const n = sheets.length;
  files['[Content_Types].xml'] = strToU8(`${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
    + [...extensions].map((x) => `<Default Extension="${x}" ContentType="${x === 'vml' ? 'application/vnd.openxmlformats-officedocument.vmlDrawing' : x === 'svg' ? 'image/svg+xml' : `image/${x}`}"/>`).join('')
    + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    + overrides.join('')
    + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
    + '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>');
  files['_rels/.rels'] = strToU8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  files['xl/workbook.xml'] = strToU8(`${HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
    + `<bookViews><workbookView activeTab="${active}"/></bookViews><sheets>${sheetTags.join('')}</sheets>`
    + (names2.length ? `<definedNames>${names2.join('')}</definedNames>` : '')
    + '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>');
  files['xl/_rels/workbook.xml.rels'] = strToU8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wbRels.join('')}`
    + `<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
    + `<Relationship Id="rId${n + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`);
  files['xl/styles.xml'] = strToU8(styles.xml());
  files['xl/sharedStrings.xml'] = strToU8(strings.xml());
  return zipSync(files, { level: 6 });
}
