/**
 * Several modes folded into one: a select option picks the part, and each part keeps its own options,
 * shown only when it is picked, with ids prefixed by the part's key (`blur_radius`), so parts can share
 * names such as "amount" with different defaults. Each old mode id stays as an alias that opens the
 * folded mode with the part picked (core/legacyIds.ts), and values saved under the old ids are read
 * under the prefix (ToolAlias.prefix).
 */
import type { Mode, OptionSpec, OptValues, ToolAlias } from '~/core/types';

export interface FoldPart {
  /** Value of the selector, and the prefix of the part's options. */
  key: string;
  label: string;
  options?: OptionSpec[];
  /** The mode this part used to be: its id and name stay as an alias. */
  old?: { id: string; name: string; keywords?: string[]; opt?: OptValues };
}

export const partPrefix = (key: string) => `${key}_`;

/** The part's options, prefixed and shown only while `selector` is set to it. */
export function partOptions(selector: string, parts: FoldPart[], when: (opt: OptValues, key: string) => boolean = (opt, key) => opt[selector] === key): OptionSpec[] {
  return parts.flatMap((p) => (p.options ?? []).map((o): OptionSpec => ({
    ...o, id: partPrefix(p.key) + o.id,
    showIf: (opt: OptValues) => when(opt, p.key) && (!o.showIf || o.showIf(partOpt(opt, p.key))),
  })));
}

/** The option values of one part under their own ids (the prefix taken off). */
export function partOpt(opt: OptValues, key: string): OptValues {
  const pre = partPrefix(key);
  const out: OptValues = {};
  for (const [k, v] of Object.entries(opt)) if (k.startsWith(pre)) out[k.slice(pre.length)] = v;
  return out;
}

/** An alias per part that used to be a mode of its own. */
export function partAliases(modeId: string, selector: string, parts: FoldPart[], extra: OptValues = {}): ToolAlias[] {
  return parts.filter((p) => p.old).map((p) => ({
    id: p.old!.id, name: p.old!.name, keywords: p.old!.keywords, mode: modeId,
    opt: { ...extra, [selector]: p.key, ...(p.old!.opt ?? {}) }, ...(p.options?.length ? { prefix: partPrefix(p.key) } : {}),
  }));
}

/** One mode that used to stand alone, now picked by the merged mode's selector. */
export interface MergePart { key: string; label: string; mode: Mode; preset?: OptValues; name?: string; keywords?: string[] }

/**
 * Whole modes merged into one screen: a select picks the part, options are shared by id (the first
 * part's spec wins) and shown only for the parts that have them, and the run goes to the picked part.
 * The merged mode keeps the first part's id; every other part's id becomes an alias with the part picked
 * and its own defaults (`preset`).
 */
export function mergeModes(selector: { id: string; label: string; help?: string }, parts: MergePart[], over: Partial<Mode> = {}): { mode: Mode; aliases: ToolAlias[] } {
  const first = parts[0].mode;
  const byId = new Map<string, { spec: OptionSpec; keys: string[] }>();
  for (const p of parts) for (const o of p.mode.options ?? []) {
    const hit = byId.get(o.id);
    if (hit) hit.keys.push(p.key); else byId.set(o.id, { spec: o, keys: [p.key] });
  }
  const pick = (opt: OptValues) => String(opt[selector.id] ?? parts[0].key);
  const options: OptionSpec[] = [{ id: selector.id, label: selector.label, kind: 'select', default: parts[0].key, help: selector.help,
    choices: parts.map((p) => ({ value: p.key, label: p.label })) } as OptionSpec];
  for (const { spec, keys } of byId.values()) {
    if (keys.length === parts.length) { options.push(spec); continue; }
    const own = spec.showIf;
    options.push({ ...spec, showIf: (opt: OptValues) => keys.includes(pick(opt)) && (!own || own(opt)) } as OptionSpec);
  }
  const part = (opt: OptValues) => parts.find((p) => p.key === pick(opt)) ?? parts[0];
  const notes = parts.slice(1).flatMap((p) => (p.mode.help?.notes ?? []).map((n) => `${p.label}: ${n}`));
  const mode: Mode = {
    ...first,
    keywords: [...new Set(parts.flatMap((p) => [...(p.mode.keywords ?? []), p.mode.name.toLowerCase(), ...(p.keywords ?? [])]))],
    help: first.help && { ...first.help, notes: [...(first.help.notes ?? []), ...notes] },
    options,
    run: (ctx) => part(ctx.opt).mode.run(ctx),
    ...over,
  };
  const aliases: ToolAlias[] = parts.slice(1).map((p) => ({
    id: p.mode.id, name: p.name ?? p.mode.name, keywords: p.mode.keywords, mode: first.id, opt: { [selector.id]: p.key, ...(p.preset ?? {}) },
  }));
  return { mode, aliases };
}

/** Replaces the modes with the given ids by one merged mode, at the place of the first. */
export function withMerged(modes: Mode[], selector: { id: string; label: string; help?: string }, parts: { id: string; key: string; label: string; preset?: OptValues; name?: string; keywords?: string[] }[], over: Partial<Mode> = {}): { modes: Mode[]; aliases: ToolAlias[] } {
  const found = parts.map((p) => { const mode = modes.find((m) => m.id === p.id); if (!mode) throw new Error(`No mode ${p.id}`); return { ...p, mode }; });
  const { mode, aliases } = mergeModes(selector, found, over);
  const drop = new Set(parts.slice(1).map((p) => p.id));
  return { modes: modes.filter((m) => !drop.has(m.id)).map((m) => (m.id === mode.id ? mode : m)), aliases };
}
