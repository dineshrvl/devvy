/** A plain description of an HTTP request, shared by the code generators and the HTTP client. */
export interface HttpRequest {
  method: string;
  url: string;
  headers: [string, string][];
  body?: string;
  /** multipart/form-data fields; a value starting with @ is a file path. */
  form?: [string, string][];
  /** A file sent as the whole body (curl --data-binary @file). */
  bodyFile?: string;
  auth?: { user: string; pass: string };
  insecure?: boolean;
  followRedirects?: boolean;
  compressed?: boolean;
  /** Whole-request time limit in seconds (curl --max-time). */
  timeout?: number;
  /** Proxy address (curl --proxy). */
  proxy?: string;
  /** Set by parseCurl: options that could not be carried over, as the user wrote them. */
  skipped?: string[];
  /** Set by parseCurl: sentences to show the user about anything that was left out or changed. */
  warnings?: string[];
}

/** Split a shell command line into words, honouring quotes, escapes and line continuations. */
export function shellSplit(cmd: string): string[] {
  const out: string[] = [];
  let cur = '', has = false, i = 0;
  const s = cmd.replace(/\\\r?\n/g, ' ').replace(/[`^]\r?\n/g, ' ');
  while (i < s.length) {
    const c = s[i];
    if (c === "'") {
      has = true;
      const end = s.indexOf("'", i + 1);
      if (end < 0) throw new Error('A single quote is never closed.');
      cur += s.slice(i + 1, end); i = end + 1;
    } else if (c === '$' && s[i + 1] === "'") {
      // ANSI-C quoting: $'...' with backslash escapes
      has = true; i += 2;
      const map: Record<string, string> = { n: '\n', t: '\t', r: '\r', '\\': '\\', "'": "'", '"': '"' };
      while (i < s.length && s[i] !== "'") {
        if (s[i] === '\\' && i + 1 < s.length) { cur += map[s[i + 1]] ?? s[i + 1]; i += 2; } else cur += s[i++];
      }
      if (i >= s.length) throw new Error('A quote is never closed.');
      i++;
    } else if (c === '"') {
      has = true; i++;
      while (i < s.length && s[i] !== '"') {
        if (s[i] === '\\' && i + 1 < s.length && '"\\$`'.includes(s[i + 1])) { cur += s[i + 1]; i += 2; } else cur += s[i++];
      }
      if (i >= s.length) throw new Error('A double quote is never closed.');
      i++;
    } else if (c === '\\' && i + 1 < s.length) { cur += s[i + 1]; has = true; i += 2; }
    else if (/\s/.test(c)) { if (has || cur) out.push(cur); cur = ''; has = false; i++; }
    else { cur += c; i++; }
  }
  if (has || cur) out.push(cur);
  return out;
}

/** Short curl options and the long names they stand for. */
const SHORT: Record<string, string> = {
  X: 'request', H: 'header', d: 'data', F: 'form', u: 'user', A: 'user-agent', e: 'referer', b: 'cookie', o: 'output', m: 'max-time', x: 'proxy',
  c: 'cookie-jar', w: 'write-out', E: 'cert', T: 'upload-file', U: 'proxy-user', K: 'config', r: 'range', C: 'continue-at', y: 'speed-time',
  Y: 'speed-limit', z: 'time-cond', t: 'telnet-option', P: 'ftp-port', Q: 'quote', D: 'dump-header',
  s: 'silent', S: 'show-error', v: 'verbose', i: 'include', I: 'head', k: 'insecure', L: 'location', G: 'get', f: 'fail', O: 'remote-name',
  J: 'remote-header-name', N: 'no-buffer', g: 'globoff', '#': 'progress-bar', 0: 'http1.0', 1: 'tlsv1', 2: 'sslv2', 3: 'sslv3', 4: 'ipv4', 6: 'ipv6',
  a: 'append', B: 'use-ascii', l: 'list-only', n: 'netrc', q: 'disable', R: 'remote-time', j: 'junk-session-cookies', p: 'proxytunnel', Z: 'parallel',
};
/** Options that take a value. Needed so the value of an option that is not translated is not mistaken for the URL. */
const TAKES_VALUE = new Set(['request', 'header', 'data', 'data-ascii', 'data-raw', 'data-binary', 'data-urlencode', 'json', 'form', 'form-string', 'user', 'user-agent', 'referer',
  'cookie', 'oauth2-bearer', 'url', 'url-query', 'max-time', 'proxy', 'upload-file', 'range',
  'output', 'connect-timeout', 'cookie-jar', 'write-out', 'retry', 'retry-delay', 'retry-max-time', 'cacert', 'capath', 'cert', 'cert-type', 'key', 'key-type', 'pass',
  'resolve', 'connect-to', 'limit-rate', 'max-redirs', 'proxy-user', 'proxy-header', 'noproxy', 'preproxy', 'config', 'interface', 'continue-at', 'speed-time', 'speed-limit',
  'time-cond', 'telnet-option', 'ftp-port', 'quote', 'dump-header', 'ciphers', 'tls-max', 'tls13-ciphers', 'curves', 'unix-socket', 'abstract-unix-socket', 'dns-servers',
  'doh-url', 'max-filesize', 'expect100-timeout', 'keepalive-time', 'local-port', 'stderr', 'trace', 'trace-ascii', 'output-dir', 'aws-sigv4', 'request-target', 'hsts',
  'alt-svc', 'etag-save', 'etag-compare', 'netrc-file', 'variable', 'rate', 'proxy-cacert', 'proxy-cert', 'proxy-key', 'pinnedpubkey', 'crlfile', 'engine', 'delegation',
  'login-options', 'happy-eyeballs-timeout-ms', 'service-name', 'socks4', 'socks4a', 'socks5', 'socks5-hostname', 'proto', 'proto-default', 'proto-redir', 'haproxy-clientip', 'libcurl']);
