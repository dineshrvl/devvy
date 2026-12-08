/** Exported schedules: interval to cron must be exact, and the GitHub Actions file must be valid YAML. */
import { describe, expect, it } from 'vitest';
import * as yaml from 'js-yaml';
import { crontabLine, githubActions, intervalCron } from './schedules';

/** The minutes of a day (0..1439) that the given `m h * * *` expressions fire on. */
function firesAt(exprs: string[]): number[] {
  const field = (f: string, size: number): number[] => {
    if (f === '*') return [...Array(size).keys()];
    const step = /^\*\/(\d+)$/.exec(f);
    if (step) return [...Array(size).keys()].filter((v) => v % Number(step[1]) === 0);
    return f.split(',').map(Number);
  };
  const out = new Set<number>();
  for (const e of exprs) {
    const [m, h, dom, mon, dow] = e.split(' ');
    expect([dom, mon, dow]).toEqual(['*', '*', '*']);
    for (const hh of field(h, 24)) for (const mm of field(m, 60)) out.add(hh * 60 + mm);
  }
  return [...out].sort((a, b) => a - b);
}

describe('interval to cron', () => {
  it('is exact for every interval that divides a day', () => {
    for (let n = 1; n <= 1440; n++) {
      const c = intervalCron(n);
      if (1440 % n) { expect('error' in c, `${n}`).toBe(true); continue; }
      if (!('expressions' in c)) throw new Error(`no cron for ${n}`);
      const want = [...Array(1440 / n).keys()].map((i) => i * n);
      expect(firesAt(c.expressions), `${n}`).toEqual(want);
    }
  });
  it('uses the short forms where they fit', () => {
    expect(intervalCron(15)).toEqual({ expressions: ['*/15 * * * *'] });
    expect(intervalCron(60)).toEqual({ expressions: ['0 * * * *'] });
    expect(intervalCron(120)).toEqual({ expressions: ['0 */2 * * *'] });
    expect(intervalCron(1440)).toEqual({ expressions: ['0 0 * * *'] });
    expect(intervalCron(90)).toEqual({ expressions: ['0 */3 * * *', '30 1,4,7,10,13,16,19,22 * * *'] });
    expect(intervalCron(45)).toMatchObject({ expressions: expect.arrayContaining(['0,45 */3 * * *']) });
  });
  it('refuses intervals cron cannot repeat, with a reason', () => {
    expect(intervalCron(7)).toMatchObject({ error: expect.stringMatching(/cannot be written as cron exactly/) });
    expect(intervalCron(100)).toMatchObject({ error: expect.stringMatching(/divides a day/) });
    expect(crontabLine({ kind: 'minutes', every: 7 }, 'a.json')).toMatch(/^# Every 7 minutes cannot/);
  });
  it('writes one crontab line per expression', () => {
    const lines = crontabLine({ kind: 'minutes', every: 90 }, 'a.json').split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^0 \*\/3 \* \* \* node /);
  });
});

describe('GitHub Actions export', () => {
  const vars = [{ key: 'BASE', value: 'https://x: "quoted"' }, { key: 'HIDDEN', value: 'v', secret: true }];
  it('is valid YAML with the variables and secrets under the step env', () => {
    const doc = yaml.load(githubActions({ name: 'Weather', simple: { kind: 'minutes', every: 90 }, file: 'w.devvy-workflow.json', vars, secrets: ['TOKEN'] })) as any;
    expect(doc.on.schedule).toEqual([{ cron: '0 */3 * * *' }, { cron: '30 1,4,7,10,13,16,19,22 * * *' }]);
    const step = doc.jobs.run.steps.find((s: any) => s.run?.includes('runner.mjs'));
    expect(step.env).toEqual({ DEVVY_VAR_BASE: 'https://x: "quoted"', DEVVY_SECRET_TOKEN: '${{ secrets.TOKEN }}' });
    expect(doc.jobs.run.steps.at(-1)).toMatchObject({ uses: 'actions/upload-artifact@v4', if: 'always()' });
  });
  it('is valid YAML without variables, and for webhooks', () => {
    const doc = yaml.load(githubActions({ name: 'W', simple: { kind: 'daily', time: '06:15' }, file: 'w.json', vars: [], secrets: [] })) as any;
    expect(doc.on.schedule).toEqual([{ cron: '15 6 * * *' }]);
    const hook = yaml.load(githubActions({ name: 'W', simple: { kind: 'webhook' }, file: 'w.json', vars: [], secrets: [] })) as any;
    expect(hook.on.repository_dispatch).toEqual({ types: ['devvy-run'] });
  });
  it('says so instead of scheduling an interval GitHub cannot run exactly', () => {
    for (const every of [7, 2]) {
      const text = githubActions({ name: 'W', simple: { kind: 'minutes', every }, file: 'w.json', vars: [], secrets: [] });
      expect(text).toMatch(/# NOT SCHEDULED: /);
      const doc = yaml.load(text) as any;
      expect(doc.on).toEqual({ workflow_dispatch: null });
    }
  });
});
