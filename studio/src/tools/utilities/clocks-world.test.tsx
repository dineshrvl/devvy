import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { hourKind, plannerRow, plannerScores, plannerSlots } from './_clocks';
import { CITIES, placeKey, placeOf, searchPlaces } from './_cities';
import { announce, askNotify, flashTitle, notifyHelp, notifyState, wakeAt } from './_notify';
import { zoneOffset, zonedToInstant } from './_dates';
import ClocksView from './_ClocksView';
import CalculatorView from './_CalculatorView';
// These tests import whole screens; under a full parallel run the first import alone can take several seconds.
vi.setConfig({ testTimeout: 30000 });

const ZONES = ['UTC', 'America/New_York', 'America/Los_Angeles', 'Europe/London', 'Europe/Paris', 'Asia/Kolkata', 'Asia/Tokyo', 'Asia/Calcutta', 'Australia/Sydney', 'America/Argentina/Buenos_Aires', 'Pacific/Chatham'];

describe('city search', () => {
  it('finds cities, countries, zones and abbreviations', () => {
    expect(searchPlaces('mumb', ZONES)[0]).toMatchObject({ city: 'Mumbai', zone: 'Asia/Kolkata' });
    expect(searchPlaces('san fr', [...ZONES])[0]).toMatchObject({ city: 'San Francisco', zone: 'America/Los_Angeles' });
    expect(searchPlaces('japan', ZONES)[0]).toMatchObject({ city: 'Tokyo' });
    expect(searchPlaces('PST', ZONES)[0]).toMatchObject({ zone: 'America/Los_Angeles' });
    expect(searchPlaces('ist', ZONES)[0]).toMatchObject({ zone: 'Asia/Kolkata' });
    expect(searchPlaces('chatham', ZONES)[0]).toMatchObject({ zone: 'Pacific/Chatham', city: 'Chatham' }); // not in the city table
    expect(searchPlaces('são paulo', ['America/Sao_Paulo'])[0]).toMatchObject({ city: 'Sao Paulo' });
    expect(searchPlaces('', ZONES)).toEqual([]);
    expect(searchPlaces('zzzz', ZONES)).toEqual([]);
  });
  it('lists a city once and does not depend on how the runtime spells a zone', () => {
    const tokyo = searchPlaces('tokyo', ZONES);
    expect(tokyo.filter((p) => p.zone === 'Asia/Tokyo')).toHaveLength(1);
    expect(searchPlaces('nairobi', [])[0]).toMatchObject({ zone: 'Africa/Nairobi' }); // found from the table even when the zone list is empty
    expect(searchPlaces('kolkata', ['Asia/Calcutta']).map((p) => p.zone)).toContain('Asia/Kolkata'); // runtimes list the old spelling
  });
  it('keeps the chosen city name in the stored key', () => {
    expect(placeKey({ city: 'Mumbai', country: 'India', zone: 'Asia/Kolkata' })).toBe('Asia/Kolkata#Mumbai');
    expect(placeKey({ city: 'Tokyo', country: 'Japan', zone: 'Asia/Tokyo' })).toBe('Asia/Tokyo');
    expect(placeOf('Asia/Kolkata#Mumbai')).toEqual({ zone: 'Asia/Kolkata', label: 'Mumbai' });
    expect(placeOf('America/New_York')).toEqual({ zone: 'America/New_York', label: 'New York' });
  });
  it('maps every city to a zone this runtime accepts', () => {
    const bad = CITIES.filter((c) => { try { new Intl.DateTimeFormat('en', { timeZone: c.zone }); return false; } catch { return true; } }).map((c) => `${c.city}: ${c.zone}`);
    expect(bad).toEqual([]);
  });
});

