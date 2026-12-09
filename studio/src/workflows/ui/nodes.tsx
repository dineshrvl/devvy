import { memo } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { Icon } from '~/components/ui';
import { cn } from '~/lib/util';
import type { PortSpec, Step } from '../model';
import type { StepStatus } from '../engine';

export interface StepNodeData extends Record<string, unknown> {
  step: Step;
  title: string;
  subtitle: string;
  icon: string;
  inputs: PortSpec[];
  outputs: PortSpec[];
  status?: StepStatus;
  ms?: number;
  error?: string;
  note?: string;
  /** Problems found before running (validate): errors stop a run, warnings do not. */
  problems: { level: 'error' | 'warning'; message: string }[];
  onOpenBody?: () => void;
}
export interface NoteNodeData extends Record<string, unknown> { text: string; onText: (t: string) => void }

export type StepNodeT = Node<StepNodeData, 'step'>;
export type NoteNodeT = Node<NoteNodeData, 'note'>;

const ROW = 20, HEAD = 44, LABELS = 16, FOOT = 50;

/** What the node shows under its ports: why it failed, else the first problem to fix before running (#28). */
export function nodeMessage(d: Pick<StepNodeData, 'status' | 'error' | 'problems'>): { tone: 'danger' | 'warn'; title: string; text: string } | undefined {
  if (d.status === 'failed' && d.error) return { tone: 'danger', title: 'Failed', text: d.error };
  const p = d.problems.find((x) => x.level === 'error') ?? d.problems[0];
  return p ? { tone: p.level === 'error' ? 'danger' : 'warn', title: p.level === 'error' ? 'Fix before running' : 'Check', text: p.message } : undefined;
}

/** The node's height: header, the Inputs/Outputs labels, one row per port, and the message if any. */
export const nodeHeight = (d: Pick<StepNodeData, 'inputs' | 'outputs' | 'status' | 'error' | 'problems'>) =>
  HEAD + LABELS + Math.max(d.inputs.length, d.outputs.length, 1) * ROW + 8 + (nodeMessage(d) ? FOOT : 0);
export const TYPE_COLOUR: Record<string, string> = { text: '#60a5fa', json: '#f59e0b', table: '#34d399', files: '#c084fc', number: '#f472b6', boolean: '#22d3ee', any: '#94a3b8' };

const statusCls: Record<StepStatus, string> = {
  pending: 'border-line', running: 'border-info ring-2 ring-info/30', done: 'border-ok/70', skipped: 'border-line opacity-60 border-dashed', failed: 'border-danger ring-2 ring-danger/25',
};
const statusIcon: Partial<Record<StepStatus, [string, string]>> = { running: ['LoaderCircle', 'text-info animate-spin'], done: ['CircleCheck', 'text-ok'], failed: ['CircleX', 'text-danger'], skipped: ['CircleSlash', 'text-fg-subtle'] };

