/** The Schedule panel and the schedule helpers: trigger forms, cron preview, payload, exports. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as TooltipP from '@radix-ui/react-tooltip';
import { newWorkflow, type Workflow } from '../model';
import {
  calledWorkflows, crontabLine, describeSimple, fromTrigger, githubActions, scheduleBody, toTrigger, webhookAddress, type Simple,
} from '../schedules';
import { useLicence } from '~/platform/license';

const calls: { method: string; path: string; body?: any }[] = [];
let engineUp = true;
let executes = true;
let jobs: any[] = [];

vi.mock('~/platform/api', async (orig) => {
  const real = await orig<typeof import('~/platform/api')>();
  const json = async (method: string, path: string, body?: unknown) => {
    calls.push({ method, path, body });
    if (!engineUp) throw new real.BackendDown();
    if (path === '/cron/status') return { executes, scheduler: executes, remote: false, pro: true, node: { ok: true, path: '/usr/bin/node', version: 'v22', error: null }, runner: '/x/runner.mjs', workflows: executes, enabled: jobs.length, total: jobs.length, message: executes ? null : 'Schedules run in the desktop app.' };
    if (path.startsWith('/cron/list')) return { jobs };
    if (path === '/cron/create') { const j = { ...(body as object), id: 'new1', enabled: true, nextRun: '2030-01-01T09:00:00Z' }; jobs = [j]; return j; }
    if (path.endsWith('/runs')) return { runs: [{ id: 'r1', scheduleId: 's1', trigger: 'schedule', status: 'done', startedAt: '2026-01-01T09:00:00Z', ms: 2100, summary: '{"out":"ok"}' }] };
    if (path.endsWith('/run')) return { id: 'r2', status: 'running' };
    return {};
  };
  return { ...real, api: { base: 'http://127.0.0.1:5000', json, blob: json, form: json, health: async () => engineUp } };
});

const { SchedulePanel } = await import('./SchedulePanel');

const WF: Workflow = {
  ...newWorkflow('Weather'), id: 'wf_w',
  steps: [
    { id: 'city', kind: 'input', name: 'City', settings: { type: 'text', default: 'Paris' }, inputs: {}, position: { x: 0, y: 0 } },
    { id: 'sub', kind: 'workflow', name: 'Sub', settings: { workflow: 'wf_sub' }, inputs: {}, position: { x: 100, y: 0 }, pinned: { output: 1 } },
  ],
};
const SUB: Workflow = { ...newWorkflow('Sub'), id: 'wf_sub' };

describe('schedule helpers', () => {
  it('turns simple forms into triggers and back', () => {
    expect(toTrigger({ kind: 'minutes', every: 15 })).toEqual({ trigger: 'interval', expression: '', intervalMinutes: 15 });
    expect(toTrigger({ kind: 'hours', every: 2, minute: 30 })).toMatchObject({ trigger: 'cron', expression: '30 */2 * * *' });
    expect(toTrigger({ kind: 'daily', time: '07:05' }).expression).toBe('5 7 * * *');
    expect(toTrigger({ kind: 'weekly', days: [5, 1, 1], time: '18:00' }).expression).toBe('0 18 * * 1,5');
    expect(toTrigger({ kind: 'webhook' }).trigger).toBe('webhook');
    for (const s of [{ kind: 'hours', every: 2, minute: 30 }, { kind: 'daily', time: '07:05' }, { kind: 'weekly', days: [1, 5], time: '18:00' }, { kind: 'cron', expression: '0 9 1 * *' }] as Simple[]) {
      expect(fromTrigger({ ...toTrigger(s), intervalMinutes: null })).toEqual(s);
    }
    expect(fromTrigger({ trigger: 'interval', expression: '', intervalMinutes: 5 })).toEqual({ kind: 'minutes', every: 5 });
    expect(describeSimple({ kind: 'weekly', days: [1, 3], time: '09:00' })).toBe('Every Mon, Wed at 09:00');
  });

  it('sends a copy of the workflow, its sub-workflows and only plain variables', () => {
    expect(calledWorkflows(WF, [WF, SUB]).map((w) => w.id)).toEqual(['wf_sub']);
    const b = scheduleBody({ wf: WF, all: [WF, SUB], simple: { kind: 'daily', time: '09:00' }, timezone: 'Europe/Paris', enabled: true, inputs: { city: 'Oslo' },
      vars: [{ key: 'BASE', value: 'x' }, { key: 'TOKEN', value: 's3cret', secret: true }] });
    expect(b).toMatchObject({ kind: 'workflow', trigger: 'cron', expression: '0 9 * * *', timezone: 'Europe/Paris', workflowId: 'wf_w', inputs: { city: 'Oslo' } });
    expect(b.vars).toEqual([{ key: 'BASE', value: 'x' }]);
    expect(JSON.stringify(b)).not.toContain('s3cret');
    expect(b.workflow!.steps[1].pinned).toBeUndefined();
    expect(b.workflows!.map((w) => w.id)).toEqual(['wf_sub']);
  });

  it('exports a crontab line and a GitHub Actions file', () => {
    expect(crontabLine({ kind: 'daily', time: '02:30' }, 'weather.devvy-workflow.json')).toMatch(/^30 2 \* \* \* node \/opt\/devvy\/runner\.mjs run \/opt\/devvy\/weather\.devvy-workflow\.json --json >> /);
    expect(crontabLine({ kind: 'minutes', every: 15 }, 'a.json')).toMatch(/^\*\/15 \* \* \* \* /);
    const y = githubActions({ name: 'Weather', simple: { kind: 'weekly', days: [1], time: '08:00' }, file: 'weather.devvy-workflow.json', vars: [{ key: 'BASE', value: 'https://x' }], secrets: ['TOKEN'] });
    expect(y).toContain('- cron: "0 8 * * 1"');
    expect(y).toContain('node devvy/runner.mjs run devvy/weather.devvy-workflow.json');
    expect(y).toContain('DEVVY_SECRET_TOKEN: ${{ secrets.TOKEN }}');
    expect(y).toContain('DEVVY_VAR_BASE: "https://x"');
    expect(webhookAddress({ kind: 'remote', url: 'https://r.example/', token: 't' }, { webhookUrl: '/api/hooks/a/b' })).toBe('https://r.example/api/hooks/a/b');
  });
});

