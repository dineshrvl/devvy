/**
 * Four query languages over one JSON document: jq (the real jq, compiled to WebAssembly and loaded from the app
 * bundle), JSONata, JSONPath (jsonpath-plus) and JMESPath. No DOM use, so it runs in the JSON Studio worker.
 */
import jqWasmUrl from 'jq-wasm/jq.wasm?url';
import { jmesSearch } from './_jmespath';
import { parseLossless } from './_jsonLossless';

export type QueryLang = 'jq' | 'jsonata' | 'jsonpath' | 'jmespath';
export const QUERY_LANGS: { value: QueryLang; label: string }[] = [
  { value: 'jq', label: 'jq' }, { value: 'jsonata', label: 'JSONata' }, { value: 'jsonpath', label: 'JSONPath' }, { value: 'jmespath', label: 'JMESPath' },
];

export interface QueryOutput { value: unknown; count: number }
export interface QuerySource { value: unknown; /** The document as JSON text, for jq. */ text?: () => string; /** JSONPath only: return the paths of matches. */ paths?: boolean }

/** "line L, column C" at the end of a message is how every language here reports where an expression went wrong. */
export function errorPosition(message: string): { line: number; column: number } | null {
  const m = /line (\d+), column (\d+)/.exec(message);
  return m ? { line: Number(m[1]), column: Number(m[2]) } : null;
}
const lineCol = (expr: string, offset: number) => {
  const before = expr.slice(0, Math.max(0, Math.min(offset, expr.length)));
  const line = before.split('\n').length;
  return { line, column: before.length - before.lastIndexOf('\n') };
};
/** The expression line with a caret under the reported column. */
export function errorPointer(expr: string, message: string): string {
  const p = errorPosition(message);
  if (!p) return '';
  const src = expr.split('\n')[p.line - 1];
  if (src === undefined) return '';
  const from = Math.max(0, p.column - 41);
  return `${src.slice(from, p.column + 39)}\n${' '.repeat(Math.max(0, p.column - 1 - from))}^`;
}

// ---------- jq ----------

type JqHandle = { raw(input: string, query: string, flags?: string[]): { stdout: string; stderr: string; exitCode: number }; version: string };
let jqLoading: Promise<JqHandle> | null = null;
export function loadJq(): Promise<JqHandle> {
  jqLoading ??= (async () => {
    const mod = await import('jq-wasm');
    // The wasm file is an asset of this app (Vite `?url`); nothing is fetched from another site.
    try { return await mod.loadJq({ wasmURL: jqWasmUrl }) as JqHandle; }
    catch { return await mod.loadJq() as JqHandle; }
  })();
  jqLoading.catch(() => { jqLoading = null; });
  return jqLoading;
}

export function cleanJqError(stderr: string): string {
  const lines = stderr.split('\n').map((l) => l.trimEnd()).filter(Boolean);
  const first = lines.find((l) => /^jq: error/.test(l)) ?? lines[0] ?? 'jq failed';
  const compile = /^jq: error: (.*?)(?: at <top-level>)?, line (\d+), column (\d+):?$/.exec(first);
  if (compile) return `jq: ${compile[1]} (line ${compile[2]}, column ${compile[3]})`;
  return first.replace(/^jq: error(?: \(at [^)]*\))?: /, 'jq: ');
}

/** Run a jq program. Each value jq prints is one output; `-c` keeps one output per line so they can be split safely. */
export async function runJq(text: string, program: string, flags: string[] = []): Promise<unknown[]> {
  const jq = await loadJq();
  const r = jq.raw(text, program, ['-c', ...flags]);
  if (r.exitCode !== 0 && r.stderr) throw new Error(cleanJqError(r.stderr));
  const out: unknown[] = [];
  for (const line of r.stdout.split('\n')) if (line.trim()) out.push(parseLossless(line).value);
  return out;
}
export const jqVersion = async (): Promise<string> => (await loadJq()).version;

// ---------- all four ----------

