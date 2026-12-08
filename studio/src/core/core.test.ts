import { describe, expect, it, beforeEach } from 'vitest';
import { resolveTemplate } from './variables';
import { runMode, withDefaults } from './runner';
import { Idle, type Mode } from './types';
import { allEntries, findEntry, searchEntries } from './registry';
import { api } from '~/platform/api';

const sig = () => new AbortController().signal;

describe('variables', () => {
  const vars = [{ key: 'host', value: 'api.dev' }, { key: 'token', value: 's3cr3t', secret: true }];
  it('replaces known names, with or without spaces', () => {
    expect(resolveTemplate('https://{{host}}/v1?t={{ token }}', vars)).toEqual({ text: 'https://api.dev/v1?t=s3cr3t', missing: [] });
  });
  it('leaves unknown names as written and reports them once', () => {
    expect(resolveTemplate('{{nope}} and {{nope}} and {{host}}', vars)).toEqual({ text: '{{nope}} and {{nope}} and api.dev', missing: ['nope'] });
  });
  it('ignores text without tokens', () => {
    expect(resolveTemplate('{ "a": 1 }', vars).text).toBe('{ "a": 1 }');
  });
});

describe('runner', () => {
  const mode: Mode = {
    id: 't', name: 'T', inputs: [{ id: 'src', kind: 'code' }],
    options: [{ id: 'suffix', label: 'Suffix', kind: 'text', default: '!' }, { id: 'n', label: 'N', kind: 'number', default: 2 }, { id: 'up', label: 'Upper', kind: 'toggle' }],
    run: ({ input, opt }) => {
      if (!input.src) throw new Idle('empty');
      if (input.src === 'boom') throw new Error('bad input');
      return { kind: 'code', value: (opt.up ? input.src.toUpperCase() : input.src).repeat(opt.n) + opt.suffix };
    },
  };
  it('fills option defaults', () => { expect(withDefaults(mode)).toEqual({ suffix: '!', n: 2, up: false }); });
  it('resolves variables in inputs and text options', async () => {
    const r = await runMode(mode, { input: { src: '{{a}}' }, opt: { suffix: '{{b}}{{c}}' }, files: {} }, [{ key: 'a', value: 'x' }, { key: 'b', value: '?' }], api, sig());
    expect(r.output).toEqual({ kind: 'code', value: 'xx?{{c}}' });
    expect(r.missing).toEqual(['c']);
  });
  it('turns a thrown error into an error result, never a rejection', async () => {
    const r = await runMode(mode, { input: { src: 'boom' }, opt: {}, files: {} }, [], api, sig());
    expect(r.error).toBe('bad input');
    expect(r.output).toBeUndefined();
  });
  it('reports empty input as idle, not as an error', async () => {
    const r = await runMode(mode, { input: {}, opt: {}, files: {} }, [], api, sig());
    expect(r.idle).toBe('empty');
    expect(r.error).toBeUndefined();
  });
});

describe('registry', () => {
  it('has unique screen ids', () => {
    const ids = allEntries().filter((e) => e.slug === e.tool.id).map((e) => e.slug);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('finds a mode by its own slug and points at its screen', () => {
    const e = findEntry('json-minifier');
    expect(e?.tool.id).toBe('json-tools');
    expect(e?.mode?.id).toBe('json-minifier');
  });
  it('searches at the granular level', () => {
    const hits = searchEntries('minify');
    expect(hits.some((h) => h.slug === 'json-minifier')).toBe(true);
    expect(searchEntries('zzzz-nothing')).toEqual([]);
  });
  it('ranks a screen above its alias of the same name and lists the screen once', () => {
    const hits = searchEntries('CSV Studio');
    expect(hits[0].slug).toBe('csv-grid');
    expect(hits[0].name).toBe('CSV Studio');
    expect(hits.filter((h) => h.tool.id === 'csv-grid' && !h.mode)).toHaveLength(1);
    // An alias still finds its screen when only the alias matches, under the alias's name.
    const viewer = searchEntries('cron expression builder');
    expect(viewer[0].tool.id).toBe(findEntry('cron-helper')!.tool.id);
    expect(viewer.filter((h) => h.tool.id === viewer[0].tool.id && !h.mode)).toHaveLength(1);
  });
});

describe('saved state', () => {
  beforeEach(() => localStorage.clear());
  it('falls back to defaults when storage is corrupt', async () => {
    localStorage.setItem('devvy-studio-v2', '{not json');
    const { useStore } = await import('~/state/store');
    await useStore.persist.rehydrate();
    expect(useStore.getState().tabs).toEqual([]);
    expect(useStore.getState().envs.length).toBeGreaterThan(0);
  });
  it('drops malformed tabs', async () => {
    localStorage.setItem('devvy-studio-v2', JSON.stringify({ state: { tabs: [null, { id: 'a' }, { id: 'b', toolId: 'json-tools', values: {} }], activeTabId: 'zzz' }, version: 1 }));
    const { useStore } = await import('~/state/store');
    await useStore.persist.rehydrate();
    expect(useStore.getState().tabs.map((t) => t.id)).toEqual(['b']);
    expect(useStore.getState().activeTabId).toBe('b');
  });
  it('opens tabs of a merged screen in the screen that took it over', async () => {
    localStorage.setItem('devvy-studio-v2', JSON.stringify({ state: { tabs: [{ id: 'h', toolId: 'api-client', values: { x: { input: {}, opt: {} } } }, { id: 'j', toolId: 'json-tools', values: {} }], activeTabId: 'h' }, version: 1 }));
    const { useStore } = await import('~/state/store');
    await useStore.persist.rehydrate();
    expect(useStore.getState().tabs.map((t) => [t.id, t.toolId, t.entry])).toEqual([['h', 'rest-api-tester', 'api-client'], ['j', 'json-tools', undefined]]);
    expect(useStore.getState().activeTabId).toBe('h');
  });
});
