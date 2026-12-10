/**
 * What a dropped file or pasted text is: by extension first (with a look at the content where an extension
 * is shared, such as .xml for plists or .txt for anything), then by content: magic bytes for binary files,
 * and each text format's own test for text.
 */
import { DATA_FORMATS, FILE_KINDS, sourceLabel, type DataFormat, type SourceId } from './meta';
import { ADAPTERS } from './index';
import { decodeMsgpack } from './msgpack';
import { decodeCbor } from './cbor';
import type { Src } from './types';

export interface Detection { id: SourceId; by: 'extension' | 'content' | 'chosen'; label: string; note?: string }

const EXT = new Map<string, SourceId>();
for (const k of FILE_KINDS) for (const e of k.ext) EXT.set(e, k.id);
for (const f of DATA_FORMATS) for (const e of f.ext) if (!EXT.has(e)) EXT.set(e, f.id);

export function extOf(name: string): string {
  const n = name.toLowerCase().replace(/^.*[\\/]/, '');
  if (/^\.env(\.[\w-]+)?$/.test(n) || /\.env$/.test(n)) return 'env';
  if (/\.(tar\.gz|tar\.bz2|tar\.xz)$/.test(n)) return 'tgz';
  return /\.([a-z0-9]+)$/.exec(n)?.[1] ?? '';
}

const isText = (b: Uint8Array) => {
  const head = b.subarray(0, 4096);
  if ((head[0] === 0xff && head[1] === 0xfe) || (head[0] === 0xfe && head[1] === 0xff)) return true;
  let ctl = 0;
  for (const c of head) { if (c === 0) return false; if ((c < 0x20 && c !== 9 && c !== 10 && c !== 13 && c !== 12) || c === 0x7f) ctl++; }
  return !head.length || ctl / head.length < 0.05;
};

