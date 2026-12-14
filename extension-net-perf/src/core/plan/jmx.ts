/**
 * JMeter .jmx files ⇄ the Test Plan tree. Reading walks JMeter's hashTree pairs (an element, then the
 * hashTree of its children) and maps the elements Dmeter supports; any other element is kept verbatim as a
 * disabled "unsupported" node and written back unchanged, and properties Dmeter does not edit are kept too,
 * so a plan survives a round trip. Writing produces a file JMeter 5.6 opens (jmeterTestPlan 1.2,
 * properties 5.0, the GUI and test classes JMeter uses). Dmeter-only settings travel as extra
 * `Dmeter.*` string properties, which JMeter keeps and ignores. Secrets are never written: passwords and
 * tokens found in a file are handed back to the caller (for secret storage) and replaced by ${__env(NAME)}.
 */
import { TYPE, TYPES, type Field, type PropValue, type Row } from './catalog';
import { newNode, nodeId, rows, str, walk, type PlanNode } from './model';
import { escXml, kid, parseXml, type XEl } from './xml';

export interface ImportReport {
  /** Elements kept as they were (not run by Dmeter). */
  unsupported: { name: string; element: string; path: string }[];
  notes: string[];
  /** Secrets found in the file: stored by the caller, replaced in the plan by ${__env(name)}. */
  secrets: { name: string; value: string; where: string }[];
}

const HASHTREE = (t: string) => t === 'hashTree' || t === 'org.apache.jorphan.collections.HashTree';
const PROP_TAGS = new Set(['stringProp', 'boolProp', 'intProp', 'longProp', 'doubleProp', 'floatProp', 'collectionProp', 'elementProp', 'objProp', 'mapProp', 'FloatProperty', 'DoubleProperty']);

/** Java's String.hashCode, which JMeter uses to name entries of some collections. */
export function javaHash(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return String(h);
}

/* ---------- reading ---------- */

const pname = (p: XEl) => p.attrs.name ?? kid(p, 'name')?.text ?? '';
const pval = (p: XEl) => (kid(p, 'value') ? kid(p, 'value')!.text : p.text);

class Props {
  readonly byName = new Map<string, XEl>();
  readonly used = new Set<string>();
  constructor(public el: XEl, private src: string) {
    for (const c of el.children) if (PROP_TAGS.has(c.tag) || c.tag.endsWith('Prop') || c.tag.endsWith('Property')) this.byName.set(pname(c), c);
  }
  has(n: string) { return this.byName.has(n); }
  get(n: string): XEl | undefined { if (this.byName.has(n)) this.used.add(n); return this.byName.get(n); }
  str(n: string, d = ''): string { const p = this.get(n); return p ? pval(p) : d; }
  bool(n: string, d = false): boolean { const p = this.get(n); return p ? pval(p).trim() === 'true' : d; }
  /** The XML of the properties nobody read. */
  extra(): string[] { return [...this.byName].filter(([n]) => !this.used.has(n)).map(([, p]) => this.src.slice(p.start, p.end)); }
}

/** Entries of a collectionProp (or of the Arguments element inside an elementProp). */
function entries(p: XEl | undefined): XEl[] {
  if (!p) return [];
  if (p.tag === 'collectionProp') return p.children.filter((c) => c.tag === 'elementProp' || c.tag.endsWith('Prop'));
  const col = p.children.find((c) => c.tag === 'collectionProp');
  return col ? entries(col) : [];
}
const sub = (e: XEl, n: string) => { const c = e.children.find((x) => pname(x) === n); return c ? pval(c) : ''; };
const subBool = (e: XEl, n: string, d: boolean) => { const c = e.children.find((x) => pname(x) === n); return c ? pval(c).trim() === 'true' : d; };

function argsRows(p: XEl | undefined): Row[] {
  return entries(p).map((e) => ({ name: sub(e, 'Argument.name') || e.attrs.name || '', value: sub(e, 'Argument.value') }));
}

/** The type of a JMX element, or null when Dmeter does not support it. */
function typeOf(el: XEl, ps: Props): string | null {
  const tc = el.attrs.testclass ?? el.tag, gui = el.attrs.guiclass ?? '';
  const kind = ps.byName.get('Dmeter.kind');
  if (kind) { const k = pval(kind); const t = { soap: 'SoapRequest', grpc: 'GrpcRequest', ws: 'WebSocketRequest' }[k]; if (t) return t; }
  if (tc === 'HTTPSamplerProxy' || tc === 'HTTPSampler2' || tc === 'HTTPSampler') return gui === 'GraphQLHTTPSamplerGui' ? 'GraphQLRequest' : 'HttpRequest';
  if (tc === 'ConfigTestElement') return gui === 'HttpDefaultsGui' ? 'HttpDefaults' : null;
  if (tc === 'ResultCollector') return { ViewResultsFullVisualizer: 'ViewResultsTree', SummaryReport: 'SummaryReport', StatVisualizer: 'AggregateReport', RespTimeGraphVisualizer: 'ResponseTimeGraph' }[gui] ?? null;
  if (tc === 'XPathExtractor' || tc === 'XPath2Extractor') return 'XPathExtractor';
  if (tc === 'XPathAssertion' || tc === 'XPath2Assertion') return 'XPathAssertion';
  if (/^(JSR223(Sampler|PreProcessor|PostProcessor|Assertion))$/.test(tc)) return { JSR223Sampler: 'JsSampler', JSR223PreProcessor: 'JsPreProcessor', JSR223PostProcessor: 'JsPostProcessor', JSR223Assertion: 'JsAssertion' }[tc]!;
  if (tc === 'vn.zalopay.benchmark.GRPCSampler') return 'GrpcRequest';
  if (tc === 'eu.luminis.jmeter.wssampler.RequestResponseWebSocketSampler') return 'WebSocketRequest';
  const t = TYPES.find((x) => x.type !== 'Unsupported' && !['HttpRequest', 'GraphQLRequest', 'SoapRequest', 'GrpcRequest', 'WebSocketRequest', 'HttpDefaults'].includes(x.type) && x.category !== 'listener' && x.jmx.testclass === tc);
  return t ? t.type : null;
}

