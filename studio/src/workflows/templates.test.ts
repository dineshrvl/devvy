/** Every template runs end to end with the real tool modes and the backend offline. */
import { execFileSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { BackendDown, type ApiClient } from '~/platform/api';
import { runWorkflow, validate, type RunResult } from './engine';
import { exportWorkflows, importWorkflows } from './format';
import { TEMPLATES, fromTemplate, SAMPLE_JWT } from './templates';
import { getKind } from './steps';
import { offlineApi, testHost } from './test-host';
import type { HttpRequest, HttpResponse } from './steps';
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

  it('GitHub repo -> expect -> keep fields -> expect (report only) -> healthy or inactive', async () => {
    const day = 86400000;
    const repo = (over: Record<string, unknown> = {}) => ({ full_name: 'acme/widgets', description: 'Widgets', stargazers_count: 50, forks_count: 3, open_issues_count: 4, language: 'TypeScript', license: { spdx_id: 'MIT' }, archived: false, pushed_at: new Date(Date.now() - 3 * day).toISOString(), ...over });
    const answer = (status: number, body: unknown) => async (req: HttpRequest) => ({ status, statusText: status === 200 ? 'OK' : 'Not Found', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), ms: 2, size: 1, req });
    const seen: HttpRequest[] = [];
    const ok = answer(200, repo());
    let r = await runWorkflow(tpl('api-repo-health'), { host: testHost({ http: async (q) => { seen.push(q); return ok(q); } }), inputs: { repo: 'acme/widgets' } });
    expect(r.status, failText(r)).toBe('done');
    expect(seen[0].url).toBe('https://api.github.com/repos/acme/widgets');
    expect(String(r.outputs.fine_out)).toMatch(/^Looks healthy: acme\/widgets was updated 3 days ago/);
    expect(r.steps.warn.status).toBe('skipped');
    expect(r.outputs.facts_out).toMatchObject({ stars: 50, license: 'MIT', days_since_push: 3 });
    // The report-only check fails (fewer than 100 stars) but the run carries on and says so.
    expect(r.outputs.checks_out).toEqual([
      { check: 'value.license != "none"', ok: true }, { check: 'value.stars >= 100', ok: false }, { check: 'value.open_issues < 2000', ok: true },
    ]);
    // Inactive: archived.
    r = await runWorkflow(tpl('api-repo-health'), { host: testHost({ http: answer(200, repo({ archived: true })) }) });
    expect(String(r.outputs.warn_out)).toMatch(/looks inactive \(it is archived\)/);
    // A bad answer stops the run at the first Expect.
    r = await runWorkflow(tpl('api-repo-health'), { host: testHost({ http: answer(200, { message: 'Moved' }) }) });
    expect(r.status).toBe('failed');
    expect(failText(r)).toMatch(/Expectation failed: value.body.full_name != null/);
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

// ---------- API, code, AI and SSH examples ----------

const jsonRes = (body: unknown, status = 200): HttpResponse => ({ status, statusText: 'OK', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), ms: 4, size: 1 });

/** A fake engine whose Python step really runs the code with python3 (same contract as backend/studio/exec_routes.py). */
const PY_SHIM = `import json, sys
d = json.load(sys.stdin)
g = {"input": d["input"], "inputs": d["inputs"], "vars": d["vars"]}
exec(compile(d["code"], "main.py", "exec"), g)
sys.stdout.write("\\n__RESULT__" + json.dumps({"set": "output" in g, "output": g.get("output")}))
`;
function hasPython(): boolean { try { execFileSync('python3', ['--version']); return true; } catch { return false; } }
function enginePython(sent: { path: string; body: any }[], ssh?: (body: any) => unknown): ApiClient {
  return {
    ...offlineApi,
    json: async (_m: string, path: string, body?: any) => {
      sent.push({ path, body });
      if (path === '/studio/exec/python') {
        const out = execFileSync('python3', ['-c', PY_SHIM], { input: JSON.stringify(body), encoding: 'utf8' });
        const [stdout, result] = out.split('\n__RESULT__');
        const r = JSON.parse(result);
        return { output: r.output, outputSet: r.set, stdout, stderr: '', exitCode: 0, durationMs: 1, timedOut: false, truncated: false, interpreter: 'python3' };
      }
      if (path === '/studio/ssh/exec' && ssh) return ssh(body);
      throw new BackendDown();
    },
  } as ApiClient;
}
const python = hasPython() ? it : it.skip;

describe('API, code, AI and SSH templates', () => {
  const ids = ['api-weather', 'api-combine', 'api-python-csv', 'api-ai-summary', 'api-js-ai-python', 'ssh-health'];

  it('are all there and valid against the step registry', () => {
    const host = testHost();
    for (const id of ids) {
      const t = TEMPLATES.find((x) => x.id === id);
      expect(t, id).toBeDefined();
      const w = fromTemplate(t!);
      expect(validate(w, host.catalog).filter((i) => i.level === 'error'), id).toEqual([]);
      const kinds = (g: { steps: { kind: string; body?: any }[] }): string[] => g.steps.flatMap((s) => [s.kind, ...(s.body ? kinds(s.body) : [])]);
      for (const k of kinds(w)) expect(getKind(k), `${id}: ${k}`).toBeDefined();
    }
  });

  it('one API -> rows per day -> table', async () => {
    const seen: HttpRequest[] = [];
    const http = async (req: HttpRequest) => { seen.push(req); return jsonRes({ daily: { time: ['2026-12-07', '2026-12-08'], temperature_2m_max: [4.1, 6], temperature_2m_min: [-1, 0.5], precipitation_sum: [0, 2.3] } }); };
    const r = await runWorkflow(tpl('api-weather'), { host: testHost({ http }) });
    expect(r.status, failText(r)).toBe('done');
    expect(seen[0].url).toBe('https://api.open-meteo.com/v1/forecast?latitude=52.52&longitude=13.41&daily=temperature_2m_max%2Ctemperature_2m_min%2Cprecipitation_sum&timezone=auto');
    expect(r.outputs.result).toEqual({ kind: 'table', columns: ['date', 'max_c', 'min_c', 'rain_mm'], rows: [['2026-12-07', 4.1, -1, 0], ['2026-12-08', 6, 0.5, 2.3]] });
  });

  it('three APIs in parallel -> one combined record', async () => {
    const started: string[] = [];
    let running = 0, most = 0;
    const http = async (req: HttpRequest) => {
      started.push(new URL(req.url).host); running++; most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 20)); running--;
      if (req.url.includes('open-meteo')) return jsonRes({ current: { temperature_2m: 12.5, wind_speed_10m: 9 } });
      if (req.url.includes('restcountries')) return jsonRes([{ name: { common: 'Japan' }, capital: ['Tokyo'], region: 'Asia', population: 123, currencies: { JPY: { name: 'Japanese yen' } } }]);
      return jsonRes({ time_last_update_utc: 'Mon, 07 Dec 2026', rates: { USD: 1, JPY: 151.2, EUR: 0.9 } });
    };
    const r = await runWorkflow(tpl('api-combine'), { host: testHost({ http }) });
    expect(r.status, failText(r)).toBe('done');
    expect(most).toBe(3);
    expect(started.sort()).toEqual(['api.open-meteo.com', 'open.er-api.com', 'restcountries.com']);
    expect(r.outputs.result).toEqual({ country: 'Japan', capital: 'Tokyo', region: 'Asia', population: 123, currency: 'JPY', per_us_dollar: 151.2, rates_updated: 'Mon, 07 Dec 2026', temperature_c: 12.5, wind_kmh: 9 });
  });

  python('API -> Python -> CSV file (the Python really runs)', async () => {
    const posts = [{ userId: 1, body: 'abcd' }, { userId: 1, body: 'ab' }, { userId: 2, body: 'abcdef' }];
    const sent: { path: string; body: any }[] = [];
    const host = testHost({ http: async () => jsonRes(posts), api: enginePython(sent) });
    const r = await runWorkflow(tpl('api-python-csv'), { host });
    expect(r.status, failText(r)).toBe('done');
    expect(sent[0].body.input).toEqual(posts);
    expect(r.outputs.file).toBe('user,posts,avg_length,longest\n1,2,3,4\n2,1,6,6\n');
    expect(r.outputs.table).toMatchObject({ kind: 'table', columns: ['user', 'posts', 'avg_length', 'longest'] });
    expect(host.saved.map((f) => f.name)).toEqual(['stats.csv']);
    expect(r.steps.stats.logs[0]).toBe('2 users, 3 posts');
  });

  it('API -> for each story -> AI summary', async () => {
    const seen: HttpRequest[] = [];
    const http = async (req: HttpRequest) => {
      seen.push(req);
      if (req.url.endsWith('/topstories.json')) return jsonRes([101, 102, 103, 104]);
      const m = /item\/(\d+)\.json$/.exec(req.url);
      if (m) return jsonRes({ id: +m[1], title: `Story ${m[1]}`, score: 10, descendants: 2, url: `https://x.test/${m[1]}` });
      return jsonRes({ content: [{ type: 'text', text: '- Themes' }], usage: { input_tokens: 50, output_tokens: 5 } });
    };
    const w = { ...tpl('api-ai-summary'), allowSecrets: true };
    const host = testHost({ http, env: [{ key: 'ANTHROPIC_API_KEY', value: 'sk-ant-test', secret: true }] });
    const r = await runWorkflow(w, { host, inputs: { count: 2 } });
    expect(r.status, failText(r)).toBe('done');
    expect(r.outputs.result).toBe('- Themes');
    expect(r.outputs.stories).toEqual([{ title: 'Story 101', score: 10, comments: 2, url: 'https://x.test/101' }, { title: 'Story 102', score: 10, comments: 2, url: 'https://x.test/102' }]);
    const ai = seen.find((q) => q.url.includes('anthropic'))!;
    expect(ai.headers['x-api-key']).toBe('sk-ant-test');
    expect(JSON.parse(ai.body!).messages[0].content).toMatch(/"title": "Story 102"/);
    // without the permission the run explains what to set up
    const r2 = await runWorkflow(tpl('api-ai-summary'), { host, inputs: { count: 1 } });
    expect(r2.error).toMatch(/ANTHROPIC_API_KEY/);
  });

  python('API -> JavaScript -> AI -> Python (the Python really runs)', async () => {
    const comments = [{ postId: 1, id: 1, email: 'a@x', body: 'Great\npost' }, { postId: 1, id: 2, email: 'b@x', body: 'Not   sure' }];
    const http = async (req: HttpRequest) => (req.url.includes('anthropic')
      ? jsonRes({ content: [{ type: 'text', text: '[{"id": 1, "sentiment": "positive", "topic": "praise"}, {"id": 2, "sentiment": "neutral", "topic": "doubt"}]' }] })
      : jsonRes(comments));
    const sent: { path: string; body: any }[] = [];
    const host = testHost({ http, api: enginePython(sent), env: [{ key: 'ANTHROPIC_API_KEY', value: 'k', secret: true }] });
    const r = await runWorkflow({ ...tpl('api-js-ai-python'), allowSecrets: true }, { host });
    expect(r.status, failText(r)).toBe('done');
    expect(sent[0].body.inputs.comments).toEqual([{ id: 1, from: 'a@x', text: 'Great post' }, { id: 2, from: 'b@x', text: 'Not sure' }]);
    expect(r.outputs.result).toEqual({ total: 2, sentiment: { positive: 1, neutral: 1 }, rows: [
      { id: 1, from: 'a@x', sentiment: 'positive', topic: 'praise' }, { id: 2, from: 'b@x', sentiment: 'neutral', topic: 'doubt' },
    ] });
  });

  it('SSH health check -> alert when a disk is too full', async () => {
    const df = (pct: number) => ` 10:01:02 up 12 days,  3:04,  1 user,  load average: 0.10, 0.20, 0.30
Filesystem      Size  Used Avail Use% Mounted on
/dev/sda1        50G   ${Math.round(pct / 2)}G   ${50 - Math.round(pct / 2)}G  ${pct}% /
tmpfs           2.0G     0  2.0G   0% /dev/shm
/dev/sdb1       100G   10G   90G  10% /data
`;
    let pct = 95;
    const sent: { path: string; body: any }[] = [];
    const api = enginePython(sent, () => ({ stdout: df(pct), stderr: '', exitCode: 0, durationMs: 30, timedOut: false, truncated: false }));
    const r = await runWorkflow(tpl('ssh-health'), { host: testHost({ api }), inputs: { host: 'web1', user: 'ops' } });
    expect(r.status, failText(r)).toBe('done');
    expect(sent[0].body).toMatchObject({ host: 'web1', user: 'ops', auth: 'agent', command: 'uptime && df -hP' });
    expect(r.outputs.alert_out).toBe('ALERT: / on web1 is 95% full (2G free). 10:01:02 up 12 days,  3:04,  1 user,  load average: 0.10, 0.20, 0.30');
    expect(r.outputs.ok_out).toBeUndefined();
    pct = 40;
    const r2 = await runWorkflow(tpl('ssh-health'), { host: testHost({ api }), inputs: { host: 'web1' } });
    expect(r2.outputs.ok_out).toBe('OK: every disk on web1 is below 90% (fullest: / at 40%).');
    expect(r2.outputs.alert_out).toBeUndefined();
  });
});
