/**
 * Company editions (docs/guide/company-edition.md): read, check and bundle editions/<id>/.
 *
 * Used by vite.config.ts (VITE_EDITION=<id> builds that edition into the app as the __EDITION__
 * constant, so no other edition's files reach the bundle), by `npm run edition:check`, and by the
 * desktop and VS Code packaging scripts. Without VITE_EDITION nothing here runs and the app is the
 * public one.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, '..', '..');
export const editionsDir = path.join(repoRoot, 'editions');
const schemaPath = (name) => path.join(repoRoot, 'website', 'public', 'schemas', name);

let validators;
function schemas() {
  if (!validators) {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    validators = {
      edition: ajv.compile(JSON.parse(fs.readFileSync(schemaPath('devvy-edition-v1.json'), 'utf8'))),
      tool: ajv.compile(JSON.parse(fs.readFileSync(schemaPath('devvy-tool-v1.json'), 'utf8'))),
    };
  }
  return validators;
}

const ajvIssues = (errors, at) => (errors ?? []).map((e) => `${at}${e.instancePath || '/'}: ${e.message}${e.params?.additionalProperty ? ` (${e.params.additionalProperty})` : ''}`);
const MIME = { '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const dataUrl = (file) => `data:${MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream'};base64,${fs.readFileSync(file).toString('base64')}`;
export const TOOL_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** studio/src/core/types.ts CATEGORIES (the schema's category enum). */
export const BUILT_IN_CATEGORIES = ['developer', 'data', 'text', 'security', 'images', 'pdf', 'media', 'files', 'design', 'utilities', 'business', 'social', 'api', 'devops', 'office', 'workflows', 'my-tools'];

/** The edition ids in editions/ (folders with an edition.json). */
export function listEditions(dir = editionsDir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && fs.existsSync(path.join(dir, d.name, 'edition.json'))).map((d) => d.name).sort();
}

/**
 * One edition tool folder as a devvy-tool JSON string. A script tool may keep its code in script.js
 * beside devvy-tool.json instead of inline; it is put inline here.
 */
export function readTool(folder) {
  const raw = JSON.parse(fs.readFileSync(path.join(folder, 'devvy-tool.json'), 'utf8'));
  const js = path.join(folder, 'script.js');
  if (raw && raw.kind === 'script' && !raw.script && fs.existsSync(js)) raw.script = { code: fs.readFileSync(js, 'utf8') };
  return raw;
}

/**
 * Read and check editions/<id>/. Returns { payload, errors }: payload is what the app gets as
 * __EDITION__ (the config, files as data URLs, tools as devvy-tool JSON); errors lists every problem.
 */
