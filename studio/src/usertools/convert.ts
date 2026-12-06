import { Idle, type OptionSpec, type Tool } from '~/core/types';
import { activeVars, useStore, type UserToolDef } from '~/state/store';
import { runUserCode } from './sandbox';

export const TEMPLATE = `// Your tool. It receives:
//   input   - the text in the input editor ({{variables}} already filled in)
//   options - the values of the options you defined, by id
//   vars    - variables from the active environment (secrets only if allowed)
// Return a string, or any value to show it as JSON. console.log is captured.

return input
  .split('\\n')
  .map((line) => line.trim())
  .filter(Boolean)
  .join('\\n');
`;

export const newUserTool = (): UserToolDef => ({
  id: `my-${Math.random().toString(36).slice(2, 8)}`, name: 'Untitled tool', description: '',
  inputLanguage: 'plaintext', outputLanguage: 'plaintext', options: [], code: TEMPLATE,
});

/** A user tool as a normal screen, so it gets the same workbench, search, tabs and favourites. */
export function toTool(def: UserToolDef): Tool {
  const options: OptionSpec[] = def.options.map((o) =>
    o.kind === 'toggle' ? { id: o.id, label: o.label, kind: 'toggle', default: o.default === 'true' }
      : o.kind === 'number' ? { id: o.id, label: o.label, kind: 'number', default: Number(o.default ?? 0) }
        : { id: o.id, label: o.label, kind: 'text', default: o.default ?? '' });
  return {
    id: def.id, name: def.name || 'Untitled tool', description: def.description || 'Your own tool', category: 'my-tools', icon: 'Wrench',
    modes: [{
      id: def.id, name: def.name, inputs: [{ id: 'src', kind: 'code', language: def.inputLanguage }], options,
      run: async ({ input, opt, signal }) => {
        if (!input.src && !def.options.length) throw new Idle();
        const st = useStore.getState();
        const vars = Object.fromEntries(activeVars(st).filter((v) => v.key && (def.allowSecrets || !v.secret)).map((v) => [v.key, v.value]));
        const r = await runUserCode(def.code, { input: input.src ?? '', options: opt, vars }, { allowNetwork: def.allowNetwork, signal });
        if (!r.ok) throw new Error([r.error, ...r.logs].filter(Boolean).join('\n'));
        const main = { kind: 'code' as const, value: r.text ?? '', language: r.json ? 'json' : def.outputLanguage };
        return r.logs.length ? { kind: 'multi', parts: [{ title: 'Result', output: main }, { title: `Console (${r.logs.length})`, output: { kind: 'code', value: r.logs.join('\n') } }] } : main;
      },
    }],
  };
}

const SHARE_KIND = 'devvy-studio-tools';

/** Export never includes the permissions granted on this device. */
export function exportTools(defs: UserToolDef[]): string {
  return JSON.stringify({ kind: SHARE_KIND, version: 1, tools: defs.map(({ allowSecrets: _s, allowNetwork: _n, ...rest }) => rest) }, null, 2);
}

/** Parse a shared file. Imported tools get fresh ids and no permissions. Throws a readable error on bad files. */
export function importTools(json: string, existingIds: string[] = []): UserToolDef[] {
  let data: any;
  try { data = JSON.parse(json); } catch { throw new Error('This file is not valid JSON.'); }
  if (!data || data.kind !== SHARE_KIND || !Array.isArray(data.tools)) throw new Error('This is not a Devvy Studio tools file.');
  const taken = new Set(existingIds);
  const langs = /^[a-z0-9+#-]{1,24}$/i;
  return data.tools.map((t: any, i: number) => {
    if (!t || typeof t.code !== 'string' || typeof t.name !== 'string') throw new Error(`Tool ${i + 1} in this file is incomplete.`);
    if (t.code.length > 200_000) throw new Error(`Tool "${t.name}" is too large to import.`);
    let id = `my-${Math.random().toString(36).slice(2, 8)}`;
    while (taken.has(id)) id = `my-${Math.random().toString(36).slice(2, 8)}`;
    taken.add(id);
    const options = (Array.isArray(t.options) ? t.options : []).filter((o: any) => o && typeof o.id === 'string' && /^[\w-]{1,40}$/.test(o.id))
      .map((o: any) => ({ id: o.id, label: String(o.label ?? o.id).slice(0, 60), kind: ['text', 'number', 'toggle'].includes(o.kind) ? o.kind : 'text', default: o.default === undefined ? undefined : String(o.default).slice(0, 2000) }));
    return {
      id, name: t.name.slice(0, 80), description: String(t.description ?? '').slice(0, 300),
      inputLanguage: langs.test(t.inputLanguage) ? t.inputLanguage : 'plaintext',
      outputLanguage: langs.test(t.outputLanguage) ? t.outputLanguage : 'plaintext',
      options, code: t.code,
    } satisfies UserToolDef;
  });
}
