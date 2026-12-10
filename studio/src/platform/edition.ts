/**
 * Company editions: one build of the app with a company's own name, logo, look and feel, menus and
 * tools, from editions/<id>/ (docs/guide/company-edition.md). Selected at build time with
 * VITE_EDITION=<id>; scripts/edition.mjs reads and checks the folder and hands it to the app as the
 * __EDITION__ constant. Without it, EDITION is null and every function here gives what the public app
 * has always done, so shell code can call them unconditionally.
 *
 * This module is the only place the shell reads an edition from. It has no React and does not
 * import the store, so the headless runner can use it too.
 */
import { CATEGORIES, type Category } from '~/core/types';

export type PaletteKey = 'canvas' | 'panel' | 'raised' | 'hover' | 'line' | 'line-strong' | 'fg' | 'fg-muted' | 'fg-subtle' | 'accent' | 'accent-fg' | 'ok' | 'warn' | 'danger' | 'info';
export type Palette = Partial<Record<PaletteKey, string>>;
export interface EditionTheme { light: Palette; dark: Palette; defaultMode?: 'light' | 'dark'; font?: string; fontFile?: string | Record<string, string>; radius?: number; density?: 'compact' | 'normal' | 'comfortable' }
export interface EditionGroup { id: string; name: string; icon?: string; categories: Category[] }
/** A category of the edition's own (edition.json `categories`), for its groups and its tools. */
export interface EditionCategory { id: string; name: string; icon?: string; hue?: number }
export type HomeSection = 'licence' | 'addTool' | 'pinned' | 'recent' | 'groups' | 'links';
export type Toggle = 'toolBuilder' | 'ai' | 'mcp' | 'workflows' | 'toolPacks' | 'toolAccess' | 'collections' | 'requestTool';
/**
 * A business function (edition.json `functions`): the first level of the tool list, above categories.
 * It maps categories (and optionally a subset of their tools) into it: a category or a tool may be in
 * several functions, and stays one definition (platform/editionFunctions.ts resolves the mapping).
 */
export interface EditionFunction {
  id: string; name: string; icon?: string; description?: string;
  /** Categories in order: built-in or the edition's own. `tools` lists only those (in that order); without it, every tool of the category. */
  categories: { id: string; tools?: string[] }[];
  /** Tools (or modes) shown first inside the function. */
  pinned?: string[];
}
export interface EditionToolSettings { category?: Category; icon?: string; keywords?: string[]; network?: boolean; secrets?: boolean }

/** editions/<id>/edition.json (schema: website/public/schemas/devvy-edition-v1.json, version 1.1). */
export interface EditionConfig {
  id: string; name: string; shortName?: string; tagline?: string; org?: string;
  logo: string; favicon?: string; supportUrl?: string;
  theme: EditionTheme;
  /** Menu groups of categories (one level). Optional when `functions` is given. */
  groups?: EditionGroup[];
  /** Two-level grouping: business functions, each with its categories (schema v1.1). */
  functions?: EditionFunction[];
  /** Categories of the edition's own, besides the built-in ones; groups and tools may use their ids. */
  categories?: EditionCategory[];
  /** Move public tools to another category (built-in or the edition's own), by tool id. */
  toolCategories?: Record<string, string>;
  categoryNames?: Partial<Record<Category, string>>;
  hiddenTools?: string[]; pinnedTools?: string[];
  home?: { title?: string; subtitle?: string; sections?: HomeSection[]; links?: { label: string; url: string }[] };
  plan?: 'enterprise'; features?: string[];
  /** The icon set (default lucide, the public app's); names with no match fall back to lucide. */
  icons?: 'lucide' | 'tabler';
  /** How the logo is used: 'mark' (default) draws it before the app's name; 'byline' shows the name
   *  as text only and the logo as the company's mark in a "by <logo> <org>" line beside it. */
  logoAs?: 'mark' | 'byline';
  /** false: no licensing at all (default true). */
  licensing?: boolean;
  toggles?: Partial<Record<Toggle, boolean>>;
  tools?: Record<string, EditionToolSettings>;
  /** The company's tool catalog (its hosted instance, or its catalog.json), subscribed in every app. */
  catalogUrl?: string;
  /** The catalog's public key, "kid:publicKey" (devvy-tool keygen), so the apps can check it. */
  catalogKey?: string;
  /** The company server (backend in company server mode, docs/guide/company-server.md): where tools can
   *  run instead of this computer, and where each signed-in person's data is kept. */
  companyServer?: string;
  /** Where the desktop app checks for updates (a Tauri updater latest.json on the company's server). */
  updateUrl?: string;
  /** The Tauri updater public key the desktop app checks downloaded updates with. */
  updatePubkey?: string;
  desktop?: { productName?: string; identifier?: string; publisher?: string; icons?: string[] };
  extension?: { name?: string; displayName?: string; publisher?: string; description?: string; icon?: string };
}

