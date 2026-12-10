#!/usr/bin/env node
/**
 * The plugin makes no network calls by default. This check fails the build (`offlineCheck`, run by
 * buildPlugin) when the plugin or the app it bundles holds a hard-coded address it would call:
 *
 *  - The plugin (Kotlin sources, resources, the final plugin.xml): every address must be an identifier
 *    (FORMAT_IDS: XML namespaces, schema ids) or local (the app's private origin, this computer).
 *  - The bundled app's pages and styles (HTML, CSS): nothing loads from another host. No web fonts,
 *    no CDNs, no preconnects.
 *  - The bundled app's code: no address of a tracker, font or CDN service anywhere (BANNED_HOSTS), and
 *    no literal outside address in a place that loads or calls it (fetch, import, workers, sockets,
 *    beacons, script sources), and every chunk that names a package CDN reviewed in REVIEWED with the
 *    reason it does not load from it by default (a library default the app overrides, a runtime a
 *    person starts on purpose). The plugin's Content-Security-Policy blocks those too (AppAssets.kt).
 *
 * The app also names many sites as text (documentation links, examples, links a person can open);
 * those are not calls and are not checked here. Calls the app builds from settings (a hosted server,
 * a connection the person adds) start only from what the person enters.
 *
 * With --brand <name> --edition <id> it also checks the edition's wording: plugin.xml must not say
 * "Devvy" (the brand replaces it) unless the brand is Devvy. With --resources <the jar's resources>
 * --devvy-icons <src/main/resources> it checks the edition's icons: none of the Devvy icons (the plugin
 * icon, the tool window's, the tree's and the Tools menu's) may be in the jar, as a copy or as the mark.
 *
 *   node scripts/offline-check.mjs --app <dir> --plugin <src/main> --plugin-xml <file> [--brand X --edition id [--resources <dir> --devvy-icons <dir>]]
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/** Addresses that are names, never fetched: namespaces and format ids. */
export const FORMAT_IDS = [
  'http://www.w3.org/', 'https://www.w3.org/', 'http://json-schema.org/', 'https://json-schema.org/',
  'http://schemas.openxmlformats.org/', 'http://schemas.microsoft.com/', 'http://purl.org/', 'http://ns.adobe.com/',
  'http://xmlns.com/', 'http://www.inkscape.org/namespaces/', 'http://sodipodi.sourceforge.net/DTD/',
  'https://thedevvy.com/schemas/', 'urn:',
];
/** This computer and the app's own private origin. */
const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\]|devvy\.plugin|[a-z0-9.-]+\.(invalid|example|test|localhost))$/i;
/** Trackers, analytics, web fonts and CDNs: never in the bundled app, not even as text. */
export const BANNED_HOSTS = [
  'fonts.googleapis.com', 'fonts.gstatic.com', 'google-analytics.com', 'googletagmanager.com', 'sentry.io',
  'ingest.sentry.io', 'segment.io', 'segment.com', 'posthog.com', 'plausible.io', 'mixpanel.com', 'hotjar.com',
  'amplitude.com', 'cdn.amplitude.com', 'datadoghq.com', 'cdnjs.cloudflare.com/ajax/libs/font', 'use.typekit.net',
  'fonts.bunny.net', 'stats.wp.com', 'clarity.ms', 'doubleclick.net',
];
/** Package CDNs: a library may default to one. Each chunk that names one is reviewed in REVIEWED. */
export const CDN_HOSTS = ['cdn.jsdelivr.net', 'fastly.jsdelivr.net', 'unpkg.com', 'cdnjs.cloudflare.com', 'cdn.bootcdn.net', 'esm.sh', 'cdn.skypack.dev', 'ga.jspm.io'];
/**
 * Chunks (file name without its hashes) that name a CDN, and why that is not a call by default.
 * In the plugin the page's Content-Security-Policy blocks all of them as well, so a feature a person
 * starts reports an error instead of loading. A new chunk or host fails the check until reviewed.
 */
