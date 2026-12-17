/**
 * API Client collections as plain files in a folder, so they live in a git repository and are
 * reviewed in pull requests like code. The format is described in docs/guide/git-collections.md.
 *
 *   devvy.yaml                    the manifest: format version, name, order, collection variables
 *   environments/<name>.yaml      one file per environment
 *   <request>.yaml                a request outside folders
 *   <folder>/_folder.yaml         a folder's name and the order of its requests (optional)
 *   <folder>/<request>.yaml       one file per request
 *
 * Written YAML is stable: keys in a fixed order, default values left out, no ids or timestamps,
 * multi-line text (bodies, scripts) as block text. Secret values are never written: secret
 * variables keep only their name (`secret: true`), auth fields only {{variable}} references, and
 * sensitive header or parameter values typed in directly are left empty (as in app storage).
 *
 * Pure: no DOM, no file system. The app (rest-folder.ts) and the CLI (src/cli) read and write the
 * files and hand them here as a map of relative path (with /) to text.
 */
import { dump as yamlDump, load as yamlLoad, CORE_SCHEMA } from 'js-yaml';
import {
  defaultAuthMeta, defaultOptions, defaultState, emptyRow, extractRules, splitSecrets,
  type AuthMeta, type BodyType, type ExtractRule, type Options, type RequestState, type Row, type Secrets, type TestRow,
} from './rest-model';
import { authRefsOf, isSecretVarName, type Folder, type LocalCollection, type SavedRequest } from './rest-io';

export const FORMAT_VERSION = 1;
export const MANIFEST = 'devvy.yaml';
export const FOLDER_FILE = '_folder.yaml';
export const ENV_DIR = 'environments';

/** A variable as kept in the files. A secret one has no value there. */
export interface FileVar { key: string; value: string; secret?: boolean }
export interface FileEnvironment { name: string; vars: FileVar[] }
/** Everything a collection folder holds. */
export interface FileCollection {
  name: string;
  collection: LocalCollection;
  /** Collection variables (below the environment in precedence). */
  variables: FileVar[];
  environments: FileEnvironment[];
}
/** Relative path (always with /) to file text. */
export type FileMap = Record<string, string>;
export interface FileProblem { file: string; message: string; level: 'error' | 'warning' }

const YAML_OPTS = { lineWidth: -1, noRefs: true, schema: CORE_SCHEMA };
const toYaml = (v: unknown) => yamlDump(v, YAML_OPTS);

/* ---------------------------------------- names ---------------------------------------- */

const RESERVED = new Set(['devvy', '_folder', ENV_DIR]);
/** A file or directory name for a request, folder or environment name. */
export function slugify(name: string, fallback: string): string {
  const s = String(name ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^\p{L}\p{N}_.-]+/gu, '-').replace(/^[-.]+|[-.]+$/g, '').replace(/-{2,}/g, '-').slice(0, 80).replace(/[-.]+$/, '');
  return s && !RESERVED.has(s) ? s : s ? `${s}-1` : fallback;
}
/** Unique within `taken` (compared without case, for macOS and Windows file systems). */
function unique(base: string, taken: Set<string>): string {
  let name = base; let n = 2;
  while (taken.has(name.toLowerCase())) name = `${base}-${n++}`;
  taken.add(name.toLowerCase());
  return name;
}

/* ---------------------------------------- writing ---------------------------------------- */

type Obj = Record<string, unknown>;
const ROW_SECRET_KEYS = ['token', 'password', 'apiKey', 'clientSecret', 'accessToken', 'awsAccessKey', 'awsSecretKey', 'awsSessionToken', 'refreshToken', 'oauthPassword'] as const;
const META_KEYS = Object.keys(defaultAuthMeta()) as (keyof AuthMeta)[];
const OPTION_KEYS = Object.keys(defaultOptions()) as (keyof Options)[];

