import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { toast } from 'sonner';
import { ToolError, type Tool } from '~/core/types';
import { registerTools } from '~/core/registry';
import { useStore } from '~/state/store';
import { ToolHost } from '~/shell/ToolHost';
import { clearToolErrors, lastToolError, MAX_TOOL_ERRORS, noteToolError } from '~/platform/toolErrors';

vi.mock('html-to-image', () => ({ toBlob: vi.fn(async () => new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' })) }));
vi.setConfig({ testTimeout: 30000 });

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
beforeEach(() => { clearToolErrors(); });
afterEach(() => {
  act(() => root?.unmount()); root = null; host?.remove();
  document.body.innerHTML = '';
  delete window.__DEVVY_HOST__; delete window.acquireVsCodeApi;
  vi.restoreAllMocks();
});

const failing: Tool = {
  id: 'issue-test', name: 'Issue Test', description: 'Fails on request', category: 'developer',
  modes: [{
    id: 'issue-test', name: 'Issue Test',
    options: [{ id: 'fail', label: 'Fail', kind: 'toggle', default: false }],
    run: ({ opt }) => {
      if (opt.fail) throw new ToolError('Could not read /home/alice/private/input.csv for alice@example.com with token=abc123secret');
      return { kind: 'code', value: 'fine' };
    },
  }],
};
const screen: Tool = {
  id: 'issue-screen', name: 'Issue Screen', description: 'A screen tool', category: 'developer',
  view: async () => ({ default: () => <div>screen ok <button type="button" onClick={() => toast.error('Upload to https://files.example.com/u/42 failed')}>Upload</button></div> }),
};

const settle = (ms = 300) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
async function openTool(tool: Tool, fail = false) {
  registerTools([failing, screen]);
  const tab = { id: `t-${tool.id}`, toolId: tool.id, values: fail ? { [tool.id]: { input: {}, opt: { fail: true } } } : {} };
  useStore.setState({ tabs: [tab as any], activeTabId: tab.id });
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider><ToolHost tab={tab as any} active /></Tooltip.Provider>); });
  await settle();
}
const button = (text: string, within: ParentNode = document) => [...within.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
const dialog = () => document.querySelector('[data-testid="report-issue-dialog"]') as HTMLElement | null;
const boxes = () => [...dialog()!.querySelectorAll('input[type="checkbox"]')] as HTMLInputElement[];
async function openDialog() {
  await act(async () => { button('Report an issue')!.click(); });
  await settle(200);
  expect(dialog()).not.toBeNull();
}
function type(text: string) {
  const ta = dialog()!.querySelector('textarea')!;
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  act(() => { set.call(ta, text); ta.dispatchEvent(new Event('input', { bubbles: true })); });
}
async function submit() {
  await act(async () => { button('Open GitHub issue', dialog()!)!.click(); });
  await settle(100);
}
const issue = (open: { mock: { calls: unknown[][] } }) => {
  const url = new URL(open.mock.calls[0][0] as string);
  return { url, title: url.searchParams.get('title')!, body: url.searchParams.get('body')! };
};

describe('Report an issue', () => {
  it('is a link at the bottom of every tool: workbench tools and screen tools', async () => {
    await openTool(failing);
    const link = button('Report an issue')!;
    expect(link).toBeDefined();
    expect(link.closest('[data-report-link]')!.className).toContain('print:hidden');
    act(() => root?.unmount()); host.remove();
    await openTool(screen);
    expect(host.textContent).toContain('screen ok');
    expect(button('Report an issue')).toBeDefined();
  });

  it('with no error shown: details are off and cannot be turned on; opens an issue with the message only', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await openTool(failing);
    await openDialog();
    const [details, shot] = boxes();
    expect(details.checked).toBe(false);
    expect(details.disabled).toBe(true);
    expect(shot.checked).toBe(false); // screenshots may show user data: off by default
    expect(dialog()!.textContent).toContain('Nothing is sent until you submit it on GitHub');
    type('The output pane is empty after I paste a large file');
    await submit();
    expect(open).toHaveBeenCalledTimes(1);
    const { url, title, body } = issue(open);
    expect(url.origin + url.pathname).toBe('https://github.com/dineshrvl/devvy/issues/new');
    expect(title).toBe('Issue Test: The output pane is empty after I paste a large file');
    expect(body).toContain('The output pane is empty after I paste a large file');
    expect(body).toContain('Issue Test (`issue-test`)');
    expect(body).not.toContain('The tool showed this error');
    expect(dialog()).toBeNull(); // closed: nothing more to do
  });

  it('after an error: details are on, shown redacted, and go in the issue; unticked they stay out', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await openTool(failing, true);
    expect(host.textContent).toContain('Could not produce a result');
    expect(lastToolError('issue-test')?.message).toContain('[path]');
    await openDialog();
    const [details] = boxes();
    expect(details.checked).toBe(true);
    const preview = dialog()!.querySelector('[data-testid="report-error-preview"]')!.textContent!;
    expect(preview).toContain('Could not read [path] for [email]');
    expect(preview).not.toMatch(/alice|abc123secret/);
    await submit();
    let { body } = issue(open);
    expect(body).toContain('The tool showed this error');
    expect(body).toContain('[redacted]');
    expect(decodeURIComponent(issue(open).url.href)).not.toMatch(/alice|\/home|abc123secret/);

    open.mockClear();
    await openDialog();
    act(() => { boxes()[0].click(); });
    expect(dialog()!.querySelector('[data-testid="report-error-preview"]')).toBeNull();
    await submit();
    ({ body } = issue(open));
    expect(body).not.toContain('The tool showed this error');
    expect(body).not.toContain('[path]');
  });

  it('notes a toast error from a screen tool for its report', async () => {
    await openTool(screen);
    await act(async () => { button('Upload')!.click(); });
    expect(lastToolError('issue-screen')?.message).toBe('Upload to [url] failed');
  });

  it('with a screenshot: copies the tool\'s picture to the clipboard, says to paste it, offers Save image', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const write = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { write, writeText: vi.fn() }, configurable: true });
    (globalThis as any).ClipboardItem ??= class { constructor(readonly items: Record<string, Blob>) {} };
    await openTool(failing);
    await openDialog();
    act(() => { boxes()[1].click(); });
    await submit();
    await settle(100);
    const { toBlob } = await import('html-to-image');
    expect(toBlob).toHaveBeenCalledTimes(1);
    // The tool's own area, not the whole window.
    const target = (toBlob as any).mock.calls[0][0] as HTMLElement;
    expect(target.closest('[data-report-link]')).toBeNull();
    expect(target.textContent).not.toContain('Report an issue');
    expect(write).toHaveBeenCalledTimes(1);
    expect(issue(open).body).toContain('**Screenshot**');
    expect(dialog()!.textContent).toContain('Paste the screenshot into the issue (Ctrl+V, or Cmd+V on a Mac)');
    expect(button('Save image', dialog()!)).toBeDefined();
  });

  it('when the clipboard refuses the image, says to save it instead', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    Object.defineProperty(navigator, 'clipboard', { value: { write: vi.fn(async () => { throw new Error('NotAllowed'); }) }, configurable: true });
    (globalThis as any).ClipboardItem ??= class { constructor(readonly items: Record<string, Blob>) {} };
    await openTool(failing);
    await openDialog();
    act(() => { boxes()[1].click(); });
    await submit();
    await settle(100);
    expect(dialog()!.textContent).toContain('could not be copied here. Save it');
    expect(button('Save image', dialog()!)).toBeDefined();
  });

  it('in VS Code, the editor opens the link', async () => {
    const posted: any[] = [];
    window.__DEVVY_HOST__ = { kind: 'vscode', view: 'tool', tool: 'issue-test', editor: { name: 'Visual Studio Code', version: '1.96.0' } };
    window.acquireVsCodeApi = () => ({ postMessage: (m: unknown) => { posted.push(m); } });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await openTool(failing);
    await openDialog();
    type('x');
    await act(async () => { button('Open GitHub issue', dialog()!)!.click(); });
    await settle(50);
    expect(open).not.toHaveBeenCalled();
    const req = posted.find((m) => m.type === 'request' && m.method === 'openExternal');
    expect(new URL(req.params.url).searchParams.get('body')).toMatch(/- \[x\] VS Code \/ Cursor extension: Visual Studio Code 1\.96\.0/);
  });
});

describe('the error ring', () => {
  it('keeps the last error per tool, redacted, and a bounded number in all', () => {
    noteToolError('a', 'first at /home/bob/x.txt');
    noteToolError('b', 'other');
    noteToolError('a', new Error('second, token=abcdef123'));
    expect(lastToolError('a')?.message).toBe('second, token=[redacted]');
    expect(lastToolError('b')?.message).toBe('other');
    for (let i = 0; i < MAX_TOOL_ERRORS + 5; i++) noteToolError('c', `e${i}`);
    expect(lastToolError('a')).toBeUndefined();
    expect(lastToolError('c')?.message).toBe(`e${MAX_TOOL_ERRORS + 4}`);
    noteToolError(undefined, 'no tool on screen');
    expect(lastToolError('undefined')).toBeUndefined();
  });
});
