import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadQpt, inlineTags, SuiteError } from '../src/core/suite/qpt';
import { apportion, placeStep, segmentsOf } from '../src/core/suite/engine';
import { journeyScript } from '../src/core/suite/compile';
import { phasesOf } from '../src/core/suite/model';
import type { NodeConfig } from '../src/core/distributed/nodes';

const node = (id: string, labels: string[] = []): NodeConfig => ({ id, name: id, host: '10.0.0.1', port: 22, user: 'u', auth: 'agent', labels });

describe('QPT YAML', () => {
  it('runs k6_tests without tool:, reads weighted agents, tags from the workflow line only, groups', () => {
    const y = `test_info: { test_suite_name: S }
k6_tests:
  api: { scenarios: [ { name: users, url: "http://h/users" } ] }
workflows:
  # just a comment: not tags
  eu_load: # Sanity, load
    group: p1
    concurrency: 5
    steps:
      - { name: a, action: api_call, url: "http://h/a", agent: { us-east: { weight: 60 }, eu-west: { weight: 40, concurrency: 3 } } }
      - { name: b, action: api_call, url: "http://h/b", group: g, threads: 2, iteration_config: { delay_between: 0.5 } }
      - { name: c, action: api_call, url: "http://h/c", group: g, priority: high }
  us_load:
    group: p1
    steps: [ { name: d, action: api_call, url: "http://h/d" } ]
`;
    const s = loadQpt(y, '/tmp/s.yml');
    expect(s.workflows.map((w) => w.key)).toEqual(['api', 'eu_load', 'us_load']);
    expect(s.workflows[0].steps[0]).toMatchObject({ action: 'k6_test', k6Options: { vus: 10, duration: '30s' } });
    expect(s.thresholds).toEqual([{ metric: 'http_req_duration', expr: 'p(95)<500' }, { metric: 'http_req_failed', expr: 'rate<0.01' }]);
    const eu = s.workflows[1];
    expect(eu.tags).toEqual(['sanity', 'load']);
    expect(eu.steps[0]).toMatchObject({ threads: 5, agents: { 'us-east': { weight: 60 }, 'eu-west': { weight: 40, concurrency: 3 } } });
    expect(eu.steps[1]).toMatchObject({ threads: 2, thinkTime: 0.5, group: 'g' });
    expect(phasesOf(s).map((p) => p.workflows.map((w) => w.key))).toEqual([['api'], ['eu_load', 'us_load']]);
    expect(phasesOf(s, { tags: ['load'] }).length).toBe(1);
    expect(s.notes.join(' ')).toContain('priority');
  });

  it('finds Python steps by convention, refuses steps with nothing to run and missing files', () => {
    const d = mkdtempSync(join(tmpdir(), 'qpt-'));
    mkdirSync(join(d, 'agent_scripts'));
    writeFileSync(join(d, 'performance_scripts.py'), 'def warm(context):\n    return {}\n');
    writeFileSync(join(d, 'agent_scripts', 'tidy.py'), 'result = {}\n');
    const s = loadQpt('workflows:\n  w:\n    steps:\n      - name: warm\n      - name: tidy\n', join(d, 's.yml'));
    expect(s.workflows[0].steps.map((x) => [x.action, x.func ?? null])).toEqual([['python', 'warm'], ['python', null]]);
    expect(() => loadQpt('workflows:\n  w:\n    steps:\n      - name: nope\n', join(d, 's.yml'))).toThrow(SuiteError);
    expect(() => loadQpt('workflows:\n  w:\n    steps:\n      - { name: k, k6_script_file: missing.js }\n', join(d, 's.yml'))).toThrow(/not found/);
  });

  it('reads every temporal section, parallel activities as a group, retries', () => {
    const y = 'temporal:\n  workflows:\n    a:\n      activities:\n        - { name: x, code: "result = {}" }\n' +
      'temporal:\n  workflows:\n    b:\n      activities:\n        - { name: y, code: "result = {}", parallel: true, retry_policy: { max_attempts: 3 } }\n        - { name: z, code: "result = {}", parallel: true }\n';
    const s = loadQpt(y, '/tmp/t.yml');
    expect(s.workflows.map((w) => w.key)).toEqual(['a', 'b']);
    expect(s.workflows[1].steps.map((x) => [x.group, x.retries])).toEqual([['p1', 3], ['p1', undefined]]);
  });

  it('inline tags', () => { expect(inlineTags('workflows:\n  a: # x, y\n    steps: []\n  b:\n', ['a', 'b'])).toEqual({ a: ['x', 'y'] }); });
});