const isBlank = (r: Row) => !r.key && !r.value && r.kind !== 'file';
function rowsOut(list: Row[] | undefined): Obj[] | undefined {
  const out = (list ?? []).filter((r) => r && !isBlank(r)).map((r) => {
    const o: Obj = { key: r.key, value: r.value };
    if (!r.enabled) o.enabled = false;
    if (r.kind) o.kind = r.kind;
    if (r.fileName) o.fileName = r.fileName;
    if (r.contentType) o.contentType = r.contentType;
    return o;
  });
  return out.length ? out : undefined;
}
/** Keys of an object sorted, deeply, so free-form data (gRPC settings) is written the same way each time. */
function sorted(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sorted);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v as Obj).sort().filter((k) => (v as Obj)[k] !== undefined).map((k) => [k, sorted((v as Obj)[k])]));
  return v;
}

/** One request as the object written to its file. */
export function requestToDoc(item: SavedRequest): Obj {
  const s = splitSecrets(item.request).stored;
  const base = defaultState();
  const d: Obj = { name: item.name };
  if (s.name && s.name !== item.name) d.requestName = s.name;
  if (item.kind && item.kind !== 'http') d.kind = item.kind;
  d.method = s.method;
  d.url = s.url;
  const params = rowsOut(s.params); if (params) d.params = params;
  const headers = rowsOut(s.headers); if (headers) d.headers = headers;

  const auth: Obj = { type: s.authType };
  const meta = { ...defaultAuthMeta(), ...(s.authMeta ?? {}) };
  for (const k of META_KEYS) if (meta[k] !== base.authMeta[k]) auth[k] = meta[k];
  const refs = authRefsOf(item.authRefs ?? {});
  for (const k of ROW_SECRET_KEYS) if (refs[k]) auth[k] = refs[k];
  if (Object.keys(auth).length > 1 || s.authType !== 'none') d.auth = auth;

  const body: Obj = { type: s.bodyType };
  if (s.bodyContent) body.content = s.bodyContent;
  const form = rowsOut(s.form); if (form) body.form = form;
  const multipart = rowsOut(s.multipart); if (multipart) body.multipart = multipart;
  if (s.binaryName) body.file = s.binaryName;
  const gql: Obj = {};
  if (s.graphqlQuery !== base.graphqlQuery) gql.query = s.graphqlQuery;
  if (s.graphqlVariables !== base.graphqlVariables) gql.variables = s.graphqlVariables;
  if (s.graphqlOperation) gql.operation = s.graphqlOperation;
  if (Object.keys(gql).length) body.graphql = gql;
  if (Object.keys(body).length > 1 || s.bodyType !== base.bodyType) d.body = body;

  const opts: Obj = {};
  const o = { ...defaultOptions(), ...(s.options ?? {}) };
  for (const k of OPTION_KEYS) if (o[k] !== base.options[k]) opts[k] = o[k];
  if (Object.keys(opts).length) d.options = opts;

  const tests = (s.tests ?? []).map((t) => { const x: Obj = { type: t.type }; if (t.target) x.target = t.target; x.expected = t.expected; if (!t.enabled) x.enabled = false; return x; });
  if (tests.length) d.tests = tests;
  const extract = (s.extract ?? []).map((r) => { const x: Obj = { name: r.name, from: r.from, expr: r.expr }; if (!r.enabled) x.enabled = false; return x; });
  if (extract.length) d.extract = extract;
  const scripts: Obj = {};
  if (s.preScript) scripts.pre = s.preScript;
  if (s.postScript) scripts.post = s.postScript;
  if (Object.keys(scripts).length) d.scripts = scripts;
  if (item.payload && typeof item.payload === 'object') d.payload = sorted(item.payload);
  return d;
}

const varsOut = (vars: FileVar[], secretByName = false): Obj[] => vars.filter((v) => v && v.key).map((v) => {
  const secret = v.secret || (secretByName && isSecretVarName(v.key));
  return secret ? { key: v.key, secret: true } : { key: v.key, value: String(v.value ?? '') };
});

/** The requests in the order the files keep them: folder by folder, then those outside folders. */
export function canonicalOrder(c: LocalCollection): LocalCollection {
  const ids = new Set(c.folders.map((f) => f.id));
  return {
    folders: c.folders,
    requests: [...c.folders.flatMap((f) => c.requests.filter((r) => r.folderId === f.id)), ...c.requests.filter((r) => !r.folderId || !ids.has(r.folderId)).map((r) => (r.folderId ? { ...r, folderId: null } : r))],
  };
}

