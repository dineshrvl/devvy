/** Tool access by role in the extension: the rule the app sends, and filtering what the extension lists. */
import { describe, expect, it } from 'vitest';
import { allowedOnly, blockedText, readRule, roleAllows, type ToolAccessRule } from '../../src/access';
import { pageSlug, SETTINGS_SECTIONS, tabTarget } from '../../src/browse';
import type { EntryInfo } from '../../src/core';

const entries: EntryInfo[] = [
  { slug: 'json-tools', name: 'JSON Formatter', tool: 'json-tools', toolName: 'JSON Formatter', category: 'data', description: '' },
  { slug: 'json-formatter', name: 'Format JSON', tool: 'json-tools', toolName: 'JSON Formatter', category: 'data', description: '' },
  { slug: 'hash', name: 'Hash', tool: 'hash', toolName: 'Hash', category: 'security', description: '' },
  { slug: 'case-converter', name: 'Case', tool: 'case-converter', toolName: 'Case', category: 'text', description: '' },
  { slug: 'tool-builder', name: 'Tool Builder', tool: 'tool-builder', toolName: 'Tool Builder', category: 'my-tools', description: '' },
];
const rule = (mode: 'all' | 'allow' | 'block', categories: string[] = [], tools: string[] = []): ToolAccessRule => ({ role: { id: 'r', name: 'Support', mode, categories, tools } });

describe('tool access in the extension', () => {
  it('lists everything with no rule, or with a role that may use every tool', () => {
    expect(allowedOnly(undefined, entries)).toHaveLength(entries.length);
    expect(allowedOnly(rule('all'), entries)).toHaveLength(entries.length);
  });
  it('"block" drops the listed categories and tools, with every mode of a blocked screen', () => {
    expect(allowedOnly(rule('block', ['security'], ['json-tools']), entries).map((e) => e.slug)).toEqual(['case-converter', 'tool-builder']);
  });
  it('"allow" keeps only the listed categories and tools', () => {
    expect(allowedOnly(rule('allow', ['text'], ['hash']), entries).map((e) => e.slug)).toEqual(['hash', 'case-converter']);
    expect(roleAllows(rule('allow'), entries[0])).toBe(false);
  });
  it('works on text modes (Run on Selection) the same way', () => {
    const modes = [{ id: 'json-formatter', tool: 'json-tools', category: 'data' }, { id: 'upper', tool: 'case-converter', category: 'text' }];
    expect(allowedOnly(rule('block', ['data']), modes).map((m) => m.id)).toEqual(['upper']);
  });
  it('takes only a well-formed rule from the app', () => {
    expect(readRule({ role: { id: 'support', name: 'Support', mode: 'block', categories: ['security'], tools: ['json-tools'] } })).toEqual({ role: { id: 'support', name: 'Support', mode: 'block', categories: ['security'], tools: ['json-tools'] } });
    expect(readRule({ role: { id: 'x', name: 'X', mode: 'everything' } })).toBeUndefined();
    expect(readRule({ role: { id: 'x', name: 'X', mode: 'block', tools: ['<script>'] } })).toBeUndefined();
    expect(readRule({ role: { id: 'x', name: 'X', mode: 'block', tools: 'hash' } })).toBeUndefined();
    expect(readRule(undefined)).toBeUndefined();
    expect(readRule({ role: { id: 'x', name: 'X', mode: 'all' } })).toEqual({ role: { id: 'x', name: 'X', mode: 'all', categories: [], tools: [] } });
  });
  it('says why, in the app\'s words', () => {
    expect(blockedText(rule('block'))).toBe("Turned off for your role (Support) by your organisation's tool policy.");
  });
});

describe('My tools and Tool access in Settings', () => {
  it('are sections of the Settings tab, with aliases', () => {
    expect(SETTINGS_SECTIONS).toEqual(['variables', 'connections', 'cloud', 'tools', 'access']);
    for (const s of ['@settings/tools', '@settings/access', 'my-tools', '@my-tools', 'tool-access']) expect(tabTarget(entries, s)?.key).toBe('@settings');
    expect(pageSlug('my-tools')).toBe('@settings/tools');
    expect(pageSlug('tool-access')).toBe('@settings/access');
  });
  it('keeps the Tool Builder a tool of its own, for editing one tool', () => {
    expect(pageSlug('tool-builder')).toBe('tool-builder');
    expect(tabTarget(entries, 'tool-builder')).toMatchObject({ key: 'tool-builder', title: 'Tool Builder' });
  });
});
