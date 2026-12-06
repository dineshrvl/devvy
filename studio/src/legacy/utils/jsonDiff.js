/**
 * Structural JSON diff engine shared by Smart JSON Diff and JSON Compare.
 * Pure functions with no DOM use, so the same code runs in the Web Worker and in tests.
 *
 * diffJson(left, right, options) -> { diffs, summary, byField, keys, truncated }
 *   diff: { op: 'added' | 'removed' | 'changed' | 'moved', path, label, field, pl, pr, left, right }
 *     path   JSONPath of the value (left side; right side for added values)
 *     label  the same path with key-matched array items written as [id=42]
 *     field  the path with every array index replaced by [*] (used for grouping and ignore rules)
 *     pl/pr  path tokens on the left and right side (indexes differ when items are matched by key)
 */

export const DEFAULT_OPTIONS = {
  /** 'index': compare arrays by position. 'unordered': any order. 'key': match objects by an id field, other arrays in any order. */
  arrays: 'index',
  /** Key field used for every array of objects that has it. Empty: detect. */
  key: '',
  /** Key field per array, by field path or glob: { '$.orders[*].lines': 'sku' } */
  keysByPath: {},
  /** Detect a key field (id, uuid, code ...) when none is given. */
  autoKey: true,
  /** Report key-matched items whose relative order changed. */
  moves: false,
  /** Paths or key names to leave out: 'updatedAt', '$.meta.*', '**.etag', '$.items[*].ts' */
  ignore: [],
  ignoreCase: false,
  ignoreWhitespace: false,
  /** Numbers that differ by no more than this are equal. */
  tolerance: 0,
  /** "1" equals 1 and "true" equals true. */
  coerce: false,
  /** A key that is null on one side and absent on the other is equal. */
  nullIsMissing: false,
  maxDiffs: 200000,
};

/* --------------------------------------------------------------------------------------- */
/* Paths                                                                                    */
/* --------------------------------------------------------------------------------------- */

const SIMPLE_KEY = /^[A-Za-z_$][\w$]*$/;
export const pathSegment = (t) => (typeof t === 'number' ? `[${t}]` : SIMPLE_KEY.test(t) ? `.${t}` : `[${JSON.stringify(t)}]`);
export function toJsonPath(tokens) {
  let s = '$';
  for (const t of tokens) s += pathSegment(t);
  return s;
}
export function toPointer(tokens) {
  let s = '';
  for (const t of tokens) s += '/' + String(t).replace(/~/g, '~0').replace(/\//g, '~1');
  return s;
}
export function fromPointer(pointer) {
  if (pointer === '') return [];
  if (pointer[0] !== '/') throw new Error(`Invalid JSON Pointer: ${pointer}`);
  return pointer.slice(1).split('/').map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
}

/** Compile an ignore rule or key-path rule to a test on a field path such as $.users[*].name */
export function compilePattern(pattern) {
  const p = String(pattern).trim();
  if (!p) return null;
  if (SIMPLE_KEY.test(p) || (!/[.$*[\]]/.test(p))) {
    // bare key name: that key anywhere
    const seg = pathSegment(p);
    return (field) => field.endsWith(seg);
  }
  let src = p.replace(/\[\d+\]/g, '[*]');
  if (src.startsWith('$..')) src = '**.' + src.slice(3);
  else if (!src.startsWith('$') && !src.startsWith('**')) src = '$.' + src;
  let re = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '*' && src[i + 1] === '*') { re += '.*'; i++; if (src[i + 1] === '.') { re += '\\.'; i++; } continue; }
    if (c === '[' && src[i + 1] === '*' && src[i + 2] === ']') { re += '\\[\\*\\]'; i += 2; continue; }
    if (c === '.' && src[i + 1] === '*' && src[i + 2] !== '*') { re += '(?:\\.[^.\\[\\]]+|\\[\\*\\])'; i++; continue; }
    if (c === '*') { re += '[^.\\[\\]]*'; continue; }
    re += /[.$^+?()[\]{}|\\]/.test(c) ? '\\' + c : c;
  }
  const rx = new RegExp('^' + re + '$');
  return (field) => rx.test(field);
}

/* --------------------------------------------------------------------------------------- */
/* Values                                                                                   */
/* --------------------------------------------------------------------------------------- */

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const kind = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