/** Options that only change what curl prints or where it saves the response. They do not change the request, so leaving them out loses nothing. */
const OUTPUT_ONLY = new Set(['silent', 'show-error', 'verbose', 'include', 'output', 'remote-name', 'remote-name-all', 'remote-header-name', 'write-out', 'progress-bar',
  'no-progress-meter', 'fail', 'fail-with-body', 'fail-early', 'no-buffer', 'trace', 'trace-ascii', 'trace-time', 'trace-ids', 'dump-header', 'stderr', 'disable',
  'create-dirs', 'output-dir', 'remove-on-error', 'styled-output', 'no-styled-output', 'remote-time', 'no-clobber', 'clobber', 'basic', 'libcurl']);

const hasHeader = (h: [string, string][], name: string) => h.some(([k]) => k.toLowerCase() === name.toLowerCase());
export const getHeader = (h: [string, string][], name: string) => h.find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];

/**
 * Parse a curl command line. Supports the options people actually paste from docs and browser dev tools.
 * Options that cannot be carried over are named in `skipped` and explained in `warnings`; the request is still returned.
 */
export function parseCurl(cmd: string): HttpRequest {
  const words = shellSplit(cmd.trim());
  let i = 0;
  while (i < words.length && words[i] !== 'curl' && !/[\\/]curl(\.exe)?$/.test(words[i]) && words[i] !== 'curl.exe') i++;
  if (i >= words.length) throw new Error('This does not look like a curl command. It should start with "curl".');
  i++;
  const req: HttpRequest = { method: '', url: '', headers: [] };
  const data: string[] = [], query: string[] = [], skipped: string[] = [], warnings: string[] = [], extra: string[] = [];
  let get = false, json = false, head = false, upload = false;
  const urlencode = (v: string, shown: string): string | undefined => {
    const eq = v.indexOf('=');
    if (eq < 0 && v.includes('@')) { warnings.push(`${shown} ${v} reads its value from a file, which cannot be imported. Add the value by hand.`); return undefined; }
    return eq > 0 ? `${v.slice(0, eq)}=${encodeURIComponent(v.slice(eq + 1))}` : encodeURIComponent(eq === 0 ? v.slice(1) : v);
  };
  /** Apply one option. `shown` is how the user wrote it; `val` reads its value. */
  const apply = (name: string, shown: string, val: () => string) => {
    switch (name) {
      case 'request': req.method = val().toUpperCase(); break;
      case 'header': {
        const h = val(), c = h.indexOf(':');
        if (c > 0) req.headers.push([h.slice(0, c).trim(), h.slice(c + 1).trim()]);
        else if (h.endsWith(';')) req.headers.push([h.slice(0, -1).trim(), '']);
        else if (h.startsWith('@')) warnings.push(`${shown} ${h} reads headers from a file, which cannot be imported. Add them by hand.`);
        break;
      }
      case 'data': case 'data-ascii': case 'data-binary': { const v = val(); if (v.startsWith('@') && v.length > 1) req.bodyFile = v.slice(1); else data.push(v); break; }
      case 'data-raw': data.push(val()); break;
      case 'data-urlencode': { const v = urlencode(val(), shown); if (v !== undefined) data.push(v); break; }
      case 'url-query': { const raw = val(); const v = raw.startsWith('+') ? raw.slice(1) : urlencode(raw, shown); if (v !== undefined) query.push(v); break; }
      case 'json': json = true; data.push(val()); break;
      case 'form': case 'form-string': { const v = val(), eq = v.indexOf('='); (req.form ??= []).push(eq < 0 ? [v, ''] : [v.slice(0, eq), v.slice(eq + 1)]); break; }
      case 'user': { const v = val(), c = v.indexOf(':'); req.auth = c < 0 ? { user: v, pass: '' } : { user: v.slice(0, c), pass: v.slice(c + 1) }; break; }
      case 'user-agent': req.headers.push(['User-Agent', val()]); break;
      case 'referer': req.headers.push(['Referer', val()]); break;
      case 'cookie': {
        const v = val();
        if (v.includes('=')) req.headers.push(['Cookie', v]);
        else warnings.push(`${shown} ${v} reads cookies from a file, which cannot be imported. Add a Cookie header by hand.`);
        break;
      }
      case 'oauth2-bearer': req.headers.push(['Authorization', `Bearer ${val()}`]); break;
      case 'range': { const v = val(); req.headers.push(['Range', /^[a-z]+=/i.test(v) ? v : `bytes=${v}`]); break; }
      case 'url': { const v = val(); if (req.url) extra.push(v); else req.url = v; break; }
      case 'get': get = true; break;
      case 'head': head = true; break;
      case 'insecure': req.insecure = true; break;
      case 'location': req.followRedirects = true; break;
      case 'compressed': req.compressed = true; break;
      case 'max-time': {
        const v = val(), n = Number(v);
        if (isFinite(n) && n > 0) req.timeout = n; else warnings.push(`${shown} ${v} is not a number of seconds and was left out.`);
        break;
      }
      case 'proxy': req.proxy = val(); break;
      case 'upload-file': req.bodyFile = val(); upload = true; break;
      default:
        if (TAKES_VALUE.has(name)) val();
        if (!OUTPUT_ONLY.has(name)) { const label = shown === `--${name}` ? shown : `${shown} (--${name})`; if (!skipped.includes(label)) skipped.push(label); }
    }
  };
  const next = (flag: string) => { if (i + 1 >= words.length) throw new Error(`${flag} needs a value.`); return words[++i]; };
  for (; i < words.length; i++) {
    const w = words[i];
    if (w.startsWith('--') && w.length > 2) {
      const eq = w.indexOf('=');
      const name = (eq < 0 ? w : w.slice(0, eq)).slice(2), inline = eq < 0 ? undefined : w.slice(eq + 1);
      apply(name, `--${name}`, () => inline ?? next(`--${name}`));
    } else if (w.startsWith('-') && w.length > 1 && w !== '--') {
      // One or more short options in a cluster, such as -sSL or -XPOST. A value option takes the rest of the word, or the next word.
      for (let j = 1; j < w.length; j++) {
        const c = w[j], name = SHORT[c];
        if (!name) { if (!skipped.includes(`-${c}`)) skipped.push(`-${c}`); continue; }
        let took = false;
        apply(name, `-${c}`, () => { took = true; return j + 1 < w.length ? w.slice(j + 1) : next(`-${c}`); });
        if (took) break;
      }
    } else if (w === '--') continue;
    else if (!req.url) req.url = w;
    else extra.push(w);
  }
  if (!req.url) throw new Error('No URL was found in the command.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(req.url)) req.url = `http://${req.url}`;
  if (get && data.length) query.push(...data);
  else if (data.length) {
    if (req.bodyFile) warnings.push(`The command sends both a file (${req.bodyFile}) and inline data. Only the file was kept as the body.`);
    else req.body = data.join('&');
  }
  if (query.length) req.url += (req.url.includes('?') ? '&' : '?') + query.join('&');
  if (json) {
    if (!hasHeader(req.headers, 'Content-Type')) req.headers.push(['Content-Type', 'application/json']);
    if (!hasHeader(req.headers, 'Accept')) req.headers.push(['Accept', 'application/json']);
  } else if (req.body !== undefined && !hasHeader(req.headers, 'Content-Type')) req.headers.push(['Content-Type', 'application/x-www-form-urlencoded']);
  if (!req.method) req.method = head ? 'HEAD' : upload ? 'PUT' : req.body !== undefined || req.form || req.bodyFile ? 'POST' : 'GET';
  if (extra.length) warnings.push(`Only the first URL is used. Left out: ${extra.join(', ')}.`);
  if (skipped.length) { req.skipped = skipped; warnings.unshift(`${skipped.length === 1 ? 'This curl option has' : 'These curl options have'} no equivalent here and ${skipped.length === 1 ? 'was' : 'were'} left out: ${skipped.join(', ')}.`); }
  if (warnings.length) req.warnings = warnings;
  return req;
}

/* ---------- code generators ---------- */
const sq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
const js = (s: string) => JSON.stringify(s);
const py = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')}'`;
const isJson = (r: HttpRequest) => /json/i.test(getHeader(r.headers, 'Content-Type') ?? '');
function tryJson(r: HttpRequest): unknown | undefined {
  if (r.body === undefined || !isJson(r)) return undefined;
  try { return JSON.parse(r.body); } catch { return undefined; }
}
const indent = (s: string, n: number) => s.split('\n').map((l, i) => (i ? ' '.repeat(n) + l : l)).join('\n');
const basic = (a: { user: string; pass: string }) => btoa(unescape(encodeURIComponent(`${a.user}:${a.pass}`)));
const ms = (r: HttpRequest) => Math.round((r.timeout ?? 0) * 1000);
/** A comment line for generators whose library has no simple per-request proxy setting, so the proxy is never dropped without a word. */
const proxyNote = (r: HttpRequest, mark: string, how: string) => (r.proxy ? [`${mark} The curl command used the proxy ${r.proxy}. ${how}`] : []);
const withAuth = (r: HttpRequest): [string, string][] =>
  r.auth && !hasHeader(r.headers, 'Authorization') ? [...r.headers, ['Authorization', `Basic ${basic(r.auth)}`]] : r.headers;

export function toCurl(r: HttpRequest, o: { multiline?: boolean; long?: boolean } = {}): string {
  const L = o.long;
  const parts: string[] = [`curl${r.followRedirects ? (L ? ' --location' : ' -L') : ''}${r.insecure ? (L ? ' --insecure' : ' -k') : ''}${r.compressed ? ' --compressed' : ''}`];
  const impliedMethod = r.body !== undefined || r.form || r.bodyFile ? 'POST' : 'GET';
  if (r.method === 'HEAD') parts[0] += L ? ' --head' : ' -I';
  else if (r.method !== impliedMethod) parts.push(`${L ? '--request' : '-X'} ${r.method}`);
  parts.push(sq(r.url));
  if (r.auth) parts.push(`${L ? '--user' : '-u'} ${sq(`${r.auth.user}:${r.auth.pass}`)}`);
  if (r.timeout) parts.push(`${L ? '--max-time' : '-m'} ${r.timeout}`);
  if (r.proxy) parts.push(`${L ? '--proxy' : '-x'} ${sq(r.proxy)}`);
  for (const [k, v] of r.headers) {
    if (r.form && k.toLowerCase() === 'content-type') continue;
    parts.push(`${L ? '--header' : '-H'} ${sq(v === '' ? `${k};` : `${k}: ${v}`)}`);
  }
  if (r.form) for (const [k, v] of r.form) parts.push(`${L ? '--form' : '-F'} ${sq(`${k}=${v}`)}`);
  else if (r.bodyFile) parts.push(`--data-binary ${sq(`@${r.bodyFile}`)}`);
  else if (r.body !== undefined) parts.push(`--data-raw ${sq(r.body)}`);
  return parts.join(o.multiline === false ? ' ' : ' \\\n  ');
}

function jsFormLines(r: HttpRequest, name = 'form'): string[] {
  const lines = [`const ${name} = new FormData();`];
  for (const [k, v] of r.form ?? []) {
    lines.push(v.startsWith('@') ? `${name}.append(${js(k)}, fileInput.files[0]); // ${v.slice(1).split(';')[0]}` : `${name}.append(${js(k)}, ${js(v)});`);
  }
  return lines;
}

