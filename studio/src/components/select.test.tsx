import { afterEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Select } from './ui';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null; let host: HTMLElement;
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); });

describe('Select', () => {
  it('shows the label of a choice whose value is empty, as it does for any other choice', () => {
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
    const choices = [{ value: '', label: 'Row' }, { value: 'city', label: 'Distinct value of city' }];
    act(() => root!.render(createElement(Select, { value: '', onChange: () => {}, choices })));
    expect(host.querySelector('button')!.textContent).toBe('Row');
    act(() => root!.render(createElement(Select, { value: 'city', onChange: () => {}, choices })));
    expect(host.querySelector('button')!.textContent).toBe('Distinct value of city');
  });
});
