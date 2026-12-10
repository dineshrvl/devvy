import type { Adapter } from './types';
import { asTree, mapsToObjects, toBinaryReady } from './model';

/**
 * CBOR through cborg. Date tags (0, 1) become dates and bignum tags (2, 3) big integers; any other tag is
 * read as the value it wraps. Maps with keys that are not text read with their keys as JSON text.
 */
export async function decodeCbor(bytes: Uint8Array): Promise<unknown> {
  const [{ decode }, T] = await Promise.all([import('cborg'), import('cborg/taglib')]);
  const known: Record<number, (d: any) => unknown> = { 0: T.dateDecoder, 1: T.dateDecoder, 2: T.bigIntDecoder, 3: T.bigNegIntDecoder };
  const tags = new Proxy([] as any[], { get: (t, k) => (typeof k === 'string' && /^\d+$/.test(k) ? known[+k] ?? ((d: () => unknown) => d()) : (t as any)[k]) });
  return mapsToObjects(decode(bytes, { useMaps: true, tags, allowUndefined: true, coerceUndefinedToNull: true }));
}

export const cbor: Adapter = {
  id: 'cbor',
  // Self-described CBOR starts with tag 55799 (d9 d9 f7).
  detect: (s) => (s.bytes[0] === 0xd9 && s.bytes[1] === 0xd9 && s.bytes[2] === 0xf7 ? 95 : 0),
  read: async (s) => {
    try { return { kind: 'tree', value: await decodeCbor(s.bytes) }; }
    catch (e) { throw new Error(`This is not valid CBOR. ${(e as Error).message}`); }
  },
  write: async (d, o, notes) => {
    const { encode } = await import('cborg');
    return encode(toBinaryReady(asTree(d, o), notes));
  },
};
