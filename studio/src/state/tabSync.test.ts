import { beforeEach, describe, expect, it } from 'vitest';
import { STORE_NAME, takeFromOtherTab, useStore } from './store';

const saved = () => JSON.parse(localStorage.getItem(STORE_NAME) ?? '{}');
const asSavedBy = (change: (state: Record<string, unknown>) => void) => {
  const state = JSON.parse(JSON.stringify(useStore.persist.getOptions().partialize!(useStore.getState()))) as Record<string, unknown>;
  change(state);
  return JSON.stringify({ state, version: useStore.persist.getOptions().version });
};
const settle = () => new Promise((r) => setTimeout(r, 20));
const tool = { id: 'u1', name: 'Licence Bundle Inspector', kind: 'script' };

describe('two browser tabs of the app', () => {
  beforeEach(() => { useStore.setState({ userTools: [], favorites: [], pane: 'tools', tabs: [], activeTabId: null }); });

  it('takes a tool installed in another tab, so saving here does not remove it', async () => {
    expect(takeFromOtherTab(asSavedBy((s) => { s.userTools = [tool]; }))).toBe(true);
    await settle();
    expect(useStore.getState().userTools.map((t) => t.name)).toEqual(['Licence Bundle Inspector']);
    useStore.setState({ favorites: ['json-format'] }); // any change here saves the whole state
    expect(saved().state.userTools).toHaveLength(1);
  });

  it('keeps this tab\'s own open tabs and side pane', async () => {
    useStore.setState({ pane: 'variables' });
    const mineTabs = useStore.getState().tabs;
    takeFromOtherTab(asSavedBy((s) => { s.userTools = [tool]; s.pane = 'my-tools'; s.tabs = [{ id: 'x', toolId: 'jwt', values: { input: {}, options: {} } }]; s.activeTabId = 'x'; }));
    await settle();
    expect(useStore.getState().pane).toBe('variables');
    expect(useStore.getState().tabs).toEqual(mineTabs);
    expect(useStore.getState().userTools).toHaveLength(1);
  });

  it('does nothing when the other tab saved nothing new, or something unreadable', () => {
    expect(takeFromOtherTab(asSavedBy(() => {}))).toBe(false);
    expect(takeFromOtherTab(asSavedBy((s) => { s.pane = 'recent'; s.tabs = [{ id: 'y' }]; }))).toBe(false);
    expect(takeFromOtherTab('not json')).toBe(false);
    expect(takeFromOtherTab(null)).toBe(false);
  });

  it('does not take the same save twice (no back and forth between tabs), in whatever order it was written', async () => {
    const other = asSavedBy((s) => { s.favorites = ['jwt']; });
    expect(takeFromOtherTab(other)).toBe(true);
    await settle();
    expect(takeFromOtherTab(other)).toBe(false);
    const reordered = JSON.parse(other); reordered.state = Object.fromEntries(Object.entries(reordered.state).reverse());
    expect(takeFromOtherTab(JSON.stringify(reordered))).toBe(false);
  });

  it('takes a change again after it was undone here', async () => {
    const withTool = asSavedBy((s) => { s.userTools = [tool]; });
    expect(takeFromOtherTab(withTool)).toBe(true);
    await settle();
    useStore.setState({ userTools: [] });
    expect(takeFromOtherTab(withTool)).toBe(true);
  });
});