/** What the build hands the app: the config, its files as data URLs, and its tools as devvy-tool JSON. */
/** The edition shows its name as text, with the logo only in the "by <org>" line. */
export function logoAsByline(): boolean { return edition()?.config.logoAs === 'byline'; }

export interface EditionPayload { config: EditionConfig; logo?: string; favicon?: string; fontFile?: string | Record<string, string>; tools: { id: string; json: string }[] }

declare const __EDITION__: EditionPayload | null | undefined;
const built: EditionPayload | null = typeof __EDITION__ !== 'undefined' && __EDITION__ ? __EDITION__ : null;

let current: EditionPayload | null = built;
/** The edition this app was built as, or null for the public app. */
export const edition = (): EditionPayload | null => current;
/** Tests only: run as another edition (or none). */
export function setEditionForTests(p: EditionPayload | null) { current = p; }

export const PUBLIC_NAME = 'Devvy Studio';
/** The product's name: the edition's, or the public one. */
export const productName = (): string => current?.config.name ?? PUBLIC_NAME;
/** A short name for small places ("the <short> backend"). */
export const shortName = (): string => current?.config.shortName ?? current?.config.name ?? 'Devvy';
/** Public marketing (plans, Get Pro, the website) is hidden in an edition. */
export const hidesDevvy = (): boolean => !!current;

/**
 * True for an edition built without licensing (edition.json "licensing": false): the app is
 * Enterprise with every feature, with no licence screens or prompts (platform/license.ts). A build
 * setting only; nothing at run time changes it.
 */
export const licensingOff = (): boolean => current?.config.licensing === false;

/** The company catalog every app of this edition subscribes to, with its key; null when there is none. */
export function editionCatalog(): { url: string; key?: string; name: string } | null {
  const c = current?.config;
  return c?.catalogUrl ? { url: c.catalogUrl, key: c.catalogKey, name: `${c.shortName ?? c.name} tools` } : null;
}

/** The edition's company server (an https origin), or undefined. */
export const editionCompanyServer = (): string | undefined => current?.config.companyServer?.replace(/\/+$/, '') || undefined;

/** The edition's own update server for the desktop app, or undefined (the public app uses the website). */
export const editionUpdateUrl = (): string | undefined => current?.config.updateUrl;

/** Public tool ids moved to another category by the edition. Empty in the public app. */
export const toolCategoryOverrides = (): Record<string, string> => current?.config.toolCategories ?? {};

/** Whether a part of the app is shown. Every part is on in the public app. */
export function shows(t: Toggle): boolean {
  if (!current) return true;
  const v = current.config.toggles?.[t];
  if (t === 'requestTool') return v ?? !!current.config.supportUrl;
  return v !== false;
}

/** Where "Request a tool" goes in an edition, with the request in the query. */
export function supportLink(tool = ''): string | undefined {
  const url = current?.config.supportUrl;
  if (!url) return undefined;
  if (!tool.trim()) return url;
  const u = new URL(url);
  u.searchParams.set('tool', tool.trim().slice(0, 120));
  return u.toString();
}

export interface CategoryView { id: Category; name: string; icon: string; hue: number; group?: { id: string; name: string; icon?: string } }

/**
 * Categories in menu order. Public app: CATEGORIES unchanged. Edition: its groups' categories in
 * order, renamed where it says, each with its group; categories in no group come last under "More",
 * so no tool is ever unreachable.
 */
