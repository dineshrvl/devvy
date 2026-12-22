/**
 * Bundled for Node by tools.mjs (with studio's headless Vite config) to read the real tool registry.
 * Lives here, not in studio/src/headless, so the headless core's public API stays as it is.
 */
import { allEntries, allTools, findEntry } from '~/core/registry';
import { STUDIOS, placeOf } from '~/core/nav';
import { CATEGORIES } from '~/core/types';
import { desktopOnly } from '~/core/reach';
import { optionalBackend } from '~/core/locality';
import { FUNCTIONS, functionsOf } from '~/core/functions';
import { TEMPLATES } from '~/workflows/templates';
import { AUDIENCES, ROLE_REDIRECTS, groupName, inAudience, industriesOf, teamsOf } from '~/core/audiences';
import { SECTORS } from '~/core/sectors';
import { canBulk, toolCanBulk } from '~/core/bulk';
import { LEGACY_IDS } from '~/core/legacyIds';
import type { Entry } from '~/core/registry';

/** Old ids that only open another screen (studio/src/core/legacyIds.ts): a redirect each, not a page of their own. */
const retired = (e: Entry) => !!e.alias && LEGACY_IDS.some((a) => a.id === e.slug) && !(e.tool.aliases ?? []).some((a) => a.id === e.slug);
/** Not in the app's lists: a Settings page kept for old links, or a step only workflows use. */
const unlisted = (e: Entry) => !!e.tool.unlisted || !!e.mode?.unlisted;
/** The entries the site has a page for. */
const siteEntries = () => allEntries().filter((e) => !retired(e) && !unlisted(e));
const siteTools = () => allTools().filter((t) => !t.unlisted);

/**
 * Pages of tools and modes that were merged, moved or removed: each sends its visitors to the page of
 * the screen or mode that took it over (or to the tools index for a page that moved into Settings).
 */
/** Unlisted steps whose page belongs with a screen elsewhere: Batch images (a workflow step) is the Batch Images screen. */
const MOVED_TO: Record<string, string> = { 'batch-images': 'image-batch' };

export function toolRedirects(): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  for (const e of allEntries()) {
    if (!retired(e) && !unlisted(e)) continue;
    const target = MOVED_TO[e.slug] ?? (e.mode && !e.mode.unlisted && e.mode.id !== e.slug ? e.mode.id : !e.tool.unlisted ? e.tool.id : '');
    out.push({ from: `/tools/${e.slug}/`, to: target ? `/tools/${target}/` : '/tools/' });
  }
  return out.sort((a, b) => a.from.localeCompare(b.from));
}

export function websiteTools() {
  return siteEntries().map((e) => ({
    slug: e.slug,
    name: e.name,
    tool: e.tool.id,
    toolName: e.tool.name,
    category: e.tool.category,
    description: e.mode?.description ?? e.tool.description,
    // A name only (xml-to-json opens Convert anything with From and To set) is not a tool of its own, though it opens a mode.
    kind: e.nameOnly ? 'alias' : e.mode ? 'mode' : e.slug === e.tool.id ? 'screen' : 'alias',
    needsBackend: e.mode ? e.mode.runsOn === 'backend' || !!e.tool.needsBackend : !!e.tool.needsBackend,
    desktopOnly: desktopOnly(e.tool),
    // The same rule as the app's help and file drop (studio/src/core/locality.ts): a mode's own flag decides for it.
    usesBackendWhenAvailable: optionalBackend(e.tool, e.mode),
    keywords: (e.mode?.keywords ?? (e.mode ? [] : e.tool.keywords) ?? []).slice(0, 8),
    // Runs in bulk: once per row of a sheet or per file (studio/src/core/bulk.ts). A screen: any of its modes.
    bulk: e.mode ? canBulk(e.mode) : toolCanBulk(e.tool),
    // Where it lives in the app (studio/src/core/nav.ts): its studio and section, for the breadcrumb and "Open in <Studio>".
    ...studioOf(e.slug),
  }));
}

