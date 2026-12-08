/** Side panel for the selected step: settings, input bindings, error handling and its last run. */
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Badge, Button, Icon, IconButton, Segmented, Select, Switch, TextInput } from '~/components/ui';
import { OutputView, outputActions } from '~/workbench/OutputView';
import { PaneHead } from '~/workbench/Workbench';
import { cn } from '~/lib/util';
import { stepPorts, type Issue, type StepState } from '../engine';
import { STEP_ID, type Graph, type Step, type Workflow } from '../model';
import { HOSTED } from '~/platform/hosted';
import { getKind, settingSpecs, type Catalog, type SettingSpec } from '../steps';
import { getPath, setPath } from '../ops';
import type { Field } from '../runlog';
import { valueToOutput } from '../values';
import { ExprField } from './ExprField';

const CodeEditor = lazy(() => import('~/workbench/CodeEditor'));

export interface InspectorProps {
  graph: Graph;
  step: Step;
  cat: Catalog;
  fields: (perItem?: boolean) => Field[];
  last?: StepState;
  issues: Issue[];
  workflows: Workflow[];
  busy: boolean;
  onChange(next: Step): void;
  onRename(to: string): string | undefined;
  onRunFrom(): void;
  onRunOnly(): void;
  onDelete(): void;
  onDisconnect(edgeId: string): void;
  onOpenBody?(): void;
}

/**
 * One setting with its label. `group` is for a code editor: inside a <label>, the browser hands every click
 * in the editor to the label's control and Monaco never receives the typed text, so it gets a named group.
 */
function Row({ label, help, children, group }: { label: string; help?: string; children: React.ReactNode; group?: boolean }) {
  const Tag = group ? 'div' : 'label';
  return (
    <Tag className="block space-y-1" {...(group ? { role: 'group', 'aria-label': label } : {})}>
      <span className="text-2xs font-medium text-fg-muted">{label}</span>
      {children}
      {help && <span className="block text-2xs leading-snug text-fg-subtle">{help}</span>}
    </Tag>
  );
}

