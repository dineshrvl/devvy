/**
 * Shared plumbing for Office Open XML packages (.docx, .xlsx, .pptx): open the zip, read and write
 * XML parts, relationships, document properties. Light enough to import at the top of a screen;
 * JSZip itself is loaded on first use.
 */
import type JSZipT from 'jszip';
import type { Output } from '~/core/types';

export type Zip = JSZipT;
export type Kind = 'docx' | 'xlsx' | 'pptx';

export const MIME = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip', pdf: 'application/pdf',
} as const;

export const ACCEPT = {
  docx: `.docx,.docm,${MIME.docx}`,
  xlsx: `.xlsx,.xlsm,${MIME.xlsx}`,
  pptx: `.pptx,.pptm,${MIME.pptx}`,
  sheet: `.xlsx,.xlsm,.xlsb,.xls,.ods,.csv,.tsv,.tab,${MIME.xlsx},text/csv`,
  office: `.docx,.docm,.xlsx,.xlsm,.pptx,.pptm`,
  pdf: '.pdf,application/pdf',
  image: 'image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif',
} as const;

export const NS = {
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  s: 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
  ct: 'http://schemas.openxmlformats.org/package/2006/content-types',
  cp: 'http://schemas.openxmlformats.org/package/2006/metadata/core-properties',
  dc: 'http://purl.org/dc/elements/1.1/',
  dcterms: 'http://purl.org/dc/terms/',
  ep: 'http://schemas.openxmlformats.org/officeDocument/2006/extended-properties',
  wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
  v: 'urn:schemas-microsoft-com:vml',
} as const;

const MAIN: Record<Kind, string> = { docx: 'word/document.xml', xlsx: 'xl/workbook.xml', pptx: 'ppt/presentation.xml' };
const LABEL: Record<Kind, string> = { docx: 'Word document (.docx)', xlsx: 'Excel workbook (.xlsx)', pptx: 'PowerPoint presentation (.pptx)' };

export async function bytesOf(src: Blob | Uint8Array | ArrayBuffer): Promise<Uint8Array> {
  if (src instanceof Uint8Array) return src;
  if (src instanceof ArrayBuffer) return new Uint8Array(src);
  return new Uint8Array(await src.arrayBuffer());
}
export const blobOf = (data: Uint8Array | ArrayBuffer | string, type: string): Blob => new Blob([data as BlobPart], { type });

/** True for the old binary container (.doc/.xls/.ppt) which is also what a password-protected OOXML file is wrapped in. */
export const isCfb = (b: Uint8Array) => b.length > 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;

/** Open an Office package. With `kind`, also checks it is that kind of file and explains what is wrong when it is not. */
export async function openPackage(src: Blob | Uint8Array | ArrayBuffer, kind?: Kind): Promise<Zip> {
  const bytes = await bytesOf(src);
  const what = kind ? LABEL[kind] : 'Office file (.docx, .xlsx or .pptx)';
  if (isCfb(bytes)) throw new Error(`This file is either password protected or in the older binary format (.doc, .xls, .ppt). Remove the password or save it in the current format, then choose it again. Expected: ${what}.`);
  const { default: JSZip } = await import('jszip');
  let zip: Zip;
  try { zip = await JSZip.loadAsync(bytes); } catch { throw new Error(`This file could not be read. Expected: ${what}.`); }
  if (kind && !zip.file(MAIN[kind])) {
    const other = (Object.keys(MAIN) as Kind[]).find((k) => zip.file(MAIN[k]));
    throw new Error(other ? `This is a ${LABEL[other]}, not a ${what}.` : `This file is not a ${what}.`);
  }
  return zip;
}
/** Which kind of package this is, or null. */
export const kindOf = (zip: Zip): Kind | null => (Object.keys(MAIN) as Kind[]).find((k) => zip.file(MAIN[k])) ?? null;

export async function savePackage(zip: Zip, kind: Kind): Promise<Blob> {
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  return blobOf(bytes, MIME[kind]);
}

