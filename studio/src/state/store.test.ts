/** What the app's saved state leaves out: values of secret options (keys, passwords, tokens). */
import { afterEach, describe, expect, it } from 'vitest';
import { secretOptionIds, useStore } from './store';

afterEach(() => { localStorage.clear(); });

describe('secret option values', () => {
  it('knows the marked and the credential-named text options of a mode', () => {
    expect([...secretOptionIds('jwt-inspect')]).toEqual(['key']);
    expect(secretOptionIds('no-such-mode').size).toBe(0);
    expect(secretOptionIds('xlsx-compare').has('key')).toBe(false); // a column name, not a secret
  });

  it('keeps them in memory with the tab but never saves them', async () => {
    const s = useStore.getState();
    s.openEntry('jwt-inspect', { newTab: true });
    const tab = useStore.getState().tabs.at(-1)!;
    const modeId = tab.modeId ?? 'jwt-inspect';
    useStore.getState().patchValues(tab.id, modeId, { input: { src: 'eyJ.x.y' }, opt: { key: 'hmac-signing-key', weak: false } });
    await new Promise((r) => setTimeout(r, 0));
    const saved = localStorage.getItem('devvy-studio-v2') ?? '';
    expect(saved).toContain('eyJ.x.y');
    expect(saved).not.toContain('hmac-signing-key');
    expect(JSON.parse(saved).state.tabs.find((t: { id: string }) => t.id === tab.id).values[modeId].opt).toEqual({ weak: false });
    expect(useStore.getState().tabs.find((t) => t.id === tab.id)!.values[modeId].opt.key).toBe('hmac-signing-key');
    // Taking saved state back (another window wrote it) keeps the value this window holds.
    await useStore.persist.rehydrate();
    expect(useStore.getState().tabs.find((t) => t.id === tab.id)!.values[modeId].opt.key).toBe('hmac-signing-key');
  });
});

describe('recent tools', () => {
  it('lists a screen once, whichever of its names opened it', () => {
    useStore.setState({ recents: [], tabs: [], activeTabId: null });
    const s = useStore.getState();
    s.openEntry('csv-studio'); // the alias "CSV studio"
    s.openEntry('jwt-decoder');
    s.openEntry('jwt-generator');
    s.openEntry('csv-grid'); // CSV Studio itself
    expect(useStore.getState().recents).toEqual(['csv-grid', 'jwt-generator', 'jwt-decoder']);
  });
});
