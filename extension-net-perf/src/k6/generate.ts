/**
 * A k6 script from the builder's state. The script is plain, readable k6 JavaScript: it runs with
 * `k6 run file.js` anywhere (CI included), and carries the builder state in one comment line so the
 * builder can open it again. Secrets are read from __ENV only and never written into the script.
 */
import { envName, SPEC_MARK, type Check, type Extract, type GrpcStep, type HttpStep, type KV, type Step, type TestSpec, type Think, type WsStep } from './model';
import { scenarioOf } from './profiles';

export const TREND_STATS = ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'];

/** Finds the text of the first element matching a simple XPath (//a/b, /a/b/c, * wildcard, /text()), by local name. */
export const XML_TEXT_SRC = `function xmlText(xml, path) {
  const steps = [];
  const src = String(path).trim().replace(/\\/text\\(\\)$/, '');
  let deep = !src.startsWith('/');
  for (const p of src.match(/\\/\\/?|[^/]+/g) || []) {
    if (p[0] === '/') { deep = p === '//'; continue; }
    steps.push({ name: p.replace(/^[\\w.-]+:/, ''), deep });
    deep = false;
  }
  if (!steps.length) return undefined;
  const go = (stack, i, j) => {
    if (j < 0 || (steps[i].name !== '*' && steps[i].name !== stack[j])) return false;
    if (i === 0) return steps[0].deep || j === 0;
    if (!steps[i].deep) return go(stack, i - 1, j - 1);
    for (let k = j - 1; k >= 0; k--) if (go(stack, i - 1, k)) return true;
    return false;
  };
  const decode = (s) => s.replace(/&(lt|gt|amp|quot|apos|#\\d+|#x[0-9a-f]+);/gi, (m, e) => ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" })[e.toLowerCase()] || String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)));
  const re = /<!--[\\s\\S]*?-->|<\\?[\\s\\S]*?\\?>|<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|<(\\/?)([\\w.-]+:)?([\\w.-]+)(?:\\s[^>]*?)?(\\/?)>|([^<]+)/g;
  const stack = [];
  let capture = -1, text = '', m;
  while ((m = re.exec(String(xml)))) {
    if (m[1] !== undefined) { if (capture >= 0) text += m[1]; continue; }
    if (m[6] !== undefined) { if (capture >= 0) text += decode(m[6]); continue; }
    if (m[4] === undefined) continue;
    if (m[2]) {
      if (capture >= 0 && stack.length === capture) return text.trim();
      stack.pop();
      continue;
    }
    stack.push(m[4]);
    if (capture < 0 && go(stack, steps.length - 1, stack.length - 1)) { capture = stack.length; text = ''; if (m[5]) return ''; }
    if (m[5]) stack.pop();
  }
  return undefined;
}`;

const HELPERS: Record<string, string> = {
  jsonAt: `function jsonAt(res, path) {\n  try { return path ? res.json(path) : res.json(); } catch (e) { return undefined; }\n}`,
  hdr: `function hdr(res, name) {\n  const k = Object.keys(res.headers || {}).find((h) => h.toLowerCase() === String(name).toLowerCase());\n  return k === undefined ? undefined : res.headers[k];\n}`,
  getPath: `function getPath(obj, path) {\n  return String(path).replace(/^\\$\\.?/, '').split(/[.[\\]]+/).filter(Boolean).reduce((o, k) => (o == null ? undefined : o[k]), obj);\n}`,
  xmlText: XML_TEXT_SRC,
  pickThink: `function think(min, max) {\n  sleep(max > min ? min + Math.random() * (max - min) : min);\n}`,
};

export interface GenerateOptions {
  /** Include the builder state comment (default true). */
  embedSpec?: boolean;
  /** VUs and rates above this are capped (the netPerf.k6.maxVUs setting). */
  maxVUs?: number;
  /** Folder the script will be saved in: proto files are written relative to it. */
  scriptDir?: string;
  /** Turns an absolute proto path into the one written in the script (relative to scriptDir). */
  relative?: (from: string, to: string) => string;
}

