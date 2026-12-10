import type { Adapter } from './types';
import { asTree, isObj, recordsOf, toPlain } from './model';

/** Wraps a top-level list for the config formats, which need named keys at the top. */
export function topObject(v: unknown, o: Record<string, any>, label: string, notes: string[]): unknown {
  if (isObj(v)) return v;
  const key = String(o.xmlItem || 'item');
  const list = recordsOf(v);
  notes.push(`${label} needs named keys at the top, so the ${list.length === 1 ? 'value' : 'items'} were numbered under "${key}".`);
  return list.length === 1 && isObj(list[0]) ? list[0] : Object.fromEntries(list.map((x, i) => [`${key}${i + 1}`, x]));
}

/** INI: sections become objects ([a.b] nests). The Config converter's reader and writer. */
export const ini: Adapter = {
  id: 'ini',
  read: async (s, o) => {
    const { parseConfig } = await import('~/tools/developer/_config');
    return { kind: 'tree', value: await parseConfig(s.text(), 'ini', { typed: o.typed !== false }) };
  },
  write: async (d, o, notes) => {
    const { stringifyConfig } = await import('~/tools/developer/_config');
    return stringifyConfig(topObject(toPlain(asTree(d, o), notes), o, 'INI', notes), 'ini', 2, notes);
  },
};
