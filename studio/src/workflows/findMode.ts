/**
 * Look up a mode by id the way the workbench does: a mode id, a screen id (a single-mode screen
 * shares its id) or an alias. Shared by the app's host, the Node runner and the headless API.
 */
import { findEntry } from '~/core/registry';
import type { Mode, Tool } from '~/core/types';

export function findMode(id: string): { mode: Mode; tool: Tool } | undefined {
  if (!id) return undefined;
  const e = findEntry(id);
  if (!e) return undefined;
  const mode = e.mode ?? e.tool.modes?.find((m) => m.id === id) ?? (e.tool.modes?.length === 1 ? e.tool.modes[0] : undefined);
  return mode ? { mode, tool: e.tool } : undefined;
}
