import type { OptValues } from '~/core/types';
import type { Adapter } from './types';
import { asTree, toPlain } from './model';

/**
 * Protocol Buffers binary messages, with the .proto reader and wire codec of the gRPC tester. Needs the
 * .proto text (option "Proto definition") and the message type; without a type the first top-level message
 * that no other message uses is taken. Field names are as written in the .proto file; bytes are Base64.
 */
async function schema(o: OptValues) {
  const src = String(o.proto ?? '');
  if (!src.trim()) throw new Error('Protocol Buffers needs its .proto definition: paste it under "Proto definition" and name the message type.');
  const P = await import('~/legacy/api/proto');
  const file = P.parseProto(src);
  const own = [...file.messages.values()].filter((m) => !m.fullName.startsWith('google.protobuf.'));
  if (!own.length) throw new Error('The .proto definition has no message types.');
  const want = String(o.message ?? '').trim();
  let msg = want ? own.find((m) => m.fullName === want) ?? own.find((m) => m.name === want || m.fullName.endsWith(`.${want}`)) : undefined;
  if (want && !msg) throw new Error(`There is no message "${want}" in the .proto definition. Messages: ${own.map((m) => m.fullName).join(', ')}.`);
  if (!msg) {
    const used = new Set(own.flatMap((m) => m.fields.map((f) => f.map?.value ?? f.type)));
    msg = own.find((m) => !used.has(m.fullName) && !m.fullName.slice(file.package ? file.package.length + 1 : 0).includes('.')) ?? own[0];
  }
  return { P, file, type: msg.fullName };
}

export const protobuf: Adapter = {
  id: 'protobuf',
  read: async (s, o, notes) => {
    const { P, file, type } = await schema(o);
    notes.push(`Read as the message ${type}.`);
    try { return { kind: 'tree', value: P.decodeMessage(file, type, s.bytes) }; }
    catch (e) { throw new Error(`This is not a valid ${type} message. ${(e as Error).message}`); }
  },
  write: async (d, o, notes) => {
    const { P, file, type } = await schema(o);
    const v = toPlain(asTree(d, o), notes);
    if (Array.isArray(v)) throw new Error(`A Protocol Buffers file holds one ${type} message, so the data must be one object, not a list. Put the list in a repeated field of a message.`);
    return P.encodeMessage(file, type, v);
  },
};
