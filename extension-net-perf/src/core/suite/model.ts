/**
 * A test suite: the engine's model, read from QPT YAML (src/core/suite/qpt.ts) or written by hand.
 *
 *   suite → phases (run one after another) → workflows (a phase's workflows run at the same time)
 *         → steps (in order; a `group` of adjacent steps runs in parallel)
 *
 * Load per workflow: every iteration of a workflow is one journey; a step with `threads: t` runs on t
 * concurrent virtual users, each repeating it `iterations` times per journey. So the number of calls of a
 * step is workflow iterations × step iterations × threads (QPT's count), but the calls are made by real
 * concurrent users, and timings are wall-clock, per step and per journey.
 *
 * Where a step runs: `agents` (name or label → weight, optional concurrency). Without agents it runs on
 * this machine, or on the default nodes of the run.
 */

export type StepAction = 'api_call' | 'k6_test' | 'k6_script' | 'jmeter_test' | 'python' | 'shell' | 'browser' | 'temporal';

/** A Temporal workflow started on a cluster through its gRPC API, timed from start to close. */
export interface TemporalCall { address: string; namespace: string; workflow: string; taskQueue: string; input?: unknown; tls: boolean; waitForResult: boolean; details: boolean; timeoutSec: number; idPrefix: string;
  /** Without server reflection: a folder of Temporal's .proto files (temporalio/api) and the service file in it. */
  protos?: { dir: string; file: string } }

export interface HttpCall { name: string; url: string; method: string; headers: Record<string, string>; body?: unknown }

export interface AgentShare { weight: number; concurrency?: number }

export interface Step {
  name: string;
  action: StepAction;
  /** Adjacent steps with the same group run in parallel. */
  group?: string;
  iterations: number;
  threads: number;
  /** Where it runs: node name or label → share. Empty: this machine (or the run's default nodes). */
  agents: Record<string, AgentShare>;
  /** api_call: one call; k6_test: its scenarios. */
  calls: HttpCall[];
  /** k6_test: k6 options (vus, duration, stages, thresholds…): a time-based load instead of iterations. */
  k6Options?: Record<string, unknown>;
  /** k6_script / jmeter_test / python: a file (absolute). */
  file?: string;
  /** python: inline code, the function name (convention: the step name) and its context. */
  code?: string;
  func?: string;
  context?: Record<string, unknown>;
  /** temporal: the cluster and the workflow to start. */
  temporal?: TemporalCall;
  /** browser: the page to open and what to wait for. */
  page?: { url: string; waitFor?: string };
  /** Seconds between iterations (QPT iteration_config.delay_between, k6 scenario think time). */
  thinkTime: number;
  timeoutSec?: number;
  /** python / shell: attempts before the step counts as failed (Temporal retry_policy.max_attempts). */
  retries?: number;
  tags: Record<string, string>;
}

export interface Workflow {
  key: string;
  name: string;
  /** Adjacent workflows with the same group run in parallel (one phase). */
  group?: string;
  tags: string[];
  iterations: number;
  steps: Step[];
}

export interface SuiteAgent { name: string; endpoint?: string; labels?: string[] }

export interface Suite {
  name: string;
  /** Folder of the definition: relative files resolve from here. */
  dir: string;
  workflows: Workflow[];
  /** Agent names the definition declares (mapped to load nodes by name or label). */
  agents: Record<string, SuiteAgent>;
  /** Pass/fail criteria on the merged results (k6 syntax). */
  thresholds: { metric: string; expr: string }[];
  /** Extra k6 outputs (monitoring.influxdb → influxdb=URL/db). */
  outputs: string[];
  /** Report settings. */
  report: { dir?: string; name?: string };
  /** Keys read but not used, and fixes applied while reading. */
  notes: string[];
}

export interface Phase { index: number; workflows: Workflow[] }

/** Phases: adjacent workflows sharing a group run together; others one by one. */
export function phasesOf(suite: Suite, filter?: { tags?: string[]; excludeTags?: string[] }): Phase[] {
  const wanted = suite.workflows.filter((w) => {
    if (filter?.tags?.length && !w.tags.some((t) => filter.tags!.includes(t))) return false;
    if (filter?.excludeTags?.length && w.tags.some((t) => filter.excludeTags!.includes(t))) return false;
    return true;
  });
  const out: Phase[] = [];
  for (const w of wanted) {
    const last = out[out.length - 1];
    if (last && w.group && last.workflows[0].group === w.group) last.workflows.push(w);
    else out.push({ index: out.length, workflows: [w] });
  }
  return out;
}

/** Adjacent steps sharing a group: run in parallel. */
export function stepBlocks(steps: Step[]): Step[][] {
  const out: Step[][] = [];
  for (const s of steps) {
    const last = out[out.length - 1];
    if (last && s.group && last[0].group === s.group) last.push(s);
    else out.push([s]);
  }
  return out;
}
