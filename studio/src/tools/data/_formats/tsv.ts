import type { Adapter } from './types';
import { asTable } from './model';
import { delimitedScore, readDelimited, writeDelimited } from './csv';

export const tsv: Adapter = {
  id: 'tsv',
  detect: (s) => { const n = delimitedScore(s.text(), '\t'); return n ? n + 5 : 0; },
  read: async (s, o, notes) => ({ kind: 'table', table: await readDelimited(s, o, 'tab', notes) }),
  write: async (d, o, notes) => writeDelimited(asTable(d, notes), o, 'tab'),
};
