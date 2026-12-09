/** Bottom panel: the current run's log and outputs, problems found before running, and run history. */
import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Badge, Button, Empty, Icon, IconButton, Segmented, Select, Switch, TextInput } from '~/components/ui';
import { OutputView, outputActions } from '~/workbench/OutputView';
import { cn, formatBytes } from '~/lib/util';
import type { Issue, RunResult, StepState } from '../engine';
import type { Graph, Step } from '../model';
import { clearRuns, listRuns, type RunRecord } from '../storage';
import { valueToOutput } from '../values';
import { preview, runProgress } from '../guide';
import { openFromCloud } from '~/platform/files';
import { toast } from 'sonner';

export type PanelTab = 'log' | 'outputs' | 'problems' | 'history';

const tone = (s: string) => (s === 'failed' ? 'text-danger' : s === 'done' ? 'text-ok' : s === 'running' ? 'text-info' : 'text-fg-subtle');
const icon = (s: string) => (s === 'failed' ? 'CircleX' : s === 'done' ? 'CircleCheck' : s === 'running' ? 'LoaderCircle' : s === 'skipped' ? 'CircleSlash' : 'Circle');

export function RunPanel({ tab, setTab, graph, states, result, issues, workflowId, historyKey, busy = false, onSelectStep, onRerun, onShowRecord }: {
  tab: PanelTab; setTab(t: PanelTab): void; graph: Graph; states: Record<string, StepState>; result?: RunResult | null; issues: Issue[]; busy?: boolean;
  workflowId: string; historyKey: number; onSelectStep(id: string): void; onRerun(r: RunRecord): void; onShowRecord(r: RunRecord): void;
}) {
  const errors = issues.filter((i) => i.level === 'error').length;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line bg-panel px-2">
        <Segmented value={tab} onChange={setTab} items={[
          { value: 'log', label: 'Run log' }, { value: 'outputs', label: `Outputs${result ? ` (${Object.keys(result.outputs).length})` : ''}` },
          { value: 'problems', label: `Problems${issues.length ? ` (${issues.length})` : ''}` }, { value: 'history', label: 'History' },
        ]} />
        {result && <span className={cn('text-2xs', tone(result.status))}>{result.status === 'done' ? 'Finished' : result.status === 'cancelled' ? 'Stopped' : 'Failed'} in {Math.round(result.ms).toLocaleString()} ms</span>}
        {errors > 0 && tab !== 'problems' && <button type="button" onClick={() => setTab('problems')} className="text-2xs text-danger hover:underline">{errors} problem{errors > 1 ? 's' : ''} to fix before running</button>}
      </div>
      <div className="min-h-0 flex-1 overflow-auto scroll-thin">
        {tab === 'log' && <Log graph={graph} states={states} result={result} busy={busy} onSelectStep={onSelectStep} />}
        {tab === 'outputs' && <Outputs outputs={result?.outputs ?? {}} graph={graph} />}
        {tab === 'problems' && (issues.length ? (
          <div className="divide-y divide-line">{issues.map((i, n) => (
            <button key={n} type="button" onClick={() => i.step && onSelectStep(i.step)} className="flex w-full items-start gap-2 px-3 py-1.5 text-left text-xs hover:bg-raised">
              <Icon name={i.level === 'error' ? 'CircleX' : 'TriangleAlert'} size={13} className={cn('mt-0.5 shrink-0', i.level === 'error' ? 'text-danger' : 'text-warn')} />
              <span className="text-fg-muted">{i.message}</span>
            </button>))}</div>
        ) : <Empty icon="CircleCheck" title="No problems found" hint="The workflow is ready to run." />)}
        {tab === 'history' && <History workflowId={workflowId} refresh={historyKey} onRerun={onRerun} onShow={onShowRecord} />}
      </div>
    </div>
  );
}

