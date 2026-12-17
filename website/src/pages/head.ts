/** <head> tags (title, description, canonical, Open Graph, Twitter, JSON-LD) for every prerendered page. */
import { SITE } from '../config';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** JSON for a <script> tag: `<` escaped so text can never close the tag. */
export const ldJson = (data: unknown) => JSON.stringify(data).replace(/</g, '\\u003c');

export const OG_IMAGE = { path: '/og.png', width: 1200, height: 630, alt: 'Devvy Studio: not just an API client. REST, GraphQL, gRPC, WebSocket and SSE, plus the tools around them' };

export interface HeadSpec {
  title: string;
  description: string;
  /** Absolute canonical URL. */
  canonical?: string;
  /** Absolute URL of this page (og:url); defaults to the canonical. */
  url?: string;
  noindex?: boolean;
  type?: string;
  jsonLd?: unknown[];
}

export function head(h: HeadSpec): string {
  const img = `${SITE.url}${OG_IMAGE.path}`;
  const own = h.url ?? h.canonical;
  const tags = [
    `<title>${esc(h.title)}</title>`,
    `<meta name="description" content="${esc(h.description)}" />`,
    h.noindex ? '<meta name="robots" content="noindex" />' : '',
    h.canonical ? `<link rel="canonical" href="${esc(h.canonical)}" />` : '',
    `<meta property="og:site_name" content="${SITE.name}" />`,
    `<meta property="og:type" content="${h.type ?? 'website'}" />`,
    `<meta property="og:title" content="${esc(h.title)}" />`,
    `<meta property="og:description" content="${esc(h.description)}" />`,
    own ? `<meta property="og:url" content="${esc(own)}" />` : '',
    `<meta property="og:image" content="${img}" />`,
    `<meta property="og:image:width" content="${OG_IMAGE.width}" />`,
    `<meta property="og:image:height" content="${OG_IMAGE.height}" />`,
    `<meta property="og:image:alt" content="${esc(OG_IMAGE.alt)}" />`,
    '<meta property="og:locale" content="en_US" />',
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${esc(h.title)}" />`,
    `<meta name="twitter:description" content="${esc(h.description)}" />`,
    `<meta name="twitter:image" content="${img}" />`,
    ...(h.jsonLd ?? []).map((d) => `<script type="application/ld+json">${ldJson(d)}</script>`),
  ];
  return tags.filter(Boolean).join('\n    ');
}

export const breadcrumbs = (items: [string, string | undefined][]) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, ...(item ? { item } : {}) })),
});