function normString(s, o) {
  if (o.ignoreWhitespace) s = s.trim().replace(/\s+/g, ' ');
  if (o.ignoreCase) s = s.toLowerCase();
  return s;
}

/** Are two non-container values equal under the options? */
export function scalarEqual(a, b, o) {
  if (a === b) return true;
  const ta = typeof a, tb = typeof b;
  if (ta === 'number' && tb === 'number') return o.tolerance > 0 && Math.abs(a - b) <= o.tolerance;
  if (ta === 'string' && tb === 'string') return (o.ignoreCase || o.ignoreWhitespace) && normString(a, o) === normString(b, o);
  if (o.coerce && a !== null && b !== null && ta !== 'object' && tb !== 'object') {
    if ((ta === 'number' || tb === 'number') && (ta === 'string' || tb === 'string')) {
      const s = ta === 'string' ? a : b, n = ta === 'number' ? a : b;
      if (s.trim() !== '' && Number.isFinite(Number(s))) return Number(s) === n || (o.tolerance > 0 && Math.abs(Number(s) - n) <= o.tolerance);
      return false;
    }
    return normString(String(a), o) === normString(String(b), o);
  }
  return false;
}

/** Canonical text of a value under the options: equal values give equal text. */
function canon(v, field, ctx) {
  if (v === null) return 'null';
  if (Array.isArray(v)) {
    const f = field + '[*]';
    const parts = v.map((x) => canon(x, f, ctx));
    if (ctx.o.arrays !== 'index') parts.sort();
    return '[' + parts.join(',') + ']';
  }
  if (typeof v === 'object') {
    const keys = Object.keys(v).sort();
    let s = '{';
    for (const k of keys) {
      const f = field + pathSegment(k);
      if (ctx.ignored(f)) continue;
      if (ctx.o.nullIsMissing && v[k] === null) continue;
      s += JSON.stringify(k) + ':' + canon(v[k], f, ctx) + ',';
    }
    return s + '}';
  }
  if (typeof v === 'string') {
    const s = normString(v, ctx.o);
    return ctx.o.coerce ? s : JSON.stringify(s);
  }
  return String(v);
}

const KEY_HINTS = [/^_?id$/i, /^(uuid|guid|key)$/i, /(_id|Id|ID|uuid|guid)$/, /(key|code|sku|slug)$/i, /^(name|email|username)$/i];
function keyRank(k) {
  for (let i = 0; i < KEY_HINTS.length; i++) if (KEY_HINTS[i].test(k)) return i;
  return KEY_HINTS.length;
}
function uniqueScalar(items, key) {
  const seen = new Set();
  for (const it of items) {
    const v = it[key];
    if (v === undefined || v === null || typeof v === 'object') return false;
    const s = typeof v + ':' + v;
    if (seen.has(s)) return false;
    seen.add(s);
  }
  return seen.size > 0;
}
const allObjects = (arr) => arr.length > 0 && arr.every(isObj);

/** Find a field that identifies the objects of both arrays: present everywhere, scalar, unique per array. */
export function detectKey(a, b) {
  const src = a.length ? a : b;
  if (!src.length || !allObjects(a) || !allObjects(b)) return null;
  const sample = [...a.slice(0, 100), ...b.slice(0, 100)];
  let common = Object.keys(sample[0]);
  for (let i = 1; i < sample.length && common.length; i++) { const it = sample[i]; common = common.filter((k) => k in it); }
  common = common.filter((k) => keyRank(k) < KEY_HINTS.length || sample.every((it) => typeof it[k] === 'string' || typeof it[k] === 'number'));
  common.sort((x, y) => keyRank(x) - keyRank(y) || (x < y ? -1 : 1));
  for (const k of common) if (uniqueScalar(a, k) && uniqueScalar(b, k)) return k;
  return null;
}

/* --------------------------------------------------------------------------------------- */
/* Diff                                                                                     */
/* --------------------------------------------------------------------------------------- */