export function toFetch(r: HttpRequest, o: { style?: 'async' | 'then'; handle?: boolean } = {}): string {
  const headers = withAuth(r).filter(([k]) => !(r.form && k.toLowerCase() === 'content-type'));
  const pre: string[] = [], init: string[] = [];
  if (r.method !== 'GET') init.push(`method: ${js(r.method)}`);
  if (headers.length) init.push(`headers: ${indent(objLit(headers), 2)}`);
  const j = tryJson(r);
  if (r.form) { pre.push(...jsFormLines(r), ''); init.push('body: form'); }
  else if (j !== undefined) init.push(`body: JSON.stringify(${indent(JSON.stringify(j, null, 2), 2)})`);
  else if (r.bodyFile) init.push(`body: fileInput.files[0] /* ${r.bodyFile} */`);
  else if (r.body !== undefined) init.push(`body: ${js(r.body)}`);
  if (r.followRedirects === false) init.push(`redirect: 'manual'`);
  if (r.timeout) init.push(`signal: AbortSignal.timeout(${ms(r)})`);
  pre.unshift(...proxyNote(r, '//', 'fetch has no proxy option: set the proxy in the environment or the HTTP agent that runs this code.'));
  const call = `fetch(${js(r.url)}${init.length ? `, {\n  ${init.join(',\n  ')},\n}` : ''})`;
  const parse = o.handle === false ? '' : 'json';
  if (o.style === 'then') {
    return [...pre, `${call}`, ...(parse ? ['  .then((response) => {', '    if (!response.ok) throw new Error(`HTTP ${response.status}`);', '    return response.json();', '  })', '  .then((data) => console.log(data))', '  .catch((error) => console.error(error));'] : ['  .then((response) => console.log(response.status));'])].join('\n');
  }
  return [...pre, `const response = await ${call};`, ...(parse ? ['', 'if (!response.ok) throw new Error(`HTTP ${response.status}`);', 'const data = await response.json();', 'console.log(data);'] : [])].join('\n');
}
function objLit(pairs: [string, string][]): string {
  return `{\n${pairs.map(([k, v]) => `  ${/^[A-Za-z_$][\w$]*$/.test(k) ? k : js(k)}: ${js(v)},`).join('\n')}\n}`;
}

