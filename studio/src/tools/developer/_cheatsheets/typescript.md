---
lang: typescript
run: ts
docs: TypeScript handbook | https://www.typescriptlang.org/docs/handbook/intro.html
docs: Utility types | https://www.typescriptlang.org/docs/handbook/utility-types.html
---
TypeScript 5.x. Run compiles the example with the TypeScript compiler inside the app and runs the JavaScript in a sandboxed worker; types are checked in the editor, not when running.

## Basic types

### Annotations and inference
```
let id: number = 7;
const names: string[] = ['Ada', 'Lin'];
const pair: [string, number] = ['age', 36];
let anything: unknown = JSON.parse('{"a":1}');   // prefer unknown to any
const inferred = { ok: true, count: 2 };          // type is { ok: boolean; count: number }
console.log(id, names, pair, anything, inferred);
```

### Union and literal types
```
type Status = 'idle' | 'loading' | 'done';
let s: Status = 'idle';
function pad(v: string | number) { return typeof v === 'number' ? v.toFixed(2) : v.padStart(6); }
console.log(s, pad(3), pad('x'));
```

### Type aliases and interfaces
Interfaces can be extended and merged; type aliases can name unions and tuples.
```
interface User { id: number; name: string; email?: string; readonly created: Date }
interface Admin extends User { permissions: string[] }
type Point = { x: number; y: number };
const a: Admin = { id: 1, name: 'Ada', created: new Date(0), permissions: ['all'] };
console.log(a.name, a.email ?? 'no email');
```

### Functions
```
function greet(name: string, greeting = 'Hello'): string { return `${greeting}, ${name}`; }
const twice = (f: (n: number) => number, n: number) => f(f(n));
function log(msg: string, ...tags: string[]): void { console.log(msg, tags); }
console.log(greet('Ada'), twice((n) => n * 3, 2));
log('saved', 'db', 'user');
```

### Function overloads
```
function parse(v: string): number;
function parse(v: number): string;
function parse(v: string | number) { return typeof v === 'string' ? Number(v) : String(v); }
console.log(parse('42') + 1, parse(7).length);
```

## Narrowing

### typeof, in and instanceof
```
function describe(x: string | number[] | Date | { name: string }) {
  if (typeof x === 'string') return x.toUpperCase();
  if (Array.isArray(x)) return x.length;
  if (x instanceof Date) return x.getUTCFullYear();
  if ('name' in x) return x.name;
}
console.log(describe('a'), describe([1, 2]), describe(new Date(0)), describe({ name: 'n' }));
```

### Discriminated unions with exhaustive checks
```
type Shape = { kind: 'circle'; r: number } | { kind: 'rect'; w: number; h: number };
function area(s: Shape): number {
  switch (s.kind) {
    case 'circle': return Math.PI * s.r ** 2;
    case 'rect': return s.w * s.h;
    default: { const never: never = s; return never; }   // error if a case is missing
  }
}
console.log(area({ kind: 'rect', w: 2, h: 3 }));
```

### Type guards and assertion functions
```
interface Cat { meow(): void }
const isCat = (x: unknown): x is Cat => typeof x === 'object' && x !== null && 'meow' in x;
function assert(cond: unknown, msg: string): asserts cond { if (!cond) throw new Error(msg); }
const v: unknown = { meow() { console.log('meow'); } };
if (isCat(v)) v.meow();
assert(1 + 1 === 2, 'maths broke');
```

## Generics

### Generic functions and constraints
```
function first<T>(items: T[]): T | undefined { return items[0]; }
function byKey<T, K extends keyof T>(items: T[], key: K): T[K][] { return items.map((i) => i[key]); }
const users = [{ id: 1, name: 'Ada' }, { id: 2, name: 'Lin' }];
console.log(first(users)?.name, byKey(users, 'id'));
```

### Generic types with defaults
```
type ApiResult<T, E = string> = { ok: true; data: T } | { ok: false; error: E };
function wrap<T>(fn: () => T): ApiResult<T> {
  try { return { ok: true, data: fn() }; } catch (e) { return { ok: false, error: String(e) }; }
}
const r = wrap(() => JSON.parse('[1,2]') as number[]);
if (r.ok) console.log(r.data.length); else console.log(r.error);
```

## Utility types

### Partial, Required, Pick, Omit, Readonly
```norun
interface Todo { id: number; title: string; done: boolean; notes?: string }
type TodoPatch = Partial<Todo>;                 // every property optional
type TodoFull = Required<Todo>;                 // every property required
type TodoPreview = Pick<Todo, 'id' | 'title'>;
type NewTodo = Omit<Todo, 'id'>;
type Frozen = Readonly<Todo>;
```