function StepNodeView({ data, selected }: NodeProps<StepNodeT>) {
  const st = data.status;
  const si = st ? statusIcon[st] : undefined;
  const msg = nodeMessage(data);
  const top = HEAD + LABELS;
  return (
    <div className={cn('w-[240px] rounded-lg border bg-panel text-left shadow-sm transition-shadow', st ? statusCls[st] : 'border-line', selected && 'outline outline-2 outline-offset-2 outline-accent', data.step.disabled && 'opacity-50')}
      style={{ height: nodeHeight(data) }} title={data.note ?? ''} data-testid={`node-${data.step.id}`}>
      <div className="flex h-[44px] items-center gap-2 border-b border-line px-2.5">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-accent/10 text-accent"><Icon name={data.icon} size={13} /></span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-medium text-fg">{data.title}</div>
          <div className="truncate font-mono text-[10px] text-fg-subtle">{data.subtitle}</div>
        </div>
        {data.problems.length > 0 && <Icon name="TriangleAlert" size={13} className="shrink-0 text-warn" aria-label={data.problems.map((p) => p.message).join('\n')} />}
        {data.step.pinned && <Icon name="Pin" size={12} className="shrink-0 text-info" aria-label="Pinned data" />}
        {si && <Icon name={si[0]} size={13} className={cn('shrink-0', si[1])} aria-label={st} />}
      </div>
      {data.onOpenBody && (
        <button type="button" onClick={(e) => { e.stopPropagation(); data.onOpenBody!(); }} className="nodrag absolute -bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-line bg-raised px-2 py-0.5 text-[10px] text-fg-muted hover:text-accent">
          Open loop body
        </button>
      )}
      {/* Which dots take data in and which give it out (#28). */}
      <div className="absolute inset-x-0 flex items-center justify-between px-2.5 text-[9px] font-medium uppercase tracking-wider text-fg-subtle" style={{ top: HEAD + 2, height: LABELS - 2 }} aria-hidden>
        <span>{data.inputs.length ? 'Inputs' : ''}</span><span>{data.outputs.length ? 'Outputs' : ''}</span>
      </div>
      {data.inputs.map((p, i) => (
        <div key={`i-${p.id}`} className="absolute left-0 flex items-center pl-2.5 text-[10px] text-fg-muted" style={{ top: top + i * ROW, height: ROW }}>
          <Handle type="target" position={Position.Left} id={`in:${p.id}`} aria-label={`Input ${p.label} (${p.type})`} title={`Input: ${p.label} (${p.type})${p.required ? ', required' : ''}`}
            style={{ top: ROW / 2, background: TYPE_COLOUR[p.type], width: 9, height: 9, left: 0, border: '2px solid rgb(var(--panel))' }} />
          <span className="max-w-[104px] truncate" title={`${p.label} (${p.type})${p.required ? ', required' : ''}`}>{p.label}{p.required ? ' *' : ''}<span className="ml-1 text-fg-subtle">{p.type}</span></span>
        </div>
      ))}
      {data.outputs.map((p, i) => (
        <div key={`o-${p.id}`} className="absolute right-0 flex items-center justify-end pr-2.5 text-[10px] text-fg-muted" style={{ top: top + i * ROW, height: ROW }}>
          <span className={cn('max-w-[110px] truncate', p.primary && 'font-medium text-fg')} title={`${p.label} (${p.type})`}><span className="mr-1 font-normal text-fg-subtle">{p.type}</span>{p.label}</span>
          <Handle type="source" position={Position.Right} id={`out:${p.id}`} aria-label={`Output ${p.label} (${p.type})`} title={`Output: ${p.label} (${p.type})`}
            style={{ top: ROW / 2, background: TYPE_COLOUR[p.type], width: 9, height: 9, right: 0, left: 'auto', border: '2px solid rgb(var(--panel))' }} />
        </div>
      ))}
      {msg && (
        <div role={msg.tone === 'danger' ? 'alert' : 'note'} data-testid={`node-message-${data.step.id}`} title={msg.text}
          className={cn('absolute inset-x-1.5 bottom-1.5 overflow-hidden rounded-md border px-2 py-1 text-[10px] leading-snug', msg.tone === 'danger' ? 'border-danger/40 bg-danger/[0.08] text-danger' : 'border-warn/40 bg-warn/[0.08] text-fg-muted')}
          style={{ height: FOOT - 8 }}>
          <span className="font-semibold">{msg.title}: </span><span className="break-words">{msg.text}</span>
        </div>
      )}
      {data.ms !== undefined && st === 'done' && <span className="absolute -top-4 right-1 font-mono text-[9px] text-fg-subtle">{data.ms < 1 ? '<1' : Math.round(data.ms)} ms</span>}
    </div>
  );
}

function NoteNodeView({ data, selected }: NodeProps<NoteNodeT>) {
  return (
    <div className={cn('w-[220px] rounded-md border border-warn/40 bg-warn/10 p-2 shadow-sm', selected && 'outline outline-2 outline-offset-2 outline-accent')}>
      <textarea aria-label="Note" value={data.text} onChange={(e) => data.onText(e.target.value)} placeholder="Note"
        className="nodrag h-20 w-full resize-y bg-transparent text-xs leading-snug text-fg placeholder:text-fg-subtle focus:outline-none" />
    </div>
  );
}

export const nodeTypes = { step: memo(StepNodeView), note: memo(NoteNodeView) };