const q = (s: string) => JSON.stringify(String(s));
const ident = (s: string) => (/^[A-Za-z_$][\w$]*$/.test(s) ? s : q(s));
const PLACEHOLDER = /\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g;

class Ctx {
  helpers = new Set<string>();
  vars = new Set<string>();
  env = new Set<string>();
  imports = new Set<string>();

  /** A JS expression for a text with {{placeholders}}: an extracted variable, else an environment variable. */
  tpl(s: string | undefined): string {
    const text = String(s ?? '');
    if (!PLACEHOLDER.test(text)) return q(text);
    PLACEHOLDER.lastIndex = 0;
    let out = '`', last = 0, m: RegExpExecArray | null;
    const lit = (x: string) => x.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
    while ((m = PLACEHOLDER.exec(text))) {
      out += lit(text.slice(last, m.index)) + '${' + this.ref(m[1]) + '}';
      last = m.index + m[0].length;
    }
    return out + lit(text.slice(last)) + '`';
  }

  ref(name: string): string {
    if (name.startsWith('env.')) { const n = envName(name.slice(4)); this.env.add(n); return `ENV.${n}`; }
    if (this.vars.has(name)) return `vars[${q(name)}]`;
    const n = envName(name);
    this.env.add(n);
    return `ENV.${n}`;
  }

  need(h: string) { this.helpers.add(h); }
}

function indent(code: string, n = 2): string {
  const pad = ' '.repeat(n);
  return code.split('\n').map((l) => (l ? pad + l : l)).join('\n');
}

const enabled = (kv: KV[]) => kv.filter((x) => x.enabled !== false && x.name.trim());

function objectExpr(c: Ctx, kv: KV[], extra: string[] = []): string {
  const parts = [...enabled(kv).map((h) => `${q(h.name.trim())}: ${c.tpl(h.value)}`), ...extra];
  return parts.length ? `{ ${parts.join(', ')} }` : '{}';
}

/** A JSON text as an object literal, or JSON.parse of a template when it holds placeholders or is not JSON. */
function jsonExpr(c: Ctx, text: string | undefined): string {
  const t = (text ?? '').trim() || '{}';
  PLACEHOLDER.lastIndex = 0;
  if (!PLACEHOLDER.test(t)) { try { return JSON.stringify(JSON.parse(t), null, 2); } catch { /* fall through: k6 reports the error */ } }
  PLACEHOLDER.lastIndex = 0;
  return `JSON.parse(${c.tpl(t)})`;
}

function statusCond(v: string, expr: string): string {
  const s = String(v).trim().toLowerCase();
  if (/^[1-5]xx$/.test(s)) { const b = Number(s[0]) * 100; return `${expr} >= ${b} && ${expr} < ${b + 100}`; }
  const nums = s.split(/[\s,]+/).filter(Boolean).map(Number).filter((n) => Number.isInteger(n));
  if (nums.length > 1) return `${JSON.stringify(nums)}.includes(${expr})`;
  return `${expr} === ${nums[0] ?? 200}`;
}

function checkLabel(ch: Check): string {
  switch (ch.type) {
    case 'status': return `status is ${ch.value}`;
    case 'bodyContains': return `body contains ${JSON.stringify(ch.value)}`;
    case 'bodyNotContains': return `body does not contain ${JSON.stringify(ch.value)}`;
    case 'jsonPath': return `${ch.path} ${ch.op === 'exists' ? 'exists' : `${ch.op} ${JSON.stringify(ch.value ?? '')}`}`;
    case 'xpath': return `${ch.path} ${ch.op === 'exists' ? 'exists' : `${ch.op} ${JSON.stringify(ch.value ?? '')}`}`;
    case 'header': return ch.value ? `header ${ch.name} contains ${JSON.stringify(ch.value)}` : `has header ${ch.name}`;
    case 'responseTime': return `response time < ${ch.maxMs} ms`;
    case 'noSoapFault': return 'no SOAP fault';
    case 'graphqlNoErrors': return 'no GraphQL errors';
    case 'grpcStatus': return `gRPC status is ${ch.value}`;
  }
}