describe('meeting planner', () => {
  it('classifies hours', () => {
    expect(hourKind(9)).toBe('work'); expect(hourKind(16.5)).toBe('work'); expect(hourKind(17)).toBe('edge');
    expect(hourKind(7)).toBe('edge'); expect(hourKind(22)).toBe('night'); expect(hourKind(3)).toBe('night');
    expect(hourKind(23, 22, 6)).toBe('work'); expect(hourKind(2, 22, 6)).toBe('work'); // a night shift
  });
  it('lays out New York against London and Tokyo on a winter weekday', () => {
    const day = zonedToInstant(2026, 1, 14, 0, 0, 'America/New_York'); // a Wednesday
    const off = (z: string) => (ts: number) => zoneOffset(z, ts);
    const homeOff = zoneOffset('America/New_York', day);
    const ny = plannerRow(day, homeOff, off('America/New_York')), ldn = plannerRow(day, homeOff, off('Europe/London')), tyo = plannerRow(day, homeOff, off('Asia/Tokyo'));
    expect(ny[0]).toMatchObject({ hour: 0, dayShift: 0, kind: 'night' });
    expect(ny[9].kind).toBe('work');
    expect(ldn[9]).toMatchObject({ hour: 14, kind: 'work', dayShift: 0 });
    expect(ldn[20]).toMatchObject({ hour: 1, dayShift: 1 });
    expect(tyo[9]).toMatchObject({ hour: 23, kind: 'night', dayShift: 0 });
    expect(tyo[10]).toMatchObject({ hour: 0, dayShift: 1 });
    const two = plannerScores([ny, ldn]);
    expect(plannerSlots(two, 2)).toEqual([[9, 3]]); // 09:00 to 12:00 New York = 14:00 to 17:00 London
    expect(plannerSlots(plannerScores([ny, ldn, tyo]), 2)).toEqual([]);
    expect(plannerSlots(plannerScores([ny, tyo]), 1)).toEqual([[7, 1], [17, 5]]); // 07:00 (21:00 in Tokyo) and the evening in New York
  });
  it('shows half-hour zones and treats weekends as outside working hours', () => {
    const day = zonedToInstant(2026, 1, 17, 0, 0, 'UTC'); // a Saturday
    const kolkata = plannerRow(day, 0, (ts) => zoneOffset('Asia/Kolkata', ts));
    expect(kolkata[0]).toMatchObject({ hour: 5, minute: 30 });
    expect(kolkata[5].kind).toBe('edge'); // 10:30 on a Saturday
    expect(plannerRow(day, 0, (ts) => zoneOffset('Asia/Kolkata', ts), 9, 17, false)[5].kind).toBe('work');
    expect(plannerScores([])).toEqual(Array(24).fill(0));
  });
});

describe('notifications', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
  it('reports support and explains a block in plain words', async () => {
    vi.stubGlobal('Notification', undefined);
    expect(notifyState()).toBe('unsupported');
    expect(await askNotify()).toBe('unsupported');
    expect(announce('Done', 'x', true)).toBe(false);
    expect(notifyHelp('denied')).toMatch(/blocked/);
    expect(notifyHelp('unsupported')).toMatch(/does not offer/);
    expect(notifyHelp('granted')).toBe('');
  });
  it('asks once, then shows a notification when allowed', async () => {
    const made: { title: string; body?: string }[] = [];
    class Fake { static permission = 'default'; static requestPermission = vi.fn(async () => { Fake.permission = 'granted'; return 'granted'; }); onclick: unknown; constructor(title: string, o?: { body?: string }) { made.push({ title, body: o?.body }); } close() {} }
    vi.stubGlobal('Notification', Fake);
    expect(notifyState()).toBe('default');
    expect(announce('Early', 'x', true)).toBe(false); // not granted yet
    expect(await askNotify()).toBe('granted');
    expect(await askNotify()).toBe('granted');
    expect(Fake.requestPermission).toHaveBeenCalledTimes(1);
    expect(announce('Timer: time is up', '05:00 timer finished.', true)).toBe(true);
    expect(announce('Quiet', 'x', false)).toBe(false); // the user switched notifications off
    expect(made).toEqual([{ title: 'Timer: time is up', body: '05:00 timer finished.' }]);
  });
  it('flashes the tab title and restores it', () => {
    vi.useFakeTimers();
    window.dispatchEvent(new Event('focus')); // ends any flash left by an earlier test
    document.title = 'Devvy';
    flashTitle('Time is up');
    expect(document.title).toBe('Time is up');
    vi.advanceTimersByTime(1000);
    expect(document.title).toBe('Devvy');
    vi.advanceTimersByTime(1000);
    expect(document.title).toBe('Time is up');
    vi.advanceTimersByTime(130000);
    expect(document.title).toBe('Devvy');
  });
  it('wakes at a moment and can be cancelled', () => {
    vi.useFakeTimers();
    const hit = vi.fn(), never = vi.fn();
    wakeAt(Date.now() + 5000, hit);
    const cancel = wakeAt(Date.now() + 5000, never);
    cancel();
    vi.advanceTimersByTime(4000);
    expect(hit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1100);
    expect(hit).toHaveBeenCalledTimes(1);
    expect(never).not.toHaveBeenCalled();
  });
});