/** The best text format for some text, with how sure it is (0 to 100). */
export async function sniffText(text: string, s: Src): Promise<{ id: SourceId; score: number }> {
  const t = text.trim();
  if (!t) return { id: 'text', score: 0 };
  const scores: [SourceId, number][] = [];
  const add = (id: SourceId, n: number) => { if (n > 0) scores.push([id, n]); };
  for (const id of ['json', 'ndjson', 'plist', 'xml', 'hcl', 'env', 'csv', 'tsv'] as DataFormat[]) add(id, ADAPTERS[id].detect!(s));
  if (/^<!doctype html|^<html[\s>]|<body[\s>]/i.test(t)) add('html', 92);
  else if (/^<table[\s>]/i.test(t)) add('html-table', 85);
  else add('html-table', ADAPTERS['html-table'].detect!(s));
  const md = ADAPTERS['markdown-table'].detect!(s);
  if (md) add(/^#{1,6}\s|\n#{1,6}\s|^\s*[-*]\s|\n\s*[-*]\s/.test(t) ? 'markdown' : 'markdown-table', md);
  else if (/^#{1,6}\s.+/m.test(t) && /\n\n/.test(t)) add('markdown', 45);
  if (/^[[{]/.test(t) && !scores.some(([id]) => id === 'json')) {
    try {
      const { parseLenient } = await import('~/tools/developer/_jsonLenient');
      const r = parseLenient(t);
      add(r.notes.some((n) => /comment/i.test(n)) && !r.notes.some((n) => /unquoted|single|hex|infinity|nan|leading/i.test(n)) ? 'jsonc' : 'json5', 80);
    } catch { /* not JSON-like */ }
  }
  scores.sort((a, b) => b[1] - a[1]);
  const best = scores[0];
  if (best && best[1] >= 70) return { id: best[0], score: best[1] };
  // Config-like text: the Config converter's own detection tells TOML, INI, .properties and YAML apart.
  const lines = t.split(/\r?\n/).filter((l) => l.trim() && !/^\s*[#;!]/.test(l));
  const configish = lines.some((l) => /^\s*[\w."'-]+\s*[=:]/.test(l) || /^\s*\[[^\]]+\]\s*$/.test(l) || /^\s*- /.test(l));
  if (best && (!configish || best[0] === 'tsv' || (best[0] === 'csv' && !lines.some((l) => /^\s*[\w."'-]+\s*(=|:\s)/.test(l))))) return { id: best[0], score: best[1] };
  if (configish) {
    const { detectConfig } = await import('~/tools/developer/_config');
    return { id: detectConfig(t), score: 50 };
  }
  return best ? { id: best[0], score: best[1] } : { id: 'text', score: 10 };
}

export async function detectSource(s: Src, chosen?: string): Promise<Detection> {
  if (chosen && chosen !== 'auto') return { id: chosen as SourceId, by: 'chosen', label: sourceLabel(chosen) };
  const ext = s.name ? extOf(s.name) : '';
  const byExt = EXT.get(ext === 'tgz' ? 'tgz' : ext);
  const done = (id: SourceId, by: Detection['by'], note?: string): Detection => ({ id, by, label: sourceLabel(id), ...(note ? { note } : {}) });
  const b = s.bytes;
  const text = isText(b);

  if (byExt) {
    // Extensions shared by several formats: look inside.
    if (byExt === 'xml' && ADAPTERS.plist.detect!(s)) return done('plist', 'content', 'An XML file holding a property list.');
    if (byExt === 'json' && text) {
      try { JSON.parse(s.text()); } catch {
        if (ADAPTERS.ndjson.detect!(s)) return done('ndjson', 'content', 'A .json file with one JSON value per line.');
        const sniff = await sniffText(s.text(), s);
        if (sniff.id === 'jsonc' || sniff.id === 'json5') return done(sniff.id, 'content');
      }
    }
    if (byExt === 'text' && text) { const sniff = await sniffText(s.text(), s); if (sniff.score >= 60) return done(sniff.id, 'content', `A .${ext} file that holds ${sourceLabel(sniff.id)}.`); }
    // A text file with a binary format's extension (a TypeScript .ts is not a video stream).
    const binaryKind = ['audio', 'video', 'archive', 'docx', 'pptx', 'pdf', 'epub', 'mobi', 'msgpack', 'cbor', 'bson', 'avro', 'parquet', 'odt', 'doc', 'iwork', 'xps', 'visio', 'publisher'].includes(byExt);
    if (binaryKind && text && b.length > 16) { const sniff = await sniffText(s.text(), s); const id = sniff.score >= 50 ? sniff.id : 'text'; return done(id, 'content', `The .${ext} file holds text: ${sourceLabel(id)}.`); }
    return done(byExt, 'extension');
  }

  // Binary content: magic bytes.
  for (const id of ['parquet', 'avro', 'plist', 'cbor'] as DataFormat[]) if (ADAPTERS[id].detect!(s) >= 90) return done(id, 'content');
  // Kindle books: a Palm database whose type and creator say BOOKMOBI (or a Topaz book, refused when converted).
  if (b.length > 68 && String.fromCharCode(...b.subarray(60, 68)) === 'BOOKMOBI') return done('mobi', 'content');
  if (!text || b[0] === 0x25 /* %PDF */) {
    const { detectType } = await import('~/tools/files/_detect');
    const d = detectType(b.subarray(0, 65536));
    if (d) {
      if (d.ext === 'docx' || d.ext === 'docm') return done('docx', 'content');
      if (d.ext === 'odt') return done('odt', 'content');
      if (d.ext === 'rtf') return done('rtf', 'content');
      if (d.ext === 'xlsx' || d.ext === 'xls' || d.ext === 'ods') return done('xlsx', 'content');
      if (d.ext === 'pptx' || d.ext === 'ppt' || d.ext === 'odp') return done('pptx', 'content');
      if (d.ext === 'pdf') return done('pdf', 'content');
      if (d.ext === 'epub') return done('epub', 'content');
      if (d.group === 'image' || d.group === 'audio' || d.group === 'video' || d.group === 'archive') return done(d.group, 'content', d.label);
      if (d.ext === 'svg') return done('image', 'content', 'SVG picture');
    }
  }
  if (!text) {
    if (ADAPTERS.bson.detect!(s)) return done('bson', 'content', 'Recognised from the document lengths BSON stores; choose another format under "From" if this is wrong.');
    try { const v = await decodeMsgpack(b); if (v && typeof v === 'object') return done('msgpack', 'content', 'The bytes decode as MessagePack; choose another format under "From" if this is wrong.'); } catch { /* not MessagePack */ }
    try { const v = await decodeCbor(b); if (v && typeof v === 'object') return done('cbor', 'content', 'The bytes decode as CBOR; choose another format under "From" if this is wrong.'); } catch { /* not CBOR */ }
    throw new Error(`The format of ${s.name ? `"${s.name}"` : 'this data'} was not recognised. Choose it under "From".`);
  }
  const sniff = await sniffText(s.text(), s);
  return done(sniff.id, 'content');
}