### Record, ReturnType, Parameters, Awaited
```norun
type Role = 'admin' | 'user';
const limits: Record<Role, number> = { admin: 100, user: 10 };
function makeUser(name: string, age: number) { return { name, age }; }
type UserT = ReturnType<typeof makeUser>;        // { name: string; age: number }
type Args = Parameters<typeof makeUser>;         // [name: string, age: number]
type Data = Awaited<Promise<string[]>>;          // string[]
type Clean = NonNullable<string | null>;         // string
type Ok = Exclude<'a' | 'b' | 'c', 'c'>;         // 'a' | 'b'
```

### keyof, typeof and indexed access
```norun
const config = { host: 'localhost', port: 5432 } as const;
type Config = typeof config;                     // readonly literal types
type Key = keyof Config;                         // 'host' | 'port'
type Port = Config['port'];                      // 5432
const ROLES = ['admin', 'editor', 'viewer'] as const;
type RoleName = (typeof ROLES)[number];          // 'admin' | 'editor' | 'viewer'
```

### satisfies
Checks a value against a type but keeps its exact inferred type.
```
type Colors = Record<string, string | [number, number, number]>;
const palette = { red: [255, 0, 0], green: '#00ff00' } satisfies Colors;
console.log(palette.green.toUpperCase(), palette.red[0]);
```

## Advanced types

### Mapped and conditional types
```norun
type Nullable<T> = { [K in keyof T]: T[K] | null };
type Getters<T> = { [K in keyof T as `get${Capitalize<string & K>}`]: () => T[K] };
type ElementOf<T> = T extends readonly (infer U)[] ? U : never;
type IsString<T> = T extends string ? 'yes' : 'no';
type G = Getters<{ name: string }>;              // { getName: () => string }
```

### Template literal types
```norun
type Method = 'get' | 'post';
type Route = `/${string}`;
type Handler = `on${Capitalize<'click' | 'hover'>}`;   // 'onClick' | 'onHover'
type Endpoint = `${Uppercase<Method>} ${Route}`;       // 'GET /...' | 'POST /...'
```

## Classes and enums

### Classes with access modifiers
```
class Repo<T extends { id: number }> {
  private items = new Map<number, T>();
  constructor(public readonly name: string) {}
  add(item: T): this { this.items.set(item.id, item); return this; }
  get(id: number): T | undefined { return this.items.get(id); }
}
const repo = new Repo<{ id: number; title: string }>('todos').add({ id: 1, title: 'Ship it' });
console.log(repo.name, repo.get(1)?.title);
```

### Enums and const objects
Many codebases prefer an as const object to an enum: it is plain JavaScript.
```
enum Level { Low = 1, High = 3 }
const Direction = { Up: 'UP', Down: 'DOWN' } as const;
type Direction = (typeof Direction)[keyof typeof Direction];
const d: Direction = Direction.Up;
console.log(Level.High, Level[3], d);
```

## Config

### A strict tsconfig.json
```json norun
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "verbatimModuleSyntax": true,
    "skipLibCheck": true,
    "outDir": "dist"
  },
  "include": ["src"]
}
```

### Type-only imports and declarations
```norun
import type { Request, Response } from 'express';
declare global { interface Window { appVersion: string } }
declare module '*.svg' { const url: string; export default url; }
```

### Command line
```shell norun
npx tsc --noEmit            # type-check only
npx tsc --watch             # compile on change
node --experimental-strip-types app.ts   # Node 22.6+ runs .ts by removing types (default from Node 23.6)
npx tsx app.ts              # run TypeScript directly
```

## Validating unknown data

### Parse JSON safely with type guards
Data from fetch, JSON.parse or a form is unknown until checked; a cast (as User) checks nothing.
```
interface User { id: number; name: string; tags: string[] }

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function parseUser(v: unknown): User {
  if (!isRecord(v)) throw new TypeError('expected an object');
  const { id, name, tags } = v;
  if (typeof id !== 'number') throw new TypeError('id must be a number');
  if (typeof name !== 'string') throw new TypeError('name must be a string');
  if (!Array.isArray(tags) || !tags.every((t) => typeof t === 'string')) throw new TypeError('tags must be strings');
  return { id, name, tags };
}

console.log(parseUser(JSON.parse('{"id":1,"name":"Ada","tags":["admin"]}')));
try { parseUser(JSON.parse('{"id":"1"}')); } catch (e) { console.log((e as Error).message); }
```

