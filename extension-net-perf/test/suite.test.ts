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
