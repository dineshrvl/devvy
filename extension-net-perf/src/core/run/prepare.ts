/**
 * Getting a plan ready to run: Include Controller files read, the k6 script generated, data files (CSV,
 * uploads, protos) copied next to it under safe relative names, and the secrets it reads listed (names
 * only). Used by the extension and the CLI alike.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { jmxToPlan } from '../plan/jmx';
import { planToK6, type PlanGenOptions, type PlanScript } from '../plan/k6gen';
import { walk, str, type PlanNode } from '../plan/model';

export interface PreparedPlan {
  gen: PlanScript;
  scriptPath: string;
  files: { name: string; data: Buffer }[];
  /** Data files the plan names that were not found. */
  missing: string[];
  /** ${__env(NAME)} names the plan reads (secrets and settings from the environment). */
  envNames: string[];
}

/** ${__env(NAME)} and ${__env(NAME,…)} names in a plan. */
export function envNamesOfPlan(plan: PlanNode): string[] {
  const out = new Set<string>();
  const text = JSON.stringify(plan);
  for (const m of text.matchAll(/__env\(\s*([A-Za-z_][A-Za-z0-9_]*)/g)) out.add(m[1]);
  return [...out];
}

/** Plans of the Include Controllers (paths relative to the plan's folder), read recursively. */
export function loadIncludes(plan: PlanNode, planDir: string, depth = 0, acc: Record<string, PlanNode> = {}): Record<string, PlanNode> {
  if (depth > 5) return acc;
  walk(plan, (n) => {
    if (n.type !== 'IncludeController' || !n.enabled) return;
    const p = str(n.props.path);
    if (!p || acc[p]) return;
    try {
      const inc = jmxToPlan(fs.readFileSync(path.resolve(planDir, p), 'utf8')).plan;
      acc[p] = inc;
      loadIncludes(inc, path.dirname(path.resolve(planDir, p)), depth + 1, acc);
    } catch { /* reported as a warning by the generator */ }
  });
  return acc;
}

/** The name a data file gets in the run folder: its relative path if it stays inside, else data/<name>. */
export function runFileName(p: string, taken: Set<string>): string {
  const norm = p.replace(/\\/g, '/');
  let name = !path.isAbsolute(p) && !/^[A-Za-z]:/.test(p) && !norm.split('/').includes('..') ? norm.replace(/^\.\//, '') : `data/${path.basename(norm)}`;
  name = name.split('/').map((s) => s.replace(/[^A-Za-z0-9._-]+/g, '_')).filter(Boolean).join('/') || 'data/file';
  let out = name, i = 2;
  while (taken.has(out)) out = name.replace(/(\.[^./]*)?$/, `-${i++}$1`);
  taken.add(out);
  return out;
}

export function preparePlanRun(plan: PlanNode, o: { planDir: string; runDir: string; gen?: PlanGenOptions }): PreparedPlan {
  fs.mkdirSync(o.runDir, { recursive: true });
  const taken = new Set<string>(['plan.k6.js', 'launch.sh']);
  const names = new Map<string, string>();
  const fileName = (p: string) => { if (!names.has(p)) names.set(p, runFileName(p, taken)); return names.get(p)!; };
  const gen = planToK6(plan, { includes: loadIncludes(plan, o.planDir), ...o.gen, fileName });
  const files: PreparedPlan['files'] = [];
  const missing: string[] = [];
  for (const f of gen.files) {
    const name = fileName(f);
    try {
      const data = fs.readFileSync(path.resolve(o.planDir, f));
      files.push({ name, data });
      fs.mkdirSync(path.dirname(path.join(o.runDir, name)), { recursive: true });
      fs.writeFileSync(path.join(o.runDir, name), data);
    } catch { missing.push(f); }
  }
  const scriptPath = path.join(o.runDir, 'plan.k6.js');
  fs.writeFileSync(scriptPath, gen.script);
  return { gen, scriptPath, files, missing, envNames: envNamesOfPlan(plan) };
}
