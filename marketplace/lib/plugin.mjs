/**
 * Devvy plugins: the manifest (devvy-plugin.json), the package a plugin is shipped as, the registry
 * entry that lists it in the public marketplace, and the signed index the apps read.
 *
 * A plugin is one or more tools in the devvy-tool format, version 1 (script, http or webapp; see
 * docs/guide/custom-tools.md), with a manifest that says who publishes it and what it may do.
 * Zero dependencies, plain ES module: the Devvy app, the validator authors run
 * (marketplace/validate.mjs), CI and the index build all use this one file. The app keeps a
 * byte-identical copy at studio/src/marketplace/plugin.mjs; a test fails when they differ.
 *
 * Guides: docs/guide/publish-a-plugin.md, docs/design/marketplace-security.md.
 */

export const PLUGIN_FILE = 'devvy-plugin.json';
export const MANIFEST_VERSION = 1;
export const PLUGIN_SCHEMA_URL = 'https://thedevvy.com/schemas/devvy-plugin-v1.json';
export const PACKAGE_FORMAT = 'devvy-plugin-package';
export const PACKAGE_EXT = '.devvyplugin';
export const INDEX_FORMAT = 'devvy-marketplace-index';
/** What an index signature covers: this text, then the body. Its own context, so a tool pack, catalog or licence never passes as an index. */
export const INDEX_CONTEXT = 'devvy-studio-marketplace-v1.';
/** The publisher of the plugins kept in this repository (marketplace/plugins/). Nobody else may use it. */
export const FIRST_PARTY = 'devvy';

export const LIMITS = {
  packageBytes: 512 * 1024,
  tools: 20,
  skills: 20,
  code: 200_000,
  summary: 140,
  description: 4000,
  hosts: 20,
  keywords: 12,
  skillFile: 64 * 1024,
};

/** Where a plugin's tools may be listed: the app's categories, without Workflows and My Tools. */
export const CATEGORIES = ['developer', 'data', 'text', 'api', 'devops', 'office', 'security', 'images', 'pdf', 'media', 'files', 'design', 'utilities', 'business', 'social'];
/** Licences a public plugin may have: it is copied to and served from the marketplace, so it must allow that. */
export const LICENSES = ['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'MPL-2.0', '0BSD', 'Unlicense', 'CC0-1.0', 'GPL-3.0-only', 'GPL-3.0-or-later', 'AGPL-3.0-only', 'AGPL-3.0-or-later', 'LGPL-3.0-only', 'LGPL-3.0-or-later'];
/** Publisher names nobody may register: they would read as Devvy's own, or as a part of the address. */
export const RESERVED_PUBLISHERS = ['devvy', 'thedevvy', 'devvy-studio', 'devvystudio', 'official', 'verified', 'admin', 'marketplace', 'plugins', 'packages', 'registry', 'index', 'publish'];

const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const NAME = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const TOOL_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const GITHUB_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?\/[A-Za-z0-9._-]{1,100}$/;
const HOST = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const ICON = /^[A-Z][A-Za-z0-9]{1,40}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const REL_PATH = /^(?!\/)(?!.*(^|\/)\.\.?(\/|$))[A-Za-z0-9._\/-]{1,200}$/;
const LANG = /^[a-z0-9+#-]{1,24}$/i;
const OPTION_ID = /^[\w-]{1,40}$/;
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,100}$/;
const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]', '::1'];

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const str = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const httpsUrl = (v) => { try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } };

/** Compare semver-ish versions (x.y.z; a pre-release sorts before its release). The same rule as tool packs. */
export function compareVersions(a, b) {
  const parse = (v) => { const [core, pre = ''] = String(v).split('-', 2); return { nums: core.split('.').map((n) => Number(n) || 0), pre }; };
  const pa = parse(a), pb = parse(b);
  for (let i = 0; i < 3; i++) { const d = (pa.nums[i] ?? 0) - (pb.nums[i] ?? 0); if (d) return Math.sign(d); }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre < pb.pre ? -1 : 1;
}

/** JSON with sorted keys, so the same plugin always packs to the same bytes (and the same sha256). */
export function stableStringify(value, indent) {
  const sort = (v) => Array.isArray(v) ? v.map(sort) : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v;
  return JSON.stringify(sort(value), null, indent);
}

/** "publisher/name" -> its parts, or null. */
export function parseId(id) {
  if (typeof id !== 'string') return null;
  const parts = id.split('/');
  if (parts.length !== 2 || !NAME.test(parts[0]) || !NAME.test(parts[1])) return null;
  return { publisher: parts[0], name: parts[1] };
}

/** The id an installed plugin's tool has in the app. */
export const pluginToolId = (pluginId, toolId) => `plugin-${pluginId.replace('/', '-')}-${toolId}`;
/** Where a version's package sits, under marketplace/packages/ in the repository and under /marketplace/packages/ on the site. */
export const packagePath = (pluginId, version) => `${pluginId}-${version}${PACKAGE_EXT}`;

/**
 * What a name looks like at a glance: lower case, no separators, look-alike characters folded.
 * Two ids with the same skeleton are refused as confusable (acme/json-tools, acme/jsontools, acme/js0n-tools).
 */
export function skeleton(text) {
  return String(text).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[-_.\s]/g, '').replace(/0/g, 'o').replace(/[1l|]/g, 'i').replace(/5/g, 's').replace(/rn/g, 'm').replace(/vv/g, 'w');
}

function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 2;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

/**
 * Why `id` is too close to one of `others` (ids already registered or revoked), or null.
 * Same skeleton anywhere; or the same plugin name under a publisher one edit away; or the same
 * publisher skeleton with a name one edit away from a name of six letters or more.
 */
