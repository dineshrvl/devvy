/**
 * The Dmeter Test Plan page and its host talk only through these messages (postMessage of plain JSON).
 * The VS Code panel is one host; a desktop shell (Tauri, Electron) can host the same page by answering
 * the same messages with the same core. No per-request data ever crosses: live runs send one aggregated
 * tick per second at most, and a recorded sample's full request/response only when the page asks for it.
 */
import type { NodeConfig } from '../core/distributed/nodes';
import type { ConnectionReport } from '../core/distributed/nodeOps';
import type { PinnedKey } from '../core/distributed/knownHosts';
import type { ImportReport } from '../core/plan/jmx';
import type { PlanNode } from '../core/plan/model';
import type { RecordedSample, SessionTick } from '../core/run/session';
import type { Comparison, HistoryItem } from '../core/run/compare';
import type { Insight } from '../core/run/insights';

export interface PlanDoc {
  plan: PlanNode;
  /** The .jmx file it was opened from or saved to. */
  path?: string;
  dirty?: boolean;
}

export interface NodeView extends NodeConfig {
  /** Which secrets are stored (never their values). */
  hasPassword: boolean;
  hasPassphrase: boolean;
  hasJumpPassword: boolean;
  pinnedKey?: PinnedKey;
  report?: ConnectionReport & { at: string };
}

export interface RunTarget {
  /** Run here, or on these nodes (by id) / labels. */
  where: 'local' | 'nodes';
  nodeIds?: string[];
  labels?: string[];
  tunnels?: { remotePort: number; host: string; port: number }[];
  /** Allow a second run of the same plan while one is going. */
  allowParallel?: boolean;
}

/** A run the host knows, for run pickers: what it ran and whether it can be started again. */
export interface RunInfo { id: string; name: string; state: string; kind?: 'plan' | 'script' | 'suite'; file?: string; again?: boolean }

/** How to run a suite or a k6 script from the editor. */
export interface ScriptRunOptions {
  /** Load nodes by id; none: this machine. */
  nodeIds?: string[];
  /** Node name or label → share of the load (scripts); default: max VUs. */
  weights?: Record<string, number>;
  /** Suites: only workflows with / without these tags. */
  tags?: string[];
  excludeTags?: string[];
  /** Suites: steps without an agent run on the chosen nodes instead of here. */
  everywhere?: boolean;
  /** -e NAME=value. */
  vars?: Record<string, string>;
  /** More k6 outputs (influxdb=…). */
  outputs?: string[];
}

export type ToPlanPage =
  | { type: 'init'; doc: PlanDoc; nodes: NodeView[]; runs: RunInfo[]; tickMs: number; ai?: boolean; tab?: string }
  /** Show this tab (the Load Nodes command opens the page on Nodes). */
  | { type: 'tab'; tab: string }
  | { type: 'explanation'; id: string; text?: string; error?: string; by?: string }
  | { type: 'runs'; runs: RunInfo[]; current?: string }
  | { type: 'doc'; doc: PlanDoc; report?: ImportReport }
  | { type: 'saved'; path: string; scriptPath: string }
  | { type: 'script'; script: string; warnings: string[]; seq: number }
  | { type: 'tick'; tick: SessionTick }
  | { type: 'sample'; sample: RecordedSample | null }
  | { type: 'nodes'; nodes: NodeView[] }
  | { type: 'nodeBusy'; id: string; busy: boolean; text?: string }
  | { type: 'secretState'; names: Record<string, boolean> }
  | { type: 'toast'; message: string; kind: 'info' | 'error' }
  /** A finished run's analysis: insights, the comparison with a baseline, and runs it can be compared with. */
  | { type: 'analysis'; id: string; insights: Insight[]; comparison: Comparison | null; history: Pick<HistoryItem, 'id' | 'name' | 'state' | 'startedAt' | 'count' | 'p95'>[] };

export type FromPlanPage =
  | { type: 'ready' }
  /** The page left the Load Nodes view for the plan editor (the panel title follows). */
  | { type: 'view:plan' }
  | { type: 'plan:new' }
  | { type: 'plan:open' }
  | { type: 'plan:changed'; plan: PlanNode }
  | { type: 'plan:save'; plan: PlanNode; saveAs?: boolean }
  | { type: 'plan:script'; plan: PlanNode; seq: number }
  | { type: 'plan:scriptEditor'; script: string; name: string }
  | { type: 'plan:secrets'; plan: PlanNode }
  | { type: 'plan:secret'; name: string }
  | { type: 'run:start'; plan: PlanNode; target: RunTarget; script?: string }
  | { type: 'run:stop'; id: string }
  | { type: 'run:shutdown'; id: string }
  | { type: 'run:attach'; id?: string }
  /** Start the same suite or script again with the same choices. */
  | { type: 'run:again'; id: string }
  /** Insights and the comparison of a finished run with `baseId` (default: the previous run of the same test; '' for none). */
  | { type: 'run:analyse'; id: string; baseId?: string }
  /** An AI explanation of a finished run (when AI is turned on). */
  | { type: 'run:explain'; id: string; baseId?: string }
  | { type: 'run:sample'; runId: string; sampleId: number }
  | { type: 'run:report'; id: string }
  | { type: 'nodes:save'; node: NodeConfig }
  | { type: 'nodes:remove'; id: string }
  | { type: 'nodes:secret'; id: string; what: 'password' | 'passphrase' | 'jump-password' | 'jump-passphrase' }
  | { type: 'nodes:test'; id: string }
  | { type: 'nodes:installK6'; id: string; source: 'download' | 'upload' }
  | { type: 'nodes:forgetKey'; id: string };
