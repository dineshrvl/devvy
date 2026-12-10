import type { Adapter } from './types';
import { asTree, isObj } from './model';

/**
 * BSON (MongoDB) through the bson package. A file of several documents one after another (as mongodump
 * writes) reads as a list, and a list of documents is written that way. ObjectIds read as their hex text.
 */
const docLength = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24);

export function looksBson(b: Uint8Array): boolean {
  if (b.length < 5) return false;
  let at = 0, docs = 0;
  while (at < b.length && docs < 1000) {
    const len = docLength(b, at);
    if (len < 5 || at + len > b.length || b[at + len - 1] !== 0) return false;
    if (len > 5 && !((b[at + 4] >= 1 && b[at + 4] <= 0x13) || b[at + 4] === 0x7f || b[at + 4] === 0xff)) return false;
    at += len; docs++;
  }
  return at === b.length;
}

export const bson: Adapter = {
  id: 'bson',
  detect: (s) => (looksBson(s.bytes) ? 60 : 0),
  read: async (s, _o, notes) => {
    const { BSON } = await import('bson');
    const docs: unknown[] = [];
    const b = s.bytes;
    let at = 0;
    try {
      while (at < b.length) {
        const len = docLength(b, at);
        if (len < 5 || at + len > b.length) throw new Error(`a document at byte ${at} runs past the end of the file`);
        docs.push(BSON.deserialize(b.subarray(at, at + len), { promoteBuffers: true, promoteLongs: true, promoteValues: true, useBigInt64: false }));
        at += len;
      }
    } catch (e) { throw new Error(`This is not valid BSON. ${(e as Error).message}`); }
    if (docs.length > 1) notes.push(`The ${docs.length} BSON documents were read as one list.`);
    return { kind: 'tree', value: docs.length === 1 ? docs[0] : docs };
  },
  write: async (d, o, notes) => {
    const { BSON } = await import('bson');
    const v = asTree(d, o);
    const plainDates = (x: unknown): unknown => (Array.isArray(x) ? x.map(plainDates) : isObj(x) ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, plainDates(y)])) : typeof x === 'bigint' ? BSON.Long.fromBigInt(x) : x);
    if (Array.isArray(v) && v.length && v.every(isObj)) {
      notes.push('The list was written as one BSON document per item, one after another, as mongodump writes them.');
      const parts = v.map((x) => BSON.serialize(plainDates(x) as Record<string, unknown>));
      const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
      return out;
    }
    if (!isObj(v)) { notes.push('BSON needs a document at the top, so the value was put under "items".'); return BSON.serialize({ items: plainDates(v) }); }
    return BSON.serialize(plainDates(v) as Record<string, unknown>);
  },
};