export function confusableWith(id, others) {
  const a = parseId(id);
  if (!a) return null;
  const ap = skeleton(a.publisher), an = skeleton(a.name);
  for (const other of others) {
    if (other === id) continue;
    const b = parseId(other);
    if (!b) continue;
    const bp = skeleton(b.publisher), bn = skeleton(b.name);
    if (ap === bp && an === bn) return other;
    if (a.publisher !== b.publisher && an === bn && ap.length >= 4 && editDistance(ap, bp) <= 1) return other;
    if (a.publisher !== b.publisher && ap === bp) return other;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Tools (devvy-tool format, version 1). The same rules as the app's import (studio/src/usertools/format.ts).
// ---------------------------------------------------------------------------------------------

function webAppUrlOk(url) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.username || u.password) return false;
  if (u.protocol === 'https:') return true;
  return u.protocol === 'http:' && LOCAL_HOSTS.includes(u.hostname);
}

/** Check one tool of a plugin. Adds "path: problem" lines to `issues`. */
export function checkTool(t, at, issues) {
  const bad = (k, why) => issues.push(`${at}${k ? `.${k}` : ''}: ${why}`);
  if (!isObj(t)) { bad('', 'must be an object in the devvy-tool format'); return; }
  const known = ['kind', 'name', 'description', 'inputLanguage', 'outputLanguage', 'options', 'script', 'http', 'webapp', '$schema', 'format', 'version', '$comment'];
  for (const k of Object.keys(t)) if (!known.includes(k)) bad(k, k === 'allowNetwork' || k === 'allowSecrets' || k === 'id' ? 'is not allowed in a plugin tool (permissions come from devvy-plugin.json, the id from its tools list)' : 'is not a field of a devvy-tool');
  if (t.format !== undefined && t.format !== 'devvy-tool') bad('format', 'must be "devvy-tool" (one tool per file)');
  if (t.version !== undefined && t.version !== 1) bad('version', 'must be 1');
  if (!['script', 'http', 'webapp'].includes(t.kind)) bad('kind', 'must be "script", "http" or "webapp"');
  if (!str(t.name, 80)) bad('name', 'is required: 1 to 80 characters');
  if (t.description !== undefined && (typeof t.description !== 'string' || t.description.length > 300)) bad('description', 'must be a string of at most 300 characters');
  for (const k of ['inputLanguage', 'outputLanguage']) if (t[k] !== undefined && (typeof t[k] !== 'string' || !LANG.test(t[k]))) bad(k, 'must be a language name such as json, yaml or plaintext');
  if (t.options !== undefined) {
    if (!Array.isArray(t.options) || t.options.length > 50) bad('options', 'must be a list of at most 50 options');
    else {
      const seen = new Set();
      t.options.forEach((o, i) => {
        const p = `options[${i}]`;
        if (!isObj(o)) return bad(p, 'must be an object');
        if (typeof o.id !== 'string' || !OPTION_ID.test(o.id)) return bad(`${p}.id`, 'must be 1 to 40 letters, digits, - or _');
        if (seen.has(o.id)) bad(`${p}.id`, `"${o.id}" is used twice`);
        seen.add(o.id);
        if (o.label !== undefined && typeof o.label !== 'string') bad(`${p}.label`, 'must be a string');
        const kind = o.kind ?? 'text';
        if (!['text', 'number', 'toggle'].includes(kind)) bad(`${p}.kind`, 'must be "text", "number" or "toggle"');
        if (o.default !== undefined && !['string', 'number', 'boolean'].includes(typeof o.default)) bad(`${p}.default`, 'must be a string, number or true/false');
        if (kind === 'number' && o.default !== undefined && !Number.isFinite(Number(o.default))) bad(`${p}.default`, 'must be a number');
        if (kind === 'toggle' && o.default !== undefined && !['true', 'false'].includes(String(o.default))) bad(`${p}.default`, 'must be true or false');
      });
    }
  }
  if (t.kind === 'script') {
    if (!isObj(t.script) || typeof t.script.code !== 'string' || !t.script.code.trim()) bad('script.code', 'is required: the JavaScript, as a string');
    else if (t.script.code.length > LIMITS.code) bad('script.code', `is longer than ${LIMITS.code} characters`);
  }
  if (t.kind === 'http') {
    const h = t.http;
    if (!isObj(h)) bad('http', 'is required for an http tool: { "method": "POST", "url": "https://…" }');
    else {
      for (const k of Object.keys(h)) if (!['method', 'url', 'headers', 'body', 'timeoutSeconds', 'responsePath', 'transform'].includes(k)) bad(`http.${k}`, 'is not a field of an http tool');
      if (!HTTP_METHODS.includes(String(h.method ?? 'GET').toUpperCase())) bad('http.method', `must be one of ${HTTP_METHODS.join(', ')}`);
      if (typeof h.url !== 'string' || h.url.length > 4000 || !httpOrigin(h.url)) bad('http.url', 'must start with https://host (or http://localhost): in a plugin the host is written out, never a {{variable}}, so people can see where their input goes');
      if (h.headers !== undefined) {
        if (!Array.isArray(h.headers)) bad('http.headers', 'must be a list of { "name": …, "value": … }');
        else h.headers.forEach((x, i) => { if (!isObj(x) || typeof x.name !== 'string' || !HEADER_NAME.test(x.name) || typeof x.value !== 'string') bad(`http.headers[${i}]`, 'must be { "name": a header name, "value": a string }'); });
      }
      if (h.body !== undefined && (typeof h.body !== 'string' || h.body.length > LIMITS.code)) bad('http.body', 'must be a string (the body template)');
      const timeout = h.timeoutSeconds ?? 30;
      if (typeof timeout !== 'number' || !(timeout >= 1 && timeout <= 300)) bad('http.timeoutSeconds', 'must be a number of seconds from 1 to 300');
      if (h.responsePath !== undefined && (typeof h.responsePath !== 'string' || h.responsePath.length > 500)) bad('http.responsePath', 'must be a short string such as data.items[0]');
      if (h.transform !== undefined && (typeof h.transform !== 'string' || h.transform.length > LIMITS.code)) bad('http.transform', 'must be JavaScript, as a string');
    }
  }
  if (t.kind === 'webapp') {
    const w = t.webapp;
    if (!isObj(w)) bad('webapp', 'is required for a web app tool: { "url": "https://…" }');
    else {
      for (const k of Object.keys(w)) if (!['url', 'bridge'].includes(k)) bad(`webapp.${k}`, 'is not a field of a web app tool');
      if (typeof w.url !== 'string' || !webAppUrlOk(w.url)) bad('webapp.url', 'must be an https:// address, or http://localhost or http://127.0.0.1 for an app on this computer');
      if (w.bridge !== undefined && typeof w.bridge !== 'boolean') bad('webapp.bridge', 'must be true or false');
    }
  }
}

