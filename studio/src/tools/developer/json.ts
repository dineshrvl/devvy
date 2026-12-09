import { defineTool, Idle, type OptionSpec, type Output } from '~/core/types';
import { formatBytes } from '~/lib/util';
import { findJsonError, flatten, indentOf, jsonErrorPosition, jsonEscape, jsonStats, jsonUnescape, parseJson, sortKeys, typeOfJson, unflatten } from './_json';
import { prettierError, prettierFormat, sizeRows } from './_prettier';

const SAMPLE = '{"name":"Devvy","tags":["tools","json"],"nested":{"b":2,"a":1},"active":true,"id":9007199254740993}';
const FLAT_SAMPLE = '{\n  "name": "Devvy",\n  "tags.0": "tools",\n  "tags.1": "json",\n  "nested.b": 2,\n  "nested.a": 1\n}';

export interface JsonScan {
  /** Number literals a double cannot hold exactly, as written. */
  bigNumbers: { text: string; line: number }[];
  /** Keys that appear more than once in the same object. Parsers keep only the last one. */
  duplicates: { key: string; line: number }[];
  /** The source with those numbers swapped for marker strings, so they survive JSON.parse. */
  guarded: string;
}

const MARK = '\u0001n';
/** True when a number literal would change value or lose digits as a JavaScript number. */
export function isLossyNumber(tok: string): boolean {
  const m = /^-?(\d+)(?:\.(\d+))?(?:[eE][+-]?\d+)?$/.exec(tok);
  if (!m) return false;
  if (m[2] === undefined && !/[eE]/.test(tok)) return m[1].length > 15 && !Number.isSafeInteger(Number(tok));
  const digits = (m[1] + (m[2] ?? '')).replace(/^0+/, '').replace(/0+$/, '');
  return digits.length > 17 || !isFinite(Number(tok));
}

/**
 * One pass over JSON text that finds what JSON.parse silently changes: integers above 2^53 and
 * very long decimals (which get rounded), and repeated keys (all but the last are dropped).
 */
export function scanJson(src: string): JsonScan {
  const out: JsonScan = { bigNumbers: [], duplicates: [], guarded: '' };
  const stack: (Set<string> | null)[] = [];
  let line = 1, g = '', last = 0;
  for (let i = 0; i < src.length;) {
    const c = src[i];
    if (c === '\n') { line++; i++; }
    else if (c === '"') {
      let j = i + 1;
      while (j < src.length && src[j] !== '"') j += src[j] === '\\' ? 2 : 1;
      let k = j + 1;
      while (k < src.length && /\s/.test(src[k])) k++;
      const top = stack[stack.length - 1];
      if (src[k] === ':' && top) {
        let key = src.slice(i + 1, j);
        try { key = JSON.parse(src.slice(i, j + 1)); } catch { /* keep raw */ }
        if (top.has(key)) out.duplicates.push({ key, line }); else top.add(key);
      }
      for (let n = i; n < j && n < src.length; n++) if (src[n] === '\n') line++;
      i = j + 1;
    }
    else if (c === '{') { stack.push(new Set()); i++; }
    else if (c === '[') { stack.push(null); i++; }
    else if (c === '}' || c === ']') { stack.pop(); i++; }
    else if (c === '-' || (c >= '0' && c <= '9')) {
      const m = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(src.slice(i, i + 400));
      if (!m) { i++; continue; }
      if (isLossyNumber(m[0])) { out.bigNumbers.push({ text: m[0], line }); g += `${src.slice(last, i)}"\\u0001n${m[0]}"`; last = i + m[0].length; }
      i += m[0].length;
    }
    else i++;
  }
  out.guarded = g + src.slice(last);
  return out;
}

/** Put the guarded numbers back as bare literals in serialised JSON. */
// eslint-disable-next-line no-control-regex
export const restoreNumbers = (s: string) => s.replace(/"\\u0001n(-?[\d.eE+-]+)"/g, '$1');
const unmark = (v: unknown): unknown => (typeof v === 'string' && v.startsWith(MARK) ? Number(v.slice(MARK.length)) : v);

