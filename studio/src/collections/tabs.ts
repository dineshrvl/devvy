/**
 * What a tab saves to a collection, and the tab a saved item opens as.
 *
 * Two kinds of tool tab can be saved:
 * - Tools carried over from Devvy v1 (tools/devvy/_ids.ts): their screen's own state (legacy/tabState),
 *   saved under the v1 tool id, so items saved by v1 open here and the other way round.
 * - Every tool built on the standard workbench (a tool with modes and no screen of its own): the mode
 *   and the values typed into its inputs and options, the state the tab itself keeps (state/store.ts
 *   `Tab.values`). Secret option values (keys, passwords, tokens) are left out, as everywhere else they
 *   leave the tab; files chosen in the tab are kept in memory only and are not saved either.
 *
 * - Tools with a screen of their own that publish their state (`Tool.savesState`, state/screenState.ts):
 *   what the screen published, without its secrets.
 *
 * Other tools with a screen of their own (`Tool.view`) keep their state inside that screen's components,
 * out of reach of the shell. Their tabs save as a shortcut (`devvy.shortcut`): the saved item opens the
 * tool again, without its contents (`savesContents` is false; the save dialog says so). Once such a
 * tool sets `savesState`, its tabs save their state as above, and its shortcuts still open it.
 *
 * Used by the Collections pane and, in VS Code, by the page answering the extension (platform/hostApp.ts).
 */
import { getTool, findEntry } from '~/core/registry';
import { movedTab, secretOptionIds, stateKey, type ModeValues, type Tab } from '~/state/store';
import { currentLegacyTab, type LegacyTab } from '~/legacy/tabState';
import { savableLegacyId, screenForSavedTool } from '~/tools/devvy/_ids';
import { currentScreenState, type ScreenState } from '~/state/screenState';
import type { Tool } from '~/core/types';
import type { SavedItem } from './store';

/** The `tool_data` of a workbench tab. */
export interface WorkbenchTabData { format: 'devvy.tab'; version: 1; modeId?: string; values: Record<string, ModeValues> }
export const TAB_FORMAT = 'devvy.tab';
/** The `tool_data` of a tab of a screen that publishes its state. */
export interface ScreenTabData { format: 'devvy.screen'; version: 1; state: ScreenState }
export const SCREEN_FORMAT = 'devvy.screen';
/** The `tool_data` of a shortcut: a tab of a screen that keeps its state to itself. It opens the tool as it starts. */
export interface ShortcutTabData { format: 'devvy.shortcut'; version: 1 }
export const SHORTCUT_FORMAT = 'devvy.shortcut';

/** The screen a saved tool id opens now: itself, or the screen it was merged into (its id is an alias or mode there). */
const currentTool = (id: string): Tool | undefined => getTool(id) ?? findEntry(id)?.tool;

/** A tool whose tabs save the workbench's mode and values, or its screen's published state. */
const savableTool = (tool: Tool) => (tool.view ? tool.savesState === true : !!tool.modes?.length);
/** A tool a saved item can open: one whose tabs save their state, or a screen of its own (opened as a shortcut). */
const openableTool = (tool: Tool) => !!tool.view || savableTool(tool);

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Why a tab of this tool cannot be saved to a collection; undefined when it can. */
export function saveBlock(toolId: string): string | undefined {
  if (savableLegacyId(toolId)) return undefined;
  const tool = getTool(toolId);
  if (!tool) return 'This tab\'s tool is not available.';
  if (screenForSavedTool(toolId)) return `${tool.name} has nothing to save to a collection.`;
  if (!openableTool(tool)) return `${tool.name} cannot be saved to a collection.`;
  return undefined;
}

/**
 * Whether saving a tab of this tool keeps what is in it. False for a screen that keeps its state to
 * itself: its tab saves as a shortcut that opens the tool again (see `shortcutNote`).
 */
export function savesContents(toolId: string): boolean {
  if (savableLegacyId(toolId)) return true;
  const tool = getTool(toolId);
  return !!tool && savableTool(tool);
}

/** What the save dialog says about a tab that saves as a shortcut; undefined when the tab saves its contents (or cannot be saved). */
export function shortcutNote(toolId: string): string | undefined {
  if (saveBlock(toolId) || savesContents(toolId)) return undefined;
  const name = getTool(toolId)?.name ?? toolId;
  return `This saves a shortcut to ${name}; its current contents are not kept.`;
}

/** The values with secret option values left out. */
function withoutSecretOptions(values: Record<string, ModeValues>): Record<string, ModeValues> {
  const out: Record<string, ModeValues> = {};
  for (const [modeId, v] of Object.entries(values ?? {})) {
    const secret = secretOptionIds(modeId);
    out[modeId] = { input: { ...(v?.input ?? {}) }, opt: Object.fromEntries(Object.entries(v?.opt ?? {}).filter(([k]) => !secret.has(k))) };
  }
  return structuredClone(out);
}

