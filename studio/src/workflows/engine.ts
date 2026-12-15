/**
 * The workflow engine: validation and execution. No React and no DOM: everything that needs the
 * app (tools, the sandbox, the HTTP proxy, saving files) comes in through `EngineHost`, so the
 * same code can run saved workflows from a command-line tool or an MCP server later.
 *
 * Execution is topological. Steps whose dependencies have finished start as soon as a slot is free
 * (up to the concurrency limit), so independent branches run in parallel. A step depends on the
 * steps it has edges from and on any step its templates read ({{steps.x...}}, {{inputs.y}}).
 */
import { references, resolveDeep, type EvalInfo } from './expr';
import { STEP_ID, type Graph, type PortSpec, type Step, type Workflow } from './model';
import { getKind, settingSpecs, SKIP, type Catalog, type EngineHost, type StepContext } from './steps';
import { canConvert, coerce } from './values';

export type StepStatus = 'pending' | 'running' | 'done' | 'skipped' | 'failed';

export interface StepState {
  status: StepStatus;
  ms?: number;
  attempts?: number;
  error?: string;
  /** Why a step was skipped, or that its result came from an earlier run or pinned data. */
  note?: string;
  inputs?: Record<string, unknown>;
  outputs?: Record<string, unknown>;
  logs: string[];
  startedAt?: number;
}

export interface Issue { level: 'error' | 'warning'; step?: string; edge?: string; message: string }

export interface RunResult {
  status: 'done' | 'failed' | 'cancelled';
  error?: string;
  steps: Record<string, StepState>;
  /** Values of the workflow's output steps, by step id. */
  outputs: Record<string, unknown>;
  /** Output ports learned by tool steps, by step id. */
  learned: Record<string, PortSpec[]>;
  issues: Issue[];
  startedAt: number;
  ms: number;
}

export type RunEvent =
  | { type: 'step'; id: string; state: StepState }
  | { type: 'learned'; id: string; ports: PortSpec[] };

export interface RunOptions {
  host: EngineHost;
  /** Values for the workflow's input steps, by step id. */
  inputs?: Record<string, unknown>;
  signal?: AbortSignal;
  onEvent?: (e: RunEvent) => void;
  /** Run only these steps (and what they need). With `reuse`, steps before them reuse earlier outputs. */
  only?: string[];
  /** Outputs of an earlier run, by step id, used for steps outside `only`. */
  reuse?: Record<string, Record<string, unknown>>;
  concurrency?: number;
  allowSecrets?: boolean;
  depth?: number;
}

const MAX_DEPTH = 8;

/** Input and output ports of a step, including the error port when its errors branch. */
export function stepPorts(step: Step, cat: Catalog): { inputs: PortSpec[]; outputs: PortSpec[] } {
  const k = getKind(step.kind);
  if (!k) return { inputs: [], outputs: [] };
  const p = k.ports(step, cat);
  if (step.onError === 'branch') return { inputs: p.inputs, outputs: [...p.outputs, { id: 'error', label: 'On error', type: 'json', hint: '{message, step}' }] };
  return p;
}