/** The run, step by step (#28): each step in the order it started, numbered, with its time and a look at its result or its error. */
function Log({ graph, states, result, busy, onSelectStep }: { graph: Graph; states: Record<string, StepState>; result?: RunResult | null; busy: boolean; onSelectStep(id: string): void }) {
  const list = graph.steps.filter((s) => states[s.id] && states[s.id].status !== 'pending').sort((a, b) => (states[a.id].startedAt ?? Infinity) - (states[b.id].startedAt ?? Infinity));
  if (!list.length) return <Empty icon="Play" title={result?.error ? 'The run did not start' : 'No run yet'} hint={result?.error ? <span className="whitespace-pre-wrap text-danger">{result.error}</span> : <>Press <b>Run</b> or ⌘↵. Each step's status, time and result appear here, one by one.</>} />;
  const progress = runProgress(graph, states, busy);
  return (
    <div className="divide-y divide-line" data-testid="run-log">
      {progress && <div role="status" className={cn('px-3 py-1.5 text-2xs font-medium', !busy && result?.status === 'failed' ? 'text-danger' : 'text-fg-muted')}>{progress}</div>}
      {result?.error && <div className="bg-danger/[0.06] px-3 py-1.5 font-mono text-2xs text-danger">{result.error}</div>}
      {list.map((s, n) => {
        const st = states[s.id];
        const look = st.status === 'done' ? preview(st.outputs) : '';
        return (
          <button key={s.id} type="button" onClick={() => onSelectStep(s.id)} className={cn('flex w-full items-start gap-2 px-3 py-1.5 text-left hover:bg-raised', st.status === 'failed' && 'bg-danger/[0.04]')}>
            <span className="mt-px w-4 shrink-0 text-right font-mono text-2xs text-fg-subtle">{n + 1}</span>
            <Icon name={icon(st.status)} size={13} className={cn('mt-0.5 shrink-0', tone(st.status), st.status === 'running' && 'animate-spin')} aria-label={st.status} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2 text-xs"><span className="font-medium text-fg">{s.name}</span><span className="font-mono text-2xs text-fg-subtle">{s.id}</span>
                {st.attempts && st.attempts > 1 && <span className="text-2xs text-warn">{st.attempts} attempts</span>}
                <span className="ml-auto font-mono text-2xs text-fg-subtle">{st.ms !== undefined ? `${Math.round(st.ms)} ms` : ''}</span></div>
              {st.error && <div className="whitespace-pre-wrap break-words font-mono text-2xs text-danger">{st.error}</div>}
              {look && <div className="truncate font-mono text-2xs text-fg-muted" title={look}><span className="text-fg-subtle">result: </span>{look}</div>}
              {st.note && <div className="text-2xs text-fg-subtle">{st.note}</div>}
              {st.logs.map((l, i) => <div key={i} className="font-mono text-2xs text-fg-muted">{l}</div>)}
            </div>
          </button>
        );
      })}
    </div>
  );
}

function Outputs({ outputs, graph }: { outputs: Record<string, unknown>; graph: Graph }) {
  const keys = Object.keys(outputs);
  const [cur, setCur] = useState('');
  const key = keys.includes(cur) ? cur : keys[0];
  if (!key) return <Empty icon="LogOut" title="No outputs yet" hint="Add a Workflow output step and run the workflow." />;
  const output = valueToOutput(outputs[key], key);
  const acts = outputActions(output);
  const step = graph.steps.find((s) => s.id === key);
  return (
    <div className="flex h-full min-h-[160px] flex-col">
      <div className="flex items-center gap-1.5 border-b border-line px-2 py-1">
        {keys.length > 1 ? <div className="w-48"><Select value={key} onChange={setCur} choices={keys.map((k) => ({ value: k, label: graph.steps.find((s) => s.id === k)?.name ?? k }))} /></div> : <span className="text-xs font-medium">{step?.name ?? key}</span>}
        <span className="ml-auto" />
        {acts.copy && <IconButton label="Copy" icon="Copy" onClick={acts.copy} />}
        {acts.save && <IconButton label="Download" icon="Download" onClick={acts.save} />}
      </div>
      <div className="min-h-0 flex-1"><OutputView output={output} /></div>
    </div>
  );
}

function History({ workflowId, refresh, onRerun, onShow }: { workflowId: string; refresh: number; onRerun(r: RunRecord): void; onShow(r: RunRecord): void }) {
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => { let live = true; listRuns(workflowId).then((r) => { if (live) setRuns(r); }).catch(() => undefined); return () => { live = false; }; }, [workflowId, refresh, tick]);
  if (!runs.length) return <Empty icon="History" title="No runs saved yet" hint="The last 25 runs of this workflow are kept on this device." />;
  return (
    <div>
      <div className="flex items-center justify-between border-b border-line px-3 py-1 text-2xs text-fg-subtle">
        <span>Last {runs.length} runs, kept on this device. Large values are shortened and files kept as names only.</span>
        <Button variant="ghost" onClick={async () => { await clearRuns(workflowId); setTick((t) => t + 1); }}>Clear</Button>
      </div>
      <div className="divide-y divide-line">
        {runs.map((r) => (
          <div key={r.id} className="flex items-center gap-2 px-3 py-1.5 text-xs">
            <Icon name={icon(r.status)} size={13} className={tone(r.status)} />
            <span className="text-fg">{new Date(r.startedAt).toLocaleString()}</span>
            <span className="font-mono text-2xs text-fg-subtle">{Math.round(r.ms)} ms</span>
            {r.scope !== 'all' && <Badge>{r.scope.replace(':', ' ')}</Badge>}
            {r.error && <span className="min-w-0 flex-1 truncate text-2xs text-danger" title={r.error}>{r.error}</span>}
            <span className="ml-auto" />
            <Button variant="ghost" onClick={() => onShow(r)}><Icon name="Eye" size={12} />Show</Button>
            <Button variant="ghost" onClick={() => onRerun(r)}><Icon name="RotateCcw" size={12} />Run again</Button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The form shown before a run when the workflow has inputs. */
export function RunForm({ open, onOpenChange, inputs, values, onRun }: {
  open: boolean; onOpenChange(v: boolean): void; inputs: Step[]; values: Record<string, unknown>; onRun(values: Record<string, unknown>): void;
}) {
  const [v, setV] = useState<Record<string, unknown>>(values);
  useEffect(() => { if (open) setV(values); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (id: string, x: unknown) => setV((o) => ({ ...o, [id]: x }));
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/40" />
        <Dialog.Content aria-describedby={undefined} className="fixed left-1/2 top-[10%] z-[81] flex max-h-[80vh] w-[520px] max-w-[94vw] -translate-x-1/2 flex-col overflow-hidden rounded-xl bg-raised shadow-pop"
          onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); onRun(v); } }}>
          <div className="flex h-10 items-center border-b border-line px-4"><Dialog.Title className="text-[13px] font-semibold">Run with these inputs</Dialog.Title></div>
          <div className="min-h-0 flex-1 space-y-3 overflow-auto p-4 scroll-thin">
            {inputs.map((s) => {
              const t = s.settings.type ?? 'text';
              const label = `${s.settings.label || s.name || s.id}${s.settings.required ? ' *' : ''}`;
              const cur = v[s.id];
              let control: React.ReactNode;
              if (t === 'file' || t === 'files') {
                const list = (Array.isArray(cur) ? cur : []) as File[];
                control = (
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <input type="file" multiple={t === 'files'} aria-label={label} onChange={(e) => set(s.id, [...(e.target.files ?? [])])} className="block min-w-0 flex-1 text-xs text-fg-muted file:mr-2 file:rounded-md file:border file:border-line file:bg-panel file:px-2 file:py-1 file:text-xs file:text-fg" />
                      <Button variant="ghost" onClick={async () => {
                        try { const f = await openFromCloud(); if (f) set(s.id, t === 'files' ? [...list, f.file] : [f.file]); } catch (e) { toast.error((e as Error).message); }
                      }}><Icon name="Cloud" size={13} />From cloud</Button>
                    </div>
                    {list.length > 0 && <div className="text-2xs text-fg-subtle">{list.map((f) => `${f.name} (${formatBytes(f.size)})`).join(', ')}</div>}
                  </div>
                );
              } else if (t === 'boolean') control = <Switch checked={cur === true || cur === 'true'} onChange={(x) => set(s.id, x)} />;
              else if (t === 'choice') {
                const choices = String(s.settings.choices ?? '').split(',').map((x) => x.trim()).filter(Boolean);
                control = <Select value={String(cur ?? s.settings.default ?? choices[0] ?? '')} onChange={(x) => set(s.id, x)} choices={choices.map((c) => ({ value: c, label: c }))} />;
              } else if (t === 'number') control = <TextInput aria-label={label} inputMode="decimal" value={String(cur ?? '')} placeholder={String(s.settings.default ?? '')} onChange={(e) => set(s.id, e.target.value)} />;
              else control = <textarea aria-label={label} rows={t === 'json' || t === 'table' ? 6 : 3} value={String(cur ?? '')} placeholder={String(s.settings.default ?? '')} onChange={(e) => set(s.id, e.target.value)}
                className="w-full resize-y rounded-md border border-line bg-panel px-2 py-1.5 font-mono text-xs text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none" />;
              return (
                <label key={s.id} className="block space-y-1">
                  <span className="flex items-baseline gap-2 text-xs font-medium text-fg">{label}<span className="font-mono text-2xs font-normal text-fg-subtle">{s.id} · {t}</span></span>
                  {control}
                  {t !== 'file' && t !== 'files' && <span className="block text-2xs text-fg-subtle">Empty uses the default.</span>}
                </label>
              );
            })}
          </div>
          <div className="flex justify-end gap-2 border-t border-line px-4 py-2.5">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => onRun(v)}><Icon name="Play" size={13} />Run</Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
