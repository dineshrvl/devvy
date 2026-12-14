/**
 * Running any k6 script (hand-written, from the builder, or generated from a test definition) here or on
 * load nodes. The script is bundled with its local modules and data files; its pass/fail criteria are read
 * with `k6 inspect` so a distributed run can judge them on the merged results (each node only sees its share,
 * so k6's own thresholds are off on the nodes).
 */
import { execFile } from 'node:child_process';
import * as path from 'node:path';
import type { NodeConfig } from '../distributed/nodes';
import { k6Env } from '../k6/runner';
import { hostsOfScript } from '../k6/safety';
import { thresholdsFromOptions, type ThresholdSpec } from '../run/thresholds';
import { bundleScript, type ScriptBundle } from './bundle';

export interface PreparedScript {
  bundle: ScriptBundle;
  /** The entry script's source. */
  source: string;
  hosts: string[];
  /** Problems that stop the run (files not found). */
  errors: string[];
  /** Things the user should know (dynamic open() calls). */
  warnings: string[];
}

export function prepareScript(entryPath: string, extraFiles: string[] = []): PreparedScript {
  const bundle = bundleScript(entryPath, extraFiles);
  const source = bundle.files.find((f) => f.name === bundle.entry)!.data.toString('utf8');
  const hosts = [...new Set(bundle.files.filter((f) => /\.(m?js|ts)$/i.test(f.name)).flatMap((f) => hostsOfScript(f.data.toString('utf8'))))];
  const errors = bundle.missing.map((m) => `File not found: ${m}`);
  const warnings = bundle.dynamic.map((d) => `${d} reads a file by a computed name: add it with --file (CLI) so it is uploaded to the nodes.`);
  return { bundle, source, hosts, errors, warnings };
}

export interface InspectResult { options: Record<string, unknown>; thresholds: ThresholdSpec[]; usesBrowser: boolean }

/** The script's options as k6 resolves them (`k6 inspect`), with its thresholds as specs. */
export function inspectScript(bin: string, entryPath: string, env: Record<string, string> = {}, vars: Record<string, string> = {}): Promise<InspectResult> {
  const args = ['inspect'];
  for (const [k, v] of Object.entries(vars)) args.push('-e', `${k}=${v}`);
  args.push(path.basename(entryPath));
  return new Promise((resolve, reject) => {
    execFile(bin, args, { cwd: path.dirname(entryPath), env: k6Env(env), timeout: 60_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`k6 could not read the script: ${(stderr || err.message).trim().split('\n').slice(-3).join(' ')}`));
      try {
        const o = JSON.parse(stdout) as { options?: Record<string, unknown> } & Record<string, unknown>;
        const options = (o.options ?? o) as Record<string, unknown>;
        const scen = (options.scenarios ?? {}) as Record<string, { options?: { browser?: unknown } }>;
        resolve({ options, thresholds: thresholdsFromOptions(options.thresholds), usesBrowser: Object.values(scen).some((s) => !!s?.options?.browser) });
      } catch (e) { reject(new Error(`Unexpected output from k6 inspect: ${(e as Error).message}`)); }
    });
  });
}

/**
 * Nodes and their weights from a spec like { "us-east": 60, "eu-west": 40 }: a key is a node name or a
 * label (the nodes with that label share its weight equally). With no spec: every node, weighted by max VUs.
 */
export function pickNodes(all: NodeConfig[], spec?: Record<string, number>): { nodes: NodeConfig[]; weights?: number[] } {
  if (!spec || !Object.keys(spec).length) return { nodes: all };
  const w = new Map<string, number>();
  for (const [key, weight] of Object.entries(spec)) {
    if (!(Number(weight) > 0)) throw new Error(`The weight of ${key} must be above 0.`);
    const byName = all.filter((n) => n.name === key || n.id === key);
    const group = byName.length ? byName : all.filter((n) => n.labels.includes(key));
    if (!group.length) throw new Error(`No node or label is called "${key}".`);
    for (const n of group) w.set(n.id, (w.get(n.id) ?? 0) + Number(weight) / group.length);
  }
  const nodes = all.filter((n) => w.has(n.id));
  // Whole numbers for the segment split, keeping the ratios (3 decimals).
  return { nodes, weights: nodes.map((n) => Math.max(1, Math.round(w.get(n.id)! * 1000))) };
}

/** "us-east=60,eu-west=40" → { "us-east": 60, "eu-west": 40 }. */
export function parseWeights(s: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const part of s.split(',').map((x) => x.trim()).filter(Boolean)) {
    const m = /^([\w.-]+)\s*[=:]\s*(\d+(?:\.\d+)?)%?$/.exec(part);
    if (!m) throw new Error(`Weights look like name=60,other=40 (got "${part}").`);
    out[m[1]] = Number(m[2]);
  }
  return out;
}
