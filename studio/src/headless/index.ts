/**
 * The tool registry and runner without React or the DOM, for hosts that run tools outside the
 * app: the VS Code extension (selection commands), and later the command-line tool and MCP server.
 *
 * Built for Node by `npm run build:headless` (vite.headless.config.ts) into one CommonJS file.
 */
import { setEngine } from '~/platform/engine';
import { allEntries, allTools, searchEntries, type Entry } from '~/core/registry';
import { runMode, withDefaults } from '~/core/runner';
import type { Mode, Output, Tool } from '~/core/types';
import { api } from '~/platform/api';
import { toPlain, plainText, type PlainOutput } from '~/core/plain';
import { findMode } from '~/workflows/findMode';
import { installNodeDom } from '~/platform/nodeDom';
import { AUDIENCES, engineeringGroupsOf, groupName, inAudience, starterOf } from '~/core/audiences';
import { categoryInfo, categoryList, edition } from '~/platform/edition';
import { setEditionCatalogue } from '~/core/registry';
import { canBulk, toolCanBulk } from '~/core/bulk';
import { functionTree, installFunctionTerms } from '~/platform/editionFunctions';
import { placeOf, STUDIOS, studioCategories, studioView } from '~/core/nav';

// Office files, SVG and other XML: a DOMParser for Node (HTML still needs the app).
installNodeDom();

// A company edition's hidden public tools are left out here too (its own tools run in the app).
if (edition()) { setEditionCatalogue([], edition()!.config.hiddenTools ?? [], edition()!.config.toolCategories ?? {}); installFunctionTerms(); }

export { toPlain, plainText, type PlainOutput };

export interface HeadlessMode {
  /** Slug to run it by. */
  id: string;
  name: string;
  tool: string;
  toolName: string;
  category: string;
  description: string;
  /** Code inputs in order; the first one receives the selection. */
  inputs: { id: string; label?: string; language?: string }[];
  needsBackend: boolean;
}

/** Text-in modes only: every input is code (text), none is a file. */
export const isTextMode = (m: Mode): boolean => !!m.inputs?.length && m.inputs.every((i) => i.kind === 'code');

/** Point backend tools at another backend (the extension's setting), with the local engine's key if it has one. */
export function setBackendUrl(url: string, key?: string) {
  api.base = url.replace(/\/+$/, '');
  (globalThis as { __DEVVY_BACKEND_URL__?: string }).__DEVVY_BACKEND_URL__ = api.base;
  if (key) setEngine(api.base, key);
}

const describe = (tool: Tool, mode: Mode): HeadlessMode => ({
  id: mode.id, name: mode.name, tool: tool.id, toolName: tool.name, category: tool.category,
  description: mode.description ?? tool.description,
  inputs: (mode.inputs ?? []).filter((i) => i.kind === 'code').map((i) => ({ id: i.id, label: i.label, language: i.kind === 'code' ? i.language : undefined })),
  needsBackend: mode.runsOn === 'backend' || !!tool.needsBackend,
});

/** Every mode that takes text and could run on a selection. */
export function textModes(): HeadlessMode[] {
  const out: HeadlessMode[] = [];
  for (const tool of allTools()) for (const mode of tool.modes ?? []) if (isTextMode(mode)) out.push(describe(tool, mode));
  return out;
}

/**
 * A company edition's business functions (edition.json `functions`), resolved: each with its
 * categories and the screen ids in each, for the VS Code tree's two levels. Empty without them
 * (the public app, older editions). "More" (more: true) holds the tools mapped to no function.
 */
export function functions(): { id: string; name: string; icon: string; more?: boolean; categories: { id: string; name: string; icon: string; hue: number; tools: string[] }[] }[] {
  return functionTree().map((f) => ({
    id: f.id, name: f.name, icon: f.icon, ...(f.more ? { more: true } : {}),
    categories: f.categories.map((c) => ({ id: c.id, name: c.name, icon: c.icon, hue: c.hue, tools: c.tools.map((t) => t.id) })),
  }));
}

/** The categories in the app's order, with their names, lucide icons and colours. */
export function categories(): { id: string; name: string; icon: string; hue: number }[] {
  return categoryList().map((c) => ({ id: c.id, name: c.name, icon: c.icon, hue: c.hue }));
}

/**
 * Every searchable entry (screens, modes and aliases), for opening the app on one. `icon` is the
 * screen's lucide icon name (its category's when it has none) and `hue` its category's colour.
 * `listed: false`: kept out of tool lists and pickers (a Settings page kept for old links, a mobile-only
 * screen or mode, a workflow-only step); its slug still opens it.
 */
export function entries(): { slug: string; name: string; tool: string; toolName: string; category: string; description: string; icon: string; hue: number; bulk: boolean; listed: boolean; studio?: string; section?: string }[] {
  return allEntries().map((e: Entry) => {
    const cat = categoryInfo(e.tool.category);
    // Where the app opens it (core/nav.ts placeOf): its studio and section, for breadcrumbs that say where it opens.
    const place = placeOf(e.slug);
    return { slug: e.slug, name: e.name, tool: e.tool.id, toolName: e.tool.name, category: e.tool.category, description: e.mode?.description ?? e.tool.description,
      icon: e.tool.icon ?? cat?.icon ?? 'Box', hue: cat?.hue ?? 160,
      // Runs in bulk (core/bulk.ts): VS Code's "Run a Tool in Bulk…" lists these.
      bulk: e.mode ? canBulk(e.mode) : toolCanBulk(e.tool),
      listed: !e.tool.unlisted && !e.tool.mobileOnly && !e.mode?.unlisted && !e.mode?.mobileOnly,
      ...(place ? { studio: place.studio.id, section: place.section.id } : {}) };
  });
}

