---
lang: javascript
run: js
docs: MDN JavaScript reference | https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference
---
Modern JavaScript (ES2025). Press Run to try an example in a sandboxed worker: console.log prints below, top-level await works, and nothing can reach the page or the network.

## Variables and values

### const, let and destructuring
```
const user = { name: 'Ada', langs: ['js', 'py'], address: { city: 'London' } };
const { name, address: { city }, role = 'dev' } = user;
const [first, ...rest] = user.langs;
let count = 0; count += 1;
console.log(name, city, role, first, rest, count);
```

### Template literals
```
const item = 'coffee', price = 3.5;
console.log(`One ${item} costs ${price.toFixed(2)} EUR`);
console.log(`Multi
line`);
```

### Optional chaining and nullish coalescing
Use ?? instead of || when 0 or '' are valid values.
```
const cfg = { retries: 0, server: null };
console.log(cfg.server?.host);          // undefined, no TypeError
console.log(cfg.retries ?? 3);          // 0
console.log(cfg.retries || 3);          // 3 (probably not what you want)
cfg.timeout ??= 5000;                   // assign only when null or undefined
console.log(cfg);
```

### Types and checks
```
console.log(typeof 42, typeof 'x', typeof null, Array.isArray([]));
console.log(Number('42px'), parseInt('42px', 10), Number.isNaN(NaN));
console.log(0.1 + 0.2 === 0.3, Math.abs(0.1 + 0.2 - 0.3) < Number.EPSILON);
console.log(10n ** 20n);                // BigInt for big integers
```

## Functions

### Arrow functions, defaults and rest
```
const add = (a, b = 1) => a + b;
const sum = (...nums) => nums.reduce((t, n) => t + n, 0);
const point = (x, y) => ({ x, y });     // wrap an object in ()
console.log(add(2), sum(1, 2, 3), point(1, 2));
```

### Closures
```
function counter() {
  let n = 0;
  return { inc: () => ++n, get: () => n };
}
const c = counter(); c.inc(); c.inc();
console.log(c.get());
```

## Arrays

### map, filter, reduce
```
const orders = [{ id: 1, total: 30, paid: true }, { id: 2, total: 12, paid: false }, { id: 3, total: 50, paid: true }];
const paid = orders.filter((o) => o.paid).map((o) => o.total);
const revenue = paid.reduce((sum, t) => sum + t, 0);
console.log(paid, revenue);
```

### find, some, every, includes
```
const nums = [3, 8, 12, 5];
console.log(nums.find((n) => n > 4), nums.findIndex((n) => n > 4), nums.findLast((n) => n > 4));
console.log(nums.some((n) => n > 10), nums.every((n) => n > 0), nums.includes(12));
```

### Copying array methods (ES2023)
toSorted, toReversed, toSpliced and with return a new array and leave the original alone.
```
const a = [3, 1, 2];
console.log(a.toSorted(), a.toReversed(), a.with(0, 9), a);
console.log(a.at(-1));                  // last item
```

### Sort numbers and objects
sort() compares as strings unless you pass a compare function, and it changes the array.
```
const n = [10, 9, 1, 100];
console.log([...n].sort(), [...n].sort((x, y) => x - y));
const people = [{ name: 'Bo', age: 31 }, { name: 'Al', age: 25 }];
console.log(people.toSorted((p, q) => p.name.localeCompare(q.name)).map((p) => p.name));
```

### Group, unique, flatten, chunk
```
const rows = [{ team: 'a', n: 1 }, { team: 'b', n: 2 }, { team: 'a', n: 3 }];
console.log(Object.groupBy(rows, (r) => r.team));
console.log([...new Set([1, 2, 2, 3])]);
console.log([[1, [2]], [3]].flat(Infinity));
const chunk = (arr, size) => Array.from({ length: Math.ceil(arr.length / size) }, (_, i) => arr.slice(i * size, i * size + size));
console.log(chunk([1, 2, 3, 4, 5], 2));
```

### Create ranges
```
console.log(Array.from({ length: 5 }, (_, i) => i + 1));
console.log([...Array(3).keys()]);
```

## Objects

### Spread, entries and fromEntries
```
const base = { a: 1, b: 2 };
const next = { ...base, b: 3, c: 4 };
const doubled = Object.fromEntries(Object.entries(base).map(([k, v]) => [k, v * 2]));
console.log(next, doubled, Object.keys(next));
```

