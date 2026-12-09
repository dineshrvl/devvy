/**
 * devvy-tool.json, manifest version 2: one file that describes a standalone tool, its frontend and
 * its backend, in any language. Read by the Devvy app (Tool Builder > Add a tool), the devvy-tool CLI
 * and CI. Zero dependencies, plain ES module, so it runs in browsers, Node 18+ and a copied CLI.
 *
 * The JSON Schema is ../schema/devvy-tool-v2.schema.json (published as
 * https://thedevvy.com/schemas/devvy-tool-v2.json). This validator checks the same rules and a few
 * the schema cannot (paths stay inside the tool folder, a remote URL's host is in `hosts`, files the
 * manifest names exist). The studio keeps a byte-identical copy at
 * studio/src/usertools/pkg/manifest.mjs; a test fails when they differ.
 *
 * Version 1 files ({"format": "devvy-tool", "version": 1, "kind": "script" | "http" | "webapp"}) are
 * the Tool Builder's export format and are still read by the app; a version 2 file says
 * "manifestVersion": 2 and uses "version" for the tool's own semver.
 */

export const MANIFEST_VERSION = 2;
export const MANIFEST_FILE = 'devvy-tool.json';
export const SCHEMA_URL_V2 = 'https://thedevvy.com/schemas/devvy-tool-v2.json';

export const CATEGORIES = ['developer', 'data', 'text', 'security', 'images', 'pdf', 'media', 'files', 'design', 'utilities', 'business', 'social', 'api', 'devops', 'office', 'my-tools'];
export const FRONTENDS = ['form', 'webapp', 'view'];
export const BACKENDS = ['none', 'command', 'http', 'container'];
export const INPUT_KINDS = ['text', 'code', 'file'];
export const OPTION_KINDS = ['text', 'number', 'range', 'select', 'toggle', 'color', 'date'];
export const OUTPUT_KINDS = ['text', 'code', 'json', 'table', 'html', 'kv', 'file'];
export const RUNTIMES = ['python', 'node', 'java', 'go', 'dotnet', 'deno', 'bun', 'ruby', 'php', 'docker', 'podman', 'git'];

export const LIMITS = {
  timeoutSeconds: { min: 1, max: 600, default: 60 },
  startTimeoutSeconds: { min: 1, max: 300, default: 30 },
  memoryMB: { min: 32, max: 16384, default: 2048 },
  bundleBytes: 2_000_000,
};

const SLUG = /^[a-z0-9][a-z0-9-]{1,47}$/;
const FIELD_ID = /^[A-Za-z][\w-]{0,39}$/;
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;
const ICON = /^[A-Za-z0-9]{1,40}$/;
const LANG = /^[a-z0-9+#-]{1,24}$/i;
const ENV_NAME = /^[A-Z_][A-Z0-9_]{0,63}$/;
const VAR_NAME = /^[\w.-]{1,80}$/;
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,100}$/;
const HOST = /^(?=.{1,253}$)(\*\.)?[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*(:\d{1,5})?$/;
const IMAGE = /^[a-z0-9][a-z0-9._\/-]*(:[\w][\w.-]{0,127})?(@sha256:[a-f0-9]{64})?$/;
const REQUIREMENT = /^([a-z]+)\s*(?:(>=|<=|==|=|>|<|\^|~)\s*(\d+(?:\.\d+){0,2}))?$/;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v, max) => typeof v === 'string' && v.length <= max;

/** Parse "java>=17" into { name, op, version } (op and version empty for a bare name), or null. */
export function parseRequirement(text) {
  const m = typeof text === 'string' ? text.trim().match(REQUIREMENT) : null;
  if (!m || !RUNTIMES.includes(m[1])) return null;
  return { name: m[1], op: m[2] ? (m[2] === '==' ? '=' : m[2]) : '', version: m[3] ?? '' };
}

