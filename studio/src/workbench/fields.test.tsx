/** The options panel of the catalogue tools: long option labels wrap inside their column instead of being cut off. */
import { afterEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { OptionSpec } from '~/core/types';
import { Fields } from './Fields';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null; let host: HTMLElement;
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); });

const LONG = 'When two documents define the same style differently';
const specs = [
  { id: 'a', kind: 'text', label: LONG },
  { id: 'b', kind: 'range', label: 'Unchanged lines to show around changes', min: 0, max: 10 },
  { id: 'c', kind: 'toggle', label: 'Averyveryverylongwordwithoutanyspacesinit', help: 'Help text' },
] as unknown as OptionSpec[];

describe('Fields', () => {
  it('wraps long labels, keeping their full text, and keeps a range value beside its label', () => {
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
    act(() => root!.render(createElement(Fields, { specs, values: { a: '', b: 3, c: false }, onChange: () => {} })));
    const a = host.querySelector('label[for="opt-a"]') as HTMLElement;
    expect(a.textContent).toBe(LONG);
    expect(a.className).not.toContain('truncate');
    expect(a.className).toContain('min-w-0');
    expect(a.className).toContain('[overflow-wrap:anywhere]');
    const b = host.querySelector('label[for="opt-b"]') as HTMLElement;
    expect((b.nextElementSibling as HTMLElement).className).toContain('shrink-0');
    expect(b.nextElementSibling!.textContent).toBe('3');
    const c = host.querySelector('label[for="opt-c"]') as HTMLElement;
    expect(c.className).toContain('min-w-0');
    expect(c.className).toContain('break-words');
  });
});