/**
 * Where items already live on disk, so a collection read from hand-named files is written back to
 * the same files: request id to path ("users/list.yaml"), folder id to directory, environment name
 * to path. Items without a hint get a name made from theirs.
 */
export interface PathHints { requests?: Record<string, string>; folders?: Record<string, string>; environments?: Record<string, string> }

/** The whole collection as files. The same collection (and hints) always gives the same files. */
export function writeFiles(fc: FileCollection, hints: PathHints = {}): FileMap {
  const files: FileMap = {};
  const c = canonicalOrder(fc.collection);
  const rootTaken = new Set(['devvy.yaml', '_folder.yaml', ENV_DIR]);
  const order: string[] = [];
  const hinted = (path: string | undefined, dir: string, taken: Set<string>): string | null => {
    if (!path) return null;
    const at = path.lastIndexOf('/');
    const hDir = at < 0 ? '' : path.slice(0, at);
    const file = path.slice(at + 1);
    const stem = file.replace(/\.ya?ml$/i, '');
    if (hDir !== dir || !/\.ya?ml$/i.test(file) || file === FOLDER_FILE || (!dir && file === MANIFEST) || taken.has(stem.toLowerCase())) return null;
    taken.add(stem.toLowerCase());
    return file;
  };
  const writeRequests = (list: SavedRequest[], dir: string, taken: Set<string>) => {
    // Hinted names first, so a new request never takes the file of one that already has it.
    const names = list.map((r) => hinted(hints.requests?.[r.id], dir, taken));
    return list.map((r, i) => {
      const file = names[i] ?? `${unique(slugify(r.name, 'request'), taken)}.yaml`;
      files[dir ? `${dir}/${file}` : file] = toYaml(requestToDoc(r));
      return file;
    });
  };
  // Folder directories are named first so a request file never takes a folder's name.
  const dirHint = (id: string) => { const d = hints.folders?.[id]; return d && !d.includes('/') && !rootTaken.has(d.toLowerCase()) ? (rootTaken.add(d.toLowerCase()), d) : null; };
  const hintedDirs = c.folders.map((f) => dirHint(f.id));
  const dirs = c.folders.map((f, i) => hintedDirs[i] ?? unique(slugify(f.name, 'folder'), rootTaken));
  c.folders.forEach((f, i) => {
    const dir = dirs[i];
    const reqs = writeRequests(c.requests.filter((r) => r.folderId === f.id), dir, new Set(['_folder']));
    files[`${dir}/${FOLDER_FILE}`] = toYaml({ name: f.name, ...(reqs.length ? { order: reqs } : {}) });
    order.push(dir);
  });
  order.push(...writeRequests(c.requests.filter((r) => !r.folderId), '', rootTaken));

  const envTaken = new Set<string>();
  const envHints = fc.environments.map((e) => hinted(hints.environments?.[e.name], ENV_DIR, envTaken));
  const envNames = fc.environments.map((e, i) => {
    const file = envHints[i] ?? `${unique(slugify(e.name, 'environment'), envTaken)}.yaml`;
    files[`${ENV_DIR}/${file}`] = toYaml({ name: e.name, ...(e.vars.length ? { variables: varsOut(e.vars, true) } : {}) });
    return file.replace(/\.ya?ml$/i, '');
  });
  const manifest: Obj = { devvy: 'collection', version: FORMAT_VERSION, name: fc.name || 'API collection' };
  if (order.length) manifest.order = order;
  const vars = varsOut(fc.variables, true);
  if (vars.length) manifest.variables = vars;
  if (envNames.length) manifest.environments = envNames;
  files[MANIFEST] = toYaml(manifest);
  return files;
}

/* ---------------------------------------- reading ---------------------------------------- */

class Problems {
  list: FileProblem[] = [];
  error(file: string, message: string) { this.list.push({ file, message, level: 'error' }); }
  warn(file: string, message: string) { this.list.push({ file, message, level: 'warning' }); }
}

