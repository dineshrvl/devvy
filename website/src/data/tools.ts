import data from './tools.json';
import { sectorOf } from './sectors';

export interface ToolEntry {
  slug: string;
  name: string;
  tool: string;
  toolName: string;
  category: string;
  description: string;
  kind: 'screen' | 'mode' | 'alias';
  needsBackend: boolean;
  /** Needs the user's own computer or accounts: free in the desktop app and VS Code, never online. */
  desktopOnly?: boolean;
  usesBackendWhenAvailable: boolean;
  keywords: string[];
  /** Runs in bulk: once per row of a sheet or per file. Missing in data generated before Bulk. */
  bulk?: boolean;
  /** Where it lives in the app: its studio and section (docs/navigation.md). Missing in data generated before Studios. */
  studio?: { id: string; name: string; section: string; sectionName: string };
}

export interface AudienceSummary { kind: 'team' | 'industry'; id: string; name: string; icon: string; pain: string; screens: number }

/** The page of a team or industry (its sector page when it is one of the sectors). */
export { audiencePath } from './sectors';

export interface ToolData {
  generated: string;
  total: number;
  screens: number;
  browser: number;
  backend: number;
  desktop: number;
  /** Tools that run in bulk. Missing in data generated before Bulk. */
  bulk?: number;
  categories: { id: string; name: string; count: number }[];
  /** Who tools are for (studio/src/core/functions.ts); a screen can be in several. Per-screen ids are in tool-pages.json. */
  functions: { id: string; name: string; blurb: string; audience: string; screens: number }[];
  /** Business teams and industries (studio/src/core/audiences.ts), for menus and chips. Their jobs are in audiences.json. */
  audiences: AudienceSummary[];
  /** The app's studios with the slugs each lists. Missing in data generated before Studios. */
  studios?: { id: string; name: string; category: string; description: string; sections: { id: string; name: string; items: string[] }[] }[];
  tools: ToolEntry[];
}

/** Shown first when the list is not searched or filtered; the rest follow alphabetically. */
const FEATURED = ['json-tools', 'sheet-vue', 'pdf-studio', 'rest-api-tester', 'workflow-builder', 'pdf-merge', 'regex-studio', 'jwt-tools',
  'image-compress', 'remove-background', 'word-to-pdf-office', 'pdf-to-docx', 'xlsx-to-csv', 'pdf-redact', 'pdf-sign', 'diff-tool',
  'base64', 'qr-generator', 'uuid-generator', 'hashing', 'timestamp-converter', 'cron-helper', 'loan-calculator', 'mail-merge'];
const raw = data as ToolData;
const rank = (slug: string) => { const i = FEATURED.indexOf(slug); return i < 0 ? FEATURED.length : i; };
export const TOOLS: ToolData = { ...raw, tools: [...raw.tools].sort((a, b) => rank(a.slug) - rank(b.slug)) };
export const TEAMS = TOOLS.audiences.filter((a) => a.kind === 'team');
export const INDUSTRIES = TOOLS.audiences.filter((a) => a.kind === 'industry');
/** Industries that are not a sector: listed after the sectors on /sectors/, each with its own /industries/<id>/ page. */
export const OTHER_INDUSTRIES = INDUSTRIES.filter((a) => !sectorOf(a));
/** The count for headlines and descriptions: rounded down to the nearest 50, "850+", so it stays true as tools are added. */
/** True once the data says which tools run in bulk (scripts/tools.mjs, after Bulk shipped). */
export const HAS_BULK = TOOLS.tools.some((t) => t.bulk);
/** The tools that run in bulk, as a phrase for headlines. */
export const BULK_COUNT = `${Math.floor(TOOLS.tools.filter((t) => t.bulk).length / 50) * 50}+`;
export const TOOLS_COUNT = `${Math.floor(TOOLS.total / 50) * 50}+`;
export const categoryName = (id: string) => TOOLS.categories.find((c) => c.id === id)?.name ?? id;

/** Same ranking idea as the app's search: every word must match; name matches rank first. */
export function searchTools(list: ToolEntry[], query: string): ToolEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  const words = q.split(/\s+/);
  const scored: { t: ToolEntry; s: number }[] = [];
  for (const t of list) {
    const hay = `${t.name} ${t.toolName} ${t.slug.replace(/-/g, ' ')} ${t.description} ${t.category} ${t.keywords.join(' ')}${t.bulk ? ' bulk batch' : ''}`.toLowerCase();
    if (!words.every((w) => hay.includes(w))) continue;
    const name = t.name.toLowerCase();
    let s = 0;
    if (name === q) s += 100; else if (name.startsWith(q)) s += 60; else if (name.includes(q)) s += 40;
    if (t.slug.replace(/-/g, ' ').includes(q)) s += 15;
    scored.push({ t, s: s - name.length / 100 });
  }
  return scored.sort((a, b) => b.s - a.s).map((x) => x.t);
}

/** "PDF tools", "Image tools": the name of a category's page and links to it. */
const TOOLS_LABEL: Record<string, string> = { images: 'Image tools', files: 'File tools', utilities: 'Utilities', workflows: 'Workflows', 'my-tools': 'My Tools', social: 'Social media tools' };
export const categoryTools = (id: string) => TOOLS_LABEL[id] ?? `${categoryName(id)} tools`;