export function toAxios(r: HttpRequest, o: { style?: 'async' | 'then'; node?: boolean } = {}): string {
  const headers = r.headers.filter(([k]) => !(r.form && k.toLowerCase() === 'content-type'));
  const pre: string[] = [o.node ? `const axios = require('axios');` : `import axios from 'axios';`, ''];
  const cfg: string[] = [`method: ${js(r.method.toLowerCase())}`, `url: ${js(r.url)}`];
  if (headers.length) cfg.push(`headers: ${indent(objLit(headers), 2)}`);
  if (r.auth) cfg.push(`auth: { username: ${js(r.auth.user)}, password: ${js(r.auth.pass)} }`);
  const j = tryJson(r);
  if (r.form) { pre.push(...jsFormLines(r), ''); cfg.push('data: form'); }
  else if (j !== undefined) cfg.push(`data: ${indent(JSON.stringify(j, null, 2), 2)}`);
  else if (r.bodyFile) cfg.push(`data: fileInput.files[0] /* ${r.bodyFile} */`);
  else if (r.body !== undefined) cfg.push(`data: ${js(r.body)}`);
  if (r.followRedirects === false) cfg.push('maxRedirects: 0');
  if (r.timeout) cfg.push(`timeout: ${ms(r)}`);
  if (r.proxy) {
    let u: URL | undefined;
    try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(r.proxy) ? r.proxy : `http://${r.proxy}`); } catch { /* written as a comment below */ }
    if (u && /^https?:$/.test(u.protocol)) cfg.push(`proxy: { protocol: ${js(u.protocol.slice(0, -1))}, host: ${js(u.hostname)}, port: ${u.port || (u.protocol === 'https:' ? 443 : 1080)}${u.username ? `, auth: { username: ${js(decodeURIComponent(u.username))}, password: ${js(decodeURIComponent(u.password))} }` : ''} }`);
    else pre.push(...proxyNote(r, '//', 'axios only takes HTTP proxies in its proxy option: use an agent such as socks-proxy-agent for this one.'), '');
  }
  const call = `axios({\n  ${cfg.join(',\n  ')},\n})`;
  if (o.style === 'then') return [...pre, call, '  .then((response) => console.log(response.data))', '  .catch((error) => console.error(error.response?.status, error.message));'].join('\n');
  return [...pre, 'try {', `  const response = await ${indent(call, 2)};`, '  console.log(response.data);', '} catch (error) {', '  console.error(error.response?.status, error.message);', '}'].join('\n');
}