/** What saving this tab stores: the tool id and its state. Undefined when it cannot be saved (see `saveBlock`). */
export function tabSaveData(tab: Tab): { tool_id: string; tool_data: Record<string, unknown> } | undefined {
  const legacy = savableLegacyId(tab.toolId);
  if (legacy) return { tool_id: legacy, tool_data: currentLegacyTab(stateKey(tab))?.data ?? {} };
  if (saveBlock(tab.toolId)) return undefined;
  if (!savesContents(tab.toolId)) {
    const data: ShortcutTabData = { format: SHORTCUT_FORMAT, version: 1 };
    return { tool_id: tab.toolId, tool_data: data as unknown as Record<string, unknown> };
  }
  if (getTool(tab.toolId)?.view) {
    const data: ScreenTabData = { format: SCREEN_FORMAT, version: 1, state: currentScreenState(stateKey(tab)) ?? {} };
    return { tool_id: tab.toolId, tool_data: data as unknown as Record<string, unknown> };
  }
  const data: WorkbenchTabData = { format: TAB_FORMAT, version: 1, modeId: tab.modeId, values: withoutSecretOptions(tab.values) };
  return { tool_id: tab.toolId, tool_data: data as unknown as Record<string, unknown> };
}

/** The screen a saved item opens in, if this version has it. */
export function screenForItem(toolId: string): string | undefined {
  const legacy = screenForSavedTool(toolId);
  if (legacy) return legacy;
  const tool = currentTool(toolId);
  return tool && openableTool(tool) ? tool.id : undefined;
}

/** Saved items opened in (or saved from) workbench and screen tabs this session, by tab (v1 tabs keep theirs in their state). */
const savedFrom = new Map<string, string>();
export function savedItemOf(tabId: string): string | undefined {
  return currentLegacyTab(tabId)?.savedItemId ?? savedFrom.get(tabId);
}
export function markSaved(tabId: string, itemId: string): void { savedFrom.set(tabId, itemId); }

/**
 * The tab a saved item opens as, under `tabId`, with the v1 screen's state when it is one, or the state
 * a screen of its own starts from (to seed with state/screenState `seedScreenState`). Undefined when
 * this version cannot open it.
 */
export function tabFromItem(item: Pick<SavedItem, 'id' | 'name' | 'tool_id' | 'tool_data' | 'collection_id' | 'folder_id'>, tabId: string): { tab: Tab; legacy: LegacyTab | null; screen?: ScreenState } | undefined {
  const legacyScreen = screenForSavedTool(item.tool_id);
  const data = isObj(item.tool_data) ? item.tool_data : {};
  if (legacyScreen) {
    const entry = findEntry(legacyScreen);
    if (!entry) return undefined;
    return {
      tab: { id: tabId, toolId: entry.tool.id, modeId: entry.mode?.id ?? entry.tool.modes?.[0]?.id, entry: legacyScreen, title: item.name, values: {} },
      legacy: {
        tabId, id: item.tool_id, name: entry.tool.name, customName: item.name, data,
        savedItemId: item.id, collectionId: item.collection_id, folderId: item.folder_id,
      },
    };
  }
  const tool = currentTool(item.tool_id);
  if (!tool || !openableTool(tool)) return undefined;
  if (tool.view) {
    // A shortcut, or a screen that does not take saved state (any more): the tool opens as it starts.
    const screen = tool.savesState && data.format === SCREEN_FORMAT && isObj(data.state) ? structuredClone(data.state) : undefined;
    savedFrom.set(tabId, item.id);
    return { tab: { id: tabId, toolId: tool.id, modeId: tool.modes?.[0]?.id, entry: tool.id, title: item.name, values: {} }, legacy: null, ...(screen ? { screen } : {}) };
  }
  // A mode that was folded into another one (core/legacyIds.ts) is resolved by movedTab below.
  const modeId = typeof data.modeId === 'string' && data.modeId ? data.modeId : tool.modes![0].id;
  const values: Record<string, ModeValues> = {};
  if (data.format === TAB_FORMAT && isObj(data.values)) {
    for (const [k, v] of Object.entries(data.values)) {
      if (!isObj(v)) continue;
      const input = Object.fromEntries(Object.entries(isObj(v.input) ? v.input : {}).filter(([, x]) => typeof x === 'string')) as Record<string, string>;
      values[k] = { input, opt: isObj(v.opt) ? structuredClone(v.opt) : {} };
    }
  }
  savedFrom.set(tabId, item.id);
  const tab = movedTab({ id: tabId, toolId: tool.id === item.tool_id ? tool.id : item.tool_id, modeId, entry: modeId, title: item.name, values });
  return { tab: { ...tab, toolId: tool.id }, legacy: null };
}
