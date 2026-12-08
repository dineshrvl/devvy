/**
 * REST API Tester: import and export (cURL, code snippets, Postman v2.1), response tests,
 * and the local collection and history. Nothing here writes a secret to disk.
 */
import { JSONPath } from 'jsonpath-plus';
import { toAxios, toCsharp, toGo, toJava, toPhp, type HttpRequest } from '~/tools/devkit/_http';
import {
  defaultState, emptyRow, emptySecrets, getHeader, paramsFromUrl, rid, scrubUrl, splitSecrets, decodeBody, urlWithParams,
  type AuthType, type BodyType, type Built, type RequestState, type ResponseData, type Row, type Secrets, type TestRow,
} from './rest-model';

/* ---------------------------------------- cURL import ---------------------------------------- */

/** Split a shell command into words (single, double and $'' quotes, backslash escapes, line continuations). */
export function shellWords(cmd: string): string[] {
  const s = cmd.replace(/\\\r?\n/g, ' ').replace(/[`^]\r?\n/g, ' ');
  const out: string[] = [];
  let cur = ''; let has = false; let i = 0;
  const ansi: Record<string, string> = { n: '\n', t: '\t', r: '\r', '\\': '\\', "'": "'", '"': '"', 0: '\0' };
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { if (has) { out.push(cur); cur = ''; has = false; } i++; continue; }
    has = true;
    if (c === "'") { const end = s.indexOf("'", i + 1); cur += s.slice(i + 1, end < 0 ? s.length : end); i = end < 0 ? s.length : end + 1; continue; }
    if (c === '$' && s[i + 1] === "'") {
      i += 2;
      while (i < s.length && s[i] !== "'") {
        if (s[i] === '\\' && i + 1 < s.length) {
          const n = s[i + 1];
          if (n === 'x') { cur += String.fromCharCode(parseInt(s.slice(i + 2, i + 4), 16)); i += 4; continue; }
          if (n === 'u') { cur += String.fromCharCode(parseInt(s.slice(i + 2, i + 6), 16)); i += 6; continue; }
          cur += ansi[n] ?? n; i += 2; continue;
        }
        cur += s[i++];
      }
      i++; continue;
    }
    if (c === '"') {
      i++;
      while (i < s.length && s[i] !== '"') {
        if (s[i] === '\\' && i + 1 < s.length && '"\\$`'.includes(s[i + 1])) { cur += s[i + 1]; i += 2; continue; }
        cur += s[i++];
      }
      i++; continue;
    }
    if (c === '\\' && i + 1 < s.length) { cur += s[i + 1]; i += 2; continue; }
    cur += c; i++;
  }
  if (has) out.push(cur);
  return out;
}

const row = (key: string, value: string, extra: Partial<Row> = {}): Row => ({ id: rid(), key, value, enabled: true, ...extra });
const withBlank = (list: Row[]) => [...list, emptyRow()];

