import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCues, clock, cueAt, editSegment, joinWords, parseStyle, presetOf, PRESETS, spread, stampOf, toSrt, toText, toVtt, wordsBetween, wordsOf, type Transcript, type Word } from './_captions';
import { applyRanking, rankPrompt } from './_aiRank';
import { segmentsFor, type Candidate } from './_speech';
import { cropFrac, readClipsState } from './_AutoClipsView';
import { readCaptionsState } from './_AutoCaptionsView';

// The same transcript and expected files the engine's tests use (backend/tests/test_captions_clips.py): the
// app and the engine must cut captions the same way, so the transcript shown matches the files burned in.
const FIX = resolve(__dirname, '../../../../backend/tests/fixtures/captions');
const talk = JSON.parse(readFileSync(`${FIX}/talk.json`, 'utf8')) as Transcript;
const w = (text: string, start: number, end: number): Word => ({ text, start, end });

describe('captions match the engine', () => {
  it('builds the same SRT and WebVTT as the engine from a real transcript', () => {
    const cues = buildCues(wordsOf(talk.segments));
    expect(toSrt(cues)).toBe(readFileSync(`${FIX}/talk.srt`, 'utf8'));
    expect(toVtt(cues)).toBe(readFileSync(`${FIX}/talk.vtt`, 'utf8'));
  });

  it('keeps lines short, at most two, and never overlaps cues', () => {
    const cues = buildCues(wordsOf(talk.segments), { maxChars: 32, maxLines: 2 });
    for (const c of cues) {
      expect(c.lines.length).toBeLessThanOrEqual(2);
      for (const l of c.lines) if (l.length > 1) expect(joinWords(l).length).toBeLessThanOrEqual(32);
    }
    cues.slice(1).forEach((c, i) => expect(c.start).toBeGreaterThanOrEqual(cues[i].end - 1e-9));
  });

  it('formats times like the engine, including rounding', () => {
    expect(clock(0)).toBe('00:00:00,000');
    expect(clock(3661.5)).toBe('01:01:01,500');
    expect(clock(0.0125, '.')).toBe('00:00:00.012');
    expect(stampOf(65.34)).toBe('1:05.3');
    expect(stampOf(3700)).toBe('1:01:40.0');
  });

  it('escapes text for WebVTT and splits at sentence ends', () => {
    const cues = buildCues([w('Tom', 0, 0.4), w('&', 0.4, 0.6), w('<Jerry>.', 0.6, 1), w('Next', 1.1, 1.5), w('one.', 1.5, 2)]);
    expect(cues).toHaveLength(2);
    expect(toVtt(cues)).toContain('Tom &amp; &lt;Jerry&gt;.');
  });

  it('spreads words over a segment that has none, and finds the word being said', () => {
    const words = spread('one two three', 0, 3);
    expect(words.map((x) => x.text)).toEqual(['one', 'two', 'three']);
    expect(words[2].end).toBe(3);
    const cues = buildCues(words);
    expect(cueAt(cues, 2.5)?.word).toBe(2);
    expect(cueAt(cues, 99)).toBeNull();
  });

  it('keeps word times when an edit leaves the words alone, and spreads them otherwise', () => {
    const seg = talk.segments[0];
    expect(editSegment(seg, `  ${seg.text} `).words).toEqual(seg.words);
    const e = editSegment(seg, 'Welcome back, everyone!');
    expect(e.text).toBe('Welcome back, everyone!');
    expect(e.words!.map((x) => x.text)).toEqual(['Welcome', 'back,', 'everyone!']);
    expect(e.words![0].start).toBe(seg.start);
    expect(e.words!.at(-1)!.end).toBeCloseTo(seg.end);
  });

  it('cuts words to a clip and shifts them to start at 0', () => {
    const words = wordsOf(talk.segments);
    const part = wordsBetween(words, 10, 20);
    expect(part[0].start).toBeGreaterThanOrEqual(0);
    expect(part.at(-1)!.end).toBeLessThanOrEqual(10.001);
    expect(segmentsFor(talk.segments, 10, 20).every((s) => s.end > 10 && s.start < 20)).toBe(true);
  });

  it('writes plain text with and without times', () => {
    expect(toText(talk.segments.slice(0, 1))).toMatch(/^\[00:00:00\] Welcome back to the show!/);
    expect(toText(talk.segments.slice(0, 1), false)).toBe('Welcome back to the show!\n');
  });
});

