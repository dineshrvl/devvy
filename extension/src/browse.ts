/**
 * What the Devvy view and the tool tabs share: which screen a slug opens, favourites and recently
 * opened tools (kept in the extension's global state), and each tool's icon file. Kept free of the
 * `vscode` module so it can be tested on its own.
 */
import type { EntryInfo, TextMode } from './core';

export const FAVORITES_KEY = 'devvy.favoriteTools';
export const RECENT_OPENED_KEY = 'devvy.recentlyOpenedTools';
export const RECENT_MAX = 10;

/** Categories for a core without categories() (the names the app uses). */
export const CATEGORY_NAMES: Record<string, string> = {
  developer: 'Developer', data: 'Data', text: 'Text', api: 'API', devops: 'DevOps', office: 'Sheets & Office',
  security: 'Security', images: 'Images', pdf: 'PDF', media: 'Audio & Video', files: 'Files', design: 'Design',
  utilities: 'Utilities', business: 'Business', social: 'Social', workflows: 'Workflows', 'my-tools': 'My Tools',
};

/** A category's name for people ("Sheets & Office"), from the core's list or the names above. */
export const categoryName = (id: string, cats?: { id: string; name: string }[]): string =>
  cats?.find((c) => c.id === id)?.name ?? CATEGORY_NAMES[id] ?? id;

/**
 * Settings opens in a tab of its own like a tool. Variables, connections, cloud accounts, your own
 * tools (My tools) and tool access by role are sections of it (`@settings/<section>`), not tools:
 * they configure the tools rather than being one. The Tool Builder itself stays a tool, opened in a
 * tab of its own to edit one tool.
 */
export const PAGES: Record<string, { title: string; icon: string; hue: number }> = {
  '@settings': { title: 'Devvy Settings', icon: 'Settings', hue: 215 },
};
export const SETTINGS_SECTIONS = ['variables', 'connections', 'cloud', 'tools', 'access'] as const;
/** Slugs that open a section of Settings: the app's own screens for them, and older page names. */
const SETTINGS_ALIASES: Record<string, string> = {
  '@variables': '@settings/variables',
  'devvy-connections': '@settings/connections',
  'cloud-connections': '@settings/cloud',
  // The list of your own tools is managed in Settings; the Tool Builder (tool-builder) edits one.
  'my-tools': '@settings/tools',
  '@my-tools': '@settings/tools',
  'tool-access': '@settings/access',
};
/** Tools listed in Settings instead of in the tool browser. */
export const IN_SETTINGS = (e: EntryInfo) => e.tool === 'devvy-connections' || e.slug === 'cloud-connections';

/** The slug to open: a settings section for the slugs that belong in Settings, otherwise `slug` as given. */
export function pageSlug(slug: string): string {
  return SETTINGS_ALIASES[slug] ?? slug;
}

/** A tool tab: which screen (or page) it is for, its title and icon. One tab per screen. */
export interface TabTarget { key: string; title: string; icon: string; hue: number }

/** The tab a slug (a screen, one of its modes or an alias, or a page) opens in. */
export function tabTarget(entries: readonly EntryInfo[], slug: string): TabTarget | undefined {
  slug = pageSlug(slug);
  const [base, section] = slug.split('/');
  if (base === '@settings' && section && !(SETTINGS_SECTIONS as readonly string[]).includes(section)) return undefined;
  const page = PAGES[base];
  if (page) return { key: base, title: page.title, icon: page.icon, hue: page.hue };
  const e = entries.find((x) => x.slug === slug);
  if (!e) return undefined;
  return { key: e.tool, title: e.toolName, icon: e.icon ?? 'Box', hue: e.hue ?? 160 };
}

/** The screen's own entry for a tool id (what the tree lists). */
export function screenEntry(entries: readonly EntryInfo[], tool: string): EntryInfo | undefined {
  return entries.find((e) => e.slug === tool && e.tool === tool) ?? entries.find((e) => e.tool === tool);
}

