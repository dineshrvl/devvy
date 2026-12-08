import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type React from 'react';
import type { ComponentType } from 'react';
import type { ToolViewProps } from '~/core/types';
import tool from './cron';
// These tests import whole screens; under a full parallel run the first import alone can take several seconds.
vi.setConfig({ testTimeout: 30000 });

// The real pane header lives in the workbench module, which loads every tool. The view only needs the header itself.
vi.mock('~/workbench/Workbench', () => ({
  PaneHead: ({ title, children, right }: { title: string; children?: React.ReactNode; right?: React.ReactNode }) => <div><span>{title}</span>{children}{right}</div>,
}));

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); localStorage.clear(); });

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 400)); }); // long enough for lazy parts of the view when many test files run at once
function type(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  return act(async () => { setter.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); });
}

it('the cron view explains an expression, lists runs and edits fields from the builder', async () => {
  const View = (await tool.view!()).default as ComponentType<ToolViewProps>;
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider><View tabId="t" entry="cron-helper" fullscreen={false} /></Tooltip.Provider>); });
  await settle();
  const desc = () => host.querySelector('[data-testid="cron-description"]')?.textContent;
  expect(desc()).toBe('Every 15 minutes, between 09:00 and 17:59, Monday through Friday');
  expect(host.querySelectorAll('tbody tr').length).toBeGreaterThanOrEqual(10);

  const box = host.querySelector('input[aria-label="Cron expression"]') as HTMLInputElement;
  await type(box, '0 0 12 LW * ?'); await settle();
  expect(desc()).toBe('At 12:00, on the last weekday of the month');
  expect(host.textContent).toContain('Quartz');

  // Builder: switch the hour field to "Every".
  const hour = host.querySelector('[data-field="hour"]')!;
  const every = [...hour.querySelectorAll('button[role="tab"]')].find((b) => b.textContent === 'Every') as HTMLButtonElement;
  await act(async () => { every.click(); }); await settle();
  expect(box.value).toBe('0 0 * LW * ?');

  // Plain cron has no L or #: no GitHub Actions snippet is offered for them, and the screen says why.
  await type(box, '0 0 L * *'); await settle();
  expect(host.textContent).not.toContain("cron: '0 0 L * *'");
  expect(host.querySelector('[data-testid="cron-posix-note"]')?.textContent).toMatch(/uses L, which plain cron \(GitHub Actions/);
  await type(box, '0 9 * * 1#1'); await settle();
  expect(host.querySelector('[data-testid="cron-posix-note"]')?.textContent).toMatch(/uses #/);
  await type(box, '0 9 * * 1'); await settle();
  expect(host.textContent).toContain("cron: '0 9 * * 1'");
  expect(host.querySelector('[data-testid="cron-posix-note"]')).toBeNull();

  await type(box, '99 * * * *'); await settle();
  expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/Minute: 99 is out of range/);
});
