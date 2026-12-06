/**
 * The parts of an .xlsx file that sit beside the cells: charts (DrawingML), pictures, cell
 * comments and their legacy VML shapes, and the anchors that place them over the grid. Written
 * and read here by hand; SheetJS's community build handles none of them on the way out.
 */
import { XMLParser } from 'fast-xml-parser';
import { cellRef, colName, parseRange, parseRef, type LSheet } from './model';
import { PALETTE_LIGHT, chartData, newChartId, type ChartData, type ChartType, type SheetChart, type Stacking } from './charts';

const esc = (s: unknown) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const EMU = 9525; // per pixel at 96 dpi
export const DEFAULT_COL_PX = 73; export const DEFAULT_ROW_PX = 19;

/* ------------------------------------ anchors ------------------------------------ */

const colPx = (sheet: LSheet, c: number) => (sheet.config?.colhidden && c in sheet.config.colhidden ? 0 : Number(sheet.config?.columnlen?.[c] ?? sheet.defaultColWidth ?? DEFAULT_COL_PX));
const rowPx = (sheet: LSheet, r: number) => (sheet.config?.rowhidden && r in sheet.config.rowhidden ? 0 : Number(sheet.config?.rowlen?.[r] ?? sheet.defaultRowHeight ?? DEFAULT_ROW_PX));
/** A pixel offset along the columns (or rows) as a cell index and the offset inside that cell. */
export function pxToCell(sheet: LSheet, px: number, axis: 'col' | 'row'): { index: number; off: number } {
  let left = Math.max(0, px); let i = 0;
  const size = axis === 'col' ? colPx : rowPx;
  for (; i < 1_048_576; i++) { const w = size(sheet, i); if (left < w) break; left -= w; }
  return { index: i, off: Math.round(left) };
}
export function cellToPx(sheet: LSheet, index: number, off: number, axis: 'col' | 'row'): number {
  const size = axis === 'col' ? colPx : rowPx;
  let px = 0;
  for (let i = 0; i < index; i++) px += size(sheet, i);
  return px + off;
}
function anchorXml(sheet: LSheet, box: { left: number; top: number; width: number; height: number }, body: string): string {
  const a = pxToCell(sheet, box.left, 'col'); const b = pxToCell(sheet, box.top, 'row');
  const c = pxToCell(sheet, box.left + box.width, 'col'); const d = pxToCell(sheet, box.top + box.height, 'row');
  const pos = (tag: string, col: { index: number; off: number }, row: { index: number; off: number }) => `<xdr:${tag}><xdr:col>${col.index}</xdr:col><xdr:colOff>${col.off * EMU}</xdr:colOff><xdr:row>${row.index}</xdr:row><xdr:rowOff>${row.off * EMU}</xdr:rowOff></xdr:${tag}>`;
  return `<xdr:twoCellAnchor editAs="oneCell">${pos('from', a, b)}${pos('to', c, d)}${body}<xdr:clientData/></xdr:twoCellAnchor>`;
}

/* ------------------------------------ charts: write ------------------------------------ */

const strCache = (vals: string[]) => `<c:strCache><c:ptCount val="${vals.length}"/>${vals.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`).join('')}</c:strCache>`;
const numCache = (vals: (number | null)[]) => `<c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${vals.length}"/>${vals.map((v, i) => (v === null ? '' : `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`)).join('')}</c:numCache>`;
const richTitle = (text: string) => `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>${esc(text)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`;
const dLbls = (show: boolean, percent = false) => `<c:dLbls><c:showLegendKey val="0"/><c:showVal val="${show && !percent ? 1 : 0}"/><c:showCatName val="${show && percent ? 1 : 0}"/><c:showSerName val="0"/><c:showPercent val="${show && percent ? 1 : 0}"/><c:showBubbleSize val="0"/>${percent ? '<c:showLeaderLines val="1"/>' : ''}</c:dLbls>`;

