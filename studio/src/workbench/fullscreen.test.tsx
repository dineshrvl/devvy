import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { EditorFullScreen } from './ToolFrame';
import { reportWindowState, setHostFullScreen, windowFillsScreen } from '~/platform/host';
import { TooltipProvider } from '@radix-ui/react-tooltip';

let root: Root | null = null, el: HTMLDivElement;
const posted: Record<string, unknown>[] = [];
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  window.__DEVVY_HOST__ = { kind: 'vscode', view: 'tool', tool: 'workflows' };
  window.acquireVsCodeApi = () => ({ postMessage: (m: unknown) => { posted.push(m as Record<string, unknown>); } });
});
afterEach(() => { act(() => root?.unmount()); root = null; el?.remove(); posted.length = 0; act(() => setHostFullScreen('off')); });

function render(narrow = false) {
  el = document.createElement('div'); document.body.appendChild(el);
  root = createRoot(el);
  act(() => root!.render(<TooltipProvider><EditorFullScreen narrow={narrow} /></TooltipProvider>));
  return el.querySelector('button')!;
}

describe('full screen in an editor tab', () => {
  it('says Full screen, and asks the editor how', () => {
    const b = render();
    expect(b.textContent).toBe('Full screen');
    act(() => b.click());
    const req = posted.find((m) => m.type === 'request' && m.method === 'fullscreen');
    expect(req?.params).toEqual({});
  });

  it('says Exit full screen while the editor is full screen, and leaves it', () => {
    const b = render();
    act(() => setHostFullScreen('zen'));
    expect(b.textContent).toBe('Exit full screen');
    act(() => b.click());
    expect(posted.find((m) => m.method === 'fullscreen')?.params).toEqual({ mode: 'exit' });
    act(() => setHostFullScreen('off'));
    expect(b.textContent).toBe('Full screen');
  });

  it('tells the editor when its window starts and stops filling the screen (#36)', async () => {
    vi.useFakeTimers();
    const w = Object.assign(new EventTarget(), { outerWidth: 1280, outerHeight: 800, screen: { width: 1920, height: 1080 } }) as unknown as Window;
    const stop = reportWindowState(w);
    const states = () => posted.filter((m) => m.type === 'windowState').map((m) => m.fullScreen);
    expect(states()).toEqual([false]);
    Object.assign(w, { outerWidth: 1920, outerHeight: 1080 });
    w.dispatchEvent(new Event('resize'));
    w.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(300);
    expect(states()).toEqual([false, true]);
    // VS Code's own Toggle Full Screen (or F11) shrinks the window again.
    Object.assign(w, { outerWidth: 1280, outerHeight: 800 });
    w.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(300);
    expect(states()).toEqual([false, true, false]);
    stop();
    vi.useRealTimers();
    expect(windowFillsScreen({ outerWidth: 0, outerHeight: 0, screen: { width: 0, height: 0 } } as unknown as Window)).toBeUndefined();
  });

  it('is an icon with a name when the header is narrow', () => {
    const b = render(true);
    expect(b.getAttribute('aria-label')).toMatch(/Full screen/);
    expect(b.querySelector('.sr-only')?.textContent).toBe('Full screen');
  });
});
