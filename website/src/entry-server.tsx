import type { ReactElement } from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import App from './App';
import { DOWNLOADS, PRICING, SITE } from './config';
import { TOOLS, categoryTools } from './data/tools';
import { FAQ } from './components/Faq';
import { breadcrumbs, head } from './pages/head';
import { APP_CATEGORY, allPages, appLink, catName, categoryPath, docsLink, toolPath, url, type Page } from './pages/model';
import { ToolPage } from './pages/ToolPage';
import { CategoryPage, NotFound, ToolsIndex } from './pages/Listing';

export { STATIC_SCRIPT } from './pages/Layout';

/** Used by scripts/prerender.mjs to write the page's HTML into dist/index.html. */
export function render(): string {
  return renderToString(<App />);
}

export const site = { url: SITE.url, appUrl: SITE.appUrl, generated: TOOLS.generated };

const ORG = { '@type': 'Organization', '@id': `${SITE.url}/#org`, name: SITE.name, url: `${SITE.url}/`, logo: `${SITE.url}/logo.png`, email: SITE.email, sameAs: [SITE.github] };
const PRODUCT = { '@type': 'SoftwareApplication', '@id': `${SITE.url}/#app`, name: SITE.name, url: `${SITE.url}/` };

export const HOME = {
  title: 'Devvy Studio: free, open-source developer and document toolkit',
  description: `${TOOLS.total} free tools for JSON, regex, PDF, spreadsheets, images, APIs and workflows. Open source, private and offline: web, desktop and VS Code.`,
};

/** <head> for the home page. */
export function homeHead(): string {
  const pro = PRICING.plans.find((p) => p.id === 'pro');
  const proPrice = pro?.price.replace(/[^0-9.]/g, '') || '5';
  return head({
    title: HOME.title,
    description: HOME.description,
    canonical: `${SITE.url}/`,
    jsonLd: [
      {
        '@context': 'https://schema.org',
        ...PRODUCT,
        description: HOME.description,
        applicationCategory: 'DeveloperApplication',
        applicationSubCategory: 'Developer tools',
        operatingSystem: 'Windows, macOS, Linux, Web',
        softwareVersion: DOWNLOADS.version.replace(/^v/, ''),
        image: `${SITE.url}/og.png`,
        screenshot: `${SITE.url}/og.png`,
        downloadUrl: `${SITE.url}/#download`,
        installUrl: SITE.appUrl,
        isAccessibleForFree: true,
        license: 'https://www.gnu.org/licenses/agpl-3.0.html',
        publisher: { '@id': `${SITE.url}/#org` },
        featureList: ['JSON formatter and validator', 'Regex tester', 'PDF merge, split, compress, sign and redact', 'Spreadsheet editor for Excel and CSV', 'Image compression and conversion', 'HTTP and gRPC API client', 'Workflows without code', `${TOOLS.total} tools in all`],
        offers: [
          { '@type': 'Offer', name: 'Free', price: '0', priceCurrency: 'USD', description: 'Every tool, unlimited, free for life. No account.' },
          { '@type': 'Offer', name: 'Pro', price: proPrice, priceCurrency: 'USD', description: 'Devvy Pro for power users, per month.',
            priceSpecification: { '@type': 'UnitPriceSpecification', price: proPrice, priceCurrency: 'USD', unitCode: 'MON', referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: 'MON' } } },
        ],
      },
      { '@context': 'https://schema.org', ...ORG },
      {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        '@id': `${SITE.url}/#website`,
        name: SITE.name,
        url: `${SITE.url}/`,
        publisher: { '@id': `${SITE.url}/#org` },
        potentialAction: { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: `${SITE.url}/tools/?q={search_term_string}` }, 'query-input': 'required name=search_term_string' },
      },
      {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: FAQ.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
      },
    ],
  });
}

export interface StaticPage { path: string; head: string; html: string; indexable: boolean; kind: 'tool' | 'alias' | 'category' | 'index' | '404' }

const html = (el: ReactElement) => renderToStaticMarkup(el);