### A tiny schema validator (the zod idea)
Define the schema once and derive the static type from it, so they cannot drift apart.
```
type Schema<T> = { parse(v: unknown, path?: string): T };
type Infer<S> = S extends Schema<infer T> ? T : never;

const str: Schema<string> = { parse: (v, p = '$') => { if (typeof v !== 'string') throw new Error(`${p}: expected string`); return v; } };
const num: Schema<number> = { parse: (v, p = '$') => { if (typeof v !== 'number') throw new Error(`${p}: expected number`); return v; } };
const array = <T>(item: Schema<T>): Schema<T[]> => ({
  parse: (v, p = '$') => { if (!Array.isArray(v)) throw new Error(`${p}: expected array`); return v.map((x, i) => item.parse(x, `${p}[${i}]`)); },
});
const object = <S extends Record<string, Schema<unknown>>>(shape: S): Schema<{ [K in keyof S]: Infer<S[K]> }> => ({
  parse: (v, p = '$') => {
    if (typeof v !== 'object' || v === null) throw new Error(`${p}: expected object`);
    const out: Record<string, unknown> = {};
    for (const k in shape) out[k] = shape[k].parse((v as Record<string, unknown>)[k], `${p}.${k}`);
    return out as { [K in keyof S]: Infer<S[K]> };
  },
});

const Order = object({ id: num, items: array(object({ sku: str, qty: num })) });
type Order = Infer<typeof Order>;        // { id: number; items: { sku: string; qty: number }[] }
const o: Order = Order.parse({ id: 1, items: [{ sku: 'A1', qty: 2 }] });
console.log(o.items[0].sku);
try { Order.parse({ id: 1, items: [{ sku: 'A1', qty: '2' }] }); } catch (e) { console.log((e as Error).message); }
```

### zod in practice
```norun
import { z } from 'zod';

const User = z.object({
  id: z.number().int().positive(),
  email: z.string().email(),
  role: z.enum(['admin', 'user']).default('user'),
  tags: z.array(z.string()).optional(),
});
type User = z.infer<typeof User>;

const user = User.parse(await res.json());          // throws ZodError
const r = User.safeParse(input);                    // { success: true, data } | { success: false, error }
if (!r.success) console.log(r.error.issues);
const Env = z.object({ PORT: z.coerce.number().default(3000), DATABASE_URL: z.string().url() });
export const env = Env.parse(process.env);
```

### Errors in catch are unknown
```
function message(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === 'string') return e;
  return JSON.stringify(e);
}
try { throw new RangeError('out of range'); } catch (e) { console.log(message(e)); }
try { throw 'plain string'; } catch (e) { console.log(message(e)); }
```

## More type tools

### More built-in utility types
```norun
type A = Extract<'a' | 'b' | 1, string>;                 // 'a' | 'b'
type Fn = (id: number, opts?: { cache: boolean }) => Promise<string>;
type R = Awaited<ReturnType<Fn>>;                        // string
type P0 = Parameters<Fn>[0];                             // number
class Repo { constructor(public url: string) {} }
type RepoArgs = ConstructorParameters<typeof Repo>;      // [url: string]
type RepoT = InstanceType<typeof Repo>;                  // Repo
type Upper = Uppercase<'get'>;                           // 'GET'
function pick<T extends string>(values: T[], fallback: NoInfer<T>) { return values[0] ?? fallback; }  // TS 5.4
// pick(['a', 'b'], 'c') is an error: 'c' is not 'a' | 'b'
```

### Mapped type modifiers and key remapping
```norun
type Mutable<T> = { -readonly [K in keyof T]: T[K] };     // remove readonly
type Complete<T> = { [K in keyof T]-?: T[K] };            // remove ?
type OnlyStrings<T> = { [K in keyof T as T[K] extends string ? K : never]: T[K] };
type Events<T> = { [K in keyof T & string as `${K}Changed`]: (value: T[K]) => void };
type E = Events<{ name: string; age: number }>;          // { nameChanged(v: string): void; ageChanged(v: number): void }
type PartialBy<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;
```

