import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const width = (n: number) => Object.defineProperty(window, 'innerWidth', { configurable: true, value: n });
const coarse = (on: boolean) => vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: on })));

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  width(1280);
  coarse(false);
  delete window.__DEVVY_HOST__;
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete window.__DEVVY_HOST__;
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('the public web surface', () => {
  it('uses the phone layout automatically in a narrow window without curating the web catalogue', async () => {
    width(390);
    const m = await import('./surface');
    expect(m.surface()).toBe('mobile');
    expect(m.isMobileEdition()).toBe(false);
    expect(m.isMobileBuild()).toBe(false);
    expect(localStorage.getItem('devvy:surface')).toBeNull();
  });

  it('uses the desktop layout on wide windows and the phone layout on touch devices in landscape', async () => {
    width(760);
    let m = await import('./surface');
    expect(m.surface()).toBe('desktop');
    width(844);
    coarse(true);
    expect(m.phoneViewport()).toBe(true);
    vi.resetModules();
    m = await import('./surface');
    expect(m.surface()).toBe('mobile');
    width(1280);
    expect(m.phoneViewport()).toBe(false);
  });

  it('keeps explicit desktop and mobile choices across visits and clears them with auto', async () => {
    width(390);
    window.history.replaceState(null, '', '/?surface=desktop');
    let m = await import('./surface');
    expect(m.surface()).toBe('desktop');
    window.history.replaceState(null, '', '/');
    vi.resetModules();
    m = await import('./surface');
    expect(m.surface()).toBe('desktop');
    window.history.replaceState(null, '', '/?surface=mobile');
    vi.resetModules();
    m = await import('./surface');
    expect(m.surface()).toBe('mobile');
    expect(m.isMobileEdition()).toBe(true);
    window.history.replaceState(null, '', '/?surface=auto');
    vi.resetModules();
    m = await import('./surface');
    expect(m.surface()).toBe('mobile');
    expect(m.isMobileEdition()).toBe(false);
    expect(localStorage.getItem('devvy:surface')).toBeNull();
  });

  it('keeps the full web catalogue for explicit phone links to tools and shared results', async () => {
    window.history.replaceState(null, '', '/?surface=mobile&tool=kafka-topic-viewer');
    let m = await import('./surface');
    expect(m.surface()).toBe('mobile');
    expect(m.isMobileEdition()).toBe(false);
    window.history.replaceState(null, '', '/open?surface=mobile#d=abc');
    vi.resetModules();
    m = await import('./surface');
    expect(m.isMobileEdition()).toBe(false);
  });

  it('updates automatic layouts when resized and leaves an explicit choice alone', async () => {
    const m = await import('./surface');
    const seen: string[] = [];
    const stop = m.subscribeSurface(() => seen.push(m.surface()));
    width(390);
    window.dispatchEvent(new Event('resize'));
    width(1200);
    window.dispatchEvent(new Event('resize'));
    expect(seen).toEqual(['mobile', 'desktop']);
    m.setSurfaceForTests('desktop');
    width(390);
    window.dispatchEvent(new Event('resize'));
    expect(m.surface()).toBe('desktop');
    stop();
    m.setSurfaceForTests('auto');
    expect(m.surface()).toBe('mobile');
  });

  it('does not switch editor or desktop windows to the phone layout', async () => {
    width(390);
    window.__DEVVY_HOST__ = { kind: 'vscode', view: 'panel' };
    let m = await import('./surface');
    expect(m.surface()).toBe('desktop');
    delete window.__DEVVY_HOST__;
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    vi.resetModules();
    m = await import('./surface');
    expect(m.surface()).toBe('desktop');
  });
});