export function loadEdition(id, dir = editionsDir) {
  const errors = [];
  const root = path.join(dir, id);
  const cfgFile = path.join(root, 'edition.json');
  if (!fs.existsSync(cfgFile)) return { payload: null, errors: [`editions/${id}/edition.json: not found (editions here: ${listEditions(dir).join(', ') || 'none'})`] };
  let config;
  try { config = JSON.parse(fs.readFileSync(cfgFile, 'utf8')); } catch (e) { return { payload: null, errors: [`editions/${id}/edition.json: not valid JSON (${e.message})`] }; }
  const v = schemas();
  if (!v.edition(config)) errors.push(...ajvIssues(v.edition.errors, `editions/${id}/edition.json`));
  if (config.id !== id) errors.push(`editions/${id}/edition.json: id is "${config.id}" but the folder is "${id}"`);

  const file = (rel, what, exts) => {
    if (!rel) return undefined;
    const p = path.resolve(root, rel);
    if (!p.startsWith(root + path.sep)) { errors.push(`${what}: ${rel} is outside the edition folder`); return undefined; }
    if (!fs.existsSync(p)) { errors.push(`${what}: ${rel} not found in editions/${id}/`); return undefined; }
    if (exts && !exts.includes(path.extname(p).toLowerCase())) { errors.push(`${what}: ${rel} must be ${exts.join(' or ')}`); return undefined; }
    return p;
  };
  const logo = file(config.logo, 'logo', ['.svg', '.png']);
  const favicon = file(config.favicon ?? config.logo, 'favicon', ['.svg', '.png', '.ico']);
  const ff = config.theme?.fontFile;
  const fontFile = ff && typeof ff === 'object'
    ? Object.fromEntries(Object.entries(ff).map(([w, f]) => [w, file(f, `theme.fontFile.${w}`, ['.woff2'])]).filter(([, f]) => f))
    : file(ff, 'theme.fontFile', ['.woff2']);
  for (const [i, f] of (config.desktop?.icons ?? []).entries()) file(f, `desktop.icons[${i}]`);
  if (config.extension?.icon) file(config.extension.icon, 'extension.icon', ['.png']);
  if (config.jetbrains?.icon) file(config.jetbrains.icon, 'jetbrains.icon', ['.svg']);
  // The IDE's tool window stripe, the tool tree's toolbar and the Tools menu (13x13, one colour).
  if (config.jetbrains?.toolWindowIcon) file(config.jetbrains.toolWindowIcon, 'jetbrains.toolWindowIcon', ['.svg']);
  if (config.jetbrains?.toolWindowIconDark) file(config.jetbrains.toolWindowIconDark, 'jetbrains.toolWindowIconDark', ['.svg']);
  if (config.jetbrains?.toolWindowIconDark && !config.jetbrains?.toolWindowIcon) errors.push('jetbrains.toolWindowIconDark: give jetbrains.toolWindowIcon too (the light theme\'s icon)');

  // A category belongs to at most one group.
  const seen = new Map();
  for (const g of config.groups ?? []) for (const c of g.categories ?? []) {
    if (seen.has(c)) errors.push(`groups: category "${c}" is in both "${seen.get(c)}" and "${g.id}"`);
    seen.set(c, g.id);
  }
  // Categories: built-in ids, and the edition's own (which must not reuse a built-in id).
  const builtIn = new Set(BUILT_IN_CATEGORIES);
  const own = new Set();
  for (const c of config.categories ?? []) {
    if (builtIn.has(c.id)) errors.push(`categories: "${c.id}" is a built-in category; give your own category another id`);
    if (own.has(c.id)) errors.push(`categories: "${c.id}" is listed twice`);
    own.add(c.id);
  }
  const knownCategory = (c) => builtIn.has(c) || own.has(c);
  for (const g of config.groups ?? []) for (const c of g.categories ?? []) if (!knownCategory(c)) errors.push(`groups.${g.id}: no category "${c}" (built-in, or add it under categories)`);
  for (const [t, c] of Object.entries(config.toolCategories ?? {})) if (!knownCategory(c)) errors.push(`toolCategories.${t}: no category "${c}"`);
  for (const [t, set] of Object.entries(config.tools ?? {})) if (set.category && !knownCategory(set.category)) errors.push(`tools.${t}.category: no category "${set.category}"`);
  const groupIds = (config.groups ?? []).map((g) => g.id);
  if (new Set(groupIds).size !== groupIds.length) errors.push('groups: two groups have the same id');
  errors.push(...functionIssues(config, knownCategory));

  const tools = [];
  const toolsDir = path.join(root, 'tools');
  if (fs.existsSync(toolsDir)) {
    for (const d of fs.readdirSync(toolsDir, { withFileTypes: true }).filter((x) => x.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
      const at = `editions/${id}/tools/${d.name}`;
      if (!TOOL_ID.test(d.name)) { errors.push(`${at}: the folder name is the tool id: lower-case letters, digits and -`); continue; }
      if (!fs.existsSync(path.join(toolsDir, d.name, 'devvy-tool.json'))) { errors.push(`${at}: no devvy-tool.json`); continue; }
      let tool;
      try { tool = readTool(path.join(toolsDir, d.name)); } catch (e) { errors.push(`${at}/devvy-tool.json: not valid JSON (${e.message})`); continue; }
      if (tool.format !== 'devvy-tool') { errors.push(`${at}/devvy-tool.json: format must be "devvy-tool" (one tool per folder)`); continue; }
      if (!v.tool(tool)) { errors.push(...ajvIssues(v.tool.errors, `${at}/devvy-tool.json`)); continue; }
      tools.push({ id: d.name, json: JSON.stringify(tool) });
    }
  }
  for (const k of Object.keys(config.tools ?? {})) if (!tools.some((t) => t.id === k)) errors.push(`tools.${k}: there is no tools/${k}/ folder`);
  for (const t of tools) if ((config.hiddenTools ?? []).includes(t.id)) errors.push(`hiddenTools: "${t.id}" is one of this edition's own tools`);

  const payload = {
    config,
    logo: logo ? dataUrl(logo) : undefined,
    favicon: favicon ? dataUrl(favicon) : undefined,
    fontFile: !fontFile ? undefined : typeof fontFile === 'string' ? dataUrl(fontFile) : Object.fromEntries(Object.entries(fontFile).map(([w, f]) => [w, dataUrl(f)])),
    tools,
  };
  return { payload, errors, warnings: placeholders(config) };
}

/**
 * The business functions (edition.json `functions`, schema v1.1): a mapping, so a category or a tool
 * may be in several functions, but within one function each category is listed once, every category
 * must exist, and no tool the edition hides may be mapped. Whether each tool id exists is checked
 * against the catalogue in src/platform/editions.test.ts (it needs the app's registry).
 */
export function functionIssues(config, knownCategory) {
  const out = [];
  const fns = config.functions;
  if (fns === undefined) return out;
  if (!Array.isArray(fns) || !fns.length) return ['functions: give at least one function, or leave functions out'];
  const hidden = new Set(config.hiddenTools ?? []);
  const ids = new Set();
  for (const [i, f] of fns.entries()) {
    const at = `functions.${f?.id ?? i}`;
    if (!f || typeof f !== 'object') continue;
    if (f.id === 'more') out.push(`${at}: "more" is kept for the tools in no function; use another id`);
    if (ids.has(f.id)) out.push(`functions: two functions have the id "${f.id}"`);
    ids.add(f.id);
    const cats = Array.isArray(f.categories) ? f.categories : [];
    if (!cats.length) out.push(`${at}: has no categories`);
    const seen = new Set();
    for (const c of cats) {
      if (!c || typeof c.id !== 'string') continue;
      if (!knownCategory(c.id)) out.push(`${at}: no category "${c.id}" (built-in, or add it under categories)`);
      if (seen.has(c.id)) out.push(`${at}: category "${c.id}" is listed twice`);
      seen.add(c.id);
      if (Array.isArray(c.tools)) {
        if (!c.tools.length) out.push(`${at}.${c.id}: tools is empty (leave it out for every tool of the category)`);
        for (const t of c.tools) if (hidden.has(t)) out.push(`${at}.${c.id}: "${t}" is in hiddenTools`);
      }
    }
    for (const t of f.pinned ?? []) if (hidden.has(t)) out.push(`${at}.pinned: "${t}" is in hiddenTools`);
  }
  return out;
}

/** Values still to fill in: a value starting with TODO, or a host under example.* (edition:check lists them). */
export function placeholders(config) {
  const out = [];
  const walk = (v, at) => {
    if (typeof v === 'string') { if (/^TODO/.test(v) || /^https:\/\/[^/]*\bexample\.(internal|com|org)\b/.test(v)) out.push(`${at}: ${v}`); return; }
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (k !== '$comment') walk(x, at ? `${at}.${k}` : k);
  };
  walk({ supportUrl: config.supportUrl, catalogUrl: config.catalogUrl, companyServer: config.companyServer, catalogKey: config.catalogKey, updateUrl: config.updateUrl, updatePubkey: config.updatePubkey, home: config.home }, '');
  return out;
}

/** The edition named by VITE_EDITION, or null. Throws with every problem when it is not valid. */
export function selectedEdition(env = process.env) {
  const id = (env.VITE_EDITION ?? '').trim();
  if (!id) return null;
  const { payload, errors } = loadEdition(id);
  if (errors.length) throw new Error(`Edition "${id}" is not valid:\n  ${errors.join('\n  ')}`);
  return payload;
}

const ICONS_MODULE = 'virtual:edition-icons';
const studioDir = path.join(repoRoot, 'studio');
const iconsDir = path.join(studioDir, 'src', 'platform', 'icons');
/** The icon sets an edition can use besides lucide: the package and the name prefix of its icons. */
const ICON_SETS = { tabler: { pkg: '@tabler/icons-react', prefix: 'Icon' } };

/**
 * The code of virtual:edition-icons for a set: null for lucide, otherwise the lookup from
 * src/platform/icons/<set>.tsx over only the icons some lucide name (or alias in <set>-aliases.json)
 * maps to, so the build carries those and not the whole set.
 */
export function iconSetModule(set) {
  if (!set || set === 'lucide') return 'export default null;';
  const def = ICON_SETS[set];
  if (!def) throw new Error(`icons: no icon set "${set}"`);
  const require = createRequire(path.join(studioDir, 'package.json'));
  const all = require(def.pkg);
  const lucide = Object.keys(require('lucide-react').icons);
  const alias = JSON.parse(fs.readFileSync(path.join(iconsDir, `${set}-aliases.json`), 'utf8'));
  const wanted = new Set();
  for (const n of [...lucide, ...Object.keys(alias)]) {
    for (const k of [n, n.replace(/\d$/, '')]) {
      const name = `${def.prefix}${alias[k] ?? k}`;
      if (all[name]) wanted.add(name);
    }
  }
  const names = [...wanted].sort();
  const mod = JSON.stringify(path.join(iconsDir, `${set}.tsx`).split(path.sep).join('/'));
  return `import { makeLookup } from ${mod};\nimport { ${names.join(', ')} } from ${JSON.stringify(def.pkg)};\nexport default makeLookup({ ${names.join(', ')} });\n`;
}
const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * The Vite plugin: defines __EDITION__ (null without VITE_EDITION), serves virtual:edition-icons, and
 * puts the edition's title and favicon in index.html, so the page is branded before the app starts.
 */
export function editionPlugin(env = process.env) {
  const payload = selectedEdition(env);
  return {
    name: 'devvy-edition',
    config: () => ({ define: { __EDITION__: JSON.stringify(payload) } }),
    // virtual:edition-icons: the edition's icon set, or null, so only a build whose edition asks for
    // another set bundles it.
    resolveId: (id) => (id === ICONS_MODULE ? `\0${ICONS_MODULE}` : null),
    load(id) {
      if (id !== `\0${ICONS_MODULE}`) return null;
      return iconSetModule(payload?.config.icons);
    },
    transformIndexHtml(html) {
      if (!payload) return html;
      const { config } = payload;
      return html
        .replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(config.name)}</title>`)
        .replace(/\s*<link rel="icon"[^>]*>/g, '')
        .replace('</head>', `  <link rel="icon" href="${payload.favicon}" />\n  </head>`)
        .replace(/<html lang="en" class="dark">/, `<html lang="en"${config.theme?.defaultMode === 'light' ? '' : ' class="dark"'}>`);
    },
  };
}