export function toHttpie(r: HttpRequest, o: { multiline?: boolean } = {}): string {
  const parts: string[] = ['http'];
  if (r.form) parts[0] += ' --multipart';
  const j = tryJson(r);
  const simpleJson = j && typeof j === 'object' && !Array.isArray(j) ? j as Record<string, unknown> : undefined;
  const formBody = !r.form && r.body !== undefined && /x-www-form-urlencoded/i.test(getHeader(r.headers, 'Content-Type') ?? '');
  if (formBody) parts[0] += ' --form';
  if (r.followRedirects) parts[0] += ' --follow';
  if (r.insecure) parts[0] += ' --verify=no';
  if (r.timeout) parts[0] += ` --timeout=${r.timeout}`;
  if (r.proxy) parts.push(`--proxy=${sq(`http:${r.proxy}`)}`, `--proxy=${sq(`https:${r.proxy}`)}`);
  if (r.auth) parts.push(`--auth ${sq(`${r.auth.user}:${r.auth.pass}`)}`);
  const rawBody = r.body !== undefined && !simpleJson && !formBody && !r.form;
  if (rawBody) parts.push(`--raw ${sq(r.body!)}`);
  parts.push(`${r.method} ${sq(r.url)}`);
  for (const [k, v] of r.headers) {
    const lk = k.toLowerCase();
    if (lk === 'content-type' && (simpleJson || formBody || r.form)) continue;
    if (lk === 'accept' && simpleJson && /application\/json/.test(v)) continue;
    parts.push(sq(v === '' ? `${k};` : `${k}:${v}`));
  }
  if (simpleJson) for (const [k, v] of Object.entries(simpleJson)) parts.push(typeof v === 'string' ? sq(`${k}=${v}`) : sq(`${k}:=${JSON.stringify(v)}`));
  else if (formBody) for (const pair of r.body!.split('&').filter(Boolean)) { const eq = pair.indexOf('='); const d = (x: string) => { try { return decodeURIComponent(x.replace(/\+/g, ' ')); } catch { return x; } }; parts.push(sq(eq < 0 ? `${d(pair)}=` : `${d(pair.slice(0, eq))}=${d(pair.slice(eq + 1))}`)); }
  else if (r.form) for (const [k, v] of r.form) parts.push(sq(v.startsWith('@') ? `${k}@${v.slice(1).split(';')[0]}` : `${k}=${v}`));
  if (r.bodyFile && !r.form) parts.push(sq(`@${r.bodyFile}`));
  return parts.join(o.multiline === false ? ' ' : ' \\\n  ');
}

export function toPython(r: HttpRequest): string {
  const lines = ['import requests', ''];
  const args = [py(r.method), py(r.url)];
  const headers = r.headers.filter(([k]) => !(r.form && k.toLowerCase() === 'content-type'));
  const j = tryJson(r);
  if (headers.length) {
    const hs = j !== undefined ? headers.filter(([k]) => k.toLowerCase() !== 'content-type') : headers;
    if (hs.length) { lines.push('headers = {', ...hs.map(([k, v]) => `    ${py(k)}: ${py(v)},`), '}', ''); args.push('headers=headers'); }
  }
  if (r.form) {
    const files = r.form.filter(([, v]) => v.startsWith('@')), fields = r.form.filter(([, v]) => !v.startsWith('@'));
    if (fields.length) { lines.push('data = {', ...fields.map(([k, v]) => `    ${py(k)}: ${py(v)},`), '}', ''); args.push('data=data'); }
    if (files.length) { lines.push('files = {', ...files.map(([k, v]) => `    ${py(k)}: open(${py(v.slice(1).split(';')[0])}, 'rb'),`), '}', ''); args.push('files=files'); }
    else if (fields.length) { lines.splice(lines.indexOf('data = {'), 0, '# Sent as multipart/form-data'); args[args.indexOf('data=data')] = 'files={k: (None, v) for k, v in data.items()}'; }
  } else if (j !== undefined) { lines.push(`payload = ${pyLit(j, 0)}`, ''); args.push('json=payload'); }
  else if (r.bodyFile) { lines.push(`data = open(${py(r.bodyFile)}, 'rb')`, ''); args.push('data=data'); }
  else if (r.body !== undefined) { lines.push(`data = ${py(r.body)}`, ''); args.push('data=data'); }
  if (r.auth) args.push(`auth=(${py(r.auth.user)}, ${py(r.auth.pass)})`);
  if (r.insecure) args.push('verify=False');
  if (r.followRedirects === false) args.push('allow_redirects=False');
  if (r.proxy) { lines.push(`proxies = {'http': ${py(r.proxy)}, 'https': ${py(r.proxy)}}`, ''); args.push('proxies=proxies'); }
  args.push(`timeout=${r.timeout ?? 30}`);
  lines.push(`response = requests.request(${args.join(', ')})`, 'response.raise_for_status()', j !== undefined || /json/i.test(getHeader(r.headers, 'Accept') ?? '') ? 'print(response.json())' : 'print(response.text)');
  return lines.join('\n');
}
function pyLit(v: unknown, depth: number): string {
  const padIn = '    '.repeat(depth + 1), padOut = '    '.repeat(depth);
  if (v === null) return 'None';
  if (v === true) return 'True';
  if (v === false) return 'False';
  if (typeof v === 'string') return py(v);
  if (typeof v === 'number') return String(v);
  if (Array.isArray(v)) return v.length ? `[\n${v.map((x) => `${padIn}${pyLit(x, depth + 1)},`).join('\n')}\n${padOut}]` : '[]';
  const e = Object.entries(v as object);
  return e.length ? `{\n${e.map(([k, x]) => `${padIn}${py(k)}: ${pyLit(x, depth + 1)},`).join('\n')}\n${padOut}}` : '{}';
}

