import type { ReactElement } from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import App from './App';
import { DOWNLOADS, SITE } from './config';
import { TOOLS, TOOLS_COUNT, categoryTools } from './data/tools';
import { FAQ } from './components/Faq';
import { breadcrumbs, head } from './pages/head';
import { HASH_REDIRECT_SCRIPT, REDIRECTS, ROUTES, routeFor } from './routes';
import { APP_CATEGORY, AUDIENCES, ROLE_REDIRECTS, allPages, appLink, catName, categoryPath, docsLink, hubPath, inAudience, oldRolePath, screenTree, toolPath, url, type Audience, type Page } from './pages/model';
import { ToolPage } from './pages/ToolPage';
import { CategoryPage, NotFound, ToolsIndex } from './pages/Listing';
import { AudiencePage, SECTOR_LIST, TeamsHub } from './pages/Audience';
import { COMPARE_CHECKED, ComparePage } from './pages/Compare';
import { SECTORS, SECTORS_PATH, SECTOR_REDIRECTS, audiencePath, sectorOf, sectorPath } from './data/sectors';
import { MarketplaceIndex, PLUGINS, PluginPage, PublishPage, SECTOR_FILTER, packOf, pluginPath, pluginsOf } from './pages/Marketplace';
import { SectorPage, SectorsHub } from './pages/Sectors';
import TOOL_REDIRECTS from './data/tool-redirects.json';

import { STATIC_SCRIPT as BASE_STATIC_SCRIPT } from './pages/Layout';
import { tryScript } from './try';
import { updatesScript } from './updates';
import { waitlistScript } from './waitlist';
/** Static pages' only scripts: theme button and /tools/ filter, and the try-it window. */
export const STATIC_SCRIPT = BASE_STATIC_SCRIPT + '\n  ' + tryScript(new URL(SITE.appUrl).origin) + '\n  ' + updatesScript(SITE.updatesApi) + '\n  ' + waitlistScript(SITE.contactApi);

/** Used by scripts/prerender.mjs to write each page's HTML into dist/<path>/index.html. */
export function render(path = '/'): string {
  return renderToString(<App path={path} />);
}

/** The hydrated pages, for scripts/prerender.mjs. */
export const routes = ROUTES.map((r) => r.path);

/** Pages that moved into another page (src/routes.ts): a tiny page each that sends the visitor on. Not in the sitemap. */
export function redirectPages(): { path: string; html: string }[] {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return allRedirects().map(({ from, to }) => {
    const target = to.split('#')[0];
    return {
      path: from,
      html: [
        '<!doctype html>',
        '<html lang="en">',
        '<head>',
        '  <meta charset="utf-8" />',
        `  <title>Moved: ${esc(SITE.name)}</title>`,
        `  <link rel="canonical" href="${esc(url(target))}" />`,
        `  <meta http-equiv="refresh" content="0; url=${esc(to)}" />`,
        // Keep the visitor's own #hash (/sponsor/#supporters goes to /contribute/#supporters) and query.
        `  <script>(function(){var t=${JSON.stringify(to)},j=t.indexOf('#');location.replace(t.slice(0,j<0?t.length:j)+location.search+(location.hash||(j<0?'':t.slice(j))))})();</script>`,
        '</head>',
        `<body><p>This page has moved to <a href="${esc(to)}">${esc(url(to))}</a>.</p></body>`,
        '</html>',
        '',
      ].join('\n'),
    };
  });
}

/**
 * Every moved page: src/routes.ts REDIRECTS, the team and industry pages that are now sector pages (SECTOR_REDIRECTS),
 * the old "tools by role" pages, now team or sector pages (ROLE_REDIRECTS, sent straight to the final page), and the pages of tools that were merged into another screen or removed (data/tool-redirects.json, from scripts/tools.mjs).
 */
export const allRedirects = (): { from: string; to: string }[] => [
  ...REDIRECTS,
  ...SECTOR_REDIRECTS,
  ...(TOOL_REDIRECTS as { from: string; to: string }[]),
  ...Object.entries(ROLE_REDIRECTS).map(([fn, to]) => ({ from: oldRolePath(fn), to: SECTOR_REDIRECTS.find((r) => r.from === to)?.to ?? to })),
];

