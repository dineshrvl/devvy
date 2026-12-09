/**
 * What a first-time user is shown about workflows (#28): three starter templates that run on this
 * device with their own sample data, one line on each kind of step, and how a run reads step by step.
 */
import type { StepState } from './engine';
import type { Graph } from './model';
import type { StepGroup } from './steps';
import { isFile, isFiles, isTable, toText } from './values';

/** Starters: no network, no engine and no files needed, so the first Run works anywhere. */
export const STARTERS: { id: string; why: string }[] = [
  { id: 'emails-unique', why: 'Three tools in a row: the simplest kind of workflow.' },
  { id: 'csv-filter-sort', why: 'Reads a table, keeps some rows and sorts them. Uses a second input.' },
  { id: 'jwt-expiry', why: 'Branches with an If step: one path for a good token, another for an expired one.' },
];

/** One line on each kind of step, in the order the Add a step list shows them (steps/index.ts GROUPS). */
export const BLOCKS: Record<StepGroup, { icon: string; line: string }> = {
  'input-output': { icon: 'LogIn', line: 'Where data comes in (asked for when you run) and where results come out.' },
  api: { icon: 'Globe', line: 'Call a web API, or a request you saved in the API Client.' },
  code: { icon: 'Code', line: 'Your own JavaScript, Python or shell command, for anything the other steps cannot do.' },
  ai: { icon: 'Sparkles', line: 'Ask an AI model to summarise, label or rewrite what reaches it.' },
  remote: { icon: 'Server', line: 'Run a command, or copy a file, on a server over SSH.' },
  transform: { icon: 'Shuffle', line: 'Reshape data: pick fields, filter, sort, remove duplicates, convert CSV and JSON.' },
  control: { icon: 'GitBranch', line: 'Decide what runs: branch with If or Switch, check a value, repeat For each item, wait or stop.' },
  tool: { icon: 'Wrench', line: 'Any Devvy tool as one step, such as Format JSON, Hash or Extract emails.' },
};

/** How a run goes, in one line for the run log: "Running step 2 of 5: Sort", "5 of 5 steps done". */
export function runProgress(graph: Graph, states: Record<string, StepState>, busy: boolean): string {
  const total = graph.steps.filter((s) => !s.disabled).length;
  const list = Object.values(states);
  const done = list.filter((s) => s.status === 'done').length;
  const failed = graph.steps.find((s) => states[s.id]?.status === 'failed');
  const running = graph.steps.filter((s) => states[s.id]?.status === 'running');
  if (busy && running.length) {
    const n = list.filter((s) => s.status !== 'pending').length;
    return `Running step ${Math.min(n, total)} of ${total}: ${running.map((s) => s.name || s.id).join(', ')}`;
  }
  if (failed) return `Stopped at ${failed.name || failed.id} after ${done} of ${total} step${total === 1 ? '' : 's'}`;
  if (!list.length) return '';
  const skipped = list.filter((s) => s.status === 'skipped').length;
  return `${done} of ${total} step${total === 1 ? '' : 's'} done${skipped ? `, ${skipped} skipped` : ''}`;
}

/** A short look at a step's result for the run log: the first line or so of its main output. */
export function preview(outputs: Record<string, unknown> | undefined, max = 120): string {
  if (!outputs) return '';
  const keys = Object.keys(outputs);
  if (!keys.length) return '';
  const v = outputs.output ?? outputs.value ?? outputs[keys[0]];
  // Some values have no text form (JSON.stringify gives undefined for them): show nothing rather than fail.
  const plain = (x: unknown) => { try { return String(toText(x) ?? '').replace(/\s+/g, ' '); } catch { return ''; } };
  let text: string;
  if (isFile(v)) text = `file ${v.name}`;
  else if (isFiles(v)) text = `${v.length} files`;
  else if (isTable(v)) text = `table, ${v.rows.length} row${v.rows.length === 1 ? '' : 's'}: ${v.columns.join(', ')}`;
  else if (Array.isArray(v)) text = `${v.length} item${v.length === 1 ? '' : 's'}: ${plain(v)}`;
  else text = plain(v);
  text = text.trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
