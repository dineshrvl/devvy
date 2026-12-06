/**
 * Code Compare helpers: language detection and the Git hosting APIs (GitHub, GitLab,
 * Bitbucket Cloud). Pure functions; the network calls take a fetch function so tests can stub it.
 */

export const LANGUAGES = [
  ['plaintext', 'Plain text'], ['javascript', 'JavaScript'], ['typescript', 'TypeScript'], ['json', 'JSON'], ['html', 'HTML'], ['css', 'CSS'], ['scss', 'SCSS'], ['less', 'Less'],
  ['python', 'Python'], ['java', 'Java'], ['kotlin', 'Kotlin'], ['csharp', 'C#'], ['cpp', 'C / C++'], ['go', 'Go'], ['rust', 'Rust'], ['php', 'PHP'], ['ruby', 'Ruby'], ['swift', 'Swift'],
  ['scala', 'Scala'], ['dart', 'Dart'], ['shell', 'Shell'], ['powershell', 'PowerShell'], ['sql', 'SQL'], ['yaml', 'YAML'], ['xml', 'XML'], ['markdown', 'Markdown'], ['dockerfile', 'Dockerfile'],
  ['ini', 'INI / TOML'], ['graphql', 'GraphQL'], ['protobuf', 'Protobuf'], ['hcl', 'Terraform (HCL)'], ['lua', 'Lua'], ['perl', 'Perl'], ['r', 'R'], ['objective-c', 'Objective-C'], ['bat', 'Batch'],
].map(([value, label]) => ({ value, label }));

const BY_EXT = {
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript', json: 'json', jsonc: 'json', map: 'json',
  html: 'html', htm: 'html', vue: 'html', svelte: 'html', css: 'css', scss: 'scss', less: 'less', py: 'python', pyw: 'python', java: 'java', kt: 'kotlin', kts: 'kotlin', cs: 'csharp',
  c: 'cpp', h: 'cpp', cc: 'cpp', cpp: 'cpp', cxx: 'cpp', hpp: 'cpp', go: 'go', rs: 'rust', php: 'php', rb: 'ruby', swift: 'swift', scala: 'scala', dart: 'dart', sh: 'shell', bash: 'shell', zsh: 'shell',
  ps1: 'powershell', sql: 'sql', yml: 'yaml', yaml: 'yaml', xml: 'xml', svg: 'xml', xsd: 'xml', xsl: 'xml', plist: 'xml', csproj: 'xml', md: 'markdown', markdown: 'markdown', ini: 'ini', toml: 'ini',
  cfg: 'ini', conf: 'ini', properties: 'ini', env: 'ini', graphql: 'graphql', gql: 'graphql', proto: 'protobuf', tf: 'hcl', hcl: 'hcl', lua: 'lua', pl: 'perl', pm: 'perl', r: 'r', m: 'objective-c', bat: 'bat', cmd: 'bat',
};