/** Read a curl command. Returns the request and the secrets it carried (kept in memory only). */
export function parseCurl(command: string): { state: RequestState; secrets: Secrets; notes: string[] } {
  const words = shellWords(command.trim());
  if (!words.length || !/^curl(\.exe)?$/i.test(words[0])) throw new Error('This does not look like a curl command. It must start with "curl".');
  const state = defaultState(); const secrets = emptySecrets(); const notes: string[] = [];
  const headers: Row[] = []; const data: string[] = []; const urlencode: string[] = []; const parts: Row[] = [];
  let url = ''; let method = ''; let get = false; let json = false; let binaryFile = '';
  const takes = new Set(['-o', '--output', '-w', '--write-out', '--connect-timeout', '--retry', '-x', '--proxy', '--cacert', '--cert', '--key', '-c', '--cookie-jar', '--resolve', '-K', '--config', '--retry-delay', '--limit-rate', '-T', '--upload-file', '--ciphers', '--interface', '-E']);
  for (let i = 1; i < words.length; i++) {
    let w = words[i]; let attached: string | undefined;
    if (w.startsWith('--') && w.includes('=')) { attached = w.slice(w.indexOf('=') + 1); w = w.slice(0, w.indexOf('=')); }
    else if (/^-[XHdFubAemG]./.test(w) && !w.startsWith('--')) { attached = w.slice(2); w = w.slice(0, 2); }
    const next = () => attached ?? words[++i] ?? '';
    switch (w) {
      case '-X': case '--request': method = next().toUpperCase(); break;
      case '-H': case '--header': { const h = next(); const at = h.indexOf(':'); if (at > 0) headers.push(row(h.slice(0, at).trim(), h.slice(at + 1).trim())); else if (h.endsWith(';')) headers.push(row(h.slice(0, -1).trim(), '')); break; }
      case '-d': case '--data': case '--data-raw': case '--data-ascii': case '--data-binary': {
        const v = next();
        if (v.startsWith('@') && w !== '--data-raw') { binaryFile = v.slice(1); notes.push(`The body comes from the file "${binaryFile}": choose it in the Body tab.`); } else data.push(v);
        break;
      }
      case '--json': data.push(next()); json = true; break;
      case '--data-urlencode': urlencode.push(next()); break;
      case '-F': case '--form': case '--form-string': {
        const v = next(); const eq = v.indexOf('=');
        const name = eq < 0 ? v : v.slice(0, eq); const val = eq < 0 ? '' : v.slice(eq + 1);
        if (w !== '--form-string' && (val.startsWith('@') || val.startsWith('<'))) {
          const [path, ...attrs] = val.slice(1).split(';');
          const type = attrs.find((a) => a.startsWith('type='))?.slice(5);
          parts.push(row(name, '', { kind: 'file', fileName: path.split(/[\\/]/).pop() ?? path, contentType: type }));
          notes.push(`Choose the file for the form field "${name}" in the Body tab.`);
        } else parts.push(row(name, val.split(';type=')[0], { kind: 'text' }));
        break;
      }
      case '-u': case '--user': { const v = next(); const at = v.indexOf(':'); state.authType = 'basic'; state.authMeta.username = at < 0 ? v : v.slice(0, at); secrets.password = at < 0 ? '' : v.slice(at + 1); break; }
      case '-b': case '--cookie': headers.push(row('Cookie', next())); break;
      case '-A': case '--user-agent': headers.push(row('User-Agent', next())); break;
      case '-e': case '--referer': headers.push(row('Referer', next())); break;
      case '--oauth2-bearer': state.authType = 'bearer'; secrets.token = next(); break;
      case '--url': url = next(); break;
      case '-m': case '--max-time': { const t = Number(next()); if (t > 0) state.options.timeout = Math.min(300, t); break; }
      case '-G': case '--get': get = true; break;
      case '-I': case '--head': method = 'HEAD'; break;
      case '-k': case '--insecure': state.options.verifyTls = false; break;
      case '-L': case '--location': state.options.follow = true; break;
      default:
        if (takes.has(w)) { next(); break; }
        if (w.startsWith('-')) break; // flags without effect here (--compressed, -s, -v, -i ...)
        if (!url) url = w;
    }
  }
  if (!url) throw new Error('The curl command has no URL.');

  // Authorization header -> the Auth tab, so the token is handled as a secret.
  const authAt = headers.findIndex((h) => h.key.toLowerCase() === 'authorization');
  if (authAt >= 0 && state.authType === 'none') {
    const v = headers[authAt].value;
    const bearer = v.match(/^Bearer\s+(.+)$/i); const basic = v.match(/^Basic\s+(.+)$/i);
    if (bearer) { state.authType = 'bearer'; secrets.token = bearer[1]; headers.splice(authAt, 1); }
    else if (basic) {
      try { const [u, ...p] = atob(basic[1]).split(':'); state.authType = 'basic'; state.authMeta.username = u; secrets.password = p.join(':'); headers.splice(authAt, 1); } catch { /* leave the header */ }
    }
  }
  const contentType = (headers.find((h) => h.key.toLowerCase() === 'content-type')?.value ?? '').toLowerCase();
  const dropType = () => { const at = headers.findIndex((h) => h.key.toLowerCase() === 'content-type'); if (at >= 0) headers.splice(at, 1); };
  const encoded = urlencode.map((v) => { const eq = v.indexOf('='); return eq < 0 ? encodeURIComponent(v) : `${v.slice(0, eq)}=${encodeURIComponent(v.slice(eq + 1))}`; });
  const body = [...data, ...encoded].join('&');

  if (get) { url += (url.includes('?') ? '&' : '?') + body; state.bodyType = 'none'; }
  else if (parts.length) { state.bodyType = 'multipart'; state.multipart = withBlank(parts); dropType(); }
  else if (binaryFile) { state.bodyType = 'binary'; state.binaryName = binaryFile.split(/[\\/]/).pop() ?? binaryFile; }
  else if (data.length || urlencode.length) {
    const looksJson = json || /json/.test(contentType) || (!contentType && /^\s*[[{]/.test(body) && (() => { try { JSON.parse(body); return true; } catch { return false; } })());
    if (looksJson) {
      let parsedBody: any; try { parsedBody = JSON.parse(body); } catch { /* keep as text */ }
      if (parsedBody && typeof parsedBody === 'object' && typeof parsedBody.query === 'string' && /graphql/i.test(url)) {
        state.bodyType = 'graphql'; state.graphqlQuery = parsedBody.query; state.graphqlVariables = JSON.stringify(parsedBody.variables ?? {}, null, 2);
      } else { state.bodyType = 'json'; state.bodyContent = parsedBody !== undefined ? JSON.stringify(parsedBody, null, 2) : body; }
      if (/^application\/json\s*(;.*)?$/.test(contentType)) dropType();
    } else if (/xml/.test(contentType)) { state.bodyType = 'xml'; state.bodyContent = body; }
    else if (!contentType || /x-www-form-urlencoded/.test(contentType)) {
      state.bodyType = 'form';
      state.form = withBlank(body.split('&').filter(Boolean).map((p) => { const eq = p.indexOf('='); const d = (x: string) => { try { return decodeURIComponent(x.replace(/\+/g, ' ')); } catch { return x; } }; return row(d(eq < 0 ? p : p.slice(0, eq)), eq < 0 ? '' : d(p.slice(eq + 1))); }));
      dropType();
    } else { state.bodyType = 'text'; state.bodyContent = body; }
  } else state.bodyType = 'none';

  state.method = method || (get ? 'GET' : state.bodyType !== 'none' ? 'POST' : 'GET');
  state.url = url;
  state.params = paramsFromUrl(url);
  state.headers = withBlank(headers);
  return { state, secrets, notes };
}

/* ---------------------------------------- code export ---------------------------------------- */

export type CodeTarget = 'curl' | 'fetch' | 'python' | 'httpie' | 'axios' | 'go' | 'java' | 'csharp' | 'php';
export const CODE_TARGETS: { value: CodeTarget; label: string; language: string; ext: string }[] = [
  { value: 'curl', label: 'cURL', language: 'shell', ext: 'sh' },
  { value: 'fetch', label: 'JavaScript fetch', language: 'javascript', ext: 'js' },
  { value: 'axios', label: 'JavaScript axios', language: 'javascript', ext: 'js' },
  { value: 'python', label: 'Python requests', language: 'python', ext: 'py' },
  { value: 'go', label: 'Go net/http', language: 'go', ext: 'go' },
  { value: 'java', label: 'Java HttpClient', language: 'java', ext: 'java' },
  { value: 'csharp', label: 'C# HttpClient', language: 'csharp', ext: 'cs' },
  { value: 'php', label: 'PHP cURL', language: 'php', ext: 'php' },
  { value: 'httpie', label: 'HTTPie', language: 'shell', ext: 'sh' },
];
/** The generators shared with the Request to Code tool, which take a plain request description. */
const SHARED: Partial<Record<CodeTarget, (r: HttpRequest) => string>> = { axios: (r) => toAxios(r), go: toGo, java: toJava, csharp: toCsharp, php: toPhp };
/** A built request as the shared generators want it. Files are referred to by name. */
export function asHttpRequest(b: Built, o: { follow?: boolean; verifyTls?: boolean; timeout?: number } = {}): HttpRequest {
  return {
    method: b.method, url: b.url, headers: b.headers,
    ...(b.multipart ? { form: b.multipart.map((p): [string, string] => [p.name, p.file ? `@${p.filename ?? 'file'}${p.contentType ? `;type=${p.contentType}` : ''}` : p.value ?? '']) }
      : b.bytes ? { bodyFile: (b.bytes as File).name || 'body.bin' } : b.body !== undefined && b.body !== '' ? { body: b.body } : {}),
    ...(o.follow !== undefined ? { followRedirects: o.follow } : {}), ...(o.verifyTls === false ? { insecure: true } : {}), ...(o.timeout ? { timeout: o.timeout } : {}),
  };
}
const sh = (s: string) => (/^[A-Za-z0-9_\-.,:/@%+=]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);
const py = (s: string) => JSON.stringify(s);
const pyValue = (v: unknown, indent = 0): string => {
  const pad = '    '.repeat(indent + 1); const end = '    '.repeat(indent);
  if (v === null) return 'None'; if (v === true) return 'True'; if (v === false) return 'False';
  if (typeof v === 'string') return py(v); if (typeof v === 'number') return String(v);
  if (Array.isArray(v)) return v.length ? `[\n${v.map((x) => pad + pyValue(x, indent + 1)).join(',\n')},\n${end}]` : '[]';
  const e = Object.entries(v as object);
  return e.length ? `{\n${e.map(([k, x]) => `${pad}${py(k)}: ${pyValue(x, indent + 1)}`).join(',\n')},\n${end}}` : '{}';
};

/** Source code that sends the same request. Files are written as paths to fill in. */
export function toCode(b: Built, target: CodeTarget, o: { follow?: boolean; verifyTls?: boolean; timeout?: number } = {}): string {
  const shared = SHARED[target];
  if (shared) return shared(asHttpRequest(b, o));
  const headers = b.headers;
  const fileNote = b.bytes ? ((b.bytes as File).name || 'body.bin') : '';
  if (target === 'curl') {
    const lines = [`curl ${b.method === 'GET' && !b.body ? '' : b.method === 'HEAD' ? '-I ' : `-X ${b.method} `}${sh(b.url)}`];
    if (o.follow) lines.push('-L'); if (o.verifyTls === false) lines.push('-k');
    for (const [k, v] of headers) lines.push(`-H ${sh(`${k}: ${v}`)}`);
    if (b.multipart) for (const p of b.multipart) lines.push(p.file ? `-F ${sh(`${p.name}=@${p.filename}${p.contentType ? `;type=${p.contentType}` : ''}`)}` : `--form-string ${sh(`${p.name}=${p.value ?? ''}`)}`);
    else if (b.bytes) lines.push(`--data-binary ${sh(`@${fileNote}`)}`);
    else if (b.body !== undefined && b.body !== '') lines.push(`--data-raw ${sh(b.body)}`);
    return lines.join(' \\\n  ');
  }
  if (target === 'httpie') {
    const lines = [`http ${o.follow ? '--follow ' : ''}${o.verifyTls === false ? '--verify=no ' : ''}${b.multipart ? '--multipart ' : ''}${b.method} ${sh(b.url)}`];
    for (const [k, v] of headers) lines.push(sh(`${k}:${v}`));
    if (b.multipart) for (const p of b.multipart) lines.push(p.file ? sh(`${p.name}@${p.filename}`) : sh(`${p.name}=${p.value ?? ''}`));
    else if (b.bytes) lines[0] += ` < ${sh(fileNote)}`;
    else if (b.body) lines.push(`--raw ${sh(b.body)}`);
    return lines.join(' \\\n  ');
  }
  if (target === 'fetch') {
    const init: string[] = [`  method: ${JSON.stringify(b.method)},`];
    if (headers.length) init.push(`  headers: ${JSON.stringify(Object.fromEntries(headers), null, 2).replace(/\n/g, '\n  ')},`);
    let pre = '';
    if (b.multipart) {
      pre = `const form = new FormData();\n${b.multipart.map((p) => (p.file ? `form.append(${JSON.stringify(p.name)}, fileInput.files[0], ${JSON.stringify(p.filename)}); // choose the file` : `form.append(${JSON.stringify(p.name)}, ${JSON.stringify(p.value ?? '')});`)).join('\n')}\n\n`;
      init.push('  body: form,');
    } else if (b.bytes) init.push(`  body: file, // the contents of ${fileNote}`);
    else if (b.body) {
      let asJson: unknown; const isJson = /json/i.test(getHeader(headers, 'Content-Type') ?? '');
      if (isJson) { try { asJson = JSON.parse(b.body); } catch { /* raw */ } }
      init.push(asJson !== undefined ? `  body: JSON.stringify(${JSON.stringify(asJson, null, 2).replace(/\n/g, '\n  ')}),` : `  body: ${JSON.stringify(b.body)},`);
    }
    if (o.follow === false) init.push(`  redirect: 'manual',`);
    return `${pre}const response = await fetch(${JSON.stringify(b.url)}, {\n${init.join('\n')}\n});\nconsole.log(response.status, await response.text());`;
  }
  // python
  const args: string[] = [py(b.method), py(b.url)];
  const pre: string[] = ['import requests', ''];
  if (headers.length) { pre.push(`headers = ${pyValue(Object.fromEntries(headers))}`); args.push('headers=headers'); }
  if (b.multipart) {
    pre.push(`files = [\n${b.multipart.map((p) => (p.file ? `    (${py(p.name)}, (${py(p.filename ?? 'file')}, open(${py(p.filename ?? 'file')}, "rb"), ${py(p.contentType ?? 'application/octet-stream')})),` : `    (${py(p.name)}, (None, ${py(p.value ?? '')})),`)).join('\n')}\n]`);
    args.push('files=files');
  } else if (b.bytes) { pre.push(`data = open(${py(fileNote)}, "rb")`); args.push('data=data'); }
  else if (b.body) {
    let asJson: unknown; const isJson = /json/i.test(getHeader(headers, 'Content-Type') ?? '');
    if (isJson) { try { asJson = JSON.parse(b.body); } catch { /* raw */ } }
    if (asJson !== undefined && asJson !== null && typeof asJson === 'object') { pre.push(`payload = ${pyValue(asJson)}`); args.push('json=payload'); }
    else { pre.push(`data = ${py(b.body)}`); args.push('data=data.encode("utf-8")'); }
  }
  if (o.timeout) args.push(`timeout=${o.timeout}`);
  if (o.follow === false) args.push('allow_redirects=False');
  if (o.verifyTls === false) args.push('verify=False');
  return `${pre.join('\n')}\n\nresponse = requests.request(${args.join(', ')})\nprint(response.status_code)\nprint(response.text)`;
}

/* ---------------------------------------- response tests ---------------------------------------- */

export const TEST_TYPES: { value: TestRow['type']; label: string; target: string; expected: string }[] = [
  { value: 'status', label: 'Status is', target: '', expected: '200, 2xx or 200-299' },
  { value: 'time', label: 'Time under (ms)', target: '', expected: '500' },
  { value: 'header', label: 'Header contains', target: 'Header name', expected: 'Text (empty: header exists)' },
  { value: 'body', label: 'Body contains', target: '', expected: 'Text' },
  { value: 'jsonpath', label: 'JSONPath equals', target: '$.data.id', expected: 'Value (JSON or text)' },
  { value: 'jsonpath-exists', label: 'JSONPath exists', target: '$.data.items[0]', expected: '' },
];
export interface TestResult { id: string; label: string; pass: boolean; actual: string }

function statusMatches(status: number, spec: string): boolean {
  return spec.split(',').map((p) => p.trim()).filter(Boolean).some((p) => {
    if (/^\dxx$/i.test(p)) return Math.floor(status / 100) === Number(p[0]);
    const range = p.match(/^(\d{3})\s*-\s*(\d{3})$/);
    if (range) return status >= Number(range[1]) && status <= Number(range[2]);
    return status === Number(p);
  });
}
const short = (v: unknown) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s === undefined ? 'undefined' : s.length > 160 ? `${s.slice(0, 160)}...` : s; };
const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object); const kb = Object.keys(b as object);
  return ka.length === kb.length && ka.every((k) => same((a as any)[k], (b as any)[k]));
};

