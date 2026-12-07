import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import {
  Badge, Button, CopyButton, Empty, Field, Handle, Icon, IconButton, Note, PaneHead, Panel, PanelGroup, Select, Switch, TextInput, Toolbar,
  cn, copyText, downloadText, errorText, inputCls, isUnreachable,
} from '@/kit';
import { ConfirmProvider, Spinner, StateDot, useConfirm } from '@/devops/ui';
import { CRON_PRESETS, cronFieldRange, cronInfo, cronNextRuns, countdown, formatDateTime, localTimeZone, timeZones, toCrontab } from '@/devops/core';

const BLANK = { name: '', expression: '*/5 * * * *', command: '', description: '', enabled: true };
const isWorkflow = (j) => j?.kind === 'workflow';
const STATUS_TONE = { done: 'accent', failed: 'warn', running: 'info' };

/** How a job runs, in words: cron jobs use the expression, others their trigger. */
export function triggerText(j) {
  if (j?.trigger === 'webhook') return 'When its webhook is called';
  if (j?.trigger === 'interval') return j.intervalMinutes === 1 ? 'Every minute' : `Every ${j.intervalMinutes} minutes`;
  return null;
}
const localId = () => `local-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Jobs kept in the tab joined with what the backend holds. Backend copies win for shared ids. */
export function mergeJobs(local, remote) {
  const remoteById = new Map((remote ?? []).filter((j) => j && j.id).map((j) => [j.id, j]));
  const out = [];
  for (const j of local ?? []) {
    if (!j || !j.id) continue;
    const r = remoteById.get(j.id);
    out.push(r ? { ...j, ...r, description: r.description ?? '', onBackend: true } : { ...j, onBackend: false });
    remoteById.delete(j.id);
  }
  for (const r of remoteById.values()) out.push({ ...r, description: r.description ?? '', onBackend: true });
  return out;
}

function CronManagerInner({ tab, setTabs }) {
  const confirm = useConfirm();
  const [jobs, setJobs] = useState(() => (Array.isArray(tab.data?.cronJobs) ? tab.data.cronJobs.filter((j) => j && j.id) : []));
  const [backend, setBackend] = useState('checking'); // checking | up | down | error
  const [backendError, setBackendError] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [draft, setDraft] = useState(null); // job being edited (a copy)
  const [saving, setSaving] = useState(false);
  const [timeZone, setTimeZone] = useState(tab.data?.timeZone || localTimeZone());
  const [now, setNow] = useState(() => new Date());
  const [status, setStatus] = useState(null); // what the backend can do: GET /api/cron/status
  const [runsKey, setRunsKey] = useState(0);
  const alive = useRef(true);
  const jobsRef = useRef(jobs);
  jobsRef.current = jobs;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);

  useEffect(() => {
    setTabs((prev) => prev.map((t) => (t.tabId === tab.tabId ? { ...t, data: { ...t.data, cronJobs: jobs, timeZone } } : t)));
  }, [jobs, timeZone, tab.tabId, setTabs]);

  const sync = useCallback(async () => {
    setBackend('checking');
    try {
      const r = await axios.get('/api/cron/list');
      if (!alive.current) return;
      setJobs(mergeJobs(jobsRef.current, Array.isArray(r?.data?.jobs) ? r.data.jobs : []));
      setBackend('up'); setBackendError('');
      try { const st = await axios.get('/api/cron/status'); if (alive.current) setStatus(st.data); } catch { if (alive.current) setStatus(null); }
    } catch (e) {
      if (!alive.current) return;
      setJobs((prev) => prev.map((j) => ({ ...j, onBackend: false })));
      setBackend(isUnreachable(e) ? 'down' : 'error'); setBackendError(errorText(e));
    }
  }, []);
  useEffect(() => { void sync(); }, [sync]);

  const zones = useMemo(() => timeZones().map((z) => ({ value: z, label: z })), []);
  const zoneChoices = useMemo(() => (zones.some((z) => z.value === timeZone) ? zones : [{ value: timeZone, label: timeZone }, ...zones]), [zones, timeZone]);

  const body = (j) => ({ name: j.name.trim(), expression: j.expression.trim().replace(/\s+/g, ' '), command: j.command, enabled: j.enabled !== false, description: j.description?.trim() || null });

  /** Create or update one job on the backend; returns the job as stored. */
  const push = async (j) => {
    if (j.onBackend) return (await axios.put(`/api/cron/${encodeURIComponent(j.id)}`, body(j))).data;
    return (await axios.post('/api/cron/create', body(j))).data;
  };

  const startNew = (preset) => { setSelectedId(null); setDraft({ ...BLANK, ...(preset ?? {}), id: null }); };
  const edit = (j) => { setSelectedId(j.id); setDraft({ ...j, description: j.description ?? '' }); };
  useEffect(() => { if (!draft && jobs.length && !selectedId) edit(jobs[0]); /* open the first job */ }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const info = useMemo(() => cronInfo(draft?.expression ?? ''), [draft?.expression]);
  const nextRuns = useMemo(() => (info.valid ? cronNextRuns(draft.expression, 8, timeZone, now) : []),
    // Recompute when the minute changes, not every second.
    [info.valid, draft?.expression, timeZone, Math.floor(now.getTime() / 15000)]); // eslint-disable-line react-hooks/exhaustive-deps

  const problems = [];
  if (draft && !isWorkflow(draft)) {
    if (!draft.name.trim()) problems.push('Give the job a name.');
    if (!info.valid) problems.push(info.error);
    if (!(draft.command ?? '').trim()) problems.push('Enter the command to run.');
  }

  const save = async () => {
    if (!draft || problems.length) return;
    setSaving(true);
    try {
      let stored = { ...draft, ...body(draft), description: draft.description?.trim() ?? '' };
      if (backend === 'up') {
        const r = await push(draft);
        if (r && r.id) stored = { ...stored, ...r, description: r.description ?? '', onBackend: true };
      } else {
        stored = { ...stored, id: draft.id ?? localId(), createdAt: draft.createdAt ?? new Date().toISOString(), onBackend: false };
      }
      if (!stored.id) stored.id = localId();
      setJobs((prev) => (prev.some((j) => j.id === draft.id) ? prev.map((j) => (j.id === draft.id ? stored : j)) : [...prev, stored]));
      setSelectedId(stored.id); setDraft(stored);
      toast.success(backend === 'up' ? 'Job saved' : 'Job saved in this tab');
    } catch (e) { toast.error(errorText(e)); }
    finally { if (alive.current) setSaving(false); }
  };

  const toggle = async (j) => {
    let next = { ...j, enabled: j.enabled === false };
    try {
      // Workflow schedules and other triggers are switched on the backend as they are (no full update).
      if (backend === 'up' && j.onBackend && (isWorkflow(j) || (j.trigger && j.trigger !== 'cron'))) next = { ...next, ...(await axios.patch(`/api/cron/${encodeURIComponent(j.id)}/toggle`)).data, onBackend: true };
      else if (backend === 'up' && j.onBackend) next = { ...next, ...(await push(next)), onBackend: true };
      setJobs((prev) => prev.map((x) => (x.id === j.id ? next : x)));
      if (draft?.id === j.id) setDraft((d) => ({ ...d, enabled: next.enabled }));
    } catch (e) { toast.error(errorText(e)); }
  };

  const remove = async (j) => {
    const ok = await confirm({ title: 'Delete this job?', danger: true, confirmLabel: 'Delete job', subject: `${j.name}\n${j.expression}  ${j.command}`, body: 'The job definition is removed from this tab and from the backend. This cannot be undone.' });
    if (!ok) return;
    try {
      if (backend === 'up' && j.onBackend) await axios.delete(`/api/cron/${encodeURIComponent(j.id)}`);
      setJobs((prev) => prev.filter((x) => x.id !== j.id));
      if (selectedId === j.id) { setSelectedId(null); setDraft(null); }
      toast.success('Job deleted');
    } catch (e) { toast.error(errorText(e)); }
  };

  const duplicate = (j) => { setSelectedId(null); setDraft({ ...j, id: null, onBackend: false, name: `${j.name} copy` }); };

  const localOnly = jobs.filter((j) => !j.onBackend);
  const pushAll = async () => {
    let done = 0;
    for (const j of localOnly) {
      try {
        const r = await push(j);
        if (r?.id) { setJobs((prev) => prev.map((x) => (x.id === j.id ? { ...x, ...r, description: r.description ?? '', onBackend: true } : x))); if (selectedId === j.id) setSelectedId(r.id); done++; }
      } catch (e) { toast.error(`${j.name}: ${errorText(e)}`); }
    }
    if (done) toast.success(`${done} job${done === 1 ? '' : 's'} sent to the backend`);
  };

  const runNow = async (j) => {
    try {
      await axios.post(`/api/cron/${encodeURIComponent(j.id)}/run`, {});
      toast.success('Started. The result shows in the history.');
      setTimeout(() => { setRunsKey((k) => k + 1); void sync(); }, 1000);
    } catch (e) { toast.error(errorText(e)); }
  };

  const crontab = () => `# Exported from Devvy Cron Manager\n# m h dom mon dow command\n\n${toCrontab(jobs.filter((j) => !isWorkflow(j) && (!j.trigger || j.trigger === 'cron')))}`;
  const dirty = draft && (() => {
    const orig = jobs.find((j) => j.id === draft.id);
    if (!orig) return true;
    return ['name', 'expression', 'command', 'enabled'].some((k) => orig[k] !== draft[k]) || (orig.description ?? '') !== (draft.description ?? '');
  })();

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Toolbar right={<>
        <span className="text-2xs text-fg-muted">Time zone</span>
        <Select className="w-52" value={timeZone} onChange={setTimeZone} choices={zoneChoices} />
        <IconButton label="Copy all jobs as crontab" icon="Copy" disabled={!jobs.length} onClick={() => copyText(crontab(), 'crontab copied')} />
        <IconButton label="Download crontab file" icon="Download" disabled={!jobs.length} onClick={() => downloadText(crontab(), 'crontab.txt')} />
        <IconButton label="Reload from backend" icon="RefreshCw" onClick={sync} />
      </>}>
        <Button variant="primary" onClick={() => startNew()}><Icon name="Plus" size={13} />New job</Button>
        <span className="flex items-center gap-1.5 text-2xs text-fg-muted">
          {backend === 'checking' ? <Spinner size={11} /> : <StateDot tone={backend === 'up' ? 'ok' : 'warn'} />}
          {backend === 'up' ? 'Backend connected' : backend === 'checking' ? 'Checking backend' : backend === 'down' ? 'Backend not running: jobs are kept in this tab' : 'Backend cron routes failed: jobs are kept in this tab'}
        </span>
        {backend === 'up' && localOnly.length > 0 && <Button onClick={pushAll}><Icon name="CloudUpload" size={13} />Send {localOnly.length} local job{localOnly.length === 1 ? '' : 's'} to backend</Button>}
      </Toolbar>

      <div className="shrink-0 border-b border-line bg-panel px-3 py-1.5">
        <RunNote backend={backend} status={status} backendError={backendError} />
      </div>

      <div className="min-h-0 flex-1">
        <PanelGroup direction="horizontal" autoSaveId="devvy:cron:split">
          <Panel defaultSize={42} minSize={25}>
            <div className="flex h-full min-h-0 flex-col bg-panel">
              <PaneHead title="Jobs"><span className="text-2xs text-fg-subtle">{jobs.length} total, {jobs.filter((j) => j.enabled !== false).length} enabled</span></PaneHead>
              <div className="scroll-thin min-h-0 flex-1 overflow-auto">
                {jobs.length === 0 ? (
                  <Empty icon="CalendarClock" title="No jobs yet" hint="Create a job to validate its schedule, see when it fires and export it as crontab.">
                    <Button variant="primary" onClick={() => startNew()}><Icon name="Plus" size={13} />New job</Button>
                  </Empty>
                ) : jobs.map((j) => {
                  const tt = triggerText(j);
                  const ji = tt ? { valid: true, description: tt } : cronInfo(j.expression);
                  const stored = j.onBackend && j.nextRun ? new Date(j.nextRun) : null;
                  const next = j.enabled === false ? null : stored ?? (ji.valid && !tt ? cronNextRuns(j.expression, 1, timeZone, now)[0] : null);
                  return (
                    <div key={j.id} role="button" tabIndex={0} onClick={() => edit(j)} onKeyDown={(e) => { if (e.key === 'Enter') edit(j); }}
                      className={cn('group flex cursor-pointer items-start gap-2 border-b border-line px-3 py-2 hover:bg-hover/60', selectedId === j.id && 'bg-accent/10')}>
                      <div className="pt-0.5" onClick={(e) => e.stopPropagation()}><Switch checked={j.enabled !== false} onChange={() => toggle(j)} /></div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className={cn('truncate text-[13px] font-medium', j.enabled === false ? 'text-fg-muted' : 'text-fg')}>{j.name}</span>
                          {!j.onBackend && <Badge tone="muted">this tab only</Badge>}
                          {isWorkflow(j) && <Badge tone="info">workflow</Badge>}
                          {j.running ? <Badge tone="info">running</Badge> : j.lastStatus && <Badge tone={STATUS_TONE[j.lastStatus] ?? 'muted'}>{j.lastStatus}</Badge>}
                          {!ji.valid && <Badge tone="warn">invalid</Badge>}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-xs">
                          {!tt && <code className="shrink-0 rounded border border-line bg-raised px-1 font-mono text-2xs text-fg">{j.expression}</code>}
                          <span className="truncate text-fg-muted">{ji.valid ? ji.description : ji.error}</span>
                        </div>
                        <div className="mt-0.5 truncate font-mono text-2xs text-fg-subtle" title={isWorkflow(j) ? j.workflowName : j.command}>{isWorkflow(j) ? `Workflow: ${j.workflowName ?? j.name}` : j.command}</div>
                        <div className="mt-0.5 text-2xs text-fg-subtle">
                          {j.enabled === false ? 'Disabled' : next ? <>Next: {formatDateTime(next, timeZone)} <span className="text-accent">({countdown(next.getTime() - now.getTime())})</span></> : 'No upcoming run'}
                          {j.lastRun ? ` · Last run ${formatDateTime(j.lastRun, timeZone)}` : ''}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100" onClick={(e) => e.stopPropagation()}>
                        {status?.executes && j.onBackend && <IconButton label="Run now" icon="Play" onClick={() => runNow(j)} />}
                        {!isWorkflow(j) && <IconButton label="Copy crontab line" icon="Copy" onClick={() => copyText(toCrontab([j]).trim(), 'crontab line copied')} />}
                        {!isWorkflow(j) && <IconButton label="Duplicate" icon="CopyPlus" onClick={() => duplicate(j)} />}
                        <IconButton label="Delete" icon="Trash2" className="hover:text-danger" onClick={() => remove(j)} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </Panel>
          <Handle />
          <Panel defaultSize={58} minSize={30}>
            <div className="flex h-full min-h-0 flex-col bg-panel">
              <PaneHead title={draft ? (draft.id ? 'Edit job' : 'New job') : 'Job'} right={draft && <>
                <CopyButton label="Copy crontab line" text={() => toCrontab([draft]).trim()} disabled={!info.valid} />
              </>} />
              {draft && isWorkflow(draft) ? (
                <div className="scroll-thin min-h-0 flex-1 overflow-auto p-3">
                  <div className="mx-auto flex max-w-2xl flex-col gap-3 text-xs">
                    <div className="text-[13px] font-medium text-fg">{draft.name}</div>
                    <div className="text-fg-muted">Runs the workflow <b className="text-fg">{draft.workflowName ?? draft.name}</b>: {triggerText(draft) ?? (cronInfo(draft.expression).valid ? cronInfo(draft.expression).description : draft.expression)}{draft.timezone && !triggerText(draft) ? ` (${draft.timezone})` : ''}.</div>
                    <div className="text-fg-muted">Next run: {draft.enabled === false ? 'paused' : draft.nextRun ? formatDateTime(draft.nextRun, timeZone) : draft.trigger === 'webhook' ? 'when its webhook is called' : 'none'}</div>
                    <Note tone="info">Change the schedule, inputs and webhook from the workflow: open Workflows, then Schedule. A copy of the workflow is saved with the schedule.</Note>
                    <div className="flex items-center gap-2">
                      <Button variant="primary" onClick={() => runNow(draft)} disabled={!status?.executes}><Icon name="Play" size={13} />Run now</Button>
                      <Button onClick={() => toggle(jobs.find((j) => j.id === draft.id) ?? draft)}>{draft.enabled === false ? 'Turn on' : 'Pause'}</Button>
                      <Button variant="danger" className="ml-auto" onClick={() => remove(jobs.find((j) => j.id === draft.id) ?? draft)}><Icon name="Trash2" size={13} />Delete</Button>
                    </div>
                    <JobRuns key={`${draft.id}:${runsKey}`} job={draft} timeZone={timeZone} />
                  </div>
                </div>
              ) : !draft ? <Empty icon="CalendarClock" title="Select a job" hint="Or create a new one." /> : (
                <div className="scroll-thin min-h-0 flex-1 overflow-auto p-3">
                  <div className="mx-auto flex max-w-2xl flex-col gap-3">
                    <Field label="Name"><TextInput value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Nightly backup" /></Field>

                    <div className="flex flex-col gap-1">
                      <div className="flex items-end gap-2">
                        <Field label="Schedule (cron expression)" className="flex-1">
                          <TextInput value={draft.expression} onChange={(e) => setDraft({ ...draft, expression: e.target.value })} placeholder="*/5 * * * *" aria-invalid={!info.valid}
                            className={cn('h-9 text-center font-mono text-[15px] tracking-wider', !info.valid && 'border-danger/60 focus:border-danger/60')} />
                        </Field>
                        <Select className="h-9 w-44" value={CRON_PRESETS.find((p) => p.expression === draft.expression.trim())?.expression ?? '__custom'}
                          onChange={(v) => { if (v !== '__custom') setDraft({ ...draft, expression: v }); }}
                          choices={[{ value: '__custom', label: 'Presets' }, ...CRON_PRESETS.map((p) => ({ value: p.expression, label: p.label }))]} />
                      </div>
                      {info.valid ? (
                        <>
                          <div className="flex justify-center gap-1.5 pt-1">
                            {info.parts.map((p) => (
                              <div key={p.name} className="flex min-w-[64px] flex-col items-center rounded-md border border-line bg-raised px-2 py-1" title={`Allowed: ${cronFieldRange(p.name)}`}>
                                <span className="font-mono text-[13px] text-fg">{p.value}</span>
                                <span className="text-[10px] uppercase tracking-wide text-fg-subtle">{p.name}</span>
                              </div>
                            ))}
                          </div>
                          <div className="pt-1 text-center text-[13px] font-medium text-fg">{info.description}</div>
                          {!info.crontabCompatible && <Note tone="info">{info.fields === 6 ? 'Six fields: the first is seconds. Standard crontab has no seconds field, so this job is exported as a comment.' : 'L, W, # and ? are Quartz extensions that standard crontab does not accept, so this job is exported as a comment.'}</Note>}
                        </>
                      ) : <Note tone="danger">{info.error}</Note>}
                      <div className="text-2xs text-fg-subtle">
                        Five fields: minute, hour, day of month, month, day of week. Six fields put seconds first. Use <code className="font-mono">*</code> any, <code className="font-mono">,</code> list, <code className="font-mono">-</code> range, <code className="font-mono">/</code> step, names such as MON or JAN, and @hourly, @daily, @weekly, @monthly, @yearly.
                      </div>
                    </div>

                    <Field label="Command" hint={status?.executes ? 'Runs in a shell on this computer, from your home folder.' : 'Stored as text. This backend does not run it.'}>
                      <textarea value={draft.command} onChange={(e) => setDraft({ ...draft, command: e.target.value })} rows={3} spellCheck={false} placeholder="/usr/local/bin/backup.sh >> /var/log/backup.log 2>&1"
                        className={cn(inputCls, 'h-auto resize-y py-1.5 font-mono leading-5')} />
                    </Field>
                    <Field label="Description (optional)"><TextInput value={draft.description ?? ''} onChange={(e) => setDraft({ ...draft, description: e.target.value })} placeholder="What this job is for" /></Field>
                    <label className="flex items-center gap-2 text-xs text-fg-muted"><Switch checked={draft.enabled !== false} onChange={(v) => setDraft({ ...draft, enabled: v })} />Enabled (disabled jobs are exported commented out)</label>

                    {problems.length > 0 && info.valid && <Note tone="warn">{problems.join(' ')}</Note>}
                    <div className="flex items-center gap-2">
                      <Button variant="primary" onClick={save} disabled={saving || problems.length > 0 || !dirty}>{saving ? <Spinner /> : <Icon name="Save" size={13} />}{draft.id ? 'Save changes' : 'Create job'}</Button>
                      {draft.id && dirty && <Button variant="ghost" onClick={() => edit(jobs.find((j) => j.id === draft.id))}>Discard changes</Button>}
                      {!draft.id && <Button variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>}
                      {draft.id && status?.executes && draft.onBackend && <Button onClick={() => runNow(draft)}><Icon name="Play" size={13} />Run now</Button>}
                      {draft.id && <Button variant="danger" className="ml-auto" onClick={() => remove(jobs.find((j) => j.id === draft.id) ?? draft)}><Icon name="Trash2" size={13} />Delete</Button>}
                    </div>
                    {draft.id && draft.onBackend && <JobRuns key={`${draft.id}:${runsKey}`} job={draft} timeZone={timeZone} />}

                    <div className="rounded-lg border border-line">
                      <div className="flex h-8 items-center justify-between border-b border-line px-3">
                        <span className="eyebrow">Next runs</span>
                        <span className="flex items-center gap-1 text-2xs text-fg-subtle">{timeZone}
                          <CopyButton label="Copy run times" disabled={!nextRuns.length} text={() => nextRuns.map((d) => `${formatDateTime(d, timeZone)}  (${d.toISOString()})`).join('\n')} />
                        </span>
                      </div>
                      {nextRuns.length === 0 ? <div className="px-3 py-2 text-xs text-fg-subtle">{info.valid ? 'This schedule has no upcoming run.' : 'Fix the expression to see run times.'}</div> : (
                        <ol className="divide-y divide-line">
                          {nextRuns.map((d, i) => (
                            <li key={d.getTime()} className="flex h-7 items-center gap-3 px-3 text-xs">
                              <span className="w-4 text-right text-fg-subtle">{i + 1}</span>
                              <span className="font-mono text-fg">{formatDateTime(d, timeZone)}</span>
                              <span className={cn('ml-auto tabular-nums', i === 0 ? 'text-accent' : 'text-fg-subtle')}>in {countdown(d.getTime() - now.getTime())}</span>
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </Panel>
        </PanelGroup>
      </div>
    </div>
  );
}

/** What runs where, given the backend: the desktop engine runs jobs; elsewhere they are only kept. */
export function RunNote({ backend, status, backendError }) {
  if (backend === 'up' && status?.executes) {
    return (
      <Note tone="info">
        Jobs run on this computer while the Devvy app is running: commands in a shell, workflows with Node.js.
        {status.node && !status.node.ok ? ` ${status.node.error}` : ''}
        {status.pro ? '' : ' Automatic runs are part of Pro; Run now is free.'}
        {' '}Close the window to the tray (desktop app, Schedule panel option) to keep them running.
      </Note>
    );
  }
  return (
    <Note tone="warn">
      {backend === 'up'
        ? 'This backend keeps job definitions but does not run them. Schedules run in the desktop app (or on a remote runner).'
        : 'Schedules run in the desktop app, which keeps an engine on this computer. Here there is none, so jobs are kept in this tab.'}
      {' '}To run commands elsewhere, copy them as crontab (top right) and install them with <code className="font-mono">crontab -e</code>.
      {backend === 'error' && backendError ? ` Backend error: ${backendError}` : ''}
    </Note>
  );
}

/** Recent runs of a job, with their logs. */
function JobRuns({ job, timeZone }) {
  const [runs, setRuns] = useState(null);
  const [open, setOpen] = useState(null);
  const load = useCallback(async () => {
    try { setRuns((await axios.get(`/api/cron/${encodeURIComponent(job.id)}/runs`)).data.runs ?? []); } catch { setRuns([]); }
  }, [job.id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!runs?.some((r) => r.status === 'running')) return undefined; const t = setTimeout(load, 2000); return () => clearTimeout(t); }, [runs, load]);
  return (
    <div className="rounded-lg border border-line">
      <div className="flex h-8 items-center justify-between border-b border-line px-3">
        <span className="eyebrow">History</span>
        <IconButton label="Reload history" icon="RefreshCw" onClick={load} />
      </div>
      {!runs?.length ? <div className="px-3 py-2 text-xs text-fg-subtle">{runs ? 'No runs yet.' : 'Loading'}</div> : (
        <ul className="max-h-56 divide-y divide-line overflow-auto">
          {runs.map((r) => (
            <li key={r.id}>
              <button type="button" className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-hover/60"
                onClick={async () => { try { setOpen((await axios.get(`/api/cron/${encodeURIComponent(job.id)}/runs/${encodeURIComponent(r.id)}`)).data); } catch (e) { toast.error(errorText(e)); } }}>
                <Badge tone={STATUS_TONE[r.status] ?? 'muted'}>{r.status}</Badge>
                <span className="text-fg">{formatDateTime(r.startedAt, timeZone)}</span>
                <span className="text-fg-subtle">{r.trigger}</span>
                {r.ms != null && <span className="text-fg-subtle">{(r.ms / 1000).toFixed(1)} s</span>}
                <span className="min-w-0 flex-1 truncate text-right text-fg-muted">{r.error || r.summary}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div className="border-t border-line p-3">
          <div className="mb-1 flex items-center justify-between text-xs"><span className="font-medium">Run log</span><IconButton label="Close log" icon="X" onClick={() => setOpen(null)} /></div>
          {open.error && <div className="mb-1 text-xs text-danger">{open.error}</div>}
          <pre className="max-h-52 overflow-auto whitespace-pre-wrap rounded-md border border-line bg-raised p-2 font-mono text-2xs text-fg">{open.log || open.summary || 'No output.'}</pre>
        </div>
      )}
    </div>
  );
}

export default function CronManager(props) {
  return <ConfirmProvider><CronManagerInner {...props} /></ConfirmProvider>;
}