export const REVIEWED = {
  runner: { 'cdn.jsdelivr.net': 'Code playground: Python, Ruby and Lua runtimes, loaded only when the person runs that language.', 'esm.sh': 'Code playground: the TypeScript compiler, loaded only when the person runs TypeScript.' },
  _PlaygroundView: { 'cdn.jsdelivr.net': 'Placeholder text in the playground\'s "extra scripts/styles" fields.' },
  monaco: { 'cdn.jsdelivr.net': 'The Monaco loader\'s default; workbench/monaco.ts configures the bundled Monaco instead.' },
  reader: { 'fastly.jsdelivr.net': 'zxing-wasm\'s default; tools/utilities/_qrscan.ts points it at the bundled .wasm.' },
  'luckysheet.umd': { 'cdn.jsdelivr.net': 'Chart plugin loader; the sheet starts with plugins: [] (legacy/sheet/engine.ts).', 'unpkg.com': 'Same chart plugin list, not loaded.', 'cdn.bootcdn.net': 'Same chart plugin list, not loaded.' },
  dist: { 'cdn.jsdelivr.net': 'faker: portrait image addresses it generates as sample data (text), never loaded.' },
  en: { 'cdn.jsdelivr.net': 'faker locale data: sample portrait addresses (text), never loaded.' },
  html2pdf: { 'cdnjs.cloudflare.com': 'jsPDF "pdfobjectnewwindow" output, which the app does not use.' },
  'jspdf.es.min': { 'cdnjs.cloudflare.com': 'jsPDF "pdfobjectnewwindow" output, which the app does not use.' },
};
/** Literal addresses in call position that are examples inside documentation text. */
const EXAMPLE_HOSTS = /(^|\.)(example\.(com|org|net)|api\.example\.com)$/;
/** A chunk's name without Vite's hashes: "luckysheet.umd-DIWlv5aA.js" -> "luckysheet.umd". */
export const chunkName = (file) => file.replace(/\.(m?js)$/, '').replace(/(-[A-Za-z0-9_-]{8})+$/, '');

