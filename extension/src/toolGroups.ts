/**
 * How the Tools view groups the tools: by category (the default, as it always was), by team or by
 * industry (devvy.tools.groupBy; studio/src/core/audiences.ts). Kept free of the `vscode` module so
 * the tree's shape can be tested on its own (test/unit/toolGroups.test.ts).
 */
import type { AudienceInfo, CategoryInfo, EntryInfo, FunctionInfo, NavStudioInfo } from './core';

export type GroupBy = 'category' | 'team' | 'industry';
export const GROUP_BY: { id: GroupBy; label: string; detail: string }[] = [
  { id: 'category', label: 'Category', detail: 'What a tool works on: Data, PDF, Images… (the default)' },
  { id: 'team', label: 'Team', detail: 'Who it helps: Engineering, Marketing, HR, Finance…' },
  { id: 'industry', label: 'Industry', detail: 'Where it helps: Healthcare, Retail, Logistics…' },
];
export const cleanGroupBy = (v: unknown): GroupBy => (v === 'team' || v === 'industry' ? v : 'category');

/** A folder in the tree: a category, a team or industry, or one of Engineering's sub-groups. */
export interface Group {
  /** Unique in the tree: `category:data`, `team:hr`, `team:engineering/backend`. */
  key: string;
  name: string;
  icon: string;
  hue: number;
  count: number;
  /** Folders inside it (Engineering's sub-groups), shown before its tools. */
  groups?: Group[];
  /** Screen ids it lists (sub-groups list theirs). */
  tools: string[];
  /** `icon` and `hue` are a lucide icon and a category colour (a category inside a business function). */
  lucide?: boolean;
}

/**
 * A company edition's business functions as the first level, each with its categories inside
 * (Function ▸ Category ▸ Tool). A mapping: a screen can be in several functions, so its rows are
 * keyed under each function (`function:hr/office/word-tools`) and stay one tool. Empty ones are
 * left out.
 */
export function functionGroups(fns: FunctionInfo[], tools: EntryInfo[]): Group[] {
  const shown = new Set(tools.map((t) => t.tool));
  const out: Group[] = [];
  for (const f of fns) {
    const key = `function:${f.id}`;
    const groups: Group[] = f.categories.map((c) => ({ key: `${key}/${c.id}`, name: c.name, icon: c.icon, hue: c.hue, lucide: true, tools: c.tools.filter((id) => shown.has(id)), count: 0 }))
      .map((g) => ({ ...g, count: g.tools.length })).filter((g) => g.count);
    if (!groups.length) continue;
    out.push({ key, name: f.name, icon: f.icon, hue: 0, count: new Set(groups.flatMap((g) => g.tools)).size, groups, tools: [] });
  }
  return out;
}

/** The top-level folders. Empty groups are left out, so the view never shows an empty folder. */
export function topGroups(by: GroupBy, tools: EntryInfo[], cats: CategoryInfo[], audiences?: AudienceInfo[]): Group[] {
  if (by === 'category' || !audiences?.length) {
    const counts = new Map<string, number>();
    for (const t of tools) counts.set(t.category, (counts.get(t.category) ?? 0) + 1);
    return cats.filter((c) => counts.has(c.id)).map((c) => ({
      key: `category:${c.id}`, name: c.name, icon: c.icon, hue: c.hue, count: counts.get(c.id)!,
      tools: tools.filter((t) => t.category === c.id).map((t) => t.tool),
    }));
  }
  const shown = new Set(tools.map((t) => t.tool));
  const out: Group[] = [];
  for (const a of audiences.filter((x) => x.kind === by)) {
    const list = a.tools.filter((id) => shown.has(id));
    if (!list.length) continue;
    const key = `${a.kind}:${a.id}`;
    const groups = a.groups?.map((g) => ({ key: `${key}/${g.id}`, name: g.name, icon: '', hue: 0, tools: g.tools.filter((id) => shown.has(id)), count: 0 }))
      .map((g) => ({ ...g, count: g.tools.length })).filter((g) => g.count);
    // A team with sub-groups lists its tools inside them; tools in no sub-group stay at its own level.
    const inGroups = new Set(groups?.flatMap((g) => g.tools) ?? []);
    out.push({ key, name: a.name, icon: a.icon, hue: 0, count: list.length, ...(groups?.length ? { groups } : {}), tools: list.filter((id) => !inGroups.has(id)) });
  }
  return out;
}

/** Codicons for team and industry folders (the generated tool icons only cover categories and tools). */
export const AUDIENCE_CODICONS: Record<string, string> = {
  engineering: 'code', 'product-design': 'symbol-color', marketing: 'megaphone', sales: 'credit-card', support: 'comment-discussion',
  hr: 'organization', finance: 'graph-line', operations: 'package', legal: 'law', 'it-admin': 'server', 'data-analytics': 'graph', everyone: 'star-empty',
  'software-saas': 'cloud', healthcare: 'heart', manufacturing: 'tools', 'retail-ecommerce': 'tag', logistics: 'rocket', 'banking-finance': 'credit-card',
  education: 'mortar-board', 'media-creators': 'device-camera-video', 'real-estate': 'home', 'legal-services': 'law', 'government-nonprofit': 'globe',
};
export const groupCodicon = (key: string) => (key.startsWith('function:') ? (key === 'function:more' ? 'ellipsis' : 'briefcase') : AUDIENCE_CODICONS[key.replace(/^[a-z]+:/, '').split('/')[0]] ?? 'folder');

/** A folder's tool rows, by name (one row per screen). */
export function groupTools(g: Group, tools: EntryInfo[]): EntryInfo[] {
  const ids = new Set(g.tools);
  return tools.filter((t) => ids.has(t.tool)).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * A folder's screens as studios (studio/src/core/nav.ts), over the screens shown (tool access):
 * a category folder lists the studios listed under that category; a team, industry or function
 * folder lists the studios that own its screens. Each studio keeps only the sections and items whose
 * screens are shown; one left with a single item shows as that item. Screens no studio owns (your
 * own tools, a company's) stay as screen rows (`loose`).
 */
export function studiosIn(tools: string[], studios: NavStudioInfo[], shown: Set<string>, category?: string): { studios: NavStudioInfo[]; loose: string[] } {
  const visible = (s: NavStudioInfo): NavStudioInfo | undefined => {
    const sections = s.sections.map((x) => ({ ...x, items: x.items.filter((i) => shown.has(i.tool)) })).filter((x) => x.items.length);
    if (!sections.length) return undefined;
    const items = sections.flatMap((x) => x.items);
    const one = items.length === 1 || (sections.length === 1 && new Set(items.map((i) => i.tool)).size === 1 && items.every((i) => i.slug === i.tool));
    return { ...s, sections, ...(one ? { single: items[0].slug } : { single: undefined }) };
  };
  const owner = new Map<string, NavStudioInfo>();
  for (const s of studios) for (const t of s.tools) if (!owner.has(t)) owner.set(t, s);
  const picked = new Map<string, NavStudioInfo>();
  if (category) {
    for (const s of studios) if (s.categories.includes(category)) { const v = visible(s); if (v) picked.set(s.id, v); }
  } else {
    for (const t of tools) { const s = owner.get(t); if (s && !picked.has(s.id)) { const v = visible(s); if (v) picked.set(s.id, v); } }
  }
  const loose = tools.filter((t) => !owner.has(t) || (!category && !picked.has(owner.get(t)!.id)));
  return { studios: [...picked.values()].sort((a, b) => a.name.localeCompare(b.name)), loose };
}
