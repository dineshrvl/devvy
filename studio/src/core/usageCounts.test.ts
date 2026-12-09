import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  afterAsk, afterSend, clearCounts, cleanVersion, noteUse, osFamily, pendingBatch, shouldAsk, shouldSend, todaysCounts, type UsageState,
} from './usageCounts';

const at = (iso: string) => new Date(iso);
const meta = { product: 'desktop' as const, version: '2.3.1', os: 'linux' as const };

describe('usage counts: asking', () => {
  it('counts distinct local days of use, without counting tools while off', () => {
    let s: UsageState = {};
    s = noteUse(s, 'json-formatter', { enabled: false, now: at('2026-12-01T10:00:00') });
    expect(noteUse(s, 'json-formatter', { enabled: false, now: at('2026-12-01T11:00:00') })).toBe(s);
    s = noteUse(s, 'pdf-merge', { enabled: false, now: at('2026-12-02T10:00:00') });
    expect(s.usedDays).toEqual(['2026-12-01', '2026-12-02']);
    expect(s.days).toBeUndefined();
  });
  it('asks only after 3 days of use, never when off-limits, never twice', () => {
    const s: UsageState = { usedDays: ['2026-12-01', '2026-12-02'] };
    expect(shouldAsk(s, { enabled: false, allowed: true })).toBe(false);
    const three = { usedDays: [...s.usedDays!, '2026-12-03'] };
    expect(shouldAsk(three, { enabled: false, allowed: true })).toBe(true);
    expect(shouldAsk(three, { enabled: false, allowed: false })).toBe(false); // VS Code telemetry off, DNT, GPC
    expect(shouldAsk(three, { enabled: true, allowed: true })).toBe(false);
    expect(shouldAsk(afterAsk(three), { enabled: false, allowed: true })).toBe(false);
  });
});

describe('usage counts: what is kept and sent', () => {
  it('counts per UTC day and built-in tool id only', () => {
    let s: UsageState = {};
    for (let i = 0; i < 3; i++) s = noteUse(s, 'json-formatter', { enabled: true, now: at('2026-12-01T10:00:00Z') });
    s = noteUse(s, 'my-abc123 secret name', { enabled: true, now: at('2026-12-01T10:00:00Z') });
    s = noteUse(s, 'C:/Users/x.pdf', { enabled: true, now: at('2026-12-01T10:00:00Z') });
    expect(s.days).toEqual({ '2026-12-01': { 'json-formatter': 3 } });
  });
  it('sends only days that ended, at most once a day, and drops them after', () => {
    let s: UsageState = {};
    s = noteUse(s, 'json-formatter', { enabled: true, now: at('2026-12-01T10:00:00Z') });
    s = noteUse(s, 'pdf-merge', { enabled: true, now: at('2026-12-02T10:00:00Z') });
    const now = at('2026-12-02T12:00:00Z');
    expect(pendingBatch(s, meta, now)).toEqual({ v: 1, product: 'desktop', version: '2.3.1', os: 'linux', counts: { '2026-12-01': { 'json-formatter': 1 } } });
    expect(todaysCounts(s, now)).toEqual({ 'pdf-merge': 1 });
    expect(shouldSend(s, { enabled: true, allowed: true }, now)).toBe(true);
    expect(shouldSend(s, { enabled: true, allowed: false }, now)).toBe(false);
    expect(shouldSend(s, { enabled: false, allowed: true }, now)).toBe(false);
    const sent = afterSend(s, now);
    expect(sent.days).toEqual({ '2026-12-02': { 'pdf-merge': 1 } });
    expect(shouldSend(sent, { enabled: true, allowed: true }, now)).toBe(false);
    expect(pendingBatch(sent, meta, now)).toBeNull();
  });
  it('keeps no growing queue: only the last few days', () => {
    let s: UsageState = {};
    for (let d = 1; d <= 9; d++) s = noteUse(s, 'json-formatter', { enabled: true, now: at(`2026-12-0${d}T10:00:00Z`) });
    expect(Object.keys(s.days!)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09']);
  });
  it('caps tools per day and per batch', () => {
    let s: UsageState = {};
    for (let i = 0; i < 130; i++) s = noteUse(s, `tool-${i}`, { enabled: true, now: at('2026-12-01T10:00:00Z') });
    expect(Object.keys(s.days!['2026-12-01'])).toHaveLength(100);
  });
  it('turning counts off forgets them', () => {
    const s = noteUse({}, 'json-formatter', { enabled: true, now: at('2026-12-01T10:00:00Z') });
    expect(clearCounts(s).days).toBeUndefined();
  });
  it('OS family and version only', () => {
    expect(osFamily('win32')).toBe('windows');
    expect(osFamily('darwin')).toBe('macos');
    expect(osFamily('MacIntel')).toBe('macos');
    expect(osFamily('Linux x86_64')).toBe('linux');
    expect(osFamily('freebsd')).toBe('other');
    expect(cleanVersion('2.3.1')).toBe('2.3.1');
    expect(cleanVersion('dev build on asha-laptop')).toBe('0.0.0');
  });
  it('is the same file as the extension\'s copy', () => {
    const here = readFileSync(resolve(__dirname, 'usageCounts.ts'), 'utf8');
    const there = readFileSync(resolve(__dirname, '../../../extension/src/usageCounts.ts'), 'utf8');
    expect(there).toBe(here);
  });
});
