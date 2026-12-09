/**
 * Two-level grouping for company editions (edition.json `functions`, schema v1.1): business
 * functions (Engineering, HR, Finance & Ops…) above categories (Data, Text, Documents…).
 *
 * It is a mapping, not copies: a function lists category ids, and optionally a subset of tool ids
 * in each; the tools themselves stay one definition in the registry. A category or a tool may
 * appear under several functions. Favourites, recents and collections keep using tool ids, so none
 * of them change. Tools mapped to no function are listed last under "More", so none is unreachable.
 *
 * Without `functions` (the public app and older editions) hasFunctions() is false and nothing
 * here changes what the app shows.
 */
import type { Tool } from '~/core/types';
import { allTools, catalogueVersion, findEntry, setExtraTerms } from '~/core/registry';
import { categoryInfo, categoryList, edition, type EditionFunction } from './edition';

export interface FunctionCategory { id: string; name: string; icon: string; hue: number; tools: Tool[] }
export interface FunctionView {
  id: string; name: string; icon: string; description?: string;
  /** Pinned slugs (tools or modes) that exist in the list given. */
  pinned: string[];
  categories: FunctionCategory[];
  /** The "More" function: the tools mapped to no function. */
  more?: boolean;
}

/** The id of the function holding the tools no function maps. */
export const MORE_FUNCTION = 'more';

const configured = (): EditionFunction[] => edition()?.config.functions ?? [];
/** True when the edition groups its tools by business function. */
export const hasFunctions = (): boolean => configured().length > 0;

/**
 * The functions over a list of tools (the listed ones, so tool access applies), each with its
 * categories and their tools. Empty categories and functions are left out. An explicit `tools` list
 * keeps its order; a whole category is sorted by name.
 */
export function resolveFunctions(tools: Tool[], fns: EditionFunction[] = configured()): FunctionView[] {
  if (!fns.length) return [];
  const byId = new Map(tools.map((t) => [t.id, t]));
  const byName = (a: Tool, b: Tool) => a.name.localeCompare(b.name);
  const mapped = new Set<string>();
  const out: FunctionView[] = [];
  for (const f of fns) {
    const categories: FunctionCategory[] = [];
    for (const c of f.categories) {
      const info = categoryInfo(c.id) ?? { id: c.id, name: c.id, icon: 'Folder', hue: 250 };
      const list = c.tools ? c.tools.map((id) => byId.get(id)).filter((t): t is Tool => !!t) : tools.filter((t) => t.category === c.id).sort(byName);
      if (!list.length) continue;
      for (const t of list) mapped.add(t.id);
      categories.push({ id: c.id, name: info.name, icon: info.icon, hue: info.hue, tools: list });
    }
    const pinned = (f.pinned ?? []).filter((slug) => !!toolOfSlug(slug, tools));
    for (const slug of pinned) mapped.add(toolOfSlug(slug, tools)!.id);
    if (!categories.length && !pinned.length) continue;
    out.push({ id: f.id, name: f.name, icon: f.icon ?? 'Briefcase', description: f.description, pinned, categories });
  }
  // Everything else, by category in menu order: reachable, and plainly not part of a function.
  const rest = tools.filter((t) => !mapped.has(t.id));
  if (rest.length) {
    const categories = categoryList().map((c) => ({ id: c.id as string, name: c.name, icon: c.icon, hue: c.hue, tools: rest.filter((t) => t.category === c.id).sort(byName) })).filter((c) => c.tools.length);
    const known = new Set(categories.map((c) => c.id));
    const odd = rest.filter((t) => !known.has(t.category));
    if (odd.length) categories.push({ id: 'other', name: 'Other', icon: 'Folder', hue: 250, tools: odd.sort(byName) });
    out.push({ id: MORE_FUNCTION, name: 'More', icon: 'Ellipsis', pinned: [], categories, more: true });
  }
  return out;
}

/**
 * The tool a slug (tool id, mode id or alias) opens, among the tools given. Not through the
 * registry's entries: search builds those with function names, which come from here.
 */
