import type { Adapter } from './types';
import { indentOf } from './types';
import { asTree, isObj, toPlain } from './model';

const IDENT = /^[A-Za-z_$][\w$]*$/;
const quote = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t').replace(/[\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`)}'`;

/** JSON5 text: keys unquoted where they are plain names, strings in single quotes, trailing commas when indented. */
export function stringifyJson5(v: unknown, indent: number | string = 2): string {
  const pad = typeof indent === 'number' ? ' '.repeat(indent) : indent;
  const nl = pad ? '\n' : '';
  const walk = (x: unknown, at: string): string => {
    if (x === null || x === undefined) return 'null';
    if (typeof x === 'number' || typeof x === 'boolean') return String(x);
    if (typeof x === 'string') return quote(x);
    const inner = at + pad;
    if (Array.isArray(x)) return x.length ? `[${nl}${x.map((y) => inner + walk(y, inner)).join(`,${nl}`)}${pad ? ',' : ''}${nl}${at}]` : '[]';
    if (isObj(x)) {
      const e = Object.entries(x);
      return e.length ? `{${nl}${e.map(([k, y]) => `${inner}${IDENT.test(k) ? k : quote(k)}:${pad ? ' ' : ''}${walk(y, inner)}`).join(`,${nl}`)}${pad ? ',' : ''}${nl}${at}}` : '{}';
    }
    return quote(String(x));
  };
  return walk(v, '');
}

export const json5: Adapter = {
  id: 'json5',
  read: async (s) => {
    const { parseLenient } = await import('~/tools/developer/_jsonLenient');
    try { return { kind: 'tree', value: parseLenient(s.text()).value }; }
    catch (e) { throw new Error(`This is not valid JSON5. ${(e as Error).message}`); }
  },
  write: async (d, o, notes) => stringifyJson5(toPlain(asTree(d, o), notes), indentOf(o)),
};
