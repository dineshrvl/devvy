/**
 * What the app does when the editor extension asks: open a tool (optionally with a file or text),
 * run a tool and return its result, and follow the editor theme. See platform/host.ts.
 */
import { applySharedState, entryRouter, sharedStateWrites, useStore } from '~/state/store';
import { findEntry } from '~/core/registry';
import { runMode, withDefaults } from '~/core/runner';
import { toPlain } from '~/core/plain';
import { api } from './api';
import { hostTool, inHost, isDocumentView, isToolView, post, request, setLaunchFile, startHost, type OpenMessage, type RunMessage } from './host';

/** The page a tool tab shows instead of a tool ('@settings', '@variables'), if any. */
export function hostPage(): 'settings' | 'variables' | undefined {
  const t = hostTool();
  return t === '@settings' ? 'settings' : t === '@variables' ? 'variables' : undefined;
}

/** The screen this tool tab is for. */
function ownToolId(): string | undefined {
  const t = hostTool();
  return t && !hostPage() ? findEntry(t)?.tool.id : undefined;
}

/**
 * A tool tab (one tool in its own editor tab): keep exactly one tab, for its tool, restoring the one
 * it had; and send any other tool the app opens (a link from one tool to another) to the editor,
 * which opens it in a tab of its own. Call before the app renders. Does nothing elsewhere.
 */
export function initToolView() {
  if (!isToolView()) return;
  const own = ownToolId();
  const st = useStore.getState();
  const mine = own ? st.tabs.filter((t) => t.toolId === own).slice(0, 1) : [];
  useStore.setState({ tabs: mine, activeTabId: mine[0]?.id ?? null, fullscreen: false, paletteOpen: false });
  if (own && !mine.length) st.openEntry(hostTool()!, { newTab: true });
  entryRouter.route = (slug, toolId) => {
    if (toolId === ownToolId()) return false;
    void request('openTool', { slug }).catch(() => undefined);
    return true;
  };
}

function open(msg: OpenMessage) {
  const st = useStore.getState();
  const entry = findEntry(msg.slug);
  if (!entry) { console.warn(`[devvy] no tool called ${msg.slug}`); return; }
  if (isToolView()) {
    // This tab's tool, perhaps another of its modes: switch to it in the one tab (another tool is
    // routed back to the editor by entryRouter).
    st.openEntry(msg.slug);
  } else if (isDocumentView()) {
    // One document per editor tab: no other tabs, no app chrome.
    useStore.setState({ tabs: [], activeTabId: null });
    st.openEntry(msg.slug, { newTab: true });
    useStore.setState({ fullscreen: true });
  } else {
    st.openEntry(msg.slug, { newTab: !!msg.file });
  }
  const tabId = useStore.getState().activeTabId;
  if (!tabId) return;
  if (msg.file) setLaunchFile(tabId, msg.file);
  if (msg.input !== undefined) {
    const tab = useStore.getState().tabs.find((t) => t.id === tabId);
    const mode = entry.tool.modes?.find((m) => m.id === (tab?.modeId ?? entry.mode?.id));
    const first = mode?.inputs?.find((i) => i.kind === 'code');
    if (mode && first) useStore.getState().patchValues(tabId, mode.id, { input: { [first.id]: msg.input } });
  }
}

async function run(msg: RunMessage) {
  const entry = findEntry(msg.slug);
  const mode = entry?.mode ?? entry?.tool.modes?.find((m) => m.id === msg.slug) ?? (entry?.tool.modes?.length === 1 ? entry.tool.modes[0] : undefined);
  if (!mode) throw new Error(`No tool called "${msg.slug}".`);
  const first = mode.inputs?.find((i) => i.kind === 'code');
  if (!first) throw new Error(`${mode.name} does not take text.`);
  const r = await runMode(mode, { input: { [first.id]: msg.text }, opt: { ...withDefaults(mode), ...(msg.opt ?? {}) }, files: {} }, [], api, new AbortController().signal);
  if (r.error) throw new Error(r.error);
  if (!r.output) return { idle: r.idle || 'Nothing to do with this input.' };
  return { output: await toPlain(r.output), ms: r.ms };
}

export function connectHost() {
  // Changes to what every window shares go to the other editor tabs, through the extension.
  if (inHost()) sharedStateWrites.send = (name, value) => { try { post({ type: 'shared', name, value }); } catch { /* not in an editor */ } };
  startHost({
    open,
    run,
    shared: (name, value) => { void applySharedState(name, value); },
    theme: (theme) => { const st = useStore.getState(); if (st.theme !== theme) st.pickTheme(theme === 'light' ? st.lightTheme : st.darkTheme); },
  });
}
