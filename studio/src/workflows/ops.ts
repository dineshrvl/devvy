/** Editing operations on workflows: pure functions the canvas and inspector use. */
import dagre from '@dagrejs/dagre';
import { uid, uniqueStepId, type Edge, type Graph, type Note, type Step, type Workflow } from './model';
import { getKind, type Catalog } from './steps';
import { stepPorts } from './engine';

/** The graph at a path of for-each step ids ([] is the workflow itself). */
export function graphAt(wf: Graph, path: string[]): Graph {
  let g: Graph = wf;
  for (const id of path) { const s = g.steps.find((x) => x.id === id); if (!s?.body) return g; g = s.body; }
  return g;
}

/** Replace the graph at a path, returning a new workflow. */
export function withGraph<T extends Graph>(wf: T, path: string[], fn: (g: Graph) => Graph): T {
  if (!path.length) return { ...wf, ...fn(wf) };
  const [head, ...rest] = path;
  return { ...wf, steps: wf.steps.map((s) => (s.id === head && s.body ? { ...s, body: withGraph(s.body, rest, fn) } : s)) };
}

export function getPath(o: Record<string, any>, p: string): any {
  return p.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
}
export function setPath(o: Record<string, any>, p: string, v: unknown): Record<string, any> {
  const [k, ...rest] = p.split('.');
  if (!rest.length) { const copy = { ...o }; if (v === undefined) delete copy[k]; else copy[k] = v; return copy; }
  return { ...o, [k]: setPath(o[k] ?? {}, rest.join('.'), v) };
}

/** A new step of a kind, with defaults, placed at `position`. */
export function makeStep(g: Graph, kind: string, position: { x: number; y: number }, opts: { tool?: string; name?: string; cat?: Catalog } = {}): Step {
  const k = getKind(kind);
  const name = opts.name ?? k?.label ?? kind;
  const base = k?.create?.() ?? {};
  const step: Step = {
    id: uniqueStepId(kind === 'input' ? 'input' : kind === 'output' ? 'result' : name, g.steps.map((s) => s.id)),
    kind, name, settings: { ...(base.settings ?? {}) }, inputs: { ...(base.inputs ?? {}) }, position,
    ...(base.body ? { body: base.body } : {}),
  };
  if (kind === 'tool') step.settings = { tool: opts.tool, opt: {} };
  return step;
}

const refRe = (root: string, id: string) => new RegExp(`\\b${root}(\\s*)(\\.\\s*${id}\\b|\\[\\s*(["'])${id}\\3\\s*\\])`, 'g');
function renameIn(v: unknown, from: string, to: string, roots: string[]): unknown {
  if (typeof v === 'string') return roots.reduce((s, r) => s.replace(refRe(r, from), (_m, sp, part: string) => `${r}${sp}${part.startsWith('.') ? `.${to}` : `["${to}"]`}`), v);
  if (Array.isArray(v)) return v.map((x) => renameIn(x, from, to, roots));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, renameIn(x, from, to, roots)]));
  return v;
}

/** Rename a step: arrows and every {{steps.old}} (and {{inputs.old}} for inputs) follow. */
export function renameStep(g: Graph, from: string, to: string): Graph {
  if (from === to || g.steps.some((s) => s.id === to)) return g;
  const isInput = g.steps.find((s) => s.id === from)?.kind === 'input';
  const roots = isInput ? ['steps', 'inputs'] : ['steps'];
  return {
    ...g,
    steps: g.steps.map((s) => ({ ...(s.id === from ? { ...s, id: to } : s), settings: renameIn(s.settings, from, to, roots) as Step['settings'], inputs: renameIn(s.inputs, from, to, roots) as Step['inputs'] })),
    edges: g.edges.map((e) => ({ ...e, from: e.from.step === from ? { ...e.from, step: to } : e.from, to: e.to.step === from ? { ...e.to, step: to } : e.to })),
  };
}