/** Run the enabled tests against a response. `resolve` fills {{variables}} in targets and expected values. */
export function runTests(tests: TestRow[], res: ResponseData, resolve: (s: string) => string = (s) => s): TestResult[] {
  const active = tests.filter((t) => t.enabled);
  if (!active.length) return [];
  const contentType = getHeader(res.headers, 'content-type') ?? '';
  let text: string | undefined; let json: unknown; let jsonError = '';
  const bodyText = () => (text ??= decodeBody(res.body, contentType));
  const bodyJson = () => { if (json === undefined && !jsonError) { try { json = JSON.parse(bodyText()); } catch { jsonError = 'The body is not JSON'; } } return json; };
  return active.map((t) => {
    const target = resolve(t.target).trim(); const expected = resolve(t.expected);
    const label = `${TEST_TYPES.find((x) => x.value === t.type)?.label ?? t.type}${target ? ` ${target}` : ''}${expected && t.type !== 'jsonpath-exists' ? ` ${t.type === 'jsonpath' ? '= ' : ''}${expected}` : ''}`;
    try {
      switch (t.type) {
        case 'status': return { id: t.id, label, pass: statusMatches(res.status, expected || '2xx'), actual: String(res.status) };
        case 'time': return { id: t.id, label, pass: res.elapsed < Number(expected), actual: `${Math.round(res.elapsed)} ms` };
        case 'header': {
          const values = res.headers.filter(([k]) => k.toLowerCase() === target.toLowerCase()).map(([, v]) => v);
          return { id: t.id, label, pass: values.some((v) => v.toLowerCase().includes(expected.toLowerCase())), actual: values.length ? values.join(', ') : 'header not present' };
        }
        case 'body': return { id: t.id, label, pass: bodyText().includes(expected), actual: `${res.size} bytes` };
        case 'jsonpath': case 'jsonpath-exists': {
          const doc = bodyJson();
          if (jsonError) return { id: t.id, label, pass: false, actual: jsonError };
          const found = JSONPath({ path: target.startsWith('$') ? target : `$.${target}`, json: doc as any, wrap: true }) as unknown[];
          if (t.type === 'jsonpath-exists') return { id: t.id, label, pass: found.length > 0, actual: found.length ? short(found[0]) : 'no match' };
          if (!found.length) return { id: t.id, label, pass: false, actual: 'no match' };
          let want: unknown = expected; try { want = JSON.parse(expected); } catch { /* compare as text */ }
          const pass = found.some((v) => same(v, want) || (typeof v !== 'object' && String(v) === expected));
          return { id: t.id, label, pass, actual: short(found.length === 1 ? found[0] : found) };
        }
      }
    } catch (e) { return { id: t.id, label, pass: false, actual: (e as Error).message }; }
    return { id: t.id, label, pass: false, actual: 'Unknown test' };
  });
}