function makeContext(options) {
  const o = { ...DEFAULT_OPTIONS, ...(options || {}) };
  const ignoreTests = (o.ignore || []).map(compilePattern).filter(Boolean);
  const ignoreCache = new Map();
  const ignored = ignoreTests.length
    ? (field) => { let r = ignoreCache.get(field); if (r === undefined) { r = ignoreTests.some((t) => t(field)); ignoreCache.set(field, r); } return r; }
    : () => false;
  const keyRules = Object.entries(o.keysByPath || {}).map(([p, k]) => [compilePattern(p.replace(/\[\*\]$/, '')), k]).filter(([t, k]) => t && k);
  const keyCache = new Map();
  const ruleKey = (field) => {
    let r = keyCache.get(field);
    if (r === undefined) { r = (keyRules.find(([t]) => t(field)) || [])[1] || null; keyCache.set(field, r); }
    return r;
  };
  return { o, ignored, ruleKey };
}

/** Which key field matches the items of the two arrays at `field`, or null. */
function resolveKey(a, b, field, ctx) {
  if (!allObjects(a) || !allObjects(b)) return null;
  const { o } = ctx;
  const ok = (k) => k && uniqueScalar(a, k) && uniqueScalar(b, k);
  const rule = ctx.ruleKey(field);
  if (rule) return ok(rule) ? rule : null;
  if (o.key && ok(o.key)) return o.key;
  return o.autoKey ? detectKey(a, b) : null;
}

/** Indexes (into seq) of one longest increasing subsequence. */
function lisIndexes(seq) {
  const tails = [], prev = new Array(seq.length);
  for (let i = 0; i < seq.length; i++) {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (seq[tails[mid]] < seq[i]) lo = mid + 1; else hi = mid; }
    prev[i] = lo > 0 ? tails[lo - 1] : -1;
    tails[lo] = i;
  }
  const out = new Set();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) out.add(i);
  return out;
}

