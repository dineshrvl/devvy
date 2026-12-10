import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeMessage, encodeMessage, hostedJetbrainsConfig, jetbrainsChannel } from './jetbrains';
import { hasPendingInput, onPendingPick, setPaletteQuery, setPendingInput, takePaletteQuery, takePendingPick } from './pendingPick';

describe('JetBrains bridge messages', () => {
  it('sends bytes as {"$bytes": base64} and back', () => {
    const msg = { type: 'request', id: '1', params: { name: 'a.bin', bytes: new Uint8Array([0, 1, 2, 255]), list: [new Uint8Array([65]).buffer], skip: undefined, fn: () => 1 } };
    const json = JSON.parse(JSON.stringify(encodeMessage(msg)));
    expect(json.params.bytes).toEqual({ $bytes: 'AAEC/w==' });
    expect(json.params.list[0]).toEqual({ $bytes: 'QQ==' });
    expect('skip' in json.params || 'fn' in json.params).toBe(false);
    const back = decodeMessage(json) as typeof msg;
    expect(back.params.bytes).toEqual(new Uint8Array([0, 1, 2, 255]));
    expect(decodeMessage({ $bytes: 'QQ==', other: 1 })).toEqual({ $bytes: 'QQ==', other: 1 });
  });

  it('encodes large files in pieces (no call-stack limit)', () => {
    const big = new Uint8Array(300_000).fill(7);
    const round = decodeMessage(JSON.parse(JSON.stringify(encodeMessage(big)))) as Uint8Array;
    expect(round.length).toBe(300_000);
    expect(round[299_999]).toBe(7);
  });
});

describe('the JetBrains channel', () => {
  afterEach(() => { vi.useRealTimers(); delete window.__devvyJbPost; delete window.__devvyJbReceive; });

  it('posts straight away when the plugin bound its function', () => {
    const sent: string[] = [];
    window.__devvyJbPost = (j) => sent.push(j);
    jetbrainsChannel(window).postMessage({ type: 'ready' });
    expect(sent).toEqual(['{"type":"ready"}']);
  });

  it('queues until the bridge is there (hosted pages), in order', () => {
    vi.useFakeTimers();
    const ch = jetbrainsChannel(window, 15_000);
    ch.postMessage({ type: 'ready' });
    ch.postMessage({ type: 'request', id: 'a', method: 'activeFile' });
    const sent: string[] = [];
    window.__devvyJbPost = (j) => sent.push(j);
    vi.advanceTimersByTime(60);
    expect(sent.map((s) => JSON.parse(s).type)).toEqual(['ready', 'request']);
  });

  it('answers waiting requests with an error when the plugin never comes', async () => {
    vi.useFakeTimers();
    const replies: unknown[] = [];
    const on = (e: MessageEvent) => replies.push(e.data);
    window.addEventListener('message', on);
    const ch = jetbrainsChannel(window, 200);
    ch.postMessage({ type: 'request', id: 'r1', method: 'openDialog' });
    vi.advanceTimersByTime(300);
    ch.postMessage({ type: 'request', id: 'r2', method: 'openDialog' });
    await vi.runAllTimersAsync();
    window.removeEventListener('message', on);
    expect(replies).toEqual([
      { type: 'reply', id: 'r1', ok: false, error: 'Devvy Studio is not running inside the IDE plugin.' },
      { type: 'reply', id: 'r2', ok: false, error: 'Devvy Studio is not running inside the IDE plugin.' },
    ]);
  });

  it("hands the plugin's messages to the page as message events, bytes decoded", () => {
    window.__devvyJbPost = () => undefined;
    jetbrainsChannel(window);
    const got: unknown[] = [];
    const on = (e: MessageEvent) => got.push(e.data);
    window.addEventListener('message', on);
    window.__devvyJbReceive!('{"type":"open","slug":"sheet-vue","file":{"id":"f","bytes":{"$bytes":"QQ=="}}}');
    window.__devvyJbReceive!('not json');
    window.removeEventListener('message', on);
    expect(got).toEqual([{ type: 'open', slug: 'sheet-vue', file: { id: 'f', bytes: new Uint8Array([65]) } }]);
  });

  it('a hosted page is in the IDE only with ?devvy-host=jetbrains, and only in a hosted build', () => {
    expect(hostedJetbrainsConfig('?devvy-host=jetbrains&tool=x', true)).toEqual({ kind: 'jetbrains', view: 'panel', hosted: true });
    expect(hostedJetbrainsConfig('?devvy-host=jetbrains', false)).toBeUndefined();
    expect(hostedJetbrainsConfig('?devvy-host=vscode', true)).toBeUndefined();
  });
});

describe('a tool picked for the selection', () => {
  it('gets the waiting text once', () => {
    const opened: [string, string][] = [];
    onPendingPick((slug, input) => opened.push([slug, input]));
    expect(takePendingPick('json-formatter')).toBe(false);
    setPendingInput('{"a":1}');
    expect(hasPendingInput()).toBe(true);
    expect(takePendingPick('json-formatter')).toBe(true);
    expect(takePendingPick('json-formatter')).toBe(false);
    expect(opened).toEqual([['json-formatter', '{"a":1}']]);
    setPendingInput('x'); setPendingInput(null);
    expect(hasPendingInput()).toBe(false);
    onPendingPick(null);
  });

  it('the search opens with the query once', () => {
    setPaletteQuery('json');
    expect(takePaletteQuery()).toBe('json');
    expect(takePaletteQuery()).toBe('');
  });
});
