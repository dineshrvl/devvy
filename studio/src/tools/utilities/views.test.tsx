import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import CalculatorView from './_CalculatorView';
import ClocksView from './_ClocksView';
import SoundView from './_SoundView';
// These tests import whole screens; under a full parallel run the first import alone can take several seconds.
vi.setConfig({ testTimeout: 30000 });

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView ??= () => {};
  HTMLCanvasElement.prototype.getContext = (() => null) as any; // jsdom has no canvas; the views must cope with that
});

let root: Root | null = null, host: HTMLDivElement;
function mount(node: React.ReactNode) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<Tooltip.Provider>{node}</Tooltip.Provider>));
  return host;
}
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; localStorage.clear(); });

const button = (el: HTMLElement, label: string) => {
  const b = [...el.querySelectorAll('button')].find((x) => x.textContent?.trim() === label || x.getAttribute('aria-label') === label);
  if (!b) throw new Error(`No button "${label}". Have: ${[...el.querySelectorAll('button')].map((x) => x.textContent?.trim() || x.getAttribute('aria-label')).join(' | ')}`);
  return b as HTMLButtonElement;
};
const click = (el: HTMLElement, label: string) => act(() => { button(el, label).click(); });

describe('calculator view', () => {
  it('builds an expression from the pad, shows a preview, and records the result', () => {
    const el = mount(<CalculatorView tabId="t" fullscreen={false} entry="scientific-calculator" />);
    const input = el.querySelector('input')!;
    for (const k of ['sin', '3', '0', ')', '+', '2']) click(el, k);
    expect(input.value).toBe('sin(30) + 2');
    expect(el.textContent).toContain('= 2.5'); // degrees by default
    click(el, '=');
    expect(input.value).toBe('');
    expect(el.textContent).toContain('sin(30) + 2');
    expect(JSON.parse(localStorage.getItem('devvy:calculator:history')!)[0]).toMatchObject({ expr: 'sin(30) + 2', result: '2.5' });
    // An operator on an empty line continues from the last answer.
    click(el, '×'); click(el, '4'); click(el, '=');
    expect(el.textContent).toContain('= 10');
    click(el, 'Radians');
    for (const k of ['sin', 'π', ')']) click(el, k);
    expect(input.value).toBe('sin(pi)');
  });
  it('keeps memory and variables, and reports mistakes in plain words', () => {
    const el = mount(<CalculatorView tabId="t" fullscreen={false} />);
    for (const k of ['5', '=']) click(el, k);
    click(el, 'M+'); click(el, 'M+');
    expect(el.textContent).toContain('M = 10');
    click(el, 'M−');
    expect(el.textContent).toContain('M = 5');
    click(el, 'MR'); click(el, '+'); click(el, '1'); click(el, '=');
    expect(el.textContent).toContain('= 6');
    click(el, 'Variables (2)');
    expect(el.textContent).toContain('ans');
    click(el, 'MC');
    expect(el.textContent).not.toContain('M = ');
    click(el, '('); click(el, '2'); click(el, '=');
    expect(el.textContent).toContain('not finished');
    click(el, 'AC');
    expect(el.querySelector('input')!.value).toBe('');
  });
});

describe('clocks view', () => {
  it('opens on the sub-view named by the entry and switches between all of them', () => {
    const el = mount(<ClocksView tabId="t" fullscreen={false} entry="pomodoro-timer" />);
    expect(el.textContent).toContain('25:00');
    expect(el.textContent).toContain('Long break after');
    for (const [tab, text] of [['Stopwatch', '00:00.00'], ['Timer', '05:00'], ['Countdown', 'Time until'], ['World clock', 'UTC'], ['Metronome', 'beats per minute'], ['Pomodoro', 'Focus']] as const) {
      click(el, tab);
      expect(el.textContent, tab).toContain(text);
    }
  });
  it('runs the stopwatch and timer and keeps them when switching away', () => {
    const el = mount(<ClocksView tabId="t" fullscreen={false} entry="stopwatch" />);
    click(el, 'Start');
    click(el, 'Lap');
    expect(el.textContent).toContain('Lap 1');
    expect(JSON.parse(localStorage.getItem('devvy:clocks:stopwatch')!)).toMatchObject({ running: true });
    click(el, 'Timer');
    click(el, '10 min');
    expect(el.textContent).toContain('10:00');
    click(el, 'Start');
    expect(el.textContent).toContain('Ends at');
    click(el, '+1 min');
    click(el, 'Stopwatch •');
    expect(el.textContent).toContain('Lap 1');
    click(el, 'Stop');
    expect(JSON.parse(localStorage.getItem('devvy:clocks:stopwatch')!)).toMatchObject({ running: false, laps: [expect.any(Number)] });
    expect(JSON.parse(localStorage.getItem('devvy:clocks:timer')!)).toMatchObject({ running: true });
    expect(JSON.parse(localStorage.getItem('devvy:clocks:timer')!).total).toBeGreaterThan(659000); // ten minutes plus one, less the moment already run
  });
  it('marks running clocks in the tab bar', () => {
    const el = mount(<ClocksView tabId="t" fullscreen={false} entry="timer" />);
    click(el, 'Start');
    click(el, 'World clock');
    expect(button(el, 'Timer •')).toBeTruthy();
    click(el, 'Timer •');
    expect(el.textContent).toContain('Pause');
    click(el, 'Pause');
    expect(el.textContent).toContain('Resume');
    click(el, 'Metronome');
    click(el, '120');
    expect(el.textContent).toContain('Allegro');
    click(el, 'Start'); // no audio in the test environment: must not throw
  });
});

describe('sound view', () => {
  it('opens on tone or noise and describes the file it will save', () => {
    const el = mount(<SoundView tabId="t" fullscreen={false} entry="noise-generator" />);
    expect(el.textContent).toContain('pink-noise-10s.wav');
    expect(el.textContent).toContain('stereo');
    click(el, 'Brown');
    expect(el.textContent).toContain('brown-noise-10s.wav');
    click(el, 'Tone');
    expect(el.textContent).toContain('tone-440hz-sine-10s.wav');
    expect(el.textContent).toContain('A4');
    click(el, '1 kHz'); click(el, 'Square');
    expect(el.textContent).toContain('tone-1000hz-square-10s.wav');
    click(el, '×2');
    expect(el.textContent).toContain('tone-2000hz');
    click(el, 'Play'); // no audio in the test environment: shows a message instead of throwing
    expect(el.textContent).toContain('cannot play sound');
  });
});