function compare(c: Ctx, val: string, op: 'equals' | 'exists' | 'contains', want?: string): string {
  if (op === 'exists') return `${val} !== undefined && ${val} !== null`;
  if (op === 'contains') return `String(${val}).includes(${c.tpl(want)})`;
  return `String(${val}) === ${c.tpl(want)}`;
}

function httpCheck(c: Ctx, ch: Check): string | null {
  switch (ch.type) {
    case 'status': return statusCond(ch.value, 'r.status');
    case 'bodyContains': return `String(r.body).includes(${c.tpl(ch.value)})`;
    case 'bodyNotContains': return `!String(r.body).includes(${c.tpl(ch.value)})`;
    case 'jsonPath': c.need('jsonAt'); return compare(c, `jsonAt(r, ${q(ch.path.replace(/^\$\.?/, ''))})`, ch.op, ch.value);
    case 'xpath': c.need('xmlText'); return compare(c, `xmlText(r.body, ${q(ch.path)})`, ch.op, ch.value);
    case 'header': c.need('hdr'); return ch.value ? `String(hdr(r, ${q(ch.name)}) || '').includes(${c.tpl(ch.value)})` : `hdr(r, ${q(ch.name)}) !== undefined`;
    case 'responseTime': return `r.timings.duration < ${Number(ch.maxMs) || 0}`;
    case 'noSoapFault': return `!/<([\\w.-]+:)?Fault[\\s>]/.test(String(r.body))`;
    case 'graphqlNoErrors': c.need('jsonAt'); return `r.status === 200 && !(jsonAt(r) || {}).errors`;
    default: return null;
  }
}

function grpcCheck(c: Ctx, ch: Check): string | null {
  switch (ch.type) {
    case 'grpcStatus': {
      const v = String(ch.value).trim();
      return /^\d+$/.test(v) ? `r && r.status === ${Number(v)}` : `r && r.status === grpc.Status${v === 'OK' || !/^[A-Za-z]+$/.test(v) ? 'OK' : v}`;
    }
    case 'jsonPath': c.need('getPath'); return compare(c, `getPath(r && r.message, ${q(ch.path)})`, ch.op, ch.value);
    case 'bodyContains': return `JSON.stringify(r && r.message).includes(${c.tpl(ch.value)})`;
    case 'bodyNotContains': return `!JSON.stringify(r && r.message).includes(${c.tpl(ch.value)})`;
    default: return null;
  }
}

function checksCode(c: Ctx, step: Step, list: Check[], target: string, conv: (c: Ctx, ch: Check) => string | null): string {
  const lines = list.map((ch) => { const cond = conv(c, ch); return cond ? `  ${q(`${step.name}: ${checkLabel(ch)}`)}: (r) => ${cond},` : null; }).filter(Boolean);
  return lines.length ? `check(${target}, {\n${lines.join('\n')}\n});` : '';
}

function extractCode(c: Ctx, ex: Extract[], target: string, grpcStep = false): string {
  return ex.filter((e) => e.var.trim()).map((e) => {
    const v = `vars[${q(e.var.trim())}]`;
    c.vars.add(e.var.trim());
    if (grpcStep) { c.need('getPath'); return `${v} = getPath(${target}.message, ${q(e.expr)});`; }
    switch (e.from) {
      case 'json': c.need('jsonAt'); return `${v} = jsonAt(${target}, ${q(e.expr.replace(/^\$\.?/, ''))});`;
      case 'regex': return `${v} = (String(${target}.body).match(new RegExp(${q(e.expr)})) || [])[1];`;
      case 'xpath': c.need('xmlText'); return `${v} = xmlText(${target}.body, ${q(e.expr)});`;
      case 'header': c.need('hdr'); return `${v} = hdr(${target}, ${q(e.expr)});`;
    }
  }).join('\n');
}