export function diffJson(left, right, options) {
  const ctx = makeContext(options);
  const { o } = ctx;
  const diffs = [];
  const keys = {};
  const pl = [], pr = [], pd = [];
  let truncated = false, visited = 0;
  const onProgress = typeof o.onProgress === 'function' ? o.onProgress : null;

  const emit = (op, field, l, r, extra) => {
    if (diffs.length >= o.maxDiffs) { truncated = true; return; }
    const d = { op, path: toJsonPath(op === 'added' ? pr : pl), label: '$' + pd.join(''), field, pl: pl.slice(), pr: pr.slice(), left: l, right: r };
    if (extra) Object.assign(d, extra);
    diffs.push(d);
  };
  const step = (tl, tr, label, fn) => { pl.push(tl); pr.push(tr); pd.push(label); try { fn(); } finally { pl.pop(); pr.pop(); pd.pop(); } };

  function walk(a, b, field) {
    if (truncated) return;
    if (onProgress && (++visited & 0xffff) === 0) onProgress(visited);
    const ka = kind(a), kb = kind(b);
    if (ka === 'object' && kb === 'object') return walkObject(a, b, field);
    if (ka === 'array' && kb === 'array') return walkArray(a, b, field);
    if (ka !== 'object' && ka !== 'array' && kb !== 'object' && kb !== 'array') {
      if (!scalarEqual(a, b, o)) emit('changed', field, a, b, ka !== kb ? { typeChanged: true } : null);
      return;
    }
    emit('changed', field, a, b, { typeChanged: true });
  }

  function walkObject(a, b, field) {
    for (const k of Object.keys(a)) {
      const f = field + pathSegment(k);
      if (ctx.ignored(f)) continue;
      const seg = pathSegment(k);
      if (k in b) step(k, k, seg, () => walk(a[k], b[k], f));
      else if (!(o.nullIsMissing && a[k] === null)) step(k, k, seg, () => emit('removed', f, a[k], undefined));
    }
    for (const k of Object.keys(b)) {
      if (k in a) continue;
      const f = field + pathSegment(k);
      if (ctx.ignored(f)) continue;
      if (o.nullIsMissing && b[k] === null) continue;
      step(k, k, pathSegment(k), () => emit('added', f, undefined, b[k]));
    }
  }

  function walkArray(a, b, field) {
    const f = field + '[*]';
    if (ctx.ignored(f)) return;
    if (o.arrays === 'index') {
      const n = Math.min(a.length, b.length);
      for (let i = 0; i < n; i++) step(i, i, `[${i}]`, () => walk(a[i], b[i], f));
      for (let i = n; i < a.length; i++) step(i, i, `[${i}]`, () => emit('removed', f, a[i], undefined));
      for (let j = n; j < b.length; j++) step(j, j, `[${j}]`, () => emit('added', f, undefined, b[j]));
      return;
    }
    const key = o.arrays === 'key' ? resolveKey(a, b, field, ctx) : null;
    if (key) {
      keys[field] = key;
      const byKey = new Map();
      for (let j = 0; j < b.length; j++) { const v = b[j][key]; byKey.set(typeof v + ':' + v, j); }
      const matchedA = [], matchedB = [];
      const seenB = new Uint8Array(b.length);
      for (let i = 0; i < a.length; i++) {
        const v = a[i][key];
        const j = byKey.get(typeof v + ':' + v);
        const label = `[${key}=${typeof v === 'string' ? JSON.stringify(v) : v}]`;
        if (j === undefined) { step(i, i, label, () => emit('removed', f, a[i], undefined)); continue; }
        seenB[j] = 1; matchedA.push(i); matchedB.push(j);
        step(i, j, label, () => walk(a[i], b[j], f));
      }
      for (let j = 0; j < b.length; j++) {
        if (seenB[j]) continue;
        const v = b[j][key];
        step(j, j, `[${key}=${typeof v === 'string' ? JSON.stringify(v) : v}]`, () => emit('added', f, undefined, b[j]));
      }
      if (o.moves && matchedB.length > 1) {
        const keep = lisIndexes(matchedB);
        for (let n = 0; n < matchedB.length; n++) {
          if (keep.has(n)) continue;
          const i = matchedA[n], j = matchedB[n], v = a[i][key];
          step(i, j, `[${key}=${typeof v === 'string' ? JSON.stringify(v) : v}]`, () => emit('moved', f, a[i], b[j], { from: i, to: j }));
        }
      }
      return;
    }
    // Any order: pair equal items first, then the most similar leftovers.
    const buckets = new Map();
    const canonB = new Array(b.length);
    for (let j = 0; j < b.length; j++) {
      const c = canonB[j] = canon(b[j], f, ctx);
      const list = buckets.get(c);
      if (list) list.push(j); else buckets.set(c, [j]);
    }
    const restA = [];
    const usedB = new Uint8Array(b.length);
    for (let i = 0; i < a.length; i++) {
      const list = buckets.get(canon(a[i], f, ctx));
      if (list && list.length) usedB[list.shift()] = 1; else restA.push(i);
    }
    const restB = [];
    for (let j = 0; j < b.length; j++) if (!usedB[j]) restB.push(j);
    if (!restA.length && !restB.length) return;

    const pairs = [];
    if (restA.length && restB.length) {
      if (restA.length * restB.length <= 40000) {
        const scored = [];
        for (const i of restA) for (const j of restB) { const s = similarity(a[i], b[j], o); if (s > 0) scored.push([s, i, j]); }
        scored.sort((x, y) => y[0] - x[0] || x[1] - y[1] || x[2] - y[2]);
        const doneA = new Set(), doneB = new Set();
        for (const [, i, j] of scored) { if (doneA.has(i) || doneB.has(j)) continue; doneA.add(i); doneB.add(j); pairs.push([i, j]); }
        pairs.sort((x, y) => x[0] - y[0]);
      } else if (restA.every((i) => !isObj(a[i]) && !Array.isArray(a[i])) || restA.length === restB.length) {
        // Too many to score: pair leftovers in order when the counts agree.
        const n = Math.min(restA.length, restB.length);
        for (let k = 0; k < n; k++) if (kind(a[restA[k]]) === kind(b[restB[k]]) && kind(a[restA[k]]) === 'object') pairs.push([restA[k], restB[k]]);
      }
    }
    const pairedA = new Set(pairs.map((p) => p[0])), pairedB = new Set(pairs.map((p) => p[1]));
    for (const [i, j] of pairs) step(i, j, `[${i}]`, () => walk(a[i], b[j], f));
    for (const i of restA) if (!pairedA.has(i)) step(i, i, `[${i}]`, () => emit('removed', f, a[i], undefined));
    for (const j of restB) if (!pairedB.has(j)) step(j, j, `[${j}]`, () => emit('added', f, undefined, b[j]));
  }

  walk(left, right, '$');
  return { diffs, summary: summarise(diffs), byField: groupByField(diffs), keys, truncated };
}