/** "Name: value" lines to header pairs. Blank lines and lines starting with # are skipped. */
export function parseHeaderLines(textValue: string): [string, string][] {
  const out: [string, string][] = [];
  for (const line of textValue.split('\n')) {
    const l = line.trim();
    if (!l || l.startsWith('#')) continue;
    const c = l.indexOf(':');
    if (c <= 0) throw new Error(`Header lines look like "Name: value". This one has no colon: ${l}`);
    out.push([l.slice(0, c).trim(), l.slice(c + 1).trim()]);
  }
  return out;
}

/* ---------- more languages ---------- */
const dq = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')}"`;
const formFields = (r: HttpRequest) => (r.form ?? []).map(([k, v]) => ({ k, v, file: v.startsWith('@') ? v.slice(1).split(';')[0] : undefined }));
const sansType = (r: HttpRequest) => withAuth(r).filter(([k]) => !(r.form && k.toLowerCase() === 'content-type'));

export function toGo(r: HttpRequest): string {
  const imports = new Set(['fmt', 'io', 'net/http']);
  const pre: string[] = [];
  let body = 'nil';
  let typeLine = '';
  if (r.form) {
    imports.add('bytes'); imports.add('mime/multipart');
    pre.push('\tbuf := &bytes.Buffer{}', '\tw := multipart.NewWriter(buf)');
    for (const f of formFields(r)) {
      if (f.file) { imports.add('os'); pre.push(`\tif f, err := os.Open(${dq(f.file)}); err == nil {`, `\t\tpart, _ := w.CreateFormFile(${dq(f.k)}, ${dq(f.file.split('/').pop()!)})`, '\t\tio.Copy(part, f)', '\t\tf.Close()', '\t}'); }
      else pre.push(`\tw.WriteField(${dq(f.k)}, ${dq(f.v)})`);
    }
    pre.push('\tw.Close()', '');
    body = 'buf'; typeLine = '\treq.Header.Set("Content-Type", w.FormDataContentType())';
  } else if (r.bodyFile) {
    imports.add('os');
    pre.push(`\tfile, err := os.Open(${dq(r.bodyFile)})`, '\tif err != nil {', '\t\tpanic(err)', '\t}', '\tdefer file.Close()', '');
    body = 'file';
  } else if (r.body !== undefined) { imports.add('strings'); body = `strings.NewReader(${/[`]/.test(r.body) ? dq(r.body) : `\`${r.body}\``})`; }
  const lines = ['package main', '', 'import (', ...[...imports].sort().map((i) => `\t"${i}"`), ')', '', 'func main() {', ...pre,
    `\treq, err := http.NewRequest(${dq(r.method)}, ${dq(r.url)}, ${body})`, '\tif err != nil {', '\t\tpanic(err)', '\t}',
    ...sansType(r).map(([k, v]) => `\treq.Header.Set(${dq(k)}, ${dq(v)})`), ...(typeLine ? [typeLine] : []), ''];
  if (r.followRedirects === false || r.insecure || r.timeout || r.proxy) {
    const opts: string[] = [];
    const addImport = (name: string) => lines.splice(lines.indexOf(')'), 0, `\t"${name}"`);
    if (r.timeout) { opts.push(`\t\tTimeout: ${Number.isInteger(r.timeout) ? `${r.timeout} * time.Second` : `${ms(r)} * time.Millisecond`},`); addImport('time'); }
    if (r.proxy) {
      addImport('net/url');
      lines.push(`\tproxyURL, err := url.Parse(${dq(/^[a-z][a-z0-9+.-]*:\/\//i.test(r.proxy) ? r.proxy : `http://${r.proxy}`)})`, '\tif err != nil {', '\t\tpanic(err)', '\t}');
    }
    if (r.followRedirects === false) opts.push('\t\tCheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },');
    if (r.insecure || r.proxy) {
      opts.push(`\t\tTransport: &http.Transport{${[r.proxy ? 'Proxy: http.ProxyURL(proxyURL)' : '', r.insecure ? 'TLSClientConfig: &tls.Config{InsecureSkipVerify: true}' : ''].filter(Boolean).join(', ')}},`);
      if (r.insecure) addImport('crypto/tls');
    }
    lines.push('\tclient := &http.Client{', ...opts, '\t}', '\tres, err := client.Do(req)');
  } else lines.push('\tres, err := http.DefaultClient.Do(req)');
  lines.push('\tif err != nil {', '\t\tpanic(err)', '\t}', '\tdefer res.Body.Close()', '', '\tdata, _ := io.ReadAll(res.Body)', '\tfmt.Println(res.Status)', '\tfmt.Println(string(data))', '}');
  // keep the import block sorted after a late insert
  const a = lines.indexOf('import (') + 1, b = lines.indexOf(')');
  lines.splice(a, b - a, ...lines.slice(a, b).sort());
  return lines.join('\n');
}

