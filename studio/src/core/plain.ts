/**
 * Tool results in a form that survives JSON and postMessage, for hosts that run tools outside the
 * app's screens (the VS Code extension, later the command line and MCP server). Text stays text;
 * images, media and files become base64.
 */
import type { Output } from './types';

export type PlainOutput =
  | { kind: 'text'; value: string; language?: string; filename?: string }
  | { kind: 'binary'; base64: string; filename: string; mime: string }
  | { kind: 'files'; files: { base64: string; filename: string; mime: string }[] }
  | { kind: 'multi'; parts: { title: string; output: PlainOutput }[] };

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const csvCell = (v: string | number) => { const s = String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export async function toPlain(o: Output): Promise<PlainOutput> {
  switch (o.kind) {
    case 'code': return { kind: 'text', value: o.value, language: o.language, filename: o.filename };
    case 'kv': {
      // A label that appears more than once (sample and population standard deviation) keeps its hint, so the lines can be told apart.
      const seen = new Map<string, number>();
      for (const r of o.rows) seen.set(r.label, (seen.get(r.label) ?? 0) + 1);
      return { kind: 'text', value: o.rows.map((r) => `${r.label}${r.hint && (seen.get(r.label) ?? 0) > 1 ? ` (${r.hint})` : ''}: ${r.value}`).join('\n') };
    }
    case 'table': return { kind: 'text', value: [o.columns, ...o.rows].map((r) => r.map(csvCell).join(',')).join('\n'), language: 'csv', filename: o.filename };
    case 'html': return { kind: 'text', value: o.source ?? o.html, language: 'html', filename: o.filename };
    case 'image':
    case 'media': return { kind: 'binary', base64: await blobToBase64(o.blob), filename: o.filename, mime: o.blob.type || 'application/octet-stream' };
    case 'files': return { kind: 'files', files: await Promise.all(o.files.map(async (f) => ({ base64: await blobToBase64(f.blob), filename: f.filename, mime: f.blob.type || 'application/octet-stream' }))) };
    case 'multi': return { kind: 'multi', parts: await Promise.all(o.parts.map(async (p) => ({ title: p.title, output: await toPlain(p.output) }))) };
    default: return { kind: 'text', value: '' };
  }
}

/**
 * The text to put in an editor for a result: the code itself, or the first text part of a
 * multi-part result. Undefined when the result is only binary.
 */
export function plainText(o: PlainOutput): { value: string; language?: string } | undefined {
  if (o.kind === 'text') return { value: o.value, language: o.language };
  if (o.kind === 'multi') for (const p of o.parts) { const t = plainText(p.output); if (t) return t; }
  return undefined;
}