const CALL = /(?:fetch|importScripts|import|Worker|SharedWorker|WebSocket|EventSource|sendBeacon|compileStreaming|instantiateStreaming|\.src\s*=|\.href\s*=)\s*\(?\s*\(?\s*["'`]((?:https?|wss?):\/\/[^"'`\s]+)/g;
const ASSET = /(?:url\(\s*["']?|@import\s+(?:url\(\s*)?["']?|\b(?:src|href|srcset|content)\s*=\s*["'])\s*((?:https?:)?\/\/[^"')\s>]+)/gi;
const ANY_URL = /\b((?:https?|wss?):\/\/[^\s"'`<>()\\]+)/g;

const hostOf = (u) => { try { return new URL(u.startsWith('//') ? `https:${u}` : u).hostname; } catch { return ''; } };
export const isFormatId = (u) => FORMAT_IDS.some((p) => u.startsWith(p));
export const isLocal = (u) => LOCAL_HOST.test(hostOf(u)) || /^(https?|wss?):\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(u);
export const allowedInPlugin = (u) => isFormatId(u) || isLocal(u);

function* files(dir, test) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p, test);
    else if (test(p)) yield p;
  }
}
/** Kotlin without its comments: an address in a comment is documentation, not a call. */
export const stripKotlinComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"])\/\/.*$/gm, '$1');

export function checkPluginText(text, where) {
  const out = [];
  for (const m of text.matchAll(ANY_URL)) if (!allowedInPlugin(m[1])) out.push(`${where}: ${m[1]}`);
  return out;
}

export function checkAppAsset(text, where) {
  const out = [];
  for (const m of text.matchAll(ASSET)) {
    const u = m[1];
    if (!isFormatId(u.startsWith('//') ? `https:${u}` : u) && !isLocal(u)) out.push(`${where}: loads ${u}`);
  }
  return out;
}

export function checkAppCode(text, where, chunk = '') {
  const out = [];
  const lower = text.toLowerCase();
  for (const h of BANNED_HOSTS) if (lower.includes(h)) out.push(`${where}: names ${h} (trackers, web fonts and analytics are not allowed)`);
  for (const h of CDN_HOSTS) {
    if (lower.includes(`//${h}`) && !REVIEWED[chunk]?.[h]) out.push(`${where}: names the CDN ${h}; make sure nothing loads from it by default, then add "${chunk}" to REVIEWED with the reason`);
  }
  for (const m of text.matchAll(CALL)) {
    const u = m[1];
    const host = hostOf(u);
    if (isFormatId(u) || isLocal(u) || EXAMPLE_HOSTS.test(host) || (CDN_HOSTS.includes(host) && REVIEWED[chunk]?.[host])) continue;
    out.push(`${where}: calls ${u}`);
  }
  return out;
}

export function checkBrand(pluginXml, brand) {
  if (!brand || /^devvy\b/i.test(brand)) return [];
  const out = [];
  // Ids and class names keep their technical names; what a person reads must not say Devvy.
  const visible = pluginXml
    .replace(/<(id|vendor)\b[^>]*>[\s\S]*?<\/\1>/g, '')
    .replace(/\b(id|class|implementation|implementationClass|factoryClass|instance|serviceImplementation|factory|icon|parentId|group-id|relative-to-action|anchor|groupId|key|relativeToAction|instanceClass|provider|bundle|interface|ref)="[^"]*"/g, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  for (const m of visible.matchAll(/[^\n]*\bDevvy\b[^\n]*/g)) out.push(`plugin.xml still says Devvy: ${m[0].trim()}`);
  return out;
}

/** The Devvy "d/" mark's strokes, as the Devvy icons draw it (src/main/resources/icons, META-INF/pluginIcon.svg). */
export const DEVVY_MARK = [/M12\.5 5v13\.5/, /M20 5l-3\.5 13\.5/, /M12\.05 5\.7v11\.6/, /M15\.5 17\.6l3\.1-11\.2/];
const squash = (s) => s.replace(/\s+/g, ' ').trim();

/**
 * An edition's jar must not show the Devvy logo: `icons` are the SVGs that go in the jar ({path, text}),
 * `devvy` the Devvy icons' texts. A copy of one, or an icon drawing the mark, is a problem.
 */
export function checkIcons(icons, devvy) {
  const own = new Set(devvy.map(squash));
  const out = [];
  for (const { path, text } of icons) {
    if (own.has(squash(text))) out.push(`${path}: is the Devvy icon (give jetbrains.icon / jetbrains.toolWindowIcon, or let the build use its neutral icon)`);
    else if (DEVVY_MARK.some((re) => re.test(text))) out.push(`${path}: draws the Devvy mark`);
  }
  return out;
}

function main(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const app = arg('--app'); const plugin = arg('--plugin'); const pluginXml = arg('--plugin-xml'); const brand = arg('--brand');
  const problems = [];
  let scanned = 0;
  if (plugin) {
    for (const f of files(plugin, (p) => /\.(kt|java|xml|svg|properties|json|html|js|css)$/.test(p))) {
      let text = readFileSync(f, 'utf8');
      if (f.endsWith('.kt') || f.endsWith('.java')) text = stripKotlinComments(text);
      if (f.endsWith('.xml')) text = text.replace(/<!--[\s\S]*?-->/g, '');
      problems.push(...checkPluginText(text, relative(process.cwd(), f)));
      scanned++;
    }
  }
  if (pluginXml && existsSync(pluginXml)) {
    const xml = readFileSync(pluginXml, 'utf8');
    problems.push(...checkPluginText(xml.replace(/<!--[\s\S]*?-->/g, ''), 'plugin.xml'));
    problems.push(...checkBrand(xml, brand));
    scanned++;
  }
  const resources = arg('--resources'); const devvyIcons = arg('--devvy-icons');
  if (brand && resources && devvyIcons) {
    // The plugin's own icons: icons/*.svg and META-INF/pluginIcon*.svg at the top of the jar (not the app's).
    const svgs = (dir) => [...files(dir, (p) => /^(icons|META-INF)[\\/][^\\/]+\.svg$/i.test(relative(dir, p)))];
    const devvy = svgs(devvyIcons).map((f) => readFileSync(f, 'utf8'));
    const icons = svgs(resources).map((f) => ({ path: `jar/${relative(resources, f)}`, text: readFileSync(f, 'utf8') }));
    if (!icons.length) problems.push(`${resources}: no icons (the edition build has none)`);
    problems.push(...checkIcons(icons, devvy));
    scanned += icons.length;
  }
  if (app) {
    if (!existsSync(join(app, 'index.html'))) problems.push(`${app}: no index.html (the app was not bundled)`);
    for (const f of files(app, (p) => /\.(html|css|js|mjs|webmanifest|json)$/.test(p))) {
      const text = readFileSync(f, 'utf8');
      const where = `app/${relative(app, f)}`;
      if (/\.(html|css|webmanifest)$/.test(f)) problems.push(...checkAppAsset(text, where));
      if (/\.(html|js|mjs)$/.test(f)) problems.push(...checkAppCode(text, where, chunkName(f.split(/[\\/]/).pop())));
      scanned++;
    }
  }
  if (problems.length) {
    console.error(`offline check: ${problems.length} problem${problems.length === 1 ? '' : 's'}`);
    for (const p of problems.slice(0, 200)) console.error(`  ${p}`);
    process.exit(1);
  }
  console.log(`offline check: ${scanned} files, no network addresses used at run time${brand ? `, brand "${brand}" ok` : ''}.`);
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2));
