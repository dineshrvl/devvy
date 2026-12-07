/** Control steps: branches, loops, waiting, merging, stopping and calling another workflow. */
import { evaluate, truthy } from '../expr';
import { uid, type Graph, type PortSpec } from '../model';
import { isTable, tableToRecords, toText } from '../values';
import { SKIP, type StepKind } from './types';

const cases = (s: unknown) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);

export const ifStep: StepKind = {
  kind: 'if', label: 'If / else', group: 'control', icon: 'GitBranch',
  description: 'Sends the input value down the Yes or the No port, depending on a condition. Steps after the other port are skipped.',
  settings: [{ id: 'condition', label: 'Condition', kind: 'expr', placeholder: 'value.status == 200 && inputs.dry_run != true', help: 'value is the input value. Any other step or input can be read as well.' }],
  create: () => ({ settings: { condition: '' } }),
  ports: () => ({ inputs: [{ id: 'value', label: 'Value', type: 'any' }], outputs: [{ id: 'true', label: 'Yes', type: 'any', primary: true }, { id: 'false', label: 'No', type: 'any' }, { id: 'result', label: 'Result', type: 'boolean' }] }),
  async run(ctx) {
    const cond = String(ctx.settings.condition ?? '').trim();
    if (!cond) throw new Error('Write the condition to test.');
    const value = ctx.inputs.value;
    const yes = truthy(evaluate(cond, { ...ctx.scope, value }));
    ctx.log(`Condition is ${yes ? 'true' : 'false'}.`);
    return { true: yes ? value ?? true : SKIP, false: yes ? SKIP : value ?? false, result: yes };
  },
};

export const switchStep: StepKind = {
  kind: 'switch', label: 'Switch', group: 'control', icon: 'Split',
  description: 'Compares a value with a list of cases and sends the input down the port of the first match, or Other.',
  settings: [
    { id: 'expr', label: 'Value to compare', kind: 'expr', placeholder: 'value.type', help: 'Empty compares the input value itself.' },
    { id: 'cases', label: 'Cases', kind: 'text', placeholder: 'image, video, audio', help: 'Comma-separated. Each becomes an output port.' },
  ],
  create: () => ({ settings: { expr: '', cases: '' } }),
  ports: (step) => ({
    inputs: [{ id: 'value', label: 'Value', type: 'any' }],
    outputs: [...cases(step.settings.cases).map((c, i): PortSpec => ({ id: `case${i + 1}`, label: c, type: 'any', primary: i === 0 })), { id: 'other', label: 'Other', type: 'any', primary: !cases(step.settings.cases).length }],
  }),
  async run(ctx) {
    const value = ctx.inputs.value;
    const e = String(ctx.settings.expr ?? '').trim();
    const key = toText(e ? evaluate(e, { ...ctx.scope, value }) : value);
    const list = cases(ctx.settings.cases);
    const hit = list.indexOf(key);
    ctx.log(hit >= 0 ? `Matched "${list[hit]}".` : `No case matched "${key}".`);
    const out: Record<string, unknown> = { other: hit < 0 ? value ?? key : SKIP };
    list.forEach((_, i) => { out[`case${i + 1}`] = i === hit ? value ?? key : SKIP; });
    return out;
  },
};

/** A new for-each body: inputs item and index, one output called result. */
export function newBody(): Graph {
  return {
    steps: [
      { id: 'item', kind: 'input', name: 'Item', settings: { type: 'json', label: 'Current item' }, inputs: {}, position: { x: 0, y: 0 } },
      { id: 'index', kind: 'input', name: 'Index', settings: { type: 'number', label: 'Position from 0' }, inputs: {}, position: { x: 0, y: 140 } },
      { id: 'result', kind: 'output', name: 'Result', settings: { save: 'none' }, inputs: { value: '{{inputs.item}}' }, position: { x: 360, y: 0 } },
    ],
    edges: [{ id: uid('e_'), from: { step: 'item', port: 'value' }, to: { step: 'result', port: 'value' } }],
    notes: [],
  };
}