/**
 * The host an http tool's address names, when it is written out: { host, local }. Null when the
 * scheme or host is missing, has a {{variable}} in it, or carries a user name.
 */
export function httpOrigin(url) {
  const m = /^(https?):\/\/([^/?#\s]*)/i.exec(String(url).trim());
  if (!m || !m[2] || /[{}@\\]/.test(m[2])) return null;
  let u;
  try { u = new URL(`${m[1]}://${m[2]}/`); } catch { return null; }
  const local = LOCAL_HOSTS.includes(u.hostname);
  if (u.protocol === 'http:' && !local) return null;
  return { host: u.hostname.toLowerCase(), local };
}

/** Whether a request address is one of the declared hosts (exact names; no wildcards). */
export function hostAllowed(url, hosts) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.username || u.password) return false;
  if (LOCAL_HOSTS.includes(u.hostname)) return u.protocol === 'http:' || u.protocol === 'https:';
  return u.protocol === 'https:' && hosts.includes(u.hostname.toLowerCase());
}

// ---------------------------------------------------------------------------------------------
// Permissions
// ---------------------------------------------------------------------------------------------

/** Declared permissions in their full form (everything off unless said). */
export function normalizePermissions(p) {
  const q = isObj(p) ? p : {};
  return {
    network: Array.isArray(q.network) ? [...new Set(q.network.filter((h) => typeof h === 'string').map((h) => h.toLowerCase()))].sort() : [],
    device: q.device === true,
    secrets: q.secrets === true,
    webApp: q.webApp === true,
  };
}

const NETWORK_CALL = /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b/;
const URL_IN_CODE = /\bhttps?:\/\/([A-Za-z0-9.-]+|\[[0-9a-f:]+\])/gi;

/**
 * What a plugin's tools need, read from the tools themselves:
 * - network: every host an http tool calls, a web app loads, or a script names in an address;
 * - scriptNetwork: a script uses fetch or another network call (so `network` may not be empty);
 * - device: an address on this computer (localhost): the tool needs a program running here;
 * - webApp: a tool opens an embedded web page.
 * Secret variables cannot be read from a tool: they are declared, and given only to http tools.
 */
export function detectPermissions(tools) {
  const hosts = new Set();
  let device = false, webApp = false, scriptNetwork = false, http = false;
  const note = (o) => { if (!o) return; if (o.local) device = true; else hosts.add(o.host); };
  const scan = (code) => {
    if (typeof code !== 'string') return;
    if (NETWORK_CALL.test(code)) scriptNetwork = true;
    for (const m of code.matchAll(URL_IN_CODE)) {
      const host = m[1].toLowerCase().replace(/\.$/, '');
      if (LOCAL_HOSTS.includes(host)) { if (NETWORK_CALL.test(code)) device = true; } else if (NETWORK_CALL.test(code) && HOST.test(host)) hosts.add(host);
    }
  };
  for (const t of Object.values(tools ?? {})) {
    if (!isObj(t)) continue;
    if (t.kind === 'script') scan(t.script?.code);
    if (t.kind === 'http' && isObj(t.http)) { http = true; note(httpOrigin(t.http.url ?? '')); }
    if (t.kind === 'webapp' && isObj(t.webapp)) {
      webApp = true;
      try { const u = new URL(t.webapp.url); note({ host: u.hostname.toLowerCase(), local: LOCAL_HOSTS.includes(u.hostname) }); } catch { /* reported by checkTool */ }
    }
  }
  return { network: [...hosts].sort(), device, secrets: false, webApp, scriptNetwork, http };
}

/** Problems when what the plugin declares does not cover what its tools need. */
export function permissionIssues(declared, detected) {
  const d = normalizePermissions(declared);
  const out = [];
  for (const h of detected.network) if (!d.network.includes(h)) out.push(`permissions.network: a tool reaches ${h}, which is not declared`);
  if (detected.scriptNetwork && !d.network.length && !d.device) out.push('permissions.network: a script makes network calls, but no host is declared (a script may reach only the declared hosts)');
  if (detected.device && !d.device) out.push('permissions.device: a tool uses an address on this computer (localhost), so "device": true must be declared');
  if (detected.webApp && !d.webApp) out.push('permissions.webApp: a tool opens a web app, so "webApp": true must be declared');
  if (d.webApp && !detected.webApp) out.push('permissions.webApp: is declared, but no tool is a web app');
  if (d.secrets && !detected.http) out.push('permissions.secrets: is declared, but only http tools can use secret variables and the plugin has none');
  if (d.secrets && !d.network.length && !d.device) out.push('permissions.secrets: secret variables are only ever sent to declared hosts, and none is declared');
  return out;
}

