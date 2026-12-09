import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const h = vi.hoisted(() => ({
  telemetry: true,
  level: 'all',
  settings: {} as Record<string, unknown>,
  answer: undefined as string | undefined,
  asked: 0,
}));
vi.mock('vscode', () => ({
  env: { get isTelemetryEnabled() { return h.telemetry; }, onDidChangeTelemetryEnabled: () => ({ dispose() {} }) },
  workspace: {
    getConfiguration: (section: string) => ({
      get: (k: string, d?: unknown) => (section === 'telemetry' && k === 'telemetryLevel' ? h.level : (h.settings[`${section}.${k}`] ?? d)),
      update: async (k: string, v: unknown) => { h.settings[`${section}.${k}`] = v; },
    }),
    onDidChangeConfiguration: () => ({ dispose() {} }),
  },
  window: { showInformationMessage: async () => { h.asked++; return h.answer; } },
  ConfigurationTarget: { Global: 1 },
  commands: { executeCommand: async () => undefined },
}));

import { UsageCounts, telemetryAllowed } from '../../src/usage';
import { initSafeSettings } from '../../src/safeSettings';

function memento() {
  const m = new Map<string, unknown>();
  return { get: (k: string) => m.get(k), update: async (k: string, v: unknown) => { m.set(k, v); }, keys: () => [...m.keys()] };
}

function make(post = vi.fn(async () => ({ ok: true }))) {
  const globalState = memento();
  initSafeSettings(globalState as never);
  const u = new UsageCounts({ globalState, extension: { packageJSON: { version: '2.3.1' } } } as never, post as never);
  return { u, post, globalState };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => { h.telemetry = true; h.level = 'all'; h.settings = {}; h.answer = undefined; h.asked = 0; });

describe('usage counts in VS Code', () => {
  it('is off by default and counts nothing', () => {
    const { u } = make();
    expect(u.enabled()).toBe(false);
    u.noteUse('json-formatter');
    expect(u.preview().pending).toBeNull();
    expect(u.preview().today).toEqual({});
  });

  it('VS Code telemetry off wins over the setting', () => {
    h.settings['devvy.usageCounts'] = true;
    h.telemetry = false;
    expect(telemetryAllowed()).toBe(false);
    const { u } = make();
    expect(u.enabled()).toBe(false);
    h.telemetry = true; h.level = 'off';
    expect(u.enabled()).toBe(false);
    h.level = 'error';
    expect(u.enabled()).toBe(true);
  });

  it('asks once after 3 days of use, never with telemetry off', async () => {
    vi.useFakeTimers();
    try {
      const { u } = make();
      h.telemetry = false;
      for (const d of ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']) { vi.setSystemTime(new Date(`${d}T10:00:00`)); u.noteUse('json-formatter'); }
      expect(h.asked).toBe(0);
      h.telemetry = true;
      const fresh = make().u;
      for (const d of ['2026-12-01', '2026-12-02']) { vi.setSystemTime(new Date(`${d}T10:00:00`)); fresh.noteUse('json-formatter'); }
      expect(h.asked).toBe(0); // not on the first days
      h.answer = 'Yes, share counts';
      vi.setSystemTime(new Date('2026-12-03T10:00:00'));
      fresh.noteUse('json-formatter');
      await vi.runAllTimersAsync();
      expect(h.asked).toBe(1);
      expect(h.settings['devvy.usageCounts']).toBe(true);
      vi.setSystemTime(new Date('2026-12-04T10:00:00'));
      fresh.noteUse('json-formatter');
      await vi.runAllTimersAsync();
      expect(h.asked).toBe(1); // never twice
    } finally { vi.useRealTimers(); }
  });

  it('sends the days that ended once a day, and drops them when offline', async () => {
    h.settings['devvy.usageCounts'] = true;
    const post = vi.fn(async () => { throw new TypeError('fetch failed'); });
    const { u } = make(post as never);
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
      u.noteUse('json-formatter'); u.noteUse('json-formatter');
      vi.setSystemTime(new Date('2026-12-02T10:00:00Z'));
      expect(u.preview().pending).toEqual({ v: 1, product: 'vscode', version: '2.3.1', os: expect.any(String), counts: { '2026-12-01': { 'json-formatter': 2 } } });
      expect(await u.maybeSend()).toBe('failed');
      expect(post).toHaveBeenCalledTimes(1);
      const [url, init] = post.mock.calls[0] as unknown as [string, { body: string; headers: Record<string, string> }];
      expect(url).toBe('https://app.thedevvy.com/api/usage');
      expect(Object.keys(JSON.parse(init.body)).sort()).toEqual(['counts', 'os', 'product', 'v', 'version']);
      expect(u.preview().pending).toBeNull(); // dropped, not queued
      expect(await u.maybeSend()).toBe('skipped');
    } finally { vi.useRealTimers(); }
  });

  it('never sends with telemetry off', async () => {
    h.settings['devvy.usageCounts'] = true;
    const { u, post } = make();
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
      u.noteUse('json-formatter');
      h.telemetry = false;
      vi.setSystemTime(new Date('2026-12-02T10:00:00Z'));
      expect(await u.maybeSend()).toBe('skipped');
      expect(post).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('the Settings switch writes the setting and forgets counts when turned off', async () => {
    const { u } = make();
    await u.handle({ op: 'set', on: true });
    expect(h.settings['devvy.usageCounts']).toBe(true);
    u.noteUse('json-formatter');
    expect(u.preview().today).toEqual({ 'json-formatter': 1 });
    const r = await u.handle({ op: 'set', on: false }) as { today: object };
    expect(h.settings['devvy.usageCounts']).toBe(false);
    expect(r.today).toEqual({});
    await flush();
  });

  it('keeps the same logic as the app', () => {
    const here = readFileSync(resolve(__dirname, '../../src/usageCounts.ts'), 'utf8');
    expect(readFileSync(resolve(__dirname, '../../../studio/src/core/usageCounts.ts'), 'utf8')).toBe(here);
  });
});