function toolHead(p: Page): string {
  const t = p.t;
  const canonical = url(toolPath(p.canonical));
  const crumbs = breadcrumbs([['Devvy Studio', `${SITE.url}/`], ['Tools', url('/tools/')], [catName(t.category), url(categoryPath(t.category))], [p.seoName, undefined]]);
  const app = {
    '@context': 'https://schema.org',
    '@type': t.needsBackend ? 'SoftwareApplication' : 'WebApplication',
    name: p.seoName,
    description: p.description,
    url: canonical,
    applicationCategory: APP_CATEGORY[t.category] ?? 'DeveloperApplication',
    operatingSystem: t.needsBackend ? 'Windows, macOS, Linux' : 'Web, Windows, macOS, Linux',
    ...(t.needsBackend ? {} : { browserRequirements: 'Requires JavaScript. Works in current Chrome, Edge, Firefox and Safari.' }),
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    ...(p.keywords.length ? { featureList: p.keywords, keywords: p.keywords.join(', ') } : {}),
    installUrl: appLink(t.slug),
    softwareHelp: { '@type': 'CreativeWork', url: docsLink(t.category) },
    isPartOf: { '@type': 'SoftwareApplication', name: SITE.name, url: `${SITE.url}/` },
    publisher: ORG,
  };
  const ld: unknown[] = [app];
  const steps = p.help?.steps ?? [];
  if (steps.length) {
    ld.push({
      '@context': 'https://schema.org',
      '@type': 'HowTo',
      name: `How to use ${p.seoName}`,
      description: p.description,
      tool: { '@type': 'HowToTool', name: SITE.name },
      step: steps.map((text, i) => ({ '@type': 'HowToStep', position: i + 1, text })),
    });
  }
  ld.push(crumbs);
  return head({ title: p.title, description: p.description, canonical, url: url(toolPath(p.slug)), jsonLd: ld });
}

/** Every static page: one per tool slug, one per category, the tools index and the 404 page. */
export function staticPages(): StaticPage[] {
  const { pages } = allPages();
  const out: StaticPage[] = [];
  const indexTitle = `All ${TOOLS.total} free developer and document tools | Devvy Studio`;
  const indexDesc = `Browse ${TOOLS.total} free tools by category: JSON, regex, PDF, spreadsheets, images, audio, video, APIs and more. Private, open source, no signup.`;
  out.push({
    path: '/tools/', kind: 'index', indexable: true, html: html(<ToolsIndex />),
    head: head({
      title: indexTitle, description: indexDesc, canonical: url('/tools/'),
      jsonLd: [
        { '@context': 'https://schema.org', '@type': 'CollectionPage', name: indexTitle.replace(' | Devvy Studio', ''), description: indexDesc, url: url('/tools/'), isPartOf: { '@id': `${SITE.url}/#website` },
          mainEntity: { '@type': 'ItemList', numberOfItems: TOOLS.categories.length, itemListElement: TOOLS.categories.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: categoryTools(c.id), url: url(categoryPath(c.id)) })) } },
        breadcrumbs([['Devvy Studio', `${SITE.url}/`], ['Tools', undefined]]),
      ],
    }),
  });
  for (const c of TOOLS.categories) {
    const title = `${categoryTools(c.id)}: ${c.count} free ${c.count === 1 ? 'tool' : 'tools'} online | Devvy Studio`;
    const indexable = pages.filter((p) => p.indexable && p.t.category === c.id);
    const lead = indexable.filter((p) => p.t.kind !== 'mode').slice(0, 4).map((p) => p.t.name).join(', ');
    let description = `${c.count} free ${c.name} ${c.count === 1 ? 'tool' : 'tools'}${lead ? `, including ${lead}` : ''}. Private, open source, no signup: web, desktop and VS Code.`;
    if (description.length > 158) description = `${c.count} free ${c.name} tools. Private, open source, no signup: in your browser, the desktop app and VS Code.`;
    out.push({
      path: categoryPath(c.id), kind: 'category', indexable: true, html: html(<CategoryPage id={c.id} name={c.name} />),
      head: head({
        title, description, canonical: url(categoryPath(c.id)),
        jsonLd: [
          { '@context': 'https://schema.org', '@type': 'CollectionPage', name: categoryTools(c.id), description, url: url(categoryPath(c.id)),
            mainEntity: { '@type': 'ItemList', numberOfItems: indexable.length, itemListElement: indexable.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.seoName, url: url(toolPath(p.slug)) })) } },
          breadcrumbs([['Devvy Studio', `${SITE.url}/`], ['Tools', url('/tools/')], [c.name, undefined]]),
        ],
      }),
    });
  }
  for (const p of pages) {
    out.push({ path: toolPath(p.slug), kind: p.indexable ? 'tool' : 'alias', indexable: p.indexable, html: html(<ToolPage p={p} />), head: toolHead(p) });
  }
  out.push({ path: '/404.html', kind: '404', indexable: false, html: html(<NotFound />), head: head({ title: 'Page not found | Devvy Studio', description: 'This page does not exist. Browse all Devvy Studio tools or open the app.', noindex: true }) });
  return out;
}

