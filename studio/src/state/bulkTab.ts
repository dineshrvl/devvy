/**
 * Opening a tool in Bulk (core/bulk.ts): from Home's "Do it in bulk", from search, and from VS Code's
 * "Run a Tool in Bulk…" (platform/hostApp.ts). Bulk is a per-tab setting saved with the tab's values.
 */
import { bulkKey, canBulk } from '~/core/bulk';
import { findEntry } from '~/core/registry';
import type { Mode } from '~/core/types';
import { isToolView, request } from '~/platform/host';
import { useStore } from './store';

/** The mode to run in bulk for a slug: the mode itself, else the tab's mode when it can, else the screen's first that can. */
export function bulkModeOf(slug: string, current?: string): Mode | undefined {
  const e = findEntry(slug);
  if (!e) return undefined;
  if (e.mode) return canBulk(e.mode) ? e.mode : undefined;
  const modes = e.tool.modes ?? [];
  return modes.find((m) => m.id === current && canBulk(m)) ?? modes.find(canBulk);
}

/** Turn Bulk on in a tab, on the slug's mode. */
export function setBulkOn(tabId: string, slug: string): boolean {
  const st = useStore.getState();
  const tab = st.tabs.find((t) => t.id === tabId);
  const mode = bulkModeOf(slug, tab?.modeId);
  if (!tab || !mode) return false;
  if (tab.modeId !== mode.id) st.setMode(tabId, mode.id);
  st.patchValues(tabId, bulkKey(mode.id), { opt: { on: true } });
  return true;
}

/** Open a tool (or one of its modes) in Bulk. In a VS Code tool tab another tool opens in a tab of its own, in Bulk. */
export function openBulk(slug: string, opts?: { newTab?: boolean }) {
  const e = findEntry(slug);
  if (!e) return;
  const st = useStore.getState();
  if (isToolView() && st.tabs[0]?.toolId !== e.tool.id) { void request('openTool', { slug, bulk: true }).catch(() => undefined); return; }
  st.openEntry(slug, opts);
  const tabId = useStore.getState().activeTabId;
  if (tabId) setBulkOn(tabId, slug);
}
