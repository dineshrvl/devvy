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