export async function runQuery(lang: QueryLang, expr: string, src: QuerySource): Promise<QueryOutput> {
  if (lang === 'jq') {
    const outs = await runJq(src.text ? src.text() : JSON.stringify(src.value), expr);
    return { value: outs.length === 1 ? outs[0] : outs, count: outs.length };
  }
  if (lang === 'jsonata') {
    const jsonata = (await import('jsonata')).default;
    const fail = (e: any): never => {
      const at = typeof e?.position === 'number' ? lineCol(expr, Math.max(0, e.position - 1)) : null;
      throw new Error(`JSONata: ${e?.message ?? String(e)}${at ? ` (line ${at.line}, column ${at.column})` : ''}`);
    };
    let compiled: ReturnType<typeof jsonata>;
    try { compiled = jsonata(expr); } catch (e) { return fail(e); }
    let value: unknown;
    try { value = await compiled.evaluate(src.value); } catch (e) { return fail(e); }
    if (value === undefined) return { value: null, count: 0 };
    // JSONata marks result sequences with extra properties; a plain copy drops them.
    if (Array.isArray(value)) value = Array.from(value);
    return { value, count: Array.isArray(value) ? value.length : 1 };
  }
  if (lang === 'jsonpath') {
    const { JSONPath } = await import('jsonpath-plus');
    let found: unknown[];
    try { found = JSONPath({ path: expr, json: src.value as any, resultType: src.paths ? 'path' : 'value', wrap: true }) as unknown[]; }
    catch (e) { throw new Error(`The JSONPath could not be read: ${(e as Error).message}`); }
    return { value: found ?? [], count: (found ?? []).length };
  }
  let out: unknown;
  try { out = jmesSearch(src.value, expr); }
  catch (e) {
    const m = /^(.*) at position (\d+)$/s.exec((e as Error).message);
    if (!m) throw e;
    const at = lineCol(expr, Number(m[2]) - 1);
    throw new Error(`JMESPath: ${m[1]} (line ${at.line}, column ${at.column})`);
  }
  return { value: out, count: Array.isArray(out) ? out.length : out === null ? 0 : 1 };
}

// ---------- examples and cheat sheets (written against the sample bookshop document) ----------

export const QUERY_EXAMPLES: Record<QueryLang, { name: string; expr: string }[]> = {
  jq: [
    { name: 'Titles of all books', expr: '.store.books[].title' },
    { name: 'Books under 10', expr: '.store.books | map(select(.price < 10))' },
    { name: 'Reshape each book', expr: '.store.books[] | {title, cost: .price, firstTag: .tags[0]}' },
    { name: 'Total price', expr: '[.store.books[].price] | add' },
    { name: 'Group titles by tag', expr: '[.store.books[] | {tag: .tags[], title}] | group_by(.tag) | map({tag: .[0].tag, titles: map(.title)})' },
    { name: 'Sort by price, highest first', expr: '.store.books | sort_by(.price) | reverse | map(.title)' },
    { name: 'Every path to a number', expr: '[paths(type == "number") | map(tostring) | join(".")]' },
    { name: 'CSV rows', expr: '.store.books[] | [.id, .title, .price] | @csv' },
  ],
  jsonata: [
    { name: 'Titles of all books', expr: 'store.books.title' },
    { name: 'Books under 10', expr: 'store.books[price < 10]' },
    { name: 'Reshape each book', expr: 'store.books.{"title": title, "cost": price, "firstTag": tags[0]}' },
    { name: 'Total and average price', expr: '{"total": $sum(store.books.price), "average": $average(store.books.price)}' },
    { name: 'Group titles by tag', expr: 'store.books{tags[0]: title[]}' },
    { name: 'Sort by price, highest first', expr: 'store.books^(>price).title' },
    { name: 'Text building', expr: 'store.books.(title & " by " & author)' },
    { name: 'Count in stock', expr: '$count(store.books[inStock])' },
  ],
  jsonpath: [
    { name: 'Titles of all books', expr: '$.store.books[*].title' },
    { name: 'Books under 10', expr: '$.store.books[?(@.price < 10)]' },
    { name: 'Every price at any depth', expr: '$..price' },
    { name: 'Last book', expr: '$.store.books[-1:]' },
    { name: 'First two books', expr: '$.store.books[0:2].title' },
    { name: 'Books tagged sci-fi', expr: '$.store.books[?(@.tags.includes("sci-fi"))].title' },
  ],
  jmespath: [
    { name: 'Titles of all books', expr: 'store.books[*].title' },
    { name: 'Books under 10', expr: 'store.books[?price < `10`]' },
    { name: 'Reshape each book', expr: 'store.books[].{title: title, cost: price}' },
    { name: 'Sort by price', expr: 'sort_by(store.books, &price)[].title' },
    { name: 'Total price', expr: 'sum(store.books[].price)' },
    { name: 'Books in stock, count', expr: 'length(store.books[?inStock])' },
  ],
};