export function toJava(r: HttpRequest): string {
  const lines = ['import java.net.URI;', 'import java.net.http.HttpClient;', 'import java.net.http.HttpRequest;', 'import java.net.http.HttpResponse;'];
  if (r.bodyFile) lines.push('import java.nio.file.Path;');
  if (r.timeout) lines.push('import java.time.Duration;');
  let proxyLine = '';
  if (r.proxy) {
    let u: URL | undefined;
    try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(r.proxy) ? r.proxy : `http://${r.proxy}`); } catch { /* written as a comment below */ }
    if (u && /^https?:$/.test(u.protocol) && !u.username) { lines.push('import java.net.InetSocketAddress;', 'import java.net.ProxySelector;'); proxyLine = `\n            .proxy(ProxySelector.of(new InetSocketAddress(${dq(u.hostname)}, ${u.port || (u.protocol === 'https:' ? 443 : 1080)})))`; }
    else lines.unshift(...proxyNote(r, '//', 'HttpClient only takes plain HTTP proxies without credentials: configure this one with a ProxySelector and an Authenticator.'));
  }
  let pub = 'HttpRequest.BodyPublishers.noBody()';
  const pre: string[] = [];
  let headers = sansType(r);
  if (r.form) {
    // java.net.http has no multipart helper; the body is assembled by hand.
    const boundary = '----DevvyBoundary7MA4YWxkTrZu0gW';
    pre.push(`        String boundary = ${dq(boundary)};`, '        StringBuilder body = new StringBuilder();');
    for (const f of formFields(r)) {
      if (f.file) pre.push(`        // File field ${dq(f.k)} (${f.file}): append its bytes with a Content-Disposition that includes filename=, or use a multipart library.`);
      else pre.push(`        body.append("--").append(boundary).append("\\r\\nContent-Disposition: form-data; name=\\"${f.k.replace(/"/g, '%22')}\\"\\r\\n\\r\\n").append(${dq(f.v)}).append("\\r\\n");`);
    }
    pre.push('        body.append("--").append(boundary).append("--\\r\\n");', '');
    pub = 'HttpRequest.BodyPublishers.ofString(body.toString())';
    headers = [...headers, ['Content-Type', `multipart/form-data; boundary=${boundary}`]];
  } else if (r.bodyFile) pub = `HttpRequest.BodyPublishers.ofFile(Path.of(${dq(r.bodyFile)}))`;
  else if (r.body !== undefined) pub = `HttpRequest.BodyPublishers.ofString(${dq(r.body)})`;
  lines.push('', 'public class Main {', '    public static void main(String[] args) throws Exception {', ...pre,
    `        HttpClient client = HttpClient.newBuilder()${r.followRedirects === false ? '' : '\n            .followRedirects(HttpClient.Redirect.NORMAL)'}${proxyLine}\n            .build();`, '',
    '        HttpRequest request = HttpRequest.newBuilder()', `            .uri(URI.create(${dq(r.url)}))`,
    `            .method(${dq(r.method)}, ${pub})`, ...(r.timeout ? [`            .timeout(Duration.ofMillis(${ms(r)}))`] : []), ...headers.map(([k, v]) => `            .header(${dq(k)}, ${dq(v)})`), '            .build();', '',
    '        HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());', '        System.out.println(response.statusCode());', '        System.out.println(response.body());', '    }', '}');
  if (r.insecure) lines.splice(lines.indexOf('public class Main {'), 0, '// Certificate checks cannot be skipped per request; build the client with a custom SSLContext to accept untrusted certificates.');
  return lines.join('\n');
}