export function Inspector(p: InspectorProps) {
  const { step, cat } = p;
  const kind = getKind(step.kind);
  const [tab, setTab] = useState<'settings' | 'run'>('settings');
  const [idDraft, setIdDraft] = useState(step.id);
  const [idError, setIdError] = useState<string>();
  useEffect(() => { setIdDraft(step.id); setIdError(undefined); }, [step.id]);
  const ports = stepPorts(step, cat);
  const specs = kind ? settingSpecs(kind, step, cat) : [];
  const hit = step.kind === 'tool' ? cat.mode(step.settings.tool) : undefined;
  const set = (patch: Partial<Step>) => p.onChange({ ...step, ...patch });
  const setSetting = (id: string, v: unknown) => set({ settings: setPath(step.settings, id, v) });
  const perItem = step.kind === 'filter' || step.kind === 'map';
  const fields = useMemo(() => p.fields(false), [p.fields]); // eslint-disable-line react-hooks/exhaustive-deps
  const itemFields = useMemo(() => (perItem ? p.fields(true) : fields), [p.fields, perItem, fields]); // eslint-disable-line react-hooks/exhaustive-deps

  const renderSetting = (s: SettingSpec) => {
    if (s.showIf && !s.showIf(step.kind === 'tool' ? step.settings.opt ?? {} : step.settings)) return null;
    const raw = getPath(step.settings, s.id);
    const v = raw ?? s.default;
    const asText = typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v);
    const isTemplate = typeof raw === 'string' && raw.includes('{{');
    let control: React.ReactNode;
    switch (s.kind) {
      case 'code':
        control = <div className="h-56 overflow-hidden rounded-md border border-line"><Suspense fallback={null}><CodeEditor value={asText} onChange={(x) => setSetting(s.id, x)} language={s.language} /></Suspense></div>;
        break;
      case 'toggle':
      case 'select': {
        const fixed = s.kind === 'toggle'
          ? <Switch checked={raw === undefined ? !!s.default : raw === true || raw === 'true'} onChange={(x) => setSetting(s.id, x)} />
          : <Select value={asText || String(s.choices?.[0]?.value ?? '')} onChange={(x) => setSetting(s.id, x)} choices={s.choices ?? []} />;
        control = isTemplate ? <ExprField value={asText} onChange={(x) => setSetting(s.id, x)} fields={fields} label={s.label} />
          : <div className="flex items-center gap-1.5"><div className="min-w-0 flex-1">{fixed}</div>
            <IconButton label="Use a template instead" icon="Braces" onClick={() => setSetting(s.id, '{{}}')} /></div>;
        break;
      }
      case 'workflow':
        control = <Select value={asText} onChange={(x) => setSetting(s.id, x)} choices={p.workflows.map((w) => ({ value: w.id, label: w.name }))} />;
        break;
      case 'expr':
        control = <ExprField value={asText} onChange={(x) => setSetting(s.id, x)} fields={itemFields} expression multiline={asText.includes('\n') || s.id === 'assertions' || s.id === 'checks' || s.id === 'template'} placeholder={s.placeholder} label={s.label} rows={2} />;
        break;
      default:
        control = <ExprField value={asText} onChange={(x) => setSetting(s.id, s.kind === 'number' && x !== '' && !x.includes('{') && !Number.isNaN(Number(x)) ? Number(x) : x)} fields={fields}
          multiline={s.kind === 'textarea'} placeholder={s.placeholder} label={s.label} mono={s.kind !== 'text' || s.id === 'url'} />;
    }
    return <Row key={s.id} label={s.label} help={s.help} group={s.kind === 'code'}>{control}</Row>;
  };

  const incoming = (port: string) => p.graph.edges.find((e) => e.to.step === step.id && e.to.port === port);
  const myIssues = p.issues.filter((i) => i.step === step.id);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PaneHead title="Step" right={<>
        <IconButton label="Run from this step" icon="StepForward" onClick={p.onRunFrom} disabled={p.busy} />
        <IconButton label="Run only this step (earlier steps keep their last output)" icon="Play" onClick={p.onRunOnly} disabled={p.busy} />
        <IconButton label="Delete step" icon="Trash2" onClick={p.onDelete} />
      </>}>
        <Segmented value={tab} onChange={setTab} items={[{ value: 'settings', label: 'Settings' }, { value: 'run', label: 'Last run' }]} />
      </PaneHead>
      {tab === 'settings' ? (
        <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3 scroll-thin">
          <div className="flex items-start gap-2 rounded-lg border border-line bg-raised/50 p-2">
            <Icon name={kind?.icon ?? 'Box'} size={15} className="mt-0.5 shrink-0 text-accent" />
            <div className="min-w-0 text-2xs leading-snug text-fg-muted">
              <div className="text-xs font-medium text-fg">{hit ? `${hit.mode.name} (${hit.tool.name})` : kind?.label ?? step.kind}</div>
              {hit?.mode.description ?? kind?.description}
              {hit?.mode.runsOn === 'backend' && <div className="mt-1"><Badge tone="info">Needs the backend</Badge></div>}
              {kind?.needsEngine && <div className="mt-1"><Badge tone={HOSTED ? 'warn' : 'info'}>{HOSTED ? 'Runs in the desktop app, not on the web' : 'Runs in the desktop app and VS Code'}</Badge></div>}
            </div>
          </div>
          {myIssues.map((i, n) => <div key={n} className={cn('rounded-md border px-2 py-1.5 text-2xs', i.level === 'error' ? 'border-danger/40 bg-danger/[0.06] text-danger' : 'border-warn/40 bg-warn/[0.06] text-warn')}>{i.message}</div>)}
          <Row label="Name"><TextInput value={step.name} onChange={(e) => set({ name: e.target.value })} aria-label="Step name" /></Row>
          <Row label={step.kind === 'input' ? 'Input name (used as {{inputs.name}})' : 'Step id (used as {{steps.id}})'} help={idError}>
            <TextInput value={idDraft} aria-label="Step id" className={cn('font-mono', idError && 'border-danger/60')}
              onChange={(e) => setIdDraft(e.target.value)}
              onBlur={() => { if (idDraft === step.id) return; if (!STEP_ID.test(idDraft)) { setIdError('Use letters, digits and _, not starting with a digit.'); return; } setIdError(p.onRename(idDraft)); }}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
          </Row>
          {step.kind === 'foreach' && p.onOpenBody && <Button onClick={p.onOpenBody}><Icon name="SquareArrowOutUpRight" size={13} />Open loop body ({step.body?.steps.length ?? 0} steps)</Button>}

          {ports.inputs.length > 0 && <div className="eyebrow pt-1">Inputs</div>}
          {ports.inputs.map((port) => {
            const e = incoming(port.id);
            const from = e && p.graph.steps.find((s) => s.id === e.from.step);
            return (
              <Row key={port.id} label={`${port.label}${port.required ? ' (required)' : ''} · ${port.type}`} help={port.hint}>
                {e ? (
                  <div className="flex items-center gap-2 rounded-md border border-line bg-raised px-2 py-1 text-xs">
                    <Icon name="Cable" size={12} className="text-accent" />
                    <span className="truncate font-mono">{from?.name ?? e.from.step} . {e.from.port}</span>
                    <IconButton className="ml-auto" label="Disconnect" icon="Unlink" onClick={() => p.onDisconnect(e.id)} />
                  </div>
                ) : (
                  <ExprField value={typeof step.inputs[port.id] === 'string' ? step.inputs[port.id] : step.inputs[port.id] === undefined ? '' : JSON.stringify(step.inputs[port.id])}
                    onChange={(x) => set({ inputs: { ...step.inputs, [port.id]: x } })} fields={fields} multiline={port.type !== 'number' && port.type !== 'boolean'} rows={2} mono
                    placeholder={port.type === 'files' ? 'Connect a step that gives files' : 'A value, or {{steps.name.output}}'} label={port.label} />
                )}
              </Row>
            );
          })}

          {specs.length > 0 && <div className="eyebrow pt-1">Settings</div>}
          {specs.map(renderSetting)}

          {step.kind !== 'input' && step.kind !== 'output' && step.kind !== 'value' && (
            <details className="rounded-lg border border-line p-2 [&_summary]:cursor-pointer">
              <summary className="text-xs font-medium text-fg">Errors, retries and timeout</summary>
              <div className="mt-2 space-y-3">
                <Row label="When this step fails" help="Follow the error port: the step gets an On error output port; connect what should happen instead.">
                  <Select value={step.onError ?? 'stop'} onChange={(v) => set({ onError: v as Step['onError'] })} choices={[{ value: 'stop', label: 'Stop the run' }, { value: 'continue', label: 'Carry on (skip what needs it)' }, { value: 'branch', label: 'Follow the error port' }]} />
                </Row>
                <div className="grid grid-cols-3 gap-2">
                  <Row label="Attempts"><TextInput type="number" min={1} max={10} value={step.retry?.attempts ?? 1} onChange={(e) => set({ retry: { attempts: Math.max(1, Math.min(10, Number(e.target.value) || 1)), delayMs: step.retry?.delayMs ?? 1000, backoff: step.retry?.backoff ?? 2 } })} aria-label="Attempts" /></Row>
                  <Row label="Wait (ms)"><TextInput type="number" min={0} value={step.retry?.delayMs ?? 1000} onChange={(e) => set({ retry: { attempts: step.retry?.attempts ?? 1, delayMs: Math.max(0, Number(e.target.value) || 0), backoff: step.retry?.backoff ?? 2 } })} aria-label="Wait between attempts" /></Row>
                  <Row label="Backoff ×"><TextInput type="number" min={1} step={0.5} value={step.retry?.backoff ?? 2} onChange={(e) => set({ retry: { attempts: step.retry?.attempts ?? 1, delayMs: step.retry?.delayMs ?? 1000, backoff: Math.max(1, Number(e.target.value) || 1) } })} aria-label="Backoff" /></Row>
                </div>
                <Row label="Timeout (seconds, empty for none)">
                  <TextInput type="number" min={0} value={step.timeoutMs ? step.timeoutMs / 1000 : ''} onChange={(e) => set({ timeoutMs: Number(e.target.value) > 0 ? Number(e.target.value) * 1000 : undefined })} aria-label="Timeout" />
                </Row>
                <label className="flex items-center justify-between text-xs text-fg-muted">Turned off (skipped in runs)<Switch checked={!!step.disabled} onChange={(v) => set({ disabled: v || undefined })} /></label>
              </div>
            </details>
          )}
        </div>
      ) : <LastRun step={step} last={p.last} onPin={(out) => set({ pinned: out })} />}
    </div>
  );
}