### Conditional types and infer
Conditional types distribute over unions unless the checked type is wrapped in [ ].
```norun
type Unwrap<T> = T extends Promise<infer U> ? Unwrap<U> : T;           // Unwrap<Promise<Promise<number>>> = number
type FirstArg<F> = F extends (first: infer A, ...rest: any[]) => any ? A : never;
type ToArray<T> = T extends unknown ? T[] : never;                     // ToArray<string | number> = string[] | number[]
type ToArrayOne<T> = [T] extends [unknown] ? T[] : never;              // (string | number)[]
type IsNever<T> = [T] extends [never] ? true : false;
type Split<S extends string, D extends string> = S extends `${infer H}${D}${infer T}` ? [H, ...Split<T, D>] : [S];
type Parts = Split<'a.b.c', '.'>;                                       // ['a', 'b', 'c']
```

### Recursive types: DeepPartial, JSON and paths
```norun
type DeepPartial<T> = T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;
type DeepReadonly<T> = T extends object ? { readonly [K in keyof T]: DeepReadonly<T[K]> } : T;
type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type Paths<T> = T extends object
  ? { [K in keyof T & string]: K | `${K}.${Paths<T[K]>}` }[keyof T & string]
  : never;
type P = Paths<{ db: { host: string; port: number }; debug: boolean }>;  // 'db' | 'db.host' | 'db.port' | 'debug'
```

### Branded types
Stop mixing up values that share a primitive type, such as user ids and order ids.
```
type Brand<T, B extends string> = T & { readonly __brand: B };
type UserId = Brand<number, 'UserId'>;
type OrderId = Brand<number, 'OrderId'>;
const UserId = (n: number) => n as UserId;

function loadUser(id: UserId) { return { id, name: 'Ada' }; }
const uid = UserId(7);
console.log(loadUser(uid));
// loadUser(7 as OrderId) is a compile error
```

### const type parameters and as const
```
function routes<const T extends readonly string[]>(paths: T): T { return paths; }   // TS 5.0
const r = routes(['/home', '/about']);          // readonly ['/home', '/about'], not string[]
type Route = (typeof r)[number];

const config = {
  env: 'prod',
  retries: 3,
  regions: ['eu-west-1', 'us-east-1'],
} as const satisfies { env: 'dev' | 'prod'; retries: number; regions: readonly string[] };
const region: (typeof config.regions)[number] = 'eu-west-1';
console.log(r, config.env, region);
```

### Index signatures, Record and noUncheckedIndexedAccess
```
const scores: Record<string, number> = { ada: 3 };
const s = scores['bob'];             // number | undefined with noUncheckedIndexedAccess
console.log(s ?? 0);
const byId = new Map<number, string>([[1, 'a']]);
console.log(byId.get(2)?.toUpperCase() ?? 'missing');
const list = [10, 20];
const first = list[0];               // number | undefined with that option on
if (first !== undefined) console.log(first + 1);
```

## Functions and classes in depth

### Typing callbacks, this and generic defaults
```
type Handler<E = { type: string }> = (event: E) => void;
interface Clickable { label: string; onClick(this: Clickable, e: MouseLike): void }
interface MouseLike { x: number; y: number }

const btn: Clickable = { label: 'OK', onClick(e) { console.log(this.label, e.x, e.y); } };
btn.onClick({ x: 1, y: 2 });

function on<K extends keyof Events>(name: K, fn: (payload: Events[K]) => void) { fn(sample[name]); }
interface Events { login: { user: string }; logout: { reason: string } }
const sample: Events = { login: { user: 'ada' }, logout: { reason: 'timeout' } };
on('login', (p) => console.log(p.user));                 // p is { user: string }
const h: Handler = (e) => console.log(e.type);
h({ type: 'ping' });
```

### Typed event emitter
```
type Listener<T> = (payload: T) => void;
class Emitter<E extends Record<string, unknown>> {
  private listeners: { [K in keyof E]?: Listener<E[K]>[] } = {};
  on<K extends keyof E>(name: K, fn: Listener<E[K]>): () => void {
    (this.listeners[name] ??= []).push(fn);
    return () => { this.listeners[name] = this.listeners[name]?.filter((f) => f !== fn); };
  }
  emit<K extends keyof E>(name: K, payload: E[K]) { this.listeners[name]?.forEach((f) => f(payload)); }
}
const bus = new Emitter<{ saved: { id: number }; error: Error }>();
const off = bus.on('saved', ({ id }) => console.log('saved', id));
bus.emit('saved', { id: 7 });
off();
bus.emit('saved', { id: 8 });                            // nothing: unsubscribed
```