### Deep copy
structuredClone copies nested objects, dates, maps and sets (not functions).
```
const orig = { when: new Date(0), tags: new Set(['x']), nested: { n: 1 } };
const copy = structuredClone(orig);
copy.nested.n = 2;
console.log(orig.nested.n, copy.when instanceof Date);
```

### Classes
```
class Account {
  #balance = 0;                         // private field
  static count = 0;
  constructor(owner) { this.owner = owner; Account.count++; }
  deposit(x) { this.#balance += x; return this; }
  get balance() { return this.#balance; }
}
class Savings extends Account { interest() { return this.balance * 0.02; } }
const s = new Savings('Ada').deposit(100);
console.log(s.balance, s.interest(), Account.count);
```

### Map and Set
```
const m = new Map([['a', 1]]);
m.set('b', 2);
console.log(m.get('a'), m.has('c'), m.size, [...m]);
const s = new Set([1, 2]);
s.add(2).add(3);
console.log(s.size, s.has(3));
```

## Strings

### Common string methods
```
const s = '  Hello, World  ';
console.log(s.trim().toLowerCase(), s.includes('World'), s.trim().split(', '));
console.log('5'.padStart(3, '0'), 'ab'.repeat(3), 'a-b-c'.replaceAll('-', '/'));
console.log('report.final.pdf'.slice(-3), 'abc'.at(-1));
```

### Regular expressions
```
const text = 'Order 42 on 2026-03-14, order 7 on 2026-04-01';
console.log(text.match(/\d{4}-\d{2}-\d{2}/g));
for (const m of text.matchAll(/order (?<id>\d+)/gi)) console.log(m.groups.id);
console.log(text.replace(/(\d{4})-(\d{2})-(\d{2})/g, '$3/$2/$1'));
```

### Numbers and dates as text
```
console.log((1234567.891).toLocaleString('en-US', { maximumFractionDigits: 2 }));
console.log(new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(1234.5));
const d = new Date(Date.UTC(2026, 0, 15, 9, 30));
console.log(d.toISOString(), d.toLocaleDateString('en-GB', { timeZone: 'UTC' }));
```

## Async

### Promises and async/await
```
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function load(id) {
  await wait(50);
  if (id < 0) throw new Error('bad id');
  return { id };
}
try {
  console.log(await load(1));
  await load(-1);
} catch (e) {
  console.log('caught:', e.message);
}
```

### Run in parallel
all fails fast; allSettled waits for every promise; any takes the first success.
```
const job = (ms, ok = true) => new Promise((res, rej) => setTimeout(() => (ok ? res(ms) : rej(new Error(`job ${ms}`))), ms));
console.log(await Promise.all([job(30), job(10)]));
const results = await Promise.allSettled([job(10), job(20, false)]);
console.log(results.map((r) => r.status));
console.log(await Promise.race([job(40), job(5)]));
```

### Timeout and cancel with AbortController
```
const ctrl = new AbortController();
const timer = AbortSignal.timeout(50);
const signal = AbortSignal.any([ctrl.signal, timer]);
await new Promise((r) => setTimeout(r, 80));
console.log(signal.aborted, signal.reason?.name);
```

### fetch JSON
```norun
const res = await fetch('https://api.example.com/users?limit=10', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  body: JSON.stringify({ name: 'Ada' }),
  signal: AbortSignal.timeout(5000),
});
if (!res.ok) throw new Error(`HTTP ${res.status}`);
const data = await res.json();
```

## Modules and errors

### Import and export (ES modules)
```norun
// math.js
export const PI = 3.14159;
export default function area(r) { return PI * r * r; }

// main.js
import area, { PI } from './math.js';
const { format } = await import('./lazy.js');   // load on demand
```

### Errors with a cause
```
class NotFound extends Error { name = 'NotFound'; }
try {
  try { JSON.parse('{bad'); } catch (e) { throw new NotFound('Config not readable', { cause: e }); }
} catch (e) {
  console.log(e.name, e.message, '<-', e.cause.name);
}
```

### JSON
```
const obj = { id: 1, when: new Date(0), skip: undefined };
const text = JSON.stringify(obj, null, 2);
console.log(text);
console.log(JSON.parse('{"n": 1}', (k, v) => (typeof v === 'number' ? v * 10 : v)));
```

## Iteration

### Loops
```
const list = ['a', 'b'];
for (const x of list) console.log(x);
for (const [i, x] of list.entries()) console.log(i, x);
for (const key in { p: 1, q: 2 }) console.log(key);
```