/** Compare dotted numeric versions ("17.0.2" vs "17"): missing parts count as 0. */
export function compareNumeric(a, b) {
  const pa = String(a).split(/[.+_-]/).map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split(/[.+_-]/).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/** Whether an installed version meets a parsed requirement. */
export function satisfies(found, req) {
  if (!req.op) return true;
  const c = compareNumeric(found, req.version);
  const wantParts = req.version.split('.').length;
  const same = (n) => String(found).split('.').slice(0, n).join('.') === req.version.split('.').slice(0, n).join('.');
  switch (req.op) {
    case '>=': return c >= 0;
    case '>': return c > 0;
    case '<=': return c <= 0;
    case '<': return c < 0;
    case '=': return same(wantParts);
    case '^': return c >= 0 && same(1);
    case '~': return c >= 0 && same(Math.min(2, wantParts));
    default: return false;
  }
}

/** Whether a relative path stays inside the tool folder. */
export function safeRelPath(p) {
  if (typeof p !== 'string' || !p || p.length > 300) return false;
  if (p.startsWith('/') || p.startsWith('\\') || /^[A-Za-z]:/.test(p) || p.includes('\\') || p.includes('\0')) return false;
  return !p.split('/').some((part) => part === '..');
}

const normPath = (p) => p.replace(/^\.\//, '');

/** A host (with an optional port, or a leading "*." wildcard) matches a URL host. */
export function hostAllowed(urlHost, hosts) {
  const h = String(urlHost).toLowerCase();
  const bare = h.replace(/:\d+$/, '');
  return (hosts || []).some((raw) => {
    const x = String(raw).toLowerCase();
    if (x.startsWith('*.')) { const base = x.slice(2).replace(/:\d+$/, ''); return bare.endsWith(`.${base}`); }
    return x.includes(':') ? x === h : x === bare;
  });
}

/** JSON with sorted keys and no spaces: the same text for the same value, for fingerprints. */
export function stableStringify(v) {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (isObj(v)) return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}

/**
 * What a person trusts when they allow a tool to run: who publishes it and what it starts, where it
 * connects and which secrets it gets. A change to any of these asks again.
 */
export function trustMaterial(m) {
  const b = m.backend ?? { type: 'none' };
  return {
    id: m.id, owner: m.owner?.name ?? '', backend: {
      type: b.type, command: b.command, commandWindows: b.commandWindows, start: b.start, url: b.url, hosts: b.hosts,
      image: b.image, cwd: b.cwd, env: b.env,
      secrets: (b.secrets ?? []).map((s) => ({ name: s.name, variable: s.variable ?? s.name, header: s.header })),
    },
    runtimes: m.runtimes ?? [],
  };
}

/** Whether running this tool starts something on the computer or reaches a server, so it needs the person's trust. */
export const needsTrust = (m) => !!m.backend && m.backend.type !== 'none';

/** Plain lines for a trust prompt: publisher, what starts, where it connects, which secrets it gets. */
export function trustSummary(m) {
  const b = m.backend ?? { type: 'none' };
  const lines = [];
  lines.push({ label: 'Publisher', value: m.owner?.name ? `${m.owner.name}${m.owner.team ? ` (${m.owner.team})` : ''}` : 'Not given' });
  if (b.type === 'command') lines.push({ label: 'Runs this command on your computer', value: b.command.join(' '), mono: true });
  if (b.type === 'http' && b.start) lines.push({ label: 'Starts this service on your computer', value: b.start.join(' '), mono: true });
  if (b.type === 'http' && b.url) lines.push({ label: 'Sends your input to', value: b.url, mono: true });
  if (b.type === 'container') lines.push({ label: 'Runs this container image', value: b.image, mono: true });
  if (b.hosts?.length) lines.push({ label: 'May connect to', value: b.hosts.join(', '), mono: true });
  if (b.secrets?.length) lines.push({ label: 'Gets these secret variables', value: b.secrets.map((s) => s.variable ?? s.name).join(', '), mono: true });
  if (m.runtimes?.length) lines.push({ label: 'Needs', value: m.runtimes.join(', ') });
  return lines;
}

/**
 * Check a parsed devvy-tool.json (version 2). `files`, when given, is the set of paths in the tool
 * folder (relative, with "/"): then every file the manifest names must be there.
 * Returns { ok, issues: ["path: problem"], manifest } where manifest has defaults filled in.
 */
export function validateManifest(data, { files } = {}) {
  const issues = [];
  const bad = (path, why) => { issues.push(`${path}: ${why}`); };
  if (!isObj(data)) return { ok: false, issues: ['file: must be a JSON object'], manifest: null };
  const known = new Set(['$schema', '$comment', 'format', 'manifestVersion', 'id', 'name', 'version', 'description', 'category', 'icon', 'keywords',
    'owner', 'audiences', 'access', 'homepage', 'repository', 'license', 'inputs', 'options', 'outputs', 'bulk', 'frontend', 'backend', 'runtimes', 'tests']);
  for (const k of Object.keys(data)) if (!known.has(k)) bad(k, 'is not a field of devvy-tool.json version 2 (check the spelling)');
  if (data.format !== undefined && data.format !== 'devvy-tool') bad('format', 'must be "devvy-tool" when given');
  if (data.manifestVersion !== MANIFEST_VERSION) {
    if (typeof data.manifestVersion === 'number' && data.manifestVersion > MANIFEST_VERSION) bad('manifestVersion', `this file uses manifest version ${data.manifestVersion}, made for a newer Devvy`);
    else bad('manifestVersion', 'must be 2');
  }
  if (typeof data.id !== 'string' || !SLUG.test(data.id)) bad('id', 'is required: 2 to 48 lowercase letters, digits and -, starting with a letter or digit');
  if (typeof data.name !== 'string' || !data.name.trim()) bad('name', 'is required');
  else if (data.name.length > 80) bad('name', 'is longer than 80 characters');
  if (typeof data.version !== 'string' || !SEMVER.test(data.version)) bad('version', 'is required: the tool\'s version, as semver such as 1.0.0');
  if (data.description !== undefined && !str(data.description, 300)) bad('description', 'must be a string of at most 300 characters');
  if (data.category !== undefined && !CATEGORIES.includes(data.category)) bad('category', `must be one of ${CATEGORIES.join(', ')}`);
  if (data.icon !== undefined && !(typeof data.icon === 'string' && ICON.test(data.icon))) bad('icon', 'must be an icon name such as Hash or Ruler (lucide.dev)');
  if (data.keywords !== undefined && !(Array.isArray(data.keywords) && data.keywords.length <= 20 && data.keywords.every((k) => str(k, 40) && k.trim()))) bad('keywords', 'must be a list of at most 20 short words');
  for (const k of ['homepage', 'repository']) if (data[k] !== undefined && !(typeof data[k] === 'string' && /^https:\/\/\S{3,500}$/.test(data[k]))) bad(k, 'must be an https:// address');
  if (data.license !== undefined && !str(data.license, 80)) bad('license', 'must be a short string such as MIT');

  if (data.owner !== undefined) {
    const o = data.owner;
    if (!isObj(o)) bad('owner', 'must be an object: { "name": …, "team": … }');
    else {
      if (!(typeof o.name === 'string' && o.name.trim() && o.name.length <= 80)) bad('owner.name', 'is required: the person, team or company that publishes the tool');
      for (const k of ['team', 'email']) if (o[k] !== undefined && !str(o[k], 120)) bad(`owner.${k}`, 'must be a short string');
      if (o.url !== undefined && !(typeof o.url === 'string' && /^https:\/\/\S{3,500}$/.test(o.url))) bad('owner.url', 'must be an https:// address');
      for (const k of Object.keys(o)) if (!['name', 'team', 'email', 'url'].includes(k)) bad(`owner.${k}`, 'is not a field of owner');
    }
  }
  if (data.audiences !== undefined) {
    const a = data.audiences;
    if (!isObj(a)) bad('audiences', 'must be an object: { "teams": [...], "industries": [...] }');
    else for (const k of Object.keys(a)) {
      if (!['teams', 'industries'].includes(k)) bad(`audiences.${k}`, 'is not a field of audiences');
      else if (!(Array.isArray(a[k]) && a[k].length <= 30 && a[k].every((x) => str(x, 60) && x.trim()))) bad(`audiences.${k}`, 'must be a list of names');
    }
  }
  if (data.access !== undefined) {
    const a = data.access;
    if (!isObj(a)) bad('access', 'must be an object: { "roles": ["role-id"] }');
    else {
      if (a.roles !== undefined && !(Array.isArray(a.roles) && a.roles.length <= 50 && a.roles.every((r) => typeof r === 'string' && /^[\w-]{1,60}$/.test(r)))) bad('access.roles', 'must be a list of role ids');
      for (const k of Object.keys(a)) if (k !== 'roles') bad(`access.${k}`, 'is not a field of access');
    }
  }

  const ids = new Set();
  const inputs = checkList(data.inputs, 'inputs', 20, issues, (x, at) => {
    if (!INPUT_KINDS.includes(x.kind ?? 'text')) bad(`${at}.kind`, `must be one of ${INPUT_KINDS.join(', ')}`);
    for (const k of ['label', 'placeholder', 'accept', 'hint']) if (x[k] !== undefined && !str(x[k], 200)) bad(`${at}.${k}`, 'must be a short string');
    if (x.sample !== undefined && !str(x.sample, 20000)) bad(`${at}.sample`, 'must be a string');
    if (x.language !== undefined && !(typeof x.language === 'string' && LANG.test(x.language))) bad(`${at}.language`, 'must be a language name such as json');
    for (const k of ['multiple', 'required']) if (x[k] !== undefined && typeof x[k] !== 'boolean') bad(`${at}.${k}`, 'must be true or false');
    unknown(x, at, ['id', 'label', 'kind', 'language', 'placeholder', 'sample', 'accept', 'multiple', 'required', 'hint'], issues);
    return { ...x, kind: x.kind ?? 'text' };
  }, ids);
  const options = checkList(data.options, 'options', 50, issues, (x, at) => {
    const kind = x.kind ?? 'text';
    if (!OPTION_KINDS.includes(kind)) bad(`${at}.kind`, `must be one of ${OPTION_KINDS.join(', ')}`);
    if (!(typeof x.label === 'string' && x.label.length <= 60)) bad(`${at}.label`, 'is required: a short string');
    if (x.help !== undefined && !str(x.help, 300)) bad(`${at}.help`, 'must be a string');
    const d = x.default;
    if (d !== undefined) {
      if ((kind === 'number' || kind === 'range') && typeof d !== 'number') bad(`${at}.default`, 'must be a number');
      if (kind === 'toggle' && typeof d !== 'boolean') bad(`${at}.default`, 'must be true or false');
      if (['text', 'select', 'color', 'date'].includes(kind) && typeof d !== 'string') bad(`${at}.default`, 'must be a string');
    }
    for (const k of ['min', 'max', 'step']) if (x[k] !== undefined && typeof x[k] !== 'number') bad(`${at}.${k}`, 'must be a number');
    if (kind === 'range' && (typeof x.min !== 'number' || typeof x.max !== 'number')) bad(at, 'a range needs min and max');
    if (kind === 'select') {
      if (!(Array.isArray(x.choices) && x.choices.length && x.choices.length <= 200 && x.choices.every((c) => isObj(c) && typeof c.value === 'string' && (c.label === undefined || typeof c.label === 'string')))) bad(`${at}.choices`, 'a select needs choices: [{ "value": …, "label": … }]');
      else if (typeof d === 'string' && !x.choices.some((c) => c.value === d)) bad(`${at}.default`, 'must be one of the choices');
    }
    for (const k of ['secret', 'multiline']) if (x[k] !== undefined && typeof x[k] !== 'boolean') bad(`${at}.${k}`, 'must be true or false');
    unknown(x, at, ['id', 'label', 'kind', 'default', 'help', 'min', 'max', 'step', 'unit', 'choices', 'placeholder', 'multiline', 'secret'], issues);
    return { ...x, kind };
  }, ids);
  const outIds = new Set();
  const outputs = checkList(data.outputs, 'outputs', 20, issues, (x, at) => {
    if (!OUTPUT_KINDS.includes(x.kind ?? 'text')) bad(`${at}.kind`, `must be one of ${OUTPUT_KINDS.join(', ')}`);
    if (x.label !== undefined && !str(x.label, 60)) bad(`${at}.label`, 'must be a short string');
    if (x.language !== undefined && !(typeof x.language === 'string' && LANG.test(x.language))) bad(`${at}.language`, 'must be a language name such as json');
    unknown(x, at, ['id', 'label', 'kind', 'language'], issues);
    return { ...x, kind: x.kind ?? 'text' };
  }, outIds);

  let bulk;
  if (data.bulk !== undefined) {
    const b = data.bulk;
    if (!isObj(b) || typeof b.supported !== 'boolean') bad('bulk', 'must be { "supported": true, "maxItems": 1000 }');
    else {
      if (b.maxItems !== undefined && !(Number.isInteger(b.maxItems) && b.maxItems >= 1 && b.maxItems <= 10000)) bad('bulk.maxItems', 'must be a whole number from 1 to 10000');
      unknown(b, 'bulk', ['supported', 'maxItems'], issues);
      bulk = { supported: b.supported, maxItems: b.maxItems ?? 1000 };
    }
  }

  const named = [];
  let frontend;
  const f = data.frontend ?? { type: 'form' };
  if (!isObj(f) || !FRONTENDS.includes(f.type)) bad('frontend.type', `must be one of ${FRONTENDS.map((x) => `"${x}"`).join(', ')}`);
  else {
    frontend = { ...f };
    if (f.type === 'form') unknown(f, 'frontend', ['type'], issues);
    if (f.type === 'webapp') {
      if (!safeRelPath(f.entry ?? '') || !/\.html?$/i.test(f.entry ?? '')) bad('frontend.entry', 'is required: the page in the tool folder, such as frontend/index.html');
      else { frontend.entry = normPath(f.entry); named.push(['frontend.entry', frontend.entry]); }
      unknown(f, 'frontend', ['type', 'entry'], issues);
    }
    if (f.type === 'view') {
      if (!(typeof f.view === 'string' && /^[a-z0-9][a-z0-9-]{0,60}$/.test(f.view))) bad('frontend.view', 'is required: the id of a built-in Devvy tool, such as json-formatter');
      unknown(f, 'frontend', ['type', 'view'], issues);
    }
  }

  let backend;
  const b = data.backend;
  if (b === undefined) {
    if (frontend?.type !== 'view') bad('backend', 'is required: { "type": "none" | "command" | "http" | "container", … }');
    backend = { type: 'none' };
  } else if (!isObj(b) || !BACKENDS.includes(b.type)) bad('backend.type', `must be one of ${BACKENDS.map((x) => `"${x}"`).join(', ')}`);
  else backend = checkBackend(b, issues, named);

  const runtimes = [];
  if (data.runtimes !== undefined) {
    if (!Array.isArray(data.runtimes) || data.runtimes.length > 10) bad('runtimes', 'must be a list such as ["python>=3.10"]');
    else data.runtimes.forEach((r, i) => {
      if (!parseRequirement(r)) bad(`runtimes[${i}]`, `"${r}" is not a requirement such as java>=17 (known: ${RUNTIMES.join(', ')})`);
      else runtimes.push(r.replace(/\s+/g, ''));
    });
  }
  if (backend?.type === 'container' && !runtimes.some((r) => /^(docker|podman)/.test(r))) runtimes.push(backend.engine === 'podman' ? 'podman' : 'docker');
  if (data.tests !== undefined) {
    if (!safeRelPath(data.tests)) bad('tests', 'must be a path in the tool folder, such as tests/contract.json');
  }
  if (frontend?.type === 'form' && backend?.type === 'none' && !backend.script) bad('backend.script', 'a form with no backend needs a script (client-side JavaScript), or choose another backend');

  if (files) {
    for (const [at, p] of named) if (!files.has(p)) bad(at, `names ${p}, which is not in the tool folder`);
  }
  const manifest = issues.length ? null : {
    $schema: data.$schema ?? SCHEMA_URL_V2, manifestVersion: MANIFEST_VERSION,
    id: data.id, name: data.name.trim(), version: data.version, description: data.description ?? '',
    category: data.category ?? 'my-tools', icon: data.icon ?? 'Package', keywords: data.keywords ?? [],
    ...(data.owner ? { owner: data.owner } : {}), ...(data.audiences ? { audiences: data.audiences } : {}),
    ...(data.access ? { access: data.access } : {}),
    ...(data.homepage ? { homepage: data.homepage } : {}), ...(data.repository ? { repository: data.repository } : {}),
    ...(data.license ? { license: data.license } : {}),
    inputs, options, outputs, ...(bulk ? { bulk } : {}),
    frontend, backend, runtimes, tests: data.tests ? normPath(data.tests) : 'tests/contract.json',
  };
  return { ok: !issues.length, issues, manifest };
}

function unknown(x, at, allowed, issues) {
  for (const k of Object.keys(x)) if (!allowed.includes(k)) issues.push(`${at}.${k}: is not a field here`);
}

function checkList(list, at, max, issues, each, ids) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) { issues.push(`${at}: must be a list`); return []; }
  if (list.length > max) issues.push(`${at}: has more than ${max} entries`);
  const out = [];
  list.forEach((x, i) => {
    const p = `${at}[${i}]`;
    if (!isObj(x)) { issues.push(`${p}: must be an object`); return; }
    if (typeof x.id !== 'string' || !FIELD_ID.test(x.id)) { issues.push(`${p}.id: must be 1 to 40 letters, digits, - or _, starting with a letter`); return; }
    if (ids.has(x.id)) issues.push(`${p}.id: "${x.id}" is used twice`);
    ids.add(x.id);
    out.push(each(x, p));
  });
  return out;
}

