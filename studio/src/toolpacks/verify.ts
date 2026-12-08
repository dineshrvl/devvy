/**
 * Tool packs: signed bundles of sandboxed tools that arrive without a reinstall.
 *
 * A pack is a token `base64url(body).base64url(signature)`, Ed25519 over CONTEXT + body, the same
 * shape as licence tokens (backend/licensing/tokens.py) but with its own context so a licence can
 * never be passed off as a pack or the other way round. Public packs must be signed by a Devvy key;
 * org packs by a key the user's company added in Settings. See docs/tool-packs.md.
 */
import type { Category } from '~/core/types';
import type { UserToolDef } from '~/state/store';
import devvyKeyFile from './keys.json';

export const PACK_CONTEXT = 'devvy-studio-toolpack-v1.';

export type PackPlan = 'community' | 'pro' | 'enterprise';
export interface PackPermissions { network?: boolean }
export interface PackTool extends Omit<UserToolDef, 'allowSecrets'> { category?: Category }
export interface ToolPack {
  kid: string; typ: 'toolpack'; id: string; name: string; version: string; released: string;
  channel: 'public' | 'org'; org?: string; minPlan: PackPlan; freeFrom?: string;
  summary?: string; category?: Category; permissions?: PackPermissions;
  tools: PackTool[];
}

export class PackError extends Error {}

/** Key id -> base64url raw Ed25519 public key. */
export type KeySet = Record<string, string>;

const env = (import.meta.env ?? {}) as Record<string, string | boolean | undefined>;

/** Devvy's own keys, copied from backend/licensing/public_keys.json (a test keeps them equal). */
const BUILT_IN: KeySet = { ...(devvyKeyFile as { keys: KeySet }).keys };

/**
 * Extra trusted keys for development and tests only: VITE_TOOLPACK_DEV_KEYS='{"kid":"pub"}' in a dev
 * server, or setTestKeys() in a unit test. Production builds ignore both.
 */
let testKeys: KeySet = (() => {
  if (!env.DEV && env.MODE !== 'test') return {};
  try { return JSON.parse(String(env.VITE_TOOLPACK_DEV_KEYS || '{}')) as KeySet; } catch { return {}; }
})();
export function setTestKeys(keys: KeySet) {
  if (!env.DEV && env.MODE !== 'test') return;
  testKeys = { ...keys };
}
export const devvyKeys = (): KeySet => ({ ...BUILT_IN, ...testKeys });

export function unb64u(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new PackError('This is not a valid tool pack.');
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Compare semver-ish versions (x.y.z, pre-release sorts before its release). */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [core, pre = ''] = v.split('-', 2);
    return { nums: core.split('.').map((n) => Number(n) || 0), pre };
  };
  const pa = parse(a), pb = parse(b);
  for (let i = 0; i < 3; i++) {
    const d = (pa.nums[i] ?? 0) - (pb.nums[i] ?? 0);
    if (d) return Math.sign(d);
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre < pb.pre ? -1 : 1;
}

