import type { Mode, Tool } from './types';
import { inAudience, searchAudiences } from './audiences';
import { canBulk, toolCanBulk } from './bulk';

const modules = import.meta.glob<{ default: Tool | Tool[] }>(
  ['../tools/*/*.{ts,tsx}', '!../tools/**/*.test.*', '!../tools/**/_*', '!../tools/_*/**'], { eager: true });

const tools: Tool[] = [];
for (const [path, mod] of Object.entries(modules)) {
  if (/\/_/.test(path)) continue;
  const d = mod.default;
  if (!d) continue;
  for (const t of Array.isArray(d) ? d : [d]) tools.push(t);
}
const extra: Tool[] = [];
const builtInTools = [...tools];

/**
 * A company edition's catalogue (platform/editionTools.ts): its own tools join the built-in ones, and
 * public tools it hides by id leave the app entirely (lists, search and lookups), and public tools it
 * moves (edition.json toolCategories) show in their new category. Call with nothing
 * to go back to the public catalogue.
 */
export function setEditionCatalogue(own: Tool[] = [], hiddenIds: string[] = [], moved: Record<string, string> = {}) {
  editionArgs = { own, hiddenIds, moved };
  applyCatalogue();
}
let editionArgs: { own: Tool[]; hiddenIds: string[]; moved: Record<string, string> } = { own: [], hiddenIds: [], moved: {} };

/**
 * A surface's catalogue (platform/surface.ts): the mobile edition keeps only the tools, and the modes
 * of them, that make sense on a phone (core/mobile.ts). Like a hidden edition tool, a tool it drops
 * leaves the app entirely; a dropped mode leaves its screen's mode list and search. Null: everything.
 */
export interface SurfaceFilter { tool: (t: Tool) => boolean; mode: (t: Tool, m: Mode) => boolean }
let surfaceFilter: SurfaceFilter | null = null;
export function setSurfaceFilter(f: SurfaceFilter | null) { surfaceFilter = f; applyCatalogue(); }

function applyCatalogue() {
  const { own, hiddenIds, moved } = editionArgs;
  const hide = new Set(hiddenIds);
  const move = (t: Tool): Tool => (Object.prototype.hasOwnProperty.call(moved, t.id) ? { ...t, category: moved[t.id] as Tool['category'] } : t);
  let list = [...builtInTools.filter((t) => !hide.has(t.id)).map(move), ...own];
  const f = surfaceFilter;
  if (f) {
    list = list.filter(f.tool).flatMap((t) => {
      if (!t.modes) return [t];
      const modes = t.modes.filter((m) => f.mode(t, m));
      if (!modes.length) return [];
      return [modes.length === t.modes.length ? t : { ...t, modes }];
    });
  }
  tools.length = 0;
  tools.push(...list);
  entries = null; bySlug = null; version++;
}

/** Goes up whenever the catalogue changes (an edition, your own tools), so derived lists know to rebuild. */
let version = 0;
export const catalogueVersion = (): number => version;

/**
 * More words a screen is found by, besides its own: a company edition's business functions
 * (platform/edition.ts), so "finance" finds every tool mapped to Finance. None in the public app.
 */
let extraTerms: ((t: Tool) => string) | null = null;
export function setExtraTerms(fn: ((t: Tool) => string) | null) { extraTerms = fn; entries = null; bySlug = null; }

/** One thing a user can search for: a whole screen, or one mode / alias inside it. */
export interface Entry { slug: string; name: string; tool: Tool; mode?: Mode; haystack: string; /** Another name for the screen. */ alias?: boolean }

let entries: Entry[] | null = null;
let bySlug: Map<string, Entry> | null = null;

function build() {
  entries = [];
  bySlug = new Map();
  const add = (e: Entry) => {
    entries!.push(e);
    if (!bySlug!.has(e.slug)) bySlug!.set(e.slug, e);
  };
  for (const tool of allTools()) {
    // "bulk" and "batch" find the screens and modes that run on a whole sheet or folder (core/bulk.ts).
    const bulk = toolCanBulk(tool) ? ' bulk batch' : '';
    const base = [tool.name, tool.category, ...(tool.keywords ?? []), extraTerms?.(tool) ?? ''].join(' ');
    add({ slug: tool.id, name: tool.name, tool, haystack: `${base} ${tool.description}${bulk}`.toLowerCase() });
    for (const mode of tool.modes ?? []) {
      if (mode.id === tool.id) { bySlug!.set(mode.id, bySlug!.get(tool.id)!); continue; }
      add({ slug: mode.id, name: mode.name, tool, mode,
        haystack: [mode.name, mode.id.replace(/-/g, ' '), mode.description ?? '', ...(mode.keywords ?? []), tool.name, canBulk(mode) ? 'bulk batch' : ''].join(' ').toLowerCase() });
    }
    for (const a of tool.aliases ?? []) {
      add({ slug: a.id, name: a.name, tool, alias: true,
        haystack: [a.name, a.id.replace(/-/g, ' '), ...(a.keywords ?? []), tool.name].join(' ').toLowerCase() });
    }
  }
}

