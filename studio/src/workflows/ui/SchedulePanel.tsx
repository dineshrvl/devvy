/**
 * Schedule a workflow: when it runs (every N minutes or hours, daily, weekly, custom cron, or a
 * webhook), with which inputs, where (this computer or a remote runner), and what happened in
 * recent runs. Schedules are kept and run by the engine (backend/scheduling), not in this page.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { toast } from 'sonner';
import type { Variable } from '~/core/variables';
import { Badge, Button, Icon, IconButton, Segmented, Switch, TextInput } from '~/components/ui';
import { cn, copyText, downloadText } from '~/lib/util';
import { useLicence, can, useUpgrade } from '~/platform/license';
import { backgroundSettings, setBackgroundSettings, type BackgroundSettings } from '~/platform/background';
import { deviceZone, explainCron, formatIn, untilText } from '~/tools/devkit/_cron';
import { exportWorkflows } from '../format';
import type { Workflow } from '../model';
import type { Catalog } from '../steps';
import {
  calledWorkflows, crontabLine, deleteSchedule, describeSimple, exportFile, fromTrigger, getRun, githubActions, intervalRuns, listRuns, listSchedules,
  loadRemote, ProRequired, rotateWebhook, runScheduleNow, saveRemote, saveSchedule, scheduleBody, schedulerStatus, toTrigger,
  webhookAddress, WEEKDAYS, type RunnerTarget, type Schedule, type ScheduleRun, type SchedulerStatus, type Simple,
} from '../schedules';
import { askConfirm } from '~/components/ask';

type Kind = Simple['kind'];
const KINDS: { value: Kind; label: string }[] = [
  { value: 'minutes', label: 'Minutes' }, { value: 'hours', label: 'Hours' }, { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' }, { value: 'cron', label: 'Cron' }, { value: 'webhook', label: 'Webhook' },
];
const DEFAULTS: Record<Kind, Simple> = {
  minutes: { kind: 'minutes', every: 15 }, hours: { kind: 'hours', every: 1, minute: 0 }, daily: { kind: 'daily', time: '09:00' },
  weekly: { kind: 'weekly', days: [1], time: '09:00' }, cron: { kind: 'cron', expression: '0 9 * * 1-5' }, webhook: { kind: 'webhook' },
};

const STATUS_TONE: Record<string, 'muted' | 'accent' | 'warn' | 'info'> = { done: 'accent', failed: 'warn', running: 'info', missed: 'muted', skipped: 'muted', cancelled: 'muted' };
const when = (iso?: string | null, tz?: string) => (iso ? formatIn(new Date(iso), tz) : 'never');

/** Next run times for the form, with a plain description. */
export function usePreview(simple: Simple, tz: string, count = 5): { description: string; runs: Date[]; error?: string } {
  const [out, setOut] = useState<{ description: string; runs: Date[]; error?: string }>({ description: describeSimple(simple), runs: [] });
  const key = JSON.stringify(simple) + tz;
  useEffect(() => {
    let live = true;
    const t = toTrigger(simple);
    if (t.trigger === 'webhook') { setOut({ description: describeSimple(simple), runs: [] }); return; }
    if (t.trigger === 'interval') { setOut({ description: describeSimple(simple), runs: intervalRuns(t.intervalMinutes ?? 15, count) }); return; }
    explainCron(t.expression, { tz: tz || deviceZone(), count })
      .then((i) => { if (live) setOut({ description: simple.kind === 'cron' ? i.description : describeSimple(simple), runs: i.next }); })
      .catch((e) => { if (live) setOut({ description: '', runs: [], error: (e as Error).message }); });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return out;
}

export function SchedulePanel({ open, onOpenChange, wf, all, vars, cat }: {
  open: boolean; onOpenChange(v: boolean): void; wf: Workflow; all: Workflow[]; vars: Variable[]; cat: Catalog;
}) {
  const licence = useLicence((s) => s.status);
  const pro = can(licence, 'batch');
  const [where, setWhere] = useState<'local' | 'remote'>(() => (loadRemote() ? 'remote' : 'local'));
  const [remote, setRemote] = useState(() => loadRemote() ?? { url: '', token: '' });
  const target: RunnerTarget = useMemo(() => (where === 'remote' ? { kind: 'remote', ...remote } : { kind: 'local' }), [where, remote]);
  const [status, setStatus] = useState<SchedulerStatus | null>(null);
  const [problem, setProblem] = useState('');
  const [list, setList] = useState<Schedule[]>([]);
  const [current, setCurrent] = useState<Schedule | null>(null);
  const [busy, setBusy] = useState(false);

  // The form
  const [name, setName] = useState(wf.name);
  const [simple, setSimple] = useState<Simple>(DEFAULTS.daily);
  const [tz, setTz] = useState(deviceZone());
  // A new schedule starts on only where it can be on: on the free plan it starts paused, so it can be saved and run by hand.
  const [enabled, setEnabled] = useState(pro);
  const [grace, setGrace] = useState(60);
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const inputSteps = wf.steps.filter((s) => s.kind === 'input' && s.settings.type !== 'file' && s.settings.type !== 'files');
  const preview = usePreview(simple, tz);

  const fill = (s: Schedule | null) => {
    setCurrent(s);
    setName(s?.name ?? wf.name);
    setSimple(s ? fromTrigger(s) : DEFAULTS.daily);
    setTz(s?.timezone || deviceZone());
    setEnabled(s?.enabled ?? pro);
    setGrace(s?.graceMinutes ?? 60);
    setInputs(Object.fromEntries(Object.entries(s?.inputs ?? {}).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])));
  };

  const reload = useCallback(async () => {
    setProblem('');
    try {
      const [st, jobs] = await Promise.all([schedulerStatus(target), listSchedules(target, wf.id)]);
      setStatus(st); setList(jobs);
      setCurrent((c) => (c ? jobs.find((j) => j.id === c.id) ?? null : null));
      return jobs;
    } catch (e) {
      setStatus(null); setList([]);
      setProblem((e as Error).message);
      return [];
    }
  }, [target, wf.id]);

  useEffect(() => {
    if (!open) return;
    reload().then((jobs) => fill(jobs[0] ?? null));
  }, [open, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  const typedInputs = (): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const s of inputSteps) {
      const raw = inputs[s.id];
      if (raw === undefined || raw === '') continue;
      const t = s.settings.type ?? 'text';
      if (t === 'json' || t === 'number' || t === 'boolean') { try { out[s.id] = JSON.parse(raw); continue; } catch { /* keep text */ } }
      out[s.id] = raw;
    }
    return out;
  };

  const save = async () => {
    if (!pro && enabled) { useUpgrade.getState().open({ feature: 'batch' }); return; }
    setBusy(true);
    try {
      const body = scheduleBody({ wf, all, name, simple, timezone: tz || deviceZone(), enabled, inputs: typedInputs(), vars, graceMinutes: grace });
      const s = await saveSchedule(target, body, current?.id);
      await reload();
      fill(s);
      toast.success(current ? 'Schedule saved' : 'Schedule created');
    } catch (e) {
      if (e instanceof ProRequired) useUpgrade.getState().open({ feature: 'batch' });
      else toast.error((e as Error).message);
    } finally { setBusy(false); }
  };

  const runNow = async () => {
    if (!current) return;
    try { await runScheduleNow(target, current.id, typedInputs()); toast.success('Started. The result shows in the history below.'); setTimeout(() => setHistoryKey((k) => k + 1), 800); }
    catch (e) { toast.error((e as Error).message); }
  };
  const remove = async () => {
    if (!current || !(await askConfirm({ title: `Delete the schedule "${current.name}" and its history?`, confirmLabel: 'Delete', danger: true }))) return;
    try { await deleteSchedule(target, current.id); const jobs = await reload(); fill(jobs[0] ?? null); toast.success('Schedule deleted'); }
    catch (e) { toast.error((e as Error).message); }
  };
  const [historyKey, setHistoryKey] = useState(0);
  const hook = current ? webhookAddress(target, current) : '';

  const exportGithub = () => {
    const file = exportFile(wf);
    downloadText(exportWorkflows([wf, ...calledWorkflows(wf, all)], cat), file, 'application/json');
    downloadText(githubActions({ name: wf.name, simple, file, vars, secrets: vars.filter((v) => v.secret).map((v) => v.key) }), `devvy-${file.replace(/\.devvy-workflow\.json$/, '')}.yml`, 'text/yaml');
    toast.success('Downloaded the workflow file and the GitHub Actions file. See docs/workflows-scheduling.md.');
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/40" />
        <Dialog.Content aria-describedby={undefined} data-testid="schedule-panel"
          className="fixed left-1/2 top-[6%] z-[81] flex max-h-[88vh] w-[720px] max-w-[96vw] -translate-x-1/2 flex-col overflow-hidden rounded-xl bg-raised shadow-pop">
          <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-4">
            <Icon name="CalendarClock" size={15} className="text-accent" />
            <Dialog.Title className="flex-1 text-[13px] font-semibold">Schedule "{wf.name}"</Dialog.Title>
            <Segmented value={where} onChange={(v) => setWhere(v)} items={[{ value: 'local', label: 'This computer' }, { value: 'remote', label: 'Remote runner' }]} />
            <IconButton label="Reload" icon="RefreshCw" onClick={() => reload()} />
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-auto p-4 text-xs scroll-thin">
            {where === 'remote' && <RemoteForm value={remote} onSave={(v) => { setRemote(v); saveRemote(v.url ? v : null); }} />}
            <StatusNote where={where} status={status} problem={problem} pro={pro} />

            {list.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {list.map((s) => (
                  <button key={s.id} type="button" onClick={() => fill(s)}
                    className={cn('flex items-center gap-1.5 rounded-md border px-2 py-1', current?.id === s.id ? 'border-accent/60 bg-accent/10 text-fg' : 'border-line text-fg-muted hover:text-fg')}>
                    <span className={cn('h-1.5 w-1.5 rounded-full', s.enabled ? 'bg-accent' : 'bg-line-strong')} />{s.name}
                  </button>
                ))}
                <Button variant="ghost" onClick={() => fill(null)}><Icon name="Plus" size={13} />New schedule</Button>
              </div>
            )}

            <div className="grid grid-cols-[110px_1fr] items-center gap-x-3 gap-y-2">
              <span className="text-fg-muted">Name</span>
              <TextInput value={name} onChange={(e) => setName(e.target.value)} aria-label="Schedule name" />
              <span className="text-fg-muted">Runs</span>
              <Segmented value={simple.kind} onChange={(k) => setSimple(simple.kind === k ? simple : DEFAULTS[k])} items={KINDS} />
              <span />
              <TriggerFields simple={simple} onChange={setSimple} />
              {simple.kind !== 'webhook' && simple.kind !== 'minutes' && <><span className="text-fg-muted">Time zone</span>
                <TextInput value={tz} onChange={(e) => setTz(e.target.value)} aria-label="Time zone" placeholder={deviceZone()} /></>}
              <span className="text-fg-muted">On</span>
              <label className="flex items-center gap-2"><Switch checked={enabled} onChange={setEnabled} /><span className="text-fg-subtle">{enabled ? 'Runs on its schedule' : 'Paused: only Run now'}</span></label>
              {simple.kind !== 'webhook' && <><span className="text-fg-muted">Missed runs</span>
                <span className="flex items-center gap-2">Run once on start if late by up to
                  <TextInput type="number" min={0} max={10080} className="w-20" value={grace} onChange={(e) => setGrace(Math.max(0, Number(e.target.value) || 0))} aria-label="Grace minutes" />minutes, else skip</span></>}
            </div>

            <div className="rounded-lg border border-line" data-testid="schedule-preview">
              <div className="flex h-8 items-center gap-2 border-b border-line px-3">
                <span className="eyebrow">When</span>
                <span className="truncate text-fg">{preview.error ? <span className="text-danger">{preview.error}</span> : preview.description}</span>
              </div>
              {simple.kind === 'webhook' ? (
                <div className="space-y-1.5 p-3 text-fg-muted">
                  <div>Runs when something sends a POST to its address. A JSON body fills the workflow inputs by name.</div>
                  {hook ? (
                    <div className="flex items-center gap-1.5">
                      <code className="min-w-0 flex-1 truncate rounded border border-line bg-panel px-1.5 py-1 font-mono text-2xs text-fg">{hook}</code>
                      <Button onClick={() => copyText(hook, 'Webhook address copied')}><Icon name="Copy" size={12} />Copy</Button>
                      <Button variant="ghost" onClick={async () => { if (!current) return; try { setCurrent(await rotateWebhook(target, current.id)); toast.success('New address made. The old one stops working.'); } catch (e) { toast.error((e as Error).message); } }}>New address</Button>
                    </div>
                  ) : <div className="text-fg-subtle">Save the schedule to get its address.</div>}
                  <div className="text-2xs text-fg-subtle">{where === 'local' ? 'The address works on this computer only, while the app runs.' : 'Keep the address secret: anyone who has it can start the workflow.'}</div>
                </div>
              ) : (
                <ol className="divide-y divide-line">
                  {preview.runs.map((d, i) => (
                    <li key={d.getTime()} className="flex h-7 items-center gap-3 px-3">
                      <span className="w-4 text-right text-fg-subtle">{i + 1}</span>
                      <span className="font-mono text-fg">{formatIn(d, simple.kind === 'minutes' ? undefined : tz || undefined)}</span>
                      <span className="ml-auto text-fg-subtle">{untilText(d.getTime() - Date.now())}</span>
                    </li>
                  ))}
                  {!preview.runs.length && !preview.error && <li className="px-3 py-2 text-fg-subtle">No upcoming run.</li>}
                </ol>
              )}
            </div>

            {inputSteps.length > 0 && (
              <div className="space-y-2">
                <div className="eyebrow">Inputs</div>
                {inputSteps.map((s) => (
                  <label key={s.id} className="grid grid-cols-[110px_1fr] items-center gap-3">
                    <span className="truncate font-mono text-2xs text-fg-muted" title={s.id}>{s.settings.label || s.id}</span>
                    <TextInput value={inputs[s.id] ?? ''} placeholder={String(s.settings.default ?? '')} onChange={(e) => setInputs({ ...inputs, [s.id]: e.target.value })} aria-label={`Input ${s.id}`} />
                  </label>
                ))}
                <div className="text-2xs text-fg-subtle">File inputs cannot be scheduled: use an API request or a tool step to fetch files instead.</div>
              </div>
            )}

            <div className="text-2xs leading-relaxed text-fg-subtle">
              A copy of the workflow is saved with the schedule; save again after you change the workflow. Plain variables of the active environment go with it.
              Secret variables do not: set them as DEVVY_SECRET_NAME where it runs.
            </div>

            {current && <History key={`${current.id}:${historyKey}`} target={target} schedule={current} tz={tz} />}
            <BackgroundOption show={where === 'local'} />

            <details className="rounded-lg border border-line">
              <summary className="cursor-pointer px-3 py-2 font-medium text-fg-muted">No runner? Export it</summary>
              <div className="space-y-2 border-t border-line p-3 text-fg-muted">
                <div className="flex flex-wrap gap-2">
                  <Button onClick={exportGithub}><Icon name="GitBranch" size={13} />GitHub Actions</Button>
                  <Button onClick={() => copyText(crontabLine(simple, exportFile(wf)), 'Crontab line copied')}><Icon name="Copy" size={13} />Copy crontab line</Button>
                </div>
                <div className="text-2xs text-fg-subtle">Both run <code className="font-mono">node runner.mjs</code> with the exported workflow file. Steps that need the engine (backend tools, code, SSH, AI) need a runner. Crontab uses the server's time zone; GitHub uses UTC.</div>
              </div>
            </details>
          </div>
          <div className="flex shrink-0 items-center gap-2 border-t border-line px-4 py-2.5">
            {current && <Button variant="danger" onClick={remove}><Icon name="Trash2" size={13} />Delete</Button>}
            {current && <Button onClick={runNow} disabled={!status?.executes}><Icon name="Play" size={13} />Run now</Button>}
            <div className="flex-1" />
            {!pro && <Badge tone="accent">Pro</Badge>}
            <Button variant="ghost" onClick={() => onOpenChange(false)}>Close</Button>
            <Button variant="primary" onClick={save} disabled={busy || !!preview.error || !!problem}><Icon name="Save" size={13} />{current ? 'Save' : 'Create schedule'}</Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function TriggerFields({ simple, onChange }: { simple: Simple; onChange(s: Simple): void }) {
  const num = (v: string, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(v) || lo)));
  switch (simple.kind) {
    case 'minutes': return <span className="flex items-center gap-2">Every <TextInput type="number" min={1} className="w-20" value={simple.every} onChange={(e) => onChange({ ...simple, every: num(e.target.value, 1, 44640) })} aria-label="Minutes" /> minutes</span>;
    case 'hours': return <span className="flex items-center gap-2">Every <TextInput type="number" min={1} max={24} className="w-16" value={simple.every} onChange={(e) => onChange({ ...simple, every: num(e.target.value, 1, 24) })} aria-label="Hours" /> hours, at minute
      <TextInput type="number" min={0} max={59} className="w-16" value={simple.minute} onChange={(e) => onChange({ ...simple, minute: num(e.target.value, 0, 59) })} aria-label="Minute" /></span>;
    case 'daily': return <span className="flex items-center gap-2">At <TextInput type="time" className="w-28" value={simple.time} onChange={(e) => onChange({ ...simple, time: e.target.value || '09:00' })} aria-label="Time" /></span>;
    case 'weekly': return (
      <span className="flex flex-wrap items-center gap-1.5">
        {WEEKDAYS.map((d, i) => (
          <button key={d} type="button" aria-pressed={simple.days.includes(i)} onClick={() => onChange({ ...simple, days: simple.days.includes(i) ? simple.days.filter((x) => x !== i) : [...simple.days, i] })}
            className={cn('h-6 rounded-md border px-2', simple.days.includes(i) ? 'border-accent/60 bg-accent/10 text-fg' : 'border-line text-fg-muted')}>{d}</button>
        ))}
        <span className="ml-1">at</span><TextInput type="time" className="w-28" value={simple.time} onChange={(e) => onChange({ ...simple, time: e.target.value || '09:00' })} aria-label="Time" />
      </span>
    );
    case 'cron': return <TextInput className="font-mono" value={simple.expression} onChange={(e) => onChange({ ...simple, expression: e.target.value })} aria-label="Cron expression" placeholder="0 9 * * 1-5" />;
    case 'webhook': return <span className="text-fg-subtle">No timer. Runs when its address is called.</span>;
  }
}

