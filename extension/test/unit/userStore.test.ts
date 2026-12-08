import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('vscode', () => ({}));
import { keepExtensionState, STORE_FILE, UserStore } from '../../src/userStore';

const dirs: string[] = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-store-')); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

describe('saved data in the Devvy data folder', () => {
  it('keeps the newer copy of each item, deletions included, on disk', async () => {
    const dir = tmp();
    const a = new UserStore(dir);
    expect(await a.put([{ ns: 'ls', key: 'devvy:rest:collection', value: '[1]', updated: 10 }])).toBe(1);
    expect(await a.put([{ ns: 'ls', key: 'devvy:rest:collection', value: '[0]', updated: 5 }])).toBe(0); // older: ignored
    await a.put([{ ns: 'ls', key: 'devvy:rest:history', value: null, updated: 20 }]);
    // A new extension (a reinstall) reads the same file.
    const b = new UserStore(dir);
    expect(b.list().find((i) => i.key === 'devvy:rest:collection')?.value).toBe('[1]');
    expect(b.list().find((i) => i.key === 'devvy:rest:history')?.value).toBeNull();
    expect(await b.handle({ op: 'get' })).toEqual({ items: b.list() });
  });

  it('writes whole files only, and keeps a damaged file aside instead of losing it', async () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, STORE_FILE), '{not json');
    const s = new UserStore(dir);
    expect(s.list()).toEqual([]);
    expect(fs.readdirSync(dir).some((f) => f.startsWith(`${STORE_FILE}.damaged-`))).toBe(true);
    await Promise.all([1, 2, 3].map((n) => s.put([{ ns: 'ls', key: `k${n}`, value: n, updated: n }])));
    expect(JSON.parse(fs.readFileSync(path.join(dir, STORE_FILE), 'utf8')).items).toHaveProperty(['ls/k3']);
    expect(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('ignores malformed items', async () => {
    const s = new UserStore(tmp());
    expect(await s.handle({ op: 'put', items: [{ ns: 'ls' }, null, { ns: 'ls', key: 'k', value: 1, updated: 1 }] })).toEqual({ saved: 1 });
  });

  it('puts favourites back into an empty VS Code state after a reinstall', async () => {
    const store = new UserStore(tmp());
    await store.put([{ ns: 'vscode-state', key: 'devvy.favoriteTools', value: ['json-formatter'], updated: 1 }]);
    const state = new Map<string, unknown>();
    const context = { globalState: { get: (k: string) => state.get(k), update: async (k: string, v: unknown) => { state.set(k, v); } }, subscriptions: [] as { dispose(): void }[] };
    await keepExtensionState(context as never, ['devvy.favoriteTools', 'devvy.recentlyOpenedTools'], store);
    expect(state.get('devvy.favoriteTools')).toEqual(['json-formatter']);
    context.subscriptions.forEach((d) => d.dispose());
  });
});
