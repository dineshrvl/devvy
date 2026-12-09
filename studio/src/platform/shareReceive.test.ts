import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), message: vi.fn(), success: vi.fn() }) }));
import { toast } from 'sonner';
import { useStore } from '~/state/store';
import { isShareAddress, receiveSharedLink, resolveShared } from './shareReceive';
import { packShareLink } from './shareLink';
import { isHeld, releaseTab } from './shareHold';

const fragmentOf = (p: Parameters<typeof packShareLink>[0]) => { const r = packShareLink(p); if (!r.ok) throw new Error('too big'); return r.url.slice(r.url.indexOf('#')); };

describe('the share link receiver', () => {
  beforeEach(() => { useStore.setState({ tabs: [], activeTabId: null }); vi.mocked(toast.error).mockClear(); });

  it('only looks at /open#d=…', () => {
    expect(isShareAddress({ pathname: '/open', hash: '#d=abc' })).toBe(true);
    expect(isShareAddress({ pathname: '/open/', hash: '#d=abc' })).toBe(true);
    expect(isShareAddress({ pathname: '/', hash: '#d=abc' })).toBe(false);
    expect(isShareAddress({ pathname: '/open', hash: '#tool=x' })).toBe(false);
  });

  it('keeps only the mode’s own text inputs and valid options', () => {
    const r = resolveShared({ v: 1, t: 'json-formatter', i: { src: '{"a":1}', other: 'dropped' }, o: { style: 'prettier', printWidth: 100, sort: true, nope: 1 } });
    expect(r).toMatchObject({ toolId: 'json-tools', modeId: 'json-formatter', input: { src: '{"a":1}' }, opt: { style: 'prettier', printWidth: 100, sort: true } });
    // A choice that is not offered, a number out of range, the wrong type: dropped.
    const bad = resolveShared({ v: 1, t: 'json-formatter', i: { src: 'x' }, o: { style: 'evil', printWidth: 5, sort: 'yes' } });
    expect(bad).toMatchObject({ opt: {} });
  });

  it('refuses unknown tools, custom screens and empty links', () => {
    expect(resolveShared({ v: 1, t: 'no-such-tool' })).toHaveProperty('error');
    expect(resolveShared({ v: 1, t: 'diff-tool', i: { a: 'x' } })).toHaveProperty('error');
    expect(resolveShared({ v: 1, t: 'json-formatter', i: { nope: 'x' } })).toHaveProperty('error');
  });

  it('opens the tool with the input, held so nothing runs by itself, and clears the address', () => {
    const replace = vi.spyOn(window.history, 'replaceState');
    const hash = fragmentOf({ v: 1, t: 'json-formatter', i: { src: '{"shared":true}' } });
    const tabId = receiveSharedLink({ pathname: '/open', hash, search: '' });
    expect(tabId).toBeTruthy();
    const tab = useStore.getState().tabs.find((t) => t.id === tabId)!;
    expect(tab.toolId).toBe('json-tools');
    expect(tab.values['json-formatter'].input).toEqual({ src: '{"shared":true}' });
    expect(isHeld(tabId!)).toBe(true);
    expect(replace).toHaveBeenCalledWith(null, '', '/');
    releaseTab(tabId!);
  });

  it('says so when a link is damaged, and opens nothing', () => {
    expect(receiveSharedLink({ pathname: '/open', hash: '#d=AAAA', search: '' })).toBeNull();
    expect(toast.error).toHaveBeenCalled();
    expect(useStore.getState().tabs).toHaveLength(0);
  });
});
