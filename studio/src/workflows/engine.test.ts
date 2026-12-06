import { describe, expect, it, vi } from 'vitest';
import { runWorkflow, validate, downstream, type RunEvent } from './engine';
import type { Edge, Graph, Step, Workflow } from './model';
import type { HttpRequest, HttpResponse } from './steps';
import { newBody } from './steps/control';
import { canConvert, coerce, makeFile, makeTable, outputPorts, parseCsv, summarize, tableToCsv } from './values';
import { testHost } from './test-host';

let n = 0;
const S = (id: string, kind: string, settings: Record<string, any> = {}, inputs: Record<string, any> = {}, extra: Partial<Step> = {}): Step =>
  ({ id, kind, name: id, settings, inputs, position: { x: n++ * 10, y: 0 }, ...extra });
const E = (a: string, ap: string, b: string, bp: string): Edge => ({ id: `${a}.${ap}-${b}.${bp}`, from: { step: a, port: ap }, to: { step: b, port: bp } });
const G = (steps: Step[], edges: Edge[] = [], concurrency = 4): Graph & { concurrency: number } => ({ steps, edges, concurrency });
const ok = (status: number, body: unknown): HttpResponse => ({ status, statusText: status < 400 ? 'OK' : 'Error', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), ms: 5, size: 10 });

describe('ordering and data flow', () => {
  it('runs steps after the ones they depend on, through edges and templates', async () => {
    const order: string[] = [];
    const g = G([
      S('out', 'output', {}, {}),
      S('greet', 'value', { type: 'text', value: 'Hello {{inputs.name}}, you are {{steps.age.output}}' }),
      S('age', 'value', { type: 'number', value: '{{inputs.years | number}}' }),
      S('name', 'input', { type: 'text', default: 'Ada' }),
      S('years', 'input', { type: 'number', default: '36' }),
    ], [E('greet', 'value', 'out', 'value')]);
    const r = await runWorkflow(g, { host: testHost(), onEvent: (e: RunEvent) => { if (e.type === 'step' && e.state.status === 'done') order.push(e.id); } });
    expect(r.status).toBe('done');
    expect(r.outputs.out).toBe('Hello Ada, you are 36');
    expect(order.indexOf('age')).toBeLessThan(order.indexOf('greet'));
    expect(order.indexOf('greet')).toBeLessThan(order.indexOf('out'));
    expect(order.at(-1)).toBe('out');
  });

  it('uses values given for inputs over defaults, and checks required ones', async () => {
    const g = G([S('city', 'input', { type: 'text', required: true }), S('out', 'output', {}, { value: '{{inputs.city | upper}}' })]);
    expect((await runWorkflow(g, { host: testHost(), inputs: { city: 'Oslo' } })).outputs.out).toBe('OSLO');
    const r = await runWorkflow(g, { host: testHost(), inputs: {} });
    expect(r.status).toBe('failed');
    expect(r.error).toMatch(/needs a value/);
  });

  it('runs independent branches in parallel up to the limit', async () => {
    const steps = [S('a', 'delay', { ms: 80 }), S('b', 'delay', { ms: 80 }), S('c', 'delay', { ms: 80 })];
    const t0 = Date.now();
    expect((await runWorkflow(G(steps, [], 3), { host: testHost() })).status).toBe('done');
    const parallel = Date.now() - t0;
    const t1 = Date.now();
    await runWorkflow(G(steps, [], 1), { host: testHost() });
    const serial = Date.now() - t1;
    expect(parallel).toBeLessThan(200);
    expect(serial).toBeGreaterThanOrEqual(230);
  });

  it('keeps secret variables out unless the workflow may use them', async () => {
    const g = G([S('out', 'output', {}, { value: '{{env.BASE}} {{env.TOKEN | default:"hidden"}}' })]);
    expect((await runWorkflow(g, { host: testHost() })).outputs.out).toBe('https://api.test hidden');
    expect((await runWorkflow({ ...g, allowSecrets: true }, { host: testHost() })).outputs.out).toBe('https://api.test s3cret');
    const js = G([S('js', 'js', { code: 'return Object.keys(vars).join(",");' }), S('out', 'output', {}, { value: '{{steps.js.output}}' })]);
    expect((await runWorkflow(js, { host: testHost() })).outputs.out).toBe('BASE');
    expect((await runWorkflow({ ...js, allowSecrets: true }, { host: testHost() })).outputs.out).toBe('BASE,TOKEN');
  });
});

