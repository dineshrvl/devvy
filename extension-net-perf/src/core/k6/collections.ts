/**
 * Collections: saved tests grouped in folders, each test with named scenarios (a load profile, variables
 * and thresholds), and per-collection environments (dev, staging, prod: variables, and secret names whose
 * values live in VS Code's SecretStorage). Plain files, so a team can commit them:
 *   <root>/collections/<id>.json   the collection
 *   <root>/tests/<name>.k6.js      the k6 scripts (with the builder state in a comment)
 * <root> is .devvy/perf in the workspace, else the extension's global storage.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import { generateScript, readSpecFrom } from './generate';
import { normalizeSpec, type KV, type LoadProfile, type TestSpec, type Threshold } from './model';
import { wrapperScript } from './runner';
import { scenarioOf } from './profiles';

export interface Scenario { name: string; load?: LoadProfile; thresholds?: Threshold[]; env: KV[] }
export interface CollectionTest { id: string; name: string; file: string; folder: string; scenarios: Scenario[] }
export interface Environment { name: string; vars: KV[]; secrets: string[] }
export interface Schedule { scenario: string; environment?: string; everyMinutes: number; enabled: boolean }
export interface Collection { version: 1; id: string; name: string; description: string; tests: CollectionTest[]; environments: Environment[]; schedule?: Schedule }

export const AS_WRITTEN = 'As written';

export const newId = () => randomBytes(6).toString('hex');
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'test';

export function newCollection(name: string): Collection {
  return { version: 1, id: newId(), name, description: '', tests: [], environments: [{ name: 'default', vars: [], secrets: [] }] };
}

export function normalizeCollection(raw: unknown): Collection {
  const c = (raw ?? {}) as Partial<Collection>;
  const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? v : []);
  return {
    version: 1, id: typeof c.id === 'string' && /^[\w-]+$/.test(c.id) ? c.id : newId(), name: String(c.name ?? 'Collection'), description: String(c.description ?? ''),
    tests: arr<CollectionTest>(c.tests).filter((t) => t && typeof t.file === 'string').map((t) => ({ id: t.id || newId(), name: String(t.name ?? path.posix.basename(t.file.replace(/\\/g, '/'))), file: t.file.replace(/\\/g, '/'), folder: String(t.folder ?? ''), scenarios: arr<Scenario>(t.scenarios).map((s) => ({ name: String(s.name), load: s.load, thresholds: s.thresholds, env: arr(s.env) })) })),
    environments: arr<Environment>(c.environments).map((e) => ({ name: String(e.name), vars: arr(e.vars), secrets: arr<string>(e.secrets) })),
    schedule: c.schedule,
  };
}

export class CollectionStore {
  constructor(public root: string) {}
  get colDir() { return path.join(this.root, 'collections'); }
  get testDir() { return path.join(this.root, 'tests'); }

  list(): Collection[] {
    if (!fs.existsSync(this.colDir)) return [];
    return fs.readdirSync(this.colDir).filter((f) => f.endsWith('.json')).map((f) => {
      try { return normalizeCollection(JSON.parse(fs.readFileSync(path.join(this.colDir, f), 'utf8'))); } catch { return null; }
    }).filter((c): c is Collection => !!c).sort((a, b) => a.name.localeCompare(b.name));
  }
  get(id: string): Collection | undefined { return this.list().find((c) => c.id === id); }
  save(c: Collection) {
    fs.mkdirSync(this.colDir, { recursive: true });
    fs.writeFileSync(path.join(this.colDir, `${c.id}.json`), JSON.stringify(c, null, 2) + '\n');
  }
  remove(id: string) { fs.rmSync(path.join(this.colDir, `${id}.json`), { force: true }); }

  /** The collection named `name`, made when missing. */
  ensure(name: string): Collection {
    const found = this.list().find((c) => c.name === name);
    if (found) return found;
    const c = newCollection(name);
    this.save(c);
    return c;
  }

  abs(file: string) { return path.resolve(this.root, file); }
  readScript(t: CollectionTest): string { return fs.readFileSync(this.abs(t.file), 'utf8'); }

  /** A file name in tests/ that is not taken. */
  freeFile(name: string): string {
    fs.mkdirSync(this.testDir, { recursive: true });
    let n = 0, f: string;
    do { f = `tests/${slug(name)}${n ? `-${n}` : ''}.k6.js`; n++; } while (fs.existsSync(this.abs(f)));
    return f;
  }

  /** Save a script into a collection (a new test, or over an existing one with the same id). */
  saveTest(colId: string, script: string, o: { name: string; folder?: string; testId?: string; file?: string; scenarios?: Scenario[] }): { collection: Collection; test: CollectionTest } {
    const c = this.get(colId);
    if (!c) throw new Error('That collection no longer exists.');
    let t = o.testId ? c.tests.find((x) => x.id === o.testId) : undefined;
    if (!t) {
      t = { id: newId(), name: o.name, file: o.file ?? this.freeFile(o.name), folder: o.folder ?? '', scenarios: o.scenarios ?? defaultScenarios(readSpecFrom(script)) };
      c.tests.push(t);
    } else { t.name = o.name; if (o.folder !== undefined) t.folder = o.folder; if (o.scenarios) t.scenarios = o.scenarios; }
    fs.mkdirSync(path.dirname(this.abs(t.file)), { recursive: true });
    fs.writeFileSync(this.abs(t.file), script);
    this.save(c);
    return { collection: c, test: t };
  }

  /** One file with the collection and its scripts. */
  exportBundle(id: string): CollectionBundle {
    const c = this.get(id);
    if (!c) throw new Error('That collection no longer exists.');
    const scripts: Record<string, string> = {};
    for (const t of c.tests) { try { scripts[t.file] = this.readScript(t); } catch { /* missing script: left out */ } }
    return { format: 'devvy-perf-collection', version: 1, collection: c, scripts };
  }

  /** Import a bundle: scripts written into tests/ (renamed when the name is taken), a new id if this one exists. */
  importBundle(raw: unknown): Collection {
    const b = raw as CollectionBundle;
    if (b?.format !== 'devvy-perf-collection' || !b.collection) throw new Error('This is not a Dmeter (Devvy Perf) collection file.');
    const c = normalizeCollection(b.collection);
    if (this.get(c.id)) c.id = newId();
    for (const t of c.tests) {
      const content = b.scripts?.[t.file];
      const target = content === undefined ? t.file : this.freeFile(path.basename(t.file).replace(/\.k6\.js$|\.js$/, ''));
      if (content !== undefined) { fs.writeFileSync(this.abs(target), content); t.file = target; }
    }
    this.save(c);
    return c;
  }
}

