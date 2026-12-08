/**
 * The devvy-tool format, version 1: export, import, validation with per-field errors, migration of
 * older exports, and the published JSON Schema and guide staying in step with the code.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import Ajv2020 from 'ajv/dist/2020';
import type { UserToolDef } from '~/state/store';
import { exportTools, importTools, parseToolFile, SCHEMA_URL, ToolFileError, webAppUrlOk } from './format';
import { newUserTool } from './convert';

const root = resolve(__dirname, '../../..');
const schema = JSON.parse(readFileSync(resolve(root, 'website/public/schemas/devvy-tool-v1.json'), 'utf8'));
const guide = readFileSync(resolve(root, 'docs/guide/custom-tools.md'), 'utf8');

const issues = (json: unknown): string[] => {
  try { parseToolFile(typeof json === 'string' ? json : JSON.stringify(json)); return []; } catch (e) { return (e as ToolFileError).issues ?? [(e as Error).message]; }
};
const one = (tool: Record<string, unknown>) => ({ format: 'devvy-tool', version: 1, ...tool });

describe('devvy-tool format 1', () => {
  it('exports one tool as a devvy-tool file and several as a bundle, with $schema and no permissions or ids', () => {
    const a: UserToolDef = { ...newUserTool(), name: 'A', allowSecrets: true, allowNetwork: true };
    const b: UserToolDef = { ...newUserTool('http'), name: 'B', allowNetwork: true };
    const single = JSON.parse(exportTools([a]));
    expect(single).toMatchObject({ $schema: SCHEMA_URL, format: 'devvy-tool', version: 1, kind: 'script', name: 'A', script: { code: a.code } });
    expect(single).not.toHaveProperty('id');
    const bundle = JSON.parse(exportTools([a, b]));
    expect(bundle).toMatchObject({ $schema: SCHEMA_URL, format: 'devvy-tools', version: 1 });
    expect(bundle.tools.map((t: { kind: string }) => t.kind)).toEqual(['script', 'http']);
    expect(bundle.tools[1].http).toMatchObject({ method: 'POST', url: 'https://api.example.com/run', timeoutSeconds: 30 });
    expect(JSON.stringify(bundle)).not.toMatch(/allowSecrets|allowNetwork|"id"/);
  });

  it('round-trips every kind, with new ids and no permissions', () => {
    const defs: UserToolDef[] = [
      { ...newUserTool(), name: 'Script', options: [{ id: 'n', label: 'N', kind: 'number', default: '3' }] },
      { ...newUserTool('http'), name: 'Http', allowSecrets: true, http: { method: 'GET', url: 'https://x.test/?q={{input | url}}', headers: [{ name: 'Authorization', value: 'Bearer {{token}}' }], body: '', timeoutSeconds: 12, responsePath: 'data.items[0]', transform: 'return response.name;' } },
      { ...newUserTool('webapp'), name: 'Web', webapp: { url: 'http://localhost:3000/app', bridge: true } },
    ];
    const back = importTools(exportTools(defs), defs.map((d) => d.id));
    expect(back.map((t) => t.kind)).toEqual(['script', 'http', 'webapp']);
    for (const [i, t] of back.entries()) {
      expect(t.id).not.toBe(defs[i].id);
      expect(t.allowNetwork).toBe(false);
      expect(t.allowSecrets).toBe(false);
    }
    expect(back[0].options).toEqual([{ id: 'n', label: 'N', kind: 'number', default: '3' }]);
    expect(back[1].http).toEqual(defs[1].http);
    expect(back[2].webapp).toEqual({ url: 'http://localhost:3000/app', bridge: true });
  });

  it('reads the export files made before the format had a version, as scripts', () => {
    const old = JSON.stringify({ kind: 'devvy-studio-tools', version: 1, tools: [{ id: 'my-abc', name: 'Old', description: 'd', inputLanguage: 'json', outputLanguage: 'nope!!', options: [{ id: 'bad id' }, { id: 'ok', kind: 'weird' }], code: 'return 1', allowNetwork: true }] });
    const r = parseToolFile(old);
    expect(r.migrated).toBe(true);
    expect(r.tools[0]).toMatchObject({ kind: 'script', name: 'Old', inputLanguage: 'json', outputLanguage: 'plaintext', code: 'return 1', options: [{ id: 'ok', label: 'ok', kind: 'text' }] });
    expect(importTools(old)[0].allowNetwork).toBe(false);
  });

  it('lists every problem with where it is', () => {
    const bad = { format: 'devvy-tools', version: 1, tools: [
      { kind: 'script', name: 'ok', script: { code: 'return 1' } },
      { kind: 'http', name: '', http: { method: 'FETCH', url: 'ftp://x', timeoutSeconds: 900, headers: [{ name: 'bad header', value: 'x' }] } },
      { kind: 'webapp', name: 'w', webapp: { url: 'http://example.com' } },
      { kind: 'gadget', name: 'g' },
      { kind: 'script', name: 's', descripton: 'typo', options: [{ id: 'a' }, { id: 'a', kind: 'toggle', default: 'maybe' }] },
    ] };
    const got = issues(bad);
    expect(got).toEqual(expect.arrayContaining([
      'tools[1].name: is required: a non-empty string',
      expect.stringMatching(/^tools\[1\]\.http\.method: must be one of GET/),
      expect.stringMatching(/^tools\[1\]\.http\.url: must start with https:\/\//),
      'tools[1].http.timeoutSeconds: must be a number of seconds from 1 to 300',
      expect.stringMatching(/^tools\[1\]\.http\.headers\[0\]\.name:/),
      expect.stringMatching(/^tools\[2\]\.webapp\.url: must be an https:\/\/ address/),
      expect.stringMatching(/^tools\[3\]\.kind: must be one of "script", "http", "webapp"/),
      expect.stringMatching(/^tools\[4\]\.descripton: is not a field/),
      'tools[4].script: is required for a script tool: { "code": "…" }',
      'tools[4].options[1].id: "a" is used twice',
      'tools[4].options[1].default: must be true or false',
    ]));
    expect(() => parseToolFile(JSON.stringify(bad))).toThrow(/This is not a valid Devvy tool file:\n• tools\[1\]/);
  });

  it('says what is wrong with the file as a whole', () => {
    expect(() => importTools('{nope')).toThrow('not valid JSON');
    expect(issues({ format: 'something' })[0]).toMatch(/^format: must be "devvy-tool"/);
    expect(() => parseToolFile(JSON.stringify({ format: 'devvy-tool', version: 2, kind: 'script', name: 'x', script: { code: '' } }))).toThrow(/too new/);
    expect(issues({ format: 'devvy-tools', version: 1, tools: 'x' })).toContain('tools: must be a list of tools');
  });

  it('drops permissions and ids a file claims, without complaint', () => {
    const t = importTools(JSON.stringify(one({ id: 'my-x', kind: 'script', name: 'S', script: { code: 'return 1' }, allowNetwork: true, allowSecrets: true })), ['my-x']);
    expect(t[0]).toMatchObject({ name: 'S', allowNetwork: false, allowSecrets: false });
    expect(t[0].id).not.toBe('my-x');
  });

  it('allows a web app only over https, or http on this computer', () => {
    expect(webAppUrlOk('https://tools.example.com/x')).toBe(true);
    expect(webAppUrlOk('http://localhost:5173')).toBe(true);
    expect(webAppUrlOk('http://127.0.0.1:8080/app')).toBe(true);
    expect(webAppUrlOk('http://example.com')).toBe(false);
    expect(webAppUrlOk('javascript:alert(1)')).toBe(false);
    expect(webAppUrlOk('https://user:pw@example.com')).toBe(false);
  });

  it('publishes a JSON Schema that matches the code', () => {
    expect(schema.$id).toBe(SCHEMA_URL);
    expect(schema.$defs.tool.properties.kind.enum).toEqual(['script', 'http', 'webapp']);
    expect(schema.$defs.http.properties.method.enum).toEqual(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
    expect(schema.$defs.http.properties.timeoutSeconds).toMatchObject({ minimum: 1, maximum: 300 });
    expect(schema.oneOf).toHaveLength(2);
  });

  it('has a guide whose examples import cleanly, one of each kind', () => {
    const blocks = [...guide.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]);
    const files = blocks.filter((b) => /"format": "devvy-tools?"/.test(b));
    expect(files.length).toBeGreaterThanOrEqual(3);
    const kinds = new Set<string>();
    for (const f of files) for (const t of parseToolFile(f).tools) kinds.add(t.kind!);
    expect([...kinds].sort()).toEqual(['http', 'script', 'webapp']);
    expect(guide).toContain(SCHEMA_URL);
  });

  it('validates the guide\'s examples and every export against the schema, and rejects what import rejects', () => {
    const validate = new Ajv2020({ allErrors: true, strict: false }).compile(schema);
    for (const b of [...guide.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]).filter((x) => /"format": "devvy-tools?"/.test(x))) {
      expect(validate(JSON.parse(b)), JSON.stringify(validate.errors)).toBe(true);
    }
    const all = [{ ...newUserTool(), name: 'S' }, { ...newUserTool('http'), name: 'H', http: { ...newUserTool('http').http!, responsePath: 'a', transform: 'return 1' } }, { ...newUserTool('webapp'), name: 'W', webapp: { url: 'https://x.test', bridge: true } }];
    expect(validate(JSON.parse(exportTools(all))), JSON.stringify(validate.errors)).toBe(true);
    expect(validate(JSON.parse(exportTools([all[1]]))), JSON.stringify(validate.errors)).toBe(true);
    expect(validate({ format: 'devvy-tool', version: 1, kind: 'webapp', name: 'x', webapp: { url: 'http://example.com' } })).toBe(false);
    expect(validate({ format: 'devvy-tool', version: 1, kind: 'http', name: 'x' })).toBe(false);
    expect(validate({ format: 'devvy-tools', version: 1, tools: [{ kind: 'script', name: 'x', script: { code: '' }, allowNetwork: true }] })).toBe(false);
  });
});