describe('control steps', () => {
  const branch = (v: number) => G([
    S('n', 'input', { type: 'number', default: String(v) }),
    S('check', 'if', { condition: 'value > 10' }),
    S('big', 'value', { type: 'text', value: 'big {{steps.check.true}}' }),
    S('yes', 'output'), S('no', 'output'), S('after', 'merge'), S('final', 'output'),
  ], [E('n', 'value', 'check', 'value'), E('check', 'true', 'yes', 'value'), E('check', 'false', 'no', 'value'), E('yes', 'value', 'after', 'a'), E('no', 'value', 'after', 'b'), E('after', 'value', 'final', 'value')]);

  it('follows one side of an if and skips the other, and First available joins them', async () => {
    const big = await runWorkflow(branch(50), { host: testHost() });
    expect(big.outputs).toEqual({ yes: 50, final: 50 });
    expect(big.steps.no.status).toBe('skipped');
    expect(big.steps.no.note).toMatch(/branch was not taken/);
    const small = await runWorkflow(branch(3), { host: testHost() });
    expect(small.outputs).toEqual({ no: 3, final: 3 });
    expect(small.steps.yes.status).toBe('skipped');
  });

  it('switches on a value', async () => {
    const g = G([S('kind', 'input', { type: 'text', default: 'video' }), S('sw', 'switch', { cases: 'image, video' }), S('img', 'output'), S('vid', 'output'), S('other', 'output')],
      [E('kind', 'value', 'sw', 'value'), E('sw', 'case1', 'img', 'value'), E('sw', 'case2', 'vid', 'value'), E('sw', 'other', 'other', 'value')]);
    const r = await runWorkflow(g, { host: testHost() });
    expect(r.outputs).toEqual({ vid: 'video' });
  });

  it('runs a for-each body per item, in order, with a concurrency limit', async () => {
    const body = newBody();
    body.steps.push(S('double', 'value', { type: 'number', value: '{{inputs.item * 2 + inputs.index}}' }));
    body.edges = [E('double', 'value', 'result', 'value')];
    const g = G([S('list', 'value', { type: 'json', value: '[1, 2, 3, 4, 5]' }), S('each', 'foreach', { concurrency: 2 }, {}, { body }), S('out', 'output')],
      [E('list', 'value', 'each', 'items'), E('each', 'results', 'out', 'value')]);
    const r = await runWorkflow(g, { host: testHost() });
    expect(r.status).toBe('done');
    expect(r.outputs.out).toEqual([2, 5, 8, 11, 14]);
    expect(r.steps.each.outputs?.count).toBe(5);
  });

  it('for-each over table rows can leave out failed items', async () => {
    const body = newBody();
    body.steps.push(S('chk', 'if', { condition: 'inputs.item.qty > 0' }), S('bad', 'stop', { message: 'no stock for {{inputs.item.sku}}' }));
    body.edges = [E('item', 'value', 'chk', 'value'), E('chk', 'true', 'result', 'value'), E('chk', 'false', 'bad', 'value')];
    const g = G([S('t', 'value', { type: 'table', value: 'sku,qty\nA,1\nB,0\nC,4' }), S('each', 'foreach', { onItemError: 'skip' }, {}, { body }), S('out', 'output')],
      [E('t', 'value', 'each', 'items'), E('each', 'results', 'out', 'value')]);
    const r = await runWorkflow(g, { host: testHost() });
    expect(r.outputs.out).toEqual([{ sku: 'A', qty: 1 }, { sku: 'C', qty: 4 }]);
    expect(r.steps.each.outputs?.errors).toEqual([{ index: 1, error: 'bad: no stock for B' }]);
    const strict = await runWorkflow({ ...g, steps: g.steps.map((s) => (s.id === 'each' ? { ...s, settings: { onItemError: 'stop' } } : s)) }, { host: testHost() });
    expect(strict.status).toBe('failed');
    expect(strict.error).toMatch(/Item 2 failed: bad: no stock for B/);
  });

  it('stops with an error message from a Stop step', async () => {
    const r = await runWorkflow(G([S('x', 'input', { type: 'number', default: '3' }), S('stop', 'stop', { message: 'x was {{inputs.x}}' })], [E('x', 'value', 'stop', 'value')]), { host: testHost() });
    expect(r.status).toBe('failed');
    expect(r.error).toBe('stop: x was 3');
  });

  it('calls a saved workflow as a step', async () => {
    const child: Workflow = { id: 'wf_child', name: 'Child', createdAt: 0, updatedAt: 0, steps: [S('word', 'input', { type: 'text', required: true }), S('shout', 'output', {}, { value: '{{inputs.word | upper}}!' })], edges: [] };
    const g = G([S('call', 'workflow', { workflow: 'wf_child' }, { word: 'hey' }), S('out', 'output')], [E('call', 'shout', 'out', 'value')]);
    const r = await runWorkflow(g, { host: testHost({ workflows: [child] }) });
    expect(r.outputs.out).toBe('HEY!');
    const loop = { ...child, steps: [S('again', 'workflow', { workflow: 'wf_child' })] };
    const deep = await runWorkflow(G([S('call', 'workflow', { workflow: 'wf_child' })]), { host: testHost({ workflows: [loop] }) });
    expect(deep.status).toBe('failed');
    expect(deep.error).toMatch(/too deeply/);
  });
});

