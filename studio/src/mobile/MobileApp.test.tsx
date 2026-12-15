import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import MobileApp from './MobileApp';
import { useStore } from '~/state/store';
import { setSurfaceForTests } from '~/platform/surface';
import { openToolFromUrl } from '~/platform/deeplink';
import { packShareLink } from '~/platform/shareLink';
import { receiveSharedLink } from '~/platform/shareReceive';
import { isHeld, releaseTab } from '~/platform/shareHold';
import { api } from '~/platform/api';
import { findEntry } from '~/core/registry';
import { deactivateMobile, installMobile } from './install';
import { capabilities, forgetCapabilities } from '~/tools/media/_jobs';

let root: Root | null = null;
let host: HTMLDivElement;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
  if (!globalThis.ResizeObserver) globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
});

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
  vi.spyOn(api, 'health').mockResolvedValue(false);
  setSurfaceForTests('auto');
  useStore.setState({ tabs: [], activeTabId: null, favorites: [], recents: [], fullscreen: false, backendUp: null });
  window.history.replaceState(null, '', '/');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  host.remove();
  useStore.setState({ tabs: [], activeTabId: null });
  setSurfaceForTests('desktop');
  deactivateMobile();
  forgetCapabilities();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

const render = async () => { await act(async () => { root!.render(<MobileApp />); }); };
const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name)!;

describe('the phone layout', () => {
  it('has a touch navigation bar and opens a search result', async () => {
    await render();
    const nav = host.querySelector('nav[aria-label="Main"]')!;
    expect([...nav.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Home', 'Search', 'Saved', 'Files', 'More']);
    expect(nav.querySelector('[aria-current="page"]')?.textContent).toBe('Home');
    await act(async () => button('Search').click());
    expect(host.querySelector('[aria-label="Search tools"]')).not.toBeNull();
    expect(nav.querySelector('[aria-current="page"]')?.textContent).toBe('Search');
  });

  it('checks the web backend but does not probe one in the curated edition', async () => {
    await render();
    expect(api.health).toHaveBeenCalledOnce();
    await act(async () => root!.unmount());
    root = createRoot(host);
    vi.mocked(api.health).mockClear();
    setSurfaceForTests('mobile');
    await render();
    expect(api.health).not.toHaveBeenCalled();
  });

  it('keeps the full web catalogue when installing the automatic phone layout', () => {
    installMobile();
    expect(findEntry('kafka-topic-viewer')).toBeDefined();
    expect(document.documentElement.dataset.surface).toBe('mobile');
    deactivateMobile();
    expect(document.documentElement.dataset.surface).toBeUndefined();
  });

  it('allows hosted capabilities on the automatic phone web layout, but not in the mobile edition', async () => {
    const caps = { ffmpeg: true, ffprobe: true, max_upload_mb: 100, video_encoders: {}, audio_formats: [], animation_formats: [], filters: {} };
    vi.spyOn(api, 'json').mockResolvedValue(caps);
    await expect(capabilities(api)).resolves.toEqual(caps);
    setSurfaceForTests('mobile');
    await expect(capabilities(api)).rejects.toThrow('No engine on a phone');
  });

  it('does not clear a tool opened from the address before mount', async () => {
    openToolFromUrl({ pathname: '/', search: '?tool=json-formatter', hash: '' });
    await render();
    expect(host.querySelector('[data-testid="mobile-tool"]')).not.toBeNull();
    expect(host.querySelector('h1')?.textContent).toBe('JSON Formatter');
    expect(host.querySelector('[aria-label="Share this tool or a result"]')).not.toBeNull();
    expect(useStore.getState().tabs).toHaveLength(1);
    expect(useStore.getState().tabs[0].modeId).toBe('json-formatter');
  });

  it('keeps an asynchronously opened share and requires Run before it executes', async () => {
    await render();
    const p = packShareLink({ v: 1, t: 'json-formatter', i: { src: '{"shared":true}' } });
    if (!p.ok) throw new Error('share too large');
    const hash = p.url.slice(p.url.indexOf('#'));
    await act(async () => { receiveSharedLink({ pathname: '/open', hash, search: '' }); });
    const tab = useStore.getState().tabs[0];
    expect(host.querySelector('[data-testid="mobile-tool"]')).not.toBeNull();
    expect(host.querySelector('textarea')?.value).toBe('{"shared":true}');
    expect(host.textContent).toContain('nothing runs until you do');
    expect(isHeld(tab.id)).toBe(true);
    await act(async () => button('Run').click());
    expect(isHeld(tab.id)).toBe(false);
    releaseTab(tab.id);
  });
});