export function categoryList(): CategoryView[] {
  if (!current) return CATEGORIES;
  const names = current.config.categoryNames ?? {};
  const byId = new Map<string, (typeof CATEGORIES)[number]>(CATEGORIES.map((c) => [c.id, c]));
  for (const c of current.config.categories ?? []) byId.set(c.id, { id: c.id as Category, name: c.name, icon: c.icon ?? 'Folder', hue: c.hue ?? 250 });
  const out: CategoryView[] = [];
  const used = new Set<Category>();
  // No groups (an edition with functions only): categories in the order the functions first use them.
  if (!current.config.groups?.length) {
    const order = [...new Set((current.config.functions ?? []).flatMap((f) => f.categories.map((c) => c.id))), ...CATEGORIES.map((c) => c.id)];
    for (const id of order) {
      const c = byId.get(id);
      if (!c || used.has(id as Category)) continue;
      used.add(id as Category);
      out.push({ ...c, name: names[id as Category] ?? c.name });
    }
    return out;
  }
  for (const g of current.config.groups) {
    for (const id of g.categories) {
      const c = byId.get(id);
      if (!c || used.has(id)) continue;
      used.add(id);
      out.push({ ...c, name: names[id] ?? c.name, group: { id: g.id, name: g.name, icon: g.icon } });
    }
  }
  const rest = CATEGORIES.filter((c) => !used.has(c.id));
  for (const c of rest) out.push({ ...c, name: names[c.id] ?? c.name, group: { id: 'more', name: 'More', icon: 'Ellipsis' } });
  return out;
}

/** A category's name, icon and hue: built-in, or one of the edition's own. */
export function categoryInfo(id: string): { id: Category; name: string; icon: string; hue: number } | undefined {
  if (!current) return CATEGORIES.find((c) => c.id === id);
  return categoryList().find((c) => c.id === id) ?? CATEGORIES.find((c) => c.id === id);
}

/** The label for a category in lists (the palette's right-hand column): its group in an edition. */
export function categoryLabel(id: Category): string | undefined {
  const c = categoryList().find((x) => x.id === id);
  return c?.group ? c.group.name : c?.name;
}

/** The groups, each with its categories, for the edition's home. Empty in the public app. */
export function groupList(): { id: string; name: string; icon?: string; categories: CategoryView[] }[] {
  if (!current) return [];
  const out: { id: string; name: string; icon?: string; categories: CategoryView[] }[] = [];
  for (const c of categoryList()) {
    const g = c.group ?? { id: 'all', name: 'Tools', icon: 'LayoutGrid' };
    let entry = out.find((x) => x.id === g.id);
    if (!entry) { entry = { ...g, categories: [] }; out.push(entry); }
    entry.categories.push(c);
  }
  return out;
}