/** Share of top-level fields two values have in common (0..1). Scalars only match themselves. */
function similarity(a, b, o) {
  if (isObj(a) && isObj(b)) {
    const ka = Object.keys(a);
    if (!ka.length) return 0;
    let same = 0, total = ka.length;
    for (const k of ka) {
      if (!(k in b)) continue;
      const x = a[k], y = b[k];
      if (x !== null && typeof x === 'object') { if (y !== null && typeof y === 'object' && Array.isArray(x) === Array.isArray(y)) same += 0.25; }
      else if (scalarEqual(x, y, o)) same += 1;
    }
    for (const k of Object.keys(b)) if (!(k in a)) total++;
    return same / total;
  }
  if (Array.isArray(a) && Array.isArray(b)) return 0.1;
  return 0;
}

export function summarise(diffs) {
  const s = { added: 0, removed: 0, changed: 0, moved: 0, total: diffs.length };
  for (const d of diffs) s[d.op]++;
  return s;
}

/** Differences grouped by field path (array indexes as [*]), most frequent first. */
export function groupByField(diffs) {
  const map = new Map();
  for (const d of diffs) {
    let g = map.get(d.field);
    if (!g) map.set(d.field, g = { field: d.field, added: 0, removed: 0, changed: 0, moved: 0, total: 0 });
    g[d.op]++; g.total++;
  }
  return [...map.values()].sort((x, y) => y.total - x.total || (x.field < y.field ? -1 : 1));
}

/* --------------------------------------------------------------------------------------- */
/* View helpers: aligned, sorted copies and line numbers                                    */
/* --------------------------------------------------------------------------------------- */

export function sortKeysDeep(v) {
  if (Array.isArray(v)) return v.map(sortKeysDeep);
  if (isObj(v)) { const out = {}; for (const k of Object.keys(v).sort()) out[k] = sortKeysDeep(v[k]); return out; }
  return v;
}

const typeRank = (v) => (v === null ? 0 : typeof v === 'boolean' ? 1 : typeof v === 'number' ? 2 : typeof v === 'string' ? 3 : 4);
function compareScalars(x, y) {
  const rx = typeRank(x), ry = typeRank(y);
  if (rx !== ry) return rx - ry;
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Key field per array path, found by looking at both documents together. */
export function detectKeys(left, right, options) {
  const ctx = makeContext(options);
  const found = {};
  const seen = new Set();
  function walk(a, b, field) {
    if (Array.isArray(a) || Array.isArray(b)) {
      const x = Array.isArray(a) ? a : [], y = Array.isArray(b) ? b : [];
      if (!seen.has(field)) {
        seen.add(field);
        const k = resolveKey(x, y.length ? y : x, field, ctx) || (x.length ? null : resolveKey(y, y, field, ctx));
        if (k) found[field] = k;
      }
      const f = field + '[*]';
      const n = Math.min(Math.max(x.length, y.length), 50);
      for (let i = 0; i < n; i++) walk(x[i], y[i], f);
      return;
    }
    if (isObj(a) || isObj(b)) {
      const x = isObj(a) ? a : {}, y = isObj(b) ? b : {};
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], field + pathSegment(k));
    }
  }
  walk(left, right, '$');
  return found;
}

/**
 * A copy for side-by-side reading: object keys sorted and arrays ordered by their key field
 * (or by value), so equal records sit on the same lines in both documents.
 */
export function alignForView(v, keys, { sortKeys = true, sortArrays = true } = {}, field = '$') {
  if (Array.isArray(v)) {
    const f = field + '[*]';
    const items = v.map((x) => alignForView(x, keys, { sortKeys, sortArrays }, f));
    if (!sortArrays) return items;
    const key = keys[field];
    if (key && items.every((x) => isObj(x) && x[key] !== undefined)) return items.sort((x, y) => compareScalars(x[key], y[key]));
    if (items.every((x) => x === null || typeof x !== 'object')) return items.sort(compareScalars);
    const tagged = items.map((x) => [JSON.stringify(x), x]);
    tagged.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
    return tagged.map((t) => t[1]);
  }
  if (isObj(v)) {
    const out = {};
    const ks = sortKeys ? Object.keys(v).sort() : Object.keys(v);
    for (const k of ks) out[k] = alignForView(v[k], keys, { sortKeys, sortArrays }, field + pathSegment(k));
    return out;
  }
  return v;
}

