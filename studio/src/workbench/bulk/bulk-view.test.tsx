import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { bulkKey } from '~/core/bulk';
import { findEntry } from '~/core/registry';
import { useStore } from '~/state/store';
import { openBulk } from '~/state/bulkTab';

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); useStore.setState({ tabs: [], activeTabId: null }); });

const wait = (ms = 60) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
async function until(check: () => boolean, ms = 4000) {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await wait(40);
  if (!check()) throw new Error(`Timed out. Screen: ${host.textContent?.replace(/\n/g, " | ").slice(0, 1500)}`);
}
function type(el: HTMLTextAreaElement | HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!;
  act(() => { set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); });
}
const button = (text: string | RegExp) => [...host.querySelectorAll('button')].find((b) => (typeof text === 'string' ? b.textContent?.trim() === text : text.test(b.textContent ?? '')));

async function render() {
  const { default: Workbench } = await import('~/workbench/Workbench');
  function Live() {
    const tab = useStore((s) => s.tabs.find((t) => t.id === s.activeTabId));
    const tool = tab && findEntry(tab.toolId)?.tool;
    return tab && tool ? <Workbench tool={tool} tab={tab} active /> : null;
  }
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider><Live /></Tooltip.Provider>); });
}

describe('the Bulk screen', () => {
  it('turns on from the header, runs a pasted list and adds the results as a column', async () => {
    useStore.getState().openEntry('camel-case', { newTab: true });
    await render();
    const tabBtn = [...host.querySelectorAll('[role="tab"]')].find((b) => b.textContent === 'Run in bulk') as HTMLButtonElement;
    expect(tabBtn).toBeTruthy();
    act(() => tabBtn.click());
    const tab = useStore.getState().tabs[0];
    expect(tab.values[bulkKey(useStore.getState().tabs[0].modeId!)].opt.on).toBe(true);
    await until(() => !!host.querySelector('#bulk-paste'));
    type(host.querySelector('#bulk-paste') as HTMLTextAreaElement, 'title\nhello world\nbulk mode works\n');
    await until(() => /Run 2 rows/.test(host.textContent ?? ''));
    expect(host.textContent).toContain('Column: title');
    act(() => button(/Run 2 rows/)!.click());
    await until(() => /2 done/.test(host.textContent ?? ''));
    expect(host.textContent).toContain('helloWorld');
    expect(host.textContent).toContain('bulkModeWorks');
    expect(button('Sheet CSV')).toBeTruthy();
    expect(button('Excel')).toBeTruthy();
    // The pasted list is saved with the tab, like the tool's options.
    expect(useStore.getState().tabs[0].values[bulkKey(useStore.getState().tabs[0].modeId!)].input.paste).toContain('hello world');
  });

  it('opens a tool straight in Bulk, on a mode that can run in bulk', async () => {
    openBulk('id-validators');
    const tab = useStore.getState().tabs.find((t) => t.id === useStore.getState().activeTabId)!;
    // Card and national ID checks are now the first modes of ID Validator.
    expect(tab.modeId).toBe('card-number-checker');
    expect(tab.values[bulkKey('card-number-checker')].opt.on).toBe(true);
    openBulk('gstin-validator');
    const again = useStore.getState().tabs.find((t) => t.id === useStore.getState().activeTabId)!;
    expect(again.modeId).toBe('gstin-validator');
    expect(again.values[bulkKey('gstin-validator')].opt.on).toBe(true);
  });

  it('opens in Bulk from a link: ?tool=<slug>&bulk=1', async () => {
    const { openToolFromUrl } = await import('~/platform/deeplink');
    expect(openToolFromUrl({ search: '?tool=qr-generator&bulk=1', pathname: '/', hash: '' })).toBe('qr-generator');
    const tab = useStore.getState().tabs.find((t) => t.id === useStore.getState().activeTabId)!;
    expect(tab.values[bulkKey('qr-generator')].opt.on).toBe(true);
  });
});
