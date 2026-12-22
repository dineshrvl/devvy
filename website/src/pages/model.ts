/**
 * Data and SEO rules for the static pages under /tools/ (docs/marketing/seo-tool-pages.md).
 * Pure functions over tools.json, tool-pages.json and scripts/seo-overrides.json. Server-only:
 * imported by entry-server.tsx, never by the client bundle.
 */
import pagesData from '../data/tool-pages.json';
import audiencesData from '../data/audiences.json';
import overridesData from '../../scripts/seo-overrides.json';
import { TOOLS, type ToolEntry } from '../data/tools';
import { SITE } from '../config';
import { SECTORS_PATH } from '../data/sectors';
import { whereText } from '../data/where';

export interface HelpDoc {
  summary?: string;
  steps?: string[];
  example?: { input?: string; output?: string; note?: string };
  notes?: string[];
}
interface Override { name?: string; title?: string; description?: string; canonical?: string }

const PAGES = pagesData as unknown as Record<string, { help: HelpDoc | null; keywords: string[]; icon?: string; functions?: string[]; teams?: string[]; industries?: string[] }>;
/** The tool's lucide-react icon name (the app's own), if it has one. */
export const toolIconName = (slug: string) => PAGES[slug]?.icon;
const OVERRIDES = overridesData as unknown as Record<string, Override>;

export const SUFFIX = ' | Devvy Studio';
export const url = (p: string) => `${SITE.url}${p}`;
export const toolPath = (slug: string) => `/tools/${slug}/`;
export const categoryPath = (id: string) => `/tools/category/${id}/`;
/** The developer functions a screen is in (studio/src/core/functions.ts): Engineering's sub-groups. */
export const functionsOf = (slug: string) => PAGES[slug]?.functions ?? [];
/** The business teams and industries a screen helps (studio/src/core/audiences.ts). A screen can be in several. */
export const teamsOf = (slug: string) => PAGES[slug]?.teams ?? [];
export const industriesOf = (slug: string) => PAGES[slug]?.industries ?? [];

export interface AudienceJob { outcome: string; tools: string[]; workflow?: string; workflowName?: string; planned: boolean; note?: string }
export interface Audience {
  kind: 'team' | 'industry'; id: string; name: string; icon: string; pain: string; audience: string; sensitive: boolean;
  groups?: { id: string; name: string }[];
  jobs: AudienceJob[];
}
const AUD = audiencesData as unknown as { audiences: Audience[]; roleRedirects: Record<string, string> };
/** Every team and industry, with its jobs. */
export const AUDIENCES = AUD.audiences;
export const audienceById = (kind: string, id: string) => AUDIENCES.find((a) => a.kind === kind && a.id === id);
/** Where the old /tools/for/<function>/ pages went (studio/src/core/audiences.ts ROLE_REDIRECTS). */
export const ROLE_REDIRECTS = AUD.roleRedirects;
export const oldRolePath = (fn: string) => `/tools/for/${fn}/`;
/** The page that lists the teams, or the sectors and industries. */
export const hubPath = (kind: 'team' | 'industry') => (kind === 'team' ? '/teams/' : SECTORS_PATH);
/** Is a screen in this team or industry? */
export const inAudience = (slug: string, a: { kind: string; id: string }) => (a.kind === 'team' ? teamsOf(slug) : industriesOf(slug)).includes(a.id);
export const appLink = (slug: string) => `${SITE.appUrl}/?tool=${encodeURIComponent(slug)}`;
/** On a tool link: a click opens the tool's details and the app together, in one window (try.ts). */
export const tryAttrs = (p: { slug: string; seoName: string }) => ({ 'data-try-app': appLink(p.slug), 'data-try-label': p.seoName });
export const docsLink = (category: string) => `${SITE.github}/blob/main/docs/tools/${category}.md`;

