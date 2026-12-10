import type { Adapter } from './types';
import { asTree, mapsToObjects, toBinaryReady } from './model';

/** MessagePack through @msgpack/msgpack. Several values one after another read as a list. 64-bit integers stay exact. */
export async function decodeMsgpack(bytes: Uint8Array): Promise<unknown> {
  const M = await import('@msgpack/msgpack');
  const o = { useBigInt64: true };
  try { return mapsToObjects(M.decode(bytes, o)); }
  catch (e) {
    if (!/extra/i.test((e as Error).message)) throw e;
    return [...M.decodeMulti(bytes, o)].map(mapsToObjects);
  }
}

export const msgpack: Adapter = {
  id: 'msgpack',
  read: async (s) => {
    try { return { kind: 'tree', value: await decodeMsgpack(s.bytes) }; }
    catch (e) { throw new Error(`This is not valid MessagePack. ${(e as Error).message}`); }
  },
  write: async (d, o, notes) => {
    const M = await import('@msgpack/msgpack');
    return M.encode(toBinaryReady(asTree(d, o), notes), { useBigInt64: true });
  },
};
