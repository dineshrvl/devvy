/** Settings, About: how the public desktop app takes new versions ("Automatic" or "Ask first"), and a downloaded one. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';

const sent: [string, unknown][] = [];
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (cmd: string, args?: unknown) => { sent.push([cmd, args]); if (cmd === 'app_update_auto') return false; throw new Error(`Command ${cmd} not found`); } }));

const { useUpdate } = await import('~/platform/version');
const { default: UpdateSection } = await import('./UpdateSection');

const release = { version: '99.0.24', url: 'https://github.com/dineshrvl/devvy/releases/tag/v99.0.24', install: 'app' as const, platform: 'macos-arm64', installer: { file: 'Devvy-Studio_aarch64.dmg', kind: 'dmg' as const } };
let host: HTMLDivElement;
let root: Root;
const show = () => act(() => root.render(<Tooltip.Provider><UpdateSection /></Tooltip.Provider>));
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);

describe('Settings: updates of the desktop app', () => {
  beforeAll(() => { (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}; });
  afterAll(() => { delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__; });
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    sent.length = 0; localStorage.clear();
    useUpdate.setState({ auto: true, available: null, latest: null, ready: null, readyOnQuit: false, phase: 'idle', dialogOpen: false, check: async () => 'current' });
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); });

  it('offers Automatic and Ask first, says what each does here, and remembers the choice', async () => {
    useUpdate.setState({ latest: { ...release, version: '0.0.1' } });
    show();
    const choice = host.querySelector('[data-testid="update-auto"]')!;
    expect(choice.textContent).toContain('installed when you restart or quit');
    await act(async () => { button('Ask first')!.click(); });
    expect(useUpdate.getState().auto).toBe(false);
    expect(localStorage.getItem('devvy.update.auto')).toBe('off');
    expect(choice.textContent).toContain('choose when to download and install it');
    await vi.waitFor(() => expect(sent).toContainEqual(['app_update_auto', { on: false }]));
    expect(button('Check for updates')).toBeTruthy();
  });

  it('a version downloaded in the background is offered as "Restart to update", which opens the dialog', async () => {
    useUpdate.setState({ available: release, ready: '99.0.24' });
    show();
    expect(host.querySelector('[data-testid="update-status"]')!.textContent).toContain('99.0.24 is downloaded and ready to install');
    expect(button('Update now')).toBeUndefined();
    await act(async () => { button('Restart to update')!.click(); });
    // Nothing is installed from Settings itself: the dialog shows what's new and has the button.
    expect(useUpdate.getState().dialogOpen).toBe(true);
    expect(sent.map(([c]) => c)).not.toContain('app_update_install');
  });
});
