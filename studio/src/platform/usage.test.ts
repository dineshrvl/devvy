import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allTools } from '~/core/registry';
import { answerAsk, maybeSend, noteToolUse, setUsageCounts, usageStatus, useUsageAsk } from './usage';

const builtIn = () => allTools()[0].id;

beforeEach(() => { localStorage.clear(); useUsageAsk.getState().set(false); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); Object.defineProperty(navigator, 'doNotTrack', { value: null, configurable: true }); });

const day = (d: string) => vi.setSystemTime(new Date(`${d}T10:00:00Z`));

describe('usage counts in the desktop and web app', () => {
  it('is off by default: nothing counted, nothing to send', async () => {
    noteToolUse(builtIn());
    const s = await usageStatus();
    expect(s.enabled).toBe(false);
    expect(s.pending).toBeNull();
    expect(s.today).toEqual({});
  });

  it('asks once, after use on 3 different days', () => {
    vi.useFakeTimers();
    day('2026-12-01'); noteToolUse(builtIn());
    day('2026-12-02'); noteToolUse(builtIn());
    expect(useUsageAsk.getState().open).toBe(false);
    day('2026-12-03'); noteToolUse(builtIn());
    expect(useUsageAsk.getState().open).toBe(true);
    answerAsk(false);
    day('2026-12-04'); noteToolUse(builtIn());
    expect(useUsageAsk.getState().open).toBe(false);
  });

  it('never asks with Do Not Track on', () => {
    Object.defineProperty(navigator, 'doNotTrack', { value: '1', configurable: true });
    vi.useFakeTimers();
    for (const d of ['2026-12-01', '2026-12-02', '2026-12-03']) { day(d); noteToolUse(builtIn()); }
    expect(useUsageAsk.getState().open).toBe(false);
  });

  it('counts only built-in tools once on, and sends yesterday once, dropping it if offline', async () => {
    vi.useFakeTimers();
    day('2026-12-01');
    await setUsageCounts(true);
    noteToolUse(builtIn()); noteToolUse(builtIn());
    noteToolUse('my-abc123');            // your own tool: never counted
    expect((await usageStatus()).today).toEqual({ [builtIn()]: 2 });
    const fetchMock = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    vi.stubGlobal('fetch', fetchMock);
    day('2026-12-02');
    const st = await usageStatus();
    expect(st.pending?.counts).toEqual({ '2026-12-01': { [builtIn()]: 2 } });
    expect(await maybeSend()).toBe('failed');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://app.thedevvy.com/api/usage');
    expect(init).toMatchObject({ method: 'POST', mode: 'no-cors', credentials: 'omit' });
    expect((await usageStatus()).pending).toBeNull();
    expect(await maybeSend()).toBe('skipped');
  });

  it('turning it off forgets the counts', async () => {
    await setUsageCounts(true);
    noteToolUse(builtIn());
    await setUsageCounts(false);
    await setUsageCounts(true);
    expect((await usageStatus()).today).toEqual({});
  });
});