### Generators
```
function* ids(start = 1) { while (true) yield start++; }
const gen = ids(100);
console.log(gen.next().value, gen.next().value);
console.log(Iterator.from(ids()).filter((n) => n % 2).take(3).toArray());
```

## Async patterns

### Retry with exponential backoff
```
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function retry(fn, { tries = 4, base = 10 } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (e) {
      if (attempt >= tries) throw e;
      const delay = base * 2 ** (attempt - 1) * (0.5 + Math.random() / 2);   // jitter
      console.log(`attempt ${attempt} failed (${e.message}), waiting ${delay.toFixed(0)}ms`);
      await sleep(delay);
    }
  }
}
let calls = 0;
console.log(await retry(async () => { if (++calls < 3) throw new Error('flaky'); return 'ok'; }));
```

### Limit concurrency
Run at most n tasks at a time, keeping the results in order.
```
async function mapLimit(items, n, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return results;
}
let running = 0, peak = 0;
const out = await mapLimit([1, 2, 3, 4, 5, 6], 2, async (x) => {
  peak = Math.max(peak, ++running);
  await new Promise((r) => setTimeout(r, 10));
  running--;
  return x * 10;
});
console.log(out, 'peak concurrency', peak);
```

### Timeout any promise
```
function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
try {
  await withTimeout(new Promise((r) => setTimeout(r, 100)), 20);
} catch (e) {
  console.log(e.message);
}
console.log(await withTimeout(Promise.resolve('fast'), 20));
```

### Promise.withResolvers, any and async iteration
```
const { promise, resolve } = Promise.withResolvers();     // ES2024
setTimeout(() => resolve('resolved later'), 10);
console.log(await promise);

console.log(await Promise.any([Promise.reject(new Error('a')), Promise.resolve('b')]));

async function* pages() {
  for (let p = 1; p <= 3; p++) {
    await new Promise((r) => setTimeout(r, 5));
    yield { page: p, items: [p * 10, p * 10 + 1] };
  }
}
for await (const pg of pages()) console.log(pg.page, pg.items);
console.log(await Array.fromAsync(pages(), (p) => p.page));   // ES2024
```

### Debounce and throttle
```
function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}
function throttle(fn, ms) {
  let last = 0;
  return (...args) => { const now = Date.now(); if (now - last >= ms) { last = now; fn(...args); } };
}
const save = debounce((v) => console.log('saved', v), 20);
save('a'); save('ab'); save('abc');               // only 'abc' is saved
const tick = throttle((n) => console.log('tick', n), 1000);
for (let i = 0; i < 5; i++) tick(i);              // only 0 runs
await new Promise((r) => setTimeout(r, 40));
```

### Event loop order
```
console.log('1 sync');
setTimeout(() => console.log('5 timer (macrotask)'), 0);
Promise.resolve().then(() => console.log('3 promise (microtask)'));
queueMicrotask(() => console.log('4 microtask'));
console.log('2 sync');
await new Promise((r) => setTimeout(r, 5));
```

## Fetch and HTTP

### fetch with timeout, errors and query strings
```norun
async function getJson(url, { params, timeoutMs = 5000, ...init } = {}) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params ?? {})) u.searchParams.set(k, String(v));
  const res = await fetch(u, { ...init, signal: init.signal ?? AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`${res.status} ${res.statusText}: ${body.slice(0, 200)}`);
  }
  return res.status === 204 ? null : res.json();
}
try {
  const users = await getJson('https://api.example.com/users', { params: { page: 2 } });
} catch (e) {
  if (e.name === 'TimeoutError') console.log('too slow');
  else if (e.name === 'AbortError') console.log('cancelled');
  else throw e;
}
```

### Upload form data and stream a response
```norun
const form = new FormData();
form.append('file', new Blob([csvText], { type: 'text/csv' }), 'data.csv');
form.append('note', 'monthly');
await fetch('/upload', { method: 'POST', body: form });   // no Content-Type: the browser sets the boundary

const res = await fetch('/big.ndjson');
const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
for (let r = await reader.read(); !r.done; r = await reader.read()) console.log(r.value);
```

### URL and URLSearchParams
```
const u = new URL('https://shop.example.com:8443/search?q=red+shoes&page=2#top');
console.log(u.hostname, u.port, u.pathname, u.hash, u.searchParams.get('q'));
u.searchParams.set('page', '3');
u.searchParams.append('tag', 'sale');
console.log(u.toString());
console.log(new URLSearchParams({ a: '1', b: 'x y' }).toString(), Object.fromEntries(u.searchParams));
console.log(encodeURIComponent('a/b c&d'), decodeURIComponent('a%2Fb'));
console.log(URL.canParse('not a url'), new URL('../img.png', 'https://x.com/a/b/page').href);
```

