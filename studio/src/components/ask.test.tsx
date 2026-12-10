import { beforeAll, describe, expect, it } from 'vitest';
import { act } from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { askConfirm, askText, tell } from './ask';

beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });

const dialog = () => document.querySelector('[data-devvy-question]') as HTMLElement | null;
const button = (name: string) => [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === name) as HTMLButtonElement;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe('questions asked in the page', () => {
  it('askConfirm: the confirm button says yes, Cancel says no', async () => {
    let yes: Promise<boolean>;
    await act(async () => { yes = askConfirm({ title: 'Delete "Daily report"?', confirmLabel: 'Delete', danger: true }); });
    await settle();
    expect(dialog()?.textContent).toContain('Delete "Daily report"?');
    await act(async () => button('Delete').click());
    expect(await yes!).toBe(true);
    await settle();
    expect(dialog()).toBeNull();

    let no: Promise<boolean>;
    await act(async () => { no = askConfirm('Discard the changes?'); });
    await settle();
    await act(async () => button('Cancel').click());
    expect(await no!).toBe(false);
  });

  it('askText: gives what was typed, or null', async () => {
    let name: Promise<string | null>;
    await act(async () => { name = askText({ title: 'Folder name', value: 'Reports' }); });
    await settle();
    const input = dialog()!.querySelector('input')!;
    expect(input.value).toBe('Reports');
    await act(async () => button('OK').click());
    expect(await name!).toBe('Reports');

    let none: Promise<string | null>;
    await act(async () => { none = askText('New name'); });
    await settle();
    await act(async () => button('Cancel').click());
    expect(await none!).toBeNull();
  });

  it('a second question answers the first with Cancel', async () => {
    let first: Promise<boolean>, second: Promise<boolean>;
    await act(async () => { first = askConfirm('One?'); second = askConfirm('Two?'); });
    expect(await first!).toBe(false);
    await settle();
    expect(dialog()?.textContent).toContain('Two?');
    await act(async () => button('OK').click());
    expect(await second!).toBe(true);
  });

  it('tell: one OK button', async () => {
    let done: Promise<void>;
    await act(async () => { done = tell('Saved'); });
    await settle();
    expect(button('Cancel')).toBeUndefined();
    await act(async () => button('OK').click());
    await done!;
  });
});

/**
 * VS Code webviews block window.confirm, alert and prompt: they return at once and show nothing.
 * Use askConfirm, askText and tell (./ask.tsx) instead.
 */
describe('no browser dialogs in the app', () => {
  const root = path.resolve(__dirname, '..');
  const files: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(tsx?|jsx?)$/.test(e.name) && !/\.test\.|\.spec\./.test(e.name)) files.push(p);
    }
  };
  walk(root);

  it('nothing calls window.confirm, alert or prompt', () => {
    const found: string[] = [];
    for (const f of files) {
      const text = fs.readFileSync(f, 'utf8');
      // A local function of that name (`const confirm = useConfirm()`) is fine.
      const own = (n: string) => new RegExp(`(const|let|function)\\s+${n}\\b|import\\s*\\{[^}]*\\b${n}\\b[^}]*\\}`).test(text);
      text.split('\n').forEach((line, i) => {
        if (/^\s*(\*|\/\*)/.test(line)) return;
        const code = line.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""').replace(/\/\/.*$/, '');
        for (const m of code.matchAll(/(?<![\w$.])(window\.|globalThis\.|self\.)?(confirm|alert|prompt)\s*\(/g)) {
          if (!m[1] && own(m[2])) continue;
          found.push(`${path.relative(root, f)}:${i + 1}: ${line.trim().slice(0, 120)}`);
        }
      });
    }
    expect(found).toEqual([]);
  });
});
