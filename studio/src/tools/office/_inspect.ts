/** What is inside an Office package: parts and sizes, fonts, embedded files, macros and links to the outside. */
import { els, kindOf, NS, readProps, readXml, type Kind, type Props, type Zip } from './_ooxml';
import { externalLinks } from './_excelPkg';

export interface PartInfo { path: string; type: string; size: number; packed: number; group: string }
export interface Inspection {
  kind: Kind | null; props: Props; parts: PartInfo[]; groups: { group: string; parts: number; size: number; packed: number }[];
  fonts: { name: string; uses: number; embedded: boolean }[]; embedded: { path: string; what: string; size: number }[];
  macros: string[]; links: { part: string; kind: string; target: string }[]; signed: boolean; total: number; packed: number;
}

const GROUPS: [RegExp, string][] = [
  [/\/media\//, 'Pictures, audio and video'], [/\/embeddings\/|oleObject|\/activeX\//, 'Embedded files and objects'], [/vbaProject|vbaData|macrosheets|customUI/i, 'Macros and custom ribbon'],
  [/\/fonts\//, 'Embedded fonts'], [/^ppt\/slides\//, 'Slides'], [/^ppt\/notesSlides\//, 'Speaker notes'], [/^ppt\/(slideLayouts|slideMasters|theme|notesMasters|handoutMasters)\//, 'Layouts, masters and themes'],
  [/^xl\/worksheets\//, 'Sheets'], [/^xl\/sharedStrings\.xml$/, 'Cell text (shared strings)'], [/^xl\/(charts|drawings|chartsheets)\//, 'Charts and drawings'], [/^xl\/pivot/, 'Pivot tables and caches'], [/^xl\/externalLinks\//, 'External link caches'],
  [/^word\/document\.xml$/, 'Document text'], [/^word\/(header|footer|footnotes|endnotes|comments)/, 'Headers, footers, notes and comments'], [/^(word|xl|ppt)\/(charts|drawings|diagrams)\//, 'Charts and drawings'],
  [/styles|theme|numbering|fontTable|settings/i, 'Styles and settings'], [/^docProps\/thumbnail/, 'Preview thumbnail'], [/^docProps\/|^customXml\//, 'Properties and custom data'], [/_rels\/|\[Content_Types\]/, 'Package plumbing'],
];
const groupOf = (path: string) => GROUPS.find(([re]) => re.test(path))?.[1] ?? 'Other';
const MEDIA: Record<string, string> = { png: 'Picture', jpg: 'Picture', jpeg: 'Picture', gif: 'Picture', bmp: 'Picture', tif: 'Picture', tiff: 'Picture', emf: 'Vector picture', wmf: 'Vector picture', svg: 'Vector picture', wdp: 'Picture', mp4: 'Video', m4v: 'Video', mov: 'Video', wmv: 'Video', avi: 'Video', mp3: 'Audio', wav: 'Audio', m4a: 'Audio', wma: 'Audio' };

export async function inspectPackage(zip: Zip, fileName = ''): Promise<Inspection> {
  const kind = kindOf(zip);
  const types = await readXml(zip, '[Content_Types].xml').catch(() => null);
  const defaults = new Map<string, string>(), overrides = new Map<string, string>();
  if (types) {
    for (const d of els(types, NS.ct, 'Default')) defaults.set((d.getAttribute('Extension') ?? '').toLowerCase(), d.getAttribute('ContentType') ?? '');
    for (const o of els(types, NS.ct, 'Override')) overrides.set((o.getAttribute('PartName') ?? '').replace(/^\//, ''), o.getAttribute('ContentType') ?? '');
  }
  const parts: PartInfo[] = [];
  const texts = new Map<string, string>();
  for (const f of Object.values(zip.files)) {
    if (f.dir) continue;
    const meta = (f as unknown as { _data?: { uncompressedSize?: number; compressedSize?: number } })._data;
    let size = meta?.uncompressedSize, packed = meta?.compressedSize;
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    if (/^(xml|rels|vml)$/.test(ext) && (size ?? 0) < 30_000_000) { const t = await f.async('string'); texts.set(f.name, t); size ??= t.length; }
    if (size == null) size = (await f.async('uint8array')).length;
    parts.push({ path: f.name, type: overrides.get(f.name) ?? defaults.get(ext) ?? '', size, packed: packed ?? size, group: groupOf(f.name) });
  }
  parts.sort((a, b) => b.size - a.size);
  const groups = new Map<string, { group: string; parts: number; size: number; packed: number }>();
  for (const p of parts) { const g = groups.get(p.group) ?? { group: p.group, parts: 0, size: 0, packed: 0 }; g.parts++; g.size += p.size; g.packed += p.packed; groups.set(p.group, g); }

  // Fonts named by the content. Names that start with + are references to the theme's fonts, not fonts themselves.
  const uses = new Map<string, number>();
  const count = (name: string) => { const n = name.trim(); if (n && !n.startsWith('+') && !n.startsWith('@')) uses.set(n, (uses.get(n) ?? 0) + 1); };
  for (const [path, t] of texts) {
    if (/_rels\/|docProps\/|\[Content_Types\]/.test(path)) continue;
    for (const m of t.matchAll(/\b(?:typeface|w:ascii|w:hAnsi|w:eastAsia|w:cs)="([^"]+)"/g)) count(m[1]);
    if (/^xl\//.test(path)) for (const m of t.matchAll(/<(?:name|rFont) val="([^"]+)"/g)) count(m[1]);
    if (/fontTable\.xml$/.test(path)) for (const m of t.matchAll(/<w:font w:name="([^"]+)"/g)) if (!uses.has(m[1])) uses.set(m[1], 0);
  }
  const embeddedFonts = new Set<string>();
  const fontTable = texts.get('word/fontTable.xml') ?? '';
  for (const m of fontTable.matchAll(/<w:font w:name="([^"]+)"[^>]*>([\s\S]*?)<\/w:font>/g)) if (/<w:embed(Regular|Bold|Italic|BoldItalic)\b/.test(m[2])) embeddedFonts.add(m[1]);
  for (const m of (texts.get('ppt/presentation.xml') ?? '').matchAll(/<p:embeddedFont>[\s\S]*?typeface="([^"]+)"/g)) embeddedFonts.add(m[1]);
  const fonts = [...uses].map(([name, n]) => ({ name, uses: n, embedded: embeddedFonts.has(name) })).sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name));

  const embedded = parts.filter((p) => /\/media\/|\/embeddings\/|\/activeX\/.*\.bin$|\/fonts\/|oleObject\d*\.bin$/.test(p.path)).map((p) => {
    const ext = p.path.split('.').pop()?.toLowerCase() ?? '';
    const what = /\/fonts\//.test(p.path) ? 'Embedded font' : /\/embeddings\//.test(p.path) ? (/\.(docx?|xls[xmb]?|pptx?)$/i.test(p.path) ? 'Embedded Office file' : 'Embedded object (OLE)') : /activeX/.test(p.path) ? 'ActiveX control' : MEDIA[ext] ?? 'Media';
    return { path: p.path, what, size: p.size };
  });

  const macros: string[] = [];
  const vba = parts.filter((p) => /vbaProject\.bin$/i.test(p.path));
  if (vba.length) macros.push(`VBA macro project (${vba.map((p) => p.path).join(', ')})`);
  if (parts.some((p) => /^xl\/macrosheets\//.test(p.path))) macros.push('Excel 4.0 macro sheets (XLM)');
  // Only the type of the main part counts: some writers list macro-enabled types as unused defaults.
  const mainPart = { docx: 'word/document.xml', xlsx: 'xl/workbook.xml', pptx: 'ppt/presentation.xml' }[kind ?? 'docx'];
  if (/macroEnabled/i.test(overrides.get(mainPart) ?? '')) macros.push('The file declares itself macro-enabled');
  if (/\.(docm|dotm|xlsm|xltm|xlam|pptm|potm|ppsm|ppam)$/i.test(fileName)) macros.push(`Macro-enabled file extension (.${fileName.split('.').pop()})`);
  if (parts.some((p) => /^customUI\//.test(p.path))) macros.push('Custom ribbon that can call macros (customUI)');
  if (parts.some((p) => /\/activeX\//.test(p.path))) macros.push('ActiveX controls');
  const dde = [...texts].some(([p, t]) => /^word\//.test(p) && /\bDDE(AUTO)?\b/.test(t) && /instrText|w:fldSimple/.test(t));
  if (dde) macros.push('DDE field that can run a command when the document opens');

  return {
    kind, props: await readProps(zip), parts, groups: [...groups.values()].sort((a, b) => b.size - a.size), fonts, embedded, macros,
    links: await externalLinks(zip), signed: parts.some((p) => /^_xmlsignatures\//.test(p.path)),
    total: parts.reduce((a, p) => a + p.size, 0), packed: parts.reduce((a, p) => a + p.packed, 0),
  };
}