describe('errors, retries, timeouts and cancellation', () => {
  it('retries a failing step with backoff', async () => {
    let calls = 0;
    const http = vi.fn(async (_r: HttpRequest) => { calls++; return calls < 3 ? ok(503, { err: 'busy' }) : ok(200, { items: [1, 2] }); });
    const g = G([S('api', 'http', { url: 'https://x.test/items', method: 'GET' }, {}, { retry: { attempts: 3, delayMs: 5, backoff: 2 } }), S('out', 'output', {}, { value: '{{steps.api.output.body.items | length}}' })]);
    const r = await runWorkflow(g, { host: testHost({ http }) });
    expect(r.status).toBe('done');
    expect(r.steps.api.attempts).toBe(3);
    expect(r.steps.api.logs.filter((l) => l.startsWith('Attempt')).length).toBe(2);
    expect(r.outputs.out).toBe(2);
  });

  it('follows the error port when a step is set to branch on errors', async () => {
    const http = async () => ok(404, { error: 'nope' });
    const g = G([S('api', 'http', { url: 'x.test' }, {}, { onError: 'branch' }), S('good', 'output'), S('bad', 'output', {}, {})],
      [E('api', 'body', 'good', 'value'), E('api', 'error', 'bad', 'value')]);
    const r = await runWorkflow(g, { host: testHost({ http }) });
    expect(r.status).toBe('done');
    expect(r.steps.api.status).toBe('failed');
    expect(r.steps.good.status).toBe('skipped');
    expect((r.outputs.bad as { message: string }).message).toMatch(/404/);
  });

  it('carries on past a failed step set to continue, skipping what depended on it', async () => {
    const g = G([S('boom', 'stop', { message: 'bad' }, {}, { onError: 'continue' }), S('x', 'output', {}, { value: 'fine' }), S('later', 'output', {}, { value: '{{steps.boom.status}}' })], []);
    const r = await runWorkflow(g, { host: testHost() });
    expect(r.status).toBe('done');
    expect(r.steps.boom.status).toBe('failed');
    expect(r.outputs).toEqual({ x: 'fine', later: 'failed' });
  });

  it('times a step out', async () => {
    const r = await runWorkflow(G([S('wait', 'delay', { ms: 5000 }, {}, { timeoutMs: 30 })]), { host: testHost() });
    expect(r.status).toBe('failed');
    expect(r.error).toMatch(/Timed out after 0.03 s/);
  });

  it('cancels a run', async () => {
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 30);
    const t0 = Date.now();
    const r = await runWorkflow(G([S('wait', 'delay', { ms: 5000 }), S('after', 'output', {}, { value: '{{steps.wait.value}}' })]), { host: testHost(), signal: ac.signal });
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(r.status).toBe('cancelled');
    expect(r.steps.wait.error).toBe('Cancelled');
    expect(r.steps.after.status).toBe('skipped');
  });

  it('stops other running steps when one fails', async () => {
    const r = await runWorkflow(G([S('slow', 'delay', { ms: 5000 }), S('fail', 'stop', { message: 'no' })]), { host: testHost() });
    expect(r.status).toBe('failed');
    expect(r.steps.slow.error).toMatch(/another step failed/);
  });
});

