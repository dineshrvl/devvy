/** Tool step: any workbench mode from the registry, run through the same runner as the workbench. */
import type { Mode, OptionSpec } from '~/core/types';
import { runMode, withDefaults } from '~/core/runner';
import type { PortSpec } from '../model';
import { coerce, outputPorts, type WfFile } from '../values';
import type { SettingSpec, StepKind } from './types';

function optionSetting(o: OptionSpec, mode: Mode, preset?: Record<string, any>): SettingSpec {
  const base = { id: o.id, label: o.label, help: o.help, default: preset?.[o.id] ?? o.default, showIf: o.showIf ? (opt: Record<string, any>) => o.showIf!(withDefaults(mode, opt)) : undefined };
  switch (o.kind) {
    case 'select': return { ...base, kind: 'select', choices: o.choices };
    case 'toggle': return { ...base, kind: 'toggle', default: o.default ?? false };
    case 'number': case 'range': return { ...base, kind: 'number' };
    case 'text': return { ...base, kind: o.multiline ? 'textarea' : 'text', placeholder: o.placeholder };
    default: return { ...base, kind: 'text' };
  }
}

/** Convert an option value given as text (from a template) to the kind the mode expects. */
function optionValue(o: OptionSpec, v: unknown): unknown {
  if (v === undefined || v === '') return undefined;
  if ((o.kind === 'number' || o.kind === 'range') && typeof v !== 'number') { const n = Number(v); return Number.isNaN(n) ? undefined : n; }
  if (o.kind === 'toggle' && typeof v !== 'boolean') return ['true', '1', 'yes', 'on'].includes(String(v).toLowerCase());
  if (o.kind === 'text' || o.kind === 'select' || o.kind === 'color' || o.kind === 'date') return typeof v === 'string' ? v : JSON.stringify(v);
  return v;
}

export const toolStep: StepKind = {
  kind: 'tool', label: 'Tool', group: 'tool', icon: 'Wrench',
  description: 'Runs one of the app\'s tools. Its inputs become input ports and its options become settings.',
  settings: (step, cat) => {
    const hit = cat.mode(step.settings.tool);
    const m = hit?.mode;
    return m ? (m.options ?? []).map((o) => optionSetting(o, m, hit.opt)).map((s) => ({ ...s, id: `opt.${s.id}` })) : [];
  },
  ports(step, cat) {
    const m = cat.mode(step.settings.tool)?.mode;
    const inputs: PortSpec[] = (m?.inputs ?? []).map((i) => ({
      id: i.id, label: i.label ?? (i.kind === 'file' ? (i.multiple ? 'Files' : 'File') : 'Input'), type: i.kind === 'file' ? 'files' : 'text',
      hint: i.kind === 'file' ? i.hint ?? i.accept : i.language,
    }));
    const learned = step.learned ?? [];
    const out: PortSpec = { id: 'output', label: 'Output', type: learned.find((p) => p.id === 'output')?.type ?? 'any', primary: true };
    return { inputs, outputs: [out, ...learned.filter((p) => p.id !== 'output')] };
  },
  validate(step, cat) {
    const hit = cat.mode(step.settings.tool);
    if (!hit) return [`The tool "${step.settings.tool ?? ''}" is not available in this app.`];
    const off = cat.blocked?.(hit.tool.id);
    if (off) return [`${hit.tool.name}: ${off}`];
    if (hit.tool.view && !hit.tool.modes?.length) return [`"${hit.tool.name}" is an interactive screen and cannot run as a step.`];
    return [];
  },
  async run(ctx) {
    const hit = ctx.host.catalog.mode(ctx.step.settings.tool);
    if (!hit) throw new Error(`The tool "${ctx.step.settings.tool}" is not available.`);
    const off = ctx.host.catalog.blocked?.(hit.tool.id);
    if (off) throw new Error(`${hit.tool.name}: ${off}`);
    const { mode } = hit;
    const input: Record<string, string> = {};
    const files: Record<string, File[]> = {};
    for (const spec of mode.inputs ?? []) {
      const v = ctx.inputs[spec.id];
      if (v === undefined) continue;
      if (spec.kind === 'code') input[spec.id] = (await coerce(v, 'text', spec.label ?? 'input')) as string;
      else {
        const list = (await coerce(v, 'files', spec.label ?? 'file')) as WfFile[];
        files[spec.id] = list.map((f) => new File([f.blob], f.name, { type: f.type }));
      }
    }
    // An old id of a folded mode brings the options it stands for; the step's own settings go over them.
    const opt: Record<string, unknown> = { ...(hit.opt ?? {}) };
    const raw = (ctx.settings.opt ?? {}) as Record<string, unknown>;
    // A step saved on a folded mode keeps its option values under that mode's old ids.
    const given = hit.rename ? hit.rename(raw) : raw;
    for (const o of mode.options ?? []) { const v = optionValue(o, given[o.id]); if (v !== undefined) opt[o.id] = v; }
    const r = await runMode(mode, { input, opt, files }, [], ctx.host.api, ctx.signal);
    if (r.missing.length) ctx.log(`Unfilled {{${r.missing.join('}}, {{')}}} left as written.`);
    if (r.error) throw new Error(r.error);
    if (!r.output) {
      if (ctx.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      throw new Error(r.idle || 'The tool had nothing to work on. Connect or fill its input.');
    }
    const { values, ports } = outputPorts(r.output);
    ctx.learn(ports.map((p, i) => ({ ...p, primary: i === 0 })));
    return values;
  },
};
