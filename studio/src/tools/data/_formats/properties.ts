import type { Adapter } from './types';
import { asTree, toPlain } from './model';
import { topObject } from './ini';

/** Java .properties. Dotted keys nest (server.port=8080 becomes server: {port: 8080}); lists use [0], [1] as Spring Boot reads them. */
export const properties: Adapter = {
  id: 'properties',
  read: async (s, o) => {
    const { parseConfig } = await import('~/tools/developer/_config');
    return { kind: 'tree', value: await parseConfig(s.text(), 'properties', { typed: o.typed !== false, nest: true }) };
  },
  write: async (d, o, notes) => {
    const { stringifyConfig } = await import('~/tools/developer/_config');
    return stringifyConfig(topObject(toPlain(asTree(d, o), notes), o, '.properties', notes), 'properties', 2, notes);
  },
};
