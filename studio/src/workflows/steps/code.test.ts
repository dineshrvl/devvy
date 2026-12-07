/** Code steps (Run JavaScript, Run Python, Run shell command), AI prompt and SSH steps, with the engine and the AI services mocked. */
import { describe, expect, it } from 'vitest';
import { BackendDown, type ApiClient } from '~/platform/api';
import { runWorkflow, validate } from '../engine';
import { exportWorkflows } from '../format';
import { newWorkflow, type Edge, type Graph, type Step } from '../model';
import { offlineApi, testHost } from '../test-host';
import { makeFile, type WfFile } from '../values';
import { AI_DEFAULTS, buildAiRequest, parseJsonReply, readAiReply } from './ai';
import { getKind, GROUPS, type HttpRequest, type HttpResponse } from '.';

let n = 0;
const S = (id: string, kind: string, settings: Record<string, any> = {}, inputs: Record<string, any> = {}): Step =>
  ({ id, kind, name: id, settings: { ...getKind(kind)?.create?.().settings, ...settings }, inputs, position: { x: n++ * 10, y: 0 } });
const E = (a: string, ap: string, b: string, bp: string): Edge => ({ id: `${a}.${ap}-${b}.${bp}`, from: { step: a, port: ap }, to: { step: b, port: bp } });
const G = (steps: Step[], edges: Edge[] = []): Graph => ({ steps, edges });

/** An engine that answers POSTs with `answer(path, body)` and records what it was sent. */
function engineApi(answer: (path: string, body: any) => unknown) {
  const sent: { path: string; body: any }[] = [];
  const api: ApiClient = { ...offlineApi, json: async (_m: string, path: string, body?: unknown) => { sent.push({ path, body }); return answer(path, body) as any; } };
  return { api, sent };
}
const execResult = (over: Record<string, unknown> = {}) => ({ output: null, outputSet: false, stdout: '', stderr: '', exitCode: 0, durationMs: 12, timedOut: false, truncated: false, interpreter: '/usr/bin/python3', ...over });
const json = (status: number, body: unknown): HttpResponse => ({ status, statusText: '', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), ms: 5, size: 1 });