/** Parse strictly, keeping numbers a double cannot hold exactly as their original text. */
const parse = (s: string) => {
  if (!s?.trim()) throw new Idle();
  const scan = scanJson(s);
  if (scan.bigNumbers.length) { try { return JSON.parse(scan.guarded) as unknown; } catch { /* report against the real text below */ } }
  return parseJson(s);
};
const src = [{ id: 'src', kind: 'code' as const, language: 'json', label: 'JSON', sample: SAMPLE }];
const indent: OptionSpec = { id: 'indent', label: 'Indentation', kind: 'select', default: '2',
  choices: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: 'tab', label: 'Tab' }] };
const delimiter: OptionSpec = { id: 'delimiter', label: 'Key separator', kind: 'select', default: '.',
  choices: [{ value: '.', label: 'Dot  a.b.c' }, { value: '/', label: 'Slash  a/b/c' }, { value: '_', label: 'Underscore  a_b_c' }, { value: '__', label: 'Double underscore  a__b__c' }] };
const json = (v: unknown, space?: string | number) => ({ kind: 'code' as const, language: 'json', value: restoreNumbers(JSON.stringify(v, null, space)) });
const BIG_NOTE = 'Numbers too large or too precise for a double are kept exactly as written.';

export default defineTool({
  id: 'json-tools', name: 'JSON Formatter', category: 'data', icon: 'Braces',
  description: 'Format, minify, validate, sort, escape and flatten JSON. Large numbers keep every digit.',
  keywords: ['json', 'pretty print', 'beautify', 'lint'],
  modes: [
    { id: 'json-formatter', name: 'Format',
      help: {
        summary: 'Lays out JSON with line breaks and indentation so it is easy to read. Use it on minified API responses, log lines or config files.',
        example: { input: '{"name":"Devvy","tags":["a","b"]}', output: '{\n  "name": "Devvy",\n  "tags": [\n    "a",\n    "b"\n  ]\n}', note: 'Standard layout, 2 spaces.' },
        notes: [
          'Standard layout accepts strict JSON only. Comments, trailing commas and single quotes are reported as errors with a line and column. Switch Layout to Prettier to format JSON with comments or JSON5.',
          'In Standard layout, if a key appears twice in one object only the last value is kept.',
          'Numbers too large or too precise for a 64-bit float, such as 9007199254740993, are written back exactly as they were typed.',
        ],
      },
      keywords: ['pretty', 'beautify', 'indent', 'prettier', 'json5', 'jsonc'], inputs: src,
      description: `Standard layout puts every value on its own line. Prettier layout keeps short arrays and objects on one line and also accepts JSON5 and JSON with comments. ${BIG_NOTE}`,
      options: [
        { id: 'style', label: 'Layout', kind: 'select', default: 'standard', choices: [{ value: 'standard', label: 'Standard: one value per line' }, { value: 'prettier', label: 'Prettier: fit to print width' }] },
        indent,
        { id: 'sort', label: 'Sort keys', kind: 'toggle', help: 'Puts the keys of every object in A to Z order.', showIf: (o) => o.style !== 'prettier' },
        { id: 'printWidth', label: 'Print width', kind: 'number', default: 80, min: 20, max: 400, step: 10, unit: 'chars', help: 'An array or object that fits within this many characters stays on one line.', showIf: (o) => o.style === 'prettier' },
        { id: 'syntax', label: 'Input syntax', kind: 'select', default: 'json', showIf: (o) => o.style === 'prettier',
          help: 'JSON keeps comments if there are any. JSON5 also writes keys without quotes where it can.',
          choices: [{ value: 'json', label: 'JSON or JSON with comments' }, { value: 'json5', label: 'JSON5' }] },
      ],
      run: async ({ input, opt }) => {
        if (opt.style === 'prettier') {
          if (!input.src?.trim()) throw new Idle();
          try {
            return { kind: 'code', language: 'json', value: await prettierFormat(input.src, opt.syntax === 'json5' ? 'json5' : 'json',
              { printWidth: Number(opt.printWidth) || 80, useTabs: opt.indent === 'tab', tabWidth: opt.indent === 'tab' ? 2 : Number(opt.indent) || 2, ...(opt.syntax === 'json5' ? { quoteProps: 'as-needed' as const } : {}) }) };
          } catch (e) { throw prettierError(e, 'JSON'); }
        }
        const v = parse(input.src); return json(opt.sort ? sortKeys(v) : v, indentOf(opt.indent));
      } },

    { id: 'json-minifier', name: 'Minify',
      help: {
        summary: 'Removes every space and line break that JSON does not need, giving the smallest text with the same data. Also shows the size before and after.',
        example: { input: '{\n  "a": 1,\n  "b": [1, 2]\n}', output: '{"a":1,"b":[1,2]}' },
        notes: [
          'Strict JSON only: comments and trailing commas are errors.',
          'If a key appears twice in one object only the last value is kept.',
          'Numbers too large or too precise for a 64-bit float, such as 9007199254740993, are written back exactly as they were typed.',
        ],
      },
      keywords: ['compact', 'compress'], inputs: src,
      description: `Removes all whitespace and reports the size before and after. ${BIG_NOTE}`,
      run: async ({ input }): Promise<Output> => {
        const out = json(parse(input.src));
        return { kind: 'multi', parts: [{ title: 'Minified', output: { ...out, filename: 'data.min.json' } }, { title: 'Size', output: { kind: 'kv', hero: true, rows: await sizeRows(input.src, out.value) } }] };
      } },

    { id: 'json-validator', name: 'Validate',
      help: {
        summary: 'Checks whether text is valid JSON. If it is not, it gives the line and column of the first problem and says what is wrong in plain words. If it is, it reports size, counts and two things that are legal but risky: repeated keys and numbers that will lose digits.',
        example: { input: '{"name": "Devvy", "tags": ["a", "b",]}', output: 'Result  Not valid JSON: there is a comma before this closing bracket. Remove the trailing comma\nLine    1\nColumn  37\nRepaired  {"name": "Devvy", "tags": ["a", "b"]}, laid out over several lines' },
        notes: [
          'Only the first syntax error is reported. Fix it and the next one, if any, appears.',
          'This checks syntax against the JSON standard. It does not check the data against a JSON Schema.',
          '"Numbers that lose precision" lists integers above 9007199254740991 and decimals with more than 17 significant digits. Most parsers round these.',
          'When the text is not valid but the damage is of a common kind (trailing commas, comments, single quotes, unquoted keys, Python True/None, a missing closing bracket or quote, a Markdown code fence), a Repaired tab gives a corrected copy and Fixes lists what was changed. Check it before use: a repair is a best guess.',
        ],
      },
      keywords: ['lint', 'check', 'syntax'],
      description: 'Checks the syntax and reports where the first problem is.', inputs: src,
      run: async ({ input }) => {
        const s = input.src ?? '';
        if (!s.trim()) throw new Idle();
        let v: unknown;
        try { v = JSON.parse(s); }
        catch (e) {
          const p = jsonErrorPosition(s, e as Error);
          const line = p ? s.split('\n')[p.line - 1] ?? '' : '';
          const verdict: Output = { kind: 'kv', hero: true, rows: [
            { label: 'Result', value: 'Not valid JSON', hint: findJsonError(s)?.message ?? (e as Error).message },
            ...(p ? [{ label: 'Line', value: String(p.line) }, { label: 'Column', value: String(p.column) },
              { label: 'Near', value: line.slice(Math.max(0, p.column - 31), p.column + 29) || '(end of input)' }] : []),
          ] };
          // Offer a mended copy when the damage is the common kind: trailing commas, comments, single quotes, Python literals, missing brackets.
          const { parseLenient } = await import('./_jsonLenient');
          let fixed: { value: unknown; notes: string[] } | null = null;
          try { fixed = parseLenient(s, true); } catch { /* beyond repair */ }
          if (!fixed) return verdict;
          return { kind: 'multi', parts: [
            { title: 'Result', output: verdict },
            { title: 'Repaired', output: { kind: 'code', language: 'json', value: JSON.stringify(fixed.value, null, 2), filename: 'repaired.json' } },
            { title: `Fixes (${fixed.notes.length})`, output: { kind: 'kv', rows: fixed.notes.map((n, i) => ({ label: String(i + 1), value: n })) } },
          ] };
        }
        const st = jsonStats(v);
        const scan = scanJson(s);
        return { kind: 'kv', hero: true, rows: [
          { label: 'Result', value: 'Valid JSON', hint: `Top level is ${/^[aeiou]/.test(typeOfJson(v)) ? 'an' : 'a'} ${typeOfJson(v)}` },
          { label: 'Size', value: formatBytes(new TextEncoder().encode(s).length) },
          { label: 'Minified size', value: formatBytes(new TextEncoder().encode(JSON.stringify(v)).length) },
          { label: 'Values', value: st.nodes.toLocaleString('en-US') },
          { label: 'Objects', value: st.objects.toLocaleString('en-US') },
          { label: 'Arrays', value: st.arrays.toLocaleString('en-US') },
          { label: 'Keys', value: st.keys.toLocaleString('en-US') },
          { label: 'Deepest level', value: String(st.depth) },
          { label: 'Duplicate keys', value: scan.duplicates.length ? scan.duplicates.slice(0, 8).map((d) => `"${d.key}" (line ${d.line})`).join(', ') + (scan.duplicates.length > 8 ? ` and ${scan.duplicates.length - 8} more` : '') : 'None',
            hint: scan.duplicates.length ? 'Allowed by the grammar, but parsers keep only the last value for a repeated key.' : undefined },
          { label: 'Numbers that lose precision', value: scan.bigNumbers.length ? scan.bigNumbers.slice(0, 6).map((d) => `${d.text} (line ${d.line})`).join(', ') + (scan.bigNumbers.length > 6 ? ` and ${scan.bigNumbers.length - 6} more` : '') : 'None',
            hint: scan.bigNumbers.length ? `JavaScript and many other parsers read these as 64-bit floats, for example ${scan.bigNumbers[0].text} becomes ${String(unmark(MARK + scan.bigNumbers[0].text))}. Send them as strings if every digit matters.` : undefined },
        ] };
      } },

    { id: 'json-sort-keys', name: 'Sort keys',
      help: {
        summary: 'Reorders the keys of every object alphabetically, at every level. Use it to compare two JSON documents or to keep config files in a stable order.',
        example: { input: '{"b":2,"a":{"d":1,"c":[3,1]}}', output: '{\n  "a": {\n    "c": [\n      3,\n      1\n    ],\n    "d": 1\n  },\n  "b": 2\n}' },
        notes: [
          'Arrays keep their order. Only object keys are sorted.',
          'Sorting is by character code, so all capital letters come before lower-case ones ("Z" before "a") and "10" comes before "2".',
          'Numbers too large or too precise for a 64-bit float, such as 9007199254740993, are written back exactly as they were typed.',
        ],
      },
      keywords: ['alphabetical', 'order'], inputs: src,
      options: [
        { id: 'order', label: 'Order', kind: 'select', default: 'asc', choices: [{ value: 'asc', label: 'A to Z' }, { value: 'desc', label: 'Z to A' }] },
        indent,
      ],
      run: ({ input, opt }) => json(sortKeys(parse(input.src), opt.order === 'desc'), indentOf(opt.indent)) },

    { id: 'json-escape', name: 'Escape string',
      help: {
        summary: 'Turns any text into a JSON string value: quotes and backslashes get a backslash in front, and line breaks and tabs become \\n and \\t. Use it to paste multi-line text or code into a JSON field.',
        example: { input: 'He said "hi"', output: '"He said \\"hi\\""' },
        notes: [
          'The input is treated as plain text, not parsed as JSON. To minify a JSON document, use Minify.',
        ],
      },
      keywords: ['stringify', 'string literal'],
      description: 'Turns any text into a JSON string, escaping quotes, backslashes and line breaks.',
      inputs: [{ id: 'src', kind: 'code', label: 'Text', sample: 'He said "hello"\nPath: C:\\temp\tdone' }],
      options: [
        { id: 'quotes', label: 'Wrap in double quotes', kind: 'toggle', default: true },
        { id: 'ascii', label: 'Escape non-ASCII as \\uXXXX', kind: 'toggle', help: 'Writes accented letters, non-Latin text and emoji as \\u codes so the result is safe in ASCII-only systems.' },
      ],
      run: ({ input, opt }) => { if (!input.src) throw new Idle(); return { kind: 'code', language: 'json', value: jsonEscape(input.src, !!opt.quotes, !!opt.ascii) }; } },

    { id: 'json-unescape', name: 'Unescape string',
      help: {
        summary: 'Turns an escaped JSON string back into the text it stands for: \\n becomes a real line break, \\" becomes a quote. Use it on JSON that has been stored inside a string, as often seen in logs.',
        example: { input: '"{\\"a\\":1}"', output: '{\n  "a": 1\n}', note: 'With "Format the result if it is JSON" on.' },
        notes: [
          'Only one level is undone. Text that was escaped twice needs two passes.',
          'Escapes that JSON does not define, such as \\x41 or \\\', are an error.',
        ],
      },
      keywords: ['parse string', 'unstringify'],
      description: 'Turns an escaped JSON string back into plain text. The surrounding quotes are optional.',
      inputs: [{ id: 'src', kind: 'code', label: 'Escaped string', sample: '"He said \\"hello\\"\\nPath: C:\\\\temp\\tdone"' }],
      options: [{ id: 'pretty', label: 'Format the result if it is JSON', kind: 'toggle', default: true }],
      run: ({ input, opt }) => {
        if (!input.src?.trim()) throw new Idle();
        const out = jsonUnescape(input.src);
        if (opt.pretty && /^\s*[[{]/.test(out)) { try { return json(JSON.parse(out), 2); } catch { /* plain text */ } }
        return { kind: 'code', value: out };
      } },

    { id: 'json-flatten', name: 'Flatten',
      help: {
        summary: 'Collapses nested JSON into one object with a single level, where each key is the full path to a value. Useful for spreadsheets, environment variables and translation files.',
        example: { input: '{"a":{"b":[1,2]},"c":true}', output: '{\n  "a.b.0": 1,\n  "a.b.1": 2,\n  "c": true\n}' },
        notes: [
          'The top level must be an object or an array.',
          'Empty objects and arrays are kept as values, for example "a.b": [].',
          'If a key already contains the separator, Unflatten cannot tell it from a path. Choose a separator that does not appear in your keys.',
          'Numbers too large or too precise for a 64-bit float, such as 9007199254740993, are written back exactly as they were typed.',
        ],
      },
      keywords: ['dot notation', 'flat keys'],
      description: 'Collapses nested objects and arrays into a single level of path keys.', inputs: src,
      options: [delimiter, { id: 'brackets', label: 'Array indexes as [0]', kind: 'toggle', help: 'Off: tags.0. On: tags[0].' }, indent],
      run: ({ input, opt }) => json(flatten(parse(input.src), opt.delimiter, !!opt.brackets), indentOf(opt.indent)) },

    { id: 'json-unflatten', name: 'Unflatten',
      help: {
        summary: 'The reverse of Flatten: rebuilds nested objects and arrays from keys that are paths.',
        example: { input: '{"a.b.0":1,"a.b.1":2,"c":true}', output: '{\n  "a": {\n    "b": [\n      1,\n      2\n    ]\n  },\n  "c": true\n}' },
        notes: [
          'A group of keys becomes an array only when its indexes are exactly 0, 1, 2 and so on with none missing. Otherwise it becomes an object with number-like keys.',
          'Use the same separator that was used to flatten.',
        ],
      },
      keywords: ['expand', 'nest'],
      description: 'Rebuilds nested objects and arrays from path keys. Both a.0.b and a[0].b are understood.',
      inputs: [{ id: 'src', kind: 'code', language: 'json', label: 'Flat JSON', sample: FLAT_SAMPLE }],
      options: [delimiter, indent],
      run: ({ input, opt }) => json(unflatten(parse(input.src), opt.delimiter), indentOf(opt.indent)) },
  ],
});