export const site = { url: SITE.url, appUrl: SITE.appUrl, generated: TOOLS.generated };

const ORG = { '@type': 'Organization', '@id': `${SITE.url}/#org`, name: SITE.name, url: `${SITE.url}/`, logo: `${SITE.url}/logo.png`, email: SITE.email, sameAs: [SITE.github, SITE.discord] };
const PRODUCT = { '@type': 'SoftwareApplication', '@id': `${SITE.url}/#app`, name: SITE.name, url: `${SITE.url}/` };

export const HOME = {
  title: 'Devvy Studio: local-first API client, tools and plugins for your sector',
  description: `A local-first desktop app: an API client with collections in Git, ${TOOLS_COUNT} built-in tools, workflows and plugins for your sector. Free, offline, no account.`,
};

/** The one offer: Devvy is always free. Enterprise has no public price, so it is not an offer here. */
const FREE_OFFER = { '@type': 'Offer', name: 'Free', price: '0', priceCurrency: 'USD', description: 'Free: every built-in tool, automation and the MCP server. No sign-up.' };

/** <head> for the home page. */
export function homeHead(): string {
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
        applicationSubCategory: 'API client and developer tools',
        operatingSystem: 'Windows, Linux, Web',
        softwareVersion: DOWNLOADS.version.replace(/^v/, ''),
        image: `${SITE.url}/og.png`,
        screenshot: `${SITE.url}/og.png`,
        downloadUrl: `${SITE.url}/download/`,
        installUrl: SITE.appUrl,
        isAccessibleForFree: true,
        license: 'https://www.gnu.org/licenses/agpl-3.0.html',
        publisher: { '@id': `${SITE.url}/#org` },
        featureList: ['API client for REST, GraphQL, gRPC, WebSocket and SSE', 'Environments, variables and OAuth 2.0', 'Pre-request and test scripts with the Postman pm API', 'Collection runner with data files and JUnit and HTML reports', 'Import from Postman, Insomnia, OpenAPI, HAR and curl', `${TOOLS_COUNT} built-in tools: JSON and data, files, PDF, Office, network and security`, 'Your own tools: scripts, HTTP services and web apps in any stack', 'Collections in Git as plain YAML files, and a command line runner for CI', 'Marketplace of free community plugins', 'Workflows and schedules', 'MCP server: AI agents use every tool', 'Local-first: offline, no account'],
        offers: [FREE_OFFER],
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
    ],
  }) + `\n    ${HASH_REDIRECT_SCRIPT}`;
}