describe('partial runs and pinned data', () => {
  const g = () => G([S('a', 'value', { type: 'number', value: '2' }), S('b', 'value', { type: 'number', value: '{{steps.a.value * 10}}' }), S('c', 'output', {}, { value: '{{steps.b.value + 1}}' }), S('other', 'output', {}, { value: 'x' })]);
  it('runs from a step, reusing earlier outputs before it', async () => {
    const graph = g();
    const r = await runWorkflow(graph, { host: testHost(), only: downstream(graph, testHost().catalog, 'b'), reuse: { a: { value: 5 } } });
    expect(r.steps.a.note).toMatch(/previous run/);
    expect(r.outputs.c).toBe(51);
    expect(r.steps.other.status).toBe('skipped');
  });
  it('runs only one step with pinned upstream data', async () => {
    const graph = g();
    graph.steps[0].pinned = { value: 7 };
    const r = await runWorkflow(graph, { host: testHost(), only: ['b'] });
    expect(r.steps.a.note).toMatch(/Pinned/);
    expect(r.steps.b.outputs).toEqual({ value: 70 });
    expect(r.steps.c.status).toBe('skipped');
  });
});

describe('validation', () => {
  const host = testHost();
  const errors = (g: Graph) => validate(g, host.catalog).filter((i) => i.level === 'error').map((i) => i.message);
  it('finds cycles through edges and templates', () => {
    expect(errors(G([S('a', 'value', { value: '{{steps.b.value}}' }), S('b', 'delay')], [E('a', 'value', 'b', 'value')])).join()).toMatch(/depend on each other in a loop, so none can start: a, b/);
  });
  it('finds missing required inputs and unknown names', () => {
    const msgs = errors(G([S('o', 'output'), S('v', 'value', { value: '{{steps.ghost.x}} {{inputs.who}}' }), S('t', 'tool', { tool: 'no-such-tool' }), S('9bad', 'merge')]));
    expect(msgs.some((m) => /needs a value for "Value"/.test(m))).toBe(true);
    expect(msgs.some((m) => /no step named "ghost"/.test(m))).toBe(true);
    expect(msgs.some((m) => /no workflow input named "who"/.test(m))).toBe(true);
    expect(msgs.some((m) => /"no-such-tool" is not available/.test(m))).toBe(true);
    expect(msgs.some((m) => /not a valid step name/.test(m))).toBe(true);
  });
  it('finds type mismatches and double wiring', () => {
    const g = G([S('n', 'value', { type: 'number', value: '1' }), S('z', 'zip'), S('m', 'merge-json'), S('j', 'value', { type: 'json', value: '{}' })],
      [E('n', 'value', 'z', 'files'), E('j', 'value', 'm', 'a'), E('n', 'value', 'm', 'a')]);
    const msgs = errors(g);
    expect(msgs.some((m) => /gives number but z "Files" needs files/.test(m))).toBe(true);
    expect(msgs.some((m) => /more than one arrow/.test(m))).toBe(true);
  });
  it('checks expression syntax and loop bodies', () => {
    const body = newBody();
    body.steps.push(S('bad', 'value', { value: '{{ item.( }}' }));
    const msgs = errors(G([S('f', 'filter', { where: 'item.a ==' }, { data: '[]' }), S('each', 'foreach', {}, { items: '[1]' }, { body })]));
    expect(msgs.some((m) => /f: The expression ends too early/.test(m))).toBe(true);
    expect(msgs.some((m) => /In the loop body of each/.test(m))).toBe(true);
  });
  it('refuses to run an invalid workflow and says why', async () => {
    const r = await runWorkflow(G([S('o', 'output')]), { host });
    expect(r.status).toBe('failed');
    expect(r.error).toMatch(/needs a value/);
    expect(r.steps.o.status).toBe('pending');
  });
});

