import { describe, expect, it } from 'vitest';
import { advance, clampWpm, clock, jumpTarget, keyAction, paragraphs, pixelsPerSecond, readingSeconds, SAMPLE_SCRIPT, wordCount, wpmFor } from './_prompter';
import { findEntry } from '~/core/registry';

describe('teleprompter maths', () => {
  it('counts words but not [cue] notes', () => {
    expect(wordCount('Hello there, friend. [pause] Next — line!')).toBe(5);
    expect(wordCount('')).toBe(0);
    expect(wordCount(SAMPLE_SCRIPT)).toBeGreaterThan(20);
  });

  it('reading time and scroll speed follow the pace', () => {
    expect(readingSeconds(300, 150)).toBe(120);
    expect(readingSeconds(10, 0)).toBe(0);
    // 300 words at 150 wpm = 120 s to scroll 2400 px = 20 px/s
    expect(pixelsPerSecond(150, 300, 2400)).toBe(20);
    expect(pixelsPerSecond(300, 300, 2400)).toBe(40);
    expect(pixelsPerSecond(150, 0, 2400)).toBe(0);
    expect(wpmFor(20, 300, 2400)).toBe(150);
  });

  it('advance moves by speed and time and stops at the end', () => {
    expect(advance(0, 20, 500, 1000)).toBe(10);
    expect(advance(995, 20, 1000, 1000)).toBe(1000);
    expect(advance(5, -100, 1000, 1000)).toBe(0);
    expect(clampWpm(10)).toBe(40); expect(clampWpm(999)).toBe(400); expect(clampWpm(151.4)).toBe(151);
    expect(clock(65)).toBe('1:05'); expect(clock(3665)).toBe('1:01:05');
  });

  it('maps keyboard, remote and pedal keys', () => {
    expect(keyAction({ key: ' ' })).toBe('toggle');
    expect(keyAction({ key: 'b' })).toBe('toggle');
    expect(keyAction({ key: 'PageDown' })).toBe('forward');
    expect(keyAction({ key: 'PageUp' })).toBe('back');
    expect(keyAction({ key: 'ArrowUp' })).toBe('faster');
    expect(keyAction({ key: 'ArrowDown' })).toBe('slower');
    expect(keyAction({ key: 'F5' })).toBe('fullscreen');
    expect(keyAction({ key: 'm' })).toBe('mirror');
    expect(keyAction({ key: 'Escape' })).toBe('stop');
    expect(keyAction({ key: 'r', ctrlKey: true })).toBeNull();
    expect(keyAction({ key: 'q' })).toBeNull();
  });

  it('jumps between paragraphs', () => {
    const tops = [0, 300, 700];
    expect(jumpTarget(100, tops, 1)).toBe(300);
    expect(jumpTarget(300, tops, 1)).toBe(700);
    expect(jumpTarget(800, tops, 1)).toBe(800);
    expect(jumpTarget(500, tops, -1)).toBe(300);
    expect(jumpTarget(301, tops, -1)).toBe(0);
    expect(paragraphs('a\n\n\nb\r\n\r\nc')).toEqual(['a', 'b', 'c']);
  });

  it('teleprompter pages resolve', () => {
    for (const id of ['teleprompter', 'teleprompter-online', 'script-scroller', 'mirror-teleprompter']) expect(findEntry(id)?.tool.id, id).toBe('teleprompter');
  });
});
