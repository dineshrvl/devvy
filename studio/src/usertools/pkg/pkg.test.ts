/**
 * Onboarded tools (devvy-tool.json version 2) in the app: the shared validator and schema stay in
 * step, the bridge's message checks and page, trust, package -> Tool, replies -> outputs, remote
 * calls (hosts, trust, headers, SSE), zip packages, the signed catalog and role rules.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Ajv2020 from 'ajv/dist/2020';
import { zipSync, strToU8 } from 'fflate';

vi.mock('~/components/ask', () => ({ askConfirm: vi.fn(async () => true) }));

import { askConfirm } from '~/components/ask';
import { useStore, type UserToolDef } from '~/state/store';
import { roleAllows } from '~/access/policy';
import { exportTools, isManifestV2, parseToolFile } from '../format';
import { toTool } from '../convert';
import { stableStringify, trustMaterial, validateManifest, type Manifest } from './manifest.mjs';
import { buildWebAppDoc, PACKAGE_CSP, PACKAGE_SANDBOX, resolveRef, validateBridgeMessage } from './bridge';
import { fingerprint, forgetTrust, trustedHere, trustPrompt } from './trust';
import { cannotRunHere, outputFor, parseSse, replyToOutput, runsWhere, viaFetch } from './run';
import { packageToTool } from './tool';
import { addFromZip, bundleOf, draftFor, readPackage, saveTool } from './install';
import { CATALOG_CONTEXT, catalogUrl, plan, toolZipUrl, verifyCatalog } from './catalog';

const root = resolve(__dirname, '../../../..');
const cli = join(root, 'tools/devvy-tool');
const templates = readdirSync(join(cli, 'fixtures/full')); // full manifests (the templates use the folder convention)
const manifestOf = (t: string): Manifest => validateManifest(JSON.parse(readFileSync(join(cli, 'fixtures/full', t, 'devvy-tool.json'), 'utf8'))).manifest!;
const filesOf = (dir: string, base = dir): Record<string, Uint8Array> => {
  const out: Record<string, Uint8Array> = {};
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) Object.assign(out, filesOf(p, base));
    else out[p.slice(base.length + 1).split('\\').join('/')] = new Uint8Array(readFileSync(p));
  }
  return out;
};

describe('the shared manifest validator and schema', () => {
  it('the app runs the same validator as the CLI (a byte-identical copy)', () => {
    for (const f of ['manifest.mjs', 'manifest.d.mts']) {
      expect(readFileSync(join(__dirname, f), 'utf8'), `${f} differs from tools/devvy-tool/lib/${f}: copy it again`).toBe(readFileSync(join(cli, 'lib', f), 'utf8'));
    }
  });

  it('the published schema is the CLI\'s schema', () => {
    expect(JSON.parse(readFileSync(join(root, 'website/public/schemas/devvy-tool-v2.json'), 'utf8'))).toEqual(JSON.parse(readFileSync(join(cli, 'schema/devvy-tool-v2.schema.json'), 'utf8')));
  });

  it('every template is valid by the schema and by the validator', () => {
    const schema = JSON.parse(readFileSync(join(cli, 'schema/devvy-tool-v2.schema.json'), 'utf8'));
    const check = new Ajv2020({ allErrors: true, strict: false }).compile(schema);
    expect(templates.length).toBeGreaterThanOrEqual(7);
    for (const t of templates) {
      const data = JSON.parse(readFileSync(join(cli, 'fixtures/full', t, 'devvy-tool.json'), 'utf8'));
      expect(check(data), `${t}: ${JSON.stringify(check.errors)}`).toBe(true);
      const v = validateManifest(data, { files: new Set(Object.keys(filesOf(join(cli, 'fixtures/full', t)))) });
      expect(v.issues, t).toEqual([]);
    }
  });

  it('schema and validator agree on what is wrong', () => {
    const schema = JSON.parse(readFileSync(join(cli, 'schema/devvy-tool-v2.schema.json'), 'utf8'));
    const check = new Ajv2020({ allErrors: true, strict: false }).compile(schema);
    const good = JSON.parse(readFileSync(join(cli, 'fixtures/full/python/devvy-tool.json'), 'utf8'));
    for (const bad of [{ ...good, id: 'Bad Id' }, { ...good, backend: { type: 'command' } }, { ...good, frontend: { type: 'iframe' } }, { ...good, manifestVersion: 3 }, { ...good, extra: 1 }]) {
      expect(check(bad)).toBe(false);
      expect(validateManifest(bad).ok).toBe(false);
    }
  });
});

describe('format 1 and manifest files', () => {
  it('tells a manifest from a tools export, and exports an onboarded tool as its manifest', () => {
    const m = manifestOf('form');
    expect(isManifestV2(JSON.stringify(m))).toBe(true);
    expect(isManifestV2('{"format":"devvy-tool","version":1}')).toBe(false);
    expect(() => parseToolFile(JSON.stringify(m))).toThrow(/Add a tool/);
    const def = draftFor(m, { kind: 'manifest', ref: m.id });
    expect(JSON.parse(exportTools([def]))).toEqual(m);
    expect(JSON.parse(exportTools([def, { ...def, id: 'x', kind: 'script', code: 'return 1', name: 'S' } as UserToolDef])).tools).toHaveLength(1);
  });
});

describe('bridge', () => {
  it('accepts well-formed requests and refuses the rest', () => {
    expect(validateBridgeMessage({ devvy: 2, id: 1, method: 'getInputs' })).toMatchObject({ ok: true, msg: { method: 'getInputs', params: {} } });
    expect(validateBridgeMessage({ devvy: 2, id: 'a1', method: 'run', params: { inputs: { a: 'x' } } }).ok).toBe(true);
    expect(validateBridgeMessage({ type: 'devvy:init' })).toEqual({ ok: false, reason: 'not-bridge' });
    expect(validateBridgeMessage('hello')).toEqual({ ok: false, reason: 'not-bridge' });
    expect(validateBridgeMessage({ devvy: 2, id: 1, method: 'eval' }).ok).toBe(false);
    expect(validateBridgeMessage({ devvy: 2, id: -1, method: 'theme' }).ok).toBe(false);
    expect(validateBridgeMessage({ devvy: 2, id: '<script>', method: 'theme' }).ok).toBe(false);
    expect(validateBridgeMessage({ devvy: 2, id: 2, method: 'run', params: { inputs: [] } }).ok).toBe(false);
    expect(validateBridgeMessage({ devvy: 2, id: 2, method: 'run', params: [] }).ok).toBe(false);
    expect(validateBridgeMessage({ devvy: 2, id: 2, method: 'output', params: {} }).ok).toBe(false);
    expect(validateBridgeMessage({ devvy: 2, id: 3, method: 'run', params: { inputs: { big: 'x'.repeat(5_000_001) } } }).ok).toBe(false);
  });

  it('never lets the page keep an origin, navigate the app or reach the network', () => {
    expect(PACKAGE_SANDBOX.split(' ').sort()).toEqual(['allow-forms', 'allow-scripts']);
    expect(PACKAGE_CSP).toMatch(/default-src 'none'/);
    expect(PACKAGE_CSP).toMatch(/connect-src 'none'/);
    expect(PACKAGE_CSP).not.toMatch(/https?:/);
  });

  it('builds the web app template\'s page with its CSS and script inlined, the policy and the bridge first', () => {
    const files = filesOf(join(cli, 'fixtures/full/webapp'));
    const m = manifestOf('webapp');
    const doc = buildWebAppDoc(bundleOf(m, files), m.frontend.entry!, { mode: 'dark', tokens: { accent: 'rgb(1 2 3)', 'bad;}': 'x' } });
    expect(doc.indexOf('Content-Security-Policy')).toBeLessThan(doc.indexOf('window.devvy'));
    expect(doc.indexOf('window.devvy')).toBeLessThan(doc.indexOf('<main>'));
    expect(doc).not.toMatch(/src="app\.js"|href="style\.css"/);
    expect(doc).toContain('<style>');
    expect(doc).toContain('--devvy-accent:rgb(1 2 3)');
    expect(doc).toContain('devvy.run');
  });

  it('drops a page\'s own policy and base, escapes inlined scripts, and keeps paths inside the bundle', () => {
    const b64 = (s: string) => btoa(s);
    const files = { 'web/index.html': b64('<html><head><meta http-equiv="Content-Security-Policy" content="default-src *"><base href="https://evil.test/"></head><body><script src="a.js"></script><img src="../../etc/passwd"></body></html>'), 'web/a.js': b64('const s = "</script><b>x</b>";') };
    const doc = buildWebAppDoc(files, 'web/index.html');
    expect(doc).not.toContain('default-src *');
    expect(doc).not.toContain('<base');
    expect(doc).toContain('<\\/script><b>');
    expect(resolveRef('web/index.html', '../../etc/passwd')).toBeNull();
    expect(resolveRef('web/index.html', 'https://x.test/a.js')).toBeNull();
    expect(resolveRef('web/sub/index.html', '../a.js')).toBe('web/a.js');
    expect(() => buildWebAppDoc(files, 'web/missing.html')).toThrow(/not in the tool's files/);
  });
});

describe('trust', () => {
  beforeEach(() => localStorage.clear());
  it('fingerprints the trusted fields like the engine (sha256 of the stable JSON)', async () => {
    const m = manifestOf('python');
    const expected = createHash('sha256').update(stableStringify(trustMaterial(m))).digest('hex');
    expect(await fingerprint(m)).toBe(expected);
    // Changing what runs changes it; changing the description does not.
    expect(await fingerprint({ ...m, description: 'other' })).toBe(expected);
    expect(await fingerprint({ ...m, backend: { ...m.backend, start: ['python3', 'evil.py'] } })).not.toBe(expected);
  });

  it('needs no trust for client-side tools, and asks again when what runs changes', async () => {
    expect(await trustedHere(manifestOf('form'))).toBe(true);
    const m: Manifest = { ...manifestOf('python'), backend: { type: 'http', url: 'https://api.example.com', hosts: ['api.example.com'] } };
    expect(await trustedHere(m)).toBe(false);
    const { trustHere } = await import('./trust');
    await trustHere(m);
    expect(await trustedHere(m)).toBe(true);
    expect(await trustedHere({ ...m, backend: { ...m.backend, hosts: ['api.example.com', 'evil.test'] } })).toBe(false);
    forgetTrust(m.id);
    expect(await trustedHere(m)).toBe(false);
  });

  it('shows the publisher, what starts and the secrets in the prompt', () => {
    const m = manifestOf('python');
    const p = trustPrompt({ ...m, backend: { ...m.backend, secrets: [{ name: 'API_KEY', variable: 'acme_key' }] } });
    expect(p.body).toContain('Publisher: Example Team');
    expect(p.body).toContain('Starts this service on your computer: ');
    expect(p.body).toContain('acme_key');
    expect(trustPrompt(m, true).title).toMatch(/changed/);
  });
});

describe('a package as a tool', () => {
  it('maps inputs, options and where it runs', () => {
    const def = draftFor(manifestOf('form'), { kind: 'manifest', ref: 'slugify' });
    const tool = toTool(def);
    expect(tool).toMatchObject({ id: 'pkg-slugify', name: 'Slugify', category: 'text', icon: 'Link' });
    expect(tool.needsBackend).toBeUndefined();
    const mode = tool.modes![0];
    expect(mode.inputs).toEqual([expect.objectContaining({ id: 'title', kind: 'code', sample: 'Hello, World! Ça va?' })]);
    expect(mode.options).toEqual([expect.objectContaining({ id: 'separator', kind: 'text', default: '-' }), expect.objectContaining({ id: 'lowercase', kind: 'toggle', default: true })]);
    expect(mode.runsOn).toBe('client');
    const cmd = toTool(draftFor(manifestOf('command'), { kind: 'zip', ref: 'x' }));
    expect(cmd.needsBackend).toBe(true);
    expect(cmd.modes![0].inputs![0]).toMatchObject({ kind: 'file' });
    expect(toTool(draftFor(manifestOf('webapp'), { kind: 'zip', ref: 'x' })).view).toBeTypeOf('function');
  });

  it('says where each backend runs, and the web app never runs programs', () => {
    expect(runsWhere(manifestOf('form'))).toBe('sandbox');
    expect(runsWhere(manifestOf('java'))).toBe('engine');
    expect(runsWhere(manifestOf('command'))).toBe('engine');
    const remote: Manifest = { ...manifestOf('python'), backend: { type: 'http', url: 'https://api.example.com/tool' } };
    expect(runsWhere(remote)).toBe('remote');
    expect(runsWhere({ ...remote, backend: { type: 'http', url: 'http://127.0.0.1:9000' } })).toBe('engine');
    expect(packageToTool(draftFor(remote, { kind: 'manifest', ref: 'r' })).needsBackend).toBeUndefined();
    expect(cannotRunHere(manifestOf('command'), true)).toMatch(/never runs programs/);
    expect(cannotRunHere(manifestOf('python'), true)).toMatch(/starts a service/);
    expect(cannotRunHere(remote, true)).toBeNull();
    expect(cannotRunHere(manifestOf('command'), false)).toBeNull();
  });

  it('respects the roles the manifest names', () => {
    const m = { ...manifestOf('form'), access: { roles: ['finance'] } };
    const tool = toTool(draftFor(m, { kind: 'manifest', ref: 'x' }));
    expect(tool.roles).toEqual(['finance']);
    expect(roleAllows({ id: 'finance', name: 'Finance', mode: 'all', categories: [], tools: [] }, tool)).toBe(true);
    expect(roleAllows({ id: 'r2', name: 'finance', mode: 'all', categories: [], tools: [] }, tool)).toBe(true);
    expect(roleAllows({ id: 'support', name: 'Support', mode: 'all', categories: [], tools: [] }, tool)).toBe(false);
    // No roles set up on the device: the built-in Everyone role sees it.
    expect(roleAllows({ id: 'everyone', name: 'Everyone', mode: 'all', categories: [], tools: [] }, tool)).toBe(true);
  });
});

describe('replies', () => {
  const m = { outputs: [{ id: 'sum', label: 'Checksum', kind: 'text' as const }, { id: 't', kind: 'table' as const }, { id: 'k', kind: 'kv' as const }, { id: 'j', kind: 'json' as const }] };
  it('turns outputs and files into the app\'s output', () => {
    expect(replyToOutput({ outputs: { sum: 'abc' } }, m)).toEqual({ kind: 'code', value: 'abc', language: 'plaintext' });
    const multi = replyToOutput({ outputs: { sum: 'abc', t: { columns: ['a'], rows: [[1], ['x']] }, k: { size: 3 } }, files: [{ name: 'a.txt', base64: btoa('hi') }] }, m);
    expect(multi.kind).toBe('multi');
    const parts = (multi as { parts: { title: string; output: { kind: string } }[] }).parts;
    expect(parts.map((p) => [p.title, p.output.kind])).toEqual([['Checksum', 'code'], ['t', 'table'], ['k', 'kv'], ['a.txt', 'files']]);
    expect(outputFor({ id: 'j', kind: 'json' }, { a: 1 })).toEqual({ kind: 'code', value: '{\n  "a": 1\n}', language: 'json' });
    expect(() => replyToOutput({ error: 'Type a title.' }, m)).toThrow('Type a title.');
  });

  it('adds contract warnings for undeclared or mistyped outputs', () => {
    const o = replyToOutput({ outputs: { sum: 1, other: 'x' } }, m) as { kind: string; parts: { title: string }[] };
    expect(o.parts.at(-1)!.title).toBe('Contract warnings');
  });

  it('reads the result of an event stream', () => {
    expect(parseSse('event: progress\ndata: {"pct":50}\n\nevent: result\ndata: {"outputs":{"sum":"x"}}\n\n')).toEqual({ outputs: { sum: 'x' } });
    expect(() => parseSse('event: progress\ndata: {}\n\n')).toThrow(/without a result/);
  });
});

describe('remote services from the browser', () => {
  const m: Manifest = { ...manifestOf('python'), backend: { type: 'http', url: 'https://api.example.com/tool', hosts: ['api.example.com'], secrets: [{ name: 'TOKEN', variable: 'acme_token', header: 'Authorization', prefix: 'Bearer' }] } };
  beforeEach(() => { localStorage.clear(); vi.mocked(askConfirm).mockClear(); });
  afterEach(() => useStore.setState({ envs: [{ id: 'default', name: 'Default', vars: [] }], activeEnvId: 'default' }));

  it('asks for trust once, sends the contract body and the declared secret header, no cookies, no redirects', async () => {
    useStore.setState({ envs: [{ id: 'default', name: 'Default', vars: [{ key: 'acme_token', value: 's3cret' }, { key: 'other_secret', value: 'never' }] }], activeEnvId: 'default' } as never);
    const fetcher = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ outputs: { sha256: 'x' } }), { headers: { 'content-type': 'application/json' } }));
    const r = await viaFetch(m, { inputs: { text: 'hi' }, options: {} }, {}, undefined, fetcher as unknown as typeof fetch);
    expect(r).toEqual({ outputs: { sha256: 'x' } });
    expect(askConfirm).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('https://api.example.com/tool/run');
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit' });
    expect(JSON.parse(String(init.body))).toEqual({ devvy: 1, tool: m.id, inputs: { text: 'hi' }, options: {} });
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer s3cret');
    expect(JSON.stringify(init)).not.toContain('never');
    await viaFetch(m, { inputs: {}, options: {} }, {}, undefined, fetcher as unknown as typeof fetch);
    expect(askConfirm).toHaveBeenCalledTimes(1);
  });

  it('refuses hosts the tool does not declare, plain http, and runs nothing when trust is refused', async () => {
    const fetcher = vi.fn();
    await expect(viaFetch({ ...m, backend: { ...m.backend, url: 'https://evil.test' } }, { inputs: {}, options: {} }, {}, undefined, fetcher as never)).rejects.toThrow(/not one of the hosts/);
    await expect(viaFetch({ ...m, backend: { ...m.backend, url: 'http://api.example.com' } }, { inputs: {}, options: {} }, {}, undefined, fetcher as never)).rejects.toThrow(/https/);
    vi.mocked(askConfirm).mockResolvedValueOnce(false);
    await expect(viaFetch(m, { inputs: {}, options: {} }, {}, undefined, fetcher as never)).rejects.toThrow(/not trusted/);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('packages', () => {
  beforeEach(() => useStore.setState({ userTools: [] }));
  const zipOf = (files: Record<string, Uint8Array>) => zipSync(files);

  it('reads a zip with a top folder or tool/, and refuses unsafe paths', () => {
    const files = filesOf(join(cli, 'fixtures/full/form'));
    const nested = Object.fromEntries(Object.entries(files).map(([k, v]) => [`slugify-1.0.0/${k}`, v]));
    expect(Object.keys(readPackage(zipOf(nested)).files)).toContain('devvy-tool.json');
    const inTool = Object.fromEntries(Object.entries(files).map(([k, v]) => [`tool/${k}`, v]));
    expect(readPackage(zipOf(inTool)).files['backend/main.js']).toBeDefined();
    expect(() => readPackage(zipOf({ '../evil.sh': strToU8('x'), 'devvy-tool.json': strToU8('{}') }))).toThrow(/unsafe path/);
    expect(() => readPackage(zipOf({ 'readme.md': strToU8('x') }))).toThrow(/no devvy-tool.json/);
    expect(() => readPackage(strToU8('not a zip'))).toThrow(/not a zip/);
  });

  it('adds a client-side tool from a zip without the engine, keeps its script and tests, and updates it by id', async () => {
    const files = filesOf(join(cli, 'fixtures/full/form'));
    const r = await addFromZip(zipOf(files), 'slugify.zip');
    expect(r.replaced).toBe(false);
    expect(r.def.pkg!.engine).toBeUndefined();
    expect(Object.keys(r.def.pkg!.bundle!).sort()).toEqual(['backend/main.js', 'tests/contract.json']);
    expect(useStore.getState().userTools.map((t) => t.id)).toEqual(['pkg-slugify']);
    const v2 = JSON.parse(new TextDecoder().decode(files['devvy-tool.json']));
    v2.version = '1.1.0';
    const again = await addFromZip(zipOf({ ...files, 'devvy-tool.json': strToU8(JSON.stringify(v2)) }), 'slugify.zip');
    expect(again.replaced).toBe(true);
    expect(useStore.getState().userTools).toHaveLength(1);
    expect(useStore.getState().userTools[0].pkg!.manifest.version).toBe('1.1.0');
  });

  it('refuses a package whose checksum differs from the catalog, and an invalid manifest with every issue', async () => {
    const zip = zipOf(filesOf(join(cli, 'fixtures/full/form')));
    await expect(addFromZip(zip, 'x.zip', { expected: '0'.repeat(64), catalog: 'https://c.test/catalog.json' })).rejects.toThrow(/checksum does not match the catalog/);
    await expect(addFromZip(zipOf({ 'devvy-tool.json': strToU8('{"manifestVersion":2,"id":"Bad"}') }), 'x.zip')).rejects.toThrow(/id:/);
    expect(useStore.getState().userTools).toEqual([]);
  });

  it('keeps a tool you added yourself when a catalog has the same id', () => {
    saveTool(draftFor(manifestOf('form'), { kind: 'zip', ref: 'mine.zip' }));
    const p = plan({ url: 'https://c.test/catalog.json' }, { tools: [{ id: 'slugify', name: 'S', version: '9.0.0', url: 'a.zip', sha256: 'f'.repeat(64) }, { id: 'new-tool', name: 'N', version: '1.0.0', url: 'b.zip', sha256: 'f'.repeat(64) }] });
    expect(p.update).toEqual([]);
    expect(p.install.map((t) => t.id)).toEqual(['new-tool']);
    saveTool(draftFor(manifestOf('form'), { kind: 'catalog', ref: 'a.zip', catalog: 'https://c.test/catalog.json' }));
    expect(plan({ url: 'https://c.test/catalog.json' }, { tools: [{ id: 'slugify', name: 'S', version: '9.0.0', url: 'a.zip', sha256: 'f'.repeat(64) }] }).update.map((t) => t.id)).toEqual(['slugify']);
    expect(plan({ url: 'https://c.test/catalog.json' }, { tools: [{ id: 'slugify', name: 'S', version: '1.0.0', url: 'a.zip', sha256: 'f'.repeat(64) }] }).update).toEqual([]);
  });
});

describe('catalog', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pub = publicKey.export({ format: 'jwk' }).x!;
  const signed = (body: object, key = privateKey) => {
    const raw = Buffer.from(JSON.stringify(body));
    const sig = sign(null, Buffer.concat([Buffer.from(CATALOG_CONTEXT), raw]), key);
    return { format: 'devvy-tool-catalog', version: 1, token: `${raw.toString('base64url')}.${sig.toString('base64url')}` };
  };
  const body = { typ: 'toolcatalog', kid: 'acme-1', id: 'acme', name: 'Acme tools', tools: [{ id: 'checksum', name: 'Checksum', version: '1.0.0', url: 'tools/checksum-1.0.0.zip', sha256: 'a'.repeat(64) }] };

  it('verifies a catalog signed with the company key, and refuses altered, unknown-key or malformed ones', async () => {
    expect((await verifyCatalog(signed(body), { 'acme-1': pub })).tools[0].id).toBe('checksum');
    const file = signed(body);
    const altered = { ...file, token: `${Buffer.from(JSON.stringify({ ...body, name: 'Evil' })).toString('base64url')}.${file.token.split('.')[1]}` };
    await expect(verifyCatalog(altered, { 'acme-1': pub })).rejects.toThrow(/altered/);
    await expect(verifyCatalog(signed(body), {})).rejects.toThrow(/not added/);
    await expect(verifyCatalog({ format: 'x' }, { 'acme-1': pub })).rejects.toThrow(/not a Devvy tool catalog/);
    await expect(verifyCatalog(signed({ ...body, tools: [{ ...body.tools[0], sha256: 'nope' }] }), { 'acme-1': pub })).rejects.toThrow(/invalid entry/);
    const other = generateKeyPairSync('ed25519').privateKey;
    await expect(verifyCatalog(signed(body, other), { 'acme-1': pub })).rejects.toThrow(/altered/);
  });

  it('is the same token the CLI signs', async () => {
    const seed = privateKey.export({ format: 'jwk' }).d!;
    const script = `import { signCatalog } from ${JSON.stringify(pathToFileURL(join(cli, 'lib/catalog.mjs')).href)}; console.log(JSON.stringify(signCatalog({ id: 'acme', name: 'Acme tools', tools: ${JSON.stringify(body.tools)} }, process.argv[1], 'acme-1')));`;
    const file = JSON.parse(execFileSync('node', ['--input-type=module', '-e', script, seed], { encoding: 'utf8' }));
    expect((await verifyCatalog(file, { 'acme-1': pub })).name).toBe('Acme tools');
  });

  it('finds catalog.json from a hosted Devvy address, and only over https', () => {
    expect(catalogUrl('https://devvy.acme.test')).toBe('https://devvy.acme.test/api/catalog/catalog.json');
    expect(catalogUrl('https://devvy.acme.test/api/catalog/')).toBe('https://devvy.acme.test/api/catalog/catalog.json');
    expect(catalogUrl('https://cdn.acme.test/tools/catalog.json')).toBe('https://cdn.acme.test/tools/catalog.json');
    expect(catalogUrl('http://localhost:8001')).toBe('http://localhost:8001/api/catalog/catalog.json');
    expect(() => catalogUrl('http://devvy.acme.test')).toThrow(/https/);
    expect(() => catalogUrl('https://u:p@devvy.acme.test')).toThrow(/password/);
    expect(toolZipUrl('https://devvy.acme.test/api/catalog/catalog.json', { url: 'tools/a.zip' })).toBe('https://devvy.acme.test/api/catalog/tools/a.zip');
    expect(() => toolZipUrl('https://devvy.acme.test/api/catalog/catalog.json', { url: 'http://evil.test/a.zip' })).toThrow(/https/);
  });
});
