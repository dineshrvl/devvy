import type { Adapter } from './types';
import { asTree, recordsOf, toPlain } from './model';

/** JSON Lines / NDJSON: one JSON value per line. Read as a list; a list is written one item per line. */
export const ndjson: Adapter = {
  id: 'ndjson',
  detect: (s) => {
    const lines = s.text().split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2 || !lines.every((l) => /^[{[]/.test(l))) return 0;
    try { lines.slice(0, 50).forEach((l) => JSON.parse(l)); return 90; } catch { return 0; }
  },
  read: async (s) => {
    const out: unknown[] = [];
    s.text().split(/\r?\n/).forEach((line, i) => {
      if (!line.trim()) return;
      try { out.push(JSON.parse(line)); } catch (e) { throw new Error(`Line ${i + 1} is not valid JSON. ${(e as Error).message}`); }
    });
    return { kind: 'tree', value: out };
  },
  write: async (d, o, notes) => recordsOf(toPlain(asTree(d, o), notes), notes).map((r) => JSON.stringify(r)).join('\n') + '\n',
};
