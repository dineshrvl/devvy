/**
 * What the app does when the editor extension asks: open a tool (optionally with a file or text),
 * run a tool and return its result, and follow the editor theme. See platform/host.ts.
 */
import { useStore } from '~/state/store';
import { findEntry } from '~/core/registry';
import { runMode, withDefaults } from '~/core/runner';
import { toPlain } from '~/core/plain';
import { api } from './api';
import { isDocumentView, setLaunchFile, startHost, type OpenMessage, type RunMessage } from './host';

function open(msg: OpenMessage) {
  const st = useStore.getState();
  const entry = findEntry(msg.slug);
  if (!entry) { console.warn(`[devvy] no tool called ${msg.slug}`); return; }
  if (isDocumentView()) {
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
  startHost({
    open,
    run,
    theme: (theme) => { const st = useStore.getState(); if (st.theme !== theme) st.pickTheme(theme === 'light' ? st.lightTheme : st.darkTheme); },
  });
}