function LastRun({ step, last, onPin }: { step: Step; last?: StepState; onPin(out: Record<string, unknown> | undefined): void }) {
  const [side, setSide] = useState<'outputs' | 'inputs' | 'log'>('outputs');
  const values = side === 'inputs' ? last?.inputs : last?.outputs;
  const keys = Object.keys(values ?? {}).filter((k) => typeof values![k] !== 'symbol');
  const [port, setPort] = useState<string>('');
  const cur = keys.includes(port) ? port : keys[0];
  const output = cur !== undefined ? valueToOutput(values![cur], cur) : undefined;
  const acts = outputActions(output);
  if (!last || last.status === 'pending') return <div className="p-4 text-xs text-fg-subtle">This step has not run yet. Run the workflow, or use Run only this step.</div>;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-1 border-b border-line p-2 text-2xs text-fg-muted">
        <div className="flex items-center gap-2">
          <Badge tone={last.status === 'failed' ? 'warn' : last.status === 'done' ? 'accent' : 'muted'}>{last.status}</Badge>
          {last.ms !== undefined && <span className="font-mono">{Math.round(last.ms)} ms</span>}
          {last.attempts && last.attempts > 1 && <span>{last.attempts} attempts</span>}
          <span className="ml-auto" />
          {step.pinned ? <Button variant="ghost" onClick={() => onPin(undefined)}><Icon name="PinOff" size={12} />Unpin</Button>
            : last.status === 'done' && last.outputs && <Button variant="ghost" onClick={() => onPin(Object.fromEntries(Object.entries(last.outputs!).filter(([, v]) => typeof v !== 'symbol')))} title="Use this output in later runs instead of running the step"><Icon name="Pin" size={12} />Pin output</Button>}
        </div>
        {last.note && <div>{last.note}</div>}
        {last.error && <div className="whitespace-pre-wrap break-words font-mono text-danger">{last.error}</div>}
      </div>
      <div className="flex items-center gap-1.5 border-b border-line px-2 py-1">
        <Segmented value={side} onChange={setSide} items={[{ value: 'outputs', label: 'Output' }, { value: 'inputs', label: 'Input' }, { value: 'log', label: `Log (${last.logs.length})` }]} />
        {side !== 'log' && keys.length > 1 && <div className="w-32"><Select value={cur ?? ''} onChange={setPort} choices={keys.map((k) => ({ value: k, label: k }))} /></div>}
        <span className="ml-auto" />
        {side !== 'log' && acts.copy && <IconButton label="Copy" icon="Copy" onClick={acts.copy} />}
        {side !== 'log' && acts.save && <IconButton label="Download" icon="Download" onClick={acts.save} />}
      </div>
      <div className="min-h-[160px] flex-1">
        {side === 'log' ? <pre className="h-full overflow-auto whitespace-pre-wrap p-2 font-mono text-2xs text-fg-muted scroll-thin">{last.logs.join('\n') || 'Nothing logged.'}</pre>
          : output ? <OutputView output={output} /> : <div className="p-4 text-xs text-fg-subtle">No values.</div>}
      </div>
    </div>
  );
}
