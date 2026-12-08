import { afterEach, describe, expect, it } from 'vitest';
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Segmented } from './ui';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null; let host: HTMLElement;
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); });

function Field({ as }: { as?: 'tabs' | 'radio' }) {
  const [v, setV] = useState('b');
  return createElement('div', null,
    createElement('label', { htmlFor: 'opt-x' }, 'Mode'),
    createElement(Segmented, { id: 'opt-x', as, value: v, onChange: setV, items: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C' }] }));
}
const mount = (as?: 'tabs' | 'radio') => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); act(() => root!.render(createElement(Field, { as }))); };
const key = (el: Element, k: string) => act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); });

describe('Segmented', () => {
  it('as a radiogroup: named by its <label htmlFor>, one Tab stop, arrow keys choose', () => {
    mount('radio');
    const group = host.querySelector('[role="radiogroup"]') as HTMLElement;
    const label = host.querySelector('label')!;
    expect(group.getAttribute('aria-labelledby')).toBe(label.id);
    const radios = [...host.querySelectorAll('[role="radio"]')] as HTMLButtonElement[];
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
    expect(radios.map((r) => r.tabIndex)).toEqual([-1, 0, -1]);
    act(() => { label.click(); });
    expect(document.activeElement).toBe(radios[1]);
    key(radios[1], 'ArrowRight');
    expect([...host.querySelectorAll('[role="radio"]')].map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true']);
    expect((document.activeElement as HTMLElement).textContent).toBe('C');
    key(document.activeElement!, 'Home');
    expect((host.querySelector('[aria-checked="true"]') as HTMLElement).textContent).toBe('A');
  });
  it('is a tablist by default', () => {
    mount();
    expect(host.querySelector('[role="tablist"]')).toBeTruthy();
    expect(host.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toBe('B');
  });
});