function parseYaml(text: string, file: string, p: Problems): Obj | null {
  let v: unknown;
  try { v = yamlLoad(text, { schema: CORE_SCHEMA, filename: file }); }
  catch (e) {
    const err = e as { reason?: string; mark?: { line: number; column: number }; message?: string };
    p.error(file, err.mark ? `line ${err.mark.line + 1}, column ${err.mark.column + 1}: ${err.reason ?? err.message}` : String(err.message ?? e));
    return null;
  }
  if (v === null || v === undefined) { p.error(file, 'the file is empty.'); return null; }
  if (typeof v !== 'object' || Array.isArray(v)) { p.error(file, 'expected a mapping (key: value lines) at the top of the file.'); return null; }
  return v as Obj;
}
const str = (v: unknown, fallback = ''): string => (v === null || v === undefined ? fallback : typeof v === 'object' ? JSON.stringify(v) : String(v));
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

function listOf(v: unknown, file: string, field: string, p: Problems): Obj[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) { p.error(file, `"${field}" must be a list.`); return []; }
  return v.filter((x, i) => { if (isObj(x)) return true; p.error(file, `"${field}" item ${i + 1} must be a mapping (key: value).`); return false; }) as Obj[];
}
function rowsIn(v: unknown, file: string, field: string, p: Problems, idBase: string): Row[] {
  const out = listOf(v, file, field, p).map((x, i) => {
    const r: Row = { id: `${idBase}:${field}:${i}`, key: str(x.key), value: str(x.value), enabled: x.enabled !== false };
    if (x.kind === 'file' || x.kind === 'text') r.kind = x.kind;
    if (x.fileName !== undefined) r.fileName = str(x.fileName);
    if (x.contentType !== undefined) r.contentType = str(x.contentType);
    return r;
  });
  return out.length ? out : [{ ...emptyRow(), id: `${idBase}:${field}:0` }];
}

const KNOWN_REQUEST = new Set(['name', 'requestName', 'kind', 'method', 'url', 'params', 'headers', 'auth', 'body', 'options', 'tests', 'extract', 'scripts', 'payload']);
const AUTH_TYPES = ['none', 'bearer', 'basic', 'digest', 'apikey', 'oauth2', 'awsv4', 'ntlm'];
const BODY_TYPES: BodyType[] = ['none', 'json', 'text', 'xml', 'form', 'multipart', 'binary', 'graphql'];
const TEST_TYPES = ['status', 'time', 'header', 'body', 'jsonpath', 'jsonpath-exists'];
const REF_ONLY = /^\s*(\{\{\s*[A-Za-z_][\w.-]*\s*\}\}\s*)+$/;