describe('code steps', () => {
  it('are grouped as Code, with JavaScript kept as kind js', () => {
    expect(GROUPS.map((g) => g.id)).toEqual(expect.arrayContaining(['code', 'ai', 'remote']));
    expect(['js', 'python', 'shell'].map((k) => [getKind(k)!.group, getKind(k)!.label])).toEqual([['code', 'Run JavaScript'], ['code', 'Run Python'], ['code', 'Run shell command']]);
    expect(getKind('python')!.needsEngine && getKind('shell')!.needsEngine && getKind('ssh')!.needsEngine && getKind('ssh-file')!.needsEngine).toBe(true);
    expect(getKind('js')!.needsEngine).toBeFalsy();
  });

  it('JavaScript: old workflows still run, and named inputs reach the code', async () => {
    const g = G([S('n', 'value', { type: 'json', value: '[3,1,2]' }), S('city', 'input', { type: 'text', default: 'Oslo' }),
      S('js', 'js', { code: 'console.log("n", input.length); return { sorted: [...input].sort(), city: inputs.city, size: inputs.meta.size };', named: 'city = {{inputs.city}}\nmeta = {{steps.n.output | length | json | parse}}' }),
      S('o', 'output')], [E('n', 'value', 'js', 'input'), E('js', 'output', 'o', 'value')]);
    // meta is a number here, so .size is undefined: checks that values keep their type
    const r = await runWorkflow(g, { host: testHost() });
    expect(r.status, r.error).toBe('done');
    expect(r.outputs.o).toEqual({ sorted: [1, 2, 3], city: 'Oslo' });
    expect(r.steps.js.logs).toContain('n 3');
  });

  it('Python: sends the code, input, named inputs and variables; returns output', async () => {
    const { api, sent } = engineApi(() => execResult({ output: { mean: 2 }, outputSet: true, stdout: 'working\n' }));
    const g = G([S('t', 'value', { type: 'table', value: 'a,b\n1,x\n3,y' }), S('py', 'python', { code: 'output = {"mean": 2}', named: 'label = Totals', timeout: 9999, python: ' ~/venv ' }), S('o', 'output')],
      [E('t', 'value', 'py', 'input'), E('py', 'output', 'o', 'value')]);
    const r = await runWorkflow({ ...g, allowSecrets: true }, { host: testHost({ api }) });
    expect(r.status, r.error).toBe('done');
    expect(r.outputs.o).toEqual({ mean: 2 });
    expect(sent[0].path).toBe('/studio/exec/python');
    expect(sent[0].body).toMatchObject({ code: 'output = {"mean": 2}', input: [{ a: 1, b: 'x' }, { a: 3, b: 'y' }], inputs: { label: 'Totals' }, timeout: 600, python: '~/venv', vars: { BASE: 'https://api.test', TOKEN: 's3cret' } });
    expect(r.steps.py.logs).toContain('working');
    expect(r.steps.py.outputs).toMatchObject({ stdout: 'working\n', exitCode: 0 });
  });

  it('Python: printed JSON is the result when output is not set; secret variables only when allowed', async () => {
    const { api, sent } = engineApi(() => execResult({ stdout: '{"rows": 2}\n' }));
    const r = await runWorkflow(G([S('py', 'python', { code: 'print(1)' }), S('o', 'output', {}, { value: '{{steps.py.output.rows}}' })]), { host: testHost({ api }) });
    expect(r.outputs.o).toBe(2);
    expect(sent[0].body.vars).toEqual({ BASE: 'https://api.test' });
    const { api: api2 } = engineApi(() => execResult({ stdout: '{"rows": 2}\n' }));
    const r2 = await runWorkflow(G([S('py', 'python', { code: 'print(1)', parseJson: false }), S('o', 'output', {}, { value: '{{steps.py.output}}' })]), { host: testHost({ api: api2 }) });
    expect(r2.outputs.o).toBe('{"rows": 2}');
  });

  it('Python: a failing exit code, a time limit, or no engine fail the step with a plain reason', async () => {
    const fail = engineApi(() => execResult({ exitCode: 1, stderr: 'Traceback (most recent call last):\n  File "main.py", line 1\nZeroDivisionError: division by zero\n' }));
    const r = await runWorkflow(G([S('py', 'python', { code: '1/0' })]), { host: testHost({ api: fail.api }) });
    expect(r.status).toBe('failed');
    expect(r.error).toMatch(/exit code 1: .*ZeroDivisionError: division by zero/s);

    const soft = engineApi(() => execResult({ exitCode: 3 }));
    const r1 = await runWorkflow(G([S('py', 'python', { code: 'x', failOnExit: false }), S('o', 'output', {}, { value: '{{steps.py.exitCode}}' })]), { host: testHost({ api: soft.api }) });
    expect(r1.outputs.o).toBe(3);

    const slow = engineApi(() => execResult({ timedOut: true, exitCode: null }));
    const r2 = await runWorkflow(G([S('py', 'python', { code: 'x', timeout: 2 })]), { host: testHost({ api: slow.api }) });
    expect(r2.error).toMatch(/stopped after 2 s/);

    const r3 = await runWorkflow(G([S('py', 'python', { code: 'x' })]), { host: testHost() });
    expect(r3.error).toMatch(/needs the local engine.*desktop app or in VS Code/);

    const r4 = await runWorkflow(G([S('py', 'python', { code: 'x' })]), { host: testHost({ hosted: true, api: slow.api }) });
    expect(r4.error).toMatch(/runs on your own computer, in the desktop app or VS Code, not on the web app/);

    const public404 = { ...offlineApi, json: async () => { throw new Error('Not found'); } } as ApiClient;
    const r5 = await runWorkflow(G([S('sh', 'shell', { script: 'ls' })]), { host: testHost({ api: public404 }) });
    expect(r5.error).toMatch(/not available on this backend/);
  });

  it('Shell: stdout is the output, parsed as JSON when asked', async () => {
    const { api, sent } = engineApi(() => execResult({ stdout: '[1,2]\n', interpreter: 'bash' }));
    const g = G([S('in', 'value', { type: 'text', value: 'hello' }), S('sh', 'shell', { script: 'cat', shell: 'bash', parseJson: true, named: 'CITY = Oslo' }), S('o', 'output')],
      [E('in', 'value', 'sh', 'input'), E('sh', 'output', 'o', 'value')]);
    const r = await runWorkflow(g, { host: testHost({ api }) });
    expect(r.status, r.error).toBe('done');
    expect(r.outputs.o).toEqual([1, 2]);
    expect(sent[0]).toMatchObject({ path: '/studio/exec/shell', body: { script: 'cat', shell: 'bash', input: 'hello', inputs: { input: 'hello', CITY: 'Oslo' }, timeout: 30 } });
    expect(sent[0].body.vars).toBeUndefined();
  });

  it('validates code and named inputs', async () => {
    expect(validate(G([S('py', 'python', { code: '' })]), testHost().catalog).map((i) => i.message)).toContain('Write the Python code to run.');
    const { api } = engineApi(() => execResult());
    const r = await runWorkflow(G([S('py', 'python', { code: 'x', named: 'not a pair' })]), { host: testHost({ api }) });
    expect(r.error).toMatch(/is not a named input/);
    const shell = getKind('shell')!;
    const specs = typeof shell.settings === 'function' ? shell.settings(S('s', 'shell', { shell: 'pwsh' }), testHost().catalog) : [];
    expect(specs.find((x) => x.id === 'script')!.language).toBe('powershell');
  });
});