function thinkCode(c: Ctx, t?: Think): string {
  if (!t || !(t.min > 0 || t.max > 0)) return '';
  c.need('pickThink');
  return `think(${Number(t.min) || 0}, ${Number(t.max) || Number(t.min) || 0});`;
}

function httpStepCode(c: Ctx, s: HttpStep, spec: TestSpec): string {
  const lines: string[] = [];
  const headers = [...enabled(s.headers)];
  const extraHeaders: string[] = [];
  const query = [...enabled(s.query)];
  const auth = s.auth ?? { type: 'none' };
  if (auth.type === 'bearer') extraHeaders.push(`Authorization: \`Bearer \${ENV.${secret(c, spec, auth.secret)}}\``);
  if (auth.type === 'basic') { c.imports.add('encoding'); extraHeaders.push(`Authorization: \`Basic \${encoding.b64encode(${c.tpl(auth.username)} + ':' + ENV.${secret(c, spec, auth.secret)})}\``); }
  if (auth.type === 'apikey' && auth.in === 'header') extraHeaders.push(`${q(auth.name || 'X-API-Key')}: ENV.${secret(c, spec, auth.secret)}`);
  let body = 'null';
  const has = (n: string) => headers.some((h) => h.name.trim().toLowerCase() === n);
  const b = s.body ?? { mode: 'none' };
  switch (b.mode) {
    case 'json': body = jsonBody(c, b.text); if (!has('content-type')) extraHeaders.push(`'Content-Type': 'application/json'`); break;
    case 'raw': body = c.tpl(b.text); if (!has('content-type') && b.contentType) extraHeaders.push(`'Content-Type': ${q(b.contentType)}`); break;
    case 'form': body = objectExpr(c, b.form ?? []); break;
    case 'graphql': {
      const g = b.graphql ?? { query: '' };
      const parts = [`query: ${c.tpl(g.query)}`, `variables: ${jsonExpr(c, g.variables)}`];
      if (g.operationName) parts.push(`operationName: ${q(g.operationName)}`);
      body = `JSON.stringify({\n${indent(parts.join(',\n'))},\n})`;
      if (!has('content-type')) extraHeaders.push(`'Content-Type': 'application/json'`);
      break;
    }
    case 'soap': {
      const sp = b.soap ?? { version: '1.1', action: '', envelope: '' };
      body = c.tpl(sp.envelope);
      if (sp.version === '1.2') { if (!has('content-type')) extraHeaders.push(`'Content-Type': ${q(`application/soap+xml; charset=utf-8${sp.action ? `; action="${sp.action}"` : ''}`)}`); }
      else {
        if (!has('content-type')) extraHeaders.push(`'Content-Type': 'text/xml; charset=utf-8'`);
        if (!has('soapaction')) extraHeaders.push(`SOAPAction: ${q(`"${sp.action ?? ''}"`)}`);
      }
      break;
    }
  }
  let url = c.tpl(s.url);
  const qp = query.map((p) => `${q(encodeURIComponent(p.name.trim()) + '=')} + encodeURIComponent(${c.tpl(p.value)})`);
  if (auth.type === 'apikey' && auth.in === 'query') qp.push(`${q(encodeURIComponent(auth.name || 'api_key') + '=')} + encodeURIComponent(ENV.${secret(c, spec, auth.secret)})`);
  if (qp.length) url = `${url} + ${q(s.url.includes('?') ? '&' : '?')} + [${qp.join(', ')}].join('&')`;
  const params = [`headers: ${objectExpr(c, headers, extraHeaders)}`, `tags: { name: ${q(s.name)} }`];
  const needsBody = s.checks.some((ch) => !['status', 'responseTime', 'header'].includes(ch.type)) || s.extract.some((e) => e.from !== 'header');
  if (spec.options.discardResponseBodies && needsBody) params.push(`responseType: 'text'`);
  lines.push(`const res = http.request(${q(s.method.toUpperCase() || 'GET')}, ${url}, ${body}, {\n${indent(params.join(',\n'))},\n});`);
  const chk = checksCode(c, s, s.checks, 'res', httpCheck);
  if (chk) lines.push(chk);
  const ex = extractCode(c, s.extract, 'res');
  if (ex) lines.push(ex);
  return lines.join('\n');
}