describe('views', () => {
  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
    Element.prototype.scrollIntoView ??= () => {};
    HTMLCanvasElement.prototype.getContext = (() => null) as any;
  });
  let root: Root | null = null, host: HTMLDivElement;
  const mount = (node: React.ReactNode) => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); act(() => root!.render(<Tooltip.Provider>{node}</Tooltip.Provider>)); return host; };
  afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; localStorage.clear(); });
  const button = (el: HTMLElement, label: string) => {
    const b = [...el.querySelectorAll('button')].find((x) => x.textContent?.trim() === label || x.getAttribute('aria-label') === label);
    if (!b) throw new Error(`No button "${label}". Have: ${[...el.querySelectorAll('button')].map((x) => x.textContent?.trim() || x.getAttribute('aria-label')).join(' | ')}`);
    return b as HTMLButtonElement;
  };
  const click = (el: HTMLElement, label: string) => act(() => { button(el, label).click(); });
  const type = (input: HTMLInputElement, value: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

  it('adds a city found by search and lays out the planner', () => {
    const el = mount(<ClocksView tabId="t" fullscreen={false} entry="world-clock" />);
    const box = el.querySelector('input[aria-label="Search for a city or time zone"]') as HTMLInputElement;
    type(box, 'mumbai');
    const hit = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Mumbai') && b.textContent.includes('India'))!;
    act(() => hit.click());
    expect(JSON.parse(localStorage.getItem('devvy:clocks:zones')!)).toContain('Asia/Kolkata#Mumbai');
    expect(el.textContent).toContain('Mumbai');
    click(el, 'Meeting planner');
    expect(el.textContent).toContain('Working day starts');
    expect(el.textContent).toContain('Everyone');
    expect(el.textContent).toContain('home');
    expect(el.querySelectorAll('button[title*=" in "]').length).toBeGreaterThanOrEqual(24 * 2);
  });
  it('reopens on the planner when it was showing last time', () => {
    localStorage.setItem('devvy:clocks:worldTab', '"planner"');
    const el = mount(<ClocksView tabId="t" fullscreen={false} entry="world-clock" />);
    // The planner's own controls. ("Selected time" only appears when some hour suits every
    // city, which depends on the zone the test runs in.)
    expect(el.textContent).toContain('Working day starts');
    expect(el.textContent).toContain('Skip weekends');
  });
  it('sounds the countdown when a background tab is woken after the date, even minutes late', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date(2030, 0, 1, 11, 59, 50));
    const shown: string[] = [];
    vi.stubGlobal('Notification', Object.assign(function (this: any, title: string) { shown.push(title); }, { permission: 'granted' }));
    localStorage.setItem('devvy:clocks:target', JSON.stringify({ title: 'Launch', when: '2030-01-01T12:00' }));
    localStorage.setItem('devvy:clocks:notify', 'true');
    localStorage.setItem('devvy:clocks:sound', 'false');
    try {
      mount(<ClocksView tabId="t" fullscreen={false} entry="countdown-timer" />);
      expect(shown).toEqual([]);
      // A background tab's timers barely run: the clock moves on by two minutes and the page is shown again.
      vi.setSystemTime(new Date(2030, 0, 1, 12, 2, 0));
      act(() => { document.dispatchEvent(new Event('visibilitychange')); });
      expect(shown).toEqual(['Launch: it is time']);
      act(() => { document.dispatchEvent(new Event('visibilitychange')); });
      expect(shown).toHaveLength(1);
    } finally { vi.unstubAllGlobals(); vi.useRealTimers(); }
  });
  it('explains when notifications cannot be used', async () => {
    vi.stubGlobal('Notification', undefined);
    const el = mount(<ClocksView tabId="t" fullscreen={false} entry="timer" />);
    const sw = [...el.querySelectorAll('label')].find((l) => l.textContent?.startsWith('Notify'))!.querySelector('button')!;
    await act(async () => { sw.click(); });
    expect(el.textContent).toContain('does not offer notifications');
    vi.unstubAllGlobals();
  });
  it('shows the graph tab with curve inputs and reports a bad expression', () => {
    const el = mount(<CalculatorView tabId="t" fullscreen={false} entry="scientific-calculator-pro" />);
    click(el, 'Graph');
    const inputs = [...el.querySelectorAll('input[aria-label="Function of x"]')] as HTMLInputElement[];
    expect(inputs.map((i) => i.value)).toEqual(['sin(x)', 'x^2 / 4 - 2']);
    expect(el.textContent).toContain('zeros at x =');
    type(inputs[0], 'nope(x)');
    expect(el.textContent).toContain('not a known name');
    click(el, 'Add a curve');
    expect(el.querySelectorAll('input[aria-label="Function of x"]')).toHaveLength(3);
    click(el, 'Calculator');
    click(el, 'Examples');
    act(() => { [...el.querySelectorAll('button')].find((b) => b.textContent?.startsWith('det(A)'))!.click(); });
    expect((el.querySelector('input[aria-label="Expression"]') as HTMLInputElement).value).toBe('det(A)');
  });
});
