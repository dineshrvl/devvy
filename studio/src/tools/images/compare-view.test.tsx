import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { TooltipProvider } from '@radix-ui/react-tooltip';
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('./_canvas', async (orig) => ({ ...(await orig<typeof import('./_canvas')>()), bitmapOf: vi.fn(async () => ({ width: 600, height: 400, close() {} })) }));
import CompareView from './_CompareView';

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  URL.createObjectURL ??= () => 'blob:test'; URL.revokeObjectURL ??= () => {};
  // Only the slider's stage has a size (it fills the pane).
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return this.className?.includes?.('checker flex h-full') ? 632 : 0; } });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get() { return this.className?.includes?.('checker flex h-full') ? 432 : 0; } });
});

describe('Image Compare', () => {
  it('shows both pictures in the slider once the second one is added (the stage used to stay 0 x 0)', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => { root.render(createElement(TooltipProvider, null, createElement(CompareView, { tabId: 't', entry: 'image-compare', fullscreen: false } as any))); });
    const inputs = host.querySelectorAll<HTMLInputElement>('input[type=file]');
    expect(inputs.length).toBe(2);
    const add = async (input: HTMLInputElement, name: string) => {
      Object.defineProperty(input, 'files', { configurable: true, value: [new File([new Uint8Array(8)], name, { type: 'image/png' })] });
      await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((r) => setTimeout(r, 5)); });
    };
    await add(inputs[0], 'before.png');
    await add(host.querySelectorAll<HTMLInputElement>('input[type=file]')[1], 'after.png');
    const before = host.querySelector<HTMLImageElement>('img[alt="Before"]')!;
    expect(before).toBeTruthy();
    const frame = before.parentElement!;
    expect(frame.style.width).toBe('600px');
    expect(frame.style.height).toBe('400px');
    await act(async () => { root.unmount(); });
  });
});
