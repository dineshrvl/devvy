/** Mount tests for the custom file views: they render in jsdom and start on the sub-view named by the alias. */
// These tests import whole screens; under a full parallel run the first import alone can take several seconds.
vi.setConfig({ testTimeout: 30000 });
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type { ToolViewProps } from '~/core/types';
import CompareView from './_CompareView';
import FolderView from './_FolderView';
import CryptoView from './_CryptoView';
import ZipView, { readDropped } from './_ZipView';
import { openZip } from './_zipjs';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('@monaco-editor/react', () => ({ default: () => null, Editor: () => null, DiffEditor: () => createElement('div', { 'data-testid': 'diff' }), loader: { config: () => {} }, useMonaco: () => null }));

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); });
function mount(view: ComponentType<ToolViewProps>, entry?: string) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(createElement(Tooltip.Provider, null, createElement(view, { tabId: 't', entry, fullscreen: false }))));
  return host;
}
const settle = async () => { for (let i = 0; i < 20; i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); }); };
function choose(input: HTMLInputElement, files: File[]) {
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  act(() => { input.dispatchEvent(new Event('change', { bubbles: true })); });
}

describe('file views', () => {
  it('compares two files and reports the first difference', async () => {
    const el = mount(CompareView, 'file-compare');
    expect(el.textContent).toContain('Choose two files to compare');
    const [a, b] = [...el.querySelectorAll<HTMLInputElement>('input[type=file]')];
    choose(a, [new File(['hello world\n'], 'a.txt')]);
    choose(b, [new File(['hello there\n'], 'b.txt')]);
    await settle();
    expect(el.textContent).toContain('The files are different');
    expect(el.textContent).toContain('First difference at byte 6 (0x6)');
    expect(el.textContent).toContain('Text diff');
    choose(el.querySelectorAll<HTMLInputElement>('input[type=file]')[1], [new File(['hello world\n'], 'copy.txt')]);
    await settle();
    expect(el.textContent).toContain('The files are identical');
  });
  it('analyses a picked folder and opens on the tab for the alias', () => {
    const file = (path: string, size: number) => Object.defineProperty(new File([new Uint8Array(size)], path.split('/').pop()!), 'webkitRelativePath', { value: path });
    const pick = (el: HTMLElement) => choose(el.querySelector<HTMLInputElement>('input[type=file]')!, [file('site/img/hero.png', 5000), file('site/index.html', 800), file('site/img/icon.png', 200)]);
    const sizes = mount(FolderView, 'file-size-analyzer');
    expect(sizes.textContent).toContain('Choose a folder or drop one here');
    expect(sizes.querySelector('input[type=file]')!.hasAttribute('webkitdirectory')).toBe(true);
    pick(sizes);
    expect(sizes.textContent).toContain('5.86 KB');
    expect(sizes.textContent).toMatch(/site.*3 files/);
    expect(sizes.textContent).toMatch(/img.*2 files/);
    act(() => root!.unmount()); root = null; sizes.remove();
    const types = mount(FolderView, 'folder-inspector');
    pick(types);
    expect([...types.querySelectorAll('tbody tr')].map((r) => r.children[0].textContent + ':' + r.children[1].textContent)).toEqual(['.png:2', '.html:1']);
  });
  it('starts the encryption view in the mode named by the alias', () => {
    const enc = mount(CryptoView, 'encrypt-file');
    expect(enc.textContent).toContain('Repeat passphrase');
    expect(enc.querySelectorAll('input[type=password]')).toHaveLength(2);
    act(() => root!.unmount()); root = null; enc.remove();
    const dec = mount(CryptoView, 'decrypt-file');
    expect(dec.textContent).toContain('Drop the encrypted .enc file');
    expect(dec.querySelectorAll('input[type=password]')).toHaveLength(1);
    expect(dec.textContent).toContain('File format (DVYENC03, Argon2id)');
    expect(dec.textContent).toContain('Argon2 memory cost in KiB');
    expect(dec.textContent).toContain('Older file format (DVYENC02, PBKDF2)');
    expect(dec.textContent).toContain('PBKDF2-HMAC-SHA-256 iteration count');
  });
  it('finds duplicates in a picked folder with the content scan', async () => {
    const file = (path: string, body: string) => Object.defineProperty(new File([body], path.split('/').pop()!), 'webkitRelativePath', { value: path });
    const el = mount(FolderView, 'file-size-analyzer');
    choose(el.querySelector<HTMLInputElement>('input[type=file]')!, [file('d/a.txt', 'same body'), file('d/sub/b.txt', 'same body'), file('d/c.txt', 'other one')]);
    act(() => { [...el.querySelectorAll('button')].find((b) => b.textContent === 'Duplicates')!.click(); });
    expect(el.textContent).toContain('Find files with identical content');
    act(() => { [...el.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Scan'))!.click(); });
    await settle();
    expect(el.textContent).toContain('1 extra copy in 1 group');
    expect(el.textContent).toContain('d/a.txt');
    expect(el.textContent).toContain('d/sub/b.txt');
    expect(el.textContent).not.toContain('d/c.txt');
  });
  it('creates a password-protected ZIP from picked files and opens on the tab for the alias', async () => {
    const saved: { blob: Blob; name: string }[] = [];
    const util = await import('~/lib/util');
    const spy = vi.spyOn(util, 'download').mockImplementation((blob: Blob, name: string) => { saved.push({ blob, name }); });
    const el = mount(ZipView, 'zip-create');
    expect(el.textContent).toContain('Drop files and folders here');
    const folder = el.querySelector<HTMLInputElement>('input[data-role=folder]')!;
    expect(folder.hasAttribute('webkitdirectory')).toBe(true);
    const f = (path: string, body: string) => Object.defineProperty(new File([body], path.split('/').pop()!), 'webkitRelativePath', { value: path });
    choose(folder, [f('proj/readme.md', '# hi'), f('proj/src/main.ts', 'export {}')]);
    expect(el.textContent).toContain('2 files');
    expect(el.textContent).toContain('proj/src/main.ts');
    act(() => { [...el.querySelectorAll('button')].find((b) => b.textContent === 'Create ZIP')!.click(); });
    await settle();
    expect(el.textContent).toContain('archive.zip');
    act(() => { [...el.querySelectorAll('button')].find((b) => b.textContent === 'Save')!.click(); });
    expect(saved[0].name).toBe('archive.zip');
    const z = await openZip(saved[0].blob);
    expect(z.entries.map((e) => e.name)).toEqual(['proj/readme.md', 'proj/src/main.ts']);
    await z.close();
    spy.mockRestore();
    act(() => root!.unmount()); root = null; el.remove();
    const open = mount(ZipView, 'zip-tool');
    const panes = [...open.querySelectorAll('.hidden')];
    expect(panes).toHaveLength(1);
    expect(panes[0].textContent).toContain('Drop files and folders here');
    choose(open.querySelector<HTMLInputElement>('input[accept*=".zip"]')!, [new File([saved[0].blob], 'archive.zip')]);
    await settle();
    expect(open.textContent).toContain('proj/src/main.ts');
    expect(open.textContent).toContain('Unpacked size');
  });
  it('walks dropped folders and notes empty ones', async () => {
    const fileEntry = (fullPath: string, body: string) => ({ isFile: true, fullPath, file: (ok: (f: File) => void) => ok(new File([body], fullPath.split('/').pop()!)) });
    const dirEntry = (fullPath: string, kids: unknown[]) => { let sent = false; return { isDirectory: true, fullPath, createReader: () => ({ readEntries: (ok: (e: unknown[]) => void) => { ok(sent ? [] : kids); sent = true; } }) }; };
    const tree = dirEntry('/top', [fileEntry('/top/a.txt', 'a'), dirEntry('/top/empty', []), dirEntry('/top/in', [fileEntry('/top/in/b.txt', 'bb')])]);
    const r = await readDropped([{ webkitGetAsEntry: () => tree }] as any, null);
    expect(r.items.map((i) => i.path)).toEqual(['top/a.txt', 'top/in/b.txt']);
    expect(r.emptyFolders).toEqual(['top/empty']);
  });
});
