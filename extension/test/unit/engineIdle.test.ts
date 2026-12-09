/** The engine's memory in Engine status / Diagnostics (runtimeStats.ts), and stopping our engine when nobody uses Devvy (idleStop.ts). */
import { describe, expect, it, vi } from 'vitest';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { fetchEngineStats, formatBytes, formatUptime, helpersLine, memoryLine, statsLines, type EngineStats } from '../../src/runtimeStats';
import { IdleStopper, busyReason, idleDue } from '../../src/idleStop';

const MB = 1024 * 1024;
const stats = (over: Partial<EngineStats> = {}): EngineStats => ({
  version: '2.0.0', pid: 42, owner: 'vscode', watched: true, remote: false, uptime_s: 3725, idle_s: 3600,
  memory: { engine: 150 * MB, helpers: 32 * MB, total: 182 * MB },
  helpers: [{ name: 'LibreOffice', count: 2, rss: 30 * MB }, { name: 'ffmpeg', count: 1, rss: 2 * MB }],
  processes: [{ pid: 7, name: 'soffice.bin', label: 'LibreOffice', rss: 30 * MB }],
  open: { mocks: 0, mocks_enabled: 0, websockets: 0, grpc_streams: 0, media_jobs_running: 0, script_runs: 0, models_loaded: 0, schedules_enabled: 0 },
  open_files: 12, temp: { path: '/tmp/x', bytes: 3 * MB, files: 4 }, ...over,
});

describe('engine memory', () => {
  it('formats sizes and uptime', () => {
    expect(formatBytes(512)).toBe('1 KB');
    expect(formatBytes(182 * MB)).toBe('182 MB');
    expect(formatBytes(1.5 * 1024 * MB)).toBe('1.5 GB');
    expect(formatUptime(42)).toBe('42 s');
    expect(formatUptime(3725)).toBe('1 h 2 min');
  });
  it('says what uses the memory', () => {
    const s = stats();
    expect(memoryLine(s)).toBe('182 MB (engine 150 MB, helpers 32 MB)');
    expect(memoryLine(stats({ memory: { engine: 120 * MB, helpers: 0, total: 120 * MB } }))).toBe('120 MB');
    expect(helpersLine(s)).toBe('LibreOffice ×2 30 MB, ffmpeg 2 MB');
    expect(helpersLine(stats({ helpers: [] }))).toBe('none running');
    const lines = statsLines(stats({ open: { ...s.open, mocks: 2, websockets: 1 } }), true);
    expect(lines).toContain('Open: 2 mocks, 1 WebSocket');
    expect(lines.some((l) => l.includes('LibreOffice (soffice.bin) (pid 7): 30 MB'))).toBe(true);
  });
  it('reads the status with the key and says who asks', async () => {
    let seen: http.IncomingHttpHeaders = {};
    const server = http.createServer((req, res) => {
      seen = req.headers;
      if (req.url !== '/api/engine/status') { res.statusCode = 404; res.end(); return; }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(stats()));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const s = await fetchEngineStats(url, 'secret');
      expect(s?.memory.total).toBe(182 * MB);
      expect(seen['x-devvy-key']).toBe('secret');
      expect(seen['x-devvy-app']).toBe('vscode');
      expect(await fetchEngineStats('http://127.0.0.1:9', 'k', 500)).toBeUndefined();
    } finally { server.close(); }
  });
});

describe('stopping our engine when nobody uses Devvy', () => {
  it('waits for the idle time with no view open, and only for our own engine', () => {
    const base = { minutes: 15, ours: true, views: 0, idleSince: 0, now: 15 * 60_000 };
    expect(idleDue(base)).toBe(true);
    expect(idleDue({ ...base, now: 14 * 60_000 })).toBe(false);
    expect(idleDue({ ...base, views: 1 })).toBe(false);
    expect(idleDue({ ...base, ours: false })).toBe(false);
    expect(idleDue({ ...base, minutes: 0 })).toBe(false);
  });
  it('keeps it running while something runs in it or another app used it', () => {
    expect(busyReason(stats(), 15)).toBeUndefined();
    expect(busyReason(stats({ idle_s: 60 }), 15)).toMatch(/recently/);
    for (const k of ['script_runs', 'media_jobs_running', 'websockets', 'grpc_streams', 'mocks_enabled', 'schedules_enabled']) {
      expect(busyReason(stats({ open: { ...stats().open, [k]: 1 } }), 15)).toBeTruthy();
    }
  });
  it('stops it once, after the views closed and the idle time passed', async () => {
    let now = 0, views = 1;
    const stop = vi.fn(async () => undefined);
    const idle = new IdleStopper({ minutes: () => 15, ours: () => true, views: () => views, stats: async () => stats(), stop, log: () => undefined, now: () => now }, 10 ** 9);
    try {
      now = 60 * 60_000;
      expect(await idle.check()).toBe(false); // a view is open
      views = 0;
      expect(await idle.check()).toBe(false); // the idle time starts now
      now += 14 * 60_000;
      expect(await idle.check()).toBe(false);
      now += 60_000;
      expect(await idle.check()).toBe(true);
      expect(stop).toHaveBeenCalledTimes(1);
    } finally { idle.dispose(); }
  });
  it('does not stop it while it is busy, and tries again a full idle time later', async () => {
    let now = 0;
    const busy = stats({ open: { ...stats().open, script_runs: 1 } });
    let s = busy;
    const stop = vi.fn(async () => undefined);
    const idle = new IdleStopper({ minutes: () => 1, ours: () => true, views: () => 0, stats: async () => s, stop, log: () => undefined, now: () => now }, 10 ** 9);
    try {
      now = 60_000;
      expect(await idle.check()).toBe(false);
      s = stats();
      now += 30_000;
      expect(await idle.check()).toBe(false);
      now += 30_000;
      expect(await idle.check()).toBe(true);
    } finally { idle.dispose(); }
  });
});
