/**
 * Bundled for Node by tools.mjs (with studio's headless Vite config) to read the real tool registry.
 * Lives here, not in studio/src/headless, so the headless core's public API stays as it is.
 */
import { allEntries } from '~/core/registry';
import { CATEGORIES } from '~/core/types';
import { desktopOnly } from '~/core/reach';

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
    usesBackendWhenAvailable: !!(e.mode?.usesBackendWhenAvailable || e.tool.usesBackendWhenAvailable),
    keywords: (e.mode?.keywords ?? (e.mode ? [] : e.tool.keywords) ?? []).slice(0, 8),
  }));
}

export const categories = () => CATEGORIES.map(({ id, name }) => ({ id, name }));