### Abstract classes, implements and accessors
```
interface Store<T> { get(key: string): T | undefined; set(key: string, value: T): void }
abstract class BaseStore<T> implements Store<T> {
  protected data = new Map<string, T>();
  abstract readonly name: string;
  get(key: string) { return this.data.get(key); }
  set(key: string, value: T) { this.data.set(key, this.transform(value)); }
  protected abstract transform(v: T): T;
  get size(): number { return this.data.size; }
}
class UpperStore extends BaseStore<string> {
  readonly name = 'upper';
  protected override transform(v: string) { return v.toUpperCase(); }
}
const st = new UpperStore();
st.set('a', 'hello');
console.log(st.name, st.get('a'), st.size);
```

### Decorators (TS 5 standard decorators)
```
function logged<This, Args extends unknown[], R>(target: (this: This, ...args: Args) => R, ctx: ClassMethodDecoratorContext<This, (this: This, ...args: Args) => R>) {
  return function (this: This, ...args: Args): R {
    console.log(`-> ${String(ctx.name)}(${args.join(', ')})`);
    return target.call(this, ...args);
  };
}
class Calc {
  @logged add(a: number, b: number) { return a + b; }
}
console.log(new Calc().add(2, 3));
```

### using: automatic cleanup (TS 5.2)
```norun
class TempFile implements Disposable {
  constructor(public path: string) { console.log('create', path); }
  [Symbol.dispose]() { console.log('delete', this.path); }
}
function work() {
  using f = new TempFile('/tmp/x');            // disposed when the block exits, even on throw
  await using conn = await openConnection();   // AsyncDisposable: [Symbol.asyncDispose]
  return f.path;
}
// needs "lib": ["esnext.disposable"] (or ES2025+) and a runtime with Symbol.dispose
```

## Async and API types

### Typed fetch wrapper
```norun
type ApiError = { status: number; message: string };
type Result<T> = { ok: true; data: T } | { ok: false; error: ApiError };

async function api<T>(path: string, init?: RequestInit): Promise<Result<T>> {
  const res = await fetch(`/api${path}`, { headers: { 'Content-Type': 'application/json' }, ...init });
  if (!res.ok) return { ok: false, error: { status: res.status, message: await res.text() } };
  return { ok: true, data: (await res.json()) as T };     // validate here if the server is not trusted
}
const r = await api<User[]>('/users');
if (r.ok) r.data.forEach((u) => console.log(u.name)); else console.error(r.error.status);
```

### Promise helpers with types
```
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function settle<T extends readonly unknown[]>(...ps: { [K in keyof T]: Promise<T[K]> }) {
  return Promise.all(ps) as Promise<T>;
}
const [n, s] = await settle(Promise.resolve(1), sleep(5).then(() => 'done'));
console.log(n + 1, s.toUpperCase());

const results = await Promise.allSettled([Promise.resolve(1), Promise.reject(new Error('x'))]);
const values = results.filter((r): r is PromiseFulfilledResult<number> => r.status === 'fulfilled').map((r) => r.value);
console.log(values);
```

## Modules and declarations

### Module augmentation and globals
```norun
// Add a field to Express's Request
declare module 'express-serve-static-core' {
  interface Request { user?: { id: string; roles: string[] } }
}
// Type environment variables
declare global {
  namespace NodeJS { interface ProcessEnv { DATABASE_URL: string; NODE_ENV: 'development' | 'production' } }
}
export {};   // makes the file a module so declare global works
```

### Writing a .d.ts for untyped JavaScript
```norun
// types/legacy-lib.d.ts
declare module 'legacy-lib' {
  export interface Options { verbose?: boolean }
  export function run(input: string, opts?: Options): Promise<number>;
  const version: string;
  export default version;
}
// JSDoc types in a .js file (checked with "checkJs": true):
/** @param {string} name @returns {Promise<number>} */
```

### tsconfig options worth knowing
```json norun
{
  "compilerOptions": {
    "strict": true,                       // all strict checks
    "noUncheckedIndexedAccess": true,     // arr[i] may be undefined
    "exactOptionalPropertyTypes": true,   // a?: string does not accept undefined explicitly
    "noImplicitOverride": true,           // require 'override'
    "noFallthroughCasesInSwitch": true,
    "isolatedModules": true,              // safe for esbuild, swc, Babel
    "erasableSyntaxOnly": true,           // TS 5.8: no enums or namespaces, works with Node type stripping
    "paths": { "@/*": ["./src/*"] },      // import aliases (the bundler must agree)
    "declaration": true,                  // emit .d.ts for libraries
    "sourceMap": true,
    "incremental": true
  }
}
```