describe('type conversion', () => {
  it('says which conversions are safe', () => {
    expect(canConvert('json', 'text')).toBe('yes');
    expect(canConvert('table', 'text')).toBe('yes');
    expect(canConvert('text', 'json')).toBe('parse');
    expect(canConvert('number', 'files')).toBe('no');
    expect(canConvert('any', 'number')).toBe('parse');
  });
  it('converts values between port types', async () => {
    const t = makeTable(['a', 'b'], [[1, 'x,y'], [2, 'z']]);
    expect(await coerce({ a: 1 }, 'text')).toBe('{\n  "a": 1\n}');
    expect(await coerce(t, 'text')).toBe('a,b\n1,"x,y"\n2,z');
    expect(await coerce(t, 'json')).toEqual([{ a: 1, b: 'x,y' }, { a: 2, b: 'z' }]);
    expect(await coerce('[{"a":1}]', 'json')).toEqual([{ a: 1 }]);
    await expect(coerce('{oops', 'json', 'body')).rejects.toThrow(/The body is not valid JSON/);
    await expect(coerce('abc', 'number')).rejects.toThrow(/not a number/);
    expect(await coerce(' 42 ', 'number')).toBe(42);
    expect(await coerce('yes', 'boolean')).toBe(true);
    expect(await coerce([{ a: 1, b: 2 }, { a: 3, c: 4 }], 'table')).toEqual(makeTable(['a', 'b', 'c'], [[1, 2, ''], [3, '', 4]]));
    expect(await coerce('a,b\n1,2', 'table')).toEqual(makeTable(['a', 'b'], [[1, 2]]));
    const f = makeFile(new Blob(['{"k":true}'], { type: 'application/json' }), 'k.json');
    expect(await coerce([f], 'json')).toEqual({ k: true });
    expect(await coerce(f, 'files')).toEqual([f]);
    expect(((await coerce('hi', 'files')) as { name: string }[])[0].name).toBe('text.txt');
  });
  it('reads quoted CSV and writes it back', () => {
    const t = parseCsv('name,note\r\n"Smith, J","said ""hi"""\r\n');
    expect(t.rows).toEqual([['Smith, J', 'said "hi"']]);
    expect(tableToCsv(t)).toBe('name,note\n"Smith, J","said ""hi"""');
  });
  it('turns tool outputs into ports and keeps run logs small', () => {
    const p = outputPorts({ kind: 'multi', parts: [{ title: 'Clean CSV', output: { kind: 'code', value: 'a' } }, { title: 'Stats', output: { kind: 'kv', rows: [{ label: 'Rows kept', value: '2' }] } }] });
    expect(p.values).toEqual({ output: 'a', part1: 'a', part2: { 'Rows kept': '2' }, part2_row_rows_kept: '2' });
    expect(p.ports.map((x) => x.id)).toEqual(['output', 'part1', 'part2', 'part2_row_rows_kept']);
    expect(String(summarize('x'.repeat(30), 10))).toMatch(/20 more characters/);
    expect(summarize(makeFile(new Blob(['abc']), 'a.bin'))).toEqual({ kind: 'file-ref', name: 'a.bin', type: 'application/octet-stream', size: 3 });
  });
});

