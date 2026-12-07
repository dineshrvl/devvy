// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildInputs, loadBundle, main, parseArgs, UsageError } from './cli';
import { envVariables, mergeVariables, runCodeInVm } from './host';

const step = (id: string, kind: string, settings: Record<string, any> = {}, inputs: Record<string, any> = {}, x = 0) =>
  ({ id, kind, name: id, settings, inputs, position: { x, y: 0 } });

/** value -> API request -> JavaScript -> output, plus an input. */
const WF = {
  id: 'wf_test', name: 'Chain', createdAt: 0, updatedAt: 0,
  steps: [
    step('city', 'input', { type: 'text', default: 'Paris' }),
    step('n', 'value', { type: 'number', value: '21' }),
    step('get', 'http', { method: 'GET', url: 'https://api.test/weather?city={{inputs.city}}', bodyType: 'none', auth: 'none', timeout: 30, follow: true, verifyTls: true, failOnStatus: true }, {}, 100),
    step('calc', 'js', { code: 'return { temp: input.body.temp, answer: inputs.second * 2, base: vars.BASE, secret: vars.TOKEN ?? null };', timeout: 5 }, {}, 200),
    step('out', 'output', {}, {}, 300),
  ],
  edges: [
    { id: 'e1', from: { step: 'get', port: 'response' }, to: { step: 'calc', port: 'input' } },
    { id: 'e2', from: { step: 'n', port: 'value' }, to: { step: 'calc', port: 'second' } },
    { id: 'e3', from: { step: 'calc', port: 'output' }, to: { step: 'out', port: 'value' } },
  ],
};

function tmpFile(name: string, data: unknown): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-runner-'));
  const p = path.join(dir, name);
  fs.writeFileSync(p, typeof data === 'string' ? data : JSON.stringify(data));
  return p;
}