/**
 * A company edition's business functions as configured (edition.json `functions`), not resolved
 * against the catalogue: for hosts that add the tools installed at run time (the JetBrains tool
 * tree), whose categories and pinned tools are not in the catalogue the host was built with.
 * `ownCategories`: the edition's own categories (edition.json `categories`).
 */
export function functionConfig(): {
  functions: { id: string; name: string; icon: string; pinned: string[]; categories: { id: string; name: string; icon: string; hue: number; tools?: string[] }[] }[];
  ownCategories: string[];
} {
  const cfg = edition()?.config;
  return {
    functions: (cfg?.functions ?? []).map((f) => ({
      id: f.id, name: f.name, icon: f.icon ?? 'Briefcase', pinned: [...(f.pinned ?? [])],
      categories: f.categories.map((c) => {
        const info = categoryInfo(c.id);
        return { id: c.id, name: info?.name ?? c.id, icon: info?.icon ?? 'Folder', hue: info?.hue ?? 250, ...(c.tools ? { tools: [...c.tools] } : {}) };
      }),
    })),
    ownCategories: (cfg?.categories ?? []).map((c) => c.id),
  };
}

export { findMode };

export interface RunRequest { slug: string; text: string; opt?: Record<string, unknown>; timeoutMs?: number }
export type RunReply = { ok: true; output: PlainOutput; ms: number } | { ok: false; error: string; idle?: boolean };

/** Run one text mode on `text` (given to its first input). */
export async function run(req: RunRequest): Promise<RunReply> {
  const found = findMode(req.slug);
  if (!found) return { ok: false, error: `No tool called "${req.slug}".` };
  const { mode } = found;
  if (!isTextMode(mode)) return { ok: false, error: `${mode.name} works on files. Open it in the Devvy panel instead.` };
  const first = mode.inputs![0];
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), req.timeoutMs ?? 30_000);
  try {
    const r = await runMode(mode, { input: { [first.id]: req.text }, opt: { ...withDefaults(mode), ...found.opt, ...(found.rename ? found.rename(req.opt ?? {}) : req.opt ?? {}) }, files: {} }, [], api, ctl.signal);
    if (r.error) return { ok: false, error: r.error };
    if (!r.output) return { ok: false, idle: true, error: r.idle || 'Nothing to do with this input.' };
    return { ok: true, output: await toPlain(r.output), ms: r.ms };
  } finally { clearTimeout(timer); }
}

export { searchEntries };

/**
 * Teams and industries (core/audiences.ts) with the screens in each, for the VS Code tree's
 * "group by team / industry". Engineering lists its sub-groups (backend, frontend, …) too.
 */
export function audiences(): { kind: 'team' | 'industry'; id: string; name: string; icon: string; tools: string[]; starter: string[]; groups?: { id: string; name: string; tools: string[] }[] }[] {
  const tools = allTools();
  return AUDIENCES.map((a) => ({
    kind: a.kind, id: a.id, name: a.name, icon: a.icon,
    tools: tools.filter((t) => inAudience(t, a.id)).map((t) => t.id),
    // Its starter set (tool or mode slugs): pinned at the top of the Tools view when it is "My team".
    starter: starterOf(a),
    ...(a.groups ? { groups: a.groups.map((g) => ({ id: g, name: groupName(g), tools: tools.filter((t) => engineeringGroupsOf(t).includes(g)).map((t) => t.id) })) } : {}),
  }));
}

export interface NavStudioInfo {
  id: string; name: string; icon: string; description: string;
  /** The categories it is listed under (its own and `also`). */
  categories: string[];
  /** The screens it owns (their home studio). */
  tools: string[];
  /** The one slug to show instead of the studio (a studio of one screen). */
  single?: string;
  sections: { id: string; name: string; items: { slug: string; name: string; tool: string }[] }[];
}

/**
 * The studios (core/nav.ts) over the catalogue, for the VS Code tree's Category ▸ Studio ▸ Section.
 */
export function nav(): NavStudioInfo[] {
  const out: NavStudioInfo[] = [];
  const ids = new Set(allTools().map((t) => t.id));
  for (const s of STUDIOS) {
    const v = studioView(s, () => true);
    if (!v) continue;
    out.push({
      id: s.id, name: s.name, icon: s.icon, description: s.description, categories: studioCategories(v),
      tools: s.tools.filter((t) => ids.has(t)), ...(v.single ? { single: v.single.slug } : {}),
      sections: v.sections.map((x) => ({ id: x.id, name: x.name, items: x.items.map((i) => ({ slug: i.slug, name: i.name, tool: i.tool.id })) })),
    });
  }
  return out;
}
