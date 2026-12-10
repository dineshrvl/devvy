import type { Adapter } from './types';
import { indentOf } from './types';
import { asTree, toPlain } from './model';

const strict = (t: string) => { try { JSON.parse(t); return true; } catch { return false; } };

export const json: Adapter = {
  id: 'json',
  detect: (s) => { const t = s.text().trim(); return /^[[{"]/.test(t) && strict(t) ? 95 : /^(-?\d|true$|false$|null$)/.test(t) && strict(t) ? 40 : 0; },
  read: async (s) => {
    try { return { kind: 'tree', value: JSON.parse(s.text()) }; }
    catch (e) { throw new Error(`This is not valid JSON. ${(e as Error).message}`); }
  },
  write: async (d, o, notes) => JSON.stringify(toPlain(asTree(d, o), notes), null, indentOf(o)) ?? 'null',
};