const phpStr = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
export function toPhp(r: HttpRequest): string {
  const opts: string[] = [`    CURLOPT_URL => ${phpStr(r.url)},`, '    CURLOPT_RETURNTRANSFER => true,', `    CURLOPT_CUSTOMREQUEST => ${phpStr(r.method)},`];
  if (r.followRedirects !== false) opts.push('    CURLOPT_FOLLOWLOCATION => true,');
  if (r.insecure) opts.push('    CURLOPT_SSL_VERIFYPEER => false,', '    CURLOPT_SSL_VERIFYHOST => 0,');
  if (r.method === 'HEAD') opts.push('    CURLOPT_NOBODY => true,');
  if (r.compressed) opts.push("    CURLOPT_ENCODING => '',");
  if (r.timeout) opts.push(Number.isInteger(r.timeout) ? `    CURLOPT_TIMEOUT => ${r.timeout},` : `    CURLOPT_TIMEOUT_MS => ${ms(r)},`);
  if (r.proxy) opts.push(`    CURLOPT_PROXY => ${phpStr(r.proxy)},`);
  const headers = sansType(r);
  if (headers.length) opts.push('    CURLOPT_HTTPHEADER => [', ...headers.map(([k, v]) => `        ${phpStr(`${k}: ${v}`)},`), '    ],');
  if (r.form) opts.push('    CURLOPT_POSTFIELDS => [', ...formFields(r).map((f) => `        ${phpStr(f.k)} => ${f.file ? `new CURLFile(${phpStr(f.file)})` : phpStr(f.v)},`), '    ],');
  else if (r.bodyFile) opts.push(`    CURLOPT_POSTFIELDS => file_get_contents(${phpStr(r.bodyFile)}),`);
  else if (r.body !== undefined) opts.push(`    CURLOPT_POSTFIELDS => ${phpStr(r.body)},`);
  return ['<?php', '', '$ch = curl_init();', 'curl_setopt_array($ch, [', ...opts, ']);', '', '$response = curl_exec($ch);', 'if ($response === false) {', '    throw new RuntimeException(curl_error($ch));', '}',
    '$status = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);', 'curl_close($ch);', '', 'echo $status, PHP_EOL, $response;'].join('\n');
}

export function toCsharp(r: HttpRequest): string {
  const all = sansType(r);
  const contentHeaders = new Set(['content-type', 'content-length', 'content-encoding', 'content-language', 'content-disposition', 'content-md5', 'content-range', 'expires', 'last-modified']);
  const type = getHeader(r.headers, 'Content-Type');
  const lines = ['using System;', 'using System.Net.Http;', 'using System.Text;', ''];
  const handler: string[] = [];
  if (r.followRedirects === false) handler.push('AllowAutoRedirect = false');
  if (r.insecure) handler.push('ServerCertificateCustomValidationCallback = HttpClientHandler.DangerousAcceptAnyServerCertificateValidator');
  if (r.proxy) handler.push(`Proxy = new System.Net.WebProxy(${dq(r.proxy)}), UseProxy = true`);
  if (handler.length) lines.push(`using var handler = new HttpClientHandler { ${handler.join(', ')} };`, 'using var client = new HttpClient(handler);');
  else lines.push('using var client = new HttpClient();');
  if (r.timeout) lines.push(`client.Timeout = TimeSpan.FromSeconds(${r.timeout});`);
  lines.push(`using var request = new HttpRequestMessage(new HttpMethod(${dq(r.method)}), ${dq(r.url)});`);
  for (const [k, v] of all) if (!contentHeaders.has(k.toLowerCase())) lines.push(`request.Headers.TryAddWithoutValidation(${dq(k)}, ${dq(v)});`);
  if (r.form) {
    lines.push('', 'var form = new MultipartFormDataContent();');
    for (const f of formFields(r)) lines.push(f.file ? `form.Add(new ByteArrayContent(System.IO.File.ReadAllBytes(${dq(f.file)})), ${dq(f.k)}, ${dq(f.file.split('/').pop()!)});` : `form.Add(new StringContent(${dq(f.v)}), ${dq(f.k)});`);
    lines.push('request.Content = form;');
  } else if (r.bodyFile) lines.push('', `request.Content = new ByteArrayContent(System.IO.File.ReadAllBytes(${dq(r.bodyFile)}));`, ...(type ? [`request.Content.Headers.TryAddWithoutValidation("Content-Type", ${dq(type)});`] : []));
  else if (r.body !== undefined) {
    const media = (type ?? 'text/plain').split(';')[0].trim();
    lines.push('', `request.Content = new StringContent(${dq(r.body)}, Encoding.UTF8, ${dq(media)});`);
  }
  lines.push('', 'using var response = await client.SendAsync(request);', 'Console.WriteLine((int)response.StatusCode);', 'Console.WriteLine(await response.Content.ReadAsStringAsync());');
  return lines.join('\n');
}

/** Every generator the HTTP client and the converter offer, in menu order. */
export const CODE_TARGETS: { id: string; label: string; language: string; ext: string; make: (r: HttpRequest) => string }[] = [
  { id: 'curl', label: 'curl', language: 'shell', ext: 'sh', make: (r) => toCurl(r) },
  { id: 'fetch', label: 'JavaScript fetch', language: 'javascript', ext: 'js', make: (r) => toFetch(r) },
  { id: 'axios', label: 'JavaScript axios', language: 'javascript', ext: 'js', make: (r) => toAxios(r) },
  { id: 'python', label: 'Python requests', language: 'python', ext: 'py', make: toPython },
  { id: 'go', label: 'Go net/http', language: 'go', ext: 'go', make: toGo },
  { id: 'java', label: 'Java HttpClient', language: 'java', ext: 'java', make: toJava },
  { id: 'csharp', label: 'C# HttpClient', language: 'csharp', ext: 'cs', make: toCsharp },
  { id: 'php', label: 'PHP cURL', language: 'php', ext: 'php', make: toPhp },
  { id: 'httpie', label: 'HTTPie', language: 'shell', ext: 'sh', make: (r) => toHttpie(r) },
];
