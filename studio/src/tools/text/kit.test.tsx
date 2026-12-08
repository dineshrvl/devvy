import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeAll, expect, it, vi } from 'vitest';

const notes = vi.hoisted(() => [] as string[]);
vi.mock('sonner', () => ({ toast: Object.assign(() => {}, { message: (m: string) => notes.push(m), error: (m: string) => notes.push(m), success: () => {} }) }));

beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });

it('tells the user when a draft is too large to keep, instead of dropping it silently', async () => {
  vi.useFakeTimers();
  try {
    const { MAX_SAVED, usePersisted } = await import('./_kit');
    let set: (v: string) => void = () => {};
    function Probe() { const [, s] = usePersisted('devvy:test:draft', 'small'); set = s; return null; }
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => root.render(createElement(Probe)));
    act(() => { vi.advanceTimersByTime(400); });
    expect(localStorage.getItem('devvy:test:draft')).toBe('"small"');
    act(() => set('x'.repeat(MAX_SAVED + 10)));
    act(() => { vi.advanceTimersByTime(400); });
    expect(localStorage.getItem('devvy:test:draft')).toBeNull();
    expect(notes).toEqual(['This text is too large to keep between visits']);
    // Further edits do not repeat the note; once it fits again it is kept.
    act(() => set('y'.repeat(MAX_SAVED + 10)));
    act(() => { vi.advanceTimersByTime(400); });
    expect(notes).toHaveLength(1);
    act(() => set('fits'));
    act(() => { vi.advanceTimersByTime(400); });
    expect(localStorage.getItem('devvy:test:draft')).toBe('"fits"');
    act(() => root.unmount());
  } finally { vi.useRealTimers(); localStorage.clear(); }
});
