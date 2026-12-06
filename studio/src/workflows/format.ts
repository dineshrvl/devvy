/**
 * Workflow file format, version 1 (files named *.devvy-workflow.json).
 *
 *   {
 *     "format": "devvy-workflows",
 *     "version": 1,
 *     "exportedAt": "2026-12-06T10:00:00.000Z",
 *     "workflows": [{
 *       "id": "wf_x1y2z3",              // replaced by a new id on import
 *       "name": "Clean a CSV file",
 *       "description": "...",
 *       "concurrency": 4,              // independent steps run at the same time, up to this many
 *       "steps": [{
 *         "id": "clean",               // the name used in {{steps.clean.output}}
 *         "kind": "tool",              // input | output | value | http | saved-request | js | pick | filter | map | sort | dedupe | join |
 *                                      // split | merge-json | parse | stringify | to-table | zip | if | switch | foreach |
 *                                      // merge | delay | stop | workflow | tool
 *         "name": "Clean CSV",
 *         "settings": { "tool": "csv-cleaner", "opt": { "trim": true } },   // strings may hold {{templates}}
 *         "inputs": { "src": "{{inputs.csv}}" },                             // values for ports without an arrow
 *         "position": { "x": 0, "y": 0 },
 *         "retry": { "attempts": 3, "delayMs": 1000, "backoff": 2 },          // optional
 *         "onError": "stop" | "continue" | "branch",                         // optional
 *         "timeoutMs": 30000,                                                 // optional
 *         "disabled": false,                                                  // optional
 *         "learned": [{ "id": "part1", "label": "Clean CSV", "type": "text" }], // tool output ports seen in a run
 *         "body": { "steps": [], "edges": [] }                                // for-each steps only
 *       }],
 *       "edges": [{ "id": "e1", "from": { "step": "csv", "port": "value" }, "to": { "step": "clean", "port": "file" } }],
 *       "notes": [{ "id": "n1", "text": "Sticky note", "position": { "x": 0, "y": -120 } }]
 *     }]
 *   }
 *
 * Never exported: secret values (settings marked secret, and tool options whose name looks like a
 * key, token, secret or password, unless they are a {{template}} such as {{env.API_KEY}}), pinned
 * data, and the device permissions (allowSecrets). Imported workflows get new ids, no secret access
 * and a review notice.
 */
import { hasTemplate } from './expr';
import { uid, type Graph, type Step, type Workflow } from './model';
import { getKind, settingSpecs, type Catalog } from './steps';

export const FORMAT = 'devvy-workflows';
export const FORMAT_VERSION = 1;

const SECRETISH = /secret|password|passwd|pass$|token|api.?key|private.?key|^key$/i;

function scrubStep(s: Step, cat: Catalog): Step {
  const { pinned: _p, ...rest } = s;
  const copy: Step = structuredCloneSafe(rest);
  const kind = getKind(s.kind);
  const specs = kind ? settingSpecs(kind, s, cat) : [];
  for (const spec of specs) {
    if (!spec.secret) continue;
    const v = copy.settings[spec.id];
    if (typeof v === 'string' && v && !isPureTemplate(v)) copy.settings[spec.id] = '';
  }
  if (s.kind === 'tool' && copy.settings.opt) {
    for (const [k, v] of Object.entries(copy.settings.opt as Record<string, unknown>)) {
      if (SECRETISH.test(k) && typeof v === 'string' && v && !isPureTemplate(v)) (copy.settings.opt as Record<string, unknown>)[k] = '';
    }
  }
  if (copy.body) copy.body = scrubGraph(copy.body, cat);
  return copy;
}
const isPureTemplate = (v: string) => hasTemplate(v) && v.replace(/\{\{[\s\S]+?\}\}/g, '').trim() === '';
const scrubGraph = (g: Graph, cat: Catalog): Graph => ({ steps: g.steps.map((s) => scrubStep(s, cat)), edges: g.edges.map((e) => ({ ...e })), notes: (g.notes ?? []).map((n) => ({ ...n })) });

function structuredCloneSafe<T>(v: T): T { return JSON.parse(JSON.stringify(v)) as T; }

/** The export file for one or more workflows. */
export function exportWorkflows(list: Workflow[], cat: Catalog): string {
  return JSON.stringify({
    format: FORMAT, version: FORMAT_VERSION, exportedAt: new Date().toISOString(),
    workflows: list.map((w) => ({
      id: w.id, name: w.name, description: w.description ?? '', concurrency: w.concurrency ?? 4,
      ...(w.template ? { template: w.template } : {}),
      ...scrubGraph(w, cat),
    })),
  }, null, 2);
}

