/**
 * Markdown Visualizer and real files: open, edit, save back to the same file, and get an
 * autosaved draft back. The file service is mocked; the editor is a plain textarea.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as files from '~/platform/files';
import { _resetDraftsForTests, draftId, getDraft, putDraft } from '@/lib/drafts';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('@monaco-editor/react', () => {
  const Stub = (p: { value?: string; onChange?: (v: string) => void }) =>
    createElement('textarea', { 'data-testid': 'editor', value: p.value ?? '', onChange: (e: { target: { value: string } }) => p.onChange?.(e.target.value) });
  return { default: Stub, Editor: Stub, DiffEditor: Stub, loader: { config: () => {} }, useMonaco: () => null };
});
vi.mock('~/platform/files', async (original) => ({
  ...(await original<typeof import('~/platform/files')>()),
  openFile: vi.fn(), saveFile: vi.fn(), saveFileAs: vi.fn(), saveSupport: () => 'in-place',
}));

let root: Root | null = null; let host: HTMLElement | null = null;
// React flushes updates when an act() scope ends, so wait in short slices to let chains of effects run
const settle = async (ms = 600) => { for (let t = 0; t < ms; t += 60) await act(async () => { await new Promise((r) => setTimeout(r, 60)); }); };
async function mount(tabId: string) {
  const View = (await import('./_views/MarkdownVisualizer')).default as ComponentType<{ tabId: string; fullscreen: boolean }>;
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(View, { tabId, fullscreen: false })); });
  await settle();
}
async function unmount() { if (root) await act(async () => { root!.unmount(); }); host?.remove(); root = null; host = null; }
const button = (label: string) => [...host!.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
const click = async (label: string) => { await act(async () => { button(label).click(); }); await settle(300); };
const editor = () => host!.querySelector('[data-testid=editor]') as HTMLTextAreaElement;
async function type(text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(editor(), text); editor().dispatchEvent(new Event('input', { bubbles: true })); });
  await settle(300);
}
const dirty = () => host!.querySelector('[data-testid=doc-dirty]') !== null;
const docName = () => host!.querySelector('[data-testid=doc-name]')!.textContent;
const ref: files.FileRef = { name: 'notes.md', path: '/home/me/notes.md', handle: '/home/me/notes.md', writable: true };

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any;
});
beforeEach(() => {
  vi.clearAllMocks(); _resetDraftsForTests(); localStorage.clear();
  vi.mocked(files.openFile).mockResolvedValue({ ref, bytes: new TextEncoder().encode('# Notes\n\nfrom disk'), file: new File(['# Notes\n\nfrom disk'], 'notes.md') });
  vi.mocked(files.saveFile).mockImplementation(async (r) => r ?? null);
});
afterEach(unmount);

describe('Markdown Visualizer files', () => {
  it('opens a file, tracks unsaved changes and saves back to the same file', async () => {
    await mount('mdf1');
    expect(docName()).toBe('document.md'); expect(dirty()).toBe(false);          // the sample is not unsaved work
    await click('Open');
    expect(files.openFile).toHaveBeenCalledTimes(1);
    expect(editor().value).toBe('# Notes\n\nfrom disk'); expect(docName()).toBe('notes.md'); expect(dirty()).toBe(false);
    expect(host!.querySelector('article.devvy-md h1')!.textContent).toContain('Notes');

    await type('# Notes\n\nedited here');
    expect(dirty()).toBe(true);

    await click('Save');
    expect(files.saveFile).toHaveBeenCalledTimes(1);
    const [savedRef, text, types, suggested] = vi.mocked(files.saveFile).mock.calls[0];
    expect(savedRef).toEqual(ref); expect(text).toBe('# Notes\n\nedited here'); expect(suggested).toBe('document.md');
    expect((types as files.FileType[]).map((t) => t.extensions[0])).toEqual(['md', 'txt']);
    expect(dirty()).toBe(false); expect(docName()).toBe('notes.md');

    // Ctrl/Cmd+S saves too, once there is something new (the tab must be the active one)
    const { useStore } = await import('~/state/store');
    await act(async () => { useStore.setState({ activeTabId: 'mdf1' }); });
    await type('# Notes\n\nedited twice');
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true })); });
    await settle(200);
    expect(files.saveFile).toHaveBeenCalledTimes(2);
    expect(vi.mocked(files.saveFile).mock.calls[1][1]).toBe('# Notes\n\nedited twice');
    expect(dirty()).toBe(false);
  });

  it('asks before replacing unsaved changes', async () => {
    await mount('mdf3');
    await type('my unsaved text');
    await click('Open');
    expect(editor().value).toBe('my unsaved text');                                // not replaced yet
    const discard = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Discard changes')!;
    expect(discard).toBeDefined();
    await act(async () => { discard.click(); }); await settle(200);
    expect(editor().value).toBe('# Notes\n\nfrom disk');
  });

  it('keeps a draft of unsaved changes and offers it back', async () => {
    await mount('mdf2');
    await click('Open');
    await type('# Notes\n\nnot saved yet');
    await settle(1100);                                                             // the hook autosaves shortly after the last change
    const draft = await getDraft<string>(draftId('markdown', 'mdf2'));
    expect(draft).toMatchObject({ kind: 'markdown', tabId: 'mdf2', name: 'notes.md', dirty: true, payload: '# Notes\n\nnot saved yet' });
    expect(draft!.ref).toMatchObject({ name: 'notes.md', writable: true });
    await unmount();

    // After a crash the tab comes back without its text: the draft is all that is left.
    localStorage.clear();
    await putDraft({ ...draft!, id: draftId('markdown', 'mdf2b'), tabId: 'mdf2b' });
    await mount('mdf2b');
    const banner = host!.querySelector('[data-testid=draft-banner]')!;
    expect(banner.textContent).toContain('notes.md');
    expect(editor().value).not.toContain('not saved yet');
    await click('Restore');
    expect(editor().value).toBe('# Notes\n\nnot saved yet');
    expect(host!.querySelector('[data-testid=draft-banner]')).toBeNull();
    expect(docName()).toBe('notes.md'); expect(dirty()).toBe(true);
    await click('Save');                                                            // and Save still writes to the file it came from
    expect(vi.mocked(files.saveFile).mock.calls[0][0]).toMatchObject({ name: 'notes.md', handle: '/home/me/notes.md' });
    expect(dirty()).toBe(false);
  });

  it('exports HTML through the file service', async () => {
    vi.mocked(files.saveFileAs).mockResolvedValue({ name: 'document.html', writable: true });
    await mount('mdf4');
    await click('Export HTML');
    const [name, data, types] = vi.mocked(files.saveFileAs).mock.calls[0];
    expect(name).toBe('document.html'); expect(String(data)).toContain('<!DOCTYPE html>'); expect((types as files.FileType[])[0].extensions).toContain('html');
  });

  it('wraps the formatting buttons onto more lines in a narrow pane instead of hiding the last ones off the edge', async () => {
    await mount('mdf5');
    const bar = host!.querySelector('[data-testid=md-format-bar]') as HTMLElement;
    expect(bar.className).toContain('flex-wrap');
    expect(bar.className).not.toContain('overflow-x-auto');
    expect(bar.querySelector('[aria-label="Horizontal rule"]')).toBeTruthy();
  });
});