function jsonBody(c: Ctx, text?: string): string {
  const t = (text ?? '').trim();
  if (!t) return 'null';
  PLACEHOLDER.lastIndex = 0;
  if (!PLACEHOLDER.test(t)) { try { return `JSON.stringify(${JSON.stringify(JSON.parse(t), null, 2)})`; } catch { return q(t); } }
  return c.tpl(t);
}

function secret(c: Ctx, spec: TestSpec, name: string): string {
  const n = envName(name || 'TOKEN');
  if (!spec.secrets.includes(n)) spec.secrets.push(n);
  c.env.add(n);
  return n;
}

interface GrpcClientRef { client: string; flag: string }

function grpcStepCode(c: Ctx, s: GrpcStep, ref: GrpcClientRef): string {
  const lines: string[] = [];
  const opts = [`plaintext: ${!!s.plaintext}`];
  if (s.reflect) opts.push('reflect: true');
  opts.push(`timeout: ${q(s.timeout || '10s')}`);
  lines.push(`if (!${ref.flag}) {\n  ${ref.client}.connect(${c.tpl(s.address)}, { ${opts.join(', ')} });\n  ${ref.flag} = true;\n}`);
  const params = [`metadata: ${objectExpr(c, s.metadata)}`, `tags: { name: ${q(s.name)} }`];
  if (s.timeout) params.push(`timeout: ${q(s.timeout)}`);
  lines.push(`const res = ${ref.client}.invoke(${q(s.method.replace(/^\//, ''))}, ${jsonExpr(c, s.message)}, {\n${indent(params.join(',\n'))},\n});`);
  const chk = checksCode(c, s, s.checks, 'res', grpcCheck);
  if (chk) lines.push(chk);
  const ex = extractCode(c, s.extract, 'res', true);
  if (ex) lines.push(ex);
  return lines.join('\n');
}

function wsStepCode(c: Ctx, s: WsStep): string {
  c.imports.add('ws');
  const msgs = s.messages.filter((m) => m.send !== undefined && m.send !== '');
  const anyExpect = msgs.some((m) => m.expect);
  if (anyExpect) c.imports.add('wsRtt');
  const list = msgs.map((m) => `{ send: ${c.tpl(m.send)}, expect: ${c.tpl(m.expect ?? '')} }`).join(', ');
  const body = `const queue = [${list}];
let waiting = null;
let sentAt = 0;
const next = () => {
  const m = queue.shift();
  if (!m) { socket.close(); return; }
  sentAt = Date.now();
  socket.send(m.send);
  if (m.expect) waiting = m; else next();
};
socket.on('open', ${msgs.length ? 'next' : '() => {}'});
socket.on('message', (data) => {
  if (waiting && String(data).includes(waiting.expect)) {
${anyExpect ? `    wsRtt.add(Date.now() - sentAt, { name: ${q(s.name)} });\n` : ''}    waiting = null;
    next();
  }
});
socket.on('error', (e) => console.error(${q(`${s.name}: `)} + (e && e.error ? e.error() : e)));
socket.setTimeout(() => socket.close(), ${Math.max(0.1, Number(s.sessionSeconds) || 5) * 1000});`;
  const lines = [`const res = ws.connect(${c.tpl(s.url)}, { headers: ${objectExpr(c, s.headers)}, tags: { name: ${q(s.name)} } }, (socket) => {\n${indent(body)}\n});`];
  const chk = checksCode(c, s, s.checks.filter((ch) => ch.type === 'status'), 'res', (_c, ch) => (ch.type === 'status' ? `r && ${statusCond(ch.value, 'r.status')}` : null));
  if (chk) lines.push(chk);
  return lines.join('\n');
}

