/**
 * The temporal step for real k6 against a stand-in Temporal frontend (test/helpers/fakeTemporal.ts: the
 * calls Dmeter uses, with server reflection; not Temporal itself). Needs k6: DEVVY_K6_BIN, or the pinned
 * k6 in the test cache (downloaded by the real-k6 and distributed tests).
 */
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installedPath } from '../src/core/k6/k6bin';
import { runPlanLocally } from '../src/core/run/planRun';
import { PlanStats } from '../src/core/run/planStats';
import { RunSession } from '../src/core/run/session';
import { runDistributed } from '../src/core/distributed/distRun';
import { inspectScript, prepareScript } from '../src/core/script/scriptRun';
import { journeyScript } from '../src/core/suite/compile';
import { runSuite } from '../src/core/suite/engine';
import { loadQpt } from '../src/core/suite/qpt';
import { startFakeTemporal } from './helpers/fakeTemporal';

const FIX = join(__dirname, 'fixtures', 'temporal');
const BIN = process.env.DEVVY_K6_BIN ?? installedPath(join(tmpdir(), 'devvy-k6-cache'));

describe('temporal steps', () => {
  it('reads the step and writes a start, a long poll and the history into the journey', () => {
    const s = loadQpt('steps:\n  - temporal: temporal.internal:7233\n    workflow: OrderWorkflow\n    task_queue: orders\n    input: {"order": 7}\n    users: 3\n', '/tmp/t.suite.yml');
    const st = s.workflows[0].steps[0];
    expect(st).toMatchObject({ name: 'OrderWorkflow', action: 'temporal', threads: 3, temporal: { address: 'temporal.internal:7233', namespace: 'default', workflow: 'OrderWorkflow', taskQueue: 'orders', input: { order: 7 }, waitForResult: true, details: true } });
    const js = journeyScript(s.workflows[0], s.workflows[0].steps, new Map([[st, 3]]), 1);
    expect(js).toContain("import grpc from 'k6/net/grpc'");
    expect(js).toContain("'StartWorkflowExecution'");
    expect(js).toContain("history_event_filter_type: 'HISTORY_EVENT_FILTER_TYPE_CLOSE_EVENT'");
    expect(js).toContain("metadata: { encoding: encoding.b64encode('json/plain') }");
    expect(() => loadQpt('steps:\n  - temporal: nope\n    workflow: W\n    task_queue: q\n', '/tmp/t.suite.yml')).toThrow(/host:port/);
    expect(() => loadQpt('steps:\n  - temporal: h:7233\n    task_queue: q\n', '/tmp/t.suite.yml')).toThrow(/workflow/);
  });

  describe.skipIf(!existsSync(BIN))('with k6 against a stand-in frontend', () => {
    let fake: Awaited<ReturnType<typeof startFakeTemporal>>;
    beforeAll(async () => { fake = await startFakeTemporal({ workerDelayMs: 40, runMs: 20 }); });
    afterAll(() => fake?.close());

    it('fails the step, not the run, when the cluster cannot be read (no reflection, no protos)', async () => {
      const suite = loadQpt(`steps:\n  - temporal: ${fake.address}\n    workflow: Echo\n    task_queue: q\n`, '/tmp/t.suite.yml');
      const s = new RunSession('t-0', suite.name, 'local', 0, mkdtempSync(join(tmpdir(), 'temporal-')));
      s.stats = new PlanStats('k6');
      await runSuite(s, suite, { k6Bin: async () => BIN, runLocal: runPlanLocally, runDistributed, prepareScript, inspectScript, nodes: [] });
      const t = s.tick();
      expect(t.state).toBe('failed');
      expect(t.stats.rows.find((r) => r.label === 'step: Echo')).toMatchObject({ errors: 1 });
    }, 60_000);

    it('times start, end to end and schedule-to-start; counts failed workflows; long polls are not requests', async () => {
      const yml = `name: Temporal load
users: 3
repeat: 4
steps:
  - temporal: ${fake.address}
    workflow: Echo
    task_queue: echo-q
    namespace: perf
    protos: ${FIX}
    proto_file: service.proto
  - temporal: ${fake.address}
    workflow: Flaky
    task_queue: flaky-q
    namespace: perf
    protos: ${FIX}
    proto_file: service.proto
`;
      const suite = loadQpt(yml, '/tmp/temporal.suite.yml');
      const s = new RunSession('t-1', suite.name, 'local', 0, mkdtempSync(join(tmpdir(), 'temporal-')));
      s.stats = new PlanStats('k6');
      await runSuite(s, suite, { k6Bin: async () => BIN, runLocal: runPlanLocally, runDistributed, prepareScript, inspectScript, nodes: [] });
      const t = s.tick();
      if (process.env.DEBUG_T) console.log(t.state, t.message, t.log.join('\n'), JSON.stringify(t.stats.rows.map((r) => r.label)));
      // No pass/fail criteria and a step failed: the suite fails, naming it.
      expect(t.state).toBe('failed');
      expect(t.message).toMatch(/steps failed: Flaky \(4 of 12\)/);
      const row = (l: string) => t.stats.rows.find((r) => r.label === l);
      expect(fake.starts.length).toBe(24);
      expect(fake.starts.every((x) => x.namespace === 'perf')).toBe(true);
      expect(row('step: Echo · start')).toMatchObject({ count: 12, errors: 0 });
      expect(row('step: Echo · end to end')).toMatchObject({ count: 12, errors: 0 });
      expect(row('step: Echo · end to end')!.avg).toBeGreaterThan(90);
      expect(row('step: Echo · workflow task schedule-to-start')!.avg).toBeGreaterThanOrEqual(35);
      expect(row('step: Echo · activity task schedule-to-start')!.count).toBe(12);
      expect(row('step: Flaky · end to end')).toMatchObject({ count: 12, errors: 4 });
      expect(row('step: Flaky')!.errors).toBe(4);
      // Requests: the starts only (the long polls and history reads are not requests).
      expect(t.stats.total.count).toBe(24);
      expect(row('Echo · start')).toMatchObject({ count: 12, kind: 'grpc' });
      expect(row('Echo · wait')).toBeUndefined();
    }, 120_000);
  });
});