/** One chart as a DrawingML chart part (chartN.xml). The cached values make it draw before Excel recalculates. */
export function chartXml(chart: SheetChart, data: ChartData): string {
  const color = (i: number) => PALETTE_LIGHT[i % PALETTE_LIGHT.length].slice(1).toUpperCase();
  const tx = (s: ChartData['series'][number]) => (s.nameRef ? `<c:tx><c:strRef><c:f>${esc(s.nameRef)}</c:f>${strCache([s.name])}</c:strRef></c:tx>` : `<c:tx><c:v>${esc(s.name)}</c:v></c:tx>`);
  const cat = data.categoriesRef
    ? `<c:cat>${data.numericCategories ? `<c:numRef><c:f>${esc(data.categoriesRef)}</c:f>${numCache(data.categoryValues)}</c:numRef>` : `<c:strRef><c:f>${esc(data.categoriesRef)}</c:f>${strCache(data.categories)}</c:strRef>`}</c:cat>` : '';
  const val = (s: ChartData['series'][number], tag = 'val') => `<c:${tag}><c:numRef><c:f>${esc(s.valuesRef)}</c:f>${numCache(s.values)}</c:numRef></c:${tag}>`;
  const fill = (i: number) => `<c:spPr><a:solidFill><a:srgbClr val="${color(i)}"/></a:solidFill></c:spPr>`;
  const stroke = (i: number) => `<c:spPr><a:ln w="28575" cap="rnd"><a:solidFill><a:srgbClr val="${color(i)}"/></a:solidFill><a:round/></a:ln></c:spPr>`;
  const labels = dLbls(!!chart.dataLabels);
  const grouping = chart.stacking === 'percent' ? 'percentStacked' : chart.stacking === 'stacked' ? 'stacked' : null;
  const axIds = '<c:axId val="500000001"/><c:axId val="500000002"/>';
  const barSer = (s: ChartData['series'][number], i: number) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s)}${fill(i)}<c:invertIfNegative val="0"/>${cat}${val(s)}</c:ser>`;
  const lineSer = (s: ChartData['series'][number], i: number) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s)}${stroke(i)}<c:marker><c:symbol val="circle"/><c:size val="5"/></c:marker>${cat}${val(s)}<c:smooth val="0"/></c:ser>`;
  const barChart = (list: [ChartData['series'][number], number][], dir: 'col' | 'bar') => `<c:barChart><c:barDir val="${dir}"/><c:grouping val="${grouping ?? 'clustered'}"/><c:varyColors val="0"/>${list.map(([s, i]) => barSer(s, i)).join('')}${labels}<c:gapWidth val="150"/>${grouping ? '<c:overlap val="100"/>' : ''}${axIds}</c:barChart>`;
  const lineChart = (list: [ChartData['series'][number], number][]) => `<c:lineChart><c:grouping val="${grouping ?? 'standard'}"/><c:varyColors val="0"/>${list.map(([s, i]) => lineSer(s, i)).join('')}${labels}<c:marker val="1"/>${axIds}</c:lineChart>`;
  const all = data.series.map((s, i) => [s, i] as [ChartData['series'][number], number]);
  let plot = ''; let axes = true; let horizontal = false; let scatter = false;
  switch (chart.type) {
    case 'bar': plot = barChart(all, 'bar'); horizontal = true; break;
    case 'line': plot = lineChart(all); break;
    case 'area': plot = `<c:areaChart><c:grouping val="${grouping ?? 'standard'}"/><c:varyColors val="0"/>${all.map(([s, i]) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s)}${fill(i)}${cat}${val(s)}</c:ser>`).join('')}${labels}${axIds}</c:areaChart>`; break;
    case 'pie': case 'doughnut': {
      const s = data.series[0];
      const ser = s ? `<c:ser><c:idx val="0"/><c:order val="0"/>${tx(s)}${s.values.map((_, k) => `<c:dPt><c:idx val="${k}"/><c:bubble3D val="0"/>${fill(k)}</c:dPt>`).join('')}${cat}${val(s)}</c:ser>` : '';
      plot = chart.type === 'pie' ? `<c:pieChart><c:varyColors val="1"/>${ser}${dLbls(!!chart.dataLabels, true)}<c:firstSliceAng val="0"/></c:pieChart>`
        : `<c:doughnutChart><c:varyColors val="1"/>${ser}${dLbls(!!chart.dataLabels, true)}<c:firstSliceAng val="0"/><c:holeSize val="55"/></c:doughnutChart>`;
      axes = false; break;
    }
    case 'scatter': {
      scatter = true;
      const x = data.categoriesRef && data.numericCategories ? `<c:xVal><c:numRef><c:f>${esc(data.categoriesRef)}</c:f>${numCache(data.categoryValues)}</c:numRef></c:xVal>` : '';
      plot = `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>${all.map(([s, i]) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s)}<c:spPr><a:ln w="19050"><a:noFill/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr><a:solidFill><a:srgbClr val="${color(i)}"/></a:solidFill></c:spPr></c:marker>${x}${val(s, 'yVal')}<c:smooth val="0"/></c:ser>`).join('')}${labels}${axIds}</c:scatterChart>`;
      break;
    }
    case 'combo': {
      const lines = Math.max(1, Math.min(all.length - 1, chart.comboLines ?? 1));
      plot = all.length > 1 ? barChart(all.slice(0, all.length - lines), 'col') + lineChart(all.slice(all.length - lines)) : barChart(all, 'col');
      break;
    }
    default: plot = barChart(all, 'col');
  }
  const axTitle = (t?: string) => (t ? richTitle(t) : '');
  const tail = '<c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>';
  const catTitle = horizontal ? chart.yTitle : chart.xTitle; const valTitle = horizontal ? chart.xTitle : chart.yTitle;
  const axesXml = !axes ? '' : scatter
    ? `<c:valAx><c:axId val="500000001"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/>${axTitle(chart.xTitle)}${tail}<c:crossAx val="500000002"/><c:crosses val="autoZero"/><c:crossBetween val="midCat"/></c:valAx>`
      + `<c:valAx><c:axId val="500000002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines/>${axTitle(chart.yTitle)}${tail}<c:crossAx val="500000001"/><c:crosses val="autoZero"/><c:crossBetween val="midCat"/></c:valAx>`
    : `<c:catAx><c:axId val="500000001"/><c:scaling><c:orientation val="${horizontal ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="0"/><c:axPos val="${horizontal ? 'l' : 'b'}"/>${axTitle(catTitle)}${tail}<c:crossAx val="500000002"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`
      + `<c:valAx><c:axId val="500000002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${horizontal ? 'b' : 'l'}"/><c:majorGridlines/>${axTitle(valTitle)}${tail}<c:crossAx val="500000001"/><c:crosses val="${horizontal ? 'max' : 'autoZero'}"/><c:crossBetween val="between"/></c:valAx>`;
  const legendPos = ({ top: 't', bottom: 'b', left: 'l', right: 'r' } as Record<string, string>)[chart.legend ?? 'bottom'];
  return `${HEAD}<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
    + '<c:roundedCorners val="0"/><c:chart>'
    + (chart.title ? richTitle(chart.title) : '') + `<c:autoTitleDeleted val="${chart.title ? 0 : 1}"/>`
    + `<c:plotArea><c:layout/>${plot}${axesXml}</c:plotArea>`
    + (legendPos && chart.legend !== 'none' ? `<c:legend><c:legendPos val="${legendPos}"/><c:overlay val="0"/></c:legend>` : '')
    + '<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>';
}

/* ------------------------------------ pictures ------------------------------------ */

export interface SheetImage { src: string; left: number; top: number; width: number; height: number; originWidth?: number; originHeight?: number }
/** The grid's pictures of a sheet, with where each sits. */
export function imagesOf(sheet: LSheet): SheetImage[] {
  const raw = (sheet as any).images;
  const list: any[] = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.values(raw) : [];
  const out: SheetImage[] = [];
  for (const im of list) {
    if (!im || typeof im.src !== 'string' || !im.src.startsWith('data:image/')) continue;
    const d = im.default ?? {};
    const crop = im.crop ?? {};
    out.push({ src: im.src, left: Number(im.isFixedPos ? im.fixedLeft : d.left) || 0, top: Number(im.isFixedPos ? im.fixedTop : d.top) || 0, width: Number(crop.width ?? d.width) || 100, height: Number(crop.height ?? d.height) || 100, originWidth: im.originWidth, originHeight: im.originHeight });
  }
  return out;
}
/** A picture as the grid keeps it. */
export function gridImage(im: SheetImage) {
  return { type: '3', src: im.src, originWidth: im.originWidth ?? im.width, originHeight: im.originHeight ?? im.height, default: { width: im.width, height: im.height, left: im.left, top: im.top }, crop: { width: im.width, height: im.height, offsetLeft: 0, offsetTop: 0 }, isFixedPos: false, fixedLeft: 0, fixedTop: 0, border: { width: 0, radius: 0, style: 'solid', color: '#000' } };
}
export function dataUrlBytes(url: string): { bytes: Uint8Array; ext: string; mime: string } | null {
  const m = /^data:(image\/(png|jpe?g|gif|bmp|webp|svg\+xml));base64,(.*)$/s.exec(url);
  if (!m) return null;
  const bin = atob(m[3].replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const ext = m[2] === 'jpeg' || m[2] === 'jpg' ? 'jpeg' : m[2] === 'svg+xml' ? 'svg' : m[2];
  return { bytes, ext, mime: m[1] };
}
export function bytesDataUrl(bytes: Uint8Array, ext: string): string {
  const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' }[ext.toLowerCase()] ?? 'application/octet-stream';
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(bin)}`;
}