export const QUERY_CHEATS: Record<QueryLang, [string, string][]> = {
  jq: [
    ['.', 'The whole input'], ['.a.b', 'Field b inside a'], ['.a?', 'No error when a is missing'], ['.["odd key"]', 'A key that is not a plain word'],
    ['.[0]  .[-1]', 'First and last item'], ['.[2:5]', 'Items 2 to 4'], ['.[]', 'Every item, one output each'],
    ['a | b', 'Feed the output of a into b'], ['a, b', 'Outputs of a, then of b'], ['[ ... ]', 'Collect outputs into one array'], ['{name, n: .count}', 'Build an object'],
    ['select(.price > 5)', 'Keep inputs that pass the test'], ['map(f)', 'Apply f to every item'], ['..', 'Every value at any depth'],
    ['length  keys  has("k")', 'Size, key names, key test'], ['add  min  max  unique', 'Combine an array'], ['sort_by(.k)  group_by(.k)', 'Order and group'],
    ['to_entries  from_entries', 'Object to and from key/value pairs'], ['.a // "default"', 'Fallback for null or false'], ['if c then a else b end', 'Condition'],
    ['"\\(.a) text"', 'Insert a value into a string'], ['test("re")  sub("re"; "x")', 'Regular expressions'], ['@csv  @tsv  @base64  @uri', 'Format an array or string'],
    ['tonumber  tostring  type', 'Convert and inspect'], ['. as $x | ...', 'Name a value'], ['def f: ...;', 'Define a function'],
  ],
  jsonata: [
    ['a.b', 'Field b inside a; over an array it maps every item'], ['`odd key`', 'A key that is not a plain word'], ['a[0]  a[-1]', 'First and last item'],
    ['a[price < 10]', 'Filter items'], ['a.*   **.price', 'All fields; price at any depth'], ['a.{"k": v}', 'Build an object per item'], ['[a, b]', 'Build an array'],
    ['a{key: value}', 'Group into one object'], ['a^(price)  a^(>price)', 'Sort ascending, descending'], ['a & " " & b', 'Join text'],
    ['$sum $average $min $max $count', 'Number functions over an array'], ['$string $number $boolean', 'Convert'], ['$uppercase $substring $replace $split $join', 'Text functions'],
    ['$map(a, function($v){...})', 'Map with a function; also $filter, $reduce'], ['$keys $lookup $merge $spread', 'Object functions'], ['c ? a : b', 'Condition'],
    ['$x := expr; ...', 'Name a value (inside brackets)'], ['$now()  $toMillis()  $fromMillis()', 'Dates'], ['a ~> $f', 'Chain: pass a into f'], ['$', 'The whole input'],
  ],
  jsonpath: [
    ['$', 'The whole document'], ['$.a.b', 'Field b inside a'], ['$["odd key"]', 'A key that is not a plain word'], ['$..key', 'key at any depth'],
    ['[*]', 'Every item or field'], ['[0]  [-1:]', 'First item; last item'], ['[0,2]', 'Items 0 and 2'], ['[1:4]', 'Items 1 to 3'],
    ['[?(@.price < 10)]', 'Filter; @ is the current item'], ['[?(@.tags.includes("x"))]', 'Filter with a JavaScript test'], ['$..*', 'Every value'], ['@.length', 'Size of the current array (in filters)'],
  ],
  jmespath: [
    ['a.b', 'Field b inside a'], ['"odd key"', 'A key that is not a plain word'], ['[0]  [-1]', 'First and last item'], ['[1:5:2]', 'Slice with a step'],
    ['[*]  .*', 'Every item; every field value'], ['[]', 'Flatten one level'], ['[?price < `10`]', 'Filter; literals go in backticks'], ["[?tag == 'x']", 'Text literal in single quotes'],
    ['a | b', 'Feed a into b'], ['[a, b]', 'Build a list'], ['{x: a, y: b}', 'Build an object'], ['&expr', 'An expression passed to a function'],
    ['length() keys() values()', 'Inspect'], ['sort_by(a, &k) max_by(a, &k)', 'Order'], ['sum() avg() min() max()', 'Numbers'], ['contains() starts_with() join()', 'Text'], ['@', 'The current value'],
  ],
};
