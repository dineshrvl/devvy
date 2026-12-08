/** Key/value output: values wrap between words, and only a long token (a hash, a token) is broken. */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('~/workbench/monaco', () => ({ monaco: {} }));

let root: Root | null = null;
let host: HTMLElement | null = null;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(async () => {
  if (root) await act(async () => { root!.unmount(); });
  host?.remove();
  root = null; host = null;
});

describe('OutputView kv', () => {
  it('wraps the hero and the values at word boundaries instead of splitting words', async () => {
    const { OutputView } = await import('./OutputView');
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(OutputView, { output: { kind: 'kv', hero: true, rows: [
        { label: 'Status', value: 'Valid, expires in a year' },
        { label: 'Signature', value: 'Not checked (add a secret or public key)' },
      ] } }));
    });
    const hero = [...host.querySelectorAll('div')].find((d) => d.textContent === 'Valid, expires in a year')!;
    const value = [...host.querySelectorAll('div')].find((d) => d.textContent === 'Not checked (add a secret or public key)')!;
    for (const el of [hero, value]) {
      expect(el.className).not.toContain('break-all');
      expect(el.className).toContain('[overflow-wrap:anywhere]');
    }
  });
});
