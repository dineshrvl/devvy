/**
 * The tab bar's right-click menu: Close, Close others, Close tabs to the left / right and Close all act
 * on the tab that was right-clicked (not the active one), in the order the tabs are shown, keep the
 * active tab when it stays open and otherwise make the right-clicked tab active.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as TooltipP from '@radix-ui/react-tooltip';
import { useStore, type Tab } from '~/state/store';
import { TabBar } from './Shell';

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  if (!(Element.prototype as any).scrollIntoView) (Element.prototype as any).scrollIntoView = () => {};
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});

const ids = ['a', 'b', 'c', 'd', 'e'];
const tab = (id: string): Tab => ({ id, toolId: 'jwt', title: id.toUpperCase(), values: {} });

let root: Root, host: HTMLDivElement;
beforeEach(async () => {
  useStore.setState({ tabs: ids.map(tab), activeTabId: 'd', fullscreen: false });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(createElement(TooltipP.Provider, null, createElement(TabBar))); });
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); localStorage.clear(); });

const tabEl = (id: string) => [...document.querySelectorAll('[role="tablist"] > [role="tab"]')].find((t) => t.textContent?.trim() === id.toUpperCase()) as HTMLElement;
const open = () => useStore.getState().tabs.map((t) => t.id).join('');
const menu = async (id: string) => {
  await act(async () => { tabEl(id).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5, button: 2 })); });
  return [...document.querySelectorAll('[role="menuitem"]')] as HTMLElement[];
};
const item = (items: HTMLElement[], label: string) => items.find((i) => i.textContent === label)!;
const choose = async (id: string, label: string) => {
  const it = item(await menu(id), label);
  expect(it, label).toBeTruthy();
  await act(async () => { it.click(); });
};

describe('tab menu', () => {
  it('Close tabs to the right closes only the tabs after the right-clicked one; the active tab becomes the right-clicked one when closed', async () => {
    await choose('b', 'Close tabs to the right');
    expect(open()).toBe('ab');
    expect(useStore.getState().activeTabId).toBe('b');
  });

  it('Close tabs to the right keeps the active tab when it is not to the right', async () => {
    useStore.setState({ activeTabId: 'a' });
    await choose('c', 'Close tabs to the right');
    expect(open()).toBe('abc');
    expect(useStore.getState().activeTabId).toBe('a');
  });

  it('Close tabs to the left closes only the tabs before the right-clicked one', async () => {
    await choose('c', 'Close tabs to the left');
    expect(open()).toBe('cde');
    expect(useStore.getState().activeTabId).toBe('d');
    useStore.setState({ activeTabId: 'c' });
    await choose('e', 'Close tabs to the left');
    expect(open()).toBe('e');
    expect(useStore.getState().activeTabId).toBe('e');
  });

  it('acts on the right-clicked tab, not the active one, in the order shown after a tab was moved', async () => {
    await act(async () => { useStore.getState().moveTab(0, 4); }); // b c d e a
    await choose('d', 'Close tabs to the right');
    expect(open()).toBe('bcd');
    expect(useStore.getState().activeTabId).toBe('d');
  });

  it('Close tabs to the left / right are off where there is nothing on that side, and Close others with one tab', async () => {
    let items = await menu('a');
    expect(item(items, 'Close tabs to the left').getAttribute('aria-disabled')).toBe('true');
    expect(item(items, 'Close tabs to the right').getAttribute('aria-disabled')).toBeNull();
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    items = await menu('e');
    expect(item(items, 'Close tabs to the right').getAttribute('aria-disabled')).toBe('true');
    await act(async () => { item(items, 'Close tabs to the right').click(); });
    expect(open()).toBe('abcde');
  });

  it('Close others keeps only the right-clicked tab and makes it active', async () => {
    await choose('b', 'Close others');
    expect(open()).toBe('b');
    expect(useStore.getState().activeTabId).toBe('b');
  });

  it('Close closes the right-clicked tab and keeps the active one', async () => {
    await choose('b', 'Close');
    expect(open()).toBe('acde');
    expect(useStore.getState().activeTabId).toBe('d');
  });

  it('Close all closes every tab and leaves full screen, so the next tool does not open full screen', async () => {
    useStore.setState({ fullscreen: true });
    await choose('c', 'Close all');
    expect(open()).toBe('');
    expect(useStore.getState()).toMatchObject({ activeTabId: null, fullscreen: false });
  });

  it('a drop on a tab that did not start as a tab drag (a file, or after a cancelled drag) does not move tabs', async () => {
    await act(async () => { tabEl('a').dispatchEvent(new Event('dragstart', { bubbles: true })); tabEl('a').dispatchEvent(new Event('dragend', { bubbles: true })); });
    await act(async () => { tabEl('d').dispatchEvent(new Event('drop', { bubbles: true })); });
    expect(open()).toBe('abcde');
    await act(async () => { tabEl('a').dispatchEvent(new Event('dragstart', { bubbles: true })); tabEl('c').dispatchEvent(new Event('drop', { bubbles: true })); });
    expect(open()).toBe('bcade');
  });
});
