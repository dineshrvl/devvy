/** Test helpers: plugins packed and an index signed with a throwaway key, as the real build does. */
import { INDEX_CONTEXT, INDEX_FORMAT, listingOf, packPlugin, readPackage, sha256Hex, type IndexPlugin, type PluginManifest, type PluginPackage, type Revoked } from './plugin.mjs';

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function keypair() {
  const kp = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  return { priv: kp.privateKey, pub: b64u(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))) };
}

export async function signIndexFile(body: object, priv: CryptoKey, kid = 'test', context = INDEX_CONTEXT) {
  const bytes = new TextEncoder().encode(JSON.stringify({ ...body, kid }));
  const msg = new Uint8Array([...new TextEncoder().encode(context), ...bytes]);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, priv, msg));
  return { format: INDEX_FORMAT, version: 1, token: `${b64u(bytes)}.${b64u(sig)}` };
}

export const manifest = (over: Partial<PluginManifest> = {}): PluginManifest => ({
  manifestVersion: 1, id: 'acme/json-extras', name: 'JSON extras', summary: 'More JSON tools.', description: 'Sorts the keys of a JSON document.\n\nNothing leaves your device.', version: '1.0.0',
  publisher: { name: 'Acme', github: 'acme' }, license: 'MIT', categories: ['data'], icon: 'Braces', pricing: { model: 'free' },
  links: { repository: 'https://github.com/acme/devvy-json-extras' },
  tools: [{ id: 'sort', file: 'tools/sort.json' }], ...over,
});
export const scriptTool = (code = 'return input;') => ({ kind: 'script', name: 'Sort keys', description: 'Sorts keys.', script: { code } });
export const httpTool = (url = 'https://api.acme.dev/run') => ({ kind: 'http', name: 'Call Acme', http: { method: 'POST', url, headers: [{ name: 'Authorization', value: 'Bearer {{acmeToken}}' }], body: '{{input | json}}' } });

export interface Packed { text: string; pkg: PluginPackage; entry: IndexPlugin }
/** Pack a plugin and make the index entry the registry build would list for it. */
export async function packed(m: PluginManifest = manifest(), tools: Record<string, unknown> = { sort: scriptTool() }, skills: Record<string, string> = {}): Promise<Packed> {
  const text = packPlugin(m, tools, skills);
  const pkg = readPackage(text) as PluginPackage;
  if (pkg.issues.length) throw new Error(pkg.issues.join('; '));
  const entry: IndexPlugin = {
    ...listingOf(pkg), released: '2026-12-01', versions: [m.version], firstParty: false,
    package: { url: `packages/${m.id}-${m.version}.devvyplugin`, sha256: await sha256Hex(text), size: new TextEncoder().encode(text).length },
  };
  return { text, pkg, entry };
}

export const indexBody = (plugins: IndexPlugin[], over: { serial?: number; revoked?: Partial<Revoked>; name?: string } = {}) => ({
  typ: 'marketplace-index', name: over.name ?? 'Devvy Marketplace', serial: over.serial ?? 1000, issued: '2026-12-17T10:00:00Z', plugins,
  revoked: { plugins: [], versions: [], ...(over.revoked ?? {}) },
});