beforeAll(() => {
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  if (!(Element.prototype as any).scrollIntoView) (Element.prototype as any).scrollIntoView = () => {};
});

let root: Root, host: HTMLDivElement;
beforeEach(() => {
  calls.length = 0; engineUp = true; executes = true; jobs = [];
  localStorage.clear();
  useLicence.setState({ status: { plan: 'pro', pro: true, enterprise: false, features: ['batch'], activated: true } as any });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });
const mount = async () => {
  await act(async () => { root.render(createElement(TooltipP.Provider, null, createElement(SchedulePanel, { open: true, onOpenChange: () => {}, wf: WF, all: [WF, SUB], vars: [], cat: { mode: () => undefined, workflow: () => undefined } }))); });
  await settle(); await settle();
};
const text = () => document.querySelector('[data-testid="schedule-panel"]')?.textContent ?? '';
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label) as HTMLButtonElement;

describe('Schedule panel', () => {
  it('renders the form with a cron preview of the next five runs', async () => {
    await mount();
    expect(text()).toContain('Schedule "Weather"');
    expect(text()).toContain('Every day at 09:00');
    await act(async () => button('Cron').click());
    await settle();
    const input = document.querySelector('input[aria-label="Cron expression"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => { setter.call(input, '*/10 * * * *'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    await settle(); await settle();
    const preview = document.querySelector('[data-testid="schedule-preview"]')!;
    expect(preview.textContent).toMatch(/Every 10 minutes/);
    expect(preview.querySelectorAll('li').length).toBe(5);
  });

  it('creates a schedule with the workflow and shows its history', async () => {
    await mount();
    await act(async () => button('Create schedule').click());
    await settle(); await settle();
    const create = calls.find((c) => c.path === '/cron/create')!;
    expect(create.method).toBe('POST');
    expect(create.body).toMatchObject({ kind: 'workflow', workflowId: 'wf_w', trigger: 'cron', expression: '0 9 * * *' });
    expect(document.querySelector('[data-testid="schedule-history"]')?.textContent).toMatch(/done/);
    await act(async () => button('Run now').click());
    expect(calls.some((c) => c.path === '/cron/new1/run')).toBe(true);
  });

  it('explains that schedules need the desktop app when there is no engine', async () => {
    engineUp = false;
    await mount();
    expect(text()).toContain('Schedules run in the desktop app');
    expect(button('Create schedule').disabled).toBe(true);
  });

  it('asks for Pro to turn a schedule on', async () => {
    useLicence.setState({ status: { plan: 'community', pro: false, enterprise: false, features: [], activated: false } as any });
    await mount();
    expect(text()).toContain('Scheduled workflows are part of Pro');
    await act(async () => (document.querySelector('[data-testid="schedule-panel"] [role="switch"]') as HTMLElement).click());
    expect(text()).toContain('Runs on its schedule');
    await act(async () => button('Create schedule').click());
    await settle();
    expect(calls.some((c) => c.path === '/cron/create')).toBe(false);
  });

  it('on the free plan, a new schedule starts paused so it can be created and run by hand', async () => {
    useLicence.setState({ status: { plan: 'community', pro: false, enterprise: false, features: [], activated: false } as any });
    await mount();
    expect(text()).toContain('Paused: only Run now');
    await act(async () => button('Create schedule').click());
    await settle(); await settle();
    expect(calls.find((c) => c.path === '/cron/create')?.body).toMatchObject({ enabled: false });
    await act(async () => button('Run now').click());
    expect(calls.some((c) => c.path === '/cron/new1/run')).toBe(true);
  });
});
