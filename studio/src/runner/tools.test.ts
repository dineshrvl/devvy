// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { allowedUrl, catalog, guardNetwork, runTool } from './tools';
import { main } from './cli';
import { allTools } from '~/core/registry';

const ENGINE = 'http://127.0.0.1:7777';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-tools-'));

afterEach(() => { vi.unstubAllGlobals(); });

describe('the catalogue for AI assistants', () => {
  const list = catalog();
  it('lists runnable modes with their inputs and options', () => {
    expect(list.length).toBeGreaterThan(150);
    const csv = list.find((m) => m.id === 'json-to-csv')!;
    expect(csv).toMatchObject({ tool: expect.any(String), category: 'data', engine: false });
    expect(csv.inputs[0].kind).toBe('text');
    expect(new Set(list.map((m) => m.id)).size).toBe(list.length);
  });
  it('leaves out desktop-only screens, workflows and browser-only picture modes', () => {
    const ids = new Set(list.map((m) => m.tool));
    for (const t of ['shell-executor', 'docker-ui', 's3-visualizer', 'cloud-files', 'google-sheets']) expect(ids.has(t)).toBe(false);
    expect(list.some((m) => m.category === 'workflows' || m.category === 'my-tools')).toBe(false);
    expect(list.some((m) => m.id === 'png-to-jpg')).toBe(false);
  });
  it('never shows the default of a secret option', () => {
    let checked = 0;
    for (const t of allTools()) for (const mode of t.modes ?? []) for (const o of mode.options ?? []) {
      if (o.kind !== 'text' || !o.secret) continue;
      const m = list.find((x) => x.id === mode.id);
      if (!m) continue;
      checked++;
      expect(m.options.find((x) => x.id === o.id)!.default).toBeUndefined();
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('network guard', () => {
  it('allows only data/blob URLs and the engine file-tool areas', () => {
    expect(allowedUrl('data:text/plain,hi', ENGINE)).toBe(true);
    expect(allowedUrl(`${ENGINE}/api/studio/pdf/compress`, ENGINE)).toBe(true);
    expect(allowedUrl(`${ENGINE}/api/`, ENGINE)).toBe(true);
    for (const bad of [`${ENGINE}/api/studio/exec/shell`, `${ENGINE}/api/studio/http/send`, `${ENGINE}/api/studio/secrets/x`,
      `${ENGINE}/api/studio/store`, `${ENGINE}/api/studio/pdf/../exec/shell`, `${ENGINE}/api/studio/pdf/%2e%2e/exec`,
      `${ENGINE}/api/studio/pdfx/a`, 'http://127.0.0.1:7778/api/studio/pdf/x', 'https://example.com/', 'file:///etc/passwd']) {
      expect(allowedUrl(bad, ENGINE), bad).toBe(false);
    }
    expect(allowedUrl(`${ENGINE}/api/studio/pdf/x`, undefined)).toBe(false);
  });
  it('refuses fetch and WebSocket from tool code', async () => {
    const seen: string[] = [];
    vi.stubGlobal('fetch', async (u: string) => { seen.push(String(u)); return new Response('ok'); });
    vi.stubGlobal('WebSocket', class {});
    guardNetwork(ENGINE);
    await expect(fetch('https://example.com/')).rejects.toThrow(/devvy_http_request/);
    await expect(fetch(`${ENGINE}/api/studio/exec/shell`)).rejects.toThrow();
    expect(() => new (globalThis as any).WebSocket('ws://x')).toThrow(/not available/);
    await fetch(`${ENGINE}/api/studio/office/to-pdf`);
    expect(seen).toEqual([`${ENGINE}/api/studio/office/to-pdf`]);
  });
});

describe('running one tool', () => {
  it('returns text results', async () => {
    const r = await runTool({ tool: 'json-to-csv', inputs: { src: '[{"a":1,"b":"x"}]' } }, tmp());
    expect(r.ok).toBe(true);
    expect(r.text![0].value.replace(/\r\n/g, '\n')).toBe('a,b\n1,x');
  });
  it('writes files into the output folder', async () => {
    const out = tmp();
    const r = await runTool({ tool: 'json-to-xlsx', inputs: { src: '[{"a":1}]' } }, out);
    expect(r.ok).toBe(true);
    expect(r.files![0].path.startsWith(out)).toBe(true);
    expect(fs.statSync(r.files![0].path).size).toBe(r.files![0].bytes);
  });
  it('reads file inputs from paths', async () => {
    const dir = tmp();
    const f = path.join(dir, 'a.csv');
    fs.writeFileSync(f, 'x;y\n1;2\n');
    const r = await runTool({ tool: 'csv-formatter', files: { file: [f] }, options: { delimiter: 'semicolon', style: 'markdown' } }, dir);
    expect(r.ok, r.error).toBe(true);
    expect(r.text![0].value).toContain('| x | y |');
  });
  it('names the file that holds a text result cut short', async () => {
    const out = tmp();
    const src = JSON.stringify(Array.from({ length: 200 }, (_, i) => ({ id: i, name: `row ${i}` })));
    const r = await runTool({ tool: 'json-to-csv', inputs: { src } }, out, 60_000, { maxText: 100 });
    expect(r.ok, r.error).toBe(true);
    const part = r.text![0];
    expect(part).toMatchObject({ truncated: true, value: expect.any(String) });
    expect(part.value.length).toBe(100);
    expect(part.chars).toBeGreaterThan(100);
    expect(fs.readFileSync(part.path!, 'utf8').length).toBe(part.chars);
  });
  it('writes nothing with noFiles', async () => {
    const out = path.join(tmp(), 'never');
    const src = JSON.stringify(Array.from({ length: 200 }, (_, i) => ({ id: i })));
    const r = await runTool({ tool: 'json-to-csv', inputs: { src } }, out, 60_000, { noFiles: true, maxText: 50 });
    expect(r.ok, r.error).toBe(true);
    expect(r.text![0]).toMatchObject({ truncated: true });
    expect(r.text![0].path).toBeUndefined();
    const x = await runTool({ tool: 'json-to-xlsx', inputs: { src: '[{"a":1}]' } }, out, 60_000, { noFiles: true });
    expect(x.ok).toBe(true);
    expect(x.files).toEqual([]);
    expect(x.skipped![0]).toMatchObject({ filename: expect.stringMatching(/\.xlsx$/), bytes: expect.any(Number) });
    const f = await runTool({ tool: 'csv-formatter', files: { file: ['/etc/hostname'] } }, out, 60_000, { noFiles: true });
    expect(f.error).toMatch(/takes files/);
    expect(fs.existsSync(out)).toBe(false);
  });
  it('explains mistakes', async () => {
    const d = tmp();
    expect((await runTool({ tool: 'nope-nope' }, d)).error).toMatch(/devvy_list_tools/);
    expect((await runTool({ tool: 'shell-executor' }, d)).ok).toBe(false);
    expect((await runTool({ tool: 'json-to-csv', inputs: { wrong: '1' } }, d)).error).toMatch(/no text input "wrong".*src/);
    expect((await runTool({ tool: 'csv-formatter', options: { style: 'fancy' } }, d)).error).toMatch(/one of: csv, aligned, markdown/);
    expect((await runTool({ tool: 'csv-formatter', options: { trim: 'yes' } }, d)).error).toMatch(/true or false/);
    expect((await runTool({ tool: 'csv-formatter', files: { file: [path.join(d, 'missing.csv')] } }, d)).error).toMatch(/no such file/);
    expect((await runTool({ tool: 'csv-formatter', files: { file: [d] } }, d)).error).toMatch(/not a file/);
    const idle = await runTool({ tool: 'json-to-csv', inputs: { src: '' } }, d);
    expect(idle.ok).toBe(false);
  });
});

describe('command line', () => {
  it('prints the catalogue and runs a request file', async () => {
    let out = '';
    const io = { out: (s: string) => { out += s; }, err: () => {}, env: {} };
    expect(await main(['tools'], io)).toBe(0);
    expect(JSON.parse(out).length).toBeGreaterThan(150);
    const d = tmp();
    const req = path.join(d, 'req.json');
    fs.writeFileSync(req, JSON.stringify({ tool: 'json-minifier', inputs: { src: '{ "a" : 1 }' } }));
    out = '';
    vi.stubGlobal('fetch', globalThis.fetch);
    expect(await main(['tool', req, '--out', d], io)).toBe(0);
    expect(JSON.parse(out)).toMatchObject({ ok: true, text: [{ value: '{"a":1}' }, { title: 'Size' }] });
    expect(await main(['tool', req], io)).toBe(2);
    out = '';
    expect(await main(['tool', req, '--no-files', '--max-text', '3'], io)).toBe(0);
    expect(JSON.parse(out).text[0]).toMatchObject({ value: '{"a', truncated: true });
    expect(await main(['tool', req, '--no-files', '--max-text', '0'], io)).toBe(2);
  });
});