function checkArgv(v, at, issues) {
  if (!Array.isArray(v) || !v.length || v.length > 50 || !v.every((a) => typeof a === 'string' && a.length <= 2000 && !a.includes('\0'))) {
    issues.push(`${at}: must be a list of strings: the program and its arguments, such as ["python3", "backend/main.py"]`);
    return false;
  }
  if (!v[0].trim()) { issues.push(`${at}[0]: must name a program`); return false; }
  if ((v[0].includes('/') || v[0].includes('\\')) && !safeRelPath(v[0].replace(/^\.\//, ''))) { issues.push(`${at}[0]: a program path must be inside the tool folder`); return false; }
  return true;
}

function checkBackend(b, issues, named) {
  const bad = (path, why) => { issues.push(`backend.${path}: ${why}`); };
  const out = { type: b.type };
  const common = ['type', 'timeoutSeconds', 'memoryMB', 'env', 'secrets'];
  const num = (k, lim) => {
    if (b[k] === undefined) return lim.default;
    if (typeof b[k] !== 'number' || b[k] < lim.min || b[k] > lim.max) { bad(k, `must be a number from ${lim.min} to ${lim.max}`); return lim.default; }
    return b[k];
  };
  if (b.type !== 'none') {
    out.timeoutSeconds = num('timeoutSeconds', LIMITS.timeoutSeconds);
    out.memoryMB = num('memoryMB', LIMITS.memoryMB);
    if (b.env !== undefined) {
      if (!isObj(b.env) || Object.keys(b.env).length > 50) bad('env', 'must be an object of NAME: "value"');
      else for (const [k, v] of Object.entries(b.env)) {
        if (!ENV_NAME.test(k)) bad(`env.${k}`, 'must be an UPPER_CASE name');
        else if (typeof v !== 'string' || v.length > 4000) bad(`env.${k}`, 'must be a string');
        else if (/^DEVVY_/.test(k)) bad(`env.${k}`, 'DEVVY_ names are set by Devvy');
      }
      out.env = b.env;
    }
    const secrets = [];
    if (b.secrets !== undefined) {
      if (!Array.isArray(b.secrets) || b.secrets.length > 20) bad('secrets', 'must be a list of { "name": "API_TOKEN", "variable": "apiToken" }');
      else b.secrets.forEach((s, i) => {
        const at = `secrets[${i}]`;
        if (!isObj(s) || typeof s.name !== 'string' || !ENV_NAME.test(s.name) || /^DEVVY_/.test(s.name)) { bad(`${at}.name`, 'must be an UPPER_CASE name (not DEVVY_…)'); return; }
        if (s.variable !== undefined && !(typeof s.variable === 'string' && VAR_NAME.test(s.variable))) bad(`${at}.variable`, 'must be the name of a Devvy variable');
        if (s.header !== undefined && !(typeof s.header === 'string' && HEADER_NAME.test(s.header))) bad(`${at}.header`, 'must be a header name such as Authorization');
        if (s.prefix !== undefined && !str(s.prefix, 40)) bad(`${at}.prefix`, 'must be a short string such as "Bearer "');
        if (s.description !== undefined && !str(s.description, 200)) bad(`${at}.description`, 'must be a short string');
        if (s.required !== undefined && typeof s.required !== 'boolean') bad(`${at}.required`, 'must be true or false');
        for (const k of Object.keys(s)) if (!['name', 'variable', 'header', 'prefix', 'description', 'required'].includes(k)) bad(`${at}.${k}`, 'is not a field of a secret');
        secrets.push({ ...s, variable: s.variable ?? s.name });
      });
    }
    out.secrets = secrets;
  }
  if (b.type === 'none') {
    if (b.script !== undefined) {
      if (!safeRelPath(b.script) || !/\.m?js$/.test(b.script)) bad('script', 'must be a .js file in the tool folder, such as backend/main.js');
      else { out.script = normPath(b.script); named.push(['backend.script', out.script]); }
    }
    for (const k of Object.keys(b)) if (!['type', 'script'].includes(k)) bad(k, 'is not a field of a "none" backend');
  }
  if (b.type === 'command') {
    if (checkArgv(b.command, 'backend.command', issues)) out.command = b.command;
    if (b.commandWindows !== undefined && checkArgv(b.commandWindows, 'backend.commandWindows', issues)) out.commandWindows = b.commandWindows;
    if (b.cwd !== undefined) { if (!safeRelPath(b.cwd)) bad('cwd', 'must be a folder inside the tool folder'); else out.cwd = normPath(b.cwd); }
    for (const k of Object.keys(b)) if (![...common, 'command', 'commandWindows', 'cwd'].includes(k)) bad(k, 'is not a field of a "command" backend');
  }
  if (b.type === 'http') {
    out.healthPath = '/health';
    if (b.healthPath !== undefined) { if (typeof b.healthPath === 'string' && /^\/[\w./-]{0,200}$/.test(b.healthPath)) out.healthPath = b.healthPath; else bad('healthPath', 'must be a path such as /health'); }
    const hosts = [];
    if (b.hosts !== undefined) {
      if (!Array.isArray(b.hosts) || b.hosts.length > 20) bad('hosts', 'must be a list of host names such as api.example.com');
      else b.hosts.forEach((h, i) => { if (typeof h === 'string' && HOST.test(h.toLowerCase())) hosts.push(h.toLowerCase()); else bad(`hosts[${i}]`, `"${h}" is not a host name`); });
    }
    if (b.start !== undefined && b.url !== undefined) bad('start', 'give "start" (a service Devvy starts on this computer) or "url" (a remote service), not both');
    else if (b.start !== undefined) {
      if (checkArgv(b.start, 'backend.start', issues)) out.start = b.start;
      if (b.startWindows !== undefined && checkArgv(b.startWindows, 'backend.startWindows', issues)) out.startWindows = b.startWindows;
      if (b.cwd !== undefined) { if (!safeRelPath(b.cwd)) bad('cwd', 'must be a folder inside the tool folder'); else out.cwd = normPath(b.cwd); }
      out.startTimeoutSeconds = num('startTimeoutSeconds', LIMITS.startTimeoutSeconds);
    } else if (b.url !== undefined) {
      let u = null;
      try { u = new URL(b.url); } catch { /* reported below */ }
      if (!u || u.username || u.password || !(u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)))) bad('url', 'must be an https:// address (or http://localhost for a service you run yourself)');
      else {
        out.url = b.url.replace(/\/+$/, '');
        if (!hostAllowed(u.host, hosts)) bad('hosts', `must list ${u.host}, the host of the url (a remote tool may only connect to the hosts it lists)`);
      }
    } else bad('start', 'is required: the command that starts your service, such as ["python3", "backend/server.py"], or give "url" for a remote one');
    if (hosts.length) out.hosts = hosts;
    for (const k of Object.keys(b)) if (![...common, 'start', 'startWindows', 'cwd', 'url', 'hosts', 'healthPath', 'startTimeoutSeconds'].includes(k)) bad(k, 'is not a field of an "http" backend');
  }
  if (b.type === 'container') {
    if (!(typeof b.image === 'string' && IMAGE.test(b.image) && b.image.length <= 300)) bad('image', 'is required: an OCI image such as ghcr.io/acme/tool:1.0');
    else out.image = b.image;
    if (!(Number.isInteger(b.port) && b.port >= 1 && b.port <= 65535)) bad('port', 'is required: the port the service listens on inside the container');
    else out.port = b.port;
    if (b.engine !== undefined && !['docker', 'podman'].includes(b.engine)) bad('engine', 'must be "docker" or "podman"');
    out.engine = b.engine ?? 'docker';
    out.healthPath = typeof b.healthPath === 'string' && /^\/[\w./-]{0,200}$/.test(b.healthPath) ? b.healthPath : '/health';
    out.startTimeoutSeconds = num('startTimeoutSeconds', { ...LIMITS.startTimeoutSeconds, default: 120 });
    for (const k of Object.keys(b)) if (![...common, 'image', 'port', 'engine', 'healthPath', 'startTimeoutSeconds'].includes(k)) bad(k, 'is not a field of a "container" backend');
  }
  return out;
}

/** Read the text of devvy-tool.json: JSON.parse plus validateManifest, with a readable error for bad JSON. */
export function parseManifestText(text, opts) {
  let data;
  try { data = JSON.parse(text); } catch (e) { return { ok: false, issues: [`file: is not valid JSON (${e.message})`], manifest: null }; }
  return validateManifest(data, opts);
}

/**
 * Check a contract reply ({ outputs } | { files } | { error }) against the manifest's outputs.
 * Returns a list of problems (empty when it conforms).
 */
export function checkReply(reply, manifest) {
  const problems = [];
  if (!isObj(reply)) return ['the reply is not a JSON object'];
  if (typeof reply.error === 'string') return [];
  if (reply.outputs === undefined && reply.files === undefined && reply.items === undefined) problems.push('the reply has none of outputs, files, items or error');
  if (reply.outputs !== undefined) {
    if (!isObj(reply.outputs)) problems.push('outputs must be an object, by output id');
    else {
      const declared = new Map((manifest.outputs ?? []).map((o) => [o.id, o]));
      for (const [k, v] of Object.entries(reply.outputs)) {
        const spec = declared.get(k);
        if (declared.size && !spec) { problems.push(`outputs.${k} is not declared in the manifest's outputs`); continue; }
        if (spec && ['text', 'code', 'html'].includes(spec.kind) && typeof v !== 'string') problems.push(`outputs.${k} must be a string (kind ${spec.kind})`);
        if (spec?.kind === 'table' && !(isObj(v) && Array.isArray(v.columns) && Array.isArray(v.rows))) problems.push(`outputs.${k} must be { columns: [...], rows: [[...]] } (kind table)`);
        if (spec?.kind === 'kv' && !(isObj(v) || Array.isArray(v))) problems.push(`outputs.${k} must be an object or a list of { label, value } (kind kv)`);
      }
    }
  }
  if (reply.files !== undefined) {
    if (!Array.isArray(reply.files)) problems.push('files must be a list');
    else reply.files.forEach((f, i) => {
      if (!isObj(f) || typeof f.name !== 'string' || !(typeof f.base64 === 'string' || typeof f.path === 'string')) problems.push(`files[${i}] must be { name, base64 } or { name, path }`);
    });
  }
  return problems;
}