/* ---------------------------------------- Postman v2.1 ---------------------------------------- */

export interface Folder { id: string; name: string }
export type ItemKind = 'http' | 'grpc' | 'ws' | 'sse';
export interface SavedRequest {
  id: string; folderId: string | null; name: string; request: RequestState;
  /** What kind of step this is. Absent means an HTTP request (REST or GraphQL). */
  kind?: ItemKind;
  /** For gRPC, WebSocket and SSE items: that screen's own settings, without secret values. `request` then only carries the name, a method label and the address for the list. */
  payload?: Record<string, any>;
  /** Auth-tab fields that hold a {{variable}} reference (never a literal secret), so a saved request can authenticate in a run. */
  authRefs?: Partial<Secrets>;
}
export interface LocalCollection { folders: Folder[]; requests: SavedRequest[] }
const SCHEMA = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';
const kv = (list: Row[]) => list.filter((r) => r.key).map((r) => ({ key: r.key, value: r.value, ...(r.enabled ? {} : { disabled: true }) }));
const LANG: Partial<Record<BodyType, string>> = { json: 'json', text: 'text', xml: 'xml' };

function postmanRequest(s: RequestState) {
  const [, host = ''] = s.url.match(/^(?:[a-z][a-z0-9+.-]*:\/\/)?([^/?#]*)/i) ?? [];
  const request: Record<string, any> = {
    method: s.method, header: kv(s.headers),
    url: { raw: s.url, ...(/^https?:/i.test(s.url) ? { protocol: s.url.split(':')[0] } : {}), host: host.split('.'), path: s.url.replace(/^(?:[a-z][a-z0-9+.-]*:\/\/)?[^/?#]*/i, '').split(/[?#]/)[0].split('/').filter(Boolean), query: kv(s.params) },
  };
  const m = s.authMeta;
  const pair = (o: Record<string, string>) => Object.entries(o).map(([key, value]) => ({ key, value, type: 'string' }));
  if (s.authType === 'bearer') request.auth = { type: 'bearer', bearer: pair({ token: '' }) };
  else if (s.authType === 'basic') request.auth = { type: 'basic', basic: pair({ username: m.username, password: '' }) };
  else if (s.authType === 'apikey') request.auth = { type: 'apikey', apikey: pair({ key: m.keyName, value: '', in: m.keyIn }) };
  else if (s.authType === 'oauth2') request.auth = { type: 'oauth2', oauth2: pair({ grant_type: 'client_credentials', accessTokenUrl: m.tokenUrl, clientId: m.clientId, clientSecret: '', scope: m.scope, client_authentication: m.clientAuth === 'basic' ? 'header' : 'body' }) };
  else if (s.authType === 'awsv4') request.auth = { type: 'awsv4', awsv4: pair({ accessKey: '', secretKey: '', region: m.awsRegion, service: m.awsService }) };
  if (s.bodyType === 'form') request.body = { mode: 'urlencoded', urlencoded: kv(s.form) };
  else if (s.bodyType === 'multipart') request.body = { mode: 'formdata', formdata: s.multipart.filter((r) => r.key).map((r) => (r.kind === 'file' ? { key: r.key, type: 'file', src: r.fileName ?? '' } : { key: r.key, value: r.value, type: 'text' })) };
  else if (s.bodyType === 'binary') request.body = { mode: 'file', file: { src: s.binaryName } };
  else if (s.bodyType === 'graphql') request.body = { mode: 'graphql', graphql: { query: s.graphqlQuery, variables: s.graphqlVariables } };
  else if (s.bodyType !== 'none') request.body = { mode: 'raw', raw: s.bodyContent, options: { raw: { language: LANG[s.bodyType] ?? 'text' } } };
  return request;
}

/** A Postman Collection v2.1 document. Secret values are left empty. */
export function toPostman(c: LocalCollection, name = 'Devvy REST collection') {
  const item = (r: SavedRequest) => ({ name: r.name, request: postmanRequest(splitSecrets(r.request).stored) });
  return {
    info: { name, schema: SCHEMA },
    item: [
      ...c.folders.map((f) => ({ name: f.name, item: c.requests.filter((r) => r.folderId === f.id).map(item) })),
      ...c.requests.filter((r) => !r.folderId || !c.folders.some((f) => f.id === r.folderId)).map(item),
    ],
  };
}

const fromKv = (list: any): Row[] => withBlank((Array.isArray(list) ? list : []).filter((x) => x && x.key != null).map((x: any) => ({ id: rid(), key: String(x.key), value: String(x.value ?? ''), enabled: !x.disabled })));
function fromPostmanRequest(req: any): RequestState {
  const s = defaultState();
  if (typeof req === 'string') { s.url = req; s.params = paramsFromUrl(req); return s; }
  s.method = String(req.method ?? 'GET').toUpperCase();
  const raw = typeof req.url === 'string' ? req.url : req.url?.raw ?? '';
  s.url = raw;
  s.params = Array.isArray(req.url?.query) ? fromKv(req.url.query) : paramsFromUrl(raw);
  s.url = urlWithParams(raw, s.params);
  s.headers = Array.isArray(req.header) ? fromKv(req.header) : [emptyRow()];
  const a = req.auth; const get = (list: any, key: string) => (Array.isArray(list) ? String(list.find((x: any) => x.key === key)?.value ?? '') : String(list?.[key] ?? ''));
  const types: Record<string, AuthType> = { bearer: 'bearer', basic: 'basic', apikey: 'apikey', oauth2: 'oauth2', awsv4: 'awsv4' };
  if (a?.type && types[a.type]) {
    s.authType = types[a.type];
    if (a.type === 'basic') s.authMeta.username = get(a.basic, 'username');
    if (a.type === 'apikey') { s.authMeta.keyName = get(a.apikey, 'key') || 'X-API-Key'; s.authMeta.keyIn = get(a.apikey, 'in') === 'query' ? 'query' : 'header'; }
    if (a.type === 'oauth2') { s.authMeta.tokenUrl = get(a.oauth2, 'accessTokenUrl'); s.authMeta.clientId = get(a.oauth2, 'clientId'); s.authMeta.scope = get(a.oauth2, 'scope'); s.authMeta.clientAuth = get(a.oauth2, 'client_authentication') === 'header' ? 'basic' : 'body'; }
    if (a.type === 'awsv4') { s.authMeta.awsRegion = get(a.awsv4, 'region') || 'us-east-1'; s.authMeta.awsService = get(a.awsv4, 'service') || 'execute-api'; }
  }
  const b = req.body;
  if (!b || !b.mode) s.bodyType = 'none';
  else if (b.mode === 'urlencoded') { s.bodyType = 'form'; s.form = fromKv(b.urlencoded); }
  else if (b.mode === 'formdata') { s.bodyType = 'multipart'; s.multipart = withBlank((b.formdata ?? []).filter((x: any) => x?.key != null).map((x: any) => ({ id: rid(), key: String(x.key), value: x.type === 'file' ? '' : String(x.value ?? ''), enabled: !x.disabled, kind: x.type === 'file' ? 'file' : 'text', fileName: x.type === 'file' ? String(Array.isArray(x.src) ? x.src[0] ?? '' : x.src ?? '').split(/[\\/]/).pop() : undefined }))); }
  else if (b.mode === 'file') { s.bodyType = 'binary'; s.binaryName = String(b.file?.src ?? '').split(/[\\/]/).pop() ?? ''; }
  else if (b.mode === 'graphql') { s.bodyType = 'graphql'; s.graphqlQuery = String(b.graphql?.query ?? ''); s.graphqlVariables = typeof b.graphql?.variables === 'string' ? b.graphql.variables || '{}' : JSON.stringify(b.graphql?.variables ?? {}, null, 2); }
  else { const lang = b.options?.raw?.language; s.bodyType = lang === 'xml' ? 'xml' : lang === 'text' || lang === 'html' || lang === 'javascript' ? 'text' : 'json'; s.bodyContent = String(b.raw ?? ''); if (!lang && s.bodyContent.trim() && !/^\s*[[{"]/.test(s.bodyContent)) s.bodyType = 'text'; }
  return s;
}

/**
 * Read a Postman Collection (v2.0 or v2.1). Nested folders are flattened to "Parent / Child".
 * Secret values in the file are dropped: they would otherwise be written to disk here.
 */
export function fromPostman(doc: any): { collection: LocalCollection; name: string; skippedSecrets: number } {
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.item)) throw new Error('This is not a Postman collection: it has no "item" list. Export the collection from Postman as Collection v2.1.');
  const collection: LocalCollection = { folders: [], requests: [] };
  let skippedSecrets = 0;
  const walk = (items: any[], folderId: string | null, prefix: string) => {
    for (const it of items) {
      if (!it || typeof it !== 'object') continue;
      if (Array.isArray(it.item)) {
        const folder = { id: rid(), name: `${prefix}${it.name ?? 'Folder'}` };
        collection.folders.push(folder);
        walk(it.item, folder.id, `${folder.name} / `);
      } else if (it.request) {
        const { stored, rowSecrets } = splitSecrets(fromPostmanRequest(it.request));
        skippedSecrets += Object.keys(rowSecrets).length;
        const a = typeof it.request === 'object' ? it.request.auth : null;
        if (a?.type && Array.isArray(a[a.type]) && a[a.type].some((x: any) => /token|password|secret|value|accessKey/i.test(x.key) && x.value && !/\{\{.+\}\}/.test(String(x.value)))) skippedSecrets++;
        collection.requests.push({ id: rid(), folderId, name: String(it.name ?? stored.url ?? 'Request'), request: { ...stored, name: String(it.name ?? '') } });
      }
    }
  };
  walk(doc.item, null, '');
  return { collection, name: String(doc.info?.name ?? 'Imported collection'), skippedSecrets };
}

/* ---------------------------------------- local collection and history ---------------------------------------- */

const COLLECTION_KEY = 'devvy:rest:collection';
const HISTORY_KEY = 'devvy:rest:history';
const HISTORY_MAX = 100;
export interface HistoryEntry { id: string; at: number; method: string; url: string; status: number; elapsed: number; size: number; request: RequestState }

const read = <T,>(key: string, fallback: T): T => { try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; } };
const write = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };

export function loadCollection(): LocalCollection {
  const c = read<any>(COLLECTION_KEY, null);
  return { folders: Array.isArray(c?.folders) ? c.folders : [], requests: Array.isArray(c?.requests) ? c.requests : [] };
}
/** Stores the collection with every secret value removed. */
/** Fired on `window` after the collection was stored, so an open REST API Tester shows steps saved from another screen. */
export const COLLECTION_EVENT = 'devvy:rest:collection';
export function saveCollection(c: LocalCollection): boolean {
  const ok = saveCollectionQuietly(c);
  try { window.dispatchEvent(new Event(COLLECTION_EVENT)); } catch { /* no window */ }
  return ok;
}
function saveCollectionQuietly(c: LocalCollection): boolean {
  return write(COLLECTION_KEY, { folders: c.folders, requests: c.requests.map((r) => ({ ...r, request: splitSecrets(r.request).stored, ...(r.authRefs ? { authRefs: authRefsOf(r.authRefs) } : {}) })) });
}
const PURE_REF = /^\s*(\{\{\s*[A-Za-z_][\w.-]*\s*\}\}\s*)+$/;
/** The auth fields that are nothing but {{variable}} references. Literal secrets are never returned. */
export function authRefsOf(secrets: Partial<Secrets>): Partial<Secrets> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(secrets)) if (k !== 'rows' && typeof v === 'string' && PURE_REF.test(v)) out[k] = v.trim();
  return out as Partial<Secrets>;
}

/* Collection variables: shared by every request of the collection, below the environment in precedence. */
const COLLECTION_VARS_KEY = 'devvy:rest:collection-vars';
const memoryVars: Record<string, string> = {};
const SECRET_VAR_NAME = /(token|secret|password|passwd|api[-_]?key|apikey|authorization|credential|cookie|session|signature|private)/i;
/** Whole words that mark a credential, matched as a word of the name so that "monkey" or "author" are not caught. */
const SECRET_VAR_WORD = new Set(['key', 'keys', 'auth', 'bearer', 'pwd', 'pass', 'creds', 'jwt']);
/** Variables with names that look like credentials are kept in memory only, like other secrets. */
export const isSecretVarName = (name: string) => {
  const n = String(name ?? '');
  if (SECRET_VAR_NAME.test(n)) return true;
  // "apiKey" -> api key, "x-api-key" -> x api key, "AUTH_HEADER" -> auth header
  return n.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).some((w) => SECRET_VAR_WORD.has(w));
};
export function loadCollectionVars(): Record<string, string> {
  const stored = read<any>(COLLECTION_VARS_KEY, {});
  return { ...(stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {}), ...memoryVars };
}
export function saveCollectionVars(vars: Record<string, string>): void {
  for (const k of Object.keys(memoryVars)) delete memoryVars[k];
  const disk: Record<string, string> = {};
  for (const [k, v] of Object.entries(vars)) { if (isSecretVarName(k)) memoryVars[k] = String(v); else disk[k] = String(v); }
  write(COLLECTION_VARS_KEY, disk);
}
export const loadHistory = (): HistoryEntry[] => { const h = read<any>(HISTORY_KEY, []); return Array.isArray(h) ? h : []; };
/** The entry as it is stored: no secret values, and no large bodies. */
export function historyEntry(state: RequestState, res: Pick<ResponseData, 'status' | 'elapsed' | 'size'>, at = Date.now()): HistoryEntry {
  const { stored } = splitSecrets(state);
  const request = { ...stored, bodyContent: stored.bodyContent.length > 100_000 ? '' : stored.bodyContent };
  return { id: rid(), at, method: stored.method, url: scrubUrl(stored.url), status: res.status, elapsed: Math.round(res.elapsed), size: res.size, request };
}
export function saveHistory(list: HistoryEntry[]): HistoryEntry[] {
  const trimmed = list.slice(0, HISTORY_MAX);
  if (!write(HISTORY_KEY, trimmed)) write(HISTORY_KEY, trimmed.slice(0, 20));
  return trimmed;
}
