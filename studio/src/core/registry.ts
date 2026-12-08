import type { Mode, Tool } from './types';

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

/** One thing a user can search for: a whole screen, or one mode / alias inside it. */
export interface Entry { slug: string; name: string; tool: Tool; mode?: Mode; haystack: string }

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
    const base = [tool.name, tool.category, ...(tool.keywords ?? [])].join(' ');
    add({ slug: tool.id, name: tool.name, tool, haystack: `${base} ${tool.description}`.toLowerCase() });
    for (const mode of tool.modes ?? []) {
      if (mode.id === tool.id) { bySlug!.set(mode.id, bySlug!.get(tool.id)!); continue; }
      add({ slug: mode.id, name: mode.name, tool, mode,
        haystack: [mode.name, mode.id.replace(/-/g, ' '), mode.description ?? '', ...(mode.keywords ?? []), tool.name].join(' ').toLowerCase() });
    }
    for (const a of tool.aliases ?? []) {
      add({ slug: a.id, name: a.name, tool,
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
export function registerTools(list: Tool[]) { extra.length = 0; extra.push(...list); entries = null; bySlug = null; }
export function getTool(id: string): Tool | undefined { return allTools().find((t) => t.id === id); }
export function allEntries(): Entry[] { if (!entries) build(); return entries!; }
/** Resolve any slug (screen id, mode id or alias) to its entry. */
export function findEntry(slug: string): Entry | undefined { if (!bySlug) build(); return bySlug!.get(slug); }

/** Ranked search over every screen, mode and alias. */
export function searchEntries(query: string, limit = 50): Entry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const words = q.split(/\s+/);
  const scored: { e: Entry; s: number }[] = [];
  for (const e of allEntries()) {
    if (!isListed(e.tool)) continue;
    if (!words.every((w) => e.haystack.includes(w))) continue;
    const name = e.name.toLowerCase();
    let s = 0;
    if (name === q) s += 100;
    else if (name.startsWith(q)) s += 60;
    else if (name.includes(q)) s += 40;
    if (e.slug.replace(/-/g, ' ').includes(q)) s += 15;
    if (!e.mode && e.slug === e.tool.id) s += 5;
    scored.push({ e, s: s - name.length / 100 });
  }
  return scored.sort((a, b) => b.s - a.s).slice(0, limit).map((x) => x.e);
}