function studioOf(slug: string): { studio?: { id: string; name: string; section: string; sectionName: string } } {
  const p = placeOf(slug);
  return p ? { studio: { id: p.studio.id, name: p.studio.name, section: p.section.id, sectionName: p.section.name } } : {};
}

/** The studios, in the app's order, with the slugs each lists: for the tools index grouped by studio. */
export const studios = () => STUDIOS.map((s) => ({ id: s.id, name: s.name, category: s.category, description: s.description,
  sections: s.sections.map((x) => ({ id: x.id, name: x.name, items: x.items.map((i) => i.slug) })) }));

/**
 * Help and full keywords for the static tool pages (website/src/data/tool-pages.json), kept out of
 * tools.json so the home page bundle does not grow. Aliases carry no help: their page uses the screen's.
 */
export function toolPages() {
  const pages: Record<string, { help: unknown; keywords: string[]; icon?: string; functions: string[]; teams: string[]; industries: string[] }> = {};
  for (const e of siteEntries()) {
    if (pages[e.slug]) continue;
    const alias = !e.mode && e.slug !== e.tool.id;
    pages[e.slug] = {
      help: e.mode ? e.mode.help ?? null : alias ? null : e.tool.help ?? null,   // an alias page uses its screen's help
      keywords: [...new Set(e.mode ? e.mode.keywords ?? [] : alias ? e.tool.aliases?.find((a) => a.id === e.slug)?.keywords ?? e.tool.keywords ?? [] : e.tool.keywords ?? [])],
      icon: e.tool.icon,   // lucide-react name, for the tool tray on /tools/
      functions: functionsOf(e.tool),   // developer focus (studio/src/core/functions.ts): Engineering's sub-groups on /teams/engineering/
      teams: teamsOf(e.tool),           // business teams and industries (studio/src/core/audiences.ts): /tools/ chips, /teams/ and /industries/ pages
      industries: industriesOf(e.tool),
    };
  }
  return pages;
}

export const categories = () => CATEGORIES.map(({ id, name }) => ({ id, name }));

/** The functions (personas) a screen can belong to, with how many screens each has. */
export const functions = () => FUNCTIONS.map(({ id, name, blurb, audience }) => ({
  id, name, blurb, audience, screens: siteTools().filter((t) => functionsOf(t).includes(id)).length,
}));

/** Teams and industries with how many screens each has, for the site's menus and chips (tools.json). */
export const audienceList = () => AUDIENCES.map(({ kind, id, name, icon, pain }) => ({
  kind, id, name, icon, pain, screens: siteTools().filter((t) => inAudience(t, id)).length,
}));

/** The Marketplace's sectors (studio/src/core/sectors.ts) for /sectors/<id>/ and the /marketplace/ filter (sectors.json). */
export const sectorList = () => SECTORS.map(({ id, name, description, icon, audience }) => ({ id, name, description, icon, kind: audience.kind }));

/**
 * Everything the /teams/<id>/ and /industries/<id>/ pages show (audiences.json, server-only): the pain,
 * the jobs with each tool's page slug, and where the old /tools/for/<function>/ pages went.
 */
export function audiencePages() {
  return {
    audiences: AUDIENCES.map((a) => ({
      kind: a.kind, id: a.id, name: a.name, icon: a.icon, pain: a.pain, audience: a.audience, sensitive: !!a.sensitive,
      groups: a.groups?.map((g) => ({ id: g, name: groupName(g) })),
      jobs: a.jobs.map((j) => ({ outcome: j.outcome, tools: j.tools.filter((id) => findEntry(id)), workflow: j.workflow, workflowName: TEMPLATES.find((t) => t.id === j.workflow)?.name, planned: !!j.planned, note: j.note })),
    })),
    roleRedirects: ROLE_REDIRECTS,
  };
}