/** Permissions that need the person's explicit agreement before install (and again when an update adds one). */
export function needsConsent(p) {
  const d = normalizePermissions(p);
  return d.device || d.secrets;
}

/** What `next` may do that `prev` may not: the reason an update asks again. */
export function addedPermissions(prev, next) {
  const a = normalizePermissions(prev), b = normalizePermissions(next);
  return {
    network: b.network.filter((h) => !a.network.includes(h)),
    device: b.device && !a.device, secrets: b.secrets && !a.secrets, webApp: b.webApp && !a.webApp,
  };
}
export const anyAdded = (d) => d.network.length > 0 || d.device || d.secrets || d.webApp;

/**
 * What a plugin can do, in plain words: the lines the app and the website show before install.
 * `level`: 'ok' (stays on the device), 'note' (leaves the device) or 'warn' (needs explicit consent).
 */
export function permissionLines(p, kinds = []) {
  const d = normalizePermissions(p);
  const lines = [];
  if (!kinds.length || kinds.includes('script')) lines.push({ level: 'ok', icon: 'ShieldCheck', text: 'Runs its scripts in a sandbox on your device', detail: 'No access to your files, the app, other tabs or your secret variables.' });
  if (d.network.length) lines.push({ level: 'note', icon: 'Globe', text: `Sends data to ${d.network.join(', ')}`, detail: 'What you type into its tools can be sent to these hosts, and to no others.' });
  else if (!d.device) lines.push({ level: 'ok', icon: 'WifiOff', text: 'No network access', detail: 'Nothing you type into its tools leaves your device.' });
  if (d.webApp) lines.push({ level: 'note', icon: 'AppWindow', text: 'Opens a web page from its publisher inside a tab', detail: 'The page is a third-party site in a locked frame: it cannot read Devvy, your files or your variables, and the tab says whose page it is.' });
  if (d.secrets) lines.push({ level: 'warn', icon: 'KeyRound', text: 'Can use your secret variables', detail: `Its HTTP tools may fill variables you marked secret (API keys, tokens) into requests to ${d.network.join(', ') || 'this computer'}.` });
  if (d.device) lines.push({ level: 'warn', icon: 'MonitorCog', text: 'Talks to a program running on this computer', detail: 'It calls an address on this computer (localhost), so it needs that program installed and running. Not available in the web app.' });
  return lines;
}

// ---------------------------------------------------------------------------------------------
// Skills (reserved: validated and listed, not installed by this version of the app)
// ---------------------------------------------------------------------------------------------