export const exportFileName = (list: Workflow[]) =>
  list.length === 1 ? `${(list[0].name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workflow')}.devvy-workflow.json` : 'devvy-workflows.json';

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);

function readGraph(g: any, where: string): Graph {
  if (!isObj(g) || !Array.isArray(g.steps) || !Array.isArray(g.edges ?? [])) throw new Error(`${where} has no steps list.`);
  const steps: Step[] = g.steps.map((s: any, i: number) => {
    if (!isObj(s) || typeof s.id !== 'string' || typeof s.kind !== 'string') throw new Error(`Step ${i + 1} of ${where} is incomplete.`);
    const step: Step = {
      id: s.id.slice(0, 40), kind: s.kind.slice(0, 40), name: String(s.name ?? s.id).slice(0, 80),
      settings: isObj(s.settings) ? s.settings : {}, inputs: isObj(s.inputs) ? s.inputs : {},
      position: { x: Number(s.position?.x) || 0, y: Number(s.position?.y) || 0 },
    };
    if (isObj(s.retry)) step.retry = { attempts: Math.min(10, Math.max(1, Number(s.retry.attempts) || 1)), delayMs: Math.max(0, Number(s.retry.delayMs) || 0), backoff: Math.max(1, Number(s.retry.backoff) || 1) };
    if (['stop', 'continue', 'branch'].includes(s.onError)) step.onError = s.onError;
    if (Number(s.timeoutMs) > 0) step.timeoutMs = Number(s.timeoutMs);
    if (s.disabled === true) step.disabled = true;
    if (Array.isArray(s.learned)) step.learned = s.learned.filter((p: any) => isObj(p) && typeof p.id === 'string').map((p: any) => ({ id: p.id, label: String(p.label ?? p.id), type: p.type ?? 'any', primary: !!p.primary }));
    if (s.body) step.body = readGraph(s.body, `the loop body of ${step.id}`);
    return step;
  });
  const edges = (g.edges ?? []).filter((e: any) => isObj(e) && isObj(e.from) && isObj(e.to)).map((e: any) => ({
    id: typeof e.id === 'string' ? e.id : uid('e_'), from: { step: String(e.from.step), port: String(e.from.port) }, to: { step: String(e.to.step), port: String(e.to.port) },
  }));
  const notes = (Array.isArray(g.notes) ? g.notes : []).filter(isObj).map((n: any) => ({ id: typeof n.id === 'string' ? n.id : uid('n_'), text: String(n.text ?? '').slice(0, 5000), position: { x: Number(n.position?.x) || 0, y: Number(n.position?.y) || 0 }, color: typeof n.color === 'string' ? n.color : undefined }));
  return { steps, edges, notes };
}

/**
 * Read an export file. Every workflow gets a new id (references between workflows in the same
 * file follow), no secret access and the review notice. Throws a readable error on bad files.
 */
export function importWorkflows(text: string): Workflow[] {
  let data: any;
  try { data = JSON.parse(text); } catch { throw new Error('This file is not valid JSON.'); }
  if (isObj(data) && Array.isArray(data.steps) && !data.format) data = { format: FORMAT, version: 1, workflows: [data] };
  if (!isObj(data) || data.format !== FORMAT || !Array.isArray(data.workflows)) throw new Error('This is not a Devvy Studio workflow file.');
  if (Number(data.version) > FORMAT_VERSION) throw new Error(`This file was made by a newer version of Devvy Studio (format ${data.version}). Update the app to open it.`);
  if (!data.workflows.length) throw new Error('This file contains no workflows.');
  if (text.length > 20_000_000) throw new Error('This file is too large to import.');
  const ids = new Map<string, string>();
  for (const w of data.workflows) if (isObj(w) && typeof w.id === 'string') ids.set(w.id, uid('wf_'));
  const remap = (g: Graph) => { for (const s of g.steps) { if (s.kind === 'workflow' && ids.has(s.settings.workflow)) s.settings.workflow = ids.get(s.settings.workflow); if (s.body) remap(s.body); } };
  const now = Date.now();
  return data.workflows.map((w: any, i: number) => {
    if (!isObj(w)) throw new Error(`Workflow ${i + 1} in this file is incomplete.`);
    const g = readGraph(w, `workflow "${w.name ?? i + 1}"`);
    remap(g);
    return {
      ...g, id: ids.get(w.id) ?? uid('wf_'), name: String(w.name ?? 'Imported workflow').slice(0, 100), description: String(w.description ?? '').slice(0, 1000),
      concurrency: Math.min(16, Math.max(1, Number(w.concurrency) || 4)), allowSecrets: false, needsReview: true, createdAt: now, updatedAt: now,
      ...(typeof w.template === 'string' ? { template: w.template } : {}),
    } satisfies Workflow;
  });
}