/** One request file. `id` is derived from its path, so reading the same files gives the same ids. */
export function docToRequest(d: Obj, file: string, id: string, folderId: string | null, p: Problems = new Problems()): SavedRequest {
  for (const k of Object.keys(d)) if (!KNOWN_REQUEST.has(k)) p.warn(file, `unknown field "${k}" was ignored.`);
  const s = defaultState();
  const name = str(d.name, file.split('/').pop()!.replace(/\.ya?ml$/i, ''));
  s.name = d.requestName !== undefined ? str(d.requestName) : name;
  s.method = str(d.method, 'GET').toUpperCase();
  if (d.url === undefined) p.warn(file, 'there is no "url".');
  s.url = str(d.url);
  // Empty lists get their blank row with a fixed id too, so the same file always reads the same.
  s.form = rowsIn(undefined, file, 'form', p, id); s.multipart = rowsIn(undefined, file, 'multipart', p, id);
  s.params = rowsIn(d.params, file, 'params', p, id);
  s.headers = rowsIn(d.headers, file, 'headers', p, id);

  const authRefs: Partial<Secrets> = {};
  if (d.auth !== undefined) {
    if (!isObj(d.auth)) p.error(file, '"auth" must be a mapping.');
    else {
      const a = d.auth;
      const type = str(a.type, 'none');
      if (!AUTH_TYPES.includes(type)) p.error(file, `auth type "${type}" is not one of ${AUTH_TYPES.join(', ')}.`);
      else s.authType = type as RequestState['authType'];
      for (const k of META_KEYS) {
        if (a[k] === undefined) continue;
        (s.authMeta as unknown as Obj)[k] = typeof s.authMeta[k] === 'boolean' ? a[k] === true || a[k] === 'true' : str(a[k]);
      }
      for (const k of ROW_SECRET_KEYS) {
        if (a[k] === undefined || a[k] === '') continue;
        const v = str(a[k]);
        if (REF_ONLY.test(v)) (authRefs as Obj)[k] = v.trim();
        else p.warn(file, `auth "${k}" holds a value, and secret values are not read from files. Use a variable reference such as "{{${k}}}" and keep the value in a secret variable.`);
      }
      for (const k of Object.keys(a)) if (k !== 'type' && !META_KEYS.includes(k as keyof AuthMeta) && !(ROW_SECRET_KEYS as readonly string[]).includes(k)) p.warn(file, `unknown auth field "${k}" was ignored.`);
    }
  }

  if (d.body !== undefined) {
    if (!isObj(d.body)) p.error(file, '"body" must be a mapping.');
    else {
      const b = d.body;
      const type = str(b.type, 'none') as BodyType;
      if (!BODY_TYPES.includes(type)) p.error(file, `body type "${type}" is not one of ${BODY_TYPES.join(', ')}.`);
      else s.bodyType = type;
      if (b.content !== undefined) s.bodyContent = str(b.content);
      if (b.form !== undefined) s.form = rowsIn(b.form, file, 'form', p, id);
      if (b.multipart !== undefined) s.multipart = rowsIn(b.multipart, file, 'multipart', p, id);
      if (b.file !== undefined) s.binaryName = str(b.file);
      if (b.graphql !== undefined) {
        if (!isObj(b.graphql)) p.error(file, '"body.graphql" must be a mapping.');
        else {
          if (b.graphql.query !== undefined) s.graphqlQuery = str(b.graphql.query);
          if (b.graphql.variables !== undefined) s.graphqlVariables = typeof b.graphql.variables === 'string' ? b.graphql.variables : JSON.stringify(b.graphql.variables, null, 2);
          if (b.graphql.operation !== undefined) s.graphqlOperation = str(b.graphql.operation);
        }
      }
    }
  }
  if (d.options !== undefined) {
    if (!isObj(d.options)) p.error(file, '"options" must be a mapping.');
    else for (const k of OPTION_KEYS) {
      const v = d.options[k];
      if (v === undefined) continue;
      const def = defaultOptions()[k];
      if (typeof def === 'number') { const n = Number(v); if (Number.isFinite(n) && n > 0) (s.options as unknown as Obj)[k] = n; else p.error(file, `options.${k} must be a positive number.`); }
      else if (typeof def === 'boolean') (s.options as unknown as Obj)[k] = v === true || v === 'true';
      else if (k === 'engine') { if (['auto', 'proxy', 'browser'].includes(str(v))) s.options.engine = str(v) as Options['engine']; else p.error(file, 'options.engine must be auto, proxy or browser.'); }
    }
  }
  s.tests = listOf(d.tests, file, 'tests', p).flatMap((t, i): TestRow[] => {
    const type = str(t.type);
    if (!TEST_TYPES.includes(type)) { p.error(file, `test ${i + 1}: type "${type}" is not one of ${TEST_TYPES.join(', ')}.`); return []; }
    return [{ id: `${id}:tests:${i}`, type: type as TestRow['type'], target: str(t.target), expected: str(t.expected), enabled: t.enabled !== false }];
  });
  const rawExtract = listOf(d.extract, file, 'extract', p);
  s.extract = extractRules(rawExtract.map((x, i) => ({ ...x, id: `${id}:extract:${i}`, name: str(x.name), expr: str(x.expr) }))) as ExtractRule[];
  if (s.extract.length !== rawExtract.length) p.error(file, 'an extract rule needs a "name" and "from" (json, header, cookie, regex or status).');
  if (d.scripts !== undefined) {
    if (!isObj(d.scripts)) p.error(file, '"scripts" must be a mapping with "pre" and/or "post".');
    else { s.preScript = str(d.scripts.pre); s.postScript = str(d.scripts.post); }
  }
  const item: SavedRequest = { id, folderId, name, request: s };
  if (d.kind !== undefined) {
    const kind = str(d.kind);
    if (['grpc', 'ws', 'sse', 'http'].includes(kind)) { if (kind !== 'http') item.kind = kind as SavedRequest['kind']; }
    else p.error(file, `kind "${kind}" is not one of http, grpc, ws, sse.`);
  }
  if (d.payload !== undefined) { if (isObj(d.payload)) item.payload = d.payload; else p.error(file, '"payload" must be a mapping.'); }
  if (Object.keys(authRefs).length) item.authRefs = authRefs;
  return item;
}