## Intl and dates

### Format numbers, currencies, units and lists
```
const n = 1234567.891;
console.log(new Intl.NumberFormat('en-IN').format(n));                          // 12,34,567.891
console.log(new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n));
console.log(new Intl.NumberFormat('en', { notation: 'compact' }).format(n));    // 1.2M
console.log(new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 }).format(0.4567));
console.log(new Intl.NumberFormat('en', { style: 'unit', unit: 'megabyte-per-second' }).format(12.5));
console.log(new Intl.ListFormat('en', { type: 'conjunction' }).format(['Ada', 'Bo', 'Cy']));
console.log(new Intl.PluralRules('en', { type: 'ordinal' }).select(22));          // 'two' -> 22nd
```

### Format dates and relative times
```
const d = new Date(Date.UTC(2026, 2, 14, 9, 30));
console.log(new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Europe/London' }).format(d));
console.log(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }).format(d));
console.log(d.toLocaleDateString('de-DE', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' }));
const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
console.log(rtf.format(-1, 'day'), rtf.format(3, 'hour'), rtf.format(-2, 'week'));
console.log(['b', 'a', 'Z', 'ä'].sort(new Intl.Collator('de').compare));
console.log(Intl.DateTimeFormat().resolvedOptions().timeZone);
```

### Date arithmetic without a library
Months are 0-based; Date.UTC and getUTC* avoid surprises from the machine's time zone.
```
const day = 24 * 60 * 60 * 1000;
const start = new Date(Date.UTC(2026, 0, 31));
const plus30 = new Date(start.getTime() + 30 * day);
const nextMonth = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
const lastOfMonth = new Date(Date.UTC(2026, 2, 0));                    // day 0 = last day of previous month
const diffDays = Math.round((Date.UTC(2026, 11, 25) - start) / day);
console.log(plus30.toISOString().slice(0, 10), nextMonth.toISOString().slice(0, 10), lastOfMonth.getUTCDate(), diffDays);
console.log(Date.parse('2026-03-14T09:30:00Z'), new Date(0).toISOString(), Math.floor(Date.now() / 1000) > 0);
```

## Collections in depth

### Set methods (ES2025)
```
const a = new Set([1, 2, 3]), b = new Set([2, 3, 4]);
console.log([...a.union(b)], [...a.intersection(b)], [...a.difference(b)], [...a.symmetricDifference(b)]);
console.log(a.isSubsetOf(new Set([1, 2, 3, 4])), a.isDisjointFrom(new Set([9])));
```

### Map.groupBy, counting and indexing
```
const orders = [{ id: 1, user: 'ada', total: 30 }, { id: 2, user: 'bo', total: 12 }, { id: 3, user: 'ada', total: 50 }];
const byUser = Map.groupBy(orders, (o) => o.user);
console.log([...byUser.keys()], byUser.get('ada').length);
const counts = orders.reduce((m, o) => m.set(o.user, (m.get(o.user) ?? 0) + 1), new Map());
const index = Object.fromEntries(orders.map((o) => [o.id, o]));
const totals = Object.entries(Object.groupBy(orders, (o) => o.user)).map(([u, list]) => [u, list.reduce((s, o) => s + o.total, 0)]);
console.log(Object.fromEntries(counts), index[3].total, totals);
```

### WeakMap, Symbol and Proxy
```
const meta = new WeakMap();                      // keys can be garbage collected
const obj = {};
meta.set(obj, { seen: Date.now() > 0 });
console.log(meta.get(obj));

const id = Symbol('id');
const rec = { [id]: 7, name: 'x' };
console.log(rec[id], Object.keys(rec), JSON.stringify(rec));

const logged = new Proxy({ a: 1 }, {
  get(target, key) { console.log('read', String(key)); return Reflect.get(target, key); },
});
console.log(logged.a);
```

### Typed arrays, binary and encoding
```
const bytes = new TextEncoder().encode('héllo');
console.log(bytes.length, new TextDecoder().decode(bytes));
const buf = new ArrayBuffer(8);
const view = new DataView(buf);
view.setUint32(0, 0xdeadbeef);                   // big-endian by default
console.log(view.getUint32(0).toString(16), new Uint8Array(buf).slice(0, 4));
console.log(btoa('user:pass'), atob('dXNlcjpwYXNz'));
const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
console.log(hex);
const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('hello'));
console.log([...new Uint8Array(digest)].slice(0, 4).map((b) => b.toString(16).padStart(2, '0')).join(''), crypto.randomUUID().length);
```

