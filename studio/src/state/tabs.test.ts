/** Closing tabs in the store: one, the others, to the left or right of one, all; and the active tab afterwards. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useStore, type Tab } from './store';

const tab = (id: string): Tab => ({ id, toolId: 'jwt', values: {} });
const open = () => useStore.getState().tabs.map((t) => t.id).join('');
const active = () => useStore.getState().activeTabId;

beforeEach(() => { useStore.setState({ tabs: ['a', 'b', 'c', 'd', 'e'].map(tab), activeTabId: 'd', fullscreen: false }); });
afterEach(() => { localStorage.clear(); });

describe('closing tabs', () => {
  it('closes to the right of a tab, relative to that tab', () => {
    useStore.getState().closeTabs('b', 'right');
    expect(open()).toBe('ab');
    expect(active()).toBe('b');
  });

  it('closes to the left of a tab and keeps an active tab that stays', () => {
    useStore.getState().closeTabs('c', 'left');
    expect(open()).toBe('cde');
    expect(active()).toBe('d');
  });

  it('keeps the active tab when it is on the other side', () => {
    useStore.getState().closeTabs('e', 'left');
    expect(open()).toBe('e');
    expect(active()).toBe('e');
    useStore.setState({ tabs: ['a', 'b', 'c'].map(tab), activeTabId: 'a' });
    useStore.getState().closeTabs('b', 'right');
    expect(open()).toBe('ab');
    expect(active()).toBe('a');
  });

  it('does nothing at the edge or for a tab that is not open', () => {
    useStore.getState().closeTabs('a', 'left');
    useStore.getState().closeTabs('e', 'right');
    useStore.getState().closeTabs('zz', 'right');
    useStore.getState().closeTabs('zz', 'others');
    useStore.getState().closeOthers('zz');
    expect(open()).toBe('abcde');
    expect(active()).toBe('d');
  });

  it('closes the others and all', () => {
    useStore.getState().closeTabs('b', 'others');
    expect(open()).toBe('b');
    expect(active()).toBe('b');
    useStore.setState({ tabs: ['a', 'b'].map(tab), activeTabId: 'a' });
    useStore.getState().closeAll();
    expect(open()).toBe('');
    expect(active()).toBeNull();
  });

  it('reads the tabs as they are now, not as they were when a menu was drawn', () => {
    const { closeTabs } = useStore.getState();
    // A tab opened after the menu's function was taken, and made active.
    const added = 'f';
    useStore.setState({ tabs: [...useStore.getState().tabs, tab(added)], activeTabId: added });
    closeTabs('c', 'left');
    expect(open()).toBe(`cde${added}`);
    expect(active()).toBe(added);
  });

  it('leaves full screen when the last tab closes, whichever way', () => {
    useStore.setState({ fullscreen: true });
    useStore.getState().closeAll();
    expect(useStore.getState().fullscreen).toBe(false);
    useStore.setState({ tabs: [tab('a')], activeTabId: 'a', fullscreen: true });
    useStore.getState().closeTab('a');
    expect(useStore.getState().fullscreen).toBe(false);
    useStore.setState({ tabs: ['a', 'b'].map(tab), activeTabId: 'a', fullscreen: true });
    useStore.getState().closeTabs('a', 'right');
    expect(useStore.getState().fullscreen).toBe(true);
  });

  it('Close (and Alt+W on the active tab) activates the next tab, or the previous at the end', () => {
    useStore.getState().closeTab('d');
    expect(active()).toBe('e');
    useStore.getState().closeTab('e');
    expect(active()).toBe('c');
    useStore.getState().closeTab('a');
    expect(open()).toBe('bc');
    expect(active()).toBe('c');
  });
});
