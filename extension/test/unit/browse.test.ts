import { describe, expect, it } from 'vitest';
import { categoryName, IN_SETTINGS, iconFile, pageSlug, pickRows, pushRecent, screenEntry, setFavorite, tabTarget, textModeFor, toolContext } from '../../src/browse';
import { bootstrapScript } from '../../src/html';
import type { EntryInfo } from '../../src/core';

const entries: EntryInfo[] = [
  { slug: 'json-tools', name: 'JSON Tools', tool: 'json-tools', toolName: 'JSON Tools', category: 'data', description: 'Format JSON', icon: 'Braces', hue: 200 },
  { slug: 'json-formatter', name: 'Format JSON', tool: 'json-tools', toolName: 'JSON Tools', category: 'data', description: 'Pretty print', icon: 'Braces', hue: 200 },
  { slug: 'base64', name: 'Base64', tool: 'base64', toolName: 'Base64', category: 'developer', description: 'Encode' },
];

describe('tool tabs', () => {
  it('opens a mode in its screen\'s tab, titled with the screen\'s name and icon', () => {
    expect(tabTarget(entries, 'json-formatter')).toEqual({ key: 'json-tools', title: 'JSON Tools', icon: 'Braces', hue: 200 });
    expect(tabTarget(entries, 'json-tools')?.key).toBe('json-tools');
  });
  it('falls back to a plain icon for an older core', () => {
    expect(tabTarget(entries, 'base64')).toMatchObject({ icon: 'Box', hue: 160 });
  });
  it('opens variables, connections and cloud accounts as sections of the one Settings tab', () => {
    expect(tabTarget(entries, '@settings')?.title).toBe('Devvy Settings');
    for (const s of ['@settings/variables', '@settings/connections', '@settings/cloud', '@variables', 'devvy-connections', 'cloud-connections']) {
      expect(tabTarget(entries, s)?.key).toBe('@settings');
    }
    expect(pageSlug('devvy-connections')).toBe('@settings/connections');
    expect(pageSlug('@variables')).toBe('@settings/variables');
    expect(pageSlug('json-tools')).toBe('json-tools');
    expect(tabTarget(entries, '@settings/nope')).toBeUndefined();
    expect(tabTarget(entries, 'nope')).toBeUndefined();
  });
  it('leaves the settings screens out of the tool browser', () => {
    const conn = { slug: 'devvy-connections', name: 'Connections', tool: 'devvy-connections', toolName: 'Connections', category: 'devops', description: '' };
    expect(IN_SETTINGS(conn)).toBe(true);
    expect(IN_SETTINGS(entries[0])).toBe(false);
  });
  it('names icon files the way the build writes them', () => {
    expect(iconFile('Braces', 200, 'dark')).toBe('Braces-200-dark.svg');
  });
  it('keeps the tool a tab shows in its saved state, for restoring it', () => {
    const js = bootstrapScript({ kind: 'vscode', view: 'tool', tool: 'json-formatter' }, true);
    expect(js).toContain('st0.tool = "json-formatter"');
    expect(bootstrapScript({ kind: 'vscode', view: 'panel' }, true)).not.toContain('st0.tool');
  });
});

describe('Devvy view', () => {
  it('keeps recent tools newest first, without repeats, up to a limit', () => {
    expect(pushRecent(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c']);
    expect(pushRecent(['a', 'b'], 'c', 2)).toEqual(['c', 'a']);
  });
  it('adds and removes favourites', () => {
    expect(setFavorite(['a'], 'b', true)).toEqual(['a', 'b']);
    expect(setFavorite(['a', 'b'], 'b', true)).toEqual(['a', 'b']);
    expect(setFavorite(['a', 'b'], 'a', false)).toEqual(['b']);
  });
  it('finds a screen\'s own row', () => {
    expect(screenEntry(entries, 'json-tools')?.slug).toBe('json-tools');
  });
  it('gives rows the context values the menus match (package.json)', () => {
    const when = (re: RegExp, v: string) => re.test(v);
    const notFav = /^devvyTool(?!.*\bfav\b)/, fav = /\bfav\b/, text = /\btext\b/;
    const plain = toolContext({ text: false, fav: false }), textFav = toolContext({ text: true, fav: true });
    expect(when(notFav, plain)).toBe(true);
    expect(when(fav, plain)).toBe(false);
    expect(when(notFav, textFav)).toBe(false);
    expect(when(fav, textFav) && when(text, textFav)).toBe(true);
  });
});

describe('Run on selection from the tool browser', () => {
  const m = (id: string, tool: string) => ({ id, tool, name: id, toolName: tool, category: 'text', description: '', inputs: [{ id: 'src' }], needsBackend: false });
  const modes = [m('base64-encode', 'base64'), m('base64-decode', 'base64'), m('slugify', 'slugify')];
  it('finds a mode by its id, a screen with one text mode, or the choice for a screen with several', () => {
    expect(textModeFor(modes, 'base64-decode')).toMatchObject({ id: 'base64-decode' });
    expect(textModeFor(modes, 'slugify')).toMatchObject({ id: 'slugify' });
    expect((textModeFor(modes, 'base64') as unknown[]).length).toBe(2);
    expect(textModeFor(modes, 'pdf-merge')).toBeUndefined();
  });
});

describe('category names', () => {
  it('shows a category as people read it, not its id', () => {
    expect(categoryName('office')).toBe('Sheets & Office');
    expect(categoryName('data', [{ id: 'data', name: 'Data & Formats' }])).toBe('Data & Formats');
    expect(categoryName('something-new')).toBe('something-new');
  });
});

describe('Search Tools rows (#39)', () => {
  const all = ['a', 'b', 'c'];
  it('puts Favorites and Recent first while nothing is typed', () => {
    expect(pickRows(['a'], ['b'], all, '')).toEqual([
      { separator: 'Favorites' }, { item: 'a' }, { separator: 'Recent' }, { item: 'b' },
      { separator: 'All tools' }, { item: 'a' }, { item: 'b' }, { item: 'c' },
    ]);
  });
  it('lists each tool once while a filter is typed', () => {
    expect(pickRows(['a'], ['b'], all, 'b')).toEqual([{ item: 'a' }, { item: 'b' }, { item: 'c' }]);
    expect(pickRows(['a'], ['b'], all, '   ')).toHaveLength(8);
  });
  it('has no headings without favourites or recent tools', () => {
    expect(pickRows([], [], all, '')).toEqual([{ item: 'a' }, { item: 'b' }, { item: 'c' }]);
  });
});