export const forEachStep: StepKind = {
  kind: 'foreach', label: 'For each', group: 'control', icon: 'Repeat',
  description: 'Runs its own small workflow (the body) once for every item of a list or row of a table, and collects the results in order.',
  settings: [
    { id: 'concurrency', label: 'At the same time', kind: 'number', default: 4, help: 'How many items run at once (1 to 16).' },
    { id: 'onItemError', label: 'When an item fails', kind: 'select', choices: [{ value: 'stop', label: 'Stop the loop' }, { value: 'skip', label: 'Leave it out and carry on' }], default: 'stop' },
  ],
  create: () => ({ settings: { concurrency: 4, onItemError: 'stop' }, body: newBody() }),
  ports: () => ({
    inputs: [{ id: 'items', label: 'Items', type: 'any', required: true, hint: 'A list, a table, or text with one item per line' }],
    outputs: [{ id: 'results', label: 'Results', type: 'json', primary: true }, { id: 'errors', label: 'Errors', type: 'json' }, { id: 'count', label: 'Count', type: 'number' }],
  }),
  validate: (step) => (step.body?.steps.some((s) => s.kind === 'output') ? [] : ['The loop body has no Workflow output step, so it collects nothing.']),
  async run(ctx) {
    const body = ctx.step.body;
    if (!body) throw new Error('This loop has no body.');
    const v = ctx.inputs.items;
    const items = isTable(v) ? tableToRecords(v) : Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\r?\n/).filter((l) => l.trim()) : v && typeof v === 'object' ? Object.entries(v).map(([key, value]) => ({ key, value })) : v === undefined ? [] : [v];
    const limit = Math.min(16, Math.max(1, Number(ctx.settings.concurrency) || 1));
    const results: unknown[] = new Array(items.length);
    const errors: { index: number; error: string }[] = [];
    const outs = body.steps.filter((s) => s.kind === 'output');
    let next = 0, failed: string | undefined;
    const worker = async () => {
      while (next < items.length && !failed && !ctx.signal.aborted) {
        const i = next++;
        const r = await ctx.runGraph(body, { item: items[i], index: i }, { concurrency: 2, label: `item ${i + 1}` });
        if (r.status !== 'done') {
          errors.push({ index: i, error: r.error ?? r.status });
          if (ctx.settings.onItemError !== 'skip') failed = `Item ${i + 1} failed: ${r.error ?? r.status}`;
          results[i] = SKIP;
          continue;
        }
        results[i] = outs.length === 1 ? r.outputs[outs[0].id] : r.outputs;
      }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    if (ctx.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    if (failed) throw new Error(failed);
    const list = results.filter((r) => r !== SKIP);
    ctx.log(`Ran ${items.length} item${items.length === 1 ? '' : 's'}${errors.length ? `, ${errors.length} failed` : ''}.`);
    return { results: list, errors, count: list.length };
  },
};

export const delayStep: StepKind = {
  kind: 'delay', label: 'Wait', group: 'control', icon: 'Timer',
  description: 'Waits, then passes the input value on unchanged. Use it to space out requests to a rate-limited API.',
  settings: [{ id: 'ms', label: 'Wait for', kind: 'number', default: 1000, help: 'Milliseconds (1000 is one second). At most 10 minutes.' }],
  create: () => ({ settings: { ms: 1000 } }),
  ports: () => ({ inputs: [{ id: 'value', label: 'Value', type: 'any' }], outputs: [{ id: 'value', label: 'Value', type: 'any', primary: true }] }),
  async run(ctx) {
    const ms = Math.min(600_000, Math.max(0, Number(ctx.settings.ms) || 0));
    await new Promise<void>((res, rej) => {
      const t = setTimeout(res, ms);
      ctx.signal.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('Cancelled', 'AbortError')); }, { once: true });
    });
    return { value: ctx.inputs.value };
  },
};

export const mergeStep: StepKind = {
  kind: 'merge', label: 'First available', group: 'control', icon: 'GitMerge',
  description: 'Joins branches back together: passes on the first of its inputs that has a value. Put it after an If / else so later steps run whichever way it went.',
  acceptsPartial: true,
  ports: () => ({
    inputs: [{ id: 'a', label: 'A', type: 'any' }, { id: 'b', label: 'B', type: 'any' }, { id: 'c', label: 'C', type: 'any' }],
    outputs: [{ id: 'value', label: 'Value', type: 'any', primary: true }],
  }),
  async run(ctx) {
    for (const k of ['a', 'b', 'c']) if (ctx.inputs[k] !== undefined) return { value: ctx.inputs[k] };
    return { value: SKIP };
  },
};

/** The check lines of an Expect step: one condition per line; blank lines and # comments are left out. */
export const checkLines = (s: unknown) => String(s ?? '').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