describe('transform and API steps', () => {
  const run = (steps: Step[], edges: Edge[] = [], over = {}) => runWorkflow(G(steps, edges), { host: testHost(over) });
  const people = '[{"name":"Ada","age":36,"city":"London"},{"name":"Bob","age":17,"city":"Paris"},{"name":"Cy","age":52,"city":"London"}]';
  it('filters, maps, sorts, picks and removes duplicates', async () => {
    const r = await run([
      S('data', 'value', { type: 'json', value: people }),
      S('adults', 'filter', { where: 'item.age >= 18' }), S('names', 'map', { template: '{"who": "{{item.name | upper}}", "age": "{{item.age}}"}' }),
      S('sorted', 'sort', { by: '-age' }), S('picked', 'pick', { fields: 'who as person' }), S('cities', 'dedupe', { by: 'city' }), S('o1', 'output'), S('o2', 'output'),
    ], [E('data', 'value', 'adults', 'data'), E('adults', 'output', 'names', 'data'), E('names', 'output', 'sorted', 'data'), E('sorted', 'output', 'picked', 'data'), E('picked', 'output', 'o1', 'value'), E('data', 'value', 'cities', 'data'), E('cities', 'output', 'o2', 'value')]);
    expect(r.outputs.o1).toEqual([{ person: 'CY' }, { person: 'ADA' }]);
    expect((r.outputs.o2 as unknown[]).length).toBe(2);
  });
  it('joins tables, splits text, merges JSON, parses and formats', async () => {
    const r = await run([
      S('users', 'value', { type: 'table', value: 'id,name\n1,Ada\n2,Bob' }), S('orders', 'value', { type: 'json', value: '[{"user_id":1,"total":9},{"user_id":1,"total":5}]' }),
      S('j', 'join', { leftKey: 'id', rightKey: 'user_id', type: 'left' }),
      S('sp', 'split', { by: 'comma' }, { text: 'a, b,,c' }),
      S('mj', 'merge-json', { how: 'deep' }, { a: '{"x":{"y":1}}', b: '{"x":{"z":2}}' }),
      S('yaml', 'parse', { format: 'yaml' }, { text: 'a: 1\nb: [x, y]' }),
      S('fmt', 'stringify', { format: 'csv' }), S('o1', 'output'), S('o2', 'output'), S('o3', 'output'), S('o4', 'output'),
    ], [E('users', 'value', 'j', 'left'), E('orders', 'value', 'j', 'right'), E('j', 'output', 'fmt', 'data'), E('fmt', 'output', 'o1', 'value'), E('sp', 'output', 'o2', 'value'), E('mj', 'output', 'o3', 'value'), E('yaml', 'output', 'o4', 'value')]);
    expect(r.outputs.o1).toBe('id,name,user_id,total\n1,Ada,1,9\n1,Ada,1,5\n2,Bob,,');
    expect(r.outputs.o2).toEqual(['a', 'b', 'c']);
    expect(r.outputs.o3).toEqual({ x: { y: 1, z: 2 } });
    expect(r.outputs.o4).toEqual({ a: 1, b: ['x', 'y'] });
  });
  it('runs JavaScript with the inputs and captures the console', async () => {
    const r = await run([S('n', 'value', { type: 'json', value: '[3,1,2]' }), S('js', 'js', { code: 'console.log("sorting", input.length); return input.sort().concat(inputs.second ?? []);' }, { second: '{{env.BASE}}' }), S('o', 'output')],
      [E('n', 'value', 'js', 'input'), E('js', 'output', 'o', 'value')]);
    expect(r.outputs.o).toEqual([1, 2, 3, 'https://api.test']);
    expect(r.steps.js.logs).toEqual(['sorting 3']);
  });
  it('sends API requests with templated URL, auth, body and assertions', async () => {
    const seen: HttpRequest[] = [];
    const http = async (req: HttpRequest) => { seen.push(req); return ok(201, { id: 9 }); };
    const r = await run([
      S('q', 'input', { type: 'text', default: 'a b' }),
      S('api', 'http', { method: 'POST', url: '{{env.BASE}}/search', query: 'q={{inputs.q}}', headers: 'X-Trace: 1', bodyType: 'json', auth: 'bearer', token: 'abc', assertions: 'status == 201\nbody.id > 0' }, { body: '{"q": "{{inputs.q}}"}' }),
      S('o', 'output', {}, { value: '{{steps.api.output.body.id}}' }),
    ], [], { http });
    expect(r.status).toBe('done');
    expect(seen[0]).toMatchObject({ method: 'POST', url: 'https://api.test/search?q=a+b', body: '{"q": "a b"}' });
    expect(seen[0].headers).toMatchObject({ Authorization: 'Bearer abc', 'X-Trace': '1', 'Content-Type': 'application/json' });
    expect(r.outputs.o).toBe(9);
    const bad = await run([S('api', 'http', { url: 'x.test', assertions: 'body.id == 1' })], [], { http });
    expect(bad.error).toMatch(/Assertion failed: body.id == 1/);
  });
  it('sends GraphQL and uses the backend proxy when no transport is given', async () => {
    const calls: any[] = [];
    const api = { base: '', health: async () => true, blob: async () => new Blob(), form: async () => ({}),
      json: async (_m: string, path: string, body: any) => { calls.push({ path, body }); return { status: 200, status_text: 'OK', headers: [['content-type', 'application/json']], body: btoa('{"data":{"user":{"name":"Ada"}}}'), elapsed_ms: 12, size: 30 }; } };
    const r = await run([S('gql', 'http', { method: 'POST', url: 'https://g.test/graphql', bodyType: 'graphql', gqlQuery: 'query($id: ID!) { user(id: $id) { name } }', gqlVariables: '{"id": "7"}' }), S('o', 'output', {}, { value: '{{steps.gql.output.body.data.user.name}}' })], [], { api, http: undefined });
    expect(calls[0].path).toBe('/studio/http/send');
    expect(JSON.parse(calls[0].body.body)).toEqual({ query: 'query($id: ID!) { user(id: $id) { name } }', variables: { id: '7' } });
    expect(r.outputs.o).toBe('Ada');
  });
  it('sends a request saved in the API client with variables, and fails on a failed check', async () => {
    const calls: unknown[] = [];
    const sendSavedRequest = async (input: { requestId: string; variables?: Record<string, string> }) => {
      calls.push(input);
      return { ok: input.variables?.user === '7', status: 200, response: { status: 200, statusText: 'OK', headers: [['Content-Type', 'application/json']] as [string, string][], text: '{"id":7}', json: { id: 7 }, elapsedMs: 4, size: 8, url: 'https://x.test/u/7' },
        tests: [{ name: 'status is 200', pass: input.variables?.user === '7', detail: '200' }], logs: ['pre-request ran'], variables: {}, error: '' };
    };
    const g = (user: string) => G([S('u', 'input', { type: 'text', default: user }), S('req', 'saved-request', { request: 'r1', variables: 'user={{inputs.u}}' }), S('o', 'output', {}, { value: '{{steps.req.output.body.id}}' })]);
    const r = await runWorkflow(g('7'), { host: testHost({ sendSavedRequest }) });
    expect(r.status).toBe('done');
    expect(calls[0]).toMatchObject({ requestId: 'r1', variables: { user: '7' }, commit: false });
    expect(r.outputs.o).toBe(7);
    expect(r.steps.req.logs).toEqual(['pre-request ran', 'PASS status is 200']);
    const bad = await runWorkflow(g('8'), { host: testHost({ sendSavedRequest }) });
    expect(bad.error).toMatch(/Check failed: status is 200/);
  });
});
