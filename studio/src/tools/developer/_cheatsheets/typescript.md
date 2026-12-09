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
