/**
 * Look up a mode by id the way the workbench does: a mode id, a screen id (a single-mode screen
 * shares its id) or an alias. Shared by the app's host, the Node runner and the headless API.
 */
import { findEntry, renameOld } from '~/core/registry';
import type { Mode, OptValues, Tool } from '~/core/types';

/**
 * `opt`: option values the id stands for, when it is the old id of a mode folded into another one
 * (core/legacyIds.ts): `camel-case` is All cases set to camelCase. Callers put the step's own values over them.
 */
export function findMode(id: string): { mode: Mode; tool: Tool; opt?: OptValues; rename?: (o: OptValues) => OptValues } | undefined {
  if (!id) return undefined;
  const e = findEntry(id);
  if (!e) return undefined;
  const mode = e.mode ?? e.tool.modes?.find((m) => m.id === id) ?? (e.tool.modes?.length === 1 ? e.tool.modes[0] : undefined);
  return mode ? { mode, tool: e.tool, ...(e.opt ? { opt: e.opt } : {}), ...(e.prefix ? { rename: (o: OptValues) => renameOld(o, e) } : {}) } : undefined;
}