/** Monaco language id for a file name and/or its content. */
export function detectLanguage(name = '', text = '') {
  const file = String(name).split(/[\\/]/).pop().toLowerCase();
  if (/^dockerfile(\..+)?$/.test(file) || /\.dockerfile$/.test(file)) return 'dockerfile';
  if (file === 'makefile' || /^\.(bash|zsh)rc$/.test(file)) return 'shell';
  const ext = /\.([^.]+)$/.exec(file)?.[1];
  if (ext && BY_EXT[ext]) return BY_EXT[ext];
  const t = String(text).slice(0, 4000).trimStart();
  if (!t) return 'plaintext';
  if (/^#!.*\b(bash|sh|zsh)\b/.test(t)) return 'shell';
  if (/^#!.*\bpython/.test(t)) return 'python';
  if (/^#!.*\bnode\b/.test(t)) return 'javascript';
  if (/^[{[]/.test(t)) { try { JSON.parse(text); return 'json'; } catch { if (/^\{\s*"[^"]+"\s*:/.test(t) || /^\[\s*[{["\d]/.test(t)) return 'json'; } }
  if (/^<\?xml/.test(t)) return 'xml';
  if (/^<!doctype html|^<html[\s>]/i.test(t)) return 'html';
  if (/^<[a-zA-Z][\w:-]*[\s>]/.test(t)) return /<\/(div|span|p|body|head|script|a|ul|li|h[1-6])>/i.test(t) ? 'html' : 'xml';
  if (/^(FROM|ARG)\s+\S+/m.test(t) && /^(RUN|CMD|COPY|ENTRYPOINT)\s/m.test(t)) return 'dockerfile';
  if (/^\s*(SELECT|INSERT INTO|UPDATE|DELETE FROM|CREATE (TABLE|INDEX|VIEW)|ALTER TABLE|WITH\s+\w+\s+AS)\b/im.test(t)) return 'sql';
  if (/^package\s+\w+\s*$/m.test(t) && /\bfunc\s+\w*\(/.test(t)) return 'go';
  if (/\bfn\s+\w+\s*\(/.test(t) && /\blet\s+(mut\s+)?\w+/.test(t)) return 'rust';
  if (/^\s*(def|class)\s+\w+.*:\s*$/m.test(t) || /^\s*(from\s+[\w.]+\s+)?import\s+[\w., ]+\s*$/m.test(t) && !/[;{]/.test(t.split('\n')[0])) return 'python';
  if (/\bpublic\s+(final\s+)?class\s+\w+/.test(t) || /^import\s+java\./m.test(t)) return 'java';
  if (/^using\s+System/m.test(t) || /\bnamespace\s+[\w.]+\s*[{;]/.test(t)) return 'csharp';
  if (/^#include\s*[<"]/m.test(t)) return 'cpp';
  if (/^<\?php/.test(t)) return 'php';
  if (/\b(interface|type)\s+\w+\s*(=|\{)/.test(t) && /:\s*(string|number|boolean)\b/.test(t)) return 'typescript';
  if (/\b(const|let|var)\s+\w+\s*=|\bfunction\s+\w*\s*\(|=>\s*[{(]|^import\s.+\sfrom\s+['"]/m.test(t)) return 'javascript';
  if (/^[\w.#-][^{}\n]*\{\s*[\w-]+\s*:[^}]*\}/m.test(t) && !/[;=]\s*$/.test(t.split('\n')[0])) return 'css';
  if (/^(---\s*$|[\w-]+:\s*(\S.*)?$)/m.test(t) && /^\s*[\w-]+:\s/m.test(t) && !/[;{}]/.test(t)) return 'yaml';
  if (/^#{1,6}\s+\S/m.test(t) || /^\s*[-*]\s+\S/m.test(t) && /\[[^\]]+\]\([^)]+\)/.test(t)) return 'markdown';
  if (/^\[[\w.-]+\]\s*$/m.test(t) && /^\s*[\w.-]+\s*=/m.test(t)) return 'ini';
  return 'plaintext';
}

/* ---- Git hosting ---------------------------------------------------------------------------- */

const trimSlash = (s) => String(s || '').trim().replace(/\/+$/, '');

/**
 * What Git mode does, in the words the screen and the help use. It fetches ONE file at two refs
 * and compares the two versions; it never compares whole branches, folders or pull requests.
 */
export const GIT_MODE_LABEL = 'One file from Git';
export const GIT_MODE_NOTE = 'Compares one file at two branches, tags or commits. Whole branches, folders and pull requests are not compared.';
/** Hosting services whose API is spoken. Bitbucket means Bitbucket Cloud; Bitbucket Server / Data Center has a different API and is not supported. */
export const GIT_PROVIDER_NAMES = { github: 'GitHub', gitlab: 'GitLab', bitbucket: 'Bitbucket Cloud' };
export const GIT_PROVIDERS_NOTE = 'Works with GitHub (and GitHub Enterprise), GitLab (and self-hosted GitLab) and Bitbucket Cloud. Bitbucket Server / Data Center is not supported.';

/** Which API a saved repository speaks: 'github' | 'gitlab' | 'bitbucket' (Bitbucket Cloud). */
export function gitProvider(repo) {
  const p = String(repo?.provider || repo?.type || '').toLowerCase();
  if (['github', 'gitlab', 'bitbucket'].includes(p)) return p;
  const url = String(repo?.apiUrl || '').toLowerCase();
  if (url.includes('gitlab') || /\/api\/v4\b/.test(url)) return 'gitlab';
  if (url.includes('bitbucket')) return 'bitbucket';
  return 'github';
}

/** Owner and repository name of a saved repository (accepts "owner/name" in either field). */
export function repoSlug(repo) {
  let owner = String(repo?.owner || '').trim().replace(/^\/+|\/+$/g, '');
  let name = String(repo?.repo || repo?.repository || repo?.name || '').trim().replace(/^\/+|\/+$/g, '').replace(/\.git$/, '');
  if (name.includes('/')) { const i = name.lastIndexOf('/'); if (!owner) owner = name.slice(0, i); name = name.slice(i + 1); }
  return { owner, name };
}

const DEFAULT_API = { github: 'https://api.github.com', gitlab: 'https://gitlab.com/api/v4', bitbucket: 'https://api.bitbucket.org/2.0' };
const encPath = (p) => String(p).split('/').map(encodeURIComponent).join('/');

/** URLs, headers and response readers for one repository. */
export function gitApi(repo) {
  const provider = gitProvider(repo);
  const { owner, name } = repoSlug(repo);
  if (!owner || !name) throw new Error('The repository needs an owner (user, organisation or group) and a name. Set them in Connections.');
  const api = trimSlash(repo.apiUrl) || DEFAULT_API[provider];
  const token = String(repo.token || '').trim();
  if (provider === 'gitlab') {
    const base = `${api}/projects/${encodeURIComponent(`${owner}/${name}`)}/repository`;
    return {
      provider, label: `${owner}/${name}`,
      headers: token ? { 'PRIVATE-TOKEN': token } : {},
      branchesUrl: `${base}/branches?per_page=100`,
      treeUrl: (ref) => `${base}/tree?ref=${encodeURIComponent(ref)}&recursive=true&per_page=100`,
      fileUrl: (ref, path) => `${base}/files/${encodeURIComponent(path)}/raw?ref=${encodeURIComponent(ref)}`,
      branches: (json) => (Array.isArray(json) ? json.map((b) => b.name) : []),
      tree: (json) => ({ files: (Array.isArray(json) ? json : []).filter((e) => e.type === 'blob').map((e) => e.path) }),
      next: (res) => { const p = res.headers.get('x-next-page'); return p ? { page: p } : null; },
    };
  }
  if (provider === 'bitbucket') {
    const base = `${api}/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
    // App passwords are sent as Basic auth: enter them as "username:app_password".
    const headers = !token ? {} : token.includes(':') && !token.startsWith('ey') ? { Authorization: `Basic ${btoa(token)}` } : { Authorization: `Bearer ${token}` };
    return {
      provider, label: `${owner}/${name}`, headers,
      branchesUrl: `${base}/refs/branches?pagelen=100`,
      treeUrl: (ref) => `${base}/src/${encodeURIComponent(ref)}/?pagelen=100&max_depth=20`,
      fileUrl: (ref, path) => `${base}/src/${encodeURIComponent(ref)}/${encPath(path)}`,
      branches: (json) => (json?.values || []).map((b) => b.name),
      tree: (json) => ({ files: (json?.values || []).filter((e) => e.type === 'commit_file').map((e) => e.path) }),
      next: (res, json) => (json?.next ? { url: json.next } : null),
    };
  }
  const base = `${api}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  return {
    provider, label: `${owner}/${name}`,
    headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    fileHeaders: { Accept: 'application/vnd.github.raw+json' },
    branchesUrl: `${base}/branches?per_page=100`,
    treeUrl: (ref) => `${base}/git/trees/${encodeURIComponent(ref)}?recursive=1`,
    fileUrl: (ref, path) => `${base}/contents/${encPath(path)}?ref=${encodeURIComponent(ref)}`,
    branches: (json) => (Array.isArray(json) ? json.map((b) => b.name) : []),
    tree: (json) => ({ files: (json?.tree || []).filter((e) => e.type === 'blob').map((e) => e.path), truncated: !!json?.truncated }),
    next: (res) => { const m = /<([^>]+)>;\s*rel="next"/.exec(res.headers.get('link') || ''); return m ? { url: m[1] } : null; },
  };
}

function explain(status, api, what) {
  if (status === 401) return `${what}: the ${api.provider} token was rejected (401). Check the token in Connections.`;
  if (status === 403) return `${what}: access denied or rate limit reached (403). A token with read access to ${api.label} is needed.`;
  if (status === 404) return `${what}: not found (404). Check the owner, repository name and branch, and that the token can see ${api.label}.`;
  return `${what}: the server answered ${status}.`;
}

async function paged(api, firstUrl, read, what, fetchFn, maxPages) {
  const out = [];
  let url = firstUrl, truncated = false;
  for (let page = 0; url; page++) {
    if (page >= maxPages) { truncated = true; break; }
    let res;
    try { res = await fetchFn(url, { headers: api.headers }); }
    catch { throw new Error(`${what}: could not reach ${new URL(url).host}. Check the API URL and your network.`); }
    if (!res.ok) throw new Error(explain(res.status, api, what));
    const json = await res.json();
    const part = read(json);
    if (Array.isArray(part)) out.push(...part); else { out.push(...part.files); truncated = truncated || !!part.truncated; }
    const next = api.next(res, json);
    url = !next ? null : next.url ? next.url : (() => { const u = new URL(url); u.searchParams.set('page', next.page); return u.toString(); })();
  }
  return { items: out, truncated };
}

export const listBranches = (repo, fetchFn = fetch) => { const api = gitApi(repo); return paged(api, api.branchesUrl, api.branches, 'Listing branches', fetchFn, 10); };
export const listFiles = (repo, ref, fetchFn = fetch) => { const api = gitApi(repo); return paged(api, api.treeUrl(ref), api.tree, 'Listing files', fetchFn, 60); };

export const MAX_FILE_BYTES = 3_000_000;
export async function readFile(repo, ref, path, fetchFn = fetch) {
  const api = gitApi(repo);
  let res;
  try { res = await fetchFn(api.fileUrl(ref, path), { headers: { ...api.headers, ...(api.fileHeaders || {}) } }); }
  catch { throw new Error(`Reading ${path}: could not reach the server.`); }
  if (!res.ok) throw new Error(explain(res.status, api, `Reading ${path} at ${ref}`));
  const size = Number(res.headers.get('content-length') || 0);
  if (size > MAX_FILE_BYTES) throw new Error(`${path} is ${(size / 1e6).toFixed(1)} MB. Files over ${MAX_FILE_BYTES / 1e6} MB are not loaded.`);
  const text = await res.text();
  if (text.length > MAX_FILE_BYTES) throw new Error(`${path} is too large to compare here.`);
  if (/\u0000/.test(text.slice(0, 8000))) throw new Error(`${path} looks like a binary file.`);
  return text;
}
