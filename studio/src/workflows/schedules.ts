/**
 * Schedules for workflows: the client side of /api/cron/* (backend/scheduling/routes.py).
 *
 * A schedule runs a copy of the workflow (sent with the schedule, since workflows live in the app)
 * in the local engine, which keeps running in the background in the desktop app, or on a remote
 * runner (deploy/runner). No React here: the Schedule panel and the Cron Manager both use it.
 */
import { api } from '~/platform/api';
import type { Variable } from '~/core/variables';
import type { Workflow } from './model';

export type Trigger = 'cron' | 'interval' | 'webhook';
export type RunStatus = 'running' | 'done' | 'failed' | 'skipped' | 'missed' | 'cancelled';

export interface Schedule {
  id: string;
  name: string;
  description?: string | null;
  enabled: boolean;
  kind: 'command' | 'workflow';
  trigger: Trigger;
  expression: string;
  intervalMinutes?: number | null;
  timezone?: string | null;
  command?: string;
  workflowId?: string | null;
  workflowName?: string | null;
  workflow?: Workflow;
  workflows?: Workflow[];
  inputs?: Record<string, unknown> | null;
  vars?: Variable[] | null;
  graceMinutes?: number | null;
  timeoutMinutes?: number | null;
  createdAt?: string; updatedAt?: string;
  nextRun?: string | null; lastRun?: string | null; lastStatus?: RunStatus | null; lastError?: string | null;
  running?: boolean;
  /** Path of the webhook (/api/hooks/<id>/<token>); add the engine's or runner's address. */
  webhookUrl?: string;
}

export interface ScheduleRun {
  id: string; scheduleId: string; trigger: 'schedule' | 'catch-up' | 'manual' | 'webhook';
  status: RunStatus; startedAt: string; finishedAt?: string; ms?: number;
  error?: string | null; summary?: string | null; log?: string; outputs?: unknown; exitCode?: number | null;
}

export interface SchedulerStatus {
  executes: boolean; scheduler: boolean; remote: boolean; pro: boolean;
  node: { ok: boolean; path: string | null; version: string | null; error: string | null } | null;
  runner: string | null; workflows: boolean; enabled: number; total: number; message: string | null;
}

// ---------- where schedules live: this computer or a remote runner ----------

export interface RunnerTarget { kind: 'local' | 'remote'; url?: string; token?: string }

const RUNNER_KEY = 'devvy:workflows:runner';

/** The remote runner set in the Schedule panel (address and token), kept on this device. */
export function loadRemote(): { url: string; token: string } | null {
  try { const v = JSON.parse(localStorage.getItem(RUNNER_KEY) ?? 'null'); return v?.url ? { url: String(v.url), token: String(v.token ?? '') } : null; } catch { return null; }
}
export function saveRemote(v: { url: string; token: string } | null): void {
  try { if (v) localStorage.setItem(RUNNER_KEY, JSON.stringify(v)); else localStorage.removeItem(RUNNER_KEY); } catch { /* private mode */ }
}

/**
 * Schedules are free. Only an engine from an older Devvy (one that still sold schedules as Pro) can
 * refuse one; this says so and asks for an update instead of showing its old Pro message.
 */
export class OlderEngineRefused extends Error {
  constructor() { super('The Devvy engine running this is an older version that still limits schedules. Update Devvy (the desktop app or the runner) to turn schedules on; they are free.'); this.name = 'OlderEngineRefused'; }
}

/** Base address of the target's API (…/api). */
export function baseOf(t: RunnerTarget): string {
  return t.kind === 'remote' ? `${(t.url ?? '').replace(/\/+$/, '')}/api` : `${api.base}/api`;
}

