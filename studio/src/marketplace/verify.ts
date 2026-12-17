/**
 * The marketplace index: a signed list of plugins. Same shape as a tool pack or a catalog,
 * base64url(body).base64url(signature), Ed25519 over INDEX_CONTEXT + body, with its own context so
 * neither can pass as the other. The public index must be signed by a Devvy key; a company's own
 * index by a company key the person added (Settings > Tool packs). See docs/design/marketplace-security.md.
 */
import { devvyKeys, unb64u, verifySigned, type KeySet } from '~/toolpacks/verify';
import keyFile from './keys.json';
import { INDEX_CONTEXT, INDEX_FORMAT, readIndexBody, type MarketIndex } from './plugin.mjs';

export class PluginError extends Error {
  constructor(message: string, readonly code: 'consent' | 'refused' | 'failed' = 'refused') { super(message); }
}

/** Keys that may sign the public index: the marketplace's own (keys.json) and Devvy's tool pack keys. */
export const marketplaceKeys = (): KeySet => ({ ...(keyFile as { keys: KeySet }).keys, ...devvyKeys() });

export interface IndexFile { format: string; version: number; token: string }

/** Verify an index file and return its checked body. Throws PluginError on anything wrong. */
export async function verifyIndex(file: unknown, keys: KeySet = marketplaceKeys()): Promise<MarketIndex> {
  const f = file as Partial<IndexFile> | null;
  if (!f || f.format !== INDEX_FORMAT || typeof f.token !== 'string') throw new PluginError('This is not a Devvy marketplace list.');
  if (f.version !== 1) throw new PluginError('The marketplace list was made for a newer Devvy. Update the app.');
  const parts = f.token.split('.');
  if (parts.length !== 2) throw new PluginError('The marketplace list is not valid.');
  let body: Uint8Array, sig: Uint8Array, raw: { kid?: unknown };
  try { body = unb64u(parts[0]); sig = unb64u(parts[1]); raw = JSON.parse(new TextDecoder().decode(body)); } catch { throw new PluginError('The marketplace list is not valid.'); }
  const kid = String(raw?.kid ?? '');
  const pub = Object.prototype.hasOwnProperty.call(keys, kid) ? keys[kid] : undefined;
  if (!pub) throw new PluginError('The marketplace list is signed with a key this version does not trust.');
  if (!await verifySigned(pub, INDEX_CONTEXT, body, sig)) throw new PluginError('The marketplace list has been altered or is not genuine.');
  try { return readIndexBody(raw); } catch (e) { throw new PluginError((e as Error).message); }
}
