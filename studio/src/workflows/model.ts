/**
 * Workflow model. Plain data: no React, no DOM. A workflow is a directed acyclic graph of
 * steps. Each step has typed input and output ports; edges join an output port to an input port.
 * Inputs without an edge take a literal or a template such as {{steps.fetch.output.body}}.
 */

/** What travels on an edge. 'any' accepts everything and is never converted. */
export type DataType = 'text' | 'json' | 'table' | 'files' | 'number' | 'boolean' | 'any';

export const DATA_TYPES: DataType[] = ['text', 'json', 'table', 'files', 'number', 'boolean', 'any'];

export interface PortSpec {
  id: string;
  label: string;
  type: DataType;
  /** An input that must have an edge or a value before the workflow can run. */
  required?: boolean;
  /** The main output: what {{steps.<id>.output}} refers to. */
  primary?: boolean;
  hint?: string;
}

export interface Edge {
  id: string;
  from: { step: string; port: string };
  to: { step: string; port: string };
}

export interface RetryPolicy { attempts: number; delayMs: number; backoff: number }

export interface Step {
  /** Slug used in expressions ({{steps.<id>...}}). Unique in its workflow. */
  id: string;
  kind: string;
  name: string;
  /** Settings by id. String values may contain {{templates}}. */
  settings: Record<string, any>;
  /** Values for input ports that have no edge. Strings may contain {{templates}}. */
  inputs: Record<string, any>;
  position: { x: number; y: number };
  retry?: RetryPolicy;
  /** What happens when the step fails: stop the run, carry on, or follow the step's error port. */
  onError?: 'stop' | 'continue' | 'branch';
  timeoutMs?: number;
  disabled?: boolean;
  /** Fixed outputs used instead of running the step (pinned data). Kept on this device only. */
  pinned?: Record<string, unknown>;
  /** Output ports learned from the last run of a tool step (their outputs are only known after running). */
  learned?: PortSpec[];
  /** For-each steps: the steps run once per item. */
  body?: Graph;
}

export interface Note { id: string; text: string; position: { x: number; y: number }; color?: string }

export interface Graph { steps: Step[]; edges: Edge[]; notes?: Note[] }

export interface Workflow extends Graph {
  id: string;
  name: string;
  description?: string;
  /** Independent steps run at the same time, up to this many. */
  concurrency?: number;
  /** Device permission: secret variables are visible to this workflow. Never exported. */
  allowSecrets?: boolean;
  /** Set on import until the user has reviewed the workflow. */
  needsReview?: boolean;
  createdAt: number;
  updatedAt: number;
  /** Template this workflow was made from, if any. */
  template?: string;
}

export const uid = (prefix = '') => `${prefix}${Math.random().toString(36).slice(2, 10)}`;

/** A step id that is a valid expression name and not taken. */
export function uniqueStepId(base: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  let slug = base.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'step';
  if (/^[0-9]/.test(slug)) slug = `s_${slug}`;
  if (!set.has(slug)) return slug;
  for (let i = 2; ; i++) if (!set.has(`${slug}_${i}`)) return `${slug}_${i}`;
}

export function newWorkflow(name = 'Untitled workflow'): Workflow {
  const now = Date.now();
  return { id: uid('wf_'), name, steps: [], edges: [], notes: [], concurrency: 4, createdAt: now, updatedAt: now };
}

export const STEP_ID = /^[A-Za-z_][A-Za-z0-9_]*$/;
