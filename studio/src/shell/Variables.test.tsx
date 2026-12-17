/** The Variables pane: finding a variable in a long list, and importing variables from a file (core/variableImport.ts). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { useStore } from '~/state/store';
import { VariablesPane } from './Variables';

let host: HTMLDivElement;
let root: Root;
const q = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T>(sel);
const names = () => [...host.querySelectorAll<HTMLInputElement>('input[aria-label="Variable name"]')].map((i) => i.value);
const type = (el: HTMLInputElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await act(() => new Promise((r) => setTimeout(r, 10))); expect(ok()).toBe(true); };
const vars = (n: number) => Array.from({ length: n }, (_, i) => ({ key: i % 2 ? `db_host_${i}` : `api_token_${i}`, value: `v${i}` }));
const show = (list: { key: string; value: string; secret?: boolean }[]) => {
  useStore.setState({ envs: [{ id: 'default', name: 'Default', vars: list }], activeEnvId: 'default' });
  act(() => root.render(<Tooltip.Provider><VariablesPane /></Tooltip.Provider>));
};
const pick = (name: string, text: string) => act(async () => {
  const input = q<HTMLInputElement>('[data-testid="variables-import-file"]')!;
  Object.defineProperty(input, 'files', { configurable: true, value: [new File([text], name)] });
  input.dispatchEvent(new Event('change', { bubbles: true }));
});

describe('Variables: find and import', () => {
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); });

  it('shows the find box from six variables, and filters by a part of the name with a count', async () => {
    show(vars(5));
    expect(q('[data-testid="variables-find"]')).toBeNull();
    show(vars(8));
    const find = q<HTMLInputElement>('[data-testid="variables-find"]')!;
    expect(find.placeholder).toBe('Find among 8 variables');
    await type(find, 'DB_');
    expect(names()).toEqual(['db_host_1', 'db_host_3', 'db_host_5', 'db_host_7']);
    expect(q('[data-testid="variables-find-count"]')!.textContent).toBe('4 shown');
    await type(find, 'nothing-like-it');
    expect(names()).toEqual([]);
    expect(host.textContent).toContain('No variable has “nothing-like-it” in its name.');
    // Filtering only hides rows: the variables are all still there.
    expect(useStore.getState().envs[0].vars).toHaveLength(8);
  });

  it('previews a .env file, then merges it: new names added, same names replaced, secrets marked', async () => {
    show([{ key: 'host', value: 'old' }, { key: 'keep', value: 'k' }]);
    await pick('.env', 'HOST=new.example\nAPI_TOKEN=abc\nEMPTY=\nLATER=CHANGE_ME\n');
    await until(() => !!q('[data-testid="variables-import-preview"]'));
    const preview = q('[data-testid="variables-import-preview"]')!.textContent!;
    expect(preview).toContain('host  replaces the current value');
    expect(preview).toContain('api_token  (secret)');
    expect(host.textContent).toContain('2 empty or placeholder values (such as CHANGE_ME) left out.');
    // Nothing is changed until it is confirmed.
    expect(useStore.getState().envs[0].vars).toHaveLength(2);
    const confirm = q<HTMLButtonElement>('[data-testid="variables-import-confirm"]')!;
    expect(confirm.textContent).toBe('Import 2 variables into Default');
    await act(async () => { confirm.click(); });
    await until(() => !q('[data-testid="variables-import"]'));
    expect(useStore.getState().envs[0].vars).toEqual([
      { key: 'host', value: 'new.example', secret: undefined }, { key: 'keep', value: 'k' }, { key: 'api_token', value: 'abc', secret: true },
    ]);
  });

  it('flattens nested YAML under a prefix, and says so when a file cannot be read', async () => {
    show([]);
    await pick('creds.yaml', 'db:\n  host: h\n  password: p\n');
    await until(() => !!q('[data-testid="variables-import-preview"]'));
    await type(q<HTMLInputElement>('input[aria-label="Name prefix"]')!, 'prod_');
    await until(() => q('[data-testid="variables-import-preview"]')!.textContent!.includes('prod_db_host'));
    expect(q('[data-testid="variables-import-preview"]')!.textContent).toContain('prod_db_password  (secret)');
    await pick('broken.json', '{"a": ');
    await until(() => !!q('[data-testid="variables-import-error"]'));
    expect(q<HTMLButtonElement>('[data-testid="variables-import-confirm"]')!.disabled).toBe(true);
    expect(useStore.getState().envs[0].vars).toEqual([]);
  });
});