/** Facts the build checks (titles unique, canonicals and links exist). */
export function checks() {
  const { pages, bySlug } = allPages();
  return pages.map((p) => ({ slug: p.slug, title: p.title, description: p.description, canonical: p.canonical, indexable: p.indexable, canonicalExists: bySlug.get(p.canonical)?.indexable ?? false }));
}

/** /llms.txt (https://llmstxt.org) and /llms-full.txt. */
export function llmsTexts(): { short: string; full: string } {
  const { pages } = allPages();
  const u = (p: string) => url(p);
  const short = [
    `# ${SITE.name}`,
    '',
    `> ${SITE.name} is a free, open-source (AGPL v3) toolkit of ${TOOLS.total} developer and document tools: JSON, regex, PDF, spreadsheets, images, audio and video, an API client and no-code workflows. It runs in the browser (${SITE.appUrl}), as a desktop app for Windows, macOS and Linux, and as a VS Code extension. Files stay on the user's device: browser tools never upload them, and heavy tools (OCR, media, Office to PDF) run on the user's own machine. Plans: Free (every tool, unlimited, free for life, no account), Pro for power users ($5/month: early access, priority support, automation), Enterprise for companies (custom tools, SSO, self-hosting).`,
    '',
    'Every tool has a page at /tools/<slug>/ with how-to steps and an example, and opens in the app at ' + `${SITE.appUrl}/?tool=<slug>.`,
    '',
    '## Key pages',
    '',
    `- [Home](${SITE.url}/): what Devvy Studio is, features, pricing, download and FAQ`,
    `- [All tools](${u('/tools/')}): every tool by category, with a guide page for each`,
    `- [Pricing](${SITE.url}/#pricing): Free, Pro and Enterprise`,
    `- [Download](${SITE.url}/#download): desktop app (Windows, macOS, Linux) and VS Code extension`,
    `- [Web app](${SITE.appUrl}/): open any tool in the browser, no signup`,
    `- [Privacy](${u('/privacy.html')}): what is and is not collected`,
    `- [Terms](${u('/terms.html')})`,
    `- [Source code on GitHub](${SITE.github}): AGPL v3, issues and tool documentation (docs/tools/)`,
    '',
    '## Tools by category',
    '',
    ...TOOLS.categories.map((c) => `- [${categoryTools(c.id)}](${u(categoryPath(c.id))}): ${c.count} ${c.count === 1 ? 'tool' : 'tools'}`),
    '',
    '## Optional',
    '',
    `- [Full tool list](${u('/llms-full.txt')}): every tool with its category, one-line description, page and app link`,
    '',
  ].join('\n');
  const lines = [
    `# ${SITE.name}: full tool list`,
    '',
    `> ${TOOLS.total} free, open-source developer and document tools (${pages.filter((p) => p.indexable).length} listed here; the rest are alternative names). Runs in the browser, as a desktop app and as a VS Code extension; files stay on the user's device. Each entry: name, one-line description, its page on ${SITE.url.replace(/^https?:\/\//, '')} and a link that opens it in the web app. Generated ${TOOLS.generated}.`,
    '',
  ];
  for (const c of TOOLS.categories) {
    const list = pages.filter((p) => p.indexable && p.t.category === c.id);
    if (!list.length) continue;
    lines.push(`## ${c.name}`, '', `Category page: ${u(categoryPath(c.id))}`, '');
    for (const p of list) {
      const where = p.t.needsBackend ? (p.t.desktopOnly ? ' [desktop app and VS Code only]' : ' [heavy tool: runs on the user\'s machine, desktop app or VS Code]') : '';
      lines.push(`- ${p.seoName}${where}: ${p.description} Page: ${u(toolPath(p.slug))} App: ${appLink(p.slug)}`);
    }
    lines.push('');
  }
  return { short, full: lines.join('\n') };
}