/** The drawing part of a sheet: its pictures and charts, each anchored to cells. `rIds` are the relationship ids of the media and chart parts, in order. */
export function drawingXml(sheet: LSheet, images: SheetImage[], imageRids: string[], charts: SheetChart[], chartRids: string[]): string {
  let id = 1;
  const pics = images.map((im, i) => anchorXml(sheet, im,
    `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${++id}" name="Picture ${i + 1}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>`
    + `<xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${imageRids[i]}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>`
    + `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(im.width * EMU)}" cy="${Math.round(im.height * EMU)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>`));
  const frames = charts.map((ch, i) => anchorXml(sheet, ch,
    `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${++id}" name="Chart ${i + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>`
    + `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="${chartRids[i]}"/></a:graphicData></a:graphic></xdr:graphicFrame>`));
  return `${HEAD}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${pics.join('')}${frames.join('')}</xdr:wsDr>`;
}

/* ------------------------------------ comments ------------------------------------ */

export interface SheetComment { r: number; c: number; text: string; author?: string }
export function commentsOf(sheet: LSheet, each: (fn: (r: number, c: number, cell: any) => void) => void): SheetComment[] {
  const out: SheetComment[] = [];
  each((r, c, cell) => { const ps = cell?.ps; if (ps && typeof ps === 'object' && ps.value !== undefined && ps.value !== null && String(ps.value) !== '') out.push({ r, c, text: String(ps.value) }); });
  void sheet;
  return out.sort((a, b) => a.r - b.r || a.c - b.c);
}
export function commentsXml(list: SheetComment[], author = 'SheetVue'): string {
  return `${HEAD}<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><authors><author>${esc(author)}</author></authors><commentList>`
    + list.map((n) => `<comment ref="${cellRef(n.r, n.c)}" authorId="0"><text><r><t xml:space="preserve">${esc(n.text)}</t></r></text></comment>`).join('')
    + '</commentList></comments>';
}
/** Excel shows a comment only when the sheet also has this legacy VML shape for it. */
export function commentsVml(list: SheetComment[]): string {
  const shapes = list.map((n, i) => `<v:shape id="_x0000_s${1025 + i}" type="#_x0000_t202" style="position:absolute;margin-left:80pt;margin-top:5pt;width:120pt;height:60pt;z-index:${i + 1};visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto">`
    + '<v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/><v:textbox style="mso-direction-alt:auto"><div style="text-align:left"></div></v:textbox>'
    + `<x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/><x:Anchor>${n.c + 1}, 15, ${n.r}, 2, ${n.c + 3}, 15, ${n.r + 4}, 4</x:Anchor><x:AutoFill>False</x:AutoFill><x:Row>${n.r}</x:Row><x:Column>${n.c}</x:Column></x:ClientData></v:shape>`).join('');
  return '<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">'
    + '<o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="1"/></o:shapelayout>'
    + '<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>'
    + `${shapes}</xml>`;
}
/** A comment as the grid keeps it on a cell. */
export const gridComment = (text: string) => ({ left: null, top: null, width: null, height: null, value: text, isshow: false });

