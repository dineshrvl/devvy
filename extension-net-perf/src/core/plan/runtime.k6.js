// Dmeter runtime: JMeter semantics on k6 (variables and functions, samples, extractors, assertions,
// timers, controllers, CSV data, the results-tree recorder). Generated scripts embed it as is.
// Each k6 VU has its own copy of this module's state, like a JMeter thread.
function dmeterRuntime(k6, setup) {
  const http = k6.http, check = k6.check, sleep = k6.sleep, exec = k6.exec;
  const M = {
    sample: new k6.Trend('dmeter_sample', true),
    errors: new k6.Rate('dmeter_errors'),
    received: new k6.Counter('dmeter_bytes_received'),
    sent: new k6.Counter('dmeter_bytes_sent'),
  };
  const ENV = typeof __ENV === 'object' ? __ENV : {};
  const cfg = Object.assign({ record: { max: 20, maxBody: 16384, errorsOnly: true, debug: false, vus: 2 }, planName: 'Test Plan', totalVUs: 1 }, setup || {});
  const V = {};                     // variables of this thread (user)
  const P = Object.assign({}, cfg.properties || {});  // properties (shared values: -J / setUp groups)
  const state = { last: null, tx: [], counters: {}, once: {}, inter: {}, total: {}, pace: {}, csvPos: {}, iter: 0, done: false, recorded: 0, warned: {}, tgIter: 0 };
  const NEXT_LOOP = { dmeter: 'next loop' }, STOP_THREAD = { dmeter: 'stop thread' }, BREAK = { dmeter: 'break loop' };
  const NODE = { i: Number(ENV.DMETER_NODE_INDEX) || 0, n: Math.max(1, Number(ENV.DMETER_NODE_COUNT) || 1) };
  /** An index over the whole test when the load is split over nodes and k6 gives no global number (node i takes i, i+n, …). k6's iterationInTest and idInTest are already unique across execution segments. */
  const globalIdx = (k) => k * NODE.n + NODE.i;
  const vuId = () => (exec && exec.vu ? exec.vu.idInTest : (typeof __VU === 'number' ? __VU : 1));

  /* ---------- ${variables} and ${__functions()} ---------- */
  const cache = {};
  function parse(s) {
    if (cache[s]) return cache[s];
    const out = [];
    let i = 0, lit = '';
    while (i < s.length) {
      if (s[i] === '\\' && s[i + 1] === '$' && s[i + 2] === '{') { lit += '${'; i += 3; continue; }
      if (s[i] === '$' && s[i + 1] === '{') {
        let depth = 1, j = i + 2;
        while (j < s.length && depth) { if (s[j] === '$' && s[j + 1] === '{') { depth++; j++; } else if (s[j] === '}') depth--; j++; }
        if (depth) { lit += s.slice(i); break; }
        if (lit) { out.push(lit); lit = ''; }
        const inner = s.slice(i + 2, j - 1);
        const fm = /^(__\w+)(?:\(([\s\S]*)\))?$/.exec(inner);
        if (fm) out.push({ fn: fm[1], args: splitArgs(fm[2] || '').map(parse), raw: s.slice(i, j) });
        else out.push({ v: inner, raw: s.slice(i, j) });
        i = j;
        continue;
      }
      lit += s[i++];
    }
    if (lit) out.push(lit);
    cache[s] = out;
    return out;
  }
  function splitArgs(a) {
    const out = [];
    let cur = '', depth = 0;
    for (let i = 0; i < a.length; i++) {
      const c = a[i];
      if (c === '\\' && a[i + 1] === ',') { cur += ','; i++; continue; }
      if (c === '$' && a[i + 1] === '{') depth++;
      if (c === '}' && depth) depth--;
      if (c === ',' && !depth) { out.push(cur); cur = ''; continue; }
      cur += c;
    }
    if (a.length) out.push(cur);
    return out;
  }
  function run(tokens) {
    if (tokens.length === 1 && typeof tokens[0] === 'string') return tokens[0];
    let s = '';
    for (const t of tokens) {
      if (typeof t === 'string') s += t;
      else if (t.fn) { const v = callFn(t.fn, t.args); s += v === undefined ? t.raw : v; }
      else s += Object.prototype.hasOwnProperty.call(V, t.v) && V[t.v] !== null && V[t.v] !== undefined ? V[t.v] : t.raw;
    }
    return s;
  }
  function sub(s) { return s === undefined || s === null ? '' : run(parse(String(s))); }
  function store(name, v) { if (name) V[sub(name).trim()] = String(v); return String(v); }
  const evalCache = {};
  function jsEval(expr) {
    const f = evalCache[expr] || (evalCache[expr] = new Function('vars', 'props', 'return (' + expr + ');'));
    return f(varsApi, propsApi);
  }
  function fmtNum(n, fmt) {
    if (!fmt) return String(n);
    const m = /^([^0#]*)([0#]+)(.*)$/.exec(fmt);
    if (!m) return String(n);
    const zeros = (m[2].match(/0/g) || []).length;
    let s = String(Math.abs(n));
    while (s.length < zeros) s = '0' + s;
    return m[1] + (n < 0 ? '-' : '') + s + m[3];
  }
  function fmtTime(fmt, d) {
    if (!fmt) return String(d.getTime());
    if (fmt === '/1000') return String(Math.floor(d.getTime() / 1000));
    const p = (n, w) => { let s = String(n); while (s.length < w) s = '0' + s; return s; };
    return fmt.replace(/yyyy|yy|MM|dd|HH|mm|ss|SSS|'[^']*'/g, (k) => ({ yyyy: d.getFullYear(), yy: p(d.getFullYear() % 100, 2), MM: p(d.getMonth() + 1, 2), dd: p(d.getDate(), 2), HH: p(d.getHours(), 2), mm: p(d.getMinutes(), 2), ss: p(d.getSeconds(), 2), SSS: p(d.getMilliseconds(), 3) })[k] ?? k.slice(1, -1));
  }
  function uuid() {
    if (typeof crypto === 'object' && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); });
  }
  function callFn(name, argTokens) {
    const a = (i) => (argTokens[i] ? run(argTokens[i]) : '');
    switch (name) {
      case '__Random': { const lo = parseInt(a(0), 10) || 0, hi = parseInt(a(1), 10) || 0; return store(a(2), lo + Math.floor(Math.random() * (hi - lo + 1))); }
      case '__RandomString': { const n = parseInt(a(0), 10) || 0, chars = a(1) || 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'; let s = ''; for (let i = 0; i < n; i++) s += chars[Math.floor(Math.random() * chars.length)]; return store(a(2), s); }
      case '__UUID': return uuid();
      case '__time': return store(a(1), fmtTime(a(0), new Date()));
      case '__counter': { const per = a(0).toUpperCase() !== 'FALSE'; const k = per ? '_c_user' : '_c_all'; state.counters[k] = (state.counters[k] || 0) + 1; const n = per ? state.counters[k] : (state.counters[k] - 1) * Math.max(1, cfg.totalVUs) + vuId(); return store(a(1), n); }
      case '__P': { const v = P[a(0)] ?? ENV[a(0)]; return v !== undefined ? String(v) : (argTokens.length > 1 ? a(1) : '1'); }
      case '__property': { const v = P[a(0)] ?? ENV[a(0)]; return store(a(1), v !== undefined ? v : a(2)); }
      case '__setProperty': P[a(0)] = a(1); return a(2) === 'true' ? a(1) : '';
      case '__env': { const v = ENV[a(0)]; return store(a(1), v !== undefined ? v : a(2)); }
      case '__threadNum': return String(vuId());
      case '__V': { const n = a(0); return Object.prototype.hasOwnProperty.call(V, n) ? V[n] : (argTokens.length > 1 ? a(1) : n); }
      case '__eval': return sub(a(0));
      case '__evalVar': return sub(V[a(0)] || '');
      case '__intSum': case '__longSum': { const nums = argTokens.map((_t, i) => a(i)); const last = nums.length > 2 && !/^-?\d+$/.test(nums[nums.length - 1]) ? nums.pop() : ''; return store(last, nums.reduce((s, x) => s + (parseInt(x, 10) || 0), 0)); }
      case '__urlencode': return encodeURIComponent(a(0)).replace(/%20/g, '+');
      case '__urldecode': return decodeURIComponent(a(0).replace(/\+/g, ' '));
      case '__base64Encode': return store(a(1), k6.encoding ? k6.encoding.b64encode(a(0)) : a(0));
      case '__base64Decode': return store(a(1), k6.encoding ? k6.encoding.b64decode(a(0), 'std', 's') : a(0));
      case '__chooseRandom': { const vals = argTokens.map((_t, i) => a(i)); const v = vals.pop(); return store(v, vals[Math.floor(Math.random() * vals.length)]); }
      case '__isVarDefined': return String(Object.prototype.hasOwnProperty.call(V, a(0)));
      case '__log': console.log(a(0)); return a(0);
      case '__TestPlanName': return cfg.planName;
      case '__jexl3': case '__jexl2': case '__groovy': case '__javaScript': {
        const expr = a(0).replace(/vars\.get\(/g, 'vars.get(').replace(/\beq\b/g, '==').replace(/\bne\b/g, '!=');
        try { return store(a(1), String(jsEval(expr))); } catch (e) { warn(name + ': ' + e); return 'false'; }
      }
      default: warn('The function ' + name + ' is not supported in Dmeter: left as is.'); return undefined;
    }
  }
  function warn(msg) { if (!state.warned[msg]) { state.warned[msg] = true; console.warn(msg); } }
  const num = (s, d) => { const n = Number(sub(s)); return isFinite(n) ? n : d; };

  /* ---------- JMeter-style objects for JavaScript snippets ---------- */
  const varsApi = {
    get: (n) => (Object.prototype.hasOwnProperty.call(V, n) ? V[n] : null), put: (n, v) => { V[n] = v === null || v === undefined ? v : String(v); },
    getObject: (n) => V[n], putObject: (n, v) => { V[n] = v; }, remove: (n) => { const v = V[n]; delete V[n]; return v; },
    incr: (n, by) => { V[n] = String((parseInt(V[n], 10) || 0) + (by || 1)); return V[n]; }, entries: () => Object.assign({}, V),
  };
  const propsApi = { get: (n) => P[n], put: (n, v) => { P[n] = v; }, getProperty: (n, d) => (P[n] !== undefined ? P[n] : d), setProperty: (n, v) => { P[n] = v; }, remove: (n) => { delete P[n]; } };
  const logApi = { info: (m) => console.log(m), warn: (m) => console.warn(m), error: (m) => console.error(m), debug: () => undefined };
  function prevApi(s) {
    s = s || { label: '', ok: true, code: '', message: '', body: '', time: 0, resHeaders: {} };
    return {
      getResponseDataAsString: () => String(s.body || ''), getResponseData: () => String(s.body || ''), getResponseCode: () => s.code, getResponseMessage: () => s.message,
      getTime: () => s.time, getLatency: () => s.latency || s.time, isSuccessful: () => s.ok, setSuccessful: (b) => { s.ok = !!b; }, getSampleLabel: () => s.label,
      getURL: () => s.url, getResponseHeaders: () => headerText(s.resHeaders), getRequestHeaders: () => headerText(s.reqHeaders), getBytesAsLong: () => s.bytes || 0,
      setResponseMessage: (m) => { s.message = String(m); }, setResponseCode: (c) => { s.code = String(c); }, setResponseData: (d) => { s.body = String(d); },
      setResponseCodeOK: () => { s.code = '200'; }, sampleStart: () => undefined, sampleEnd: () => undefined, setIgnore: () => undefined,
    };
  }
  const ctxApi = () => ({ getThreadNum: () => vuId(), getVariables: () => varsApi, getPreviousResult: () => prevApi(state.last), getProperties: () => propsApi });
  function snippet(fn, params, extra) {
    const ps = sub(params || '');
    return fn(Object.assign({ vars: varsApi, props: propsApi, log: logApi, prev: prevApi(state.last), ctx: ctxApi(), Parameters: ps, args: ps ? ps.split(/\s+/) : [], OUT: logApi }, extra || {}));
  }

  /* ---------- helpers ---------- */
  function headerText(h) { if (!h) return ''; return Object.keys(h).map((k) => k + ': ' + (Array.isArray(h[k]) ? h[k].join(', ') : h[k])).join('\n'); }
  const clip = (s, n) => { s = s === undefined || s === null ? '' : String(s); return s.length > n ? s.slice(0, n) + '\n… (' + (s.length - n) + ' more characters)' : s; };
  function toRe(src) {
    let flags = '';
    const m = /^\(\?([imsx]+)\)/.exec(src);
    if (m) { flags = m[1].replace(/x/g, ''); src = src.slice(m[0].length); }
    return new RegExp(src, flags + 'g');
  }
  function pickMatch(list, nr) {
    if (!list.length) return { found: false };
    if (nr === 0) return { found: true, one: list[Math.floor(Math.random() * list.length)] };
    if (nr < 0) return { found: true, all: list };
    return nr <= list.length ? { found: true, one: list[nr - 1] } : { found: false };
  }
  function setMatches(name, r, def, clearAll) {
    if (clearAll) { for (const k of Object.keys(V)) if (k.indexOf(name + '_') === 0 && /^_(\d+|matchNr|ALL)$/.test(k.slice(name.length))) delete V[k]; }
    if (r.all) { r.all.forEach((v, i) => { V[name + '_' + (i + 1)] = v; }); V[name + '_matchNr'] = String(r.all.length); return; }
    V[name] = r.found ? r.one : def;
    if (clearAll && !r.found) V[name + '_matchNr'] = '0';
  }
  function fieldOf(s, f) {
    switch (String(f)) {
      case 'true': case 'Assertion.response_headers': return headerText(s.resHeaders);
      case 'request_headers': case 'Assertion.request_headers': return headerText(s.reqHeaders);
      case 'URL': case 'Assertion.sample_label': return s.url || '';
      case 'code': case 'Assertion.response_code': return s.code;
      case 'message': case 'Assertion.response_message': return s.message;
      case 'Assertion.request_data': return s.reqBody || '';
      default: return String(s.body === undefined || s.body === null ? '' : s.body);
    }
  }

  /* JSONPath: $ . .. [n] [*] ['k'] [a,b] [s:e] [?(@.k == 'v')] */
  function jsonPath(obj, path) {
    let p = String(path || '').trim();
    if (!p || p === '$') return [obj];
    if (p[0] !== '$') p = '$.' + p;
    let cur = [obj], i = 1;
    const kids = (o) => (o && typeof o === 'object' ? (Array.isArray(o) ? o : Object.keys(o).map((k) => o[k])) : []);
    const deepAll = (o) => { const out = [o]; for (const c of kids(o)) out.push(...deepAll(c)); return out; };
    const key = (list, k) => { const out = []; for (const o of list) { if (k === '*') out.push(...kids(o)); else if (o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k)) out.push(o[k]); } return out; };
    while (i < p.length) {
      if (p[i] === '.' && p[i + 1] === '.') {
        i += 2;
        cur = [].concat(...cur.map(deepAll));
        const m = /^([\w$-]+|\*)/.exec(p.slice(i));
        if (m) { cur = key(cur, m[1]); i += m[1].length; }
        continue;
      }
      if (p[i] === '.') { i++; const m = /^([^.[]+)/.exec(p.slice(i)); if (m) { cur = key(cur, m[1].trim()); i += m[1].length; } continue; }
      if (p[i] === '[') {
        let depth = 0, j = i, q = '';
        for (; j < p.length; j++) { const c = p[j]; if (q) { if (c === q) q = ''; continue; } if (c === '"' || c === "'") q = c; else if (c === '[') depth++; else if (c === ']' && !--depth) break; }
        const inner = p.slice(i + 1, j).trim();
        i = j + 1;
        if (inner === '*') { cur = key(cur, '*'); continue; }
        if (inner[0] === '?') {
          const expr = inner.replace(/^\?\s*\(|\)\s*$/g, '').replace(/@/g, '$_');
          let f;
          try { f = new Function('$_', 'try { return (' + expr + '); } catch (e) { return false; }'); } catch (e) { cur = []; continue; }
          const out = [];
          for (const o of cur) for (const c of (Array.isArray(o) ? o : [o])) if (f(c)) out.push(c);
          cur = out;
          continue;
        }
        const parts = inner.split(',').map((x) => x.trim());
        const out = [];
        for (const o of cur) for (const part of parts) {
          const sl = /^(-?\d*):(-?\d*)$/.exec(part);
          if (sl && Array.isArray(o)) { const n = o.length; let a = sl[1] === '' ? 0 : Number(sl[1]), b = sl[2] === '' ? n : Number(sl[2]); if (a < 0) a += n; if (b < 0) b += n; out.push(...o.slice(a, b)); continue; }
          if (/^-?\d+$/.test(part) && Array.isArray(o)) { const k = Number(part); const v = o[k < 0 ? o.length + k : k]; if (v !== undefined) out.push(v); continue; }
          const k = part.replace(/^['"]|['"]$/g, '');
          if (o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k)) out.push(o[k]);
        }
        cur = out;
        continue;
      }
      i++;
    }
    return cur;
  }
  const jsonText = (v) => (v === null ? 'null' : typeof v === 'object' ? JSON.stringify(v) : String(v));

  /* XPath (a useful subset): //a/b, /a/b, *, /text(), /@attr, by local name. All matches, as text. */
  function xmlAll(xml, path) {
    const steps = [];
    let src = String(path).trim().replace(/\/text\(\)$/, '');
    let attr = null;
    const am = /\/@([\w.:-]+)$/.exec(src);
    if (am) { attr = am[1].replace(/^[\w.-]+:/, ''); src = src.slice(0, -am[0].length); }
    let deep = !src.startsWith('/');
    for (const p of src.match(/\/\/?|[^/]+/g) || []) {
      if (p[0] === '/') { deep = p === '//'; continue; }
      steps.push({ name: p.replace(/\[.*\]$/, '').replace(/^[\w.-]+:/, ''), deep });
      deep = false;
    }
    if (!steps.length) return [];
    const go = (stack, i, j) => {
      if (j < 0 || (steps[i].name !== '*' && steps[i].name !== stack[j])) return false;
      if (i === 0) return steps[0].deep || j === 0;
      if (!steps[i].deep) return go(stack, i - 1, j - 1);
      for (let k = j - 1; k >= 0; k--) if (go(stack, i - 1, k)) return true;
      return false;
    };
    const decode = (s) => s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, e) => ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" })[e.toLowerCase()] || String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)));
    const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([\w.-]+:)?([\w.-]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
    const stack = [], open = [], out = [];
    let m;
    while ((m = re.exec(String(xml)))) {
      if (m[1] !== undefined) { for (const o of open) o.text += m[1]; continue; }
      if (m[7] !== undefined) { for (const o of open) o.text += decode(m[7]); continue; }
      if (m[4] === undefined) continue;
      if (m[2]) { const top = open[open.length - 1]; if (top && top.depth === stack.length) { out[top.i] = top.text.trim(); open.pop(); } stack.pop(); continue; }
      stack.push(m[4]);
      if (go(stack, steps.length - 1, stack.length - 1)) {
        if (attr) { const a = new RegExp('(?:^|\\s)(?:[\\w.-]+:)?' + attr.replace(/[.]/g, '\\.') + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')').exec(m[5] || ''); if (a) out.push(decode(a[1] !== undefined ? a[1] : a[2])); }
        else if (m[6]) out.push('');
        else { out.push(''); open.push({ depth: stack.length, text: '', i: out.length - 1 }); }
      }
      if (m[6]) stack.pop();
    }
    return out;
  }

  /* ---------- samples ---------- */
  function begin(label, kind) { return { label: sub(label), kind, ok: true, code: '', message: '', body: '', time: 0, start: Date.now(), assertions: [], reqHeaders: {}, resHeaders: {} }; }

  function resolveUrl(defs, s) {
    let path = sub(s.path), proto = sub(s.protocol), domain = sub(s.domain), port = sub(s.port);
    if (/^(https?|wss?):\/\//i.test(path)) return path;
    for (const d of defs) {
      if (!proto) proto = sub(d.protocol);
      if (!domain) domain = sub(d.domain);
      if (!port) port = sub(d.port);
      if (!path) path = sub(d.path);
    }
    proto = (proto || 'http').toLowerCase();
    if (!domain) throw new Error('No server name for ' + s.label + ' (set it, or add HTTP Request Defaults).');
    const p = port && !((proto === 'http' && port === '80') || (proto === 'https' && port === '443')) ? ':' + port : '';
    return proto + '://' + domain + p + (path ? (path[0] === '/' ? path : '/' + path) : '/');
  }
  const enc = (v, on) => (on ? encodeURIComponent(v) : String(v).replace(/ /g, '%20'));

  /** An HTTP sample. r: { method, protocol, domain, port, path, params, body, raw, files, multipart, headers, auth, followRedirects, timeout, defaults, cookies } */
  function httpSample(label, r) {
    const s = begin(label, 'http');
    try {
      let url = resolveUrl(r.defaults || [], Object.assign({ label: s.label }, r));
      const method = (sub(r.method) || 'GET').toUpperCase();
      const headers = {};
      for (const h of r.headers || []) if (h[0]) headers[sub(h[0])] = sub(h[1]);
      const params = [];
      const names = {};
      for (const p of r.params || []) { names[p.name] = true; params.push(p); }
      for (const d of r.defaults || []) for (const p of d.params || []) if (!names[p.name]) params.push(p);
      let body = null;
      if (r.raw) body = sub(r.body);
      else if ((r.files && r.files.length) || r.multipart) {
        body = {};
        for (const p of params) body[sub(p.name)] = sub(p.value);
        for (const f of r.files || []) body[sub(f.param) || 'file'] = http.file(r.fileData[f.path], f.path.split('/').pop(), sub(f.mime) || 'application/octet-stream');
      } else if (params.length) {
        const qs = params.map((p) => (p.name ? enc(sub(p.name), p.encode) + '=' : '') + enc(sub(p.value), p.encode)).join('&');
        if (method === 'GET' || method === 'DELETE' || method === 'HEAD' || method === 'OPTIONS') url += (url.indexOf('?') >= 0 ? '&' : '?') + qs;
        else { body = qs; if (!Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/x-www-form-urlencoded'; }
      }
      const opts = { headers, tags: { name: s.label, dmeter: 'plan' }, redirects: r.followRedirects === false ? 0 : 10, responseType: 'text' };
      if (r.timeout) opts.timeout = Math.max(1, num(r.timeout, 60000)) + 'ms';
      if (r.jar) opts.jar = r.jar;
      for (const a of r.auth || []) {
        const prefix = sub(a.url);
        if (prefix && url.indexOf(prefix) !== 0) continue;
        if (String(a.mechanism).toUpperCase() === 'DIGEST') { opts.auth = 'digest'; url = url.replace(/^(\w+:\/\/)/, '$1' + encodeURIComponent(sub(a.username)) + ':' + encodeURIComponent(sub(a.password)) + '@'); }
        else if (!Object.keys(headers).some((k) => k.toLowerCase() === 'authorization')) headers.Authorization = 'Basic ' + k6.encoding.b64encode(sub(a.username) + ':' + sub(a.password));
        break;
      }
      s.url = url; s.method = method; s.reqHeaders = headers; s.reqBody = typeof body === 'string' ? body : body ? '(multipart form)' : '';
      const res = http.request(method, url, body, opts);
      s.time = res.timings.duration; s.latency = res.timings.waiting; s.connect = res.timings.connecting + res.timings.tls_handshaking;
      s.code = res.status ? String(res.status) : 'Non HTTP response code: ' + (res.error_code || 'error');
      s.message = res.status ? (res.status_text || '').replace(/^\d+\s*/, '') : String(res.error || '');
      s.resHeaders = res.headers || {};
      s.body = res.body === null || res.body === undefined ? '' : String(res.body);
      s.ok = res.status >= 200 && res.status < 400 && !res.error;
      s.bytes = s.body.length + headerText(s.resHeaders).length;
      s.sentBytes = (s.reqBody ? s.reqBody.length : 0) + headerText(headers).length + url.length;
      s.res = res;
    } catch (e) { s.ok = false; s.code = 'Non HTTP response code'; s.message = String(e && e.message ? e.message : e); s.time = Date.now() - s.start; }
    state.last = s;
    return s;
  }

  function graphqlSample(label, r) {
    let variables = sub(r.variables).trim();
    try { variables = variables ? JSON.parse(variables) : {}; } catch (e) { variables = {}; }
    const payload = JSON.stringify({ operationName: sub(r.operationName) || null, variables, query: sub(r.query) });
    const s = httpSample(label, Object.assign({}, r, { raw: true, body: payload.replace(/\$\{/g, '\\${'), headers: [['Content-Type', 'application/json']].concat(r.headers || []) }));
    s.kind = 'graphql';
    if (s.ok) { try { const j = JSON.parse(s.body); if (j && j.errors && j.errors.length) { s.ok = false; s.message = 'GraphQL errors: ' + JSON.stringify(j.errors).slice(0, 300); } } catch (e) { /* not JSON */ } }
    return s;
  }

  function soapSample(label, r) {
    const v = r.version, action = sub(r.action);
    const hs = v === '1.2' ? [['Content-Type', 'application/soap+xml; charset=utf-8' + (action ? '; action="' + action + '"' : '')]] : v === 'xmlrpc' ? [['Content-Type', 'text/xml; charset=utf-8']] : [['Content-Type', 'text/xml; charset=utf-8'], ['SOAPAction', '"' + action + '"']];
    const s = httpSample(label, Object.assign({}, r, { method: 'POST', path: r.url, raw: true, body: r.envelope, headers: hs.concat(r.headers || []) }));
    s.kind = 'soap';
    if (s.ok && /<([\w.-]+:)?Fault[\s>]/.test(s.body)) { s.ok = false; s.message = 'SOAP fault'; }
    return s;
  }

  function grpcSample(label, client, flag, r) {
    const s = begin(label, 'grpc');
    try {
      if (!flag.connected) { client.connect(sub(r.host) + ':' + sub(r.port), { plaintext: !r.tls, reflect: !!r.reflect, timeout: (num(r.deadline, 10000)) + 'ms' }); flag.connected = true; }
      const md = {};
      for (const kv of sub(r.metadata).split(',')) { const i = kv.indexOf(':'); if (i > 0) md[kv.slice(0, i).trim()] = kv.slice(i + 1).trim(); }
      let msg = {};
      try { msg = JSON.parse(sub(r.request) || '{}'); } catch (e) { throw new Error('The request is not JSON: ' + e); }
      s.url = 'grpc://' + sub(r.host) + ':' + sub(r.port) + '/' + sub(r.method); s.method = 'gRPC'; s.reqBody = JSON.stringify(msg); s.reqHeaders = md;
      const res = client.invoke(sub(r.method).replace(/^\//, ''), msg, { metadata: md, tags: { name: s.label, dmeter: 'plan' }, timeout: num(r.deadline, 10000) + 'ms' });
      s.time = Date.now() - s.start;
      s.code = String(res ? res.status : 2);
      s.ok = !!res && res.status === k6.grpc.StatusOK;
      s.body = res && res.message ? JSON.stringify(res.message, null, 2) : res && res.error ? JSON.stringify(res.error) : '';
      s.message = s.ok ? 'OK' : res && res.error ? String(res.error.message || '') : 'gRPC error';
      s.resHeaders = (res && res.headers) || {};
      s.bytes = s.body.length;
    } catch (e) { s.ok = false; s.code = '2'; s.message = String(e && e.message ? e.message : e); s.time = Date.now() - s.start; }
    state.last = s;
    return s;
  }

  function wsSample(label, r) {
    const s = begin(label, 'ws');
    const msgs = (r.messages || []).filter((m) => m.send !== undefined && m.send !== '');
    const got = [];
    let pending = 0;
    try {
      const headers = {};
      for (const h of r.headers || []) if (h[0]) headers[sub(h[0])] = sub(h[1]);
      s.url = sub(r.url); s.method = 'WS'; s.reqHeaders = headers;
      const res = k6.ws.connect(s.url, { headers, tags: { name: s.label, dmeter: 'plan' } }, (socket) => {
        const queue = msgs.map((m) => ({ send: sub(m.send), expect: sub(m.expect || '') }));
        let waiting = null;
        const next = () => { const m = queue.shift(); if (!m) { socket.close(); return; } socket.send(m.send); if (m.expect) { waiting = m; pending++; } else next(); };
        socket.on('open', next);
        socket.on('message', (d) => { got.push(String(d)); if (waiting && (waiting.expect === '*' || String(d).indexOf(waiting.expect) >= 0)) { waiting = null; pending--; next(); } });
        socket.on('error', (e) => { s.message = String(e && e.error ? e.error() : e); });
        socket.setTimeout(() => socket.close(), Math.max(0.1, num(r.sessionSeconds, 5)) * 1000);
      });
      s.time = Date.now() - s.start;
      s.code = String(res ? res.status : 0);
      s.ok = !!res && res.status === 101 && pending === 0 && queueDone(msgs, got);
      if (!s.ok && !s.message) s.message = res && res.status === 101 ? 'expected message not received' : 'no WebSocket upgrade';
      s.body = got.join('\n');
      s.reqBody = msgs.map((m) => sub(m.send)).join('\n');
      s.bytes = s.body.length;
    } catch (e) { s.ok = false; s.message = String(e && e.message ? e.message : e); s.time = Date.now() - s.start; }
    state.last = s;
    return s;
  }
  function queueDone(msgs, got) { return msgs.every((m) => !m.expect || m.expect === '*' || got.some((g) => g.indexOf(sub(m.expect)) >= 0)); }

  /** A JavaScript sample: fn(objects) with SampleResult to set the outcome. */
  function jsSample(label, fn, params) {
    const s = begin(label, 'js');
    const SampleResult = prevApi(s);
    try { const out = snippet(fn, params, { SampleResult, sampler: { getName: () => s.label } }); if (out !== undefined && out !== null && !s.body) s.body = String(out); s.code = s.code || (s.ok ? '200' : '500'); }
    catch (e) { s.ok = false; s.message = String(e && e.message ? e.message : e); s.code = '500'; }
    s.time = Date.now() - s.start;
    state.last = s;
    return s;
  }

  function debugSample(label, showVars, showProps) {
    const s = begin(label, 'debug');
    const lines = [];
    if (showVars) { lines.push('JMeterVariables:'); for (const k of Object.keys(V).sort()) lines.push(k + '=' + V[k]); }
    if (showProps) { lines.push('', 'JMeterProperties:'); for (const k of Object.keys(P).sort()) lines.push(k + '=' + P[k]); }
    s.body = lines.join('\n'); s.code = '200'; s.time = 0;
    state.last = s;
    return s;
  }

  /* ---------- post-processors ---------- */
  function extractJson(s, names, paths, nrs, defs, concat) {
    const ns = sub(names).split(';'), ps = sub(paths).split(';'), ms = sub(nrs).split(';'), ds = sub(defs).split(';');
    let doc;
    try { doc = JSON.parse(s.body); } catch (e) { doc = undefined; }
    ns.forEach((n, i) => {
      n = n.trim();
      if (!n) return;
      const nr = parseInt(ms[i] !== undefined ? ms[i] : ms[0] || '1', 10);
      const list = doc === undefined ? [] : jsonPath(doc, ps[i] !== undefined ? ps[i] : ps[0]).map(jsonText);
      setMatches(n, pickMatch(list, isNaN(nr) ? 1 : nr), ds[i] !== undefined ? ds[i] : '', true);
      if (concat && list.length) V[n + '_ALL'] = list.join(',');
    });
  }
  function extractRegex(s, field, name, regex, template, nr, def, defEmpty) {
    name = sub(name).trim();
    if (!name) return;
    const text = fieldOf(s, field);
    let re;
    try { re = toRe(sub(regex)); } catch (e) { warn('Bad regular expression in ' + name + ': ' + e); return; }
    const list = [];
    let m;
    while ((m = re.exec(text))) { list.push(m); if (m[0] === '') re.lastIndex++; }
    const tpl = sub(template) || '$1$';
    const fill = (mm) => tpl.replace(/\$(\d+)\$/g, (_x, g) => (mm[Number(g)] === undefined ? '' : mm[Number(g)]));
    const n = parseInt(sub(nr), 10);
    const r = pickMatch(list, isNaN(n) ? 1 : n);
    const value = { found: r.found, one: r.one ? fill(r.one) : undefined, all: r.all ? r.all.map(fill) : undefined };
    setMatches(name, value, def !== '' || defEmpty ? sub(def) : '', true);
    if (r.one) r.one.forEach((g, i) => { V[name + '_g' + i] = g === undefined ? '' : g; });
    if (r.one) V[name + '_g'] = String(r.one.length - 1);
  }
  function extractXPath(s, name, xpath, nr, def) {
    name = sub(name).trim();
    if (!name) return;
    const list = xmlAll(s.body, sub(xpath));
    const n = parseInt(sub(nr), 10);
    setMatches(name, pickMatch(list, isNaN(n) ? 1 : n), sub(def), true);
  }
  function extractBoundary(s, field, name, left, right, nr, def, defEmpty) {
    name = sub(name).trim();
    if (!name) return;
    const text = fieldOf(s, field), l = sub(left), r = sub(right);
    const list = [];
    let i = 0;
    for (;;) { const a = text.indexOf(l, i); if (a < 0) break; const b = text.indexOf(r, a + l.length); if (b < 0) break; list.push(text.slice(a + l.length, b)); i = b + r.length; if (!l && !r) break; }
    const n = parseInt(sub(nr), 10);
    setMatches(name, pickMatch(list, isNaN(n) ? 1 : n), def !== '' || defEmpty ? sub(def) : '', true);
  }
  function jsPost(s, fn, params) { snippet(fn, params, { prev: prevApi(s) }); }

  /* ---------- assertions (each also a k6 check) ---------- */
  function assertResult(s, name, failure, msg) {
    s.assertions.push({ name, failure: !!failure, message: failure ? msg : '' });
    if (failure) { s.ok = false; if (!s.failureMessage) s.failureMessage = msg; }
    check(!failure, { [s.label + ': ' + name]: (ok) => ok }, { name: s.label });
  }
  function assertResponse(s, name, a) {
    if (a.assumeSuccess) s.ok = true;
    const text = fieldOf(s, a.field);
    const pats = (a.patterns || []).map(sub);
    const test = (p) => {
      let r;
      switch (a.rule) {
        case 'matches': try { r = new RegExp('^(?:' + p + ')$', 's').test(text); } catch (e) { r = false; } break;
        case 'contains': try { r = new RegExp(p, 's').test(text); } catch (e) { r = false; } break;
        case 'equals': r = text === p; break;
        default: r = text.indexOf(p) >= 0;
      }
      return a.not ? !r : r;
    };
    const results = pats.map(test);
    const ok = !pats.length || (a.or ? results.some(Boolean) : results.every(Boolean));
    const bad = pats.filter((_p, i) => !results[i]);
    assertResult(s, name, !ok, sub(a.message) || 'Test failed: ' + String(a.field).replace(/^Assertion\./, '') + ' expected ' + (a.not ? 'not ' : '') + 'to ' + (a.rule === 'equals' ? 'equal' : a.rule === 'matches' ? 'match' : 'contain') + ' /' + bad.join('/ /') + '/');
  }
  function assertJson(s, name, a) {
    let doc, err = '';
    try { doc = JSON.parse(s.body); } catch (e) { err = 'Response is not JSON'; }
    let ok = false;
    if (!err) {
      const found = jsonPath(doc, sub(a.path));
      if (!found.length) err = 'No results for path: ' + sub(a.path);
      else if (!a.validate) ok = true;
      else {
        const v = found[0], want = sub(a.expected);
        if (a.expectNull) ok = v === null;
        else if (a.regex) { try { ok = new RegExp('^(?:' + want + ')$', 's').test(jsonText(v)); } catch (e) { ok = false; } }
        else ok = jsonText(v) === want || (typeof v === 'object' && v !== null && (() => { try { return JSON.stringify(JSON.parse(want)) === JSON.stringify(v); } catch (e) { return false; } })());
        if (!ok) err = 'Value expected to be ' + (a.expectNull ? 'null' : "'" + want + "'") + ", but found '" + jsonText(v) + "'";
      }
    }
    if (a.invert) { ok = !ok; err = ok ? '' : 'Expected not to match: ' + sub(a.path); }
    assertResult(s, name, !ok, err);
  }
  function assertXPath(s, name, xpath, negate) {
    const found = xmlAll(s.body, sub(xpath)).length > 0;
    const ok = negate ? !found : found;
    assertResult(s, name, !ok, 'XPath ' + sub(xpath) + (negate ? ' matched' : ' did not match'));
  }
  function assertDuration(s, name, ms) { const max = num(ms, Infinity); assertResult(s, name, s.time > max, 'The operation lasted too long: it took ' + Math.round(s.time) + ' milliseconds, but should not have lasted longer than ' + max + ' milliseconds.'); }
  function assertSize(s, name, field, op, size) {
    const n = field === 'SizeAssertion.response_headers' ? headerText(s.resHeaders).length : field === 'SizeAssertion.response_data' ? String(s.body).length : field === 'SizeAssertion.response_code' ? String(s.code).length : field === 'SizeAssertion.response_message' ? String(s.message).length : s.bytes || String(s.body).length;
    const want = num(size, 0);
    const ok = { 1: n === want, 2: n !== want, 3: n > want, 4: n < want, 5: n >= want, 6: n <= want }[op];
    assertResult(s, name, !ok, 'The result was ' + n + ' bytes, expected ' + ({ 1: '=', 2: '!=', 3: '>', 4: '<', 5: '>=', 6: '<=' }[op]) + ' ' + want + ' bytes');
  }
  function assertJs(s, name, fn, params) {
    const ar = { failure: false, message: '', setFailure(b) { this.failure = !!b; }, setFailureMessage(m) { this.message = String(m); }, isFailure() { return this.failure; } };
    try { snippet(fn, params, { prev: prevApi(s), SampleResult: prevApi(s), AssertionResult: ar }); } catch (e) { ar.failure = true; ar.message = String(e && e.message ? e.message : e); }
    assertResult(s, name, ar.failure, ar.message || 'JSR223 assertion failed');
  }

  /* ---------- timers ---------- */
  function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  function poisson(l) { if (l <= 0) return 0; if (l > 500) return Math.max(0, Math.round(l + Math.sqrt(l) * gauss())); const L = Math.exp(-l); let k = 0, p = 1; do { k++; p *= Math.random(); } while (p > L); return k - 1; }
  const timer = {
    constant: (d) => num(d, 0),
    uniform: (d, r) => num(d, 0) + Math.random() * num(r, 0),
    gaussian: (d, r) => Math.max(0, num(d, 0) + gauss() * num(r, 0)),
    poisson: (d, r) => num(d, 0) + poisson(num(r, 0)),
    throughput: (key, perMin, mode) => {
      const rate = num(perMin, 0);
      if (rate <= 0) return 0;
      let interval = 60000 / rate;
      if (String(mode) !== '0') {
        const active = exec && exec.instance ? Math.max(1, exec.instance.vusActive) : 1;
        interval *= active * NODE.n;
      }
      const now = Date.now(), next = (state.pace[key] || now) + interval;
      const wait = Math.max(0, (state.pace[key] ? next : now) - now);
      state.pace[key] = now + wait;
      return wait;
    },
  };
  function wait(ms) {
    if (!(ms > 0)) return;
    for (const t of state.tx) if (!t.timers) t.excl += ms;
    sleep(ms / 1000);
  }

  /* ---------- finishing a sample: metrics, the recorder, the error action ---------- */
  function end(s, tg) {
    s.end = Date.now();
    const tags = { name: s.label, ok: String(s.ok), proto: s.kind };
    if (s.method) tags.method = s.method;
    if (!s.ok) tags.code = String(s.failureMessage ? 'Assertion failed' : s.code || 'error').slice(0, 60);
    M.sample.add(s.time, tags);
    M.errors.add(!s.ok, { name: s.label });
    if (s.bytes) M.received.add(s.bytes, { name: s.label });
    if (s.sentBytes) M.sent.add(s.sentBytes, { name: s.label });
    for (const t of state.tx) { t.n++; if (!s.ok) t.ok = false; }
    record(s);
    if (!s.ok && tg) {
      switch (tg.onError) {
        case 'startnextloop': throw NEXT_LOOP;
        case 'stopthread': throw STOP_THREAD;
        case 'stoptest': case 'stoptestnow': exec.test.abort('Stopped on a sampler error (' + s.label + ')');
      }
    }
  }
  function record(s) {
    const r = cfg.record;
    if (!r || !r.max) return;
    const vu = vuId();
    if (state.recorded >= r.max) return;
    if (r.debug ? vu !== 1 : vu > (r.vus || 2)) return;
    if (r.errorsOnly && !r.debug && s.ok) return;
    state.recorded++;
    const n = r.maxBody || 16384;
    const out = {
      t: s.start, label: s.label, kind: s.kind, ok: s.ok, code: s.code, message: s.message, time: Math.round(s.time * 10) / 10, latency: s.latency, connect: s.connect,
      url: s.url, method: s.method, vu, iter: state.iter, bytes: s.bytes, sentBytes: s.sentBytes,
      reqHeaders: s.reqHeaders, reqBody: clip(s.reqBody, n), resHeaders: s.resHeaders, body: clip(s.body, n), assertions: s.assertions,
    };
    if (r.debug) out.vars = Object.assign({}, V);
    console.log('DMETER_RT ' + JSON.stringify(out));
  }

  /* ---------- controllers ---------- */
  function tx(name, timers, fn) {
    const t = { name: sub(name), start: Date.now(), ok: true, n: 0, timers: !!timers, excl: 0 };
    state.tx.push(t);
    try { fn(); } finally {
      state.tx.pop();
      const dur = Math.max(0, Date.now() - t.start - t.excl);
      M.sample.add(dur, t.ok ? { name: t.name, ok: 'true', proto: 'tx' } : { name: t.name, ok: 'false', proto: 'tx', code: 'Transaction failed' });
      M.errors.add(!t.ok, { name: t.name, tx: 'true' });
      for (const o of state.tx) { if (!t.ok) o.ok = false; if (!o.timers) o.excl += t.excl; }
    }
  }
  function ifCond(cond, useExpression) {
    const v = sub(cond);
    if (useExpression) return v.trim().toLowerCase() === 'true';
    try { return !!jsEval(v); } catch (e) { warn('If Controller condition ' + v + ': ' + e); return false; }
  }
  function whileCond(cond) {
    const c = String(cond).trim();
    if (!c || c === 'LAST') return !state.last || state.last.ok;
    return sub(c).trim() !== 'false';
  }
  const pick = (n) => Math.floor(Math.random() * n);
  function shuffle(n) { const a = []; for (let i = 0; i < n; i++) a.push(i); for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const x = a[i]; a[i] = a[j]; a[j] = x; } return a; }
  function interleave(id, n) { const i = state.inter[id] || 0; state.inter[id] = (i + 1) % n; return i; }
  const percent = (p) => Math.random() * 100 < num(p, 100);
  function total(id, max) { const c = state.total[id] || 0; if (c >= num(max, 1)) return false; state.total[id] = c + 1; return true; }
  function once(id) { if (state.once[id]) return false; state.once[id] = true; return true; }
  function switchIdx(value, names) { const v = sub(value).trim(); const i = names.indexOf(v); if (i >= 0) return i; const n = parseInt(v, 10); return isNaN(n) || n < 0 || n >= names.length ? 0 : n; }
  function forEachVals(input, sep, start, endIdx) {
    const pre = sub(input) + (sep ? '_' : ''), out = [];
    let i = start === '' || start === undefined ? 1 : num(start, 0) + 1;
    const last = endIdx === '' || endIdx === undefined ? Infinity : num(endIdx, Infinity);
    for (; i <= last; i++) { const k = pre + i; if (!Object.prototype.hasOwnProperty.call(V, k)) break; out.push(V[k]); }
    return out;
  }
  function loopCount(n) { const v = num(n, 1); return v < 0 ? Infinity : v; }

  /* ---------- config: variables, CSV, counters, random variables, cookies ---------- */
  function setVars(list) { for (const kv of list) V[kv[0]] = sub(kv[1]); }
  function parseCsv(text, delim, quoted) {
    const rows = [];
    const d = delim === '\\t' ? '\t' : delim || ',';
    for (const line of String(text).split(/\r?\n/)) {
      if (!line.length) continue;
      if (!quoted) { rows.push(line.split(d)); continue; }
      const out = [];
      let cur = '', q = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
        else if (c === '"' && cur === '') q = true;
        else if (line.substr(i, d.length) === d) { out.push(cur); cur = ''; i += d.length - 1; }
        else cur += c;
      }
      out.push(cur);
      rows.push(out);
    }
    return rows;
  }
  /** The next line of a CSV data set (once per iteration). */
  function csvNext(id, rows, c) {
    const names = c.names.length ? c.names : (rows[0] || []);
    const data = c.names.length && !c.ignoreFirst ? rows : rows.slice(1);
    if (!data.length) return;
    let idx;
    if (c.mode === 'shareMode.thread') { idx = state.csvPos[id] || 0; state.csvPos[id] = idx + 1; }
    else idx = exec && exec.scenario ? exec.scenario.iterationInTest : globalIdx(state.iter);
    if (idx >= data.length && !c.recycle) {
      if (c.stopThread) throw STOP_THREAD;
      for (const n of names) V[n.trim()] = '<EOF>';
      return;
    }
    const row = data[idx % data.length];
    names.forEach((n, i) => { V[n.trim()] = row[i] === undefined ? '' : row[i]; });
  }
  function counter(id, c) {
    const start = num(c.start, 0), incr = num(c.incr, 1) || 1, end = c.end === '' ? Infinity : num(c.end, Infinity);
    let v;
    if (c.perUser) {
      v = state.counters[id] === undefined ? start : state.counters[id] + incr;
      if (c.resetOnIteration && state.counters[id + '_it'] !== state.tgIter) v = state.counters[id + '_it'] === undefined ? start : start;
      if (v > end) v = start;
      state.counters[id] = v; state.counters[id + '_it'] = state.tgIter;
    } else {
      const k = exec && exec.scenario ? exec.scenario.iterationInTest : globalIdx(state.iter);
      const span = end === Infinity ? Infinity : Math.floor((end - start) / incr) + 1;
      v = start + incr * (span === Infinity ? k : k % span);
    }
    V[sub(c.name)] = fmtNum(v, sub(c.format));
  }
  function randomVar(c) {
    const lo = num(c.min, 1), hi = num(c.max, lo);
    V[sub(c.name)] = fmtNum(lo + Math.floor(Math.random() * (hi - lo + 1)), sub(c.format));
  }

  /* ---------- a thread group's iteration ---------- */
  /** Called first in each iteration. False when this user has stopped. */
  function iteration(tg, init) {
    if (tg.done) { sleep(1); return false; }
    tg.iter = (tg.iter || 0) + 1;
    state.iter++; state.tgIter++;
    state.tg = tg;
    if (tg.iter === 1 && tg.stagger > 0) {
      const n = Math.max(1, tg.threads), k = (vuId() - 1) % n;
      wait((tg.stagger * 1000 * k) / n);
    }
    if (tg.iter === 1 || !tg.sameUser) { if (init) init(); }
    return true;
  }
  function guard(tg, fn) {
    try { fn(); } catch (e) {
      if (e === NEXT_LOOP || e === BREAK) return;
      if (e === STOP_THREAD) { tg.done = true; return; }
      throw e;
    }
  }
  function loopBody(fn) { try { fn(); return true; } catch (e) { if (e === BREAK) return false; throw e; } }
  function adopt(data) { if (data && data.properties) Object.assign(P, data.properties); }
  function flow(action, target, ms) {
    switch (String(action)) {
      case '1': wait(num(ms, 0)); return;
      case '0': case '2': if (String(target) === '2') exec.test.abort('Stopped by a Flow Control Action'); throw STOP_THREAD;
      case '3': throw NEXT_LOOP;
      case '5': throw BREAK;
    }
  }

  return {
    sub, V, P, vars: varsApi, props: propsApi, jsonPath, xmlAll, parseCsv, callFn,
    http: httpSample, graphql: graphqlSample, soap: soapSample, grpc: grpcSample, ws: wsSample, js: jsSample, debug: debugSample,
    extractJson, extractRegex, extractXPath, extractBoundary, jsPost, snippet,
    assertResponse, assertJson, assertXPath, assertDuration, assertSize, assertJs,
    timer, wait, end, tx, ifCond, whileCond, pick, shuffle, interleave, percent, total, once, switchIdx, forEachVals, loopCount, loopBody,
    setVars, csvNext, counter, randomVar, iteration, guard, adopt, flow, state, BREAK, NEXT_LOOP, STOP_THREAD,
  };
}