const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const DATE = /^\d{4}-\d{2}-\d{2}/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;
const LANG = /^[a-z0-9+#-]{1,24}$/i;
const CATEGORIES: Category[] = ['developer', 'data', 'text', 'security', 'images', 'pdf', 'media', 'files', 'design', 'utilities', 'business', 'social', 'api', 'devops', 'office', 'my-tools'];

/** Check the body's shape. Throws a readable PackError. */
export function validatePack(p: any): ToolPack {
  const bad = (why: string): never => { throw new PackError(`This tool pack is not valid: ${why}.`); };
  if (!p || typeof p !== 'object') bad('no contents');
  if (p.typ !== 'toolpack') bad('it is not a tool pack');
  if (typeof p.id !== 'string' || !SLUG.test(p.id)) bad('bad id');
  if (typeof p.name !== 'string' || !p.name.trim()) bad('no name');
  if (typeof p.version !== 'string' || !SEMVER.test(p.version)) bad('the version is not semver');
  if (typeof p.released !== 'string' || !DATE.test(p.released)) bad('no release date');
  if (p.channel !== 'public' && p.channel !== 'org') bad('unknown channel');
  if (!['community', 'pro', 'enterprise'].includes(p.minPlan)) bad('unknown plan');
  if (p.freeFrom !== undefined && (typeof p.freeFrom !== 'string' || !DATE.test(p.freeFrom))) bad('freeFrom is not a date');
  if (p.category !== undefined && !CATEGORIES.includes(p.category)) bad('unknown category');
  if (!Array.isArray(p.tools) || !p.tools.length || p.tools.length > 200) bad('no tools');
  const network = p.permissions?.network === true;
  const ids = new Set<string>();
  for (const t of p.tools) {
    if (!t || typeof t.id !== 'string' || !SLUG.test(t.id)) bad('a tool has a bad id');
    if (ids.has(t.id)) bad(`tool id "${t.id}" appears twice`);
    ids.add(t.id);
    if (typeof t.name !== 'string' || typeof t.code !== 'string') bad(`tool "${t.id}" is incomplete`);
    if (t.code.length > 200_000) bad(`tool "${t.id}" is too large`);
    if ('allowSecrets' in t) bad(`tool "${t.id}" asks for secrets, which packs may never have`);
    if (t.allowNetwork && !network) bad(`tool "${t.id}" uses the network but the pack does not declare it`);
    if (t.category !== undefined && !CATEGORIES.includes(t.category)) bad(`tool "${t.id}" has an unknown category`);
    if (!Array.isArray(t.options ?? [])) bad(`tool "${t.id}" has bad options`);
  }
  // Keep only known fields and sane values; nothing else from the body reaches the app.
  return {
    kid: String(p.kid), typ: 'toolpack', id: p.id, name: p.name.slice(0, 80), version: p.version, released: p.released,
    channel: p.channel, org: p.channel === 'org' && typeof p.org === 'string' ? p.org.slice(0, 80) : undefined,
    minPlan: p.minPlan, freeFrom: p.freeFrom, summary: typeof p.summary === 'string' ? p.summary.slice(0, 300) : undefined,
    category: p.category, permissions: { network },
    tools: p.tools.map((t: any): PackTool => ({
      id: t.id, name: t.name.slice(0, 80), description: String(t.description ?? '').slice(0, 300),
      inputLanguage: LANG.test(t.inputLanguage) ? t.inputLanguage : 'plaintext',
      outputLanguage: LANG.test(t.outputLanguage) ? t.outputLanguage : 'plaintext',
      options: (t.options ?? []).filter((o: any) => o && typeof o.id === 'string' && /^[\w-]{1,40}$/.test(o.id)).map((o: any) => ({
        id: o.id, label: String(o.label ?? o.id).slice(0, 60), kind: ['text', 'number', 'toggle'].includes(o.kind) ? o.kind : 'text',
        default: o.default === undefined ? undefined : String(o.default).slice(0, 2000),
      })),
      code: t.code, allowNetwork: network && !!t.allowNetwork, category: t.category,
    })),
  };
}

const keyCache = new Map<string, Promise<CryptoKey>>();
function importKey(pub: string): Promise<CryptoKey> {
  let k = keyCache.get(pub);
  if (!k) {
    k = crypto.subtle.importKey('raw', unb64u(pub) as BufferSource, { name: 'Ed25519' }, false, ['verify']);
    keyCache.set(pub, k);
    k.catch(() => keyCache.delete(pub));
  }
  return k;
}

/**
 * Whether `sig` is a valid Ed25519 signature by `pub` (base64url raw key) over `context + body`.
 * Shared with signed tool policies (access/signed.ts), which use the same company key.
 */
export async function verifySigned(pub: string, context: string, body: Uint8Array, sig: Uint8Array): Promise<boolean> {
  const ctx = new TextEncoder().encode(context);
  const msg = new Uint8Array(ctx.length + body.length);
  msg.set(ctx); msg.set(body, ctx.length);
  try { return await crypto.subtle.verify({ name: 'Ed25519' }, await importKey(pub), sig as BufferSource, msg as BufferSource); }
  catch { return false; }
}

/**
 * Verify a pack token and return its checked body. Public packs need a Devvy key, org packs a key
 * the user added. Throws PackError on a bad signature, unknown key, wrong type or invalid body.
 * Plan rules are separate (see rules.ts): verification says only who published it.
 */
export async function verifyPack(token: string, opts: { devvy?: KeySet; org?: KeySet } = {}): Promise<ToolPack> {
  const parts = token.trim().split('.');
  if (parts.length !== 2) throw new PackError('This is not a valid tool pack.');
  const body = unb64u(parts[0]);
  const sig = unb64u(parts[1]);
  let raw: any;
  try { raw = JSON.parse(new TextDecoder().decode(body)); } catch { throw new PackError('This is not a valid tool pack.'); }
  if (!raw || typeof raw !== 'object') throw new PackError('This is not a valid tool pack.');
  if (raw.typ !== 'toolpack') throw new PackError('This is not a tool pack.');
  const keys = raw.channel === 'org' ? (opts.org ?? {}) : (opts.devvy ?? devvyKeys());
  const pub = Object.prototype.hasOwnProperty.call(keys, String(raw.kid)) ? keys[String(raw.kid)] : undefined;
  if (!pub) {
    throw new PackError(raw.channel === 'org'
      ? "This company pack is signed with a key you have not added. Add your company's pack key first."
      : 'This tool pack was signed with a key this version does not know.');
  }
  const ctx = new TextEncoder().encode(PACK_CONTEXT);
  const msg = new Uint8Array(ctx.length + body.length);
  msg.set(ctx); msg.set(body, ctx.length);
  let ok = false;
  try { ok = await crypto.subtle.verify({ name: 'Ed25519' }, await importKey(pub), sig as BufferSource, msg as BufferSource); }
  catch { ok = false; }
  if (!ok) throw new PackError('This tool pack has been altered or is not genuine.');
  return validatePack(raw);
}

/** Parse "kid:publicKey" (what sign_toolpack.py --keygen prints). */
export function parseOrgKey(text: string): { kid: string; key: string } {
  const m = text.trim().match(/^([A-Za-z0-9_.-]{1,64})\s*[:= ]\s*([A-Za-z0-9_-]{43})$/);
  if (!m) throw new PackError('Paste the key as kid:publicKey, for example acme-1:AbC…');
  if (unb64u(m[2]).length !== 32) throw new PackError('That is not an Ed25519 public key.');
  return { kid: m[1], key: m[2] };
}
