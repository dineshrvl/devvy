import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundleScript, referencesOf } from '../src/core/script/bundle';
import { PlanStats } from '../src/core/run/planStats';
import { evaluateThresholds, thresholdsFromOptions } from '../src/core/run/thresholds';
import { nodeK6Args } from '../src/core/distributed/remote';

describe('script bundles', () => {
  it('finds local imports, open() files and __ENV names, ignoring comments and remote modules', () => {
    const r = referencesOf(`import http from 'k6/http';
import { login } from './lib/auth.js';
// import x from './old.js'
import { b } from "https://jslib.k6.io/x.js";
const users = open('../data/users.csv');
const f = open(name);
const host = __ENV.BASE_URL || __ENV['TOKEN'];`);
    expect(r.modules).toEqual(['./lib/auth.js']);
    expect(r.opens).toEqual(['../data/users.csv']);
    expect(r.dynamic).toEqual(['open(name)']);
    expect(r.envNames.sort()).toEqual(['BASE_URL', 'TOKEN']);
  });

  it('keeps the layout relative to a common root', () => {
    const d = mkdtempSync(join(tmpdir(), 'bundle-'));
    mkdirSync(join(d, 'tests', 'lib'), { recursive: true });
    mkdirSync(join(d, 'data'));
    writeFileSync(join(d, 'tests', 'main.js'), `import { a } from './lib/a.js';\nexport default () => a();`);
    writeFileSync(join(d, 'tests', 'lib', 'a.js'), `const rows = open('../../data/rows.csv');\nimport './missing.js';\nexport const a = () => rows;`);
    writeFileSync(join(d, 'data', 'rows.csv'), 'id\n1\n');
    const b = bundleScript(join(d, 'tests', 'main.js'));
    expect(b.entry).toBe('tests/main.js');
    expect(b.files.map((f) => f.name).sort()).toEqual(['data/rows.csv', 'tests/lib/a.js', 'tests/main.js']);
    expect(b.missing[0]).toContain('missing.js');
  });
});

const pt = (metric: string, value: number, tags: Record<string, string>, sec = 0) => JSON.stringify({ type: 'Point', metric, data: { time: new Date(1_700_000_000_000 + sec * 1000).toISOString(), value, tags } });

describe('live statistics of plain k6 scripts', () => {
  it('counts requests in the totals, and groups, step timings and web vitals as their own rows', () => {
    const s = new PlanStats('k6');
    const lines = [
      JSON.stringify({ type: 'Metric', metric: 'login_to_dashboard', data: { type: 'trend', contains: 'time' } }),
      pt('vus', 5, {}),
      pt('http_req_duration', 120, { name: 'GET /users', status: '200', expected_response: 'true' }),
      pt('http_req_duration', 80, { name: 'GET /users', status: '500', expected_response: 'false' }, 1),
      pt('group_duration', 900, { group: '::login' }, 1),
      pt('login_to_dashboard', 1500, {}, 1),
      pt('browser_web_vital_lcp', 2100, { url: 'https://app.test/', rating: 'good' }, 1),
      pt('checks', 1, { check: 'ok' }), pt('checks', 0, { check: 'ok' }), pt('checks', 1, { check: 'ok' }),
      pt('grpc_req_duration', 4, { group: '', status: '0' }), // k6's reflection call on connect: not a request
    ];
    s.push(lines.join('\n') + '\n');
    const t = s.tick();
    expect(t.total.count).toBe(2);
    expect(t.total.errors).toBe(1);
    const labels = Object.fromEntries(t.rows.map((r) => [r.label, r.kind]));
    expect(labels).toMatchObject({ 'GET /users': 'http', 'group ::login': 'group', login_to_dashboard: 'step', 'LCP https://app.test/': 'vital' });
    expect(t.checks).toEqual({ passes: 2, fails: 1 });
    const th = evaluateThresholds(s, thresholdsFromOptions({ http_req_failed: ['rate<0.1'], login_to_dashboard: ['p(95)<2000'], checks: [{ threshold: 'rate>0.5' }], 'group_duration{group:::login}': ['avg<1000'] }));
    expect(th.map((x) => x.ok)).toEqual([false, true, true, true]);
  });

  it('plan mode ignores built-in metrics', () => {
    const s = new PlanStats();
    s.push(pt('http_req_duration', 120, { name: 'x' }) + '\n');
    expect(s.tick().total.count).toBe(0);
  });
});

describe('node arguments', () => {
  it('passes allowed extra outputs and refuses others', () => {
    const base = { runId: 'run-1234', script: 'tests/main.js', segment: '0:3/5', sequence: '0,3/5,1', nodeIndex: 0, nodeCount: 2, apiPort: 30000 };
    expect(nodeK6Args({ ...base, outputs: ['influxdb=http://metrics:8086/k6'] })).toEqual(expect.arrayContaining(['--out', 'influxdb=http://metrics:8086/k6', 'tests/main.js']));
    expect(() => nodeK6Args({ ...base, outputs: ['influxdb=$(reboot)'] })).toThrow();
  });
});
