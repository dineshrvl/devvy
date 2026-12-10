import type { Adapter } from './types';
import { asTree, isObj, toPlain } from './model';
import { topObject } from './ini';

/** .env files: KEY=value lines. Nested keys are joined with "_" in upper case when written. */
export const env: Adapter = {
  id: 'env',
  detect: (s) => {
    const lines = s.text().split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    return lines.length && lines.every((l) => /^(export\s+)?[A-Z_][A-Z0-9_]*=/.test(l)) ? 80 : 0;
  },
  read: async (s, o) => {
    const { parseConfig } = await import('~/tools/developer/_config');
    return { kind: 'tree', value: await parseConfig(s.text(), 'env', { typed: o.typed !== false }) };
  },
  write: async (d, o, notes) => {
    const { stringifyConfig } = await import('~/tools/developer/_config');
    const v = topObject(toPlain(asTree(d, o), notes), o, '.env', notes);
    if (isObj(v) && Object.values(v).some(isObj)) notes.push('Nested keys were joined with "_" in upper case, as .env has no sections.');
    return stringifyConfig(v, 'env', 2, notes);
  },
};
