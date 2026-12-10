/**
 * Apple property lists. XML plists are read and written; binary plists (bplist00) are read. Dates become
 * Date values (ISO text in JSON) and <data> becomes bytes (Base64 text in JSON).
 */
import type { Adapter } from './types';
import { indentOf } from './types';
import { asTree, fromBase64, isObj, toBase64, type Obj } from './model';

const isBinary = (b: Uint8Array) => b.length > 40 && String.fromCharCode(...b.subarray(0, 8)) === 'bplist00';

export function readBinaryPlist(b: Uint8Array): unknown {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const t = b.length - 32;
  const offSize = b[t + 6], refSize = b[t + 7];
  const num = (at: number, size: number): number => { let v = 0; for (let k = 0; k < size; k++) v = v * 256 + b[at + k]; return v; };
  const numObjects = num(t + 8, 8), top = num(t + 16, 8), tableAt = num(t + 24, 8);
  if (!offSize || !refSize || tableAt + numObjects * offSize > t) throw new Error('This binary plist is damaged: its offset table is out of range.');
  const offsets = Array.from({ length: numObjects }, (_, k) => num(tableAt + k * offSize, offSize));
  const seen = new Set<number>();
  const obj = (ref: number): unknown => {
    if (seen.has(ref)) throw new Error('This binary plist refers to itself in a loop.');
    seen.add(ref);
    try { return read(offsets[ref]); } finally { seen.delete(ref); }
  };
  const lengthAt = (at: number, low: number): [number, number] => {
    if (low !== 0xf) return [low, at + 1];
    const size = 1 << (b[at + 1] & 0xf);
    return [num(at + 2, size), at + 2 + size];
  };
  const read = (at: number): unknown => {
    const m = b[at], hi = m >> 4, low = m & 0xf;
    switch (hi) {
      case 0x0: return m === 0x08 ? false : m === 0x09 ? true : null;
      case 0x1: {
        const size = 1 << low;
        if (size === 8) { const v = dv.getBigInt64(at + 1); return v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v; }
        if (size === 16) return dv.getBigInt64(at + 9);
        return num(at + 1, size);
      }
      case 0x2: return low === 2 ? dv.getFloat32(at + 1) : dv.getFloat64(at + 1);
      case 0x3: return new Date(Date.UTC(2001, 0, 1) + dv.getFloat64(at + 1) * 1000);
      case 0x4: { const [len, s] = lengthAt(at, low); return b.slice(s, s + len); }
      case 0x5: { const [len, s] = lengthAt(at, low); return String.fromCharCode(...b.subarray(s, s + len)); }
      case 0x6: { const [len, s] = lengthAt(at, low); return new TextDecoder('utf-16be').decode(b.subarray(s, s + len * 2)); }
      case 0x8: return { UID: num(at + 1, low + 1) };
      case 0xa: { const [len, s] = lengthAt(at, low); return Array.from({ length: len }, (_, k) => obj(num(s + k * refSize, refSize))); }
      case 0xd: {
        const [len, s] = lengthAt(at, low);
        const out: Obj = {};
        for (let k = 0; k < len; k++) out[String(obj(num(s + k * refSize, refSize)))] = obj(num(s + (len + k) * refSize, refSize));
        return out;
      }
      default: throw new Error(`This binary plist holds an object type this reader does not know (0x${m.toString(16)}).`);
    }
  };
  return obj(top);
}

export async function readXmlPlist(text: string): Promise<unknown> {
  const { DOMParser } = await import('@xmldom/xmldom');
  let failed = '';
  const doc = new DOMParser({ onError: (level: string, msg: string) => { if (level !== 'warning') failed ||= msg; } } as any).parseFromString(text, 'text/xml');
  if (failed) throw new Error(`This is not a valid plist. ${failed}`);
  const els = (n: any): any[] => Array.from(n.childNodes as ArrayLike<any>).filter((c) => c.nodeType === 1);
  const root = doc.documentElement as any;
  if (!root || root.nodeName !== 'plist') throw new Error('This is not a plist: there is no <plist> element.');
  const val = (e: any): unknown => {
    const txt = () => e.textContent ?? '';
    switch (e.nodeName) {
      case 'dict': {
        const out: Obj = {};
        const kids = els(e);
        for (let k = 0; k < kids.length; k += 2) { if (kids[k].nodeName !== 'key') throw new Error('This plist has a <dict> entry without a <key>.'); out[kids[k].textContent ?? ''] = kids[k + 1] ? val(kids[k + 1]) : null; }
        return out;
      }
      case 'array': return els(e).map(val);
      case 'string': return txt();
      case 'integer': { const s = txt().trim(); const v = Number(s); return Number.isSafeInteger(v) ? v : BigInt(s); }
      case 'real': return Number(txt());
      case 'true': return true;
      case 'false': return false;
      case 'date': return new Date(txt().trim());
      case 'data': return fromBase64(txt());
      default: throw new Error(`This plist holds an element this reader does not know: <${e.nodeName}>.`);
    }
  };
  const first = els(root)[0];
  return first ? val(first) : null;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export function writeXmlPlist(v: unknown, indent: number | string = '\t', notes: string[] = []): string {
  const pad = typeof indent === 'number' ? ' '.repeat(indent || 0) : indent;
  const nl = pad ? '\n' : '';
  const walk = (x: unknown, at: string): string => {
    const inner = at + pad;
    if (x === null || x === undefined) { if (!notes.includes('Plists have no null: empty values were written as empty strings.')) notes.push('Plists have no null: empty values were written as empty strings.'); return `${at}<string></string>`; }
    if (typeof x === 'boolean') return `${at}<${x}/>`;
    if (typeof x === 'number') return Number.isInteger(x) ? `${at}<integer>${x}</integer>` : `${at}<real>${x}</real>`;
    if (typeof x === 'bigint') return `${at}<integer>${x}</integer>`;
    if (typeof x === 'string') return `${at}<string>${esc(x)}</string>`;
    if (x instanceof Date) return `${at}<date>${x.toISOString().replace(/\.\d{3}Z$/, 'Z')}</date>`;
    if (x instanceof Uint8Array) return `${at}<data>${toBase64(x)}</data>`;
    if (Array.isArray(x)) return x.length ? `${at}<array>${nl}${x.map((y) => walk(y, inner)).join(nl)}${nl}${at}</array>` : `${at}<array/>`;
    if (isObj(x)) {
      const e = Object.entries(x);
      return e.length ? `${at}<dict>${nl}${e.map(([k, y]) => `${inner}<key>${esc(k)}</key>${nl}${walk(y, inner)}`).join(nl)}${nl}${at}</dict>` : `${at}<dict/>`;
    }
    return `${at}<string>${esc(String(x))}</string>`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n${walk(v, '')}\n</plist>\n`;
}

export const plist: Adapter = {
  id: 'plist',
  detect: (s) => (isBinary(s.bytes) ? 99 : /<!DOCTYPE plist|<plist[\s>]/.test(s.text().slice(0, 500)) ? 95 : 0),
  read: async (s) => ({ kind: 'tree', value: isBinary(s.bytes) ? readBinaryPlist(s.bytes) : await readXmlPlist(s.text()) }),
  write: async (d, o, notes) => {
    const ind = indentOf(o);
    return writeXmlPlist(asTree(d, o), o.indent === undefined ? '\t' : ind, notes);
  },
};