/* ------------------------------------ read ------------------------------------ */

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', parseAttributeValue: false, parseTagValue: false, trimValues: false, removeNSPrefix: true, isArray: (name) => ['ser', 'twoCellAnchor', 'oneCellAnchor', 'absoluteAnchor', 'pt', 'r', 'p', 'valAx', 'barChart', 'lineChart'].includes(name) });
const arr = <T,>(v: T | T[] | undefined | null): T[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const richText = (node: any): string => arr<any>(node?.tx?.rich?.p).map((p) => arr<any>(p?.r).map((r) => (typeof r?.t === 'object' ? r.t['#text'] ?? '' : r?.t ?? '')).join('')).join('\n').trim();
const refOf = (node: any): string | undefined => { const f = node?.strRef?.f ?? node?.numRef?.f ?? node?.multiLvlStrRef?.f; return typeof f === 'string' ? f : f && typeof f === 'object' ? f['#text'] : undefined; };
const splitRef = (ref: string): { sheet: string; s: { r: number; c: number }; e: { r: number; c: number } } | null => {
  const i = ref.lastIndexOf('!');
  const area = (i < 0 ? ref : ref.slice(i + 1)).replace(/\$/g, '');
  if (!/^[A-Za-z]+\d+(:[A-Za-z]+\d+)?$/.test(area) || area.includes(',')) return null;
  let sheet = i < 0 ? '' : ref.slice(0, i);
  if (/^'.*'$/.test(sheet)) sheet = sheet.slice(1, -1).replace(/''/g, "'");
  return { sheet, ...parseRange(area) };
};

export interface ReadChart { chart: SheetChart; sheetName: string; valueRefs: string[] }
/** A chart part as a SheetVue chart, for the kinds SheetVue draws. Null for the others (radar, stock, surface, bubble). */
export function readChartXml(text: string): ReadChart | null {
  let root: any;
  try { root = xml.parse(text)?.chartSpace?.chart; } catch { return null; }
  const plot = root?.plotArea;
  if (!plot) return null;
  const kinds: [string, ChartType][] = [['barChart', 'column'], ['bar3DChart', 'column'], ['lineChart', 'line'], ['line3DChart', 'line'], ['areaChart', 'area'], ['area3DChart', 'area'], ['pieChart', 'pie'], ['pie3DChart', 'pie'], ['doughnutChart', 'doughnut'], ['scatterChart', 'scatter']];
  const found = kinds.filter(([k]) => plot[k] !== undefined);
  if (!found.length) return null;
  const node = (k: string) => arr<any>(plot[k])[0];
  let type = found[0][1];
  const main = node(found[0][0]);
  let stacking: Stacking = 'none';
  const grouping = main?.grouping?.val;
  if (grouping === 'stacked') stacking = 'stacked'; else if (grouping === 'percentStacked') stacking = 'percent';
  if (type === 'column' && main?.barDir?.val === 'bar') type = 'bar';
  let sers: any[] = []; let comboLines = 1;
  if (plot.barChart !== undefined && plot.lineChart !== undefined) {
    type = 'combo'; stacking = 'none';
    const bars = arr<any>(plot.barChart).flatMap((b) => arr<any>(b.ser)); const lines = arr<any>(plot.lineChart).flatMap((b) => arr<any>(b.ser));
    sers = [...bars, ...lines]; comboLines = Math.max(1, lines.length);
  } else sers = found.flatMap(([k]) => arr<any>(plot[k]).flatMap((b) => arr<any>(b.ser)));
  if (!sers.length) return null;
  const names = sers.map((s) => refOf(s.tx)); const cats = refOf(sers[0].cat ?? sers[0].xVal); const vals = sers.map((s) => refOf(s.val ?? s.yVal));
  const boxes = [...names, cats, ...vals].filter((x): x is string => !!x).map(splitRef);
  if (!vals.every(Boolean) || boxes.some((b) => !b) || !boxes.length) return null;
  const sheetName = boxes[0]!.sheet;
  if (boxes.some((b) => b!.sheet !== sheetName)) return null;
  const s = { r: Math.min(...boxes.map((b) => b!.s.r)), c: Math.min(...boxes.map((b) => b!.s.c)) };
  const e = { r: Math.max(...boxes.map((b) => b!.e.r)), c: Math.max(...boxes.map((b) => b!.e.c)) };
  const firstVal = splitRef(vals[0]!)!;
  const single = firstVal.s.c === firstVal.e.c && firstVal.s.r === firstVal.e.r;
  const second = vals[1] ? splitRef(vals[1]) : null;
  const seriesIn = single ? (second && second.s.r !== firstVal.s.r ? 'rows' : 'columns') : firstVal.s.c === firstVal.e.c ? 'columns' : 'rows';
  const hasNames = names.some(Boolean); const hasCats = !!cats;
  const axes = [...arr<any>(plot.catAx), ...arr<any>(plot.valAx), ...arr<any>(plot.dateAx)];
  const axisTitle = (pos: string[]) => { const a = axes.find((x) => pos.includes(x?.axPos?.val) && x.title); return a ? richText(a.title) : ''; };
  const legendPos = root.legend?.legendPos?.val;
  const showVal = (n: any) => n?.dLbls?.showVal?.val === '1' || n?.dLbls?.showPercent?.val === '1';
  const chart: SheetChart = {
    id: newChartId(), type, stacking, range: `${cellRef(s.r, s.c)}:${cellRef(e.r, e.c)}`, seriesIn,
    headerRow: seriesIn === 'columns' ? hasNames : hasCats, labelColumn: seriesIn === 'columns' ? hasCats : hasNames,
    title: root.title ? richText(root.title) : '', xTitle: axisTitle(['b', 't']), yTitle: axisTitle(['l', 'r']),
    legend: root.legend === undefined ? 'none' : legendPos === 't' ? 'top' : legendPos === 'l' ? 'left' : legendPos === 'r' || legendPos === 'tr' ? 'right' : 'bottom',
    dataLabels: showVal(main) || sers.some(showVal), comboLines, left: 0, top: 0, width: 480, height: 300,
  };
  return { chart, sheetName, valueRefs: vals as string[] };
}

export interface DrawingItem { kind: 'image' | 'chart'; rid: string; from: { col: number; colOff: number; row: number; rowOff: number }; to?: { col: number; colOff: number; row: number; rowOff: number }; ext?: { cx: number; cy: number } }
/** The anchored pictures and charts of a drawing part. */
export function readDrawingXml(text: string): DrawingItem[] {
  let root: any;
  try { root = xml.parse(text)?.wsDr; } catch { return []; }
  if (!root) return [];
  const out: DrawingItem[] = [];
  const pos = (n: any) => ({ col: Number(n?.col ?? 0), colOff: Number(n?.colOff ?? 0), row: Number(n?.row ?? 0), rowOff: Number(n?.rowOff ?? 0) });
  for (const a of [...arr<any>(root.twoCellAnchor), ...arr<any>(root.oneCellAnchor)]) {
    const ext = a.ext ? { cx: Number(a.ext.cx ?? 0), cy: Number(a.ext.cy ?? 0) } : undefined;
    const blip = a.pic?.blipFill?.blip;
    const chartRef = a.graphicFrame?.graphic?.graphicData?.chart;
    const rid = blip ? blip.embed ?? blip['r:embed'] : chartRef ? chartRef.id ?? chartRef['r:id'] : undefined;
    if (!rid) continue;
    const picExt = a.pic?.spPr?.xfrm?.ext;
    out.push({ kind: blip ? 'image' : 'chart', rid, from: pos(a.from), to: a.to ? pos(a.to) : undefined, ext: ext ?? (picExt ? { cx: Number(picExt.cx ?? 0), cy: Number(picExt.cy ?? 0) } : undefined) });
  }
  return out;
}
/** Where an anchored item sits over the grid, in pixels. */
export function itemBox(sheet: LSheet, it: DrawingItem): { left: number; top: number; width: number; height: number } {
  const left = cellToPx(sheet, it.from.col, Math.round(it.from.colOff / EMU), 'col'); const top = cellToPx(sheet, it.from.row, Math.round(it.from.rowOff / EMU), 'row');
  let width = it.ext ? Math.round(it.ext.cx / EMU) : 0; let height = it.ext ? Math.round(it.ext.cy / EMU) : 0;
  if (it.to) { width = cellToPx(sheet, it.to.col, Math.round(it.to.colOff / EMU), 'col') - left; height = cellToPx(sheet, it.to.row, Math.round(it.to.rowOff / EMU), 'row') - top; }
  return { left, top, width: Math.max(20, width || 480), height: Math.max(20, height || 300) };
}

/** Does a chart rebuilt from a file read the same cells the file's chart named? */
export function sameSeries(sheet: LSheet, chart: SheetChart, valueRefs: string[]): boolean {
  const mine = chartData(sheet, chart).series.map((s) => s.valuesRef.replace(/^.*!/, ''));
  const theirs = valueRefs.map((r) => r.replace(/^.*!/, ''));
  return mine.length === theirs.length && mine.every((m, i) => m === theirs[i]);
}
export { colName, parseRef };
