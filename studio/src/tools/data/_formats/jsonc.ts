import type { Adapter } from './types';
import { indentOf } from './types';
import { asTree, toPlain } from './model';

/** JSON with comments and trailing commas (VS Code settings, tsconfig.json). Read leniently; written as plain JSON. */
export const jsonc: Adapter = {
  id: 'jsonc',
  read: async (s, _o, notes) => {
    const { parseLenient } = await import('~/tools/developer/_jsonLenient');
    try {
      const r = parseLenient(s.text());
      if (r.notes.some((n) => /comment/i.test(n))) notes.push('Comments are not carried over.');
      return { kind: 'tree', value: r.value };
    } catch (e) { throw new Error(`This is not valid JSON with comments. ${(e as Error).message}`); }
  },
  write: async (d, o, notes) => JSON.stringify(toPlain(asTree(d, o), notes), null, indentOf(o)) ?? 'null',
};
