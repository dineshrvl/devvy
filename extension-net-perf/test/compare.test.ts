import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareRow, compareTicks, defaultBaseline, listHistory } from '../src/core/run/compare';
import { insightsOf } from '../src/core/run/insights';
import { runReportHtml } from '../src/core/run/runReport';
import { PlanStats } from '../src/core/run/planStats';
import type { SessionTick } from '../src/core/run/session';

const pt = (metric: string, value: number, tags: Record<string, string>, sec = 0) => JSON.stringify({ type: 'Point', metric, data: { time: new Date(1_700_000_000_000 + sec * 1000).toISOString(), value, tags } });
function tickOf(login: number, cart: number, cartErr = 0, name = 'Shop', startedAt = '2026-12-01T10:00:00.000Z'): SessionTick {
  const s = new PlanStats('k6');
  const lines = [JSON.stringify({ type: 'Metric', metric: 'step', data: { type: 'trend' } })];
  for (let i = 0; i < 40; i++) {
    lines.push(pt('http_req_duration', login, { name: 'POST /login', status: '200', expected_response: 'true' }, i % 10));
    lines.push(pt('http_req_duration', cart, { name: 'GET /cart', status: i < cartErr ? '500' : '200', expected_response: i < cartErr ? 'false' : 'true' }, i % 10));
    lines.push(pt('step', login + 1, { step: 'POST /login', ok: 'true' }, i % 10));
  }
  s.push(lines.join('\n') + '\n');
  return { id: `r-${startedAt}`, name, state: 'passed', startedAt, mode: 'local', stats: s.tick(), samples: [], samplesTotal: 0, log: [], thresholds: [] } as SessionTick;
}

describe('comparing runs', () => {
  it('counts a change only when it is relative and absolute', () => {
    const r = (p95: number, errPct = 0) => ({ label: 'x', kind: 'http', count: 10, errors: 0, errPct, avg: p95, min: 0, max: p95, med: p95, p90: p95, p95, p99: p95, std: 0, rps: 1, recvKBs: 0, sentKBs: 0, avgBytes: 0 });
    expect(compareRow('x', 'http', r(2), r(1)).verdict).toBe('same');      // +100 % but 1 ms
    expect(compareRow('x', 'http', r(130), r(100)).verdict).toBe('slower');
    expect(compareRow('x', 'http', r(80), r(100)).verdict).toBe('faster');
    expect(compareRow('x', 'http', r(100, 5), r(100, 0)).verdict).toBe('more errors');
    expect(compareRow('x', 'http', r(100), undefined).verdict).toBe('new');
  });

  it('compares every row, finds the default baseline on disk, explains it and reports it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hist-'));
    const save = (t: SessionTick, file: string) => { const d = join(dir, t.id); mkdirSync(d); writeFileSync(join(d, 'summary.json'), JSON.stringify(t)); writeFileSync(join(d, 'meta.json'), JSON.stringify({ kind: 'suite', file })); };
    save(tickOf(50, 20, 0, 'Shop', '2026-12-01T10:00:00.000Z'), '/w/shop.suite.yml');
    save(tickOf(50, 20, 0, 'Other', '2026-12-01T11:00:00.000Z'), '/w/other.suite.yml');
    const cur = tickOf(90, 20, 4, 'Shop', '2026-12-02T10:00:00.000Z');
    const h = listHistory(dir);
    expect(h.map((x) => x.name)).toEqual(['Other', 'Shop']);
    const base = defaultBaseline(h, { id: cur.id, name: 'Shop', startedAt: cur.startedAt, file: '/w/shop.suite.yml' });
    expect(base?.name).toBe('Shop');
    const c = compareTicks(cur.stats, JSON.parse(JSON.stringify(tickOf(50, 20))).stats, { id: base!.id, name: base!.name, startedAt: base!.startedAt });
    expect(Object.fromEntries(c.rows.map((r) => [r.label, r.verdict]))).toEqual({ 'POST /login': 'slower', 'GET /cart': 'more errors', 'step: POST /login': 'slower' });
    const ins = insightsOf(cur, c);
    expect(ins.map((i) => i.level)).toContain('bad');
    expect(ins.find((i) => i.title.includes('slower or failing more'))?.detail).toMatch(/^POST \/login: p95 51 ms → 91 ms/);
    expect(ins.some((i) => i.title.startsWith('Slowest step: POST /login'))).toBe(true);
    const html = runReportHtml(cur, { insights: ins, comparison: c });
    expect(html).toContain('Compared with an earlier run');
    expect(html).toContain('more errors');
    expect(html).not.toMatch(/<script/i);
  });
});