/** A row of the Search Tools list: a section heading, or a tool. */
export type PickRow<T> = { separator: string } | { item: T };

/**
 * The rows of Search Tools. With nothing typed, Favorites and Recent come first, then every tool.
 * While a filter is typed only the list of every tool is shown: a recent tool would otherwise match
 * twice, once under Recent and once under All tools (#39).
 */
export function pickRows<T>(favorites: readonly T[], recent: readonly T[], all: readonly T[], filter: string): PickRow<T>[] {
  const rows = (xs: readonly T[]) => xs.map((item) => ({ item }));
  if (filter.trim()) return rows(all);
  return [
    ...(favorites.length ? [{ separator: 'Favorites' }, ...rows(favorites)] : []),
    ...(recent.length ? [{ separator: 'Recent' }, ...rows(recent)] : []),
    ...(favorites.length || recent.length ? [{ separator: 'All tools' }] : []),
    ...rows(all),
  ];
}

/** `slug` first, without repeats, at most `max`. */
export function pushRecent(list: readonly string[], slug: string, max = RECENT_MAX): string[] {
  return [slug, ...list.filter((s) => s !== slug)].slice(0, max);
}

/** Add `slug` to the favourites, or take it out. */
export function setFavorite(list: readonly string[], slug: string, on: boolean): string[] {
  const rest = list.filter((s) => s !== slug);
  return on ? [...rest, slug] : rest;
}

/** A favourite as the sidebar lists it: a mode starred in the app is listed as that mode, a screen as the screen. */
export function favoriteEntry(entries: readonly EntryInfo[], id: string): EntryInfo | undefined {
  return entries.find((e) => e.slug === id) ?? screenEntry(entries, id);
}

// ---- several tabs of one tool (Duplicate Tab) ----

const INSTANCE = /^[\w-]{1,20}$/;

/** The key of a tool's tab: the tool for its first tab, `tool~2` for the next. */
export const instanceKey = (tool: string, instance = '') => (instance && INSTANCE.test(instance) ? `${tool}~${instance}` : tool);

/** The tool and instance of a tab key. */
export function splitInstanceKey(key: string): { tool: string; instance: string } {
  const i = key.lastIndexOf('~');
  if (i <= 0) return { tool: key, instance: '' };
  const instance = key.slice(i + 1);
  return INSTANCE.test(instance) ? { tool: key.slice(0, i), instance } : { tool: key, instance: '' };
}

/** The lowest free instance number from 2 up, given the instances open ('' is the first tab). */
export function nextInstance(taken: readonly string[]): string {
  for (let n = 2; ; n++) if (!taken.includes(String(n))) return String(n);
}

/** A tab's title: the name the user gave it, else the tool's name, numbered for a second tab. */
export function tabTitle(toolTitle: string, custom: string | undefined, instance: string): string {
  const c = custom?.trim();
  if (c) return c;
  return instance ? `${toolTitle} (${instance})` : toolTitle;
}

/** The icon file for an icon and colour (written by scripts/icons.mjs). */
export const iconFile = (icon: string, hue: number, theme: 'light' | 'dark') => `${icon}-${hue}-${theme}.svg`;

/** A tree row's context value: what its menus offer (package.json, view/item/context). */
export function toolContext(o: { text: boolean; fav: boolean }): string {
  return ['devvyTool', o.text ? 'text' : '', o.fav ? 'fav' : ''].filter(Boolean).join(' ');
}

/**
 * The text mode Run on selection uses for a slug: the mode itself, or for a screen (the tool
 * browser's rows) its only text mode, or the list to choose from when it has several.
 */
export function textModeFor(modes: TextMode[], slug: string): TextMode | TextMode[] | undefined {
  const exact = modes.find((m) => m.id === slug);
  if (exact) return exact;
  const of = modes.filter((m) => m.tool === slug);
  return of.length === 1 ? of[0] : of.length ? of : undefined;
}