/** Read a SKILL.md (the open Agent Skills format): YAML front matter with name and description, then the instructions. */
export function parseSkillMd(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(String(text ?? ''));
  if (!m) return { issues: ['must start with YAML front matter between --- lines'] };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (kv) meta[kv[1]] = kv[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  const issues = [];
  if (!meta.name || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(meta.name)) issues.push('front matter "name" is required: lower case letters, digits and - (at most 64)');
  if (!meta.description || meta.description.length > 1024) issues.push('front matter "description" is required (at most 1024 characters)');
  if (!m[2].trim()) issues.push('has no instructions after the front matter');
  return { name: meta.name, description: meta.description, body: m[2], issues };
}

// ---------------------------------------------------------------------------------------------
// The manifest: devvy-plugin.json
// ---------------------------------------------------------------------------------------------

/**
 * Check a devvy-plugin.json. Returns every problem as "path: what is wrong"; an empty list means valid.
 * `where`: 'source' (an author's folder: tools name their files) or 'package' (packed: no file names needed).
 */
export function checkManifest(m, where = 'source') {
  const issues = [];
  const bad = (k, why) => issues.push(`${k}: ${why}`);
  if (!isObj(m)) return ['devvy-plugin.json: must be a JSON object'];
  const known = ['$schema', '$comment', 'manifestVersion', 'id', 'name', 'summary', 'description', 'version', 'publisher', 'license', 'categories', 'keywords', 'icon', 'minAppVersion', 'pricing', 'links', 'permissions', 'tools', 'skills'];
  for (const k of Object.keys(m)) if (!known.includes(k)) bad(k, 'is not a field of devvy-plugin.json (check the spelling)');
  if (m.manifestVersion !== MANIFEST_VERSION) bad('manifestVersion', `must be ${MANIFEST_VERSION}`);
  const id = parseId(m.id);
  if (!id) bad('id', 'must be "publisher/name": each part 3 to 40 lower case letters, digits or -');
  if (!str(m.name, 60)) bad('name', 'is required: 1 to 60 characters');
  if (!str(m.summary, LIMITS.summary)) bad('summary', `is required: one sentence of at most ${LIMITS.summary} characters`);
  if (m.description !== undefined && (typeof m.description !== 'string' || m.description.length > LIMITS.description)) bad('description', `must be plain text of at most ${LIMITS.description} characters`);
  if (typeof m.version !== 'string' || !SEMVER.test(m.version)) bad('version', 'must be semver, for example 1.0.0');
  if (!isObj(m.publisher)) bad('publisher', 'is required: { "name": …, "github": … }');
  else {
    for (const k of Object.keys(m.publisher)) if (!['name', 'github', 'url'].includes(k)) bad(`publisher.${k}`, 'is not a field of publisher');
    if (!str(m.publisher.name, 60)) bad('publisher.name', 'is required: 1 to 60 characters');
    if (typeof m.publisher.github !== 'string' || !GITHUB_NAME.test(m.publisher.github)) bad('publisher.github', 'is required: the GitHub user or organisation that owns the plugin\'s repository');
    else if (id && id.publisher !== FIRST_PARTY && m.publisher.github.toLowerCase() !== id.publisher) bad('publisher.github', `must be "${id.publisher}", the publisher part of the id (a plugin id starts with the GitHub owner's name)`);
    if (m.publisher.url !== undefined && !httpsUrl(m.publisher.url)) bad('publisher.url', 'must be an https:// address');
  }
  if (typeof m.license !== 'string' || !LICENSES.includes(m.license)) bad('license', `must be one of ${LICENSES.join(', ')}`);
  if (!Array.isArray(m.categories) || !m.categories.length || m.categories.length > 3 || m.categories.some((c) => !CATEGORIES.includes(c)) || new Set(m.categories).size !== m.categories.length) bad('categories', `must list 1 to 3 of ${CATEGORIES.join(', ')}`);
  if (m.keywords !== undefined && (!Array.isArray(m.keywords) || m.keywords.length > LIMITS.keywords || m.keywords.some((k) => !str(k, 30)))) bad('keywords', `must be at most ${LIMITS.keywords} short strings`);
  if (m.icon !== undefined && (typeof m.icon !== 'string' || !ICON.test(m.icon))) bad('icon', 'must be a Lucide icon name such as Package or Truck');
  if (m.minAppVersion !== undefined && (typeof m.minAppVersion !== 'string' || !SEMVER.test(m.minAppVersion))) bad('minAppVersion', 'must be semver, for example 2.0.0');
  if (!isObj(m.pricing) || typeof m.pricing.model !== 'string') bad('pricing', 'is required: { "model": "free" }');
  else if (m.pricing.model !== 'free') bad('pricing.model', 'must be "free": paid plugins are not available yet');
  else if (Object.keys(m.pricing).length > 1) bad('pricing', 'takes only "model" in this version');
  if (m.links !== undefined) {
    if (!isObj(m.links)) bad('links', 'must be an object');
    else for (const [k, v] of Object.entries(m.links)) {
      if (!['homepage', 'repository', 'issues'].includes(k)) bad(`links.${k}`, 'is not a link this version knows (homepage, repository, issues)');
      else if (!httpsUrl(v)) bad(`links.${k}`, 'must be an https:// address');
    }
  }
  if (m.permissions !== undefined) {
    const p = m.permissions;
    if (!isObj(p)) bad('permissions', 'must be an object');
    else {
      for (const k of Object.keys(p)) if (!['network', 'device', 'secrets', 'webApp'].includes(k)) bad(`permissions.${k}`, 'is not a permission this version knows (network, device, secrets, webApp)');
      if (p.network !== undefined) {
        if (!Array.isArray(p.network) || p.network.length > LIMITS.hosts) bad('permissions.network', `must be a list of at most ${LIMITS.hosts} host names`);
        else p.network.forEach((h, i) => { if (typeof h !== 'string' || !HOST.test(h)) bad(`permissions.network[${i}]`, 'must be one host name in lower case, such as api.example.com (no wildcard, scheme, port or path)'); });
      }
      for (const k of ['device', 'secrets', 'webApp']) if (p[k] !== undefined && typeof p[k] !== 'boolean') bad(`permissions.${k}`, 'must be true or false');
    }
  }
  const toolIds = new Set();
  if (!Array.isArray(m.tools) || !m.tools.length || m.tools.length > LIMITS.tools) bad('tools', `must list 1 to ${LIMITS.tools} tools`);
  else m.tools.forEach((t, i) => {
    const p = `tools[${i}]`;
    if (!isObj(t)) return bad(p, 'must be an object: { "id": …, "file": … }');
    for (const k of Object.keys(t)) if (!['id', 'file', 'code', 'category'].includes(k)) bad(`${p}.${k}`, 'is not a field of a tools entry (id, file, code, category)');
    if (typeof t.id !== 'string' || !TOOL_ID.test(t.id)) return bad(`${p}.id`, 'must be 1 to 40 lower case letters, digits or -');
    if (toolIds.has(t.id)) bad(`${p}.id`, `"${t.id}" is used twice`);
    toolIds.add(t.id);
    if (where === 'source' && (typeof t.file !== 'string' || !REL_PATH.test(t.file))) bad(`${p}.file`, 'is required: the tool\'s devvy-tool file, a path inside the plugin folder');
    if (t.file !== undefined && (typeof t.file !== 'string' || !REL_PATH.test(t.file))) bad(`${p}.file`, 'must be a path inside the plugin folder');
    if (t.code !== undefined && (typeof t.code !== 'string' || !REL_PATH.test(t.code))) bad(`${p}.code`, 'must be a path inside the plugin folder (a .js file used as the script\'s code)');
    if (t.category !== undefined && !CATEGORIES.includes(t.category)) bad(`${p}.category`, `must be one of ${CATEGORIES.join(', ')}`);
  });
  if (m.skills !== undefined) {
    if (!Array.isArray(m.skills) || m.skills.length > LIMITS.skills) bad('skills', `must be a list of at most ${LIMITS.skills} skills`);
    else {
      const seen = new Set();
      m.skills.forEach((s, i) => {
        const p = `skills[${i}]`;
        if (!isObj(s)) return bad(p, 'must be an object: { "id": …, "path": …, "tools": […] }');
        for (const k of Object.keys(s)) if (!['id', 'path', 'tools'].includes(k)) bad(`${p}.${k}`, 'is not a field of a skills entry (id, path, tools)');
        if (typeof s.id !== 'string' || !TOOL_ID.test(s.id)) return bad(`${p}.id`, 'must be 1 to 40 lower case letters, digits or -');
        if (seen.has(s.id)) bad(`${p}.id`, `"${s.id}" is used twice`);
        seen.add(s.id);
        if (where === 'source' && (typeof s.path !== 'string' || !REL_PATH.test(s.path))) bad(`${p}.path`, 'is required: the skill\'s folder inside the plugin folder (it holds SKILL.md)');
        if (!Array.isArray(s.tools) || s.tools.length > 50) bad(`${p}.tools`, 'is required: the ids of the Devvy tools the skill uses (may be empty)');
        else s.tools.forEach((ref, j) => {
          if (typeof ref !== 'string') return bad(`${p}.tools[${j}]`, 'must be a tool id');
          if (ref.startsWith('devvy:')) { if (!/^devvy:[a-z0-9][a-z0-9-]{0,79}$/.test(ref)) bad(`${p}.tools[${j}]`, 'must be devvy:<id of a built-in tool>'); }
          else if (!toolIds.has(ref)) bad(`${p}.tools[${j}]`, `"${ref}" is not a tool of this plugin (write devvy:<id> for a built-in tool)`);
        });
      });
    }
  }
  return issues;
}

// ---------------------------------------------------------------------------------------------
// The package: one JSON file, what a release ships and the marketplace serves
// ---------------------------------------------------------------------------------------------

/**
 * Pack a checked plugin into its package text. `tools`: devvy-tool objects by id; `skills`: the text
 * of each skill's SKILL.md by id. The same plugin always gives the same bytes.
 */
export function packPlugin(manifest, tools, skills = {}) {
  const m = { ...manifest };
  delete m.$schema; delete m.$comment;
  m.permissions = normalizePermissions(m.permissions);
  m.tools = manifest.tools.map((t) => ({ id: t.id, ...(t.category ? { category: t.category } : {}) }));
  if (manifest.skills?.length) m.skills = manifest.skills.map((s) => ({ id: s.id, tools: [...s.tools] }));
  else delete m.skills;
  const clean = Object.fromEntries(Object.entries(tools).map(([id, t]) => {
    const c = { ...t }; delete c.$schema; delete c.$comment; delete c.format; delete c.version;
    return [id, c];
  }));
  const body = { format: PACKAGE_FORMAT, version: 1, manifest: m, tools: clean };
  if (m.skills) body.skills = Object.fromEntries(m.skills.map((s) => [s.id, { 'SKILL.md': skills[s.id] }]));
  return stableStringify(body, 1) + '\n';
}

/**
 * Read and check a package. Returns { manifest, tools, skills, permissions, issues }; use it only
 * when `issues` is empty. `builtInIds`: the app's own tool ids, to check a skill's devvy: references
 * (left out, those are not checked).
 */
export function readPackage(text, { builtInIds } = {}) {
  const fail = (...issues) => ({ issues });
  if (typeof text !== 'string') return fail('package: is not text');
  if (text.length > LIMITS.packageBytes) return fail(`package: is larger than ${LIMITS.packageBytes / 1024} KB`);
  let data;
  try { data = JSON.parse(text); } catch { return fail('package: is not valid JSON'); }
  if (!isObj(data) || data.format !== PACKAGE_FORMAT) return fail('package: is not a Devvy plugin package');
  if (data.version !== 1) return fail('package: was made by a newer Devvy; update the app (or the validator)');
  for (const k of Object.keys(data)) if (!['format', 'version', 'manifest', 'tools', 'skills'].includes(k)) return fail(`package.${k}: is not a field of a plugin package`);
  const manifest = data.manifest;
  const issues = checkManifest(manifest, 'package');
  if (issues.length) return { issues };
  if (!isObj(data.tools)) return fail('package.tools: must be an object of tools by id');
  const ids = manifest.tools.map((t) => t.id);
  for (const id of Object.keys(data.tools)) if (!ids.includes(id)) issues.push(`package.tools.${id}: is not listed in the manifest's tools`);
  for (const id of ids) {
    if (!own(data.tools, id)) issues.push(`package.tools.${id}: is missing`);
    else checkTool(data.tools[id], `tools.${id}`, issues);
  }
  const skills = {};
  for (const s of manifest.skills ?? []) {
    const file = isObj(data.skills) && isObj(data.skills[s.id]) ? data.skills[s.id]['SKILL.md'] : undefined;
    if (typeof file !== 'string') { issues.push(`package.skills.${s.id}: has no SKILL.md`); continue; }
    if (file.length > LIMITS.skillFile) { issues.push(`package.skills.${s.id}: SKILL.md is larger than ${LIMITS.skillFile / 1024} KB`); continue; }
    const md = parseSkillMd(file);
    for (const i of md.issues) issues.push(`skills.${s.id}: SKILL.md ${i}`);
    for (const ref of s.tools) if (ref.startsWith('devvy:') && builtInIds && !builtInIds.has(ref.slice(6))) issues.push(`skills.${s.id}.tools: "${ref}" is not a built-in Devvy tool`);
    skills[s.id] = { id: s.id, name: md.name, description: md.description, tools: [...s.tools] };
  }
  if (isObj(data.skills)) for (const id of Object.keys(data.skills)) if (!(manifest.skills ?? []).some((s) => s.id === id)) issues.push(`package.skills.${id}: is not listed in the manifest's skills`);
  if (issues.length) return { issues };
  const detected = detectPermissions(data.tools);
  issues.push(...permissionIssues(manifest.permissions, detected));
  return { manifest, tools: data.tools, skills: Object.values(skills), permissions: normalizePermissions(manifest.permissions), detected, issues };
}

/** What the marketplace lists about a plugin: its manifest without file names, plus each tool's and skill's name. */
export function listingOf(pkg) {
  const m = pkg.manifest;
  return {
    id: m.id, name: m.name, summary: m.summary, description: m.description ?? '', version: m.version,
    publisher: { name: m.publisher.name, github: m.publisher.github, ...(m.publisher.url ? { url: m.publisher.url } : {}) },
    license: m.license, categories: [...m.categories], keywords: [...(m.keywords ?? [])], icon: m.icon ?? 'Package',
    ...(m.minAppVersion ? { minAppVersion: m.minAppVersion } : {}),
    pricing: { model: m.pricing.model }, links: { ...(m.links ?? {}) }, permissions: pkg.permissions,
    tools: m.tools.map((t) => ({ id: t.id, name: pkg.tools[t.id].name, kind: pkg.tools[t.id].kind, description: pkg.tools[t.id].description ?? '' })),
    skills: pkg.skills,
  };
}

// ---------------------------------------------------------------------------------------------
// The registry entry: marketplace/registry/<publisher>/<name>.json
// ---------------------------------------------------------------------------------------------

/**
 * Check a registry entry by itself (its packages are checked by the index build). `relPath` is its
 * place under marketplace/registry/, for example "acme/json-extras.json".
 */
export function checkRegistryEntry(e, relPath) {
  const issues = [];
  const bad = (k, why) => issues.push(`${relPath}: ${k}: ${why}`);
  if (!isObj(e)) return [`${relPath}: must be a JSON object`];
  for (const k of Object.keys(e)) if (!['$comment', 'id', 'repo', 'path', 'versions'].includes(k)) bad(k, 'is not a field of a registry entry (id, repo or path, versions)');
  const id = parseId(e.id);
  if (!id) { bad('id', 'must be "publisher/name"'); return issues; }
  if (relPath !== `${e.id}.json`) bad('id', `the file must be registry/${e.id}.json`);
  const firstParty = id.publisher === FIRST_PARTY;
  if (!firstParty && RESERVED_PUBLISHERS.includes(id.publisher)) bad('id', `"${id.publisher}" is a reserved publisher name`);
  if (firstParty) {
    if (e.repo !== undefined) bad('repo', 'a first-party plugin has "path", not "repo"');
    if (e.path !== `marketplace/plugins/${e.id}`) bad('path', `must be "marketplace/plugins/${e.id}"`);
  } else {
    if (e.path !== undefined) bad('path', `only "${FIRST_PARTY}/…" plugins are kept in this repository; give "repo"`);
    if (typeof e.repo !== 'string' || !REPO.test(e.repo)) bad('repo', 'is required: "owner/repository" on GitHub');
    else if (e.repo.split('/')[0].toLowerCase() !== id.publisher) bad('repo', `must belong to "${id.publisher}", the publisher part of the id`);
  }
  if (!Array.isArray(e.versions) || !e.versions.length || e.versions.length > 200) { bad('versions', 'must list at least one version'); return issues; }
  const seen = new Set();
  e.versions.forEach((v, i) => {
    const p = `versions[${i}]`;
    if (!isObj(v)) return bad(p, 'must be an object');
    for (const k of Object.keys(v)) if (!['version', 'released', 'url', 'sha256', 'size', 'yanked'].includes(k)) bad(`${p}.${k}`, 'is not a field of a version (version, released, url, sha256, size, yanked)');
    if (typeof v.version !== 'string' || !SEMVER.test(v.version)) return bad(`${p}.version`, 'must be semver');
    if (seen.has(v.version)) bad(`${p}.version`, `${v.version} is listed twice`);
    seen.add(v.version);
    if (i > 0 && typeof e.versions[i - 1]?.version === 'string' && compareVersions(v.version, e.versions[i - 1].version) <= 0) bad(`${p}.version`, 'versions must be listed oldest first, each newer than the one before');
    if (typeof v.released !== 'string' || !DATE.test(v.released)) bad(`${p}.released`, 'must be a date, YYYY-MM-DD');
    if (typeof v.sha256 !== 'string' || !SHA256.test(v.sha256)) bad(`${p}.sha256`, 'must be the package\'s SHA-256, 64 lower case hex digits');
    if (!Number.isInteger(v.size) || v.size < 1 || v.size > LIMITS.packageBytes) bad(`${p}.size`, `must be the package's size in bytes, at most ${LIMITS.packageBytes}`);
    if (v.yanked !== undefined && !str(v.yanked, 200)) bad(`${p}.yanked`, 'must say why the version was withdrawn (at most 200 characters)');
    if (firstParty) { if (v.url !== undefined) bad(`${p}.url`, 'a first-party version has no url'); }
    else if (typeof v.url !== 'string' || typeof e.repo !== 'string' || !releaseAssetOf(v.url, e.repo)) bad(`${p}.url`, `must be a release asset of the plugin's own repository: https://github.com/${e.repo ?? 'owner/repo'}/releases/download/<tag>/<file>`);
  });
  return issues;
}

/** Whether `url` is a release asset of the GitHub repository `repo` ("owner/name"). */
export function releaseAssetOf(url, repo) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:' || u.hostname !== 'github.com' || u.username || u.password || u.search || u.hash || u.port) return false;
  const parts = u.pathname.split('/');
  // /owner/repo/releases/download/<tag>/<file>
  return parts.length === 7 && `${parts[1]}/${parts[2]}`.toLowerCase() === repo.toLowerCase() && parts[3] === 'releases' && parts[4] === 'download' && !!parts[5] && !!parts[6] && !u.pathname.includes('..');
}