describe('caption styles', () => {
  it('clamps a saved style and recognises presets', () => {
    const s = parseStyle({ size: 99, position: 'sideways', max_chars: 3, lines: 7, color: 'red', mode: 'karaoke' });
    expect(s.size).toBe(15);
    expect(s.position).toBe('bottom');
    expect(s.max_chars).toBe(8);
    expect(s.lines).toBeLessThanOrEqual(3);
    expect(s.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(s.mode).toBe('karaoke');
    for (const p of PRESETS) expect(presetOf(parseStyle(p.style))).toBe(p.id);
  });

  it('restores saved screens and ignores junk', () => {
    expect(readCaptionsState({ model: 'huge', language: 'xx-YY-zz', transcript: 'nope' })).toEqual({});
    expect(readCaptionsState({ model: 'base', language: 'fr', transcript: talk }).model).toBe('base');
    const c = readClipsState({ target: 200, count: 0, aspect: '1:1', clips: [{ id: 'a', start: 5, end: 2 }, { id: 'b', start: 1, end: 20, selected: 1, position: 3 }] });
    expect(c.target).toBe(60);
    expect(c.count).toBe(1);
    expect(c.aspect).toBe('1:1');
    expect(c.clips).toHaveLength(1);
    expect(c.clips![0]).toMatchObject({ id: 'b', selected: true, position: 1, reasons: [] });
  });
});

describe('crop frame for a shape', () => {
  it('keeps the full height of a wide video for 9:16 and moves with the position', () => {
    const left = cropFrac(1920, 1080, '9:16', 0), mid = cropFrac(1920, 1080, '9:16', 0.5), right = cropFrac(1920, 1080, '9:16', 1);
    expect(mid.h).toBe(1);
    expect(mid.w).toBeCloseTo((1080 * 9 / 16) / 1920);
    expect(left.x).toBe(0);
    expect(right.x + right.w).toBeCloseTo(1);
    expect(mid.x).toBeCloseTo((1 - mid.w) / 2);
  });
  it('crops top and bottom of a tall video for 16:9 and leaves the source shape alone', () => {
    const f = cropFrac(1080, 1920, '16:9', 0.5);
    expect(f.w).toBe(1);
    expect(f.h).toBeCloseTo((1080 * 9 / 16) / 1920);
    expect(cropFrac(1920, 1080, 'source', 0.2)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(cropFrac(0, 0, '1:1', 0.5)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
});

describe('Rank with AI', () => {
  const cand = (id: string, text: string): Candidate => ({ id, rank: 0, start: 0, end: 30, duration: 30, score: 50, reasons: [], text, hook: null, keywords: [], words_per_second: 2, parts: {} });
  const cands = [cand('a', 'first'), cand('b', 'second'), cand('c', 'x'.repeat(2000))];

  it('sends only the text, cut short, and the topics', () => {
    const p = rankPrompt(cands, ['pricing']);
    expect(p).toContain('pricing');
    expect(p).toContain('"id":"a"');
    expect(p).not.toContain('x'.repeat(1000));
  });

  it('orders by the reply, keeps any it left out, and ignores unknown or repeated ids', () => {
    const { ordered, reasons } = applyRanking(cands, { ranking: [{ id: 'c', reason: 'Strong hook' }, { id: 'zzz' }, { id: 'c' }, { id: 'a', reason: ' ' }] });
    expect(ordered.map((c) => c.id)).toEqual(['c', 'a', 'b']);
    expect(reasons).toEqual({ c: 'Strong hook' });
    expect(() => applyRanking(cands, { nope: 1 })).toThrow(/ranking/);
  });
});
