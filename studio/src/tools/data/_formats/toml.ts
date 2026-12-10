import type { Adapter } from './types';
import { asTree, isObj, recordsOf, toPlain } from './model';

/** TOML through smol-toml (the Config converter's reader and writer). */
export const toml: Adapter = {
  id: 'toml',
  read: async (s) => {
    const { parseConfig } = await import('~/tools/developer/_config');
    return { kind: 'tree', value: await parseConfig(s.text(), 'toml') };
  },
  write: async (d, o, notes) => {
    const { stringifyConfig } = await import('~/tools/developer/_config');
    let v = toPlain(asTree(d, o), notes);
    // TOML needs a table at the top: a list of records goes under one key, as an array of tables.
    if (!isObj(v)) { v = { [String(o.xmlItem || 'item')]: recordsOf(v) }; notes.push(`TOML needs a table at the top, so the list was put under "${String(o.xmlItem || 'item')}".`); }
    return stringifyConfig(v, 'toml', 2, notes);
  },
};