/** The newest version of an entry that is not withdrawn, or undefined. */
export const latestVersion = (entry) => [...entry.versions].reverse().find((v) => !v.yanked);

// ---------------------------------------------------------------------------------------------
// The index the apps read (after its signature is checked)
// ---------------------------------------------------------------------------------------------

/**
 * Check a verified index body's shape and keep only known fields with sane values. Throws an Error
 * with a readable message. Nothing else from the body reaches the app.
 */
export function readIndexBody(b) {
  const fail = (why) => { throw new Error(`The marketplace list is not valid: ${why}.`); };
  if (!isObj(b) || b.typ !== 'marketplace-index') fail('it is not a marketplace list');
  if (!Number.isInteger(b.serial) || b.serial < 1) fail('it has no serial number');
  if (typeof b.issued !== 'string' || Number.isNaN(Date.parse(b.issued))) fail('it has no date');
  if (!Array.isArray(b.plugins) || b.plugins.length > 5000) fail('it has no plugin list');
  const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const link = (v) => (typeof v === 'string' && httpsUrl(v) ? v : undefined);
  const seen = new Set();
  const plugins = b.plugins.map((p) => {
    if (!isObj(p) || !parseId(p.id)) fail('a plugin has a bad id');
    if (seen.has(p.id)) fail(`${p.id} is listed twice`);
    seen.add(p.id);
    if (typeof p.version !== 'string' || !SEMVER.test(p.version)) fail(`${p.id} has a bad version`);
    if (!isObj(p.package) || typeof p.package.sha256 !== 'string' || !SHA256.test(p.package.sha256) || typeof p.package.url !== 'string' || !Number.isInteger(p.package.size) || p.package.size > LIMITS.packageBytes) fail(`${p.id} has no package`);
    if (!isObj(p.publisher) || !isObj(p.pricing) || typeof p.pricing.model !== 'string') fail(`${p.id} is incomplete`);
    if (!Array.isArray(p.tools) || !p.tools.length) fail(`${p.id} has no tools`);
    const stats = isObj(p.stats) ? { ...(Number.isFinite(p.stats.stars) ? { stars: Math.max(0, Math.floor(p.stats.stars)) } : {}), ...(Number.isFinite(p.stats.downloads) ? { downloads: Math.max(0, Math.floor(p.stats.downloads)) } : {}) } : undefined;
    return {
      id: p.id, name: text(p.name, 60) || p.id, summary: text(p.summary, LIMITS.summary), description: text(p.description, LIMITS.description),
      version: p.version, released: DATE.test(p.released ?? '') ? p.released : '',
      publisher: { name: text(p.publisher.name, 60), github: text(p.publisher.github, 40), ...(link(p.publisher.url) ? { url: link(p.publisher.url) } : {}) },
      license: text(p.license, 40), categories: (Array.isArray(p.categories) ? p.categories : []).filter((c) => CATEGORIES.includes(c)).slice(0, 3),
      keywords: (Array.isArray(p.keywords) ? p.keywords : []).filter((k) => typeof k === 'string').slice(0, LIMITS.keywords).map((k) => k.slice(0, 30)),
      icon: typeof p.icon === 'string' && ICON.test(p.icon) ? p.icon : 'Package',
      ...(typeof p.minAppVersion === 'string' && SEMVER.test(p.minAppVersion) ? { minAppVersion: p.minAppVersion } : {}),
      pricing: { model: p.pricing.model.slice(0, 20) },
      links: Object.fromEntries(['homepage', 'repository', 'issues'].map((k) => [k, link(p.links?.[k])]).filter(([, v]) => v)),
      permissions: normalizePermissions(p.permissions),
      tools: p.tools.filter((t) => isObj(t) && typeof t.id === 'string' && TOOL_ID.test(t.id)).map((t) => ({ id: t.id, name: text(t.name, 80) || t.id, kind: ['script', 'http', 'webapp'].includes(t.kind) ? t.kind : 'script', description: text(t.description, 300) })),
      skills: (Array.isArray(p.skills) ? p.skills : []).filter((s) => isObj(s) && typeof s.id === 'string' && TOOL_ID.test(s.id)).map((s) => ({ id: s.id, name: text(s.name, 64) || s.id, description: text(s.description, 1024), tools: (Array.isArray(s.tools) ? s.tools : []).filter((x) => typeof x === 'string').slice(0, 50) })),
      package: { url: p.package.url, sha256: p.package.sha256, size: p.package.size },
      versions: (Array.isArray(p.versions) ? p.versions : []).filter((v) => typeof v === 'string' && SEMVER.test(v)).slice(-200),
      firstParty: p.id.startsWith(`${FIRST_PARTY}/`),
      ...(stats && Object.keys(stats).length ? { stats } : {}),
    };
  });
  const r = isObj(b.revoked) ? b.revoked : {};
  const revoked = {
    plugins: (Array.isArray(r.plugins) ? r.plugins : []).filter((x) => isObj(x) && parseId(x.id)).map((x) => ({ id: x.id, reason: text(x.reason, 200) })),
    versions: (Array.isArray(r.versions) ? r.versions : []).filter((x) => isObj(x) && parseId(x.id) && typeof x.version === 'string' && SEMVER.test(x.version)).map((x) => ({ id: x.id, version: x.version, reason: text(x.reason, 200) })),
  };
  return { typ: 'marketplace-index', kid: String(b.kid ?? ''), serial: b.serial, issued: b.issued, name: text(b.name, 80), plugins, revoked };
}

/** Why an installed plugin may no longer run according to an index, or null: removed from the marketplace, or its version withdrawn. */
export function revocationOf(index, id, version) {
  const gone = index.revoked.plugins.find((x) => x.id === id);
  if (gone) return { kind: 'plugin', reason: gone.reason };
  const yanked = index.revoked.versions.find((x) => x.id === id && x.version === version);
  return yanked ? { kind: 'version', reason: yanked.reason } : null;
}

const HEX = '0123456789abcdef';
/** SHA-256 of text (as UTF-8) or bytes, in lower case hex. Works in browsers and Node 18+. */
export async function sha256Hex(data) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
  let out = '';
  for (const b of digest) out += HEX[b >> 4] + HEX[b & 15];
  return out;
}