// ---- Look and feel ----

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');
function hsl(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b); const min = Math.min(r, g, b); const l = (max + min) / 2;
  let h = 0; let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return `${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
}

/** The CSS variables for one palette: the studio's own, plus the older component sets mapped from them. */
export function paletteVars(p: Palette): Record<string, string> {
  const v: Record<string, string> = {};
  for (const [k, hex] of Object.entries(p)) if (hex) v[`--${k}`] = rgb(hex);
  const c = (k: PaletteKey) => p[k];
  const map: [string, PaletteKey, 'hsl' | 'hex'][] = [
    ['--background', 'panel', 'hsl'], ['--foreground', 'fg', 'hsl'], ['--card', 'panel', 'hsl'], ['--card-foreground', 'fg', 'hsl'],
    ['--popover', 'raised', 'hsl'], ['--popover-foreground', 'fg', 'hsl'], ['--primary', 'accent', 'hsl'], ['--primary-foreground', 'accent-fg', 'hsl'],
    ['--secondary', 'raised', 'hsl'], ['--secondary-foreground', 'fg', 'hsl'], ['--muted', 'raised', 'hsl'], ['--muted-foreground', 'fg-muted', 'hsl'],
    ['--border', 'line', 'hsl'], ['--input', 'line-strong', 'hsl'], ['--ring', 'accent', 'hsl'],
    ['--bg-primary', 'canvas', 'hex'], ['--bg-secondary', 'panel', 'hex'], ['--bg-tertiary', 'raised', 'hex'], ['--bg-elevated', 'hover', 'hex'], ['--bg-hover', 'hover', 'hex'],
    ['--text-primary', 'fg', 'hex'], ['--text-secondary', 'fg-muted', 'hex'], ['--text-tertiary', 'fg-subtle', 'hex'], ['--text-muted', 'fg-subtle', 'hex'],
    ['--border-primary', 'line', 'hex'], ['--border-secondary', 'line', 'hex'], ['--border-focus', 'accent', 'hex'],
    ['--accent-primary', 'accent', 'hex'], ['--accent-secondary', 'accent', 'hex'], ['--accent-hover', 'accent', 'hex'],
    ['--status-success', 'ok', 'hex'], ['--status-error', 'danger', 'hex'], ['--status-warning', 'warn', 'hex'], ['--status-info', 'info', 'hex'],
  ];
  for (const [name, key, form] of map) { const hex = c(key); if (hex) v[name] = form === 'hsl' ? hsl(hex) : hex; }
  return v;
}

const DENSITY = { compact: '15px', normal: '16px', comfortable: '17px' } as const;
const block = (sel: string, vars: Record<string, string>) => `${sel} {\n${Object.entries(vars).map(([k, x]) => `  ${k}: ${x};`).join('\n')}\n}`;
const firstFamily = (font: string) => font.split(',')[0].trim().replace(/^["']|["']$/g, '');

/**
 * The edition's stylesheet. It overrides the default Light and Dark themes only (the other themes in
 * Settings keep their own colours), and sets the font, corner radius and density (the root font
 * size, which every spacing in rem follows).
 */
export function themeCss(t: EditionTheme, fontFile?: string | Record<string, string>): string {
  const parts: string[] = [];
  const face = (url: string, weight: string) => `@font-face { font-family: "${firstFamily(t.font!)}"; src: url(${url}) format("woff2"); font-weight: ${weight}; font-display: swap; }`;
  if (t.font && typeof fontFile === 'string') parts.push(face(fontFile, '100 900'));
  else if (t.font && fontFile) for (const [w, url] of Object.entries(fontFile)) parts.push(face(url, w));
  const root: Record<string, string> = {};
  if (t.radius !== undefined) root['--radius'] = `${t.radius / 16}rem`;
  parts.push(block(':root:not(.dark):not([data-theme])', { ...paletteVars(t.light), ...root }));
  parts.push(block(':root.dark:not([data-theme])', { ...paletteVars(t.dark), ...root }));
  if (t.radius !== undefined) parts.push(block(':root[data-theme]', root));
  if (t.density && t.density !== 'normal') parts.push(`html { font-size: ${DENSITY[t.density]}; }`);
  if (t.font) parts.push(`body, .font-sans { font-family: ${t.font}; }`);
  return parts.join('\n');
}

/** Put the edition on the page: stylesheet, title, favicon. Nothing in the public app. */
export function applyEdition(doc: Document = document) {
  if (!current) return;
  const { config } = current;
  let style = doc.getElementById('edition-theme') as HTMLStyleElement | null;
  if (!style) { style = doc.createElement('style'); style.id = 'edition-theme'; doc.head.appendChild(style); }
  style.textContent = themeCss(config.theme, current.fontFile);
  doc.title = config.name;
  if (current.favicon) {
    doc.querySelectorAll('link[rel~="icon"]').forEach((l) => l.remove());
    const link = doc.createElement('link'); link.rel = 'icon'; link.href = current.favicon; doc.head.appendChild(link);
  }
  doc.documentElement.dataset.edition = config.id;
}

/** Editor and swatch colours for the default Dark and Light themes in an edition (state/themes.ts). */
export function editionThemeColours(dark: boolean): { swatch: Record<string, string>; editor: Record<string, string> } | null {
  const p = current?.config.theme[dark ? 'dark' : 'light'];
  if (!p) return null;
  const pick = (k: PaletteKey) => p[k]!;
  return {
    swatch: { canvas: pick('canvas'), panel: pick('panel'), raised: pick('raised'), line: pick('line-strong'), fg: pick('fg'), muted: pick('fg-subtle'), accent: pick('accent') },
    editor: {
      'editor.background': pick('panel'), 'editor.foreground': pick('fg'), 'editor.lineHighlightBackground': pick('raised'),
      'editorLineNumber.foreground': pick('fg-subtle'), 'editorLineNumber.activeForeground': pick('fg-muted'),
      'editor.selectionBackground': `${pick('accent')}40`, 'editorCursor.foreground': pick('accent'),
      'editorWidget.background': pick('raised'), 'editorWidget.border': pick('line-strong'),
      'editorGutter.background': pick('panel'), 'editorStickyScroll.background': pick('panel'),
    },
  };
}