/** Field keys a type reads and writes itself (not as simple properties, not as Dmeter.* extras). */
const CUSTOM: Record<string, string[]> = {
  TestPlan: ['variables'],
  ThreadGroup: ['threads', 'rampUp', 'loops'], SetupThreadGroup: ['threads', 'rampUp', 'loops'], PostThreadGroup: ['threads', 'rampUp', 'loops'],
  HttpRequest: ['bodyMode', 'params', 'body', 'files'], HttpDefaults: ['params'], GraphQLRequest: [],
  SoapRequest: ['url', 'envelope'], HeaderManager: ['headers'], CookieManager: ['cookies'], UserDefinedVariables: ['variables'], AuthManager: ['auth'],
  ResponseAssertion: ['rule', 'not', 'or', 'patterns'], ThroughputController: ['percent'], ConstantThroughputTimer: ['throughput'], ModuleController: ['target'],
  ViewResultsTree: [],
};

/** Old or alternative property names → the field they fill (XPath Extractor v1). */
const ALIAS: Record<string, Record<string, string>> = {
  XPathExtractor: { 'XPathExtractor.refname': 'refname', 'XPathExtractor.xpathQuery': 'xpath', 'XPathExtractor.matchNumber': 'matchNumber', 'XPathExtractor.default': 'default' },
};

const JS_LANG = (l: string) => (/^(javascript|js|ecmascript|nashorn|rhino|graal\.js)$/i.test(l.trim()) ? 'javascript' : l.trim().toLowerCase() || 'groovy');

interface Ctx { src: string; report: ImportReport; path: string[] }

function readElement(el: XEl, tree: XEl | undefined, ctx: Ctx): PlanNode {
  const ps = new Props(el, ctx.src);
  const name = el.attrs.testname ?? el.tag;
  const enabled = el.attrs.enabled !== 'false';
  const type = typeOf(el, ps);
  const here = [...ctx.path, name].join(' › ');
  if (!type) {
    ctx.report.unsupported.push({ name, element: el.attrs.testclass ?? el.tag, path: here });
    return { id: nodeId(), type: 'Unsupported', name, enabled: false, props: {}, children: [], jmx: { tag: el.tag, testclass: el.attrs.testclass, guiclass: el.attrs.guiclass, raw: ctx.src.slice(el.start, el.end), rawTree: tree ? ctx.src.slice(tree.start, tree.end) : undefined } };
  }
  const t = TYPE.get(type)!;
  const n = newNode(type, name);
  n.id = nodeId();
  n.enabled = enabled;
  const comment = ps.str('TestPlan.comments');
  if (comment) n.comment = comment;
  const custom = new Set(CUSTOM[type] ?? []);
  // Simple properties.
  for (const f of t.fields) {
    if (custom.has(f.key)) continue;
    if (f.jmx && ps.has(f.jmx)) n.props[f.key] = f.jtype === 'bool' ? ps.bool(f.jmx) : ps.str(f.jmx);
    else if (!f.jmx && ps.has(`Dmeter.${f.key}`)) n.props[f.key] = fromDmeter(f, ps.str(`Dmeter.${f.key}`));
  }
  if (type === 'HttpRequest' || type === 'GraphQLRequest' || type === 'HttpDefaults') for (const k of ['protocol', 'domain', 'port', 'path']) if (!ps.has(`HTTPSampler.${k}`)) n.props[k] = '';
  for (const [jmxName, key] of Object.entries(ALIAS[el.attrs.testclass ?? ''] ?? {})) if (ps.has(jmxName)) n.props[key] = ps.str(jmxName);
  ps.get('Dmeter.kind');
  // Types with structure.
  readCustom(type, n, ps, el, ctx);
  if (/^Js/.test(type)) n.props.language = JS_LANG(str(n.props.language));
  n.jmx = { tag: el.tag, guiclass: el.attrs.guiclass, testclass: el.attrs.testclass, extra: ps.extra() };
  if (!n.jmx.extra?.length) delete n.jmx.extra;
  // Children.
  if (tree) n.children = readTree(tree, { ...ctx, path: [...ctx.path, name] });
  if (type === 'SoapRequest') n.children = n.children.filter((c) => !(c.type === 'HeaderManager' && c.jmx?.extra?.some((x) => x.includes('Dmeter.generated'))));
  notes(type, n, ctx, here);
  return n;
}