/** <head> for any hydrated page: the home page's own, or title, description, canonical and JSON-LD per route. */
export function pageHead(path: string): string {
  const r = routeFor(path);
  if (r.id === 'home') return homeHead();
  const canonical = url(r.path);
  const crumbs = breadcrumbs([['Devvy Studio', `${SITE.url}/`], [r.name, undefined]]);
  const page = (type: string, extra: Record<string, unknown> = {}) => ({
    '@context': 'https://schema.org', '@type': type, name: r.title, description: r.description, url: canonical,
    isPartOf: { '@id': `${SITE.url}/#website` }, about: { '@id': `${SITE.url}/#app` }, ...extra,
  });
  const ld: unknown[] = [];
  if (r.id === 'faq') {
    ld.push({ '@context': 'https://schema.org', '@type': 'FAQPage', url: canonical,
      mainEntity: FAQ.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
  } else if (r.id === 'contact') {
    ld.push(page('ContactPage', { mainEntity: { ...ORG, contactPoint: { '@type': 'ContactPoint', email: SITE.email, contactType: 'sales and support' } } }));
  } else if (r.id === 'contribute') {
    ld.push(page('WebPage', { mainEntity: { ...PRODUCT, offers: [FREE_OFFER] } }));
  } else {
    ld.push(page('WebPage'));
  }
  ld.push(crumbs);
  return head({ title: r.title, description: r.description, canonical, jsonLd: ld });
}

export interface StaticPage { path: string; head: string; html: string; indexable: boolean; kind: 'tool' | 'alias' | 'category' | 'audience' | 'hub' | 'index' | 'marketplace' | '404' }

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
    operatingSystem: t.needsBackend ? 'Windows, Linux' : 'Web, Windows, Linux',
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
  const indexTitle = `${TOOLS_COUNT} free developer and document tools | Devvy Studio`;
  const indexDesc = `Browse ${TOOLS_COUNT} free tools by category: JSON, regex, PDF, spreadsheets, images, audio, video, APIs and more. Private, no signup.`;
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
    let description = `${c.count} free ${c.name} ${c.count === 1 ? 'tool' : 'tools'}${lead ? `, including ${lead}` : ''}. Private, no signup: web, desktop and VS Code.`;
    if (description.length > 158) description = `${c.count} free ${c.name} tools. Private, no signup: in your browser, the desktop app and VS Code.`;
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
  // Teams (/teams/), sectors (/sectors/) and a page for each team and industry that is not a sector (studio/src/core/audiences.ts).
  const hub = (path: string, title: string, description: string, crumb: string, el: ReactElement, list: { kind: string; id: string; name: string }[]) => out.push({
    path, kind: 'hub', indexable: true, html: html(el),
    head: head({
      title, description, canonical: url(path),
      jsonLd: [
        { '@context': 'https://schema.org', '@type': 'CollectionPage', name: title.replace(' | Devvy Studio', ''), description, url: url(path), isPartOf: { '@id': `${SITE.url}/#website` },
          mainEntity: { '@type': 'ItemList', numberOfItems: list.length, itemListElement: list.map((a, i) => ({ '@type': 'ListItem', position: i + 1, name: a.name, url: url(audiencePath(a)) })) } },
        breadcrumbs([['Devvy Studio', `${SITE.url}/`], [crumb, undefined]]),
      ],
    }),
  });
  const teams = AUDIENCES.filter((a) => a.kind === 'team');
  hub('/teams/', 'Tools for every team: engineering, marketing, HR, finance | Devvy Studio',
    'The jobs each team does every week, from offer letters to API tests, and the free Devvy tools that do them on your own computer. No signup.', 'Teams', <TeamsHub list={teams} />, teams);
  hub(SECTORS_PATH, 'Built for your sector: logistics, finance, retail, legal | Devvy Studio',
    'A page for each sector, from logistics and finance to retail, manufacturing and legal: the free tools for its jobs and the plugins made for it.', 'Sectors', <SectorsHub />, SECTOR_LIST);
  for (const a of AUDIENCES) if (!sectorOf(a)) out.push(audienceStatic(a));
  out.push({
    path: '/compare/', kind: 'hub', indexable: true, html: html(<ComparePage />),
    head: head({
      title: 'Devvy vs Postman, Insomnia and Bruno: an honest comparison | Devvy Studio', canonical: url('/compare/'),
      description: 'Price, account, Git, protocols, CLI, mocks and platforms side by side, with a source for every claim and the rows where the others are better.',
      jsonLd: [
        { '@context': 'https://schema.org', '@type': 'WebPage', name: 'Devvy, Postman, Insomnia and Bruno compared', url: url('/compare/'), isPartOf: { '@id': `${SITE.url}/#website` }, about: { '@id': `${SITE.url}/#app` } },
        breadcrumbs([['Devvy Studio', `${SITE.url}/`], ['Compare', undefined]]),
      ],
    }),
  });
  out.push(...marketplaceStatic());
  for (const p of pages) {
    out.push({ path: toolPath(p.slug), kind: p.indexable ? 'tool' : 'alias', indexable: p.indexable, html: html(<ToolPage p={p} />), head: toolHead(p) });
  }
  out.push({ path: '/404.html', kind: '404', indexable: false, html: html(<NotFound />), head: head({ title: 'Page not found | Devvy Studio', description: 'This page does not exist. Browse all Devvy Studio tools or open the app.', noindex: true }) });
  return out;
}

/** The marketplace (src/pages/Marketplace.tsx): /marketplace/, a page per plugin, and how to publish one. */
function marketplaceStatic(): StaticPage[] {
  const cut = (s: string) => (s.length <= 158 ? s : `${s.slice(0, 155).replace(/\s+\S*$/, '')}...`);
  const crumbs = (...rest: [string, string | undefined][]) => breadcrumbs([['Devvy Studio', `${SITE.url}/`], ...rest]);
  const title = 'Marketplace: free plugins for Devvy Studio';
  const description = 'Free plugins that add tools to Devvy Studio, published from their authors’ own GitHub repositories. Signed list, checked files, permissions in plain words.';
  const out: StaticPage[] = [{
    path: '/marketplace/', kind: 'marketplace', indexable: true, html: html(<MarketplaceIndex />) + SECTOR_FILTER,
    head: head({ title, description, canonical: url('/marketplace/'), jsonLd: [
      { '@context': 'https://schema.org', '@type': 'CollectionPage', name: title, description, url: url('/marketplace/'), isPartOf: { '@id': `${SITE.url}/#website` },
        mainEntity: { '@type': 'ItemList', numberOfItems: PLUGINS.length, itemListElement: PLUGINS.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.name, url: url(pluginPath(p)) })) } },
      crumbs(['Marketplace', undefined]),
    ] }),
  }, {
    path: '/marketplace/publish/', kind: 'marketplace', indexable: true, html: html(<PublishPage />),
    head: head({
      title: 'Publish a plugin to the Devvy Studio marketplace', canonical: url('/marketplace/publish/'),
      description: 'Bring your own tool to Devvy Studio: add a devvy-plugin.json to your GitHub repository, tag a release and open a pull request. No account, no fee.',
      jsonLd: [crumbs(['Marketplace', url('/marketplace/')], ['Publish a plugin', undefined])],
    }),
  }];
  for (const p of PLUGINS) {
    out.push({
      path: pluginPath(p), kind: 'marketplace', indexable: true, html: html(<PluginPage p={p} />),
      head: head({
        title: `${p.name}: free plugin for Devvy Studio`, description: cut(p.summary), canonical: url(pluginPath(p)),
        jsonLd: [
          { '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: p.name, description: p.summary, url: url(pluginPath(p)), softwareVersion: p.version, datePublished: p.released,
            applicationCategory: 'BrowserApplication', operatingSystem: 'Web, Windows, Linux', isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, license: `https://spdx.org/licenses/${p.license}.html`,
            author: { '@type': 'Organization', name: p.publisher.name, url: p.publisher.url ?? `https://github.com/${p.publisher.github}` }, ...(p.keywords.length ? { keywords: p.keywords.join(', ') } : {}),
            isPartOf: { '@type': 'SoftwareApplication', name: SITE.name, url: `${SITE.url}/` } },
          crumbs(['Marketplace', url('/marketplace/')], [p.name, undefined]),
        ],
      }),
    });
  }
  // One page per sector (src/pages/Sectors.tsx): built-in tools, the plugins that name it, its pack if announced.
  for (const sec of SECTORS) {
    const list = pluginsOf(sec);
    const title = `Devvy for ${sec.name}: private tools and plugins | Devvy Studio`;
    const description = cut(`${sec.description} Free built-in tools${list.length ? ' and community plugins' : ''} that run on your own computer. No signup.`);
    out.push({
      path: sectorPath(sec), kind: 'audience', indexable: true, html: html(<SectorPage s={sec} />),
      head: head({
        title, description, canonical: url(sectorPath(sec)),
        jsonLd: [
          { '@context': 'https://schema.org', '@type': 'CollectionPage', name: `Devvy for ${sec.name}`, description, url: url(sectorPath(sec)), isPartOf: { '@id': `${SITE.url}/#website` },
            mainEntity: { '@type': 'ItemList', numberOfItems: list.length, itemListElement: list.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.name, url: url(pluginPath(p)) })) } },
          crumbs(['Sectors', url(SECTORS_PATH)], [sec.name, undefined]),
        ],
      }),
    });
  }
  return out;
}

