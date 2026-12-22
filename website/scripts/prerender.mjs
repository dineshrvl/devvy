/**
 * Writes the prerendered pages into dist/ so the site works and indexes without JavaScript:
 *  - dist/index.html and dist/<page>/index.html: the hydrated pages (src/routes.ts; hydrated by src/main.tsx)
 *  - dist/sponsor/index.html, dist/tools/for/<role>/index.html: redirects for pages that moved (src/routes.ts
 *    REDIRECTS, and the pages sector pages replaced), and dist/_redirects with the same as real 301s for Cloudflare Pages
 *  - dist/teams/, dist/sectors/, a page per team, sector and other industry (studio/src/core/audiences.ts), dist/compare/
 *  - dist/tools/index.html, dist/tools/category/<id>/index.html, dist/tools/<slug>/index.html and
 *    dist/404.html: static pages with no app bundle (see docs/marketing/seo-tool-pages.md)
 *  - dist/sitemap.xml, dist/robots.txt, dist/llms.txt, dist/llms-full.txt (absolute URLs follow VITE_SITE_URL)
 * Fails the build on duplicate titles, long descriptions, missing canonicals or broken internal links.
 */
import { readFileSync, writeFileSync, rmSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const started = Date.now();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const ssr = await import(pathToFileURL(path.join(root, 'dist-ssr/entry-server.js')).href);
const { render, pageHead, routes, redirectPages, allRedirects, staticPages, checks, llmsTexts, site, STATIC_SCRIPT } = ssr;

const file = path.join(dist, 'index.html');
const template = readFileSync(file, 'utf8');
if (!template.includes('<!--app-html-->')) throw new Error('dist/index.html has no <!--app-html--> marker');

// The template's own SEO tags are placeholders for `vite dev`; each page brings its own.
const stripSeo = (h) => h
  .replace(/<title>[\s\S]*?<\/title>\s*/, '')
  .replace(/<meta name="description"[^>]*>\s*/g, '')
  .replace(/<meta (property="og:|name="twitter:)[^>]*>\s*/g, '')
  .replace(/<link rel="canonical"[^>]*>\s*/g, '');

// Preload the main text font (Inter, Latin subset) so text does not reflow when it arrives.
const assets = readdirSync(path.join(dist, 'assets'));
const inter = assets.find((f) => /^inter-latin-wght-normal-.*\.woff2$/.test(f));
const preload = inter ? `<link rel="preload" href="/assets/${inter}" as="font" type="font/woff2" crossorigin />\n    ` : '';
if (!inter) console.warn('prerender: Inter font file not found, no preload');

const withHead = (h, tags) => h.replace('</head>', `    ${preload}${tags}\n  </head>`);

// The hydrated pages: the same app bundle, each with its own head and prerendered HTML.
for (const r of routes) {
  const out = path.join(dist, r, 'index.html');
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, withHead(stripSeo(template), pageHead(r)).replace('<!--app-html-->', render(r)));
}

// Pages that moved into another page (/pricing/, /contribute/, /sponsor/; the last two to the open-source edition's site): a redirect each, not in the sitemap.
// Links to them still fail the link check below, so the site itself always links to the new place.
for (const r of redirectPages()) {
  const out = path.join(dist, r.path, 'index.html');
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, r.html);
}
// The same moves as real redirects for Cloudflare Pages (deploy/staging/Caddyfile has its own `redir` lines).
writeFileSync(path.join(dist, '_redirects'), [
  '# Pages that moved (written by scripts/prerender.mjs from src/routes.ts and studio/src/core/audiences.ts).',
  ...allRedirects().map((r) => `${r.from} ${r.to} 301`),
  '',
].join('\n'));

// Static pages: same CSS and theme script, no app bundle (it would hydrate <App /> over them).
const base = stripSeo(template)
  .replace(/<script type="module"[^>]*><\/script>\s*/g, '')
  .replace(/<link rel="modulepreload"[^>]*>\s*/g, '');
if (/<script type="module"/.test(base)) throw new Error('prerender: could not remove the app bundle from static pages');