function fromDmeter(f: Field, v: string): PropValue {
  if (f.kind === 'table') { try { const a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch { return []; } }
  if (f.kind === 'bool') return v === 'true';
  return v;
}

function readCustom(type: string, n: PlanNode, ps: Props, el: XEl, ctx: Ctx) {
  const p = n.props;
  switch (type) {
    case 'TestPlan': p.variables = argsRows(ps.get('TestPlan.user_defined_variables')); break;
    case 'ThreadGroup': case 'SetupThreadGroup': case 'PostThreadGroup': {
      p.threads = ps.str('ThreadGroup.num_threads', '1'); p.rampUp = ps.str('ThreadGroup.ramp_time', '1');
      const mc = ps.get('ThreadGroup.main_controller');
      const loops = mc ? sub(mc, 'LoopController.loops') : '1';
      p.loops = mc && subBool(mc, 'LoopController.continue_forever', false) && loops === '' ? '-1' : loops || '1';
      break;
    }
    case 'OpenModelThreadGroup': ps.get('ThreadGroup.main_controller'); break;
    case 'HttpRequest': case 'HttpDefaults': case 'GraphQLRequest': case 'SoapRequest': {
      const raw = ps.bool('HTTPSampler.postBodyRaw');
      const args = entries(ps.get('HTTPsampler.Arguments'));
      if (type === 'HttpRequest' && raw) { p.bodyMode = 'raw'; p.body = args.map((a) => sub(a, 'Argument.value')).join(''); }
      else if (type === 'HttpRequest' || type === 'HttpDefaults') p.params = args.map((a) => ({ name: sub(a, 'Argument.name') || a.attrs.name || '', value: sub(a, 'Argument.value'), encode: subBool(a, 'HTTPArgument.always_encode', false) }));
      if (type === 'HttpRequest') p.files = entries(ps.get('HTTPsampler.Files')).map((f) => ({ path: sub(f, 'File.path') || f.attrs.name || '', param: sub(f, 'File.paramname'), mime: sub(f, 'File.mimetype') }));
      if (type === 'GraphQLRequest' && !str(p.query) && args.length) {
        try { const j = JSON.parse(args.map((a) => sub(a, 'Argument.value')).join('')); p.query = j.query ?? ''; p.operationName = j.operationName ?? ''; p.variables = j.variables ? JSON.stringify(j.variables, null, 2) : ''; } catch { /* left as is */ }
      }
      if (type === 'SoapRequest') {
        p.envelope = args.map((a) => sub(a, 'Argument.value')).join('');
        p.url = httpUrl(ps.str('HTTPSampler.protocol'), ps.str('HTTPSampler.domain'), ps.str('HTTPSampler.port'), ps.str('HTTPSampler.path'));
        for (const k of ['HTTPSampler.method', 'HTTPSampler.follow_redirects', 'HTTPSampler.use_keepalive']) ps.get(k);
      }
      if (type === 'GraphQLRequest') ps.get('HTTPSampler.postBodyRaw');
      break;
    }
    case 'HeaderManager': p.headers = entries(ps.get('HeaderManager.headers')).map((h) => ({ name: sub(h, 'Header.name'), value: sub(h, 'Header.value') })); break;
    case 'CookieManager': p.cookies = entries(ps.get('CookieManager.cookies')).map((c) => ({ name: c.attrs.name ?? '', value: sub(c, 'Cookie.value'), domain: sub(c, 'Cookie.domain'), path: sub(c, 'Cookie.path'), secure: subBool(c, 'Cookie.secure', false) })); break;
    case 'UserDefinedVariables': p.variables = argsRows(ps.get('Arguments.arguments') ? el : undefined); ps.get('Arguments.arguments'); break;
    case 'AuthManager': p.auth = entries(ps.get('AuthManager.auth_list')).map((a) => ({ url: sub(a, 'Authorization.url'), username: sub(a, 'Authorization.username'), password: sub(a, 'Authorization.password'), mechanism: sub(a, 'Authorization.mechanism') || 'BASIC', domain: sub(a, 'Authorization.domain'), realm: sub(a, 'Authorization.realm') })); break;
    case 'ResponseAssertion': {
      const bits = Number(ps.str('Assertion.test_type', '16')) || 0;
      p.rule = bits & 1 ? 'matches' : bits & 2 ? 'contains' : bits & 8 ? 'equals' : 'substring';
      p.not = !!(bits & 4); p.or = !!(bits & 32);
      p.patterns = entries(ps.get('Asserion.test_strings') ?? ps.get('Assertion.test_strings')).map((s) => ({ value: pval(s) }));
      break;
    }
    case 'ThroughputController': p.percent = ps.str('ThroughputController.percentThroughput', '100'); break;
    case 'ConstantThroughputTimer': p.throughput = ps.str('throughput', '0'); break;
    case 'ModuleController': p.target = entries(ps.get('ModuleController.node_path')).map((s) => pval(s)).join('/'); break;
    case 'JsSampler': case 'JsPreProcessor': case 'JsPostProcessor': case 'JsAssertion': { const f = ps.byName.get('filename'); if (f && pval(f).trim()) ctx.report.notes.push(`${n.name}: the script file ${pval(f)} is not loaded; paste the script in.`); break; }
    case 'GrpcRequest': if ((el.attrs.testclass ?? '').startsWith('vn.zalopay')) {
      p.host = ps.str('GRPCSampler.host'); p.port = ps.str('GRPCSampler.port'); p.method = ps.str('GRPCSampler.fullMethod'); p.request = ps.str('GRPCSampler.requestJson');
      p.metadata = ps.str('GRPCSampler.metadata'); p.tls = ps.bool('GRPCSampler.isTls'); p.protoFolder = ps.str('GRPCSampler.protoFolder'); p.importPaths = ps.str('GRPCSampler.libFolder'); p.deadline = ps.str('GRPCSampler.deadline', '10000');
      p.reflect = !str(p.protoFolder);
    } else for (const k of ['script', 'scriptLanguage', 'parameters', 'filename', 'cacheKey']) ps.get(k);
      break;
    case 'WebSocketRequest': if ((el.attrs.testclass ?? '').startsWith('eu.luminis')) {
      const tls = ps.bool('TLS'); const port = ps.str('port');
      p.url = `${tls ? 'wss' : 'ws'}://${ps.str('server')}${port && port !== (tls ? '443' : '80') ? `:${port}` : ''}${ps.str('path') || '/'}`;
      p.messages = [{ send: ps.str('requestData'), expect: '*' }];
      p.sessionSeconds = String(Math.max(1, Math.round((Number(ps.str('readTimeout', '6000')) || 6000) / 1000)));
    } else for (const k of ['script', 'scriptLanguage', 'parameters', 'filename', 'cacheKey']) ps.get(k);
      break;
  }
}

function notes(type: string, n: PlanNode, ctx: Ctx, here: string) {
  const r = ctx.report;
  if (/^Js/.test(type) && n.props.language !== 'javascript' && str(n.props.script).trim()) r.notes.push(`${here}: a ${n.props.language} script is kept for JMeter but not run by k6 (rewrite it in JavaScript to run it).`);
  if (type === 'AuthManager') {
    for (const row of rows(n.props.auth)) {
      const pw = String(row.password ?? '');
      if (pw && !pw.includes('${')) {
        const name = secretName(`AUTH_${String(row.username ?? '')}_${hostPart(String(row.url ?? ''))}`);
        r.secrets.push({ name, value: pw, where: `${here}: password of ${row.username}` });
        row.password = `\${__env(${name})}`;
      }
    }
  }
  if (type === 'HeaderManager') {
    for (const row of rows(n.props.headers)) {
      const v = String(row.value ?? '');
      if (/^(authorization|proxy-authorization|x-api-key|api-key|x-auth-token)$/i.test(String(row.name ?? '')) && v && !v.includes('${')) {
        const m = /^(Bearer|Basic|Token)\s+(.+)$/i.exec(v);
        const name = secretName(`HEADER_${String(row.name)}`);
        r.secrets.push({ name, value: m ? m[2] : v, where: `${here}: header ${row.name}` });
        row.value = m ? `${m[1]} \${__env(${name})}` : `\${__env(${name})}`;
      }
    }
  }
}

const hostPart = (u: string) => { try { return new URL(u).hostname; } catch { return u; } };
export const secretName = (s: string) => `DM_${s.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'SECRET'}`;

export function httpUrl(protocol: string, domain: string, port: string, path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  if (!domain) return path;
  const proto = protocol || 'http';
  return `${proto}://${domain}${port && !((proto === 'http' && port === '80') || (proto === 'https' && port === '443')) ? `:${port}` : ''}${path.startsWith('/') || !path ? path : `/${path}`}`;
}

function readTree(tree: XEl, ctx: Ctx): PlanNode[] {
  const out: PlanNode[] = [];
  const kids = tree.children;
  for (let i = 0; i < kids.length; i++) {
    const el = kids[i];
    if (HASHTREE(el.tag)) continue;
    const next = kids[i + 1] && HASHTREE(kids[i + 1].tag) ? kids[i + 1] : undefined;
    if (next) i++;
    out.push(readElement(el, next, ctx));
  }
  return out;
}

/** Read a .jmx file: the plan and what could not be carried over. */
export function jmxToPlan(src: string): { plan: PlanNode; report: ImportReport } {
  const doc = parseXml(src);
  const root = doc.children.find((c) => c.tag === 'jmeterTestPlan');
  if (!root) throw new Error('This is not a JMeter test plan (no <jmeterTestPlan>).');
  const top = root.children.find((c) => HASHTREE(c.tag));
  if (!top) throw new Error('The test plan is empty (no hashTree).');
  const report: ImportReport = { unsupported: [], notes: [], secrets: [] };
  const nodes = readTree(top, { src, report, path: [] });
  let plan = nodes.find((x) => x.type === 'TestPlan');
  if (!plan) { plan = newNode('TestPlan'); plan.children = nodes; report.notes.push('No Test Plan element: one was added.'); }
  return { plan, report };
}

/* ---------- writing ---------- */

export interface ExportOptions {
  /** Write gRPC / WebSocket samplers as the JMeter plugins' samplers (jmeter-grpc-request, WebSocket Samplers) rather than as stock JSR223 Samplers. */
  pluginClasses?: boolean;
}

class W {
  lines: string[] = [];
  constructor(public depth = 0) {}
  line(s: string) { this.lines.push('  '.repeat(this.depth) + s); }
  in(fn: () => void) { this.depth++; fn(); this.depth--; }
}

const isInt = (v: string) => /^-?\d+$/.test(v.trim());
function prop(w: W, kind: 'string' | 'bool' | 'int' | 'long', name: string, v: PropValue | undefined) {
  const s = typeof v === 'boolean' ? String(v) : str(v);
  if (kind === 'bool') return w.line(`<boolProp name="${escXml(name)}">${s === 'true'}</boolProp>`);
  if ((kind === 'int' || kind === 'long') && isInt(s)) return w.line(`<${kind}Prop name="${escXml(name)}">${s.trim()}</${kind}Prop>`);
  w.line(s === '' ? `<stringProp name="${escXml(name)}"></stringProp>` : `<stringProp name="${escXml(name)}">${escXml(s)}</stringProp>`);
}
function numProp(w: W, tag: 'doubleProp' | 'FloatProperty', name: string, v: string) {
  const n = Number(v);
  if (!isFinite(n) || v.trim() === '') { prop(w, 'string', name, v); return; }
  w.line(`<${tag}>`); w.in(() => { w.line(`<name>${escXml(name)}</name>`); w.line(`<value>${Number.isInteger(n) ? n.toFixed(1) : String(n)}</value>`); w.line('<savedValue>0.0</savedValue>'); }); w.line(`</${tag}>`);
}
function argsProp(w: W, name: string, rowsIn: Row[], http: boolean, withGui = true) {
  const attrs = withGui ? ` guiclass="${http ? 'HTTPArgumentsPanel' : 'ArgumentsPanel'}" testclass="Arguments" testname="User Defined Variables"` : '';
  w.line(`<elementProp name="${escXml(name)}" elementType="Arguments"${attrs}>`);
  w.in(() => argsCollection(w, rowsIn, http));
  w.line('</elementProp>');
}
function argsCollection(w: W, rowsIn: Row[], http: boolean) {
  if (!rowsIn.length) { w.line('<collectionProp name="Arguments.arguments"/>'); return; }
  w.line('<collectionProp name="Arguments.arguments">');
  w.in(() => {
    for (const r of rowsIn) {
      const nm = String(r.name ?? '');
      w.line(`<elementProp name="${escXml(nm)}" elementType="${http ? 'HTTPArgument' : 'Argument'}">`);
      w.in(() => {
        if (http) prop(w, 'bool', 'HTTPArgument.always_encode', r.encode === true);
        prop(w, 'string', 'Argument.value', String(r.value ?? ''));
        prop(w, 'string', 'Argument.metadata', '=');
        if (http && nm) prop(w, 'bool', 'HTTPArgument.use_equals', true);
        if (nm || !http) prop(w, 'string', 'Argument.name', nm);
      });
      w.line('</elementProp>');
    }
  });
  w.line('</collectionProp>');
}

const SAVE_CONFIG = ['time', 'latency', 'timestamp', 'success', 'label', 'code', 'message', 'threadName', 'dataType', '-encoding', 'assertions', 'subresults', '-responseData', '-samplerData', '-xml', 'fieldNames', '-responseHeaders', '-requestHeaders', '-responseDataOnError', 'saveAssertionResultsFailureMessage', '#assertionsResultsToSave', 'bytes', 'sentBytes', 'url', 'threadCounts', 'idleTime', 'connectTime'];

function writeNode(w: W, n: PlanNode, o: ExportOptions) {
  if (n.type === 'Unsupported' && n.jmx?.raw) {
    // Verbatim: text inside (scripts, bodies) keeps its exact whitespace.
    w.line(n.jmx.raw);
    w.line(n.jmx.rawTree ?? '<hashTree/>');
    return;
  }
  const t = TYPE.get(n.type)!;
  const p = n.props;
  let cls = { ...t.jmx };
  const keep = n.jmx?.testclass && n.jmx.tag;
  if (keep && (n.type === 'XPathExtractor' || n.type === 'XPathAssertion' || n.type === 'GrpcRequest' || n.type === 'WebSocketRequest' || /^Js/.test(n.type))) cls = { tag: n.jmx!.tag!, guiclass: n.jmx!.guiclass ?? cls.guiclass, testclass: n.jmx!.testclass! };
  if (!keep && o.pluginClasses && n.type === 'GrpcRequest') cls = { tag: 'vn.zalopay.benchmark.GRPCSampler', guiclass: 'vn.zalopay.benchmark.GRPCSamplerGui', testclass: 'vn.zalopay.benchmark.GRPCSampler' };
  if (!keep && o.pluginClasses && n.type === 'WebSocketRequest') cls = { tag: 'eu.luminis.jmeter.wssampler.RequestResponseWebSocketSampler', guiclass: 'eu.luminis.jmeter.wssampler.RequestResponseWebSocketSamplerGui', testclass: 'eu.luminis.jmeter.wssampler.RequestResponseWebSocketSampler' };
  const plugin = cls.testclass.includes('.');
  w.line(`<${cls.tag} guiclass="${escXml(cls.guiclass)}" testclass="${escXml(cls.testclass)}" testname="${escXml(n.name)}" enabled="${n.enabled}">`);
  w.in(() => {
    if (n.comment) prop(w, 'string', 'TestPlan.comments', n.comment);
    const custom = new Set(CUSTOM[n.type] ?? []);
    const carrier = (n.type === 'GrpcRequest' || n.type === 'WebSocketRequest') && !plugin;
    const xpathV1 = n.type === 'XPathExtractor' && cls.testclass === 'XPathExtractor';
    for (const f of t.fields) {
      if (custom.has(f.key) || (f.show && !f.show(p) && f.jmx === undefined)) continue;
      if (plugin && (n.type === 'GrpcRequest' || n.type === 'WebSocketRequest')) continue;
      if (f.jmx && !xpathV1) prop(w, f.jtype ?? 'string', f.jmx, p[f.key]);
      else if (!f.jmx) {
        const v = p[f.key];
        if (v === undefined) continue;
        prop(w, 'string', `Dmeter.${f.key}`, Array.isArray(v) ? JSON.stringify(v) : typeof v === 'boolean' ? String(v) : v);
      }
    }
    if (xpathV1) for (const [jn, key] of Object.entries(ALIAS.XPathExtractor)) prop(w, 'string', jn, p[key]);
    writeCustom(w, n, cls, carrier);
    for (const x of n.jmx?.extra ?? []) w.line(x);
  });
  w.line(`</${cls.tag}>`);
  const kids = [...n.children];
  if (n.type === 'SoapRequest') kids.unshift(soapHeaders(n));
  if (!kids.length) { w.line('<hashTree/>'); return; }
  w.line('<hashTree>');
  w.in(() => { for (const c of kids) writeNode(w, c, o); });
  w.line('</hashTree>');
}

function soapHeaders(n: PlanNode): PlanNode {
  const v = str(n.props.version), action = str(n.props.action);
  const headers: Row[] = v === '1.2' ? [{ name: 'Content-Type', value: `application/soap+xml; charset=utf-8${action ? `; action="${action}"` : ''}` }] : v === 'xmlrpc' ? [{ name: 'Content-Type', value: 'text/xml; charset=utf-8' }] : [{ name: 'Content-Type', value: 'text/xml; charset=utf-8' }, { name: 'SOAPAction', value: `"${action}"` }];
  const h = newNode('HeaderManager', 'SOAP headers', { headers });
  h.jmx = { extra: ['<stringProp name="Dmeter.generated">true</stringProp>'] };
  return h;
}

function writeCustom(w: W, n: PlanNode, cls: { tag: string; testclass: string }, carrier: boolean) {
  const p = n.props;
  const has = (k: string) => n.jmx?.extra?.some((x) => x.includes(`name="${k}"`) || x.includes(`<name>${k}</name>`));
  switch (n.type) {
    case 'TestPlan': argsProp(w, 'TestPlan.user_defined_variables', rows(p.variables), false); break;
    case 'ThreadGroup': case 'SetupThreadGroup': case 'PostThreadGroup': {
      prop(w, 'int', 'ThreadGroup.num_threads', p.threads); prop(w, 'int', 'ThreadGroup.ramp_time', p.rampUp);
      w.line('<elementProp name="ThreadGroup.main_controller" elementType="LoopController" guiclass="LoopControlPanel" testclass="LoopController" testname="Loop Controller">');
      w.in(() => { prop(w, 'string', 'LoopController.loops', p.loops); prop(w, 'bool', 'LoopController.continue_forever', false); });
      w.line('</elementProp>');
      break;
    }
    case 'OpenModelThreadGroup': w.line('<elementProp name="ThreadGroup.main_controller" elementType="OpenModelThreadGroupController"/>'); break;
    case 'HttpRequest': {
      const raw = p.bodyMode === 'raw';
      prop(w, 'bool', 'HTTPSampler.postBodyRaw', raw);
      if (raw) argsProp(w, 'HTTPsampler.Arguments', [{ name: '', value: str(p.body) }], true, false);
      else argsProp(w, 'HTTPsampler.Arguments', rows(p.params), true);
      const files = rows(p.files).filter((f) => String(f.path ?? ''));
      if (files.length) {
        w.line('<elementProp name="HTTPsampler.Files" elementType="HTTPFileArgs">');
        w.in(() => { w.line('<collectionProp name="HTTPFileArgs.files">'); w.in(() => { for (const f of files) { w.line(`<elementProp name="${escXml(String(f.path))}" elementType="HTTPFileArg">`); w.in(() => { prop(w, 'string', 'File.mimetype', String(f.mime ?? '')); prop(w, 'string', 'File.path', String(f.path)); prop(w, 'string', 'File.paramname', String(f.param ?? '')); }); w.line('</elementProp>'); } }); w.line('</collectionProp>'); });
        w.line('</elementProp>');
      }
      break;
    }
    case 'HttpDefaults': argsProp(w, 'HTTPsampler.Arguments', rows(p.params), true); break;
    case 'GraphQLRequest': {
      prop(w, 'bool', 'HTTPSampler.postBodyRaw', true);
      let variables: unknown = undefined;
      try { variables = str(p.variables).trim() ? JSON.parse(str(p.variables)) : undefined; } catch { variables = str(p.variables); }
      const body = JSON.stringify({ operationName: str(p.operationName) || null, variables: variables ?? {}, query: str(p.query) });
      argsProp(w, 'HTTPsampler.Arguments', [{ name: '', value: body }], true, false);
      break;
    }
    case 'SoapRequest': {
      prop(w, 'string', 'Dmeter.kind', 'soap');
      prop(w, 'string', 'HTTPSampler.path', p.url); prop(w, 'string', 'HTTPSampler.method', 'POST');
      prop(w, 'bool', 'HTTPSampler.follow_redirects', true); prop(w, 'bool', 'HTTPSampler.use_keepalive', true);
      prop(w, 'bool', 'HTTPSampler.postBodyRaw', true);
      argsProp(w, 'HTTPsampler.Arguments', [{ name: '', value: str(p.envelope) }], true, false);
      break;
    }
    case 'HeaderManager': {
      const hs = rows(p.headers);
      if (!hs.length) { w.line('<collectionProp name="HeaderManager.headers"/>'); break; }
      w.line('<collectionProp name="HeaderManager.headers">');
      w.in(() => { for (const h of hs) { w.line('<elementProp name="" elementType="Header">'); w.in(() => { prop(w, 'string', 'Header.name', String(h.name ?? '')); prop(w, 'string', 'Header.value', String(h.value ?? '')); }); w.line('</elementProp>'); } });
      w.line('</collectionProp>');
      break;
    }
    case 'CookieManager': {
      const cs = rows(p.cookies);
      if (!cs.length) { w.line('<collectionProp name="CookieManager.cookies"/>'); break; }
      w.line('<collectionProp name="CookieManager.cookies">');
      w.in(() => { for (const c of cs) { w.line(`<elementProp name="${escXml(String(c.name ?? ''))}" elementType="Cookie" testname="${escXml(String(c.name ?? ''))}">`); w.in(() => { prop(w, 'string', 'Cookie.value', String(c.value ?? '')); prop(w, 'string', 'Cookie.domain', String(c.domain ?? '')); prop(w, 'string', 'Cookie.path', String(c.path ?? '')); prop(w, 'bool', 'Cookie.secure', c.secure === true); prop(w, 'long', 'Cookie.expires', '0'); prop(w, 'bool', 'Cookie.path_specified', true); prop(w, 'bool', 'Cookie.domain_specified', true); }); w.line('</elementProp>'); } });
      w.line('</collectionProp>');
      break;
    }
    case 'UserDefinedVariables': argsCollection(w, rows(p.variables), false); break;
    case 'AuthManager': {
      const as = rows(p.auth);
      if (!as.length) { w.line('<collectionProp name="AuthManager.auth_list"/>'); break; }
      w.line('<collectionProp name="AuthManager.auth_list">');
      w.in(() => { for (const a of as) { w.line('<elementProp name="" elementType="Authorization">'); w.in(() => { prop(w, 'string', 'Authorization.url', String(a.url ?? '')); prop(w, 'string', 'Authorization.username', String(a.username ?? '')); prop(w, 'string', 'Authorization.password', String(a.password ?? '')); prop(w, 'string', 'Authorization.domain', String(a.domain ?? '')); prop(w, 'string', 'Authorization.realm', String(a.realm ?? '')); prop(w, 'string', 'Authorization.mechanism', String(a.mechanism ?? 'BASIC')); }); w.line('</elementProp>'); } });
      w.line('</collectionProp>');
      break;
    }
    case 'ResponseAssertion': {
      const bits = ({ matches: 1, contains: 2, equals: 8, substring: 16 } as Record<string, number>)[str(p.rule)] ?? 16;
      const pats = rows(p.patterns).map((r) => String(r.value ?? ''));
      if (!pats.length) w.line('<collectionProp name="Asserion.test_strings"/>');
      else { w.line('<collectionProp name="Asserion.test_strings">'); w.in(() => { for (const s of pats) prop(w, 'string', javaHash(s), s); }); w.line('</collectionProp>'); }
      prop(w, 'int', 'Assertion.test_type', String(bits | (p.not === true ? 4 : 0) | (p.or === true ? 32 : 0)));
      break;
    }
    case 'ThroughputController': numProp(w, 'FloatProperty', 'ThroughputController.percentThroughput', str(p.percent)); break;
    case 'ConstantThroughputTimer': numProp(w, 'doubleProp', 'throughput', str(p.throughput)); break;
    case 'ModuleController': {
      const parts = str(p.target).split('/').map((s) => s.trim()).filter(Boolean);
      if (parts.length) { w.line('<collectionProp name="ModuleController.node_path">'); w.in(() => { for (const s of parts) prop(w, 'string', javaHash(s), s); }); w.line('</collectionProp>'); }
      break;
    }
    case 'ViewResultsTree': case 'SummaryReport': case 'AggregateReport': case 'ResponseTimeGraph':
      if (n.type !== 'ViewResultsTree' && !has('ResultCollector.error_logging')) prop(w, 'bool', 'ResultCollector.error_logging', false);
      if (!has('saveConfig')) {
        w.line('<objProp>'); w.in(() => { w.line('<name>saveConfig</name>'); w.line('<value class="SampleSaveConfiguration">'); w.in(() => { for (const k of SAVE_CONFIG) w.line(k.startsWith('#') ? `<${k.slice(1)}>0</${k.slice(1)}>` : `<${k.replace('-', '')}>${!k.startsWith('-')}</${k.replace('-', '')}>`); }); w.line('</value>'); }); w.line('</objProp>');
      }
      if (!has('filename')) prop(w, 'string', 'filename', '');
      break;
    case 'GrpcRequest':
      if (carrier) { prop(w, 'string', 'Dmeter.kind', 'grpc'); carrierScript(w, 'gRPC'); }
      else {
        const hp = p;
        prop(w, 'string', 'GRPCSampler.protoFolder', hp.protoFolder); prop(w, 'string', 'GRPCSampler.libFolder', hp.importPaths); prop(w, 'string', 'GRPCSampler.metadata', hp.metadata);
        prop(w, 'string', 'GRPCSampler.host', hp.host); prop(w, 'string', 'GRPCSampler.port', hp.port); prop(w, 'string', 'GRPCSampler.fullMethod', hp.method);
        prop(w, 'string', 'GRPCSampler.deadline', hp.deadline); prop(w, 'bool', 'GRPCSampler.isTls', hp.tls === true); prop(w, 'string', 'GRPCSampler.requestJson', hp.request);
      }
      break;
    case 'WebSocketRequest':
      if (carrier) { prop(w, 'string', 'Dmeter.kind', 'ws'); carrierScript(w, 'WebSocket'); }
      else {
        let u: URL | null = null;
        try { u = new URL(str(p.url)); } catch { /* placeholders */ }
        const m = rows(p.messages)[0];
        prop(w, 'bool', 'createNewConnection', true); prop(w, 'bool', 'TLS', u?.protocol === 'wss:'); prop(w, 'string', 'server', u?.hostname ?? str(p.url));
        prop(w, 'string', 'port', u?.port || (u?.protocol === 'wss:' ? '443' : '80')); prop(w, 'string', 'path', u ? u.pathname + u.search : '/');
        prop(w, 'string', 'payloadType', 'Text'); prop(w, 'string', 'requestData', String(m?.send ?? '')); prop(w, 'string', 'readTimeout', String((Number(str(p.sessionSeconds)) || 6) * 1000));
        prop(w, 'bool', 'loadDataFromFile', false); prop(w, 'string', 'dataFile', ''); prop(w, 'string', 'connectTimeout', '20000');
      }
      break;
  }
  void cls;
}

/** A stock JSR223 Sampler standing in for a gRPC / WebSocket sampler: it opens in any JMeter and says where it runs. */
function carrierScript(w: W, what: string) {
  prop(w, 'string', 'scriptLanguage', 'groovy');
  prop(w, 'string', 'parameters', '');
  prop(w, 'string', 'filename', '');
  prop(w, 'string', 'cacheKey', 'true');
  prop(w, 'string', 'script', `// ${what} request made with Dmeter: its settings are the Dmeter.* properties. It runs in Dmeter (k6);\n// in JMeter, replace it with a ${what} plugin sampler.\nSampleResult.setSuccessful(false)\nSampleResult.setResponseMessage("${what} request: runs in Dmeter (k6)")`);
}

/** The plan as a .jmx file. */
export function planToJmx(plan: PlanNode, o: ExportOptions = {}): string {
  const w = new W(1);
  w.line('<hashTree>');
  w.in(() => writeNode(w, plan, o));
  w.line('</hashTree>');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<jmeterTestPlan version="1.2" properties="5.0" jmeter="5.6.3">\n${w.lines.join('\n')}\n</jmeterTestPlan>\n`;
}

/** Literal passwords and tokens in a plan (typed in the editor): moved out, replaced by ${__env(NAME)}. */
export function extractSecrets(plan: PlanNode): { name: string; value: string; where: string }[] {
  const report: ImportReport = { unsupported: [], notes: [], secrets: [] };
  walk(plan, (n) => { if (n.type === 'AuthManager' || n.type === 'HeaderManager') notes(n.type, n, { src: '', report, path: [] }, n.name); });
  return report.secrets;
}

/** Plugin elements a plan uses, which JMeter needs installed to open the file. */
export function pluginsNeeded(plan: PlanNode, o: ExportOptions = {}): string[] {
  const out = new Set<string>();
  walk(plan, (n) => {
    const tc = n.jmx?.testclass ?? '';
    if (n.type === 'Unsupported' && tc.includes('.')) out.add(tc);
    if (n.type === 'GrpcRequest' && (tc.startsWith('vn.zalopay') || (!n.jmx?.testclass && o.pluginClasses))) out.add('jmeter-grpc-request (vn.zalopay.benchmark.GRPCSampler)');
    if (n.type === 'WebSocketRequest' && (tc.startsWith('eu.luminis') || (!n.jmx?.testclass && o.pluginClasses))) out.add('WebSocket Samplers (eu.luminis.jmeter.wssampler)');
  });
  return [...out];
}