/** "Send offer letters" → "send offer letters", but "API tests" stays as it is. */
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** One team or industry page. */
function audienceStatic(a: Audience): StaticPage {
  const path = audiencePath(a);
  const real = a.jobs.filter((j) => !j.planned);
  const title = `Devvy for ${a.name}: private tools for ${a.audience} | Devvy Studio`;
  let description = `${a.pain} Free tools for ${a.audience} that run on your computer.`;
  if (description.length > 158) description = `Free, private tools for ${a.audience}: ${real.slice(0, 2).map((j) => lowerFirst(j.outcome)).join('; ')}. On your own computer.`;
  if (description.length > 158) description = `Free, private tools for ${a.audience}, running on your own computer: web, desktop and VS Code. No signup.`;
  const tools = screenTree((t) => inAudience(t, a)).flatMap((g) => g.tree);
  return {
    path, kind: 'audience', indexable: true, html: html(<AudiencePage a={a} />),
    head: head({
      title: title.length <= 70 ? title : `Devvy for ${a.name}: private tools | Devvy Studio`, description, canonical: url(path),
      jsonLd: [
        { '@context': 'https://schema.org', '@type': 'CollectionPage', name: `Devvy for ${a.name}`, description, url: url(path), isPartOf: { '@id': `${SITE.url}/#website` },
          about: { '@type': 'Audience', audienceType: a.audience },
          mainEntity: { '@type': 'ItemList', numberOfItems: tools.length, itemListElement: tools.map((s, i) => ({ '@type': 'ListItem', position: i + 1, name: s.screen.seoName, url: url(toolPath(s.screen.slug)) })) } },
        breadcrumbs([['Devvy Studio', `${SITE.url}/`], [a.kind === 'team' ? 'Teams' : 'Sectors', url(hubPath(a.kind))], [a.name, undefined]]),
      ],
    }),
  };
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
    `> ${SITE.name} is a local-first desktop app: not just an API client. It has an API client for REST, GraphQL, gRPC, WebSocket and SSE (environments, OAuth 2.0, pre-request and test scripts with Postman's pm API, a collection runner, import from Postman, Insomnia, OpenAPI, HAR and curl, collections kept as plain YAML files in Git, and a command line runner for CI), ${TOOLS_COUNT} built-in tools for the work around it (JSON and data, files, PDF, Office, spreadsheets, images, network and security), workflows with schedules, your own tools (any script, HTTP service or web app), and a marketplace of free community plugins. Each sector (logistics, healthcare back office, finance, retail, manufacturing, education, real estate, legal) has a page with the tools and plugins for its jobs. Tools are available to AI assistants over MCP. It runs as a desktop app for Windows and Linux (a macOS app is not offered yet), in the browser (${SITE.appUrl}) and as a VS Code extension. In the desktop app and VS Code all work happens on the user's machine; in the web app most tools run in the browser tab and the heavy ones (OCR, media, Office to PDF) use Devvy's server, which does not keep the file. Everything in it today is free, with no sign-up, and it is built on an open-source core (AGPL v3). Sector packs, deeper tools for one sector, are coming soon and are not on sale. Enterprise for companies is in early access, with no public price: talk to us.`,
    '',
    'Every tool has a page at /tools/<slug>/ with how-to steps and an example, and opens in the app at ' + `${SITE.appUrl}/?tool=<slug>.`,
    '',
    '## Key pages',
    '',
    `- [Home](${SITE.url}/): what Devvy Studio is (an API client first, then the tools, sectors, marketplace and workflows around it), with an interactive replica of the app`,
    `- [Compare](${u('/compare/')}): Devvy next to Postman, Insomnia and Bruno, with a source for every claim (read on ${COMPARE_CHECKED}) and the rows where they are better`,
    `- [Sectors](${u(SECTORS_PATH)}): one page per sector: its jobs, the free tools that do them, and community plugins`,
    `- [AI in your editor](${u('/ai/')}): AI assistants in VS Code (Copilot agent mode), Cursor, Windsurf, Antigravity, Claude Desktop and Claude Code use Devvy's tools over MCP, on the user's own computer; how to connect each and the safety model`,
    `- [Features](${u('/features/')}): workspace, workflows, spreadsheets and documents, API client, VS Code and desktop, privacy`,
    `- [All tools](${u('/tools/')}): every tool by category, with a guide page for each`,
    `- [Marketplace](${u('/marketplace/')}): free plugins that add tools, published by their authors from GitHub; [how to publish one](${u('/marketplace/publish/')})`,
    `- [Teams](${u('/teams/')}): the jobs each team does, the tools that do them, and the tools still planned`,
    `- [Contribute](${u('/contribute/')}): Devvy is free, on an open-source core; how to request a tool, report a bug, contribute code, build and share tools, improve docs and translations, sponsor the project (the Supporters wall), and Enterprise on request (talk to us)`,
    `- [Download](${u('/download/')}): desktop app (Windows, Linux; macOS coming soon), and the open-source (AGPL-3.0) VS Code extensions: Devvy Studio (Devvy.devvy, source in extension/) and Dmeter load testing (Devvy.devvy-net-perf, source in extension-net-perf/)`,
    `- [Enterprise](${u('/enterprise/')}), early access: custom tools, org tool library, SSO, self-hosting; quote request form`,
    `- [FAQ](${u('/faq/')}): always free, privacy, offline use, VS Code, Enterprise`,
    `- [Contact](${u('/contact/')}): Enterprise quotes, custom tools and support`,
    `- [Request a tool](${u('/request/')}): need a tool we don't have? Ask, and we build it free`,
    `- [Web app](${SITE.appUrl}/): open any tool in the browser, no signup`,
    `- [Privacy](${u('/privacy.html')}): what is and is not collected`,
    `- [Terms](${u('/terms.html')})`,
    `- [Source code on GitHub](${SITE.github}): AGPL v3, issues and tool documentation (docs/tools/)`,
    '',
    '## Tools by category',
    '',
    ...TOOLS.categories.map((c) => `- [${categoryTools(c.id)}](${u(categoryPath(c.id))}): ${c.count} ${c.count === 1 ? 'tool' : 'tools'}`),
    '',
    '## Tools by team',
    '',
    `- [Every team](${u('/teams/')}): the jobs each team does, and the tools that do them`,
    ...AUDIENCES.filter((a) => a.kind === 'team' && !sectorOf(a)).map((a) => `- [Devvy for ${a.name}](${u(audiencePath(a))}): ${a.pain} Jobs: ${a.jobs.filter((j) => !j.planned).map((j) => lowerFirst(j.outcome)).join('; ')}.`),
    '',
    '## Tools by sector',
    '',
    ...SECTORS.map((sec) => {
      const a = AUDIENCES.find((x) => x.kind === sec.kind && x.id === sec.id)!;
      return `- [Devvy for ${sec.name}](${u(sectorPath(sec))}): ${sec.description} Jobs: ${a.jobs.filter((j) => !j.planned).map((j) => lowerFirst(j.outcome)).join('; ')}.`;
    }),
    ...AUDIENCES.filter((a) => a.kind === 'industry' && !sectorOf(a)).map((a) => `- [Devvy for ${a.name}](${u(audiencePath(a))}): ${a.pain} Jobs: ${a.jobs.filter((j) => !j.planned).map((j) => lowerFirst(j.outcome)).join('; ')}.`),
    '',
    '## Optional',
    '',
    `- [Full tool list](${u('/llms-full.txt')}): every tool with its category, one-line description, page and app link`,
    '',
  ].join('\n');
  const lines = [
    `# ${SITE.name}: full tool list`,
    '',
    `> ${TOOLS_COUNT} free developer and document tools (${pages.filter((p) => p.indexable).length} listed here; the rest are alternative names). Runs in the browser, as a desktop app and as a VS Code extension; in the desktop app and the extension files stay on the user's device. Each entry: name, one-line description, its page on ${SITE.url.replace(/^https?:\/\//, '')} and a link that opens it in the web app. Generated ${TOOLS.generated}.`,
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
