import { describe, expect, it } from 'vitest';
import { editorTheme, startHost } from './host';

const tick = () => new Promise((r) => setTimeout(r, 0));

/** VS Code's devvy.theme: the open views follow a change at once, with no need to reopen them. */
describe('devvy.theme in an open view', () => {
  it('follows a forced theme, then the editor again after "auto"', async () => {
    window.__DEVVY_HOST__ = { kind: 'vscode', view: 'tool', tool: 'json-tools', theme: 'dark' };
    window.acquireVsCodeApi = () => ({ postMessage: () => undefined });
    document.body.className = 'vscode-light';
    const seen: string[] = [];
    startHost({ open: () => undefined, run: async () => undefined, theme: (t) => seen.push(t) });
    expect(seen.at(-1)).toBe('dark'); // forced by the page's config

    window.dispatchEvent(new MessageEvent('message', { data: { type: 'theme', setting: 'auto' } }));
    expect(seen.at(-1)).toBe('light');
    expect(editorTheme()).toBe('light');

    // Following the editor now: its theme change reaches the page (the observer is there even
    // though the page started with a forced theme).
    document.body.className = 'vscode-dark';
    await tick();
    expect(seen.at(-1)).toBe('dark');

    window.dispatchEvent(new MessageEvent('message', { data: { type: 'theme', setting: 'light' } }));
    expect(seen.at(-1)).toBe('light');
    document.body.className = 'vscode-dark';
    document.body.className = 'vscode-high-contrast';
    await tick();
    expect(seen.at(-1)).toBe('light'); // forced again: the editor's change does not override it
    delete window.__DEVVY_HOST__; delete window.acquireVsCodeApi;
  });
});
