/**
 * An onboarded tool (devvy-tool.json version 2) as a normal screen. Kept small: it is part of
 * start-up (every saved tool is registered), so the validator, the runner and the web app frame are
 * loaded only when the tool is used.
 */
import { Idle, type Category, type InputSpec, type OptionSpec, type Tool } from '~/core/types';
import type { UserToolDef } from '~/state/store';
import type { ManifestOption } from './manifest.mjs';

const runner = () => import('./run');
const webAppView = () => import('./PackageWebAppView');

export function optionSpec(o: ManifestOption): OptionSpec {
  const base = { id: o.id, label: o.label, ...(o.help ? { help: o.help } : {}) };
  switch (o.kind) {
    case 'toggle': return { ...base, kind: 'toggle', default: o.default === true || o.default === 'true' };
    case 'number': return { ...base, kind: 'number', default: o.default === undefined ? undefined : Number(o.default), min: o.min, max: o.max, step: o.step, unit: o.unit };
    case 'range': return { ...base, kind: 'range', default: o.default === undefined ? undefined : Number(o.default), min: o.min ?? 0, max: o.max ?? 100, step: o.step, unit: o.unit };
    case 'select': return { ...base, kind: 'select', default: o.default === undefined ? undefined : String(o.default), choices: (o.choices ?? []).map((c) => ({ value: c.value, label: c.label ?? c.value })) };
    case 'color': return { ...base, kind: 'color', default: o.default === undefined ? undefined : String(o.default) };
    case 'date': return { ...base, kind: 'date', default: o.default === undefined ? undefined : String(o.default) };
    default: return { ...base, kind: 'text', default: o.default === undefined ? '' : String(o.default), placeholder: o.placeholder, multiline: o.multiline, secret: o.secret };
  }
}

/** Whether the tool needs the local engine (a command, a container, a service it starts or one on this computer). Same rule as run.ts runsWhere. */
export function engineOnly(def: Pick<UserToolDef, 'pkg'>): boolean {
  const b = def.pkg!.manifest.backend;
  if (b.type === 'none') return false;
  return !(b.type === 'http' && !b.start && b.url && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(b.url));
}

export function packageToTool(def: UserToolDef, builtInView?: (id: string) => Tool['view'] | undefined): Tool {
  const m = def.pkg!.manifest;
  const base: Tool = {
    id: def.id, name: m.name, description: m.description, category: m.category as Category, icon: m.icon || 'Package',
    keywords: [...m.keywords, m.id, ...(m.owner?.name ? [m.owner.name] : [])],
    ...(m.access?.roles?.length ? { roles: m.access.roles } : {}),
    ...(engineOnly(def) ? { needsBackend: true } : {}),
  };
  if (m.frontend.type === 'webapp') return { ...base, view: webAppView };
  if (m.frontend.type === 'view' && m.frontend.view) {
    const v = builtInView?.(m.frontend.view);
    if (v) return { ...base, view: v };
  }
  const inputs: InputSpec[] = m.inputs.map((i) => i.kind === 'file'
    ? { id: i.id, kind: 'file', label: i.label, accept: i.accept, multiple: i.multiple, hint: i.hint }
    : { id: i.id, kind: 'code', label: i.label ?? (m.inputs.length > 1 ? i.id : undefined), language: i.kind === 'code' ? i.language : 'plaintext', placeholder: i.placeholder, sample: i.sample });
  const required = m.inputs.filter((i) => i.required !== false && i.kind !== 'file').map((i) => i.id);
  return {
    ...base,
    modes: [{
      id: def.id, name: m.name, inputs, options: m.options.map(optionSpec),
      // Client-side tools run as you type; anything that starts a program or calls a server waits for Run.
      live: m.backend.type === 'none',
      runsOn: engineOnly(def) ? 'backend' : 'client',
      run: async (ctx) => {
        if (required.length && required.every((id) => !ctx.input[id]) && m.inputs.every((i) => i.kind !== 'file' || !ctx.files[i.id]?.length)) throw new Idle();
        return (await runner()).runPackage(def, ctx);
      },
    }],
  };
}