describe('placing load', () => {
  it('splits threads exactly by weight; concurrency sets an agent directly; labels spread over their nodes', () => {
    expect(apportion(10, [60, 40])).toEqual([6, 4]);
    expect(apportion(7, [1, 1, 1])).toEqual([3, 2, 2]);
    expect(apportion(3, [])).toEqual([]);
    const nodes = [node('a', ['eu']), node('b', ['eu']), node('c')];
    const s = loadQpt('workflows:\n  w:\n    steps:\n      - { name: s, action: api_call, url: "http://h", threads: 10, agent: { eu: { weight: 1 }, c: { concurrency: 4 } } }\n', '/tmp/x.yml').workflows[0].steps[0];
    expect([...placeStep(s, { nodes }).values()].map((p) => [(p.target as NodeConfig).id, p.threads])).toEqual([['a', 5], ['b', 5], ['c', 4]]);
    expect(() => placeStep({ ...s, agents: { nowhere: { weight: 1 } } }, { nodes })).toThrow(/nowhere/);
  });

  it('journeys: adjacent HTTP and browser steps together, other tools on their own', () => {
    const s = loadQpt('workflows:\n  w:\n    steps:\n      - { name: a, action: api_call, url: "http://h/a", threads: 3 }\n      - { name: b, action: browser, url: "http://h/" }\n      - { name: p, code: "result = {}" }\n      - { name: c, action: api_call, url: "http://h/c" }\n', '/tmp/x.yml').workflows[0];
    expect(segmentsOf(s).map((g) => (g.kind === 'journey' ? g.steps.map((x) => x.name).join('+') : g.step.name))).toEqual(['a+b', 'p', 'c']);
    const js = journeyScript(s, s.steps.slice(0, 2), new Map([[s.steps[0], 3], [s.steps[1], 1]]), 4);
    expect(js).toContain("vus: 3, iterations: 4");
    expect(js).toContain("import { browser } from 'k6/browser'");
    expect(js).toContain('if (__VU <= 3)');
    expect(js).toContain("STEP.add(Date.now() - t0, { step: \"a\", ok: String(!bad) })");
  });
});

describe('the short form', () => {
  it('reads request lines, users / repeat / on, parallel blocks and run: files', () => {
    const d = mkdtempSync(join(tmpdir(), 'short-'));
    writeFileSync(join(d, 'checkout.k6.js'), "import http from 'k6/http';\nexport default () => http.get('http://h/');\n");
    writeFileSync(join(d, 'plan.jmx'), '<jmeterTestPlan/>');
    const y = `name: Shop
users: 4
repeat: 3
on: us-east=60, eu-west=40
steps:
  - POST https://h/login {"user": "ann", "pw": "x"}   # body as written
  - GET https://h/cart?id=7
  - parallel:
      - GET https://h/products
      - request: GET https://h/recs
        users: 2
        on: eu-west
  - run: checkout.k6.js
  - run: plan.jmx
`;
    const s = loadQpt(y, join(d, 'shop.suite.yml'));
    expect(s.name).toBe('Shop');
    const w = s.workflows[0];
    expect(w.iterations).toBe(3);
    expect(w.steps.map((x) => [x.name, x.action, x.threads, x.group ?? null])).toEqual([
      ['POST /login', 'api_call', 4, null], ['GET /cart?…', 'api_call', 4, null],
      ['GET /products', 'api_call', 4, 'parallel-1'], ['GET /recs', 'api_call', 2, 'parallel-1'],
      ['checkout.k6.js', 'k6_script', 4, null], ['plan.jmx', 'jmeter_test', 4, null],
    ]);
    expect(w.steps[0].calls[0]).toMatchObject({ method: 'POST', url: 'https://h/login', body: { user: 'ann', pw: 'x' } });
    expect(w.steps[0].agents).toEqual({ 'us-east': { weight: 60 }, 'eu-west': { weight: 40 } });
    expect(w.steps[3].agents).toEqual({ 'eu-west': { weight: 1 } });
  });

  it('explains bad lines', () => {
    expect(() => loadQpt('steps:\n  - FETCH https://h/\n', '/tmp/a.suite.yml')).toThrow(/GET https/);
    expect(() => loadQpt('steps:\n  - run: notes.txt\n', '/tmp/a.suite.yml')).toThrow(/\.js \(k6\)/);
  });
});
