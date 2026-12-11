import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@radix-ui/react-tooltip';
import type { Tool } from '~/core/types';

// The screens import the app's state; under a full parallel run the first import alone can take several seconds.
vi.setConfig({ testTimeout: 60000 });

const modules = import.meta.glob<{ default: Tool }>(['./*.ts', '!./*.test.ts', '!./_*'], { eager: true });
const all = Object.values(modules).map((m) => m.default).filter((t) => t?.view);
// The screens with direct manipulation, comparison or progress that this suite mounts.
const MOUNTED = ['background-remover', 'image-batch', 'image-compressor', 'image-markup', 'photo-editor-view'];
const screens = all.filter((t) => MOUNTED.includes(t.id));

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  // The views ask the backend what it can do; in tests it is simply not there.
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
});

describe('custom image screens', () => {
  it('finds the screens it is meant to mount', () => expect(screens.map((s) => s.id).sort()).toEqual(MOUNTED));

  for (const screen of screens) for (const alias of screen.aliases ?? []) {
    it(`${alias.id} opens with nothing loaded and shows where to add an image`, async () => {
      const View = (await screen.view!()).default, host = document.createElement('div');
      document.body.appendChild(host);
      const root = createRoot(host);
      await act(async () => { root.render(createElement(TooltipProvider, null, createElement(View, { tabId: 't', entry: alias.id, fullscreen: false }))); });
      await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
      expect(host.textContent).toMatch(/Drop (an image|a photo|images)/);
      expect(host.querySelectorAll('button').length).toBeGreaterThan(2);
      await act(async () => { root.unmount(); });
      host.remove();
    });
  }
});
