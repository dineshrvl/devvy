import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeAll, expect, it, vi } from 'vitest';

const errors = vi.hoisted(() => [] as string[]);
const big = vi.hoisted(() => ({ bytes: new Uint8Array(0) }));
vi.mock('sonner', () => ({ toast: Object.assign(() => {}, { error: (m: string) => errors.push(m), success: () => {}, message: () => {} }) }));
vi.mock('~/platform/files', async (orig) => ({
  ...(await orig<typeof import('~/platform/files')>()),
  openFile: async () => ({ bytes: big.bytes, ref: { name: 'huge.log', writable: false } }),
}));

beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });

it('refuses a file over the limit when opened with Open, not only when dropped', async () => {
  const { useDocFile, tooLarge } = await import('@/lib/docfile');
  const loaded: string[] = [];
  let doc: ReturnType<typeof useDocFile> | null = null;
  function Probe() {
    doc = useDocFile({ tabId: 't', kind: 'limit-test', value: '', types: [], suggestedName: 'a.txt', maxBytes: 5_000_000, onLoad: (_t, name) => loaded.push(name) });
    return null;
  }
  const root = createRoot(document.createElement('div'));
  act(() => root.render(createElement(Probe)));
  big.bytes = new Uint8Array(6_000_000);
  await act(async () => { await doc!.open(); });
  expect(loaded).toEqual([]);
  expect(errors).toEqual(['huge.log is 6 MB. Files over 5 MB are not opened here.']);
  await act(async () => { await doc!.openDropped(new File([new Uint8Array(5_500_000)], 'dropped.txt')); });
  expect(loaded).toEqual([]);
  expect(errors[1]).toBe('dropped.txt is 5.5 MB. Files over 5 MB are not opened here.');
  big.bytes = new TextEncoder().encode('fine');
  await act(async () => { await doc!.open(); });
  expect(loaded).toEqual(['huge.log']);
  expect(tooLarge('x', 10, undefined)).toBeNull();
  act(() => root.unmount());
});