describe('AI prompt step', () => {
  const base = { model: 'm', prompt: 'Hi', maxTokens: 100, json: false, timeoutS: 60 };

  it('builds the request for each provider', () => {
    const a = buildAiRequest({ ...base, provider: 'anthropic', apiKey: 'k', system: 'Be brief.', temperature: 0.2 });
    expect(a.url).toBe('https://api.anthropic.com/v1/messages');
    expect(a.headers).toMatchObject({ 'x-api-key': 'k', 'anthropic-version': '2023-06-01' });
    expect(JSON.parse(a.body!)).toEqual({ model: 'm', max_tokens: 100, system: 'Be brief.', messages: [{ role: 'user', content: 'Hi' }], temperature: 0.2 });

    const o = buildAiRequest({ ...base, provider: 'openai', apiKey: 'k', json: true });
    expect(o.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(o.headers.Authorization).toBe('Bearer k');
    const ob = JSON.parse(o.body!);
    expect(ob).toMatchObject({ model: 'm', max_completion_tokens: 100, response_format: { type: 'json_object' } });
    expect(ob.messages[0]).toMatchObject({ role: 'system' });
    expect(ob.messages[0].content).toMatch(/JSON/);
    expect(ob.temperature).toBeUndefined();

    const c = buildAiRequest({ ...base, provider: 'openai-compatible', baseUrl: 'https://openrouter.ai/api/v1/', apiKey: 'or' });
    expect(c.url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(JSON.parse(c.body!)).toEqual({ model: 'm', messages: [{ role: 'user', content: 'Hi' }], max_tokens: 100 });
    expect(() => buildAiRequest({ ...base, provider: 'openai-compatible' })).toThrow(/base URL/);

    const l = buildAiRequest({ ...base, provider: 'ollama', json: true, temperature: 0 });
    expect(l.url).toBe('http://localhost:11434/api/chat');
    expect(l.headers.Authorization).toBeUndefined();
    expect(JSON.parse(l.body!)).toMatchObject({ model: 'm', stream: false, format: 'json', options: { num_predict: 100, temperature: 0 } });
    expect(AI_DEFAULTS.anthropic.model).toBe('claude-sonnet-5-5');
    expect(AI_DEFAULTS.openai.model).toBe('gpt-4o-mini');
    expect(AI_DEFAULTS.ollama.model).toBe('llama3.1');
  });

  it('reads replies and usage', () => {
    expect(readAiReply('anthropic', { content: [{ type: 'text', text: 'Hel' }, { type: 'text', text: 'lo' }], usage: { input_tokens: 3, output_tokens: 2 }, stop_reason: 'end_turn' }))
      .toEqual({ text: 'Hello', usage: { input: 3, output: 2, total: 5 }, model: undefined, stop: 'end_turn' });
    expect(readAiReply('openai', { choices: [{ message: { content: 'Yo' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }).usage).toEqual({ input: 1, output: 1, total: 2 });
    expect(readAiReply('ollama', { message: { content: 'x' }, prompt_eval_count: 4, eval_count: 6 }).usage.total).toBe(10);
    expect(parseJsonReply('```json\n{"a": 1}\n```')).toEqual({ a: 1 });
    expect(parseJsonReply('Sure! [1, 2] Hope that helps.')).toEqual([1, 2]);
    expect(() => parseJsonReply('no json')).toThrow(/not valid JSON/);
  });

  it('runs: the input goes into the prompt, the key comes from a secret variable, JSON replies are parsed', async () => {
    const seen: HttpRequest[] = [];
    const http = async (req: HttpRequest) => { seen.push(req); return json(200, { content: [{ type: 'text', text: '{"ok": true}' }], usage: { input_tokens: 10, output_tokens: 3 } }); };
    const host = testHost({ http, env: [{ key: 'ANTHROPIC_API_KEY', value: 'sk-ant', secret: true }] });
    const g = G([S('v', 'value', { type: 'json', value: '{"n": 1}' }), S('ai', 'ai', { prompt: 'Check {{input}} for {{inputs.who}}', json: true }), S('who', 'input', { default: 'Ada' }), S('o', 'output')],
      [E('v', 'value', 'ai', 'input'), E('ai', 'output', 'o', 'value')]);
    const r = await runWorkflow({ ...g, allowSecrets: true }, { host });
    expect(r.status, r.error).toBe('done');
    expect(r.outputs.o).toEqual({ ok: true });
    expect(r.steps.ai.outputs).toMatchObject({ text: '{"ok": true}', usage: { input: 10, output: 3, total: 13 } });
    expect(seen[0].headers['x-api-key']).toBe('sk-ant');
    const body = JSON.parse(seen[0].body!);
    expect(body.model).toBe('claude-sonnet-5-5');
    expect(body.messages[0].content).toBe('Check {\n  "n": 1\n} for Ada');
    expect(body.system).toMatch(/JSON/);

    // without secret access there is no key
    const r2 = await runWorkflow(g, { host });
    expect(r2.error).toMatch(/No API key\. Create a secret variable named ANTHROPIC_API_KEY/);
  });

  it('adds the input at the end when the prompt does not use it; reports service errors', async () => {
    const seen: HttpRequest[] = [];
    let status = 200;
    const http = async (req: HttpRequest) => { seen.push(req); return status === 200 ? json(200, { message: { content: 'Short.' } }) : json(status, { error: 'model "x" not found' }); };
    const g = G([S('v', 'value', { type: 'text', value: 'Long text' }), S('ai', 'ai', { provider: 'ollama', prompt: 'Summarise:' }), S('o', 'output')], [E('v', 'value', 'ai', 'input'), E('ai', 'output', 'o', 'value')]);
    const r = await runWorkflow(g, { host: testHost({ http }) });
    expect(r.outputs.o).toBe('Short.');
    expect(JSON.parse(seen[0].body!).messages).toEqual([{ role: 'user', content: 'Summarise:\n\nLong text' }]);
    status = 404;
    const r2 = await runWorkflow(g, { host: testHost({ http }) });
    expect(r2.error).toMatch(/answered 404: model "x" not found/);
  });

  it('refuses a key typed into the step, and never exports it', () => {
    const cat = testHost().catalog;
    const w = { ...newWorkflow(), ...G([S('ai', 'ai', { apiKey: 'sk-live-123' })]) };
    expect(validate(w, cat).map((i) => i.message).join(' ')).toMatch(/Do not paste the API key here/);
    expect(validate(G([S('ai', 'ai', { apiKey: '{{env.MY_KEY}}' })]), cat).filter((i) => i.level === 'error')).toEqual([]);
    expect(exportWorkflows([w], cat)).not.toMatch(/sk-live-123/);
  });
});

describe('SSH steps', () => {
  const conn = { host: 'srv.example', user: 'deploy', port: 2222 };

  it('runs a command with the password from a secret variable', async () => {
    const { api, sent } = engineApi(() => ({ stdout: 'up 3 days\n', stderr: '', exitCode: 0, durationMs: 40, timedOut: false, truncated: false }));
    const host = testHost({ api, env: [{ key: 'SSH_PASSWORD', value: 'pw', secret: true }] });
    const g = G([S('ssh', 'ssh', { ...conn, auth: 'password', password: '{{env.SSH_PASSWORD}}', command: 'uptime' }), S('o', 'output', {}, { value: '{{steps.ssh.output}}' })]);
    const r = await runWorkflow({ ...g, allowSecrets: true }, { host });
    expect(r.status, r.error).toBe('done');
    expect(r.outputs.o).toBe('up 3 days');
    expect(sent[0]).toMatchObject({ path: '/studio/ssh/exec', body: { host: 'srv.example', port: 2222, user: 'deploy', auth: 'password', password: 'pw', command: 'uptime', knownHosts: 'accept-new', stdin: null } });
    expect(r.steps.ssh.outputs).toMatchObject({ exitCode: 0, ok: true });
  });

  it('fails on a non-zero exit unless told not to', async () => {
    const { api } = engineApi(() => ({ stdout: '', stderr: 'disk error\n', exitCode: 2, durationMs: 1, timedOut: false, truncated: false }));
    const r = await runWorkflow(G([S('ssh', 'ssh', { ...conn, command: 'false' })]), { host: testHost({ api }) });
    expect(r.error).toMatch(/exit code 2: disk error/);
    const r2 = await runWorkflow(G([S('ssh', 'ssh', { ...conn, command: 'false', failOnExit: false }), S('o', 'output', {}, { value: '{{steps.ssh.ok}}' })]), { host: testHost({ api }) });
    expect(r2.outputs.o).toBe(false);
    const r3 = await runWorkflow(G([S('ssh', 'ssh', { ...conn, command: 'id' })]), { host: testHost({ hosted: true, api }) });
    expect(r3.error).toMatch(/not on the web app/);
  });

  it('refuses secrets typed into the step and asks for the essentials', () => {
    const cat = testHost().catalog;
    const msgs = (s: Record<string, any>) => validate(G([S('ssh', 'ssh', s)]), cat).map((i) => i.message);
    expect(msgs({ host: '', command: '' })).toEqual(expect.arrayContaining(['Enter the server to connect to.', 'Enter the command to run.']));
    expect(msgs({ ...conn, command: 'id', auth: 'password', password: 'hunter2' }).join(' ')).toMatch(/Do not type the password here/);
    expect(msgs({ ...conn, command: 'id', auth: 'key', privateKey: '' }).join(' ')).toMatch(/private key as \{\{env.NAME\}\}/);
    expect(msgs({ ...conn, command: 'id', auth: 'key', privateKey: '{{env.KEY}}' })).toEqual([]);
  });

  it('uploads a file or text, and downloads a file', async () => {
    const store: Record<string, string> = {};
    const { api, sent } = engineApi((path, body) => {
      if (path === '/studio/ssh/upload') { store[body.remotePath] = body.contentBase64; return { path: body.remotePath, size: atob(body.contentBase64).length }; }
      return { path: body.remotePath, name: 'report.csv', size: 6, contentBase64: store['/srv/in/report.csv'] };
    });
    const up = G([S('f', 'value', { type: 'text', value: 'a,b\n1,2' }), S('up', 'ssh-file', { ...conn, direction: 'upload', remotePath: '/tmp/x.txt', mode: '600' }), S('o', 'output')],
      [E('f', 'value', 'up', 'content'), E('up', 'output', 'o', 'value')]);
    const r = await runWorkflow(up, { host: testHost({ api }) });
    expect(r.status, r.error).toBe('done');
    expect(r.outputs.o).toEqual({ path: '/tmp/x.txt', size: 7 });
    expect(sent[0].body).toMatchObject({ mode: '600', contentBase64: btoa('a,b\n1,2') });

    const file = makeFile(new Blob(['hello!']), 'report.csv', 'text/csv');
    const up2 = G([S('in', 'input', { type: 'files' }), S('up', 'ssh-file', { ...conn, remotePath: '/srv/in/' })], [E('in', 'value', 'up', 'content')]);
    expect((await runWorkflow(up2, { host: testHost({ api }), inputs: { in: [file] } })).status).toBe('done');
    expect(sent[1].body.remotePath).toBe('/srv/in/report.csv');

    const down = G([S('dl', 'ssh-file', { ...conn, direction: 'download', remotePath: '/srv/in/report.csv' }), S('o', 'output'), S('t', 'output', {}, { value: '{{steps.dl.text}}' })], [E('dl', 'output', 'o', 'value')]);
    const r3 = await runWorkflow(down, { host: testHost({ api }) });
    expect(r3.status, r3.error).toBe('done');
    const files = r3.outputs.o as WfFile[];
    expect([files[0].name, files[0].type, await files[0].blob.text()]).toEqual(['report.csv', 'text/csv', 'hello!']);
    expect(r3.outputs.t).toBe('hello!');
  });

  it('explains that it needs the engine when none is running', async () => {
    const api = { ...offlineApi, json: async () => { throw new BackendDown(); } } as ApiClient;
    const r = await runWorkflow(G([S('ssh', 'ssh', { ...conn, command: 'id' })]), { host: testHost({ api }) });
    expect(r.error).toMatch(/needs the local engine/);
  });
});