/**
 * Tools to leave out of every list: the ones turned off for the active role (access/runtime.ts).
 * Lookups (getTool, findEntry) still find them, so a turned-off tool opened anyway can say why.
 */
let hidden: ((t: Tool) => boolean) | null = null;
export function setHiddenFilter(fn: ((t: Tool) => boolean) | null) { hidden = fn; }
export const isListed = (t: Tool): boolean => !hidden || !hidden(t);
/** Every tool to show in lists (sidebar, Home, workflow steps). */
export function listedTools(): Tool[] { return hidden ? allTools().filter(isListed) : allTools(); }

export function allTools(): Tool[] { return extra.length ? [...tools, ...extra] : tools; }
/** Tools that ship with Devvy (not your own tools or tool packs): the only ones usage counts may name. */
let builtIn: Set<string> | null = null;
export function isBuiltInTool(id: string): boolean { if (!builtIn) builtIn = new Set(builtInTools.map((t) => t.id)); return builtIn.has(id); }
export function registerTools(list: Tool[]) { extra.length = 0; extra.push(...(surfaceFilter ? list.filter(surfaceFilter.tool) : list)); entries = null; bySlug = null; version++; }
export function getTool(id: string): Tool | undefined { return allTools().find((t) => t.id === id); }
export function allEntries(): Entry[] { if (!entries) build(); return entries!; }
/** Resolve any slug (screen id, mode id or alias) to its entry. */
export function findEntry(slug: string): Entry | undefined { if (!bySlug) build(); return bySlug!.get(slug); }

/**
 * Ranked search over every screen, mode and alias.
 *
 * Results come in tiers, each ranked as before within itself:
 *   1. entries whose name or slug matches the query (unchanged, so existing results keep their place);
 *   2. screens of a team or industry the query names ("hr", "hospital", "factory": core/audiences.ts);
 *   3. the other direct matches (the query is only in the description or keywords);
 *   4. tools of jobs whose outcome matches the query ("payslip", "offer letters").
 */
export function searchEntries(query: string, limit = 50): Entry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const words = q.split(/\s+/);
  const scored: { e: Entry; s: number; tier: number; rank: number }[] = [];
  const direct = new Set<Entry>();
  for (const e of allEntries()) {
    if (!isListed(e.tool)) continue;
    if (!words.every((w) => e.haystack.includes(w))) continue;
    const name = e.name.toLowerCase();
    let s = 0;
    // An exact name: a mode first (it is the precise thing asked for), then a screen.
    if (name === q) s += e.mode ? 110 : 100;
    else if (name.startsWith(q)) s += 60;
    else if (name.includes(q)) s += 40;
    // An alias's slug is only its name again, so it earns no extra points for it.
    if (!e.alias && e.slug.replace(/-/g, ' ').includes(q)) s += 15;
    if (!e.mode && e.slug === e.tool.id) s += 5;
    direct.add(e);
    scored.push({ e, s: s - name.length / 100, tier: s >= 15 ? 1 : 3, rank: 0 });
  }
  const hits = searchAudiences(q);
  if (hits.audiences.length || hits.jobTools.length) {
    // Each found entry's best tier, and its place within it: tools named in the jobs first, in job order.
    const promote = new Map<Entry, { tier: number; rank: number }>();
    const add = (e: Entry | undefined, tier: number, rank: number) => {
      // Your own tools are in every team; they are not what a team search is looking for.
      if (!e || !isListed(e.tool) || e.tool.category === 'my-tools') return;
      const was = promote.get(e);
      if (!was || tier < was.tier || (tier === was.tier && rank < was.rank)) promote.set(e, { tier, rank });
    };
    for (const a of hits.audiences) {
      a.jobs.flatMap((j) => j.tools).forEach((id, i) => add(findEntry(findEntry(id)?.tool.id ?? id), 2, i));
      for (const t of allTools()) if (inAudience(t, a.id)) add(findEntry(t.id), 2, 1000);
    }
    hits.jobTools.forEach((id, i) => add(findEntry(id), 4, i));
    for (const x of scored) {
      const p = promote.get(x.e);
      if (p && p.tier < x.tier) { x.tier = p.tier; x.rank = p.rank; }
      promote.delete(x.e);
    }
    for (const [e, p] of promote) if (!direct.has(e)) scored.push({ e, s: (e.mode ? 0 : 5) - e.name.length / 100, ...p });
  }
  scored.sort((a, b) => a.tier - b.tier || a.rank - b.rank || b.s - a.s || Number(!!a.e.alias) - Number(!!b.e.alias));
  // A screen and its aliases open the same thing: list it once, under the name that matched best.
  const seen = new Set<string>();
  const out: Entry[] = [];
  for (const { e } of scored) {
    if (e.mode) { out.push(e); continue; }
    if (seen.has(e.tool.id)) continue;
    seen.add(e.tool.id);
    out.push(e);
  }
  return out.slice(0, limit);
}