const pages = staticPages();
const titles = new Map();
const problems = [];
for (const c of checks()) {
  if (!c.canonicalExists) problems.push(`${c.slug}: canonical ${c.canonical} has no indexable page`);
  if (c.description.length > 160) problems.push(`${c.slug}: description is ${c.description.length} characters`);
  if (c.indexable) {
    if (titles.has(c.title)) problems.push(`duplicate title "${c.title}" (${titles.get(c.title)}, ${c.slug})`);
    titles.set(c.title, c.slug);
  }
}
const paths = new Set([...routes, ...pages.map((p) => p.path)]);
for (const p of pages) {
  for (const m of p.html.matchAll(/href="(\/(?:tools|teams|industries|sectors|marketplace)\/[^"#?]*)"/g)) if (!paths.has(m[1])) problems.push(`${p.path}: link to missing page ${m[1]}`);
}
// Every moved page lands on a page that exists, and each team or industry page links to its jobs' tools.
for (const r of allRedirects()) if (!/^https:/.test(r.to) && !paths.has(r.to.split('#')[0])) problems.push(`redirect ${r.from} goes to missing page ${r.to}`);
for (const r of allRedirects()) {
  const [target, hash] = r.to.split('#');
  const p = pages.find((x) => x.path === target);
  if (hash && p && !p.html.includes(`id="${hash}"`)) problems.push(`redirect ${r.from}: ${target} has no #${hash}`);
}
// Links between the hydrated pages (and from the static pages to them) must point at a page.
for (const [from, h] of [...routes.map((r) => [r, render(r)]), ...pages.map((p) => [p.path, p.html])]) {
  for (const m of h.matchAll(/href="(\/[a-z-]*\/?(?:[a-z-]+\/)?)(?:[?#][^"]*)?"/g)) if (m[1] !== '/' && !m[1].startsWith('/tools') && !paths.has(m[1])) problems.push(`${from}: link to missing page ${m[1]}`);
}
if (problems.length) throw new Error(`prerender: ${problems.length} problem(s):\n  ${problems.slice(0, 30).join('\n  ')}`);

for (const p of pages) {
  const out = p.path.endsWith('/') ? path.join(dist, p.path, 'index.html') : path.join(dist, p.path);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, withHead(base, p.head).replace('<!--app-html-->', p.html).replace('</body>', `  ${STATIC_SCRIPT}\n  </body>`));
}

// Sitemap: indexable pages only (aliases canonicalise to their screen).
const lastmod = site.generated;
const urls = [...routes, ...pages.filter((p) => p.indexable).map((p) => p.path)];
writeFileSync(path.join(dist, 'sitemap.xml'), [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...urls.map((u) => `  <url><loc>${site.url}${u}</loc><lastmod>${lastmod}</lastmod></url>`),
  '</urlset>',
  '',
].join('\n'));

// For AI assistants (https://llmstxt.org).
const llms = llmsTexts();
writeFileSync(path.join(dist, 'llms.txt'), llms.short);
writeFileSync(path.join(dist, 'llms-full.txt'), llms.full);

writeFileSync(path.join(dist, 'robots.txt'), [
  'User-agent: *',
  'Allow: /',
  '',
  `Sitemap: ${site.url}/sitemap.xml`,
  '',
  '# For AI assistants: a summary of the site and of every tool (https://llmstxt.org)',
  `# LLMs: ${site.url}/llms.txt`,
  `# LLMs-full: ${site.url}/llms-full.txt`,
  '',
].join('\n'));

rmSync(path.join(root, 'dist-ssr'), { recursive: true, force: true });
const count = (k) => pages.filter((p) => p.kind === k).length;
console.log(`prerendered ${routes.length} pages (${routes.join(' ')}), ${count('tool')} tool pages (+${count('alias')} alias pages), ${count('category')} categories, ${count('audience')} team, sector and industry pages (+${count('hub')} hubs), ${allRedirects().length} redirects, the tools index and 404.html; sitemap with ${urls.length} URLs; llms.txt and llms-full.txt (${Date.now() - started} ms)`);