export function encodeSpec(spec: TestSpec): string {
  return Buffer.from(JSON.stringify(spec), 'utf8').toString('base64');
}

/** The builder state saved in a script, or null when it has none (or it is not readable). */
export function readSpecFrom(script: string): TestSpec | null {
  const line = script.split(/\r?\n/, 12).find((l) => l.startsWith(SPEC_MARK));
  if (!line) return null;
  try { return JSON.parse(Buffer.from(line.slice(SPEC_MARK.length).trim(), 'base64').toString('utf8')); } catch { return null; }
}

/** The k6 script for a spec. */
export function generateScript(specIn: TestSpec, o: GenerateOptions = {}): string {
  const spec: TestSpec = JSON.parse(JSON.stringify(specIn));
  const c = new Ctx();
  const hasHttp = spec.steps.some((s) => s.type === 'http');
  const grpcSteps = spec.steps.filter((s): s is GrpcStep => s.type === 'grpc');
  // Extracted variables first, so later steps refer to them and not to an environment variable of the same name.
  for (const s of spec.steps) if (s.type !== 'ws') for (const e of s.extract) if (e.var.trim()) c.vars.add(e.var.trim());

  // gRPC clients: one per distinct (address, protos, reflection), loaded in the init context.
  const clients = new Map<string, GrpcClientRef & { step: GrpcStep }>();
  for (const s of grpcSteps) {
    const key = JSON.stringify([s.address, s.reflect, s.protoFiles, s.importPaths, s.plaintext]);
    if (!clients.has(key)) clients.set(key, { client: `grpcClient${clients.size + 1}`, flag: `grpcConnected${clients.size + 1}`, step: s });
  }

  const body: string[] = [];
  spec.steps.forEach((s, i) => {
    let code = s.type === 'http' ? httpStepCode(c, s, spec) : s.type === 'grpc' ? grpcStepCode(c, s, clients.get(JSON.stringify([s.address, s.reflect, s.protoFiles, s.importPaths, s.plaintext]))!) : wsStepCode(c, s);
    const think = thinkCode(c, s.think);
    if (spec.options.groups) code = `group(${q(s.name || `Step ${i + 1}`)}, () => {\n${indent(code)}\n});`;
    else code = `{\n${indent(`// ${String(s.name || `Step ${i + 1}`).replace(/\n/g, ' ')}\n${code}`)}\n}`;
    body.push(think ? `${code}\n${think}` : code);
  });

  // Options.
  const thresholds: Record<string, unknown[]> = {};
  for (const t of spec.thresholds) {
    if (!t.metric.trim() || !t.expr.trim()) continue;
    (thresholds[t.metric.trim()] ??= []).push(t.abortOnFail ? { threshold: t.expr.trim(), abortOnFail: true } : t.expr.trim());
  }
  const options: Record<string, unknown> = { scenarios: { [spec.load.preset.replace(/-/g, '_')]: scenarioOf(spec.load, o.maxVUs ?? 1000) } };
  if (Object.keys(thresholds).length) options.thresholds = thresholds;
  options.summaryTrendStats = TREND_STATS;
  if (spec.options.insecureSkipTLSVerify) options.insecureSkipTLSVerify = true;
  if (spec.options.userAgent) options.userAgent = spec.options.userAgent;
  if (spec.options.discardResponseBodies) options.discardResponseBodies = true;
  if (spec.options.noConnectionReuse) options.noConnectionReuse = true;

  // Variables: non-secret defaults, overridable from the environment (-e NAME=value).
  const envDefaults = enabled(spec.env).map((e) => ({ name: envName(e.name), value: e.value }));
  for (const e of envDefaults) c.env.add(e.name);

  const imports: string[] = [];
  if (hasHttp) imports.push(`import http from 'k6/http';`);
  if (grpcSteps.length) imports.push(`import grpc from 'k6/net/grpc';`);
  if (c.imports.has('ws')) imports.push(`import ws from 'k6/ws';`);
  const k6fns = ['check', ...(spec.options.groups ? ['group'] : []), ...(c.helpers.has('pickThink') ? ['sleep'] : [])];
  imports.push(`import { ${k6fns.join(', ')} } from 'k6';`);
  if (c.imports.has('encoding')) imports.push(`import encoding from 'k6/encoding';`);
  if (c.imports.has('wsRtt')) imports.push(`import { Trend } from 'k6/metrics';`);

  const head = [
    `// ${spec.name.replace(/\n/g, ' ')}`,
    '// Made with Devvy Perf, the k6 test builder in VS Code. Run it anywhere with: k6 run <this file>',
  ];
  if (spec.secrets.length) head.push(`// Secrets, read from the environment (never stored here): ${spec.secrets.join(', ')}`);
  if (o.embedSpec !== false) head.push(SPEC_MARK + encodeSpec(specIn));

  const init: string[] = [];
  init.push(`export const options = ${JSON.stringify(options, null, 2).replace(/"([A-Za-z_$][\w$]*)":/g, '$1:')};`);
  const envObj = envDefaults.length ? `{\n${envDefaults.map((e) => `  ${ident(e.name)}: ${q(e.value)},`).join('\n')}\n}` : '{}';
  init.push(`// Variables: the defaults below, or -e NAME=value / the environment.\nconst ENV = Object.assign(${envObj}, __ENV);`);
  if (spec.secrets.length) init.push(`for (const name of ${JSON.stringify(spec.secrets)}) {\n  if (!ENV[name]) console.warn(\`Secret \${name} is not set: pass it in the environment.\`);\n}`);
  if (c.imports.has('wsRtt')) init.push(`const wsRtt = new Trend('ws_rtt', true);`);
  for (const ref of clients.values()) {
    const s = ref.step;
    const lines = [`const ${ref.client} = new grpc.Client();`];
    if (!s.reflect) {
      // k6 looks the files up in the import paths: write each file relative to the import path that holds it
      // (its own folder is added when none does), and the import paths relative to the script.
      const rel = (p: string) => (o.scriptDir && o.relative ? o.relative(o.scriptDir, p).replace(/\\/g, '/') || '.' : p);
      const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
      const imps = s.importPaths.map(norm).filter(Boolean);
      const files = s.protoFiles.map(norm).filter(Boolean).map((f) => {
        const ip = imps.find((d) => f.startsWith(`${d}/`));
        if (ip) return f.slice(ip.length + 1);
        const k = f.lastIndexOf('/');
        if (k < 0) return f;
        const d = f.slice(0, k) || '/';
        if (!imps.includes(d)) imps.push(d);
        return f.slice(k + 1);
      });
      lines.push(`${ref.client}.load(${JSON.stringify(imps.map(rel))}, ${files.map(q).join(', ')});`);
    }
    lines.push(`let ${ref.flag} = false;`);
    init.push(lines.join('\n'));
  }
  const helpers = [...c.helpers].map((h) => HELPERS[h]);

  const fn = `export default function () {\n  const vars = {};\n${indent(body.join('\n'))}\n}`;
  return [head.join('\n'), imports.join('\n'), ...init, ...helpers, fn].join('\n\n') + '\n';
}

/** Which secrets and variables a script needs from the environment: names in __ENV.X and ENV.X. */
export function envNamesIn(script: string): string[] {
  const out = new Set<string>();
  for (const m of script.matchAll(/\b(?:__ENV|ENV)\.([A-Za-z_]\w*)/g)) out.add(m[1]);
  for (const m of script.matchAll(/\b(?:__ENV|ENV)\[\s*['"]([A-Za-z_]\w*)['"]\s*\]/g)) out.add(m[1]);
  return [...out];
}