function varsIn(v: unknown, file: string, field: string, p: Problems): FileVar[] {
  return listOf(v, file, field, p).flatMap((x, i) => {
    if (x.key === undefined || x.key === '') { p.error(file, `${field} item ${i + 1} has no "key".`); return []; }
    if (x.secret === true) {
      if (x.value !== undefined && x.value !== '') p.warn(file, `the secret variable "${str(x.key)}" has a value in the file; it was ignored. Secret values are never read from files.`);
      return [{ key: str(x.key), value: '', secret: true }];
    }
    return [{ key: str(x.key), value: str(x.value) }];
  });
}

/** Order `names` by `order` (names it lists, in its order), then the rest by name. */
function ordered(names: string[], order: unknown): string[] {
  const listed = Array.isArray(order) ? order.map((x) => str(x)) : [];
  const set = new Set(names);
  const first = listed.filter((n, i) => set.has(n) && listed.indexOf(n) === i);
  const rest = names.filter((n) => !first.includes(n)).sort((a, b) => a.localeCompare(b, 'en'));
  return [...first, ...rest];
}

const isYaml = (path: string) => /\.ya?ml$/i.test(path);

/**
 * Read a collection folder. Files that cannot be read are reported in `problems` (level 'error')
 * and left out; the rest still loads. `problems` also holds warnings (unknown fields, secret
 * values found in a file and ignored).
 */