export function removeSteps(g: Graph, ids: string[]): Graph {
  const set = new Set(ids);
  return { ...g, steps: g.steps.filter((s) => !set.has(s.id)), edges: g.edges.filter((e) => !set.has(e.from.step) && !set.has(e.to.step)) };
}

/** Connect an output to an input. An arrow already going into that input is replaced. */
export function connect(g: Graph, from: Edge['from'], to: Edge['to']): Graph {
  if (from.step === to.step) return g;
  const edges = g.edges.filter((e) => !(e.to.step === to.step && e.to.port === to.port));
  return { ...g, edges: [...edges, { id: uid('e_'), from, to }] };
}

export interface Clip { steps: Step[]; edges: Edge[]; notes: Note[] }

export function copySelection(g: Graph, stepIds: string[], noteIds: string[] = []): Clip {
  const set = new Set(stepIds);
  return {
    steps: g.steps.filter((s) => set.has(s.id)).map((s) => structuredClone({ ...s, pinned: undefined })),
    edges: g.edges.filter((e) => set.has(e.from.step) && set.has(e.to.step)).map((e) => ({ ...e })),
    notes: (g.notes ?? []).filter((n) => noteIds.includes(n.id)).map((n) => ({ ...n })),
  };
}

/** Paste copied steps with new names (references between them follow) and an offset. */
export function paste(g: Graph, clip: Clip, offset = 40): { graph: Graph; ids: string[] } {
  let next: Graph = { ...g };
  const taken = g.steps.map((s) => s.id);
  const names = new Map<string, string>();
  for (const s of clip.steps) { const id = uniqueStepId(s.id, [...taken, ...names.values()]); names.set(s.id, id); }
  let pasted: Graph = { steps: clip.steps.map((s) => ({ ...s, position: { x: s.position.x + offset, y: s.position.y + offset } })), edges: clip.edges.map((e) => ({ ...e, id: uid('e_') })) };
  // Rename through temporary names so swaps cannot collide.
  for (const [from] of names) pasted = renameStep(pasted, from, `__tmp_${from}`);
  for (const [from, to] of names) pasted = renameStep(pasted, `__tmp_${from}`, to);
  next = { ...next, steps: [...next.steps, ...pasted.steps], edges: [...next.edges, ...pasted.edges],
    notes: [...(next.notes ?? []), ...clip.notes.map((n) => ({ ...n, id: uid('n_'), position: { x: n.position.x + offset, y: n.position.y + offset } }))] };
  return { graph: next, ids: [...names.values()] };
}

/** Node size used for layout and for placing handles. */
export function nodeSize(s: Step, cat: Catalog): { width: number; height: number } {
  const p = stepPorts(s, cat);
  return { width: 240, height: 44 + 16 + Math.max(p.inputs.length, p.outputs.length, 1) * 20 + 8 };
}

/** Arrange steps left to right with dagre. Notes keep their place. */
export function autoLayout(g: Graph, cat: Catalog): Graph {
  const dg = new dagre.graphlib.Graph();
  dg.setGraph({ rankdir: 'LR', nodesep: 40, ranksep: 80, marginx: 20, marginy: 20 });
  dg.setDefaultEdgeLabel(() => ({}));
  for (const s of g.steps) dg.setNode(s.id, nodeSize(s, cat));
  for (const e of g.edges) if (g.steps.some((s) => s.id === e.from.step) && g.steps.some((s) => s.id === e.to.step)) dg.setEdge(e.from.step, e.to.step);
  dagre.layout(dg);
  return {
    ...g,
    steps: g.steps.map((s) => { const n = dg.node(s.id); const { width, height } = nodeSize(s, cat); return n ? { ...s, position: { x: Math.round(n.x - width / 2), y: Math.round(n.y - height / 2) } } : s; }),
  };
}

export function duplicateWorkflow(wf: Workflow): Workflow {
  const now = Date.now();
  return { ...structuredClone({ ...wf, steps: wf.steps.map((s) => ({ ...s, pinned: undefined })) }), id: uid('wf_'), name: `${wf.name} copy`, createdAt: now, updatedAt: now, needsReview: false };
}