export function parseXml(text: string): Document {
  const doc = new DOMParser().parseFromString(text.replace(/^﻿/, ''), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('A part of this file is not valid XML; the file may be damaged.');
  return doc;
}
export function xmlString(doc: Document | Element): string {
  const s = new XMLSerializer().serializeToString(doc);
  return s.startsWith('<?xml') ? s : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${s}`;
}
export async function readText(zip: Zip, path: string): Promise<string | null> {
  const f = zip.file(path);
  return f ? f.async('string') : null;
}
export async function readXml(zip: Zip, path: string): Promise<Document | null> {
  const t = await readText(zip, path);
  return t == null ? null : parseXml(t);
}
export function writeXml(zip: Zip, path: string, doc: Document | Element): void { zip.file(path, xmlString(doc)); }

/** Elements by namespace and local name, in document order. */
export const els = (root: Document | Element, ns: string, local: string): Element[] => Array.from(root.getElementsByTagNameNS(ns, local));
/** Direct children by local name. */
export const kids = (el: Element, local?: string): Element[] => Array.from(el.children).filter((c) => !local || c.localName === local);
export const kid = (el: Element | null | undefined, local: string): Element | null => (el ? kids(el, local)[0] ?? null : null);
/** An attribute by local name whatever its prefix (w:val, r:id ...). */
export function attr(el: Element | null | undefined, local: string): string | null {
  if (!el) return null;
  for (const a of Array.from(el.attributes)) if (a.localName === local) return a.value;
  return null;
}
export const escXml = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]!));
export const escHtml = escXml;

export interface Rel { id: string; type: string; target: string; external: boolean }
/** "word/document.xml" -> "word/_rels/document.xml.rels" */
export function relsPath(part: string): string {
  const i = part.lastIndexOf('/');
  return `${part.slice(0, i + 1)}_rels/${part.slice(i + 1)}.rels`;
}
/** Resolve a relationship target against the part that owns it. */
export function resolveTarget(part: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const out = part.split('/').slice(0, -1);
  for (const seg of target.split('/')) { if (seg === '..') out.pop(); else if (seg !== '.') out.push(seg); }
  return out.join('/');
}
export async function relsOf(zip: Zip, part: string): Promise<Rel[]> {
  const doc = await readXml(zip, part === '' ? '_rels/.rels' : relsPath(part));
  if (!doc) return [];
  return els(doc, NS.rel, 'Relationship').map((r) => ({
    id: r.getAttribute('Id') ?? '', type: (r.getAttribute('Type') ?? '').split('/').pop() ?? '',
    target: r.getAttribute('TargetMode') === 'External' ? r.getAttribute('Target') ?? '' : resolveTarget(part, r.getAttribute('Target') ?? ''),
    external: r.getAttribute('TargetMode') === 'External',
  }));
}

export interface Props { title: string; subject: string; creator: string; keywords: string; description: string; lastModifiedBy: string; revision: string; created: string; modified: string; category: string; application: string; appVersion: string; company: string; manager: string; template: string; pages: string; words: string; slides: string; totalTime: string }
const CORE: [keyof Props, string, string][] = [['title', NS.dc, 'title'], ['subject', NS.dc, 'subject'], ['creator', NS.dc, 'creator'], ['keywords', NS.cp, 'keywords'], ['description', NS.dc, 'description'],
  ['lastModifiedBy', NS.cp, 'lastModifiedBy'], ['revision', NS.cp, 'revision'], ['created', NS.dcterms, 'created'], ['modified', NS.dcterms, 'modified'], ['category', NS.cp, 'category']];
const APP: [keyof Props, string][] = [['application', 'Application'], ['appVersion', 'AppVersion'], ['company', 'Company'], ['manager', 'Manager'], ['template', 'Template'], ['pages', 'Pages'], ['words', 'Words'], ['slides', 'Slides'], ['totalTime', 'TotalTime']];

/** Document properties from docProps/core.xml and docProps/app.xml. Missing values are empty strings. */
export async function readProps(zip: Zip): Promise<Props> {
  const out = {} as Props;
  const core = await readXml(zip, 'docProps/core.xml').catch(() => null), app = await readXml(zip, 'docProps/app.xml').catch(() => null);
  for (const [k, ns, local] of CORE) out[k] = (core && els(core, ns, local)[0]?.textContent) || '';
  for (const [k, local] of APP) out[k] = (app && els(app, NS.ep, local)[0]?.textContent) || '';
  return out;
}

/**
 * Remove personal metadata from the package properties: author, last modified by, company, manager,
 * title, subject, keywords, comments, category, revision, template, editing time and custom properties.
 * Returns the names of the fields that held a value. Format-specific leftovers (comment authors,
 * tracked-change authors, rsids) are the caller's job.
 */
export async function scrubProps(zip: Zip): Promise<string[]> {
  const removed: string[] = [];
  // A properties part that cannot be read is an error, not "nothing to remove": it may still hold the details.
  const strict = (path: string) => readXml(zip, path).catch(() => {
    throw new Error(`${path} in this file is not valid XML, so the personal details in it could not be removed. The file was not changed; open it in its Office program and save it again, then try once more.`);
  });
  const core = await strict('docProps/core.xml');
  if (core) {
    for (const [k, ns, local] of CORE) {
      if (k === 'created' || k === 'modified') continue;
      for (const e of els(core, ns, local)) { if (e.textContent) removed.push(k); e.textContent = k === 'revision' ? '1' : ''; }
    }
    for (const e of els(core, NS.cp, 'lastPrinted')) e.remove();
    writeXml(zip, 'docProps/core.xml', core);
  }
  const app = await strict('docProps/app.xml');
  if (app) {
    for (const local of ['Company', 'Manager', 'Template', 'HyperlinkBase']) for (const e of els(app, NS.ep, local)) { if (e.textContent) removed.push(local.toLowerCase()); e.textContent = ''; }
    for (const e of els(app, NS.ep, 'TotalTime')) e.textContent = '0';
    writeXml(zip, 'docProps/app.xml', app);
  }
  const custom = await strict('docProps/custom.xml');
  if (custom) {
    const props = Array.from(custom.documentElement.children);
    if (props.length) removed.push(`${props.length} custom ${props.length === 1 ? 'property' : 'properties'}`);
    props.forEach((p) => p.remove());
    writeXml(zip, 'docProps/custom.xml', custom);
  }
  return [...new Set(removed)];
}

/** Zip several results into one download. */
export async function zipFiles(files: { blob: Blob; filename: string }[]): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const z = new JSZip();
  const seen = new Map<string, number>();
  for (const f of files) {
    const n = seen.get(f.filename) ?? 0;
    seen.set(f.filename, n + 1);
    const name = n ? f.filename.replace(/(\.[^.]*)?$/, `-${n + 1}$1`) : f.filename;
    z.file(name, await bytesOf(f.blob));
  }
  return blobOf(await z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), MIME.zip);
}

/** A file result with a short summary beside it. */
export function fileOut(file: { blob: Blob; filename: string } | { blob: Blob; filename: string }[], rows: { label: string; value: string; hint?: string }[] = [], fileTitle = 'File'): Output {
  const files = Array.isArray(file) ? file : [file];
  if (!rows.length) return { kind: 'files', files };
  return { kind: 'multi', parts: [{ title: files.length > 1 ? 'Files' : fileTitle, output: { kind: 'files', files } }, { title: 'Summary', output: { kind: 'kv', rows } }] };
}
/** File names safe on every platform. */
export const safeName = (s: string, fallback = 'file') => (s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || fallback);
