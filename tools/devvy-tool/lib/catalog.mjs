/**
 * Tool catalogs: an organisation's signed list of tools that Devvy apps subscribe to.
 *
 * catalog.json is { "format": "devvy-tool-catalog", "version": 1, "token": "<body>.<signature>" }.
 * The token has the same shape as tool packs (docs/tool-packs.md): base64url(body) "." base64url(sig),
 * Ed25519 over "devvy-studio-toolcatalog-v1." + body, signed with the company key (the same kind of
 * key as company tool packs: `devvy-tool keygen` or backend/scripts/sign_toolpack.py --keygen; the app
 * trusts it once it is added in Settings > Tool packs > Add company pack key). The body:
 *
 *   { "typ": "toolcatalog", "kid": "acme-1", "id": "acme", "name": "Acme tools", "org": "Acme",
 *     "updated": "2026-12-09T10:00:00Z",
 *     "tools": [{ "id", "name", "version", "description", "category", "icon", "frontend", "backend",
 *                 "owner", "url": "tools/checksum-1.0.0.zip", "sha256", "size", "released" }] }
 *
 * `url` may be relative to catalog.json. The app downloads a tool's zip, checks its sha256 against
 * the signed catalog, then checks the files against the zip's checksums.sha256.
 */
import crypto from 'node:crypto';

export const CATALOG_CONTEXT = 'devvy-studio-toolcatalog-v1.';
export const CATALOG_FORMAT = 'devvy-tool-catalog';

export const b64u = (buf) => Buffer.from(buf).toString('base64url');
export const unb64u = (s) => Buffer.from(String(s), 'base64url');

const PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

/** A key pair as the tool-pack script prints it: public and private (32-byte seed), both base64url. */
export function generateKeypair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return { publicKey: publicKey.export({ format: 'jwk' }).x, privateKey: privateKey.export({ format: 'jwk' }).d };
}

const privateKeyObject = (seedB64) => {
  const seed = unb64u(seedB64);
  if (seed.length !== 32) throw new Error('The private key must be 32 bytes, base64url (what devvy-tool keygen prints).');
  return crypto.createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, seed]), format: 'der', type: 'pkcs8' });
};
export const publicKeyOf = (seedB64) => crypto.createPublicKey(privateKeyObject(seedB64)).export({ format: 'jwk' }).x;

export function signCatalog(body, privateKeyB64, kid) {
  const full = { ...body, typ: 'toolcatalog', kid };
  const raw = Buffer.from(JSON.stringify(full), 'utf8');
  const sig = crypto.sign(null, Buffer.concat([Buffer.from(CATALOG_CONTEXT), raw]), privateKeyObject(privateKeyB64));
  return { format: CATALOG_FORMAT, version: 1, token: `${b64u(raw)}.${b64u(sig)}` };
}

/** Verify a catalog.json against { kid: publicKey } and return its body. Throws with a readable message. */
export function verifyCatalog(file, keys) {
  if (!file || file.format !== CATALOG_FORMAT || typeof file.token !== 'string') throw new Error('This is not a Devvy tool catalog.');
  const [body, sig] = file.token.split('.');
  const raw = unb64u(body);
  const data = JSON.parse(raw.toString('utf8'));
  const pub = keys[data.kid];
  if (!pub) throw new Error(`The catalog is signed with key "${data.kid}", which is not trusted.`);
  const key = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: pub }, format: 'jwk' });
  if (!crypto.verify(null, Buffer.concat([Buffer.from(CATALOG_CONTEXT), raw]), key, unb64u(sig))) throw new Error('The catalog has been altered or is not genuine.');
  if (data.typ !== 'toolcatalog') throw new Error('This is not a tool catalog.');
  return data;
}

/** The catalog body with one tool added or replaced (by id). */
export function upsertTool(body, entry) {
  const tools = (body.tools ?? []).filter((t) => t.id !== entry.id);
  return { ...body, updated: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), tools: [...tools, entry].sort((a, b) => a.id.localeCompare(b.id)) };
}

/** The catalog entry for a manifest and its zip. */
export function entryFor(manifest, { url, sha256, size }) {
  return {
    id: manifest.id, name: manifest.name, version: manifest.version, description: manifest.description ?? '',
    category: manifest.category, icon: manifest.icon, frontend: manifest.frontend?.type, backend: manifest.backend?.type,
    ...(manifest.owner ? { owner: manifest.owner.name } : {}), url, sha256, size, released: new Date().toISOString().slice(0, 10),
  };
}
