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
  problems: string[];
  onOpenBody?: () => void;
}
export interface NoteNodeData extends Record<string, unknown> { text: string; onText: (t: string) => void }

export type StepNodeT = Node<StepNodeData, 'step'>;
export type NoteNodeT = Node<NoteNodeData, 'note'>;

const ROW = 20, HEAD = 44;
export const TYPE_COLOUR: Record<string, string> = { text: '#60a5fa', json: '#f59e0b', table: '#34d399', files: '#c084fc', number: '#f472b6', boolean: '#22d3ee', any: '#94a3b8' };

const statusCls: Record<StepStatus, string> = {
  pending: 'border-line', running: 'border-info ring-2 ring-info/30', done: 'border-ok/70', skipped: 'border-line opacity-60 border-dashed', failed: 'border-danger ring-2 ring-danger/25',
};
const statusIcon: Partial<Record<StepStatus, [string, string]>> = { running: ['LoaderCircle', 'text-info animate-spin'], done: ['CircleCheck', 'text-ok'], failed: ['CircleX', 'text-danger'], skipped: ['CircleSlash', 'text-fg-subtle'] };

function StepNodeView({ data, selected }: NodeProps<StepNodeT>) {
  const rows = Math.max(data.inputs.length, data.outputs.length, 1);
  const st = data.status;
  const si = st ? statusIcon[st] : undefined;
  return (
    <div className={cn('w-[220px] rounded-lg border bg-panel text-left shadow-sm transition-shadow', st ? statusCls[st] : 'border-line', selected && 'outline outline-2 outline-offset-2 outline-accent', data.step.disabled && 'opacity-50')}
      style={{ height: HEAD + rows * ROW + 8 }} title={data.error ?? data.note ?? ''} data-testid={`node-${data.step.id}`}>
      <div className="flex h-[44px] items-center gap-2 border-b border-line px-2.5">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-accent/10 text-accent"><Icon name={data.icon} size={13} /></span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-medium text-fg">{data.title}</div>
          <div className="truncate font-mono text-[10px] text-fg-subtle">{data.subtitle}</div>
        </div>
        {data.problems.length > 0 && <Icon name="TriangleAlert" size={13} className="shrink-0 text-warn" aria-label={data.problems.join('\n')} />}
        {data.step.pinned && <Icon name="Pin" size={12} className="shrink-0 text-info" aria-label="Pinned data" />}
        {si && <Icon name={si[0]} size={13} className={cn('shrink-0', si[1])} aria-label={st} />}
      </div>
      {data.onOpenBody && (
        <button type="button" onClick={(e) => { e.stopPropagation(); data.onOpenBody!(); }} className="nodrag absolute -bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-line bg-raised px-2 py-0.5 text-[10px] text-fg-muted hover:text-accent">
          Open loop body
        </button>
      )}
      {data.inputs.map((p, i) => (
        <div key={`i-${p.id}`} className="absolute left-0 flex items-center pl-2.5 text-[10px] text-fg-muted" style={{ top: HEAD + 4 + i * ROW, height: ROW }}>
          <Handle type="target" position={Position.Left} id={`in:${p.id}`} style={{ top: ROW / 2, background: TYPE_COLOUR[p.type], width: 9, height: 9, left: 0, border: '2px solid rgb(var(--panel))' }} />
          <span className="max-w-[92px] truncate" title={`${p.label} (${p.type})${p.required ? ', required' : ''}`}>{p.label}{p.required ? ' *' : ''}</span>
        </div>
      ))}
      {data.outputs.map((p, i) => (
        <div key={`o-${p.id}`} className="absolute right-0 flex items-center justify-end pr-2.5 text-[10px] text-fg-muted" style={{ top: HEAD + 4 + i * ROW, height: ROW }}>
          <span className={cn('max-w-[100px] truncate', p.primary && 'font-medium text-fg')} title={`${p.label} (${p.type})`}>{p.label}</span>
          <Handle type="source" position={Position.Right} id={`out:${p.id}`} style={{ top: ROW / 2, background: TYPE_COLOUR[p.type], width: 9, height: 9, right: 0, left: 'auto', border: '2px solid rgb(var(--panel))' }} />
        </div>
      ))}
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
