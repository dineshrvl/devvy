import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { THEMES, resolveTheme } from './themes';
import { useStore } from './store';

const save = (state: object) => localStorage.setItem('devvy-studio-v2', JSON.stringify({ state, version: 1 }));

describe('themes', () => {
  beforeEach(() => localStorage.clear());
  it('every theme other than dark and light has a CSS variable set', () => {
    const css = readFileSync(resolve(__dirname, '../index.css'), 'utf8');
    for (const t of THEMES.filter((x) => x.id !== 'dark' && x.id !== 'light')) expect(css, t.id).toContain(`:root[data-theme="${t.id}"]`);
    expect(THEMES.filter((t) => t.dark).length).toBeGreaterThan(1);
    expect(THEMES.filter((t) => !t.dark).length).toBeGreaterThan(1);
  });
  it('migrates the old dark/light value', async () => {
    save({ theme: 'light' });
    await useStore.persist.rehydrate();
    expect(useStore.getState()).toMatchObject({ appTheme: 'light', activeTheme: 'light', theme: 'light', darkTheme: 'dark', lightTheme: 'light' });
  });
  it('hydrates saved state while the store is created (fresh start-up)', async () => {
    vi.resetModules();
    save({ appTheme: 'ember', focus: ['qa'], focusAsked: true, tabs: [] });
    const fresh = (await import('./store')).useStore.getState();
    expect(fresh).toMatchObject({ appTheme: 'ember', activeTheme: 'ember', darkTheme: 'ember', theme: 'dark', focus: ['qa'] });
  });
  it('drops unknown theme ids', async () => {
    save({ appTheme: 'neon', darkTheme: 'paper', lightTheme: 'midnight' });
    await useStore.persist.rehydrate();
    expect(useStore.getState()).toMatchObject({ appTheme: 'dark', darkTheme: 'dark', lightTheme: 'light' });
  });
  it('picking a theme remembers it as the dark or light one, and the toggle flips between them', async () => {
    save({});
    await useStore.persist.rehydrate();
    const s = () => useStore.getState();
    s().pickTheme('midnight');
    expect(s()).toMatchObject({ activeTheme: 'midnight', theme: 'dark', darkTheme: 'midnight' });
    s().pickTheme('paper');
    expect(s()).toMatchObject({ activeTheme: 'paper', theme: 'light', lightTheme: 'paper', darkTheme: 'midnight' });
    s().toggleTheme();
    expect(s()).toMatchObject({ activeTheme: 'midnight', theme: 'dark' });
    s().toggleTheme();
    expect(s().activeTheme).toBe('paper');
  });
  it('follow system uses the preferred pair', () => {
    expect(resolveTheme('system', { darkTheme: 'ember', lightTheme: 'paper' }, true).id).toBe('ember');
    expect(resolveTheme('system', { darkTheme: 'ember', lightTheme: 'paper' }, false).id).toBe('paper');
  });
  it('keeps a valid focus and drops unknown functions', async () => {
    save({ focus: ['data', 'bogus', 'qa'], focusAsked: true });
    await useStore.persist.rehydrate();
    expect(useStore.getState()).toMatchObject({ focus: ['data', 'qa'], focusAsked: true, treeFocus: false });
  });
});
