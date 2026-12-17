/**
 * The API Client's request list: each row's actions sit behind one "More" button, so a narrow sidebar
 * keeps room for the request name; the menu still renames, duplicates, moves and deletes.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import RestSidebar from '@/api/RestSidebar';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null; let host: HTMLElement | null = null; let latest: any = null;
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); document.body.innerHTML = ''; });

const req = (id: string, name: string, folderId: string | null = null) => ({ id, name, folderId, request: { method: 'GET', url: `https://api.example.com/${id}` } });
function Harness() {
  const [collection, setCollection] = useState({ folders: [{ id: 'f1', name: 'Admin' }], requests: [req('a', 'List users'), req('b', 'Get user')] });
  latest = collection;
  return createElement(Tooltip.Provider, null, createElement(RestSidebar, { collection, onCollection: setCollection, history: [], onClearHistory: () => {}, onOpen: () => {}, activeId: null, onRun: () => {} }));
}
const mount = () => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); act(() => root!.render(createElement(Harness))); };
const more = (name: string) => document.querySelector(`button[aria-label="More actions for ${name}"]`) as HTMLButtonElement;
const openMenu = async (name: string) => {
  const t = more(name);
  await act(async () => { t.focus(); t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
};
const item = (label: string) => [...document.querySelectorAll('[role="menuitem"], [role="menuitemradio"]')].find((e) => e.textContent?.trim() === label) as HTMLElement;
const choose = async (label: string) => { const el = item(label); expect(el).toBeTruthy(); await act(async () => { el.click(); }); };

describe('API Client request list', () => {
  it('gives each row one More button instead of a row of icons that squeezes the name', () => {
    mount();
    expect(more('List users')).toBeTruthy();
    expect(more('Get user')).toBeTruthy();
    expect(more('Admin')).toBeTruthy();
    expect(document.querySelector('button[aria-label="Rename"], button[aria-label="Duplicate"], button[aria-label="Delete"]')).toBeNull();
  });
  it('renames, duplicates, moves and deletes from the menu', async () => {
    mount();
    await openMenu('List users');
    expect(['Rename', 'Duplicate', 'Delete', 'No folder', 'Admin'].every((l) => item(l))).toBe(true);
    await choose('Duplicate');
    expect(latest.requests.map((r: any) => r.name)).toEqual(['List users', 'Get user', 'List users copy']);

    await openMenu('Get user');
    await choose('Admin');
    expect(latest.requests.find((r: any) => r.id === 'b').folderId).toBe('f1');

    await openMenu('List users');
    await choose('Rename');
    const input = document.activeElement as HTMLInputElement;
    expect(input.tagName).toBe('INPUT');
    expect(input.value).toBe('List users');

    await act(async () => { input.blur(); });
    await openMenu('List users copy');
    await choose('Delete');
    expect(latest.requests.map((r: any) => r.name)).toEqual(['List users', 'Get user']);
  });
  it('offers the collection folder as a .zip where no folder can be linked (the web app)', async () => {
    mount();
    const button = document.querySelector('[data-testid="rest-folder-button"]') as HTMLButtonElement;
    expect(button).toBeTruthy();
    await act(async () => { button.click(); });
    const menu = document.querySelector('[data-testid="rest-folder-menu"]')!;
    expect(menu.textContent).toContain('Export folder as .zip');
    expect(menu.textContent).toContain('Import folder from .zip...');
    expect(menu.textContent).not.toContain('Open folder...');
    expect(menu.textContent).toContain('Linking a folder needs the desktop app or VS Code.');
  });
});