export const expectStep: StepKind = {
  kind: 'expect', label: 'Expect', group: 'control', icon: 'ListChecks',
  description: 'Checks the data at this point of the run, one condition per line, and passes the value on. Stops the run when a check fails, or just reports it.',
  settings: [
    { id: 'checks', label: 'Checks', kind: 'expr', placeholder: '# value is the input\nvalue.status == 200\nvalue.body.items | length > 0\nvalue.body.items[0].price >= 0', help: 'One condition per line. value is the input value; other steps and inputs can be read too. Lines starting with # are notes.' },
    { id: 'onFail', label: 'When a check fails', kind: 'select', choices: [{ value: 'stop', label: 'Stop the run' }, { value: 'continue', label: 'Report it and carry on' }], default: 'stop' },
  ],
  create: () => ({ settings: { checks: '', onFail: 'stop' } }),
  ports: () => ({
    inputs: [{ id: 'value', label: 'Value', type: 'any' }],
    outputs: [
      { id: 'value', label: 'Value', type: 'any', primary: true, hint: 'The input, passed on unchanged' },
      { id: 'passed', label: 'All passed', type: 'boolean' },
      { id: 'results', label: 'Results', type: 'json', hint: '[{check, ok, error?}]' },
    ],
  }),
  validate: (step) => (checkLines(step.settings.checks).length ? [] : ['Write at least one check.']),
  async run(ctx) {
    const value = ctx.inputs.value;
    const results: { check: string; ok: boolean; error?: string }[] = [];
    for (const check of checkLines(ctx.settings.checks)) {
      try { results.push({ check, ok: truthy(evaluate(check, { ...ctx.scope, value })) }); }
      catch (e) { results.push({ check, ok: false, error: (e as Error).message }); }
    }
    for (const r of results) ctx.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.check}${r.error ? ` (${r.error})` : ''}`);
    const failed = results.filter((r) => !r.ok);
    ctx.log(`${results.length - failed.length} of ${results.length} checks passed.`);
    if (failed.length && ctx.settings.onFail !== 'continue') throw new Error(`Expectation failed: ${failed.map((r) => r.check).join('; ')}`);
    return { value, passed: !failed.length, results };
  },
};

export const stopStep: StepKind = {
  kind: 'stop', label: 'Stop with error', group: 'control', icon: 'OctagonX',
  description: 'Fails the run with your message when it is reached. Put it after an If / else to stop on bad data.',
  settings: [{ id: 'message', label: 'Message', kind: 'text', placeholder: 'The token has expired ({{inputs.token | slice:0,8}}...)' }],
  create: () => ({ settings: { message: 'Stopped.' } }),
  ports: () => ({ inputs: [{ id: 'value', label: 'Value', type: 'any' }], outputs: [] }),
  async run(ctx) { throw new Error(String(ctx.settings.message || 'Stopped by a Stop with error step.')); },
};

export const subWorkflowStep: StepKind = {
  kind: 'workflow', label: 'Run workflow', group: 'control', icon: 'Workflow',
  description: 'Runs another saved workflow. Its inputs become this step\'s input ports and its outputs become output ports.',
  settings: [{ id: 'workflow', label: 'Workflow', kind: 'workflow' }],
  create: () => ({ settings: { workflow: '' } }),
  ports(step, cat) {
    const wf = cat.workflow(step.settings.workflow);
    const ins = (wf?.steps ?? []).filter((s) => s.kind === 'input');
    const outs = (wf?.steps ?? []).filter((s) => s.kind === 'output');
    return {
      inputs: ins.map((s) => ({ id: s.id, label: s.settings.label || s.name || s.id, type: s.settings.type === 'file' || s.settings.type === 'files' ? 'files' : s.settings.type === 'choice' ? 'text' : s.settings.type ?? 'text', required: !!s.settings.required })),
      outputs: [{ id: 'outputs', label: 'All outputs', type: 'json', primary: true }, ...outs.map((s): PortSpec => ({ id: s.id, label: s.name || s.id, type: 'any' }))],
    };
  },
  validate(step, cat) {
    if (!step.settings.workflow) return ['Choose the workflow to run.'];
    return cat.workflow(step.settings.workflow) ? [] : ['The chosen workflow no longer exists.'];
  },
  async run(ctx) {
    const wf = ctx.host.catalog.workflow(ctx.settings.workflow);
    if (!wf) throw new Error('The chosen workflow no longer exists.');
    const r = await ctx.runGraph(wf, ctx.inputs, { concurrency: wf.concurrency, label: wf.name });
    if (r.status !== 'done') throw new Error(`"${wf.name}" ${r.status === 'cancelled' ? 'was cancelled' : `failed: ${r.error ?? ''}`}`);
    return { outputs: r.outputs, ...r.outputs };
  },
};