## Modules in depth

### ES modules vs CommonJS
Node treats .mjs, and .js under "type": "module" in package.json, as ES modules; .cjs and the default .js as CommonJS.
```norun
// ESM
import fs from 'node:fs/promises';
import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import config from './config.json' with { type: 'json' };   // import attributes
export { helper as default, other };
const here = import.meta.dirname;          // Node 20.11+ (also import.meta.filename)

// CommonJS
const fs = require('node:fs');
module.exports = { helper };
const __here = __dirname;

// Using CommonJS from ESM works; ESM from CommonJS: await import('./x.mjs')
// Node 22.12+ can also require() ES modules without top-level await.
```

### package.json essentials
```json norun
{
  "name": "my-service",
  "version": "1.0.0",
  "type": "module",
  "main": "./dist/index.js",
  "exports": { ".": "./dist/index.js", "./utils": "./dist/utils.js" },
  "engines": { "node": ">=22" },
  "scripts": {
    "dev": "node --watch --env-file=.env src/index.js",
    "test": "node --test",
    "lint": "eslint ."
  },
  "dependencies": {},
  "devDependencies": {}
}
```

## Node.js

### fs/promises and path
```norun
import { readFile, writeFile, mkdir, readdir, stat, rm } from 'node:fs/promises';
import path from 'node:path';

const file = path.join(import.meta.dirname, 'data', 'users.json');
await mkdir(path.dirname(file), { recursive: true });
await writeFile(file, JSON.stringify([{ id: 1 }], null, 2));
const users = JSON.parse(await readFile(file, 'utf8'));
const entries = await readdir('.', { withFileTypes: true, recursive: true });
const jsFiles = entries.filter((e) => e.isFile() && e.name.endsWith('.js')).map((e) => path.join(e.parentPath, e.name));
console.log((await stat(file)).size, path.extname(file), path.basename(file, '.json'), path.resolve('..'));
await rm('tmp', { recursive: true, force: true });
```

### process, env and signals
```norun
const port = Number(process.env.PORT ?? 3000);
const [, , ...args] = process.argv;            // node app.js a b -> ['a', 'b']
import { parseArgs } from 'node:util';
const { values } = parseArgs({ options: { verbose: { type: 'boolean', short: 'v' }, out: { type: 'string' } } });
console.log(process.cwd(), process.platform, process.memoryUsage().heapUsed);
process.on('SIGTERM', async () => { await server.close(); process.exit(0); });
process.on('unhandledRejection', (err) => { console.error(err); process.exitCode = 1; });
// node --env-file=.env app.js   loads .env (Node 20.6+); process.loadEnvFile() in code (Node 21.7+)
```

### child_process, events and streams
```norun
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { EventEmitter, once } from 'node:events';
import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import readline from 'node:readline';

const { stdout } = await promisify(execFile)('git', ['rev-parse', 'HEAD']);
const child = spawn('npm', ['test'], { stdio: 'inherit' });
const [code] = await once(child, 'exit');

const bus = new EventEmitter();
bus.on('order', (o) => console.log('got', o.id));
bus.emit('order', { id: 1 });

await pipeline(createReadStream('big.log'), createGzip(), createWriteStream('big.log.gz'));
for await (const line of readline.createInterface({ input: createReadStream('big.log') })) { /* each line */ }
```

### A tiny HTTP server and the built-in test runner
```norun
import http from 'node:http';
const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true }));
  }
  res.writeHead(404).end();
});
server.listen(3000, () => console.log('http://localhost:3000'));

// math.test.js   run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
test('adds', () => { assert.equal(1 + 1, 2); assert.deepEqual({ a: [1] }, { a: [1] }); });
test('rejects', async () => { await assert.rejects(Promise.reject(new Error('x')), /x/); });
```

### npm and node commands
```shell norun
npm ci                         # clean install from package-lock.json (CI)
npm i -D vitest                # dev dependency
npm outdated && npm update
npm ls lodash                  # who depends on it
npm run build -- --watch       # pass arguments to a script
npx some-cli@latest            # run without installing
node --watch app.js            # restart on change (Node 18.11+)
node --inspect app.js          # debug in Chrome DevTools (chrome://inspect)
node --run test                # run a package.json script quickly (Node 22+)
```