function toolOfSlug(slug: string, tools: Tool[]): Tool | undefined {
  return tools.find((t) => t.id === slug) ?? tools.find((t) => t.modes?.some((m) => m.id === slug) || t.aliases?.some((a) => a.id === slug));
}

let cache: { v: number; ed: unknown; list: FunctionView[]; of: Map<string, FunctionView[]> } | null = null;
/** The functions over the whole catalogue (cached until the catalogue or edition changes). */
export function functionTree(): FunctionView[] { return index().list; }
function index() {
  const v = catalogueVersion();
  const ed = edition();
  if (cache && cache.v === v && cache.ed === ed) return cache;
  const list = resolveFunctions(allTools());
  const of = new Map<string, FunctionView[]>();
  for (const f of list) {
    const ids = new Set([...f.categories.flatMap((c) => c.tools.map((t) => t.id)), ...f.pinned.map((s) => toolOfSlug(s, allTools())!.id)]);
    for (const id of ids) of.set(id, [...(of.get(id) ?? []), f]);
  }
  cache = { v, ed, list, of };
  return cache;
}

/** The named functions a tool is in (not "More"), in config order. Empty in the public app. */
export function functionsOf(toolId: string): FunctionView[] {
  if (!hasFunctions()) return [];
  return (index().of.get(toolId) ?? []).filter((f) => !f.more);
}

/** A function by id (including "More"). */
export const functionById = (id: string | null | undefined): FunctionView | undefined => (id ? functionTree().find((f) => f.id === id) : undefined);

/**
 * Where a tool sits, for its page's breadcrumb: the function it was opened from when it is in it,
 * else the one the tool list shows, else its first function ("More" for an unmapped tool); and the
 * first category of that function holding it (its own category when it is only pinned there).
 */
export function breadcrumb(toolId: string, via?: string | null, current?: string | null): { fn: FunctionView; cat: { id: string; name: string } } | undefined {
  if (!hasFunctions()) return undefined;
  const all = index().of.get(toolId) ?? [];
  const fn = all.find((f) => f.id === via) ?? all.find((f) => f.id === current) ?? all[0];
  if (!fn) return undefined;
  const cat = fn.categories.find((c) => c.tools.some((t) => t.id === toolId));
  if (cat) return { fn, cat: { id: cat.id, name: cat.name } };
  const t = allTools().find((x) => x.id === toolId);
  const info = t ? categoryInfo(t.category) : undefined;
  return { fn, cat: { id: t?.category ?? '', name: info?.name ?? t?.category ?? '' } };
}

/** The function a tool opens "from" when it was not picked inside one: the list's, if it holds the tool. */
export function viaFor(toolId: string, current?: string | null): string | undefined {
  if (!hasFunctions()) return undefined;
  const all = index().of.get(toolId) ?? [];
  return (all.find((f) => f.id === current) ?? all[0])?.id;
}

/** A remembered function id that still exists, or '' (all functions). */
export function cleanFunction(id: unknown): string {
  return typeof id === 'string' && functionTree().some((f) => f.id === id) ? id : '';
}

/** Search finds tools by the names of the functions they are in ("finance", "hr"). */
export function installFunctionTerms() {
  setExtraTerms(hasFunctions() ? (t) => functionsOf(t.id).map((f) => f.name).join(' ') : null);
}

/**
 * Mapping problems only the catalogue can tell (scripts/edition.mjs checks the rest): tool ids
 * that are no tool, and functions with no tool at all. Run per edition by editions.test.ts
 * (npm run edition:check).
 */
export function functionProblems(fns: EditionFunction[] = configured()): string[] {
  const out: string[] = [];
  for (const f of fns) {
    for (const c of f.categories) for (const id of c.tools ?? []) if (!allTools().some((t) => t.id === id)) out.push(`functions.${f.id}.${c.id}: "${id}" is not a tool`);
    for (const slug of f.pinned ?? []) if (!findEntry(slug)) out.push(`functions.${f.id}.pinned: "${slug}" is not a tool`);
    const n = resolveFunctions(allTools(), [f]).filter((x) => !x.more).length;
    if (!n) out.push(`functions.${f.id}: no tool is in it (its categories are empty)`);
  }
  return out;
}
