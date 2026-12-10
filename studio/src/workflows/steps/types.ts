import type { ApiClient } from '~/platform/api';
import type { Mode, Tool } from '~/core/types';
import type { Variable } from '~/core/variables';
import type { Scope } from '../expr';
import type { Graph, PortSpec, Step, Workflow } from '../model';

/** Marks an output port whose branch was not taken (the other side of a condition, for example). */
export const SKIP = Symbol('not taken');

export interface SettingSpec {
  id: string;
  label: string;
  kind: 'text' | 'textarea' | 'code' | 'number' | 'toggle' | 'select' | 'expr' | 'workflow';
  default?: unknown;
  choices?: { value: string; label: string }[];
  help?: string;
  placeholder?: string;
  language?: string;
  /** Holds a secret (token, password). Blanked on export unless it is a {{template}}. */
  secret?: boolean;
  /** Not filled in before the step runs (the step evaluates it itself, per item for example). */
  raw?: boolean;
  showIf?: (s: Record<string, any>) => boolean;
}

/** What the engine needs to look things up. Injected so the engine runs without the UI. */
export interface Catalog {
  mode(id: string): { mode: Mode; tool: Tool; opt?: Record<string, any>; rename?: (o: Record<string, any>) => Record<string, any> } | undefined;
  workflow(id: string): Workflow | undefined;
  /** Requests saved in the API client, for the Saved API request step. */
  savedRequests?(): { id: string; name: string; method: string; url: string; collectionName: string }[];
  /** Why the saved requests are not listed yet (still loading, or the load failed), or null. */
  savedRequestsStatus?(): string | null;
  /** Why a tool is turned off for the device's role (access/runtime.ts), or null. */
  blocked?(toolId: string): string | null;
}

/** The API client's answer for a saved request (see src/legacy/apitools/engine.ts, sendSavedRequest). */
export interface SavedRequestResult {
  ok: boolean; status: number;
  response: { status: number; statusText: string; headers: [string, string][]; text: string; json?: unknown; elapsedMs: number; size: number; url: string } | null;
  tests: { name: string; pass: boolean; detail: string }[];
  logs: string[];
  variables: Record<string, string | null>;
  error: string;
}

export interface HttpRequest {
  method: string; url: string; headers: Record<string, string>; body?: string;
  timeoutS: number; followRedirects: boolean; verifyTls: boolean;
}
export interface HttpResponse { status: number; statusText: string; headers: Record<string, string>; body: string; ms: number; size: number }

export interface SandboxRun { ok: boolean; text?: string; json?: boolean; error?: string; logs: string[] }

export interface EngineHost {
  catalog: Catalog;
  api: ApiClient;
  /** Variables of the active environment. Secret ones are dropped unless the workflow may use them. */
  env: Variable[];
  /** Runs Transform (JavaScript) steps. The app uses the user-tool sandbox. */
  runCode?: (code: string, data: { input: string; options: Record<string, unknown>; vars: Record<string, string> }, opts: { timeoutMs?: number; signal?: AbortSignal }) => Promise<SandboxRun>;
  /** Sends API request steps. Defaults to the backend proxy at /studio/http/send. */
  http?: (req: HttpRequest, signal: AbortSignal) => Promise<HttpResponse>;
  /** Sends a request saved in the API client, with its scripts, auth and checks. */
  sendSavedRequest?: (input: { requestId: string; variables?: Record<string, string>; commit?: boolean; signal?: AbortSignal }) => Promise<SavedRequestResult>;
  /** Saves an Output step's file: download, Save As dialog or cloud. */
  saveFile?: (name: string, blob: Blob, how: string) => Promise<string | void>;
  /** The hosted web app: there is no local engine, so Python, shell and SSH steps cannot run. */
  hosted?: boolean;
  /** Whether this device may use a paid feature. Absent: every step may run (the headless runner). */
  can?: (feature: string) => boolean;
}

export interface StepContext {
  step: Step;
  settings: Record<string, any>;
  inputs: Record<string, unknown>;
  /** Values provided for the workflow's input steps. */
  given: Record<string, unknown>;
  scope: Scope;
  host: EngineHost;
  signal: AbortSignal;
  log(line: string): void;
  /** Report output ports discovered while running (tool steps). */
  learn(ports: PortSpec[]): void;
  /** Run a graph (for-each body, sub-workflow) with input values. */
  runGraph(graph: Graph, inputs: Record<string, unknown>, opts?: { concurrency?: number; label?: string }): Promise<{ status: string; error?: string; outputs: Record<string, unknown> }>;
}

export type StepGroup = 'input-output' | 'api' | 'code' | 'ai' | 'remote' | 'transform' | 'control' | 'tool';

export interface StepKind {
  kind: string;
  label: string;
  group: StepGroup;
  icon: string;
  description: string;
  settings?: SettingSpec[] | ((step: Step, cat: Catalog) => SettingSpec[]);
  ports(step: Step, cat: Catalog): { inputs: PortSpec[]; outputs: PortSpec[] };
  /** Runs on the local engine (desktop app or VS Code), not on the hosted web app. */
  needsEngine?: boolean;
  /** A paid feature (platform/license.ts) needed to add or run this step. Its plan comes from the policy. */
  feature?: string;
  /** Runs even when some incoming edges carry nothing (merge). */
  acceptsPartial?: boolean;
  /** Extra checks before a run. */
  validate?(step: Step, cat: Catalog): string[];
  /** A new step of this kind: default settings, inputs and body. */
  create?(): Partial<Step>;
  run(ctx: StepContext): Promise<Record<string, unknown>>;
}

export const settingSpecs = (k: StepKind, step: Step, cat: Catalog): SettingSpec[] =>
  typeof k.settings === 'function' ? k.settings(step, cat) : k.settings ?? [];

export const choice = (...vals: (string | [string, string])[]) => vals.map((v) => (Array.isArray(v) ? { value: v[0], label: v[1] } : { value: v, label: v }));