/** Template references in a step's inputs and settings. */
export function stepRefs(step: Step, cat: Catalog) {
  const k = getKind(step.kind);
  const specs = k ? settingSpecs(k, step, cat) : [];
  const kinds = new Map(specs.map((s) => [s.id, s]));
  const acc = { steps: new Set<string>(), inputs: new Set<string>(), env: new Set<string>(), errors: [] as string[] };
  const add = (r: ReturnType<typeof references>) => {
    r.steps.forEach((x) => acc.steps.add(x)); r.inputs.forEach((x) => acc.inputs.add(x)); r.env.forEach((x) => acc.env.add(x));
    if (r.error) acc.errors.push(r.error);
  };
  add(references(step.inputs));
  for (const [id, v] of Object.entries(step.settings)) {
    const spec = kinds.get(id);
    if (spec?.kind === 'code') continue;
    if (spec?.kind === 'expr' && typeof v === 'string' && !v.includes('{{')) {
      // One condition per line; lines starting with # are notes.
      for (const line of v.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#'))) add(references(line, false));
    } else add(references(v));
  }
  return acc;
}

/** Dependencies of each step: edge sources and steps read by templates. */
export function dependencies(graph: Graph, cat: Catalog): Map<string, Set<string>> {
  const ids = new Set(graph.steps.map((s) => s.id));
  const inputIds = new Set(graph.steps.filter((s) => s.kind === 'input').map((s) => s.id));
  const deps = new Map<string, Set<string>>(graph.steps.map((s) => [s.id, new Set<string>()]));
  for (const e of graph.edges) if (ids.has(e.from.step) && deps.has(e.to.step) && e.from.step !== e.to.step) deps.get(e.to.step)!.add(e.from.step);
  for (const s of graph.steps) {
    const r = stepRefs(s, cat);
    r.steps.forEach((x) => { if (ids.has(x) && x !== s.id) deps.get(s.id)!.add(x); });
    r.inputs.forEach((x) => { if (inputIds.has(x) && x !== s.id) deps.get(s.id)!.add(x); });
  }
  return deps;
}

/** Steps in an order where every step comes after its dependencies; `cycle` lists steps that cannot be ordered. */
export function topoOrder(graph: Graph, deps: Map<string, Set<string>>): { order: string[]; cycle: string[] } {
  const indeg = new Map<string, number>();
  const users = new Map<string, string[]>();
  for (const s of graph.steps) { indeg.set(s.id, deps.get(s.id)?.size ?? 0); }
  for (const [id, ds] of deps) for (const d of ds) users.set(d, [...(users.get(d) ?? []), id]);
  // Keep the order stable: by canvas position (top to bottom, left to right), then id.
  const pos = new Map(graph.steps.map((s) => [s.id, s.position]));
  const byPos = (a: string, b: string) => (pos.get(a)!.x - pos.get(b)!.x) || (pos.get(a)!.y - pos.get(b)!.y) || a.localeCompare(b);
  const ready = graph.steps.map((s) => s.id).filter((id) => indeg.get(id) === 0).sort(byPos);
  const order: string[] = [];
  while (ready.length) {
    const id = ready.shift()!;
    order.push(id);
    for (const u of users.get(id) ?? []) { indeg.set(u, indeg.get(u)! - 1); if (indeg.get(u) === 0) { ready.push(u); ready.sort(byPos); } }
  }
  return { order, cycle: graph.steps.map((s) => s.id).filter((id) => !order.includes(id)) };
}

/** Everything that would stop a run, and warnings worth showing. */
export function validate(graph: Graph, cat: Catalog, opts: { env?: string[]; given?: Record<string, unknown>; depth?: number; can?: (feature: string) => boolean } = {}): Issue[] {
  const issues: Issue[] = [];
  const err = (message: string, step?: string, edge?: string) => issues.push({ level: 'error', message, step, edge });
  const warn = (message: string, step?: string, edge?: string) => issues.push({ level: 'warning', message, step, edge });
  const byId = new Map<string, Step>();
  for (const s of graph.steps) {
    if (byId.has(s.id)) err(`Two steps are named "${s.id}". Step names must be unique.`, s.id);
    if (!STEP_ID.test(s.id)) err(`"${s.id}" is not a valid step name: use letters, digits and _, not starting with a digit.`, s.id);
    byId.set(s.id, s);
  }
  const ports = new Map(graph.steps.map((s) => [s.id, stepPorts(s, cat)]));
  for (const s of graph.steps) {
    if (s.disabled) continue;
    const k = getKind(s.kind);
    if (!k) { err(`"${s.name || s.id}" has an unknown step type (${s.kind}).`, s.id); continue; }
    if (k.feature && opts.can && !opts.can(k.feature)) err(`${s.name || s.id}: ${k.label} steps are an Enterprise feature.`, s.id);
    for (const m of k.validate?.(s, cat) ?? []) err(m, s.id);
    const r = stepRefs(s, cat);
    r.errors.forEach((m) => err(`${s.name || s.id}: ${m}`, s.id));
    r.steps.forEach((x) => { if (!byId.has(x)) err(`${s.name || s.id} reads steps.${x}, but there is no step named "${x}".`, s.id); });
    r.inputs.forEach((x) => { const t = byId.get(x); if (!t || t.kind !== 'input') err(`${s.name || s.id} reads inputs.${x}, but there is no workflow input named "${x}".`, s.id); });
    if (opts.env) r.env.forEach((x) => { if (!opts.env!.includes(x)) warn(`${s.name || s.id} reads env.${x}, which the active environment does not have (or it is secret and this workflow may not use secrets).`, s.id); });
    for (const p of ports.get(s.id)!.inputs) {
      if (!p.required) continue;
      const wired = graph.edges.some((e) => e.to.step === s.id && e.to.port === p.id);
      const v = s.inputs[p.id];
      if (!wired && (v === undefined || v === '')) err(`${s.name || s.id} needs a value for "${p.label}": connect a step to it or fill it in.`, s.id);
    }
    if (s.kind === 'input' && s.settings.required && opts.given) {
      const g = opts.given[s.id];
      if ((g === undefined || g === '' || (Array.isArray(g) && !g.length)) && (s.settings.default === undefined || s.settings.default === '')) err(`The workflow input "${s.settings.label || s.id}" needs a value.`, s.id);
    }
    if (s.kind === 'foreach' && s.body) {
      if ((opts.depth ?? 0) < MAX_DEPTH) for (const i of validate(s.body, cat, { env: opts.env, depth: (opts.depth ?? 0) + 1, can: opts.can })) issues.push({ ...i, step: s.id, message: `In the loop body of ${s.name || s.id}: ${i.message}` });
    }
  }
  const into = new Map<string, number>();
  for (const e of graph.edges) {
    const a = byId.get(e.from.step), b = byId.get(e.to.step);
    if (!a || !b) { err('An arrow points to a step that no longer exists.', undefined, e.id); continue; }
    const out = ports.get(a.id)!.outputs.find((p) => p.id === e.from.port);
    const inn = ports.get(b.id)!.inputs.find((p) => p.id === e.to.port);
    if (!inn) { err(`${b.name || b.id} has no input "${e.to.port}".`, b.id, e.id); continue; }
    if (!out) {
      if (a.kind === 'tool') warn(`${a.name || a.id}: the output "${e.from.port}" is only known after the tool has run once.`, a.id, e.id);
      else err(`${a.name || a.id} has no output "${e.from.port}".`, a.id, e.id);
      continue;
    }
    const key = `${b.id}.${inn.id}`;
    into.set(key, (into.get(key) ?? 0) + 1);
    if (into.get(key) === 2) err(`${b.name || b.id}: "${inn.label}" has more than one arrow into it. Use a First available step to join branches.`, b.id, e.id);
    if (canConvert(out.type, inn.type) === 'no') err(`${a.name || a.id} gives ${out.type} but ${b.name || b.id} "${inn.label}" needs ${inn.type}, and one cannot be turned into the other.`, b.id, e.id);
  }
  const { cycle } = topoOrder(graph, dependencies(graph, cat));
  if (cycle.length) err(`These steps depend on each other in a loop, so none can start: ${cycle.join(', ')}. Remove one of the arrows or references.`, cycle[0]);
  return issues;
}

const isTerminal = (s: StepState) => s.status === 'done' || s.status === 'skipped' || s.status === 'failed';

function abortable<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason ?? new DOMException('Cancelled', 'AbortError'));
  return new Promise<T>((res, rej) => {
    const on = () => rej(signal.reason ?? new DOMException('Cancelled', 'AbortError'));
    signal.addEventListener('abort', on, { once: true });
    p.then((v) => { signal.removeEventListener('abort', on); res(v); }, (e) => { signal.removeEventListener('abort', on); rej(e); });
  });
}
const sleep = (ms: number, signal: AbortSignal) => abortable(new Promise<void>((r) => setTimeout(r, ms)), signal);