export function readFiles(files: FileMap): { collection: FileCollection; problems: FileProblem[]; paths: Required<PathHints> } {
  const p = new Problems();
  const where: Required<PathHints> = { requests: {}, folders: {}, environments: {} };
  const paths = Object.keys(files).map((k) => k.replace(/\\/g, '/').replace(/^\.\//, '')).sort();
  const text = (path: string) => files[path] ?? files[path.replace(/\//g, '\\')] ?? '';
  const empty: FileCollection = { name: '', collection: { folders: [], requests: [] }, variables: [], environments: [] };
  if (!paths.includes(MANIFEST)) {
    p.error(MANIFEST, 'this folder is not a Devvy collection: devvy.yaml is missing. Create one with "devvy init" or "Save collection to folder" in the app.');
    return { collection: empty, problems: p.list, paths: where };
  }
  const manifest = parseYaml(text(MANIFEST), MANIFEST, p);
  if (!manifest) return { collection: empty, problems: p.list, paths: where };
  const version = Number(manifest.version ?? 1);
  if (!Number.isInteger(version) || version < 1) p.error(MANIFEST, '"version" must be a whole number (1).');
  else if (version > FORMAT_VERSION) {
    p.error(MANIFEST, `this collection uses format version ${version}, newer than this Devvy reads (${FORMAT_VERSION}). Update Devvy.`);
    return { collection: empty, problems: p.list, paths: where };
  }

  const out: FileCollection = { name: str(manifest.name, 'API collection'), collection: { folders: [], requests: [] }, variables: varsIn(manifest.variables, MANIFEST, 'variables', p), environments: [] };
  const readRequest = (path: string, folderId: string | null) => {
    const d = parseYaml(text(path), path, p);
    if (!d) return;
    const id = `file:${path.replace(/\.ya?ml$/i, '')}`;
    out.collection.requests.push(docToRequest(d, path, id, folderId, p));
    where.requests[id] = path;
  };

  // Top level: folder directories and request files.
  // A directory is a folder when it holds YAML files (others, such as files for uploads, are left alone).
  const topDirs = [...new Set(paths.filter((x) => x.split('/').length === 2 && isYaml(x)).map((x) => x.split('/')[0]))].filter((d) => d !== ENV_DIR && !d.startsWith('.'));
  const topFiles = paths.filter((x) => !x.includes('/') && isYaml(x) && x !== MANIFEST && x !== FOLDER_FILE);
  const top = ordered([...topDirs, ...topFiles], manifest.order);
  for (const entry of top.filter((e) => topDirs.includes(e))) {
    const inDir = paths.filter((x) => x.startsWith(`${entry}/`));
    const folderPath = `${entry}/${FOLDER_FILE}`;
    const meta = inDir.includes(folderPath) ? parseYaml(text(folderPath), folderPath, p) : null;
    const folder: Folder = { id: `folder:${entry}`, name: str(meta?.name, entry) };
    out.collection.folders.push(folder);
    where.folders[folder.id] = entry;
    const nested = inDir.filter((x) => x.split('/').length > 2 && isYaml(x));
    if (nested.length) p.warn(`${entry}/`, `folders inside folders are not read (${nested.length} file${nested.length > 1 ? 's' : ''} left out). Keep one level of folders.`);
    const reqFiles = inDir.filter((x) => x.split('/').length === 2 && isYaml(x) && x !== folderPath).map((x) => x.slice(entry.length + 1));
    for (const f of ordered(reqFiles, meta?.order)) readRequest(`${entry}/${f}`, folder.id);
  }
  for (const f of top.filter((e) => topFiles.includes(e))) readRequest(f, null);

  const envFiles = paths.filter((x) => x.startsWith(`${ENV_DIR}/`) && x.split('/').length === 2 && isYaml(x)).map((x) => x.slice(ENV_DIR.length + 1).replace(/\.ya?ml$/i, ''));
  for (const slug of ordered(envFiles, manifest.environments)) {
    const path = paths.find((x) => x === `${ENV_DIR}/${slug}.yaml` || x === `${ENV_DIR}/${slug}.yml`)!;
    const d = parseYaml(text(path), path, p);
    if (!d) continue;
    const env = { name: str(d.name, slug), vars: varsIn(d.variables, path, 'variables', p) };
    out.environments.push(env);
    where.environments[env.name] = path;
  }
  return { collection: out, problems: p.list, paths: where };
}

/** Problems as lines for a person: "file: message". */
export const describeProblems = (list: FileProblem[]) => list.map((x) => `${x.level === 'error' ? 'error' : 'warning'}: ${x.file}: ${x.message}`);

/* ---------------------------------------- keeping ids ---------------------------------------- */

/**
 * Files carry no ids, so a collection read from them has ids made from file paths. When it
 * replaces a collection already in the app, keep the app's ids for the same folders and requests
 * (matched by folder name and request name), so open tabs and saved references still point at them.
 */
export function carryIds(prev: LocalCollection, next: LocalCollection): LocalCollection {
  const folderMap = new Map<string, string>();
  const usedFolders = new Set<string>();
  const folders = next.folders.map((f) => {
    const old = prev.folders.find((x) => x.name === f.name && !usedFolders.has(x.id));
    if (!old) return f;
    usedFolders.add(old.id); folderMap.set(f.id, old.id);
    return { ...f, id: old.id };
  });
  const usedReqs = new Set<string>();
  const requests = next.requests.map((r) => {
    const folderId = r.folderId ? folderMap.get(r.folderId) ?? r.folderId : null;
    const old = prev.requests.find((x) => (x.folderId ?? null) === folderId && x.name === r.name && !usedReqs.has(x.id));
    if (!old) return { ...r, folderId };
    usedReqs.add(old.id);
    const keepRows = (a: Row[], b: Row[] | undefined) => a.map((row, i) => (b?.[i] && b[i].key === row.key ? { ...row, id: b[i].id } : row));
    const s = r.request; const o = old.request;
    const request: RequestState = o ? { ...s, params: keepRows(s.params, o.params), headers: keepRows(s.headers, o.headers), form: keepRows(s.form, o.form), multipart: keepRows(s.multipart, o.multipart) } : s;
    return { ...r, id: old.id, folderId, request };
  });
  return { folders, requests };
}

/** For comparing collections: no ids, no blank rows, file order. Two collections that write the same files are equal here. */
export function comparable(c: LocalCollection): unknown {
  const ordered = canonicalOrder(c);
  const folderIndex = new Map(ordered.folders.map((f, i) => [f.id, i]));
  return { folders: ordered.folders.map((f) => f.name), requests: ordered.requests.map((r) => ({ folder: r.folderId ? folderIndex.get(r.folderId) ?? null : null, doc: requestToDoc(r) })) };
}
