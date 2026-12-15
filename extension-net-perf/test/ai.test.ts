import { describe, expect, it } from 'vitest';
import { runDigest, writeSuite, explainRun, SUITE_SYSTEM, type AiProvider } from '../src/core/ai/ai';
import { PlanStats } from '../src/core/run/planStats';
import type { SessionTick } from '../src/core/run/session';

const fake = (replies: string[]): AiProvider & { calls: { system: string; user: string }[] } => {
  const calls: { system: string; user: string }[] = [];
  return { name: 'fake', calls, complete: async (system, user) => { calls.push({ system, user }); return replies.shift() ?? ''; } };
};

describe('AI authoring', () => {
  it('returns a suite the reader accepts', async () => {
    const ai = fake(['Here:\n```yaml\nname: Shop\nusers: 5\nsteps:\n  - GET https://shop.test/\n```\n']);
    const r = await writeSuite(ai, 'test the shop home page');
    expect(r.yaml).toContain('GET https://shop.test/');
    expect(ai.calls[0].system).toBe(SUITE_SYSTEM);
  });

  it('asks once more with the reader error, then gives up with a clear message', async () => {
    const ai = fake(['```yaml\nsteps:\n  - FETCH https://x/\n```', '```yaml\nsteps:\n  - GET https://x/\n```']);
    expect((await writeSuite(ai, 'x')).yaml).toContain('GET https://x/');
    expect(ai.calls[1].user).toMatch(/could not read it: .*GET https/);
    const bad = fake(['```yaml\nnope: 1\n```', '```yaml\nnope: 2\n```']);
    await expect(writeSuite(bad, 'x')).rejects.toThrow(/problem/);
  });
});

describe('AI explanations', () => {
  it('sends aggregate numbers only', async () => {
    const s = new PlanStats('k6');
    s.push(JSON.stringify({ type: 'Point', metric: 'http_req_duration', data: { time: new Date().toISOString(), value: 120, tags: { name: 'POST /login', status: '200', expected_response: 'true', url: 'https://shop.test/login?token=SECRET' } } }) + '\n');
    const t = { id: 'r1', name: 'Shop', state: 'passed', startedAt: new Date().toISOString(), mode: 'local', stats: s.tick(), samples: [], samplesTotal: 0, log: ['token=SECRET in a log line'], thresholds: [] } as SessionTick;
    const d = runDigest(t, [{ level: 'info', title: 'Slowest request: POST /login', detail: 'p95 120 ms' }]);
    expect(d).toContain('POST /login');
    expect(d).not.toContain('SECRET');
    const ai = fake(['**Passed.** Login is fine.']);
    expect(await explainRun(ai, t, [])).toContain('Passed');
  });
});