export interface Page {
  t: ToolEntry;
  slug: string;
  seoName: string;
  title: string;
  description: string;
  /** The slug whose URL is this page's canonical: itself, or the screen for an alias. */
  canonical: string;
  indexable: boolean;
  help: HelpDoc | null;
  keywords: string[];
}

const words = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];
const STOP = new Set('a an and as at by for from in into is it of on or the to with your this that you one each any all its are be can'.split(' '));

const DEFINITION = /^(an?|the)\s[^.]{0,80}?\s(is|are)\s/i;
const sentences = (s: string) => s.split(/(?<=[.!?])\s+(?=["“(]?[A-Z0-9])/);

/** Whole sentences up to `max` characters, or '' if even the first is longer. */
function bySentence(text: string, max: number): string {
  let out = '';
  for (const x of sentences(text.replace(/\s+/g, ' ').trim())) { if ((out ? `${out} ${x}` : x).length > max) break; out = out ? `${out} ${x}` : x; }
  return out;
}

/** Cut at a sentence end, else a word boundary, to at most `max` characters. */
export function cut(text: string, max: number): string {
  const s = text.replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const b = bySentence(s, max);
  if (b.length >= 60) return b;
  const w = s.slice(0, max - 1).replace(/\s+\S*$/, '').replace(/[,;:(\s-]+$/, '');
  return `${w}…`;
}

function nameFor(t: ToolEntry): string {
  const o = OVERRIDES[t.slug]?.name;
  if (o) return o;
  if (t.kind !== 'mode' || t.name === t.toolName) return t.name;
  const tw = words(t.toolName).filter((w) => !STOP.has(w) && w.length > 2);
  const nw = new Set(words(t.name));
  const oneWord = words(t.name).length <= 1;
  return oneWord || !tw.some((w) => nw.has(w) || nw.has(w.replace(/s$/, ''))) ? `${t.toolName}: ${t.name}` : t.name;
}

function titleFor(t: ToolEntry, seoName: string): string {
  const o = OVERRIDES[t.slug]?.title;
  if (o) return o.length + SUFFIX.length <= 65 ? o + SUFFIX : o;
  const tails = t.needsBackend ? [', free and private', ''] : [' online, free and private', ', free and private', ' online, free', ''];
  for (const tail of tails) if ((seoName + tail + SUFFIX).length <= 60) return seoName + tail + SUFFIX;
  return seoName.length <= 65 ? seoName : cut(seoName, 65);
}

const where = (t: ToolEntry) => whereText(t).meta;

function descriptionFor(t: ToolEntry, help: HelpDoc | null): string {
  const o = OVERRIDES[t.slug]?.description;
  if (o) return o;
  // Screen descriptions describe the screen; mode descriptions are sometimes a caveat, so modes prefer the help summary.
  // Help summaries often open with a definition ("A Unix timestamp is ..."); a meta description should say what the tool does.
  // Drop it, unless what follows leans on it ("This reads one ..."); then keep both if they fit.
  const all = help?.summary ? sentences(help.summary.replace(/\s+/g, ' ').trim()) : [];
  const noDef = all.filter((x, i) => !(i < all.length - 1 && DEFINITION.test(x))).join(' ');
  const summary = noDef && !/^(this|it|these|they|one)\b/i.test(noDef) ? noDef : undefined;
  const both = all.length > 1 && bySentence(all.join(' '), 155).length > all[0].length + 1 ? all.join(' ') : undefined;
  const sources = t.kind === 'mode' ? [summary, both, t.description] : [t.description, summary, both];
  const usable = sources.filter((s): s is string => !!s && s.length > 20);
  // Prefer whole sentences from any source over a cut-off first choice.
  let base = usable.map((s) => bySentence(s, 155)).find((s) => s.length >= 60) ?? cut(usable[0] ?? t.description ?? t.name, 155);
  if (!/[.!?…]$/.test(base)) base += '.';
  const tail = where(t);
  if ((base + tail).length <= 155) base += tail;
  if (base.length < 120 && (base + ' Free, no signup.').length <= 155) base += ' Free, no signup.';
  return base;
}

let cache: { pages: Page[]; bySlug: Map<string, Page> } | null = null;

/** Every slug's page, with unique titles (the build fails if two indexable pages share one). */
export function allPages() {
  if (cache) return cache;
  const bySlug = new Map<string, Page>();
  const pages: Page[] = [];
  for (const t of TOOLS.tools) {
    const own = PAGES[t.slug] ?? { help: null, keywords: t.keywords };
    const help = t.kind === 'alias' ? PAGES[t.tool]?.help ?? null : own.help;
    const promoted = OVERRIDES[t.slug]?.canonical === 'self';
    const canonical = t.kind === 'alias' && !promoted ? t.tool : t.slug;
    const seoName = nameFor(t);
    const p: Page = { t, slug: t.slug, seoName, title: titleFor(t, seoName), description: descriptionFor(t, help), canonical, indexable: canonical === t.slug, help, keywords: own.keywords?.length ? own.keywords : t.keywords };
    pages.push(p);
    bySlug.set(t.slug, p);
  }
  // Disambiguate repeated titles among indexable pages by naming the screen, then the category.
  const dupes = () => {
    const seen = new Map<string, Page[]>();
    for (const p of pages) if (p.indexable) seen.set(p.title, [...(seen.get(p.title) ?? []), p]);
    return [...seen.values()].filter((l) => l.length > 1);
  };
  for (const group of dupes()) {
    for (const p of group) {
      if (OVERRIDES[p.slug]?.title) continue;
      p.seoName = p.seoName.includes(p.t.toolName) ? `${p.seoName} (${catName(p.t.category)})` : `${p.t.toolName}: ${p.seoName}`;
      p.title = titleFor(p.t, p.seoName);
    }
  }
  const left = dupes();
  if (left.length) throw new Error(`Duplicate tool page titles: ${left.map((g) => `"${g[0].title}" (${g.map((p) => p.slug).join(', ')})`).join('; ')}`);
  cache = { pages, bySlug };
  return cache;
}

export const catName = (id: string) => TOOLS.categories.find((c) => c.id === id)?.name ?? id;
export const page = (slug: string) => allPages().bySlug.get(slug);

/** Screens of a category (indexable), each with its indexable modes. */
export function categoryTree(id: string) {
  const { pages } = allPages();
  const inCat = pages.filter((p) => p.t.category === id && p.indexable);
  const screens = inCat.filter((p) => p.t.kind !== 'mode');
  return screens.sort((a, b) => a.seoName.localeCompare(b.seoName)).map((s) => ({
    screen: s,
    modes: inCat.filter((p) => p.t.kind === 'mode' && p.t.tool === s.t.tool),
  }));
}

/** Like categoryTree, for every category, keeping only the screens that pass `keep` (all screens when unset). */
export function screenTree(keep?: (tool: string) => boolean) {
  return TOOLS.categories.map((c) => ({ c, tree: categoryTree(c.id).filter((s) => !keep || keep(s.screen.t.tool)) })).filter((g) => g.tree.length);
}

/** Modes of the same screen (indexable), and the screen itself. */
export function siblings(p: Page) {
  const { pages } = allPages();
  return pages.filter((x) => x.t.tool === p.t.tool && x.indexable && x.slug !== p.slug && x.slug !== p.canonical);
}

const FEATURED = TOOLS.tools.slice(0, 24).map((t) => t.slug);
const terms = (p: Page) => new Set([...p.keywords.flatMap(words), ...words(p.seoName), ...words(p.t.toolName)].filter((w) => w.length > 2 && !STOP.has(w)));

/** Up to `max` related tools: same category first (by shared words, then FEATURED order), then 2 from other categories. */
export function related(p: Page, max = 8): Page[] {
  const { pages } = allPages();
  const mine = terms(p);
  const score = (x: Page) => { let s = 0; for (const w of terms(x)) if (mine.has(w)) s++; return s; };
  const rank = (x: Page) => { const i = FEATURED.indexOf(x.slug); return i < 0 ? 99 : i; };
  const pool = pages.filter((x) => x.indexable && x.t.tool !== p.t.tool);
  const scored = pool.map((x) => ({ x, s: score(x), r: rank(x) }));
  const by = (a: { s: number; r: number; x: Page }, b: { s: number; r: number; x: Page }) => b.s - a.s || a.r - b.r || a.x.seoName.localeCompare(b.x.seoName);
  const same = scored.filter((o) => o.x.t.category === p.t.category).sort(by);
  // Prefer one link per screen, so the list is not eight modes of one neighbour.
  const pick: Page[] = [];
  const seenTool = new Set<string>();
  for (const o of same) { if (pick.length >= max - 2) break; if (seenTool.has(o.x.t.tool)) continue; seenTool.add(o.x.t.tool); pick.push(o.x); }
  const other = scored.filter((o) => o.x.t.category !== p.t.category && o.s > 0).sort(by);
  for (const o of other) { if (pick.length >= max) break; if (seenTool.has(o.x.t.tool)) continue; seenTool.add(o.x.t.tool); pick.push(o.x); }
  for (const o of same) { if (pick.length >= max) break; if (!pick.includes(o.x)) pick.push(o.x); }
  return pick;
}

export const APP_CATEGORY: Record<string, string> = {
  office: 'BusinessApplication', business: 'BusinessApplication',
  images: 'MultimediaApplication', media: 'MultimediaApplication', design: 'MultimediaApplication', social: 'MultimediaApplication',
  pdf: 'UtilitiesApplication', files: 'UtilitiesApplication', utilities: 'UtilitiesApplication',
};

/** One paragraph per category page. */
export const CATEGORY_BLURB: Record<string, string> = {
  developer: 'Everyday developer tools: encode and decode, format code, test regular expressions, build cron schedules, compare text, generate IDs and convert timestamps.',
  data: 'Format, validate, convert and query structured data: JSON, CSV, YAML, XML, SQL and more, with large files handled on your device.',
  text: 'Clean, convert, count and transform text: change case, find and replace, sort lines, write Markdown and more.',
  api: 'Test and debug APIs: send REST requests, call gRPC services, turn OpenAPI specs into test cases and build Swagger payloads.',
  devops: 'Run code and shell scripts, manage Docker, schedule cron jobs and browse S3, Kafka and log data from one place, in the desktop app and VS Code.',
  office: 'Open, edit and convert spreadsheets and Office documents: Excel, CSV, Word and PowerPoint, plus mail merge, without uploading your files.',
  security: 'Hashes, passwords, keys, certificates and tokens: generate, decode and check them on your own device.',
  images: 'Compress, resize, convert, crop and edit images, remove backgrounds and read metadata, without uploading a single file.',
  pdf: 'Merge, split, compress, convert, sign, redact and edit PDFs on your device. Nothing is uploaded.',
  media: 'Convert, trim, compress and analyse audio and video files. Heavy work runs on your own machine.',
  files: 'Open and create archives (ZIP, 7z, RAR, TAR), compare and inspect files, encrypt them and analyse folders, on your own device.',
  design: 'Colour pickers and palettes, CSS generators, SVG tools, backgrounds and typography for designers and front-end developers.',
  utilities: 'Calculators, unit and currency converters, dates and timers, QR codes and barcodes, and other handy everyday utilities.',
  business: 'Business and marketing calculators (margins, markup, pricing) and business documents.',
  social: 'Social media images and text: sized images for each network and formatted text for posts.',
  workflows: 'Chain tools, API requests and transforms into reusable workflows, without writing code.',
  'my-tools': 'Build your own tools without code and keep them alongside the built-in ones.',
};
