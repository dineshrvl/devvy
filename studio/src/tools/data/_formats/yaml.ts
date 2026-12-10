import type { Adapter } from './types';
import { asTree, toPlain } from './model';

/** YAML through js-yaml. Several documents (separated by ---) read as one list, and a list can be written back as documents. */
export const yaml: Adapter = {
  id: 'yaml',
  detect: (s) => {
    const t = s.text();
    if (/^%YAML|^---\s*$/m.test(t)) return 70;
    const lines = t.split(/\r?\n/).filter((l) => l.trim() && !/^\s*#/.test(l));
    if (!lines.length) return 0;
    const yamlish = lines.filter((l) => /^\s*(- |[\w"'.$-][^:=]*:(\s|$))/.test(l)).length;
    return yamlish / lines.length > 0.6 ? 55 : 0;
  },
  read: async (s, _o, notes) => {
    const Y = await import('js-yaml');
    try {
      const docs = Y.loadAll(s.text()) as unknown[];
      if (docs.length > 1) notes.push(`The ${docs.length} YAML documents were read as one list.`);
      return { kind: 'tree', value: docs.length === 1 ? docs[0] : docs };
    } catch (e) { throw new Error(`This is not valid YAML. ${(e as Error).message}`); }
  },
  write: async (d, o, notes) => {
    const Y = await import('js-yaml');
    const v = toPlain(asTree(d, o), notes);
    const dump = (x: unknown) => Y.dump(x, { indent: o.indent === '4' ? 4 : 2, lineWidth: -1, noRefs: true, flowLevel: o.yamlFlow === 'flow' ? 0 : o.yamlFlow === 'mixed' ? 2 : -1 });
    if (o.yamlDocs && Array.isArray(v)) return v.map((x) => `---\n${dump(x)}`).join('');
    return dump(v);
  },
};
