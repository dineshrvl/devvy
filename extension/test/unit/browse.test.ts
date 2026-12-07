import { describe, expect, it } from 'vitest';
import { iconFile, pushRecent, screenEntry, setFavorite, tabTarget, toolContext } from '../../src/browse';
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
  it('knows the settings and variables pages, and nothing else', () => {
    expect(tabTarget(entries, '@settings')?.title).toBe('Devvy Settings');
    expect(tabTarget(entries, '@variables')?.key).toBe('@variables');
    expect(tabTarget(entries, 'nope')).toBeUndefined();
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
