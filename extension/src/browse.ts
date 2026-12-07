/**
 * What the Devvy view and the tool tabs share: which screen a slug opens, favourites and recently
 * opened tools (kept in the extension's global state), and each tool's icon file. Kept free of the
 * `vscode` module so it can be tested on its own.
 */
import type { EntryInfo } from './core';

export const FAVORITES_KEY = 'devvy.favoriteTools';
export const RECENT_OPENED_KEY = 'devvy.recentlyOpenedTools';
export const RECENT_MAX = 10;

/** Pages that open in a tab of their own like a tool: the app's settings, and its environments. */
export const PAGES: Record<string, { title: string; icon: string; hue: number }> = {
  '@settings': { title: 'Devvy Settings', icon: 'Settings', hue: 215 },
  '@variables': { title: 'Devvy Variables', icon: 'Variable', hue: 200 },
};

/** A tool tab: which screen (or page) it is for, its title and icon. One tab per screen. */
export interface TabTarget { key: string; title: string; icon: string; hue: number }

/** The tab a slug (a screen, one of its modes or an alias, or a page) opens in. */
export function tabTarget(entries: readonly EntryInfo[], slug: string): TabTarget | undefined {
  const page = PAGES[slug];
  if (page) return { key: slug, title: page.title, icon: page.icon, hue: page.hue };
  const e = entries.find((x) => x.slug === slug);
  if (!e) return undefined;
  return { key: e.tool, title: e.toolName, icon: e.icon ?? 'Box', hue: e.hue ?? 160 };
}

/** The screen's own entry for a tool id (what the tree lists). */
export function screenEntry(entries: readonly EntryInfo[], tool: string): EntryInfo | undefined {
  return entries.find((e) => e.slug === tool && e.tool === tool) ?? entries.find((e) => e.tool === tool);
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

/** The icon file for an icon and colour (written by scripts/icons.mjs). */
export const iconFile = (icon: string, hue: number, theme: 'light' | 'dark') => `${icon}-${hue}-${theme}.svg`;

/** A tree row's context value: what its menus offer (package.json, view/item/context). */
export function toolContext(o: { text: boolean; fav: boolean }): string {
  return ['devvyTool', o.text ? 'text' : '', o.fav ? 'fav' : ''].filter(Boolean).join(' ');
}