function StatusNote({ where, status, problem, pro }: { where: 'local' | 'remote'; status: SchedulerStatus | null; problem: string; pro: boolean }) {
  const box = (tone: 'warn' | 'info', text: ReactNode) => (
    <div className={cn('flex items-start gap-2 rounded-md border px-3 py-2 leading-relaxed', tone === 'warn' ? 'border-warn/30 bg-warn/[0.08]' : 'border-line bg-panel')}>
      <Icon name={tone === 'warn' ? 'TriangleAlert' : 'Info'} size={14} className={cn('mt-0.5 shrink-0', tone === 'warn' ? 'text-warn' : 'text-info')} /><span>{text}</span>
    </div>
  );
  if (problem) {
    return box('warn', where === 'local'
      ? <>Schedules run in the desktop app, which keeps an engine on this computer. Here there is no engine to keep or run them ({problem}). Use the desktop app, or a remote runner.</>
      : problem);
  }
  if (!status) return null;
  if (!status.executes) return box('warn', status.message ?? 'This backend keeps schedules but does not run them. Use the desktop app or a remote runner.');
  if (!status.workflows) return box('warn', status.node && !status.node.ok ? status.node.error : 'The workflow runner was not found. Reinstall the app.');
  if (!pro && where === 'local') return box('info', 'Scheduled workflows are part of Pro. You can set one up and use Run now; turning a schedule on needs Pro. Running workflows by hand stays free.');
  return box('info', where === 'local'
    ? <>Schedules run while the app is running{status.enabled ? `: ${status.enabled} on` : ''}. Turn on "Keep running in the background" below so closing the window does not stop them.</>
    : <>Runs on the remote runner, also when this computer is off.</>);
}