async function call<T>(t: RunnerTarget, method: string, path: string, body?: unknown): Promise<T> {
  if (t.kind === 'local') {
    try { return await api.json<T>(method, path, body); } catch (e) {
      if (/Scheduled workflows are part of|Scheduled runs are part of|pro_required/i.test((e as Error).message)) throw new OlderEngineRefused();
      throw e;
    }
  }
  if (!t.url) throw new Error('Set the remote runner address first.');
  let res: Response;
  try {
    res = await fetch(`${baseOf(t)}${path}`, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${t.token ?? ''}` },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch { throw new Error(`The remote runner at ${t.url} could not be reached.`); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Error('The remote runner refused the token. Check it in the runner settings.');
  if (res.status === 402) throw new OlderEngineRefused();
  if (!res.ok) throw new Error(typeof data?.detail === 'string' ? data.detail : `${res.status} ${res.statusText}`);
  return data as T;
}

export const schedulerStatus = (t: RunnerTarget) => call<SchedulerStatus>(t, 'GET', '/cron/status');
export const listSchedules = async (t: RunnerTarget, workflowId?: string) =>
  (await call<{ jobs: Schedule[] }>(t, 'GET', `/cron/list${workflowId ? `?workflowId=${encodeURIComponent(workflowId)}` : ''}`)).jobs;
export const saveSchedule = (t: RunnerTarget, body: ScheduleBody, id?: string) =>
  call<Schedule>(t, id ? 'PUT' : 'POST', id ? `/cron/${encodeURIComponent(id)}` : '/cron/create', body);
export const deleteSchedule = (t: RunnerTarget, id: string) => call<unknown>(t, 'DELETE', `/cron/${encodeURIComponent(id)}`);
export const toggleSchedule = (t: RunnerTarget, id: string) => call<Schedule>(t, 'PATCH', `/cron/${encodeURIComponent(id)}/toggle`);
export const runScheduleNow = (t: RunnerTarget, id: string, inputs?: Record<string, unknown>) =>
  call<ScheduleRun>(t, 'POST', `/cron/${encodeURIComponent(id)}/run`, inputs ? { inputs } : {});
export const listRuns = async (t: RunnerTarget, id: string) => (await call<{ runs: ScheduleRun[] }>(t, 'GET', `/cron/${encodeURIComponent(id)}/runs`)).runs;
export const getRun = (t: RunnerTarget, id: string, runId: string) => call<ScheduleRun>(t, 'GET', `/cron/${encodeURIComponent(id)}/runs/${encodeURIComponent(runId)}`);
export const rotateWebhook = (t: RunnerTarget, id: string) => call<Schedule>(t, 'POST', `/cron/${encodeURIComponent(id)}/webhook/rotate`);

/** Full webhook address for a schedule on a target. */
export const webhookAddress = (t: RunnerTarget, s: Pick<Schedule, 'webhookUrl'>) =>
  s.webhookUrl ? `${baseOf(t).replace(/\/api$/, '')}${s.webhookUrl}` : '';

// ---------- the simple trigger form ----------

export type Simple =
  | { kind: 'minutes'; every: number }
  | { kind: 'hours'; every: number; minute: number }
  | { kind: 'daily'; time: string }
  | { kind: 'weekly'; days: number[]; time: string }
  | { kind: 'cron'; expression: string }
  | { kind: 'webhook' };

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const clampInt = (v: unknown, lo: number, hi: number, dflt: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt; };
const hm = (time: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim()); return m ? [clampInt(m[1], 0, 23, 9), clampInt(m[2], 0, 59, 0)] : [9, 0]; };

/** The trigger, expression and interval the backend stores for a simple form. */
export function toTrigger(s: Simple): { trigger: Trigger; expression: string; intervalMinutes: number | null } {
  switch (s.kind) {
    case 'minutes': return { trigger: 'interval', expression: '', intervalMinutes: clampInt(s.every, 1, 60 * 24 * 31, 15) };
    case 'hours': { const n = clampInt(s.every, 1, 24, 1); return { trigger: 'cron', expression: `${clampInt(s.minute, 0, 59, 0)} ${n === 1 ? '*' : `*/${n}`} * * *`, intervalMinutes: null }; }
    case 'daily': { const [h, m] = hm(s.time); return { trigger: 'cron', expression: `${m} ${h} * * *`, intervalMinutes: null }; }
    case 'weekly': {
      const [h, m] = hm(s.time);
      const days = [...new Set(s.days)].filter((d) => d >= 0 && d <= 6).sort();
      return { trigger: 'cron', expression: `${m} ${h} * * ${days.length ? days.join(',') : '1'}`, intervalMinutes: null };
    }
    case 'cron': return { trigger: 'cron', expression: s.expression.trim().replace(/\s+/g, ' '), intervalMinutes: null };
    case 'webhook': return { trigger: 'webhook', expression: '', intervalMinutes: null };
  }
}

const pad = (n: number) => String(n).padStart(2, '0');

/** The simple form for a stored schedule (custom cron when it fits no simple shape). */
export function fromTrigger(s: Pick<Schedule, 'trigger' | 'expression' | 'intervalMinutes'>): Simple {
  if (s.trigger === 'webhook') return { kind: 'webhook' };
  if (s.trigger === 'interval') return { kind: 'minutes', every: s.intervalMinutes ?? 15 };
  const e = (s.expression ?? '').trim();
  let m = /^(\d{1,2}) (\*|\*\/(\d{1,2})) \* \* \*$/.exec(e);
  if (m) return { kind: 'hours', every: m[3] ? Number(m[3]) : 1, minute: Number(m[1]) };
  m = /^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(e);
  if (m) return { kind: 'daily', time: `${pad(Number(m[2]))}:${pad(Number(m[1]))}` };
  m = /^(\d{1,2}) (\d{1,2}) \* \* ([0-6](,[0-6])*)$/.exec(e);
  if (m) return { kind: 'weekly', days: m[3].split(',').map(Number), time: `${pad(Number(m[2]))}:${pad(Number(m[1]))}` };
  return { kind: 'cron', expression: e };
}

/** Plain words for a simple form. Custom cron gets its description from the cron parser. */
export function describeSimple(s: Simple): string {
  switch (s.kind) {
    case 'minutes': return s.every === 1 ? 'Every minute' : `Every ${s.every} minutes`;
    case 'hours': return `${s.every === 1 ? 'Every hour' : `Every ${s.every} hours`}, at minute ${s.minute}`;
    case 'daily': return `Every day at ${s.time}`;
    case 'weekly': return `Every ${s.days.length ? [...s.days].sort().map((d) => WEEKDAYS[d]).join(', ') : 'Mon'} at ${s.time}`;
    case 'cron': return `Cron: ${s.expression}`;
    case 'webhook': return 'When its webhook address is called';
  }
}

/** Next run times for an interval trigger (the scheduler counts from the last planned run). */
export function intervalRuns(minutes: number, count = 5, from = new Date()): Date[] {
  return Array.from({ length: count }, (_, i) => new Date(from.getTime() + (i + 1) * minutes * 60_000));
}

// ---------- what is sent ----------

export interface ScheduleBody {
  name: string; description?: string | null; enabled: boolean; kind: 'workflow' | 'command';
  trigger: Trigger; expression: string; intervalMinutes: number | null; timezone: string;
  workflowId?: string; workflowName?: string; workflow?: Workflow; workflows?: Workflow[];
  inputs?: Record<string, unknown>; vars?: Variable[]; graceMinutes?: number; timeoutMinutes?: number;
  command?: string;
}

/** Sub-workflows a workflow calls, directly or through others. */
export function calledWorkflows(wf: Workflow, all: Workflow[]): Workflow[] {
  const byId = new Map(all.map((w) => [w.id, w]));
  const seen = new Set<string>([wf.id]);
  const out: Workflow[] = [];
  const visit = (g: { steps: Workflow['steps'] }) => {
    for (const s of g.steps) {
      const id = s.kind === 'workflow' ? String(s.settings?.workflow ?? '') : '';
      if (id && !seen.has(id) && byId.has(id)) { seen.add(id); const w = byId.get(id)!; out.push(w); visit(w); }
      if (s.body) visit(s.body);
    }
  };
  visit(wf);
  return out;
}

/** Strip what must not leave this device: pinned data. */
const forRunner = (w: Workflow): Workflow => ({ ...w, steps: w.steps.map(({ pinned: _p, ...s }) => s as Workflow['steps'][number]) });

export function scheduleBody(o: {
  wf: Workflow; all: Workflow[]; name?: string; simple: Simple; timezone: string; enabled: boolean;
  inputs: Record<string, unknown>; vars: Variable[]; graceMinutes?: number; timeoutMinutes?: number;
}): ScheduleBody {
  const t = toTrigger(o.simple);
  return {
    name: o.name?.trim() || o.wf.name || 'Workflow', kind: 'workflow', enabled: o.enabled,
    ...t, timezone: o.timezone,
    workflowId: o.wf.id, workflowName: o.wf.name, workflow: forRunner(o.wf), workflows: calledWorkflows(o.wf, o.all).map(forRunner),
    inputs: o.inputs,
    // Only plain variables travel with the schedule; secrets come from DEVVY_SECRET_<NAME> where it runs.
    vars: o.vars.filter((v) => v.key && !v.secret).map((v) => ({ key: v.key, value: v.value })),
    graceMinutes: o.graceMinutes, timeoutMinutes: o.timeoutMinutes,
  };
}

// ---------- export for people without a runner ----------

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'workflow';

/** `a,b,c` for a list, `*` for every value, or a step from 0 over the whole range (every n-th). */
function cronList(values: number[], size: number): string {
  if (values.length === size) return '*';
  const step = values[1] - values[0];
  if (values.length > 1 && values[0] === 0 && size % step === 0 && values.length === size / step && values.every((v, i) => v === i * step)) return `*/${step}`;
  return values.join(',');
}

/**
 * Cron expressions that run exactly every `n` minutes, counted from midnight: one expression when
 * the times fit one (every 15 minutes, every 2 hours), else one per group of minutes past the hour
 * (every 45 minutes is 0:00, 0:45, 1:30, 2:15, 3:00 and so on: four expressions). Cron cannot repeat
 * an interval that does not divide a day (it restarts at midnight), so those get an error instead.
 */
export function intervalCron(n: number): { expressions: string[] } | { error: string } {
  if (!Number.isInteger(n) || n < 1) return { error: 'The interval must be a whole number of minutes.' };
  if (1440 % n !== 0) {
    return { error: `Every ${n} minutes cannot be written as cron exactly (cron restarts its count at midnight). Pick an interval that divides a day, such as 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 360, 480 or 720 minutes, or use a custom cron expression.` };
  }
  const byMinute = new Map<number, number[]>();
  for (let t = 0; t < 1440; t += n) {
    const m = t % 60, h = Math.floor(t / 60);
    byMinute.set(m, [...(byMinute.get(m) ?? []), h]);
  }
  // Minutes with the same hours share one expression.
  const byHours = new Map<string, number[]>();
  for (const [m, hours] of [...byMinute.entries()].sort((a, b) => a[0] - b[0])) {
    const key = hours.join(',');
    byHours.set(key, [...(byHours.get(key) ?? []), m]);
  }
  return { expressions: [...byHours.entries()].map(([hours, minutes]) => `${cronList(minutes, 60)} ${cronList(hours.split(',').map(Number), 24)} * * *`) };
}

/** Crontab lines for a Linux server with Node.js 20+ and runner.mjs. Crontab runs in the server's time zone. */
export function crontabLine(s: Simple, file: string, opts: { runner?: string; log?: string } = {}): string {
  const t = toTrigger(s);
  const runner = opts.runner ?? '/opt/devvy/runner.mjs';
  const log = opts.log ?? `/var/log/devvy-${slug(file.replace(/\.json$/, ''))}.log`;
  if (t.trigger === 'webhook') return `# Webhook schedules need the Devvy runner (deploy/runner); crontab only runs on a schedule.`;
  let exprs = [t.expression];
  if (t.trigger === 'interval') {
    const c = intervalCron(t.intervalMinutes ?? 15);
    if ('error' in c) return `# ${c.error}`;
    exprs = c.expressions;
  }
  return exprs.map((expr) => `${expr} node ${runner} run /opt/devvy/${file} --json >> ${log} 2>&1`).join('\n');
}

/** A GitHub Actions workflow that runs the workflow file on a schedule (GitHub runs cron in UTC). */
export function githubActions(o: { name: string; simple: Simple; file: string; vars: Variable[]; secrets: string[] }): string {
  const t = toTrigger(o.simple);
  let crons = [t.expression];
  let problem = '';
  if (t.trigger === 'interval') {
    const n = t.intervalMinutes ?? 15;
    const c = intervalCron(n);
    if ('error' in c) { problem = c.error; crons = []; }
    else if (n < 5) { problem = `GitHub runs schedules at most every 5 minutes, so every ${n} minute${n === 1 ? '' : 's'} cannot run there. Use a crontab line or the Devvy runner instead.`; crons = []; }
    else crons = c.expressions;
  }
  const on = t.trigger === 'webhook'
    ? '  workflow_dispatch:\n  repository_dispatch:\n    types: [devvy-run]'
    : crons.length ? `  schedule:\n${crons.map((c) => `    - cron: "${c}"`).join('\n')}\n  workflow_dispatch:` : '  workflow_dispatch:';
  // Children of `env:` (8 spaces) sit at 10.
  const envLines = [
    ...o.vars.filter((v) => v.key && !v.secret).map((v) => `          DEVVY_VAR_${v.key}: ${JSON.stringify(v.value)}`),
    ...o.secrets.map((k) => `          DEVVY_SECRET_${k}: \${{ secrets.${k} }}`),
  ];
  return [
    `# Runs the Devvy workflow "${o.name}" on GitHub Actions.`,
    '# Put runner.mjs (from the Devvy app or `npm run build:runner`) and the workflow file in the',
    '# devvy/ folder of this repository. Add secrets in Settings, Secrets and variables, Actions.',
    `# GitHub runs schedules in UTC and may start them a few minutes late.`,
    ...(problem ? [`# NOT SCHEDULED: ${problem} This file only runs when started by hand.`] : []),
    `name: Devvy ${o.name.replace(/[\r\n"]/g, ' ')}`,
    'on:',
    on,
    'jobs:',
    '  run:',
    '    runs-on: ubuntu-latest',
    '    timeout-minutes: 30',
    '    steps:',
    '      - uses: actions/checkout@v4',
    '      - uses: actions/setup-node@v4',
    '        with:',
    '          node-version: 20',
    `      - name: Run ${o.name.replace(/[\r\n]/g, ' ')}`,
    `        run: node devvy/runner.mjs run devvy/${o.file} --json --out devvy-output --log devvy-output/run.log`,
    ...(envLines.length ? ['        env:', ...envLines] : []),
    '      - uses: actions/upload-artifact@v4',
    '        if: always()',
    '        with:',
    `          name: devvy-${slug(o.name)}`,
    '          path: devvy-output',
    '',
  ].join('\n');
}

export const exportFile = (wf: Workflow) => `${slug(wf.name)}.devvy-workflow.json`;