/** Returns fn(tokens) -> 1-based line of that value in JSON.stringify(root, null, 2), or 0 if absent. */
export function lineLocator(root) {
  const counts = new WeakMap();
  const offsets = new WeakMap();
  const count = (v) => {
    if (v === null || typeof v !== 'object') return 1;
    let c = counts.get(v);
    if (c !== undefined) return c;
    c = 0;
    if (Array.isArray(v)) for (let i = 0; i < v.length; i++) c += count(v[i]);
    else for (const k in v) if (Object.prototype.hasOwnProperty.call(v, k)) c += count(v[k]);
    c = c === 0 ? 1 : c + 2;
    counts.set(v, c);
    return c;
  };
  const offsetOf = (container, token) => {
    let o = offsets.get(container);
    if (!o) {
      if (Array.isArray(container)) {
        o = new Int32Array(container.length);
        let line = 1;
        for (let i = 0; i < container.length; i++) { o[i] = line; line += count(container[i]); }
      } else {
        o = new Map();
        let line = 1;
        for (const k of Object.keys(container)) { o.set(k, line); line += count(container[k]); }
      }
      offsets.set(container, o);
    }
    return Array.isArray(container) ? o[token] : o.get(String(token));
  };
  return (tokens) => {
    let node = root, line = 1;
    for (const t of tokens) {
      if (node === null || typeof node !== 'object') return 0;
      const off = offsetOf(node, t);
      if (off === undefined) return 0;
      line += off;
      node = node[t];
      if (node === undefined) return 0;
    }
    return line;
  };
}

/* --------------------------------------------------------------------------------------- */
/* JSON Patch (RFC 6902) and JSON Merge Patch (RFC 7386)                                    */
/* --------------------------------------------------------------------------------------- */

export function deepEqual(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) if (!(k in b) || !deepEqual(a[k], b[k])) return false;
  return true;
}

