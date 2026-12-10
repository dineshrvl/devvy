import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type React from 'react';
import type { ComponentType } from 'react';
import type { ToolViewProps } from '~/core/types';
import type { SpeedTransport } from './_speed';
import tool from './speed-test';
vi.setConfig({ testTimeout: 30000 });

vi.mock('~/workbench/Workbench', () => ({
  PaneHead: ({ title, children, right }: { title: string; children?: React.ReactNode; right?: React.ReactNode }) => <div><span>{title}</span>{children}{right}</div>,
}));
// A fast fake line instead of the network, and a short test.
const fake: SpeedTransport = {
  async download(bytes, onBytes, signal) { while (!signal.aborted) { await new Promise((r) => setTimeout(r, 10)); onBytes(Math.min(bytes, 50_000)); } },
  async upload(bytes, onBytes, signal) { while (!signal.aborted) { await new Promise((r) => setTimeout(r, 10)); onBytes(Math.min(bytes, 20_000)); } },
  async ping() { await new Promise((r) => setTimeout(r, 2)); return 12; },
};
vi.mock('./_speedBrowser', () => ({ browserTransport: () => fake }));
vi.mock('./_speed', async (importOriginal) => {
  const real = await importOriginal<typeof import('./_speed')>();
  return { ...real, runSpeedTest: (t: SpeedTransport, cfg: object, ...rest: [never, never, never]) => real.runSpeedTest(t, { ...cfg, durationMs: 300, pings: 2, sampleMs: 20 }, ...rest) };
});

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); localStorage.clear(); });

it('runs a test, shows the result and keeps it in this browser\'s history', async () => {
  const View = (await tool.view!()).default as ComponentType<ToolViewProps>;
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider><View tabId="t" fullscreen={false} /></Tooltip.Provider>); });
  expect(host.textContent).toContain('Data goes directly between this device and Cloudflare (speed.cloudflare.com)');
  expect(host.textContent).toContain('No tests yet.');
  const start = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Start')!;
  await act(async () => { start.click(); });
  await act(async () => { await new Promise((r) => setTimeout(r, 1500)); });
  expect(host.textContent).toContain('Test again');
  expect(host.textContent).toMatch(/Download[\d.]+ Mbit\/s/);
  expect(host.textContent).toContain('Latency (idle)12 ms');
  const saved = JSON.parse(localStorage.getItem('devvy.speedTest.history')!);
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({ server: 'Cloudflare (speed.cloudflare.com)', down: [], up: [] });
  expect(host.querySelectorAll('tbody tr')).toHaveLength(1);
});
