/** Every template runs end to end with the real tool modes and the backend offline. */
import { describe, expect, it, vi } from 'vitest';
import { BackendDown, type ApiClient } from '~/platform/api';
import { runWorkflow, validate, type RunResult } from './engine';
import { exportWorkflows, importWorkflows } from './format';
import { TEMPLATES, fromTemplate, SAMPLE_JWT } from './templates';
import { offlineApi, testHost } from './test-host';
import type { HttpRequest } from './steps';
import type { WfFile } from './values';

const tpl = (id: string) => fromTemplate(TEMPLATES.find((t) => t.id === id)!);
const failText = (r: RunResult) => `${r.error ?? ''} ${Object.entries(r.steps).filter(([, s]) => s.error).map(([k, s]) => `${k}: ${s.error}`).join('; ')}`;

describe('templates', () => {
  it('has at least eight, all valid', () => {
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(8);
    const host = testHost();
    for (const t of TEMPLATES) {
      const errs = validate(fromTemplate(t), host.catalog).filter((i) => i.level === 'error');
      expect(errs, t.id).toEqual([]);
    }
  });

  it('CSV file -> clean -> remove duplicates -> JSON -> download', async () => {
    const host = testHost();
    const csv = new File(['name , email\nAda , ada@x.com\n\nAda,ada@x.com\nBob,bob@x.com\n'], 'people.csv', { type: 'text/csv' });
    const r = await runWorkflow(tpl('csv-clean-json'), { host, inputs: { csv: [csv] } });
    expect(r.status, failText(r)).toBe('done');
    expect(JSON.parse(r.outputs.result as string)).toEqual([{ name: 'Ada', email: 'ada@x.com' }, { name: 'Bob', email: 'bob@x.com' }]);
    expect(host.saved.map((s) => [s.name, s.how])).toEqual([['clean.json', 'download']]);
    expect(r.learned.clean.map((p) => p.id)).toContain('part2');
  });

  it('API JSON -> JSONPath -> fields -> table -> CSV', async () => {
    const users = [{ id: 1, name: 'Ada', email: 'a@x', address: { city: 'London' } }, { id: 2, name: 'Bob', email: 'b@x', address: { city: 'Paris' } }];
    const seen: HttpRequest[] = [];
    const http = async (req: HttpRequest) => { seen.push(req); return { status: 200, statusText: 'OK', headers: { 'content-type': 'application/json' }, body: JSON.stringify(users), ms: 3, size: 1 }; };
    const r = await runWorkflow(tpl('api-to-csv'), { host: testHost({ http }) });
    expect(r.status, failText(r)).toBe('done');
    expect(seen[0].url).toBe('https://jsonplaceholder.typicode.com/users');
    expect(r.outputs.result).toBe('id,name,email,city\n1,Ada,a@x,London\n2,Bob,b@x,Paris');
    expect(r.outputs.preview).toMatchObject({ kind: 'table', columns: ['id', 'name', 'email', 'city'] });
  });

  it('Markdown -> HTML -> PDF (the PDF engine is simulated: on-device rendering needs a real canvas, which jsdom lacks)', async () => {
    const sent: string[] = [];
    const api = { ...offlineApi, json: async (_m: string, path: string) => { if (path === '/studio/html/engine') return { available: true }; throw new BackendDown(); } } as ApiClient;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (String(url).endsWith('/api/studio/html/to-pdf')) { sent.push(JSON.parse(String(init.body)).html); return new Response(new Blob(['%PDF-1.7 fake'], { type: 'application/pdf' })); }
      throw new TypeError('offline');
    });
    try {
      const r = await runWorkflow(tpl('markdown-pdf'), { host: testHost({ api }) });
      expect(r.status, failText(r)).toBe('done');
      const files = r.outputs.result as WfFile[];
      expect(files[0].name).toBe('document.pdf');
      expect(sent[0]).toMatch(/<h1[^>]*>Release notes<\/h1>/);
      expect(sent[0]).toMatch(/<table>/);
    } finally { vi.unstubAllGlobals(); }
  }, 30_000);

  it('JWT -> decode -> check expiry -> branch', async () => {
    const good = await runWorkflow(tpl('jwt-expiry'), { host: testHost() });
    expect(good.status, failText(good)).toBe('done');
    expect(good.outputs.claims).toMatchObject({ name: 'Ada Lovelace', exp: 4102444800 });
    expect(good.steps.expired.status).toBe('skipped');
    const [h, , s] = SAMPLE_JWT.split('.');
    const old = `${h}.${btoa(JSON.stringify({ sub: 'x', exp: 1000 })).replace(/=+$/, '')}.${s}`;
    const bad = await runWorkflow(tpl('jwt-expiry'), { host: testHost(), inputs: { token: old } });
    expect(bad.status).toBe('failed');
    expect(bad.error).toBe('Expired: The token expired at 1970-01-01T00:16:40.000Z.');
  });

  it('text -> extract emails -> de-duplicate -> sort', async () => {
    const r = await runWorkflow(tpl('emails-unique'), { host: testHost() });
    expect(r.status, failText(r)).toBe('done');
    expect(r.outputs.result).toBe('ada@example.com\nbob@example.org\ncarol@example.net');
  });

  it('JSON -> TypeScript types', async () => {
    const host = testHost();
    const r = await runWorkflow(tpl('json-typescript'), { host, inputs: { name: 'Account' } });
    expect(r.status, failText(r)).toBe('done');
    expect(r.outputs.result).toMatch(/export interface Account \{/);
    expect(r.outputs.result).toMatch(/city: string;/);
    expect(host.saved[0].name).toBe('types.ts');
  });

  it('batch hash files -> table', async () => {
    const r = await runWorkflow(tpl('hash-files'), { host: testHost(), inputs: { files: [new File(['abc'], 'a.txt'), new File([''], 'empty.txt')] } });
    expect(r.status, failText(r)).toBe('done');
    expect(r.outputs.result).toEqual({ kind: 'table', columns: ['file', 'bytes', 'sha256'], rows: [
      ['a.txt', 3, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
      ['empty.txt', 0, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ] });
  });

  it('CSV -> filter -> sort -> CSV', async () => {
    const r = await runWorkflow(tpl('csv-filter-sort'), { host: testHost(), inputs: { min: 55000 } });
    expect(r.status, failText(r)).toBe('done');
    expect(r.outputs.result).toBe('name,department,salary\nAda,Engineering,98000\nCarol,Engineering,61000');
  });

  it('images -> resize -> ZIP is valid (it draws on a canvas, which jsdom lacks, so it runs only in the app)', () => {
    expect(validate(tpl('images-zip'), testHost().catalog).filter((i) => i.level === 'error')).toEqual([]);
  });
});

describe('export and import', () => {
  it('round-trips workflows without secrets, pinned data or permissions', () => {
    const host = testHost();
    const a = tpl('api-to-csv');
    a.allowSecrets = true;
    a.steps.find((s) => s.id === 'fetch')!.settings = { ...a.steps.find((s) => s.id === 'fetch')!.settings, auth: 'bearer', token: 'live-token-123' };
    a.steps.find((s) => s.id === 'pick')!.pinned = { output: [1] };
    const b = tpl('hash-files');
    b.steps.push({ id: 'call', kind: 'workflow', name: 'Call', settings: { workflow: a.id }, inputs: {}, position: { x: 0, y: 0 } });
    const jwt = tpl('json-typescript');
    jwt.steps.push({ id: 'sign', kind: 'tool', name: 'Sign', settings: { tool: 'jwt-generator', opt: { secret: 'hunter2', alg: 'HS256' } }, inputs: {}, position: { x: 0, y: 0 } });
    jwt.steps.push({ id: 'env', kind: 'http', name: 'E', settings: { url: 'x', auth: 'bearer', token: '{{env.TOKEN}}' }, inputs: {}, position: { x: 0, y: 0 } });

    const text = exportWorkflows([a, b, jwt], host.catalog);
    expect(text).not.toMatch(/live-token-123|hunter2|allowSecrets|pinned/);
    expect(text).toMatch(/\{\{env.TOKEN\}\}/);
    const back = importWorkflows(text);
    expect(back).toHaveLength(3);
    for (const w of back) { expect(w.needsReview).toBe(true); expect(w.allowSecrets).toBe(false); }
    expect(back[0].id).not.toBe(a.id);
    expect(back[1].steps.find((s) => s.id === 'call')!.settings.workflow).toBe(back[0].id);
    expect(back[0].steps.map((s) => s.id)).toEqual(a.steps.map((s) => s.id));
    expect(back[0].edges.map((e) => [e.from, e.to])).toEqual(a.edges.map((e) => [e.from, e.to]));
    expect(back[0].steps.find((s) => s.id === 'fetch')!.retry).toEqual({ attempts: 3, delayMs: 1000, backoff: 2 });
    expect(back[1].steps.find((s) => s.id === 'each')!.body!.steps.map((s) => s.id)).toEqual(['item', 'hash', 'row', 'result']);
    // what is exported imports again and still validates
    expect(validate(back[1], host.catalog).filter((i) => i.level === 'error' && !/workflow/.test(i.message))).toEqual([]);
  });
  it('rejects files that are not workflow exports, and newer formats', () => {
    expect(() => importWorkflows('{nope')).toThrow('not valid JSON');
    expect(() => importWorkflows('{"a":1}')).toThrow('not a Devvy Studio workflow file');
    expect(() => importWorkflows(JSON.stringify({ format: 'devvy-workflows', version: 9, workflows: [] }))).toThrow(/newer version/);
    expect(() => importWorkflows(JSON.stringify({ format: 'devvy-workflows', version: 1, workflows: [] }))).toThrow(/no workflows/);
  });
});