/** Exact patch: applying it to `left` gives `right`. Options of the comparison do not apply. */
export function jsonPatch(left, right) {
  const ops = [];
  const esc = (t) => String(t).replace(/~/g, '~0').replace(/\//g, '~1');
  function walk(a, b, ptr) {
    if (a === b) return;
    const ka = kind(a), kb = kind(b);
    if (ka === 'object' && kb === 'object') {
      for (const k of Object.keys(a)) { if (!(k in b)) ops.push({ op: 'remove', path: `${ptr}/${esc(k)}` }); }
      for (const k of Object.keys(b)) {
        if (k in a) walk(a[k], b[k], `${ptr}/${esc(k)}`);
        else ops.push({ op: 'add', path: `${ptr}/${esc(k)}`, value: b[k] });
      }
      return;
    }
    if (ka === 'array' && kb === 'array') {
      // Trim the equal head and tail, patch the overlap in place, then grow or shrink the middle.
      let head = 0;
      const max = Math.min(a.length, b.length);
      while (head < max && deepEqual(a[head], b[head])) head++;
      let tail = 0;
      while (tail < max - head && deepEqual(a[a.length - 1 - tail], b[b.length - 1 - tail])) tail++;
      const midA = a.length - head - tail, midB = b.length - head - tail;
      const overlap = Math.min(midA, midB);
      for (let i = 0; i < overlap; i++) walk(a[head + i], b[head + i], `${ptr}/${head + i}`);
      for (let i = midA - 1; i >= overlap; i--) ops.push({ op: 'remove', path: `${ptr}/${head + i}` });
      for (let i = overlap; i < midB; i++) ops.push({ op: 'add', path: tail === 0 ? `${ptr}/-` : `${ptr}/${head + i}`, value: b[head + i] });
      return;
    }
    if (!deepEqual(a, b)) ops.push({ op: 'replace', path: ptr, value: b });
  }
  walk(left, right, '');
  return ops;
}

const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

export function applyPatch(doc, patch) {
  let root = clone(doc);
  const get = (tokens) => tokens.reduce((n, t) => {
    if (n === null || typeof n !== 'object' || !(t in n)) throw new Error(`Path not found: ${toPointer(tokens)}`);
    return n[t];
  }, root);
  const add = (tokens, value) => {
    if (!tokens.length) { root = value; return; }
    const parent = get(tokens.slice(0, -1)), last = tokens[tokens.length - 1];
    if (Array.isArray(parent)) {
      const i = last === '-' ? parent.length : Number(last);
      if (!Number.isInteger(i) || i < 0 || i > parent.length) throw new Error(`Index out of range: ${toPointer(tokens)}`);
      parent.splice(i, 0, value);
    } else parent[last] = value;
  };
  const remove = (tokens) => {
    if (!tokens.length) { const old = root; root = null; return old; }
    const parent = get(tokens.slice(0, -1)), last = tokens[tokens.length - 1];
    if (!(last in parent)) throw new Error(`Path not found: ${toPointer(tokens)}`);
    if (Array.isArray(parent)) return parent.splice(Number(last), 1)[0];
    const old = parent[last]; delete parent[last]; return old;
  };
  for (const op of patch) {
    const tokens = fromPointer(op.path);
    switch (op.op) {
      case 'add': add(tokens, clone(op.value)); break;
      case 'remove': remove(tokens); break;
      case 'replace': remove(tokens); add(tokens, clone(op.value)); break;
      case 'move': add(tokens, remove(fromPointer(op.from))); break;
      case 'copy': add(tokens, clone(get(fromPointer(op.from)))); break;
      case 'test': if (!deepEqual(get(tokens), op.value)) throw new Error(`Test failed at ${op.path}`); break;
      default: throw new Error(`Unknown operation: ${op.op}`);
    }
  }
  return root;
}

/** RFC 7386. Returns undefined when the documents are equal. Arrays are replaced whole; null means "remove". */
export function mergePatch(left, right) {
  if (!isObj(left) || !isObj(right)) return deepEqual(left, right) ? undefined : right;
  const out = {};
  let any = false;
  for (const k of Object.keys(left)) if (!(k in right)) { out[k] = null; any = true; }
  for (const k of Object.keys(right)) {
    if (!(k in left)) { out[k] = right[k]; any = true; continue; }
    const p = mergePatch(left[k], right[k]);
    if (p !== undefined) { out[k] = p; any = true; }
  }
  return any ? out : undefined;
}
export function applyMergePatch(target, patch) {
  if (!isObj(patch)) return clone(patch);
  const out = isObj(target) ? clone(target) : {};
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete out[k];
    else out[k] = applyMergePatch(out[k], v);
  }
  return out;
}
/** True when a merge patch cannot express the change exactly (the right side holds a null inside an object). */
export function mergePatchIsLossy(right) {
  if (Array.isArray(right)) return false; // arrays are replaced whole, nulls inside survive
  if (isObj(right)) return Object.values(right).some((v) => v === null || mergePatchIsLossy(v));
  return false;
}

/* --------------------------------------------------------------------------------------- */
/* Reports                                                                                  */
/* --------------------------------------------------------------------------------------- */

export function preview(v, max = 160) {
  if (v === undefined) return '';
  const s = typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v);
  if (s === undefined) return '';
  return s.length <= max ? s : s.slice(0, max - 1) + '…';
}

