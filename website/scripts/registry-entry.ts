/**
 * Bundled for Node by tools.mjs (with studio's headless Vite config) to read the real tool registry.
 * Lives here, not in studio/src/headless, so the headless core's public API stays as it is.
 */
import { allEntries, allTools } from '~/core/registry';
import { CATEGORIES } from '~/core/types';
import { desktopOnly } from '~/core/reach';
import { optionalBackend } from '~/core/locality';
import { FUNCTIONS, functionsOf } from '~/core/functions';

export function websiteTools() {
  return allEntries().map((e) => ({
    slug: e.slug,
    name: e.name,
    tool: e.tool.id,
    toolName: e.tool.name,
    category: e.tool.category,
    description: e.mode?.description ?? e.tool.description,
    kind: e.mode ? 'mode' : e.slug === e.tool.id ? 'screen' : 'alias',
    needsBackend: e.mode ? e.mode.runsOn === 'backend' || !!e.tool.needsBackend : !!e.tool.needsBackend,
    desktopOnly: desktopOnly(e.tool),
    // The same rule as the app's help and file drop (studio/src/core/locality.ts): a mode's own flag decides for it.
    usesBackendWhenAvailable: optionalBackend(e.tool, e.mode),
    keywords: (e.mode?.keywords ?? (e.mode ? [] : e.tool.keywords) ?? []).slice(0, 8),
  }));
}

/**
 * Help and full keywords for the static tool pages (website/src/data/tool-pages.json), kept out of
 * tools.json so the home page bundle does not grow. Aliases carry no help: their page uses the screen's.
 */
export function toolPages() {
  const pages: Record<string, { help: unknown; keywords: string[]; icon?: string; functions: string[] }> = {};
  for (const e of allEntries()) {
    if (pages[e.slug]) continue;
    const alias = !e.mode && e.slug !== e.tool.id;
    pages[e.slug] = {
      help: e.mode ? e.mode.help ?? null : alias ? null : e.tool.help ?? null,   // an alias page uses its screen's help
      keywords: [...new Set(e.mode ? e.mode.keywords ?? [] : alias ? e.tool.aliases?.find((a) => a.id === e.slug)?.keywords ?? e.tool.keywords ?? [] : e.tool.keywords ?? [])],
      icon: e.tool.icon,   // lucide-react name, for the tool tray on /tools/
      functions: functionsOf(e.tool),   // who it is for (studio/src/core/functions.ts): the /tools/ chips and /tools/for/<id>/ pages
    };
  }
  return pages;
}

export const categories = () => CATEGORIES.map(({ id, name }) => ({ id, name }));

/** The functions (personas) a screen can belong to, with how many screens each has. */
export const functions = () => FUNCTIONS.map(({ id, name, blurb, audience }) => ({
  id, name, blurb, audience, screens: allTools().filter((t) => functionsOf(t).includes(id)).length,
}));