export interface CollectionBundle { format: 'devvy-perf-collection'; version: 1; collection: Collection; scripts: Record<string, string> }

/** Scenarios a new test starts with: its own load profile, plus smoke. */
export function defaultScenarios(spec: TestSpec | null): Scenario[] {
  const out: Scenario[] = [{ name: AS_WRITTEN, env: [] }];
  if (spec && spec.load.preset !== 'smoke') out.push({ name: 'Smoke', load: { ...spec.load, preset: 'smoke', vus: 1, duration: '30s' }, env: [] });
  return out;
}

/** The variables a run gets: the environment's, then the scenario's (later wins). */
export function runVars(c: Collection | undefined, envName: string | undefined, sc: Scenario | undefined): Record<string, string> {
  const env = c?.environments.find((e) => e.name === envName);
  const out: Record<string, string> = {};
  for (const kv of [...(env?.vars ?? []), ...(sc?.env ?? [])]) if (kv.name.trim() && kv.enabled !== false) out[kv.name.trim()] = kv.value;
  return out;
}

/**
 * The script to run for a scenario. A script with builder state is generated again with the scenario's
 * load and thresholds; any other script is wrapped (imported, its options overridden). The result is
 * written next to the original so its relative imports and files still resolve.
 */
export function scenarioScript(script: string, scriptFile: string, sc: Scenario | undefined, maxVUs = 1000): string {
  if (!sc || (!sc.load && !sc.thresholds?.length)) return script;
  const spec = readSpecFrom(script);
  if (spec) {
    const s = normalizeSpec(spec);
    if (sc.load) s.load = sc.load;
    if (sc.thresholds?.length) s.thresholds = sc.thresholds;
    return generateScript(s, { maxVUs, scriptDir: path.dirname(scriptFile), relative: (from, to) => (path.isAbsolute(to) ? to : to) });
  }
  const opts = scenarioOptions(sc, maxVUs);
  return wrapperScript(`./${path.basename(scriptFile)}`, opts, script);
}

/** The k6 options a scenario overrides: its load profile as a k6 scenario, and its thresholds. */
export function scenarioOptions(sc: Scenario, maxVUs = 1000): Record<string, unknown> {
  const opts: Record<string, unknown> = {};
  if (sc.load) opts.scenarios = { [sc.load.preset.replace(/-/g, '_')]: scenarioOf(sc.load, maxVUs) };
  if (sc.thresholds?.length) {
    const th: Record<string, unknown[]> = {};
    for (const t of sc.thresholds) (th[t.metric] ??= []).push(t.abortOnFail ? { threshold: t.expr, abortOnFail: true } : t.expr);
    opts.thresholds = th;
  }
  return opts;
}