const csvCell = (s) => {
  let t = String(s ?? '');
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; // keep spreadsheets from reading a value as a formula
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
export function diffsToCsv(diffs) {
  const rows = ['change,path,left,right'];
  for (const d of diffs) rows.push([d.op, d.label, d.left === undefined ? '' : JSON.stringify(d.left), d.right === undefined ? '' : JSON.stringify(d.right)].map(csvCell).join(','));
  return rows.join('\r\n');
}

const SIGN = { added: '+', removed: '-', changed: '~', moved: '>' };
export function textReport(result, meta = {}) {
  const { summary: s, diffs } = result;
  const lines = [
    'JSON comparison report',
    meta.leftName || meta.rightName ? `Left:  ${meta.leftName || 'left'}\nRight: ${meta.rightName || 'right'}` : null,
    `Differences: ${s.total}${result.truncated ? ' (stopped at the limit; there are more)' : ''}`,
    `  changed ${s.changed}, added ${s.added}, removed ${s.removed}${s.moved ? `, moved ${s.moved}` : ''}`,
    Object.keys(result.keys || {}).length ? 'Arrays matched by key: ' + Object.entries(result.keys).map(([p, k]) => `${p} by ${k}`).join('; ') : null,
    '',
  ].filter((l) => l !== null);
  for (const d of diffs) {
    if (d.op === 'changed') lines.push(`~ ${d.label}\n    - ${preview(d.left, 2000)}\n    + ${preview(d.right, 2000)}`);
    else if (d.op === 'added') lines.push(`+ ${d.label}\n    + ${preview(d.right, 2000)}`);
    else if (d.op === 'removed') lines.push(`- ${d.label}\n    - ${preview(d.left, 2000)}`);
    else lines.push(`> ${d.label}\n    position ${d.from} -> ${d.to}`);
  }
  if (!diffs.length) lines.push('The documents are equal under the chosen options.');
  return lines.join('\n');
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function htmlReport(result, meta = {}) {
  const { summary: s, diffs } = result;
  const rows = diffs.map((d) => `<tr class="${d.op}"><td>${SIGN[d.op]} ${d.op}</td><td><code>${esc(d.label)}</code></td><td><code>${esc(d.op === 'moved' ? `position ${d.from}` : preview(d.left, 2000))}</code></td><td><code>${esc(d.op === 'moved' ? `position ${d.to}` : preview(d.right, 2000))}</code></td></tr>`).join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>JSON comparison report</title>
<style>
body{font:13px/1.5 system-ui,sans-serif;margin:24px;color:#16181d}
h1{font-size:18px;margin:0 0 4px}
p{margin:2px 0;color:#525866}
table{border-collapse:collapse;width:100%;margin-top:16px}
th,td{border:1px solid #e4e6eb;padding:4px 8px;text-align:left;vertical-align:top}
th{background:#f4f5f7;font-weight:600}
code{font:12px ui-monospace,Menlo,monospace;white-space:pre-wrap;word-break:break-word}
tr.added td:first-child{color:#059669}tr.removed td:first-child{color:#dc2626}tr.changed td:first-child{color:#ca8a04}tr.moved td:first-child{color:#2563eb}
</style></head><body>
<h1>JSON comparison report</h1>
<p>Left: ${esc(meta.leftName || 'left')} &nbsp; Right: ${esc(meta.rightName || 'right')}</p>
<p>${s.total} differences${result.truncated ? ' (stopped at the limit; there are more)' : ''}: ${s.changed} changed, ${s.added} added, ${s.removed} removed${s.moved ? `, ${s.moved} moved` : ''}</p>
${Object.keys(result.keys || {}).length ? `<p>Arrays matched by key: ${esc(Object.entries(result.keys).map(([p, k]) => `${p} by ${k}`).join('; '))}</p>` : ''}
<table><thead><tr><th>Change</th><th>Path</th><th>Left</th><th>Right</th></tr></thead><tbody>
${rows || '<tr><td colspan="4">The documents are equal under the chosen options.</td></tr>'}
</tbody></table></body></html>`;
}

/** Parse JSON and report the line and column of a syntax error. */
export function parseJson(text, name = 'JSON') {
  try { return JSON.parse(text); }
  catch (e) {
    const m = /position (\d+)/.exec(e.message);
    if (m) {
      const pos = Number(m[1]);
      let line = 1, col = 1;
      for (let i = 0; i < pos && i < text.length; i++) { if (text.charCodeAt(i) === 10) { line++; col = 1; } else col++; }
      throw new Error(`${name} is not valid JSON at line ${line}, column ${col}: ${e.message.replace(/ in JSON at position \d+.*$/, '').replace(/ at position \d+.*$/, '')}`);
    }
    throw new Error(`${name} is not valid JSON: ${e.message}`);
  }
}

/** Parse a JSON document, or JSON Lines (one value per line) as an array. */
export function parseJsonOrLines(text, name) {
  const t = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  try { return JSON.parse(t); }
  catch (first) {
    const lines = t.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length > 1) {
      try { return lines.map((l) => JSON.parse(l)); } catch { /* fall through to the first error */ }
    }
    return parseJson(t, name);
  }
}
