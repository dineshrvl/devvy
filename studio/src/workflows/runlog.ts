/** Run records for history, and the fields offered by the expression editor. */
import type { Variable } from '~/core/variables';
import { dependencies, stepPorts, type RunResult, type StepState } from './engine';
import type { Graph } from './model';
import type { Catalog } from './steps';
import type { RunRecord } from './storage';
import { isFile, isTable, summarize } from './values';

const clean = (v: unknown): unknown => (typeof v === 'symbol' ? undefined : summarize(v));
const cleanMap = (m?: Record<string, unknown>) => (m ? Object.fromEntries(Object.entries(m).map(([k, v]) => [k, clean(v)])) : undefined);

export function toRecord(r: RunResult, wf: { id: string; name: string }, inputs: Record<string, unknown>, scope: string): RunRecord {
  return {
    id: `run_${r.startedAt}_${Math.random().toString(36).slice(2, 6)}`, workflowId: wf.id, workflowName: wf.name,
    startedAt: r.startedAt, ms: r.ms, status: r.status, error: r.error, scope,
    inputs: cleanMap(inputs) ?? {}, outputs: cleanMap(r.outputs) ?? {},
    steps: Object.fromEntries(Object.entries(r.steps).map(([id, s]: [string, StepState]) => [id, {
      status: s.status, ms: s.ms, attempts: s.attempts, error: s.error, note: s.note, logs: s.logs.slice(0, 200),
      inputs: cleanMap(s.inputs), outputs: cleanMap(s.outputs),
    }])),
  };
}

export interface Field { path: string; detail: string }

function walk(v: unknown, base: string, out: Field[], depth: number) {
  if (out.length > 400 || depth > 3 || v === null || typeof v !== 'object' || isFile(v)) return;
  if (isTable(v)) { out.push({ path: `${base}.rows`, detail: `table, ${v.rows.length} rows` }); return; }
  if (Array.isArray(v)) {
    if (v.length) { out.push({ path: `${base}[0]`, detail: describe(v[0]) }); walk(v[0], `${base}[0]`, out, depth + 1); }
    return;
  }
  for (const [k, x] of Object.entries(v)) {
    const p = /^[A-Za-z_$][\w$]*$/.test(k) ? `${base}.${k}` : `${base}["${k}"]`;
    out.push({ path: p, detail: describe(x) });
    walk(x, p, out, depth + 1);
  }
}
const describe = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? `list of ${v.length}` : isTable(v) ? 'table' : isFile(v) ? 'file' : typeof v === 'object' ? 'object' : typeof v === 'string' ? `"${v.slice(0, 30)}${v.length > 30 ? '...' : ''}"` : String(v));

/**
 * What a step's templates can read: workflow inputs, earlier steps' ports (and, after a run,
 * the fields inside their values), environment variables, now, and item/index in per-item settings.
 */
export function availableFields(g: Graph, stepId: string | null, cat: Catalog, env: Variable[], last?: Record<string, StepState>, perItem = false): Field[] {
  const out: Field[] = [];
  const deps = dependencies(g, cat);
  // Steps that do not depend on this one (reading them cannot create a loop).
  const after = new Set<string>();
  if (stepId) {
    after.add(stepId);
    let grew = true;
    while (grew) { grew = false; for (const [s, ds] of deps) if (!after.has(s) && [...ds].some((d) => after.has(d))) { after.add(s); grew = true; } }
  }
  if (perItem) out.push({ path: 'item', detail: 'the current item' }, { path: 'index', detail: 'its position, from 0' }, { path: 'value', detail: 'same as item' });
  for (const s of g.steps.filter((x) => x.kind === 'input')) {
    out.push({ path: `inputs.${s.id}`, detail: `input, ${s.settings.type ?? 'text'}` });
    const v = last?.[s.id]?.outputs?.value;
    if (v !== undefined) walk(v, `inputs.${s.id}`, out, 0);
  }
  for (const s of g.steps) {
    if (after.has(s.id)) continue;
    const ports = stepPorts(s, cat).outputs;
    if (!ports.length) continue;
    out.push({ path: `steps.${s.id}.output`, detail: `${s.name}: main output` });
    const lastOut = last?.[s.id]?.outputs;
    const primary = ports.find((p) => p.primary)?.id;
    if (lastOut && primary && lastOut[primary] !== undefined) walk(lastOut[primary], `steps.${s.id}.output`, out, 0);
    for (const p of ports) out.push({ path: `steps.${s.id}.${p.id}`, detail: `${s.name}: ${p.label} (${p.type})` });
  }
  for (const v of env) if (v.key) out.push({ path: `env.${v.key}`, detail: v.secret ? 'secret variable' : 'variable' });
  out.push({ path: 'now', detail: 'current time, seconds since 1970' });
  return out;
}