async function run(argv: string[], env: Record<string, string> = {}) {
  let out = '', err = '';
  const code = await main(argv, { out: (s) => { out += s; }, err: (s) => { err += s; }, env });
  return { code, out, err };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('arguments', () => {
  it('parses inputs, variables and options', () => {
    const r = parseArgs(['run', 'wf.json', '--input', 'city=Oslo', '-i', 'n:=42', '--input', 'doc=@a.txt', '--var', 'A=b=c', '--json', '--timeout', '30', '--engine=http://127.0.0.1:9']);
    if (r.command !== 'run') throw new Error('expected run');
    expect(r.args.file).toBe('wf.json');
    expect(r.args.inputs).toEqual([{ name: 'city', raw: 'Oslo' }, { name: 'n', raw: '42', json: true }, { name: 'doc', raw: '', file: 'a.txt' }]);
    expect(r.args.vars).toEqual([{ key: 'A', value: 'b=c' }]);
    expect(r.args).toMatchObject({ json: true, timeoutS: 30, engine: 'http://127.0.0.1:9' });
  });
  it('refuses bad arguments', () => {
    expect(() => parseArgs(['go'])).toThrow(UsageError);
    expect(() => parseArgs(['run'])).toThrow(/workflow file/);
    expect(() => parseArgs(['run', 'a.json', '--input', 'nameonly'])).toThrow(/name=value/);
    expect(() => parseArgs(['run', 'a.json', '--wat'])).toThrow(/Unknown option/);
    expect(() => parseArgs(['run', 'a.json', '--timeout', 'soon'])).toThrow(/seconds/);
    expect(parseArgs([]).command).toBe('help');
  });
  it('turns --input values into the types the workflow expects', () => {
    const wf = { ...WF, steps: [...WF.steps, step('doc', 'input', { type: 'file' }), step('count', 'input', { type: 'json' })] } as any;
    const read = (p: string) => Buffer.from(p === 'a.csv' ? 'x,y' : '{"k":1}');
    const v = buildInputs(wf, { city: 'Rome' }, { inputs: [{ name: 'count', raw: '[1,2]', json: true }, { name: 'doc', raw: '', file: 'a.csv' }], inputsFile: 'in.json' }, read);
    expect(v.city).toBe('Rome');
    expect(v.k).toBe(1);
    expect(v.count).toEqual([1, 2]);
    expect((v.doc as any[])[0]).toMatchObject({ kind: 'file', name: 'a.csv', size: 3 });
    expect(() => buildInputs(wf, {}, { inputs: [{ name: 'ghost', raw: '1' }] })).toThrow(/no input "ghost"/);
  });
  it('reads workflows, export files and run bundles', () => {
    expect(loadBundle(WF).workflow.id).toBe('wf_test');
    const exp = { format: 'devvy-workflows', version: 1, workflows: [{ ...WF, id: 'a', name: 'A' }, { ...WF, id: 'b', name: 'B' }] };
    expect(loadBundle(exp).workflow.id).toBe('a');
    expect(loadBundle(exp, 'B').workflow.id).toBe('b');
    expect(loadBundle(exp).workflows.map((w) => w.id)).toEqual(['a', 'b']);
    const b = loadBundle({ workflow: WF, inputs: { city: 'Lima' }, vars: [{ key: 'X', value: 1 }] });
    expect(b.inputs).toEqual({ city: 'Lima' });
    expect(b.vars).toEqual([{ key: 'X', value: '1' }]);
    expect(() => loadBundle({ nothing: true })).toThrow(/not a Devvy workflow/);
  });
  it('reads variables and secrets from the environment', () => {
    const v = envVariables({ DEVVY_VAR_BASE: 'b', DEVVY_SECRET_TOKEN: 't', PATH: '/bin', DEVVY_SECRET_: 'x' });
    expect(v).toEqual([{ key: 'BASE', value: 'b' }, { key: 'TOKEN', value: 't', secret: true }]);
    expect(mergeVariables([{ key: 'A', value: '1' }], [{ key: 'A', value: '2' }])).toEqual([{ key: 'A', value: '2' }]);
  });
});

describe('JavaScript steps in node:vm', () => {
  it('runs code with only its inputs and no Node APIs', async () => {
    const r = await runCodeInVm('console.log("hi", 1); return { t: typeof require, p: typeof process, f: typeof fetch, x: input };', { input: 'in', options: {}, vars: {} }, {});
    expect(r).toMatchObject({ ok: true, json: true, logs: ['hi 1'] });
    expect(JSON.parse(r.text!)).toEqual({ t: 'undefined', p: 'undefined', f: 'undefined', x: 'in' });
    const bad = await runCodeInVm('throw new Error("nope")', { input: '', options: {}, vars: {} }, {});
    expect(bad).toMatchObject({ ok: false, error: 'nope' });
    const loop = await runCodeInVm('while (true) {}', { input: '', options: {}, vars: {} }, { timeoutMs: 200 });
    expect(loop.ok).toBe(false);
  });
});

describe('running a workflow', () => {
  it('runs value, API request, JavaScript and output with HTTP mocked', async () => {
    const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify({ temp: 18, url }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const file = tmpFile('wf.json', WF);
    const logFile = path.join(path.dirname(file), 'logs', 'run.log');
    const r = await run(['run', file, '--input', 'city=Oslo', '--json', '--log', logFile, '--quiet'], { DEVVY_VAR_BASE: 'https://x', DEVVY_SECRET_TOKEN: 'hidden' });
    expect(r.code).toBe(0);
    const res = JSON.parse(r.out.trim());
    expect(res.status).toBe('done');
    // The secret is not visible: the workflow does not allow secrets.
    expect(res.outputs.out).toEqual({ temp: 18, answer: 42, base: 'https://x', secret: null });
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.test/weather?city=Oslo');
    expect(fs.readFileSync(logFile, 'utf8')).toMatch(/done +calc/);
    expect(r.err).toBe('');
  });

  it('shows secrets only with --allow-secrets', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"temp":1}', { status: 200 })));
    const r = await run(['run', tmpFile('wf.json', WF), '--json', '-q', '--allow-secrets'], { DEVVY_SECRET_TOKEN: 'hidden' });
    expect(JSON.parse(r.out).outputs.out.secret).toBe('hidden');
  });

  it('exits 1 when the workflow fails and 2 for a bad file', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    const r = await run(['run', tmpFile('wf.json', WF), '--json', '-q']);
    expect(r.code).toBe(1);
    expect(JSON.parse(r.out)).toMatchObject({ status: 'failed', steps: { get: { status: 'failed' } } });
    expect((await run(['run', tmpFile('bad.json', '{not json')])).code).toBe(2);
    expect((await run(['run', '/no/such/file.json'])).code).toBe(2);
    expect((await run(['bogus'])).code).toBe(2);
    expect((await run(['--help'])).code).toBe(0);
  });

  it('exits 3 when the run times out', async () => {
    const slow = { ...WF, steps: [step('wait', 'delay', { ms: 5000, seconds: 5 }), step('out', 'output', {}, { value: 'x' }, 100)], edges: [] };
    const r = await run(['run', tmpFile('wf.json', slow), '--timeout', '0.2', '--json', '-q']);
    expect(r.code).toBe(3);
  });
});