class TimeoutError extends Error {}

/** Run a workflow (or a loop body). Never throws: problems are in the result. */
export async function runWorkflow(graph: Graph & Partial<Pick<Workflow, 'concurrency' | 'allowSecrets'>>, opts: RunOptions): Promise<RunResult> {
  const startedAt = Date.now();
  const t0 = performance.now();
  const host = opts.host;
  const cat = host.catalog;
  const allowSecrets = opts.allowSecrets ?? graph.allowSecrets ?? false;
  const envVars = host.env.filter((v) => v.key && (allowSecrets || !v.secret));
  const env = Object.fromEntries(envVars.map((v) => [v.key, v.value]));
  /** What steps see: the same host with secret variables removed unless allowed. */
  const stepHost: EngineHost = { ...host, env: envVars };
  const given = opts.inputs ?? {};
  const depth = opts.depth ?? 0;
  const steps: Record<string, StepState> = Object.fromEntries(graph.steps.map((s) => [s.id, { status: 'pending', logs: [] } as StepState]));
  const result: RunResult = { status: 'done', steps, outputs: {}, learned: {}, issues: [], startedAt, ms: 0 };
  const finish = (status: RunResult['status'], error?: string) => {
    result.status = status; if (error) result.error = error;
    result.ms = performance.now() - t0;
    return result;
  };

  if (depth > MAX_DEPTH) return finish('failed', 'Workflows call each other too deeply (more than 8 levels).');
  result.issues = validate(graph, cat, { env: Object.keys(env), given, depth, can: host.can });
  const errors = result.issues.filter((i) => i.level === 'error');
  if (errors.length) return finish('failed', errors.map((e) => e.message).join('\n'));

  const deps = dependencies(graph, cat);
  const { order } = topoOrder(graph, deps);
  const byId = new Map(graph.steps.map((s) => [s.id, s]));
  const edgesInto = new Map<string, typeof graph.edges>();
  for (const e of graph.edges) edgesInto.set(e.to.step, [...(edgesInto.get(e.to.step) ?? []), e]);

  // Which steps run fresh, which reuse earlier outputs, which sit this run out.
  const fresh = opts.only ? new Set(opts.only) : null;
  const needed = new Set<string>(fresh ?? graph.steps.map((s) => s.id));
  if (fresh) {
    const stack = [...fresh];
    while (stack.length) {
      const id = stack.pop()!;
      for (const d of deps.get(id) ?? []) {
        if (needed.has(d)) continue;
        needed.add(d);
        if (!opts.reuse?.[d]) stack.push(d);
      }
    }
  }

  const outputs: Record<string, Record<string, unknown>> = {};
  const inputsScope: Record<string, unknown> = {};
  const stepsScope: Record<string, unknown> = {};
  const scope: Record<string, unknown> = { inputs: inputsScope, steps: stepsScope, env, now: Math.floor(Date.now() / 1000) };
  if ('item' in given) { scope.item = given.item; scope.index = given.index; }

  const ac = new AbortController();
  const onOuterAbort = () => ac.abort(new DOMException('Cancelled', 'AbortError'));
  if (opts.signal?.aborted) onOuterAbort(); else opts.signal?.addEventListener('abort', onOuterAbort, { once: true });
  let stopError: string | undefined;

  const emit = (id: string) => opts.onEvent?.({ type: 'step', id, state: { ...steps[id], logs: [...steps[id].logs] } });
  const publish = (s: Step, out: Record<string, unknown>) => {
    outputs[s.id] = out;
    const plainOut = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v === SKIP ? undefined : v]));
    const primary = stepPorts(s, cat).outputs.find((p) => p.primary)?.id ?? Object.keys(out)[0];
    stepsScope[s.id] = { ...plainOut, output: plainOut[primary], status: steps[s.id].status };
    if (s.kind === 'input') inputsScope[s.id] = plainOut.value;
    if (s.kind === 'output' && out.value !== SKIP) result.outputs[s.id] = plainOut.value;
  };
  const skip = (id: string, note: string) => {
    steps[id] = { ...steps[id], status: 'skipped', note };
    stepsScope[id] = { status: 'skipped' };
    emit(id);
  };

  const deadEdge = (e: Graph['edges'][number]) => {
    const st = steps[e.from.step];
    const out = outputs[e.from.step];
    if (!st || st.status === 'skipped') return true;
    if (st.status === 'failed') return !out || out[e.from.port] === undefined || out[e.from.port] === SKIP;
    return out?.[e.from.port] === SKIP;
  };

  async function execute(s: Step): Promise<void> {
    const kind = getKind(s.kind)!;
    const st = steps[s.id];
    st.status = 'running'; st.startedAt = Date.now(); st.logs = [];
    emit(s.id);
    const started = performance.now();
    const ports = stepPorts(s, cat);
    const info: EvalInfo = { missing: new Set() };
    try {
      // Inputs: an edge wins; otherwise the literal or template in the step.
      const values: Record<string, unknown> = {};
      for (const p of ports.inputs) {
        const e = (edgesInto.get(s.id) ?? []).find((x) => x.to.port === p.id);
        let v: unknown;
        if (e) { const out = outputs[e.from.step]; v = out?.[e.from.port]; if (v === SKIP) v = undefined; }
        else if (s.inputs[p.id] !== undefined && s.inputs[p.id] !== '') v = resolveDeep(s.inputs[p.id], scope, info);
        if (v === '' && !e) v = undefined;
        values[p.id] = await coerce(v, p.type, `"${p.label}" of ${s.name || s.id}`);
        if (p.required && values[p.id] === undefined) throw new Error(`"${p.label}" got no value.`);
      }
      // Settings: templates filled in, except code and per-item expressions.
      const specs = new Map(settingSpecs(kind, s, cat).map((x) => [x.id, x]));
      const settings: Record<string, any> = {};
      for (const [id, v] of Object.entries(s.settings)) {
        const spec = specs.get(id);
        settings[id] = spec && (spec.raw || spec.kind === 'code' || spec.kind === 'expr' || spec.kind === 'workflow') ? v : resolveDeep(v, scope, info);
      }
      for (const [id, spec] of specs) if (settings[id] === undefined && spec.default !== undefined && !id.includes('.')) settings[id] = spec.default;
      if (info.missing.size) st.logs.push(`Unknown name${info.missing.size > 1 ? 's' : ''} in a template: ${[...info.missing].join(', ')}.`);
      st.inputs = values;

      let out: Record<string, unknown>;
      if (s.pinned) {
        out = s.pinned;
        st.note = 'Pinned data used instead of running';
      } else {
        const attempts = Math.max(1, Math.min(10, s.retry?.attempts ?? 1));
        let lastErr: unknown;
        out = {};
        for (let attempt = 1; attempt <= attempts; attempt++) {
          st.attempts = attempt;
          const local = new AbortController();
          const onAbort = () => local.abort(ac.signal.reason);
          ac.signal.addEventListener('abort', onAbort, { once: true });
          const timer = s.timeoutMs ? setTimeout(() => local.abort(new TimeoutError(`Timed out after ${(s.timeoutMs! / 1000).toLocaleString()} s.`)), s.timeoutMs) : undefined;
          const ctx: StepContext = {
            step: s, settings, inputs: values, given, scope, host: stepHost, signal: local.signal,
            log: (l) => { st.logs.push(l); },
            learn: (p) => { result.learned[s.id] = p; opts.onEvent?.({ type: 'learned', id: s.id, ports: p }); },
            runGraph: async (g, inputs, o) => {
              const r = await runWorkflow({ ...g, allowSecrets }, { host, inputs, signal: local.signal, concurrency: o?.concurrency, allowSecrets, depth: depth + 1 });
              return { status: r.status, error: r.error ?? Object.entries(r.steps).find(([, x]) => x.status === 'failed')?.[1].error, outputs: r.outputs };
            },
          };
          try {
            out = await abortable(kind.run(ctx), local.signal);
            lastErr = undefined;
            break;
          } catch (e) {
            lastErr = local.signal.reason instanceof TimeoutError ? local.signal.reason : e;
            if (ac.signal.aborted) break;
            if (attempt < attempts) {
              const wait = Math.round((s.retry?.delayMs ?? 1000) * (s.retry?.backoff ?? 2) ** (attempt - 1));
              st.logs.push(`Attempt ${attempt} failed: ${(lastErr as Error)?.message ?? lastErr}. Trying again in ${wait} ms.`);
              emit(s.id);
              await sleep(wait, ac.signal).catch(() => undefined);
              if (ac.signal.aborted) break;
            }
          } finally {
            clearTimeout(timer);
            ac.signal.removeEventListener('abort', onAbort);
          }
        }
        if (lastErr !== undefined) throw lastErr;
      }
      st.status = 'done';
      st.outputs = out;
      st.ms = performance.now() - started;
      publish(s, out);
      emit(s.id);
    } catch (e) {
      st.ms = performance.now() - started;
      st.status = 'failed';
      const cancelled = ac.signal.aborted && (e as Error)?.name === 'AbortError';
      st.error = cancelled ? (stopError ? 'Stopped because another step failed' : 'Cancelled') : (e as Error)?.message || String(e);
      if (!cancelled && s.onError === 'branch') {
        const out: Record<string, unknown> = Object.fromEntries(ports.outputs.map((p) => [p.id, SKIP]));
        out.error = { message: st.error, step: s.id };
        st.outputs = out;
        publish(s, out);
        stepsScope[s.id] = { ...(stepsScope[s.id] as object), status: 'failed', error: st.error };
      } else {
        stepsScope[s.id] = { status: 'failed', error: st.error };
        if (!cancelled && s.onError !== 'continue' && !stopError) {
          stopError = `${s.name || s.id}: ${st.error}`;
          ac.abort(new DOMException('Stopped', 'AbortError'));
        }
      }
      emit(s.id);
    }
  }

  const limit = Math.max(1, Math.min(32, opts.concurrency ?? graph.concurrency ?? 4));
  const running = new Map<string, Promise<void>>();
  for (;;) {
    let progressed = false;
    if (!ac.signal.aborted) {
      for (const id of order) {
        if (running.size >= limit) break;
        if (steps[id].status !== 'pending') continue;
        if (![...(deps.get(id) ?? [])].every((d) => isTerminal(steps[d]))) continue;
        const s = byId.get(id)!;
        progressed = true;
        if (!needed.has(id)) { skip(id, 'Not part of this run'); continue; }
        if (fresh && !fresh.has(id) && opts.reuse?.[id]) {
          steps[id] = { ...steps[id], status: 'done', note: 'Output from the previous run', outputs: opts.reuse[id] };
          publish(s, opts.reuse[id]);
          emit(id);
          continue;
        }
        if (s.disabled) { skip(id, 'Turned off'); continue; }
        const incoming = edgesInto.get(id) ?? [];
        const dead = incoming.filter(deadEdge);
        const kind = getKind(s.kind);
        if (dead.length && (!kind?.acceptsPartial || dead.length === incoming.length)) {
          skip(id, dead.some((e) => steps[e.from.step].status === 'failed') ? 'An earlier step failed' : 'An earlier branch was not taken');
          continue;
        }
        const p = execute(s).finally(() => running.delete(id));
        running.set(id, p);
      }
    }
    if (!running.size) { if (progressed && !ac.signal.aborted) continue; break; }
    await Promise.race(running.values());
  }
  opts.signal?.removeEventListener('abort', onOuterAbort);

  for (const s of graph.steps) if (steps[s.id].status === 'pending') skip(s.id, stopError ? 'The run stopped before this step' : ac.signal.aborted ? 'Cancelled' : 'Not reached');
  if (stopError) return finish('failed', stopError);
  if (ac.signal.aborted) return finish('cancelled', 'Cancelled');
  return finish('done');
}

/** Steps after a step (everything that depends on it, directly or not), the step included. */
export function downstream(graph: Graph, cat: Catalog, id: string): string[] {
  const deps = dependencies(graph, cat);
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const [s, ds] of deps) if (!out.has(s) && [...ds].some((d) => out.has(d))) { out.add(s); grew = true; }
  }
  return [...out];
}