function RemoteForm({ value, onSave }: { value: { url: string; token: string }; onSave(v: { url: string; token: string }): void }) {
  const [url, setUrl] = useState(value.url);
  const [token, setToken] = useState(value.token);
  return (
    <div className="grid grid-cols-[110px_1fr_auto] items-center gap-x-3 gap-y-2 rounded-lg border border-line p-3">
      <span className="text-fg-muted">Runner address</span>
      <TextInput value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://runner.example.com" aria-label="Runner address" />
      <span />
      <span className="text-fg-muted">Token</span>
      <TextInput type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="DEVVY_RUNNER_TOKEN" aria-label="Runner token" />
      <Button onClick={() => onSave({ url: url.trim().replace(/\/+$/, ''), token: token.trim() })}>Connect</Button>
      <span />
      <span className="col-span-2 text-2xs text-fg-subtle">A Devvy runner on a server (deploy/runner). Use HTTPS. The token is kept on this device.</span>
    </div>
  );
}

function History({ target, schedule, tz }: { target: RunnerTarget; schedule: Schedule; tz: string }) {
  const [runs, setRuns] = useState<ScheduleRun[] | null>(null);
  const [open, setOpen] = useState<ScheduleRun | null>(null);
  const load = useCallback(() => listRuns(target, schedule.id).then(setRuns).catch(() => setRuns([])), [target, schedule.id]);
  useEffect(() => { load(); }, [load]);
  // Follow a run in progress.
  useEffect(() => { if (!runs?.some((r) => r.status === 'running')) return; const t = setTimeout(load, 2000); return () => clearTimeout(t); }, [runs, load]);
  return (
    <div className="rounded-lg border border-line" data-testid="schedule-history">
      <div className="flex h-8 items-center gap-2 border-b border-line px-3">
        <span className="eyebrow flex-1">History</span>
        <span className="text-2xs text-fg-subtle">Next: {schedule.enabled && schedule.nextRun ? when(schedule.nextRun, tz) : schedule.trigger === 'webhook' ? 'on webhook' : 'paused'}</span>
        <IconButton label="Reload history" icon="RefreshCw" size={12} onClick={load} />
      </div>
      {!runs?.length ? <div className="px-3 py-2 text-fg-subtle">{runs ? 'No runs yet.' : 'Loading...'}</div> : (
        <ul className="max-h-48 divide-y divide-line overflow-auto scroll-thin">
          {runs.map((r) => (
            <li key={r.id}>
              <button type="button" className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-hover"
                onClick={async () => { try { setOpen(await getRun(target, schedule.id, r.id)); } catch (e) { toast.error((e as Error).message); } }}>
                <Badge tone={STATUS_TONE[r.status] ?? 'muted'}>{r.status}</Badge>
                <span className="text-fg">{when(r.startedAt, tz)}</span>
                <span className="text-fg-subtle">{r.trigger}</span>
                {r.ms !== undefined && <span className="text-fg-subtle">{(r.ms / 1000).toFixed(1)} s</span>}
                <span className="min-w-0 flex-1 truncate text-right text-fg-muted">{r.error || r.summary}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div className="border-t border-line p-3">
          <div className="mb-1 flex items-center gap-2"><span className="font-medium">Run log</span><span className="flex-1" />
            <IconButton label="Copy log" icon="Copy" size={12} onClick={() => copyText(open.log ?? '', 'Log copied')} /><IconButton label="Close log" icon="X" size={12} onClick={() => setOpen(null)} /></div>
          {open.error && <div className="mb-1 text-danger">{open.error}</div>}
          <pre className="max-h-52 overflow-auto whitespace-pre-wrap rounded-md border border-line bg-panel p-2 font-mono text-2xs text-fg scroll-thin">{open.log || open.summary || 'No output.'}</pre>
        </div>
      )}
    </div>
  );
}

function BackgroundOption({ show }: { show: boolean }) {
  const [s, setS] = useState<BackgroundSettings | null>(null);
  useEffect(() => { if (show) backgroundSettings().then(setS); }, [show]);
  if (!show || !s) return null;
  const change = async (patch: Partial<BackgroundSettings>) => { try { setS(await setBackgroundSettings(patch)); } catch (e) { toast.error((e as Error).message); } };
  return (
    <div className="space-y-2 rounded-lg border border-line p-3">
      <label className="flex items-start justify-between gap-3"><span><span className="block font-medium text-fg">Keep running in the background for scheduled workflows</span>
        <span className="block text-2xs text-fg-subtle">Closing the window keeps the app in the system tray (menu bar on a Mac) while a schedule is on. Quit from the tray icon.</span></span>
        <Switch checked={s.keepRunning} onChange={(v) => change({ keepRunning: v })} /></label>
      {s.startAtLoginAvailable && (
        <label className="flex items-start justify-between gap-3"><span><span className="block font-medium text-fg">Start at login</span>
          <span className="block text-2xs text-fg-subtle">Opens in the tray when you log in, so schedules run without opening the app.</span></span>
          <Switch checked={s.startAtLogin} onChange={(v) => change({ startAtLogin: v })} /></label>
      )}
    </div>
  );
}
