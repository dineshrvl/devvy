import { describe, expect, it } from 'vitest';
import { buildPyramid, clampView, frameView, normaliseSelection, parseStamp, peakRange, stamp, tickStep, timeToX, xToTime, zoomView } from './_wave';
import { ASPECTS, aspectRatio, centredRect, dragRect, fitRect, joinMarkers, moveItem, snapToFrame, STUDIO_BY_SLUG, timecode, stripCount } from './_studio';
import { join, seconds } from './_dsp';
import audioStudio from './audio-studio';
import videoStudio from './video-studio';

describe('waveform maths', () => {
  const noise = Float32Array.from({ length: 200_000 }, (_, i) => Math.sin(i * 0.37) * Math.sin(i * 0.0011) * 0.9);
  const brute = (a: number, b: number) => { let lo = Infinity, hi = -Infinity; for (let i = a; i < b; i++) { lo = Math.min(lo, noise[i]); hi = Math.max(hi, noise[i]); } return [lo, hi]; };
  it('reads exact peaks at fine zoom and safe (never smaller) peaks from the pyramid at coarse zoom', () => {
    const pyr = buildPyramid(noise);
    expect(pyr[0].block).toBe(64); expect(pyr.length).toBeGreaterThan(1); expect(pyr.at(-1)!.min.length).toBeLessThanOrEqual(2048);
    expect(peakRange(noise, pyr, 1000, 1040)).toEqual(brute(1000, 1040));                                  // under two blocks: straight from the samples
    for (const [a, b] of [[0, 200_000], [12_345, 60_000], [64, 64 * 40], [150_000, 199_999]]) {
      const [lo, hi] = peakRange(noise, pyr, a, b), [blo, bhi] = brute(a, b);
      expect(lo).toBeLessThanOrEqual(blo); expect(hi).toBeGreaterThanOrEqual(bhi);                          // block edges may widen the range, never narrow it
      expect(lo).toBeGreaterThanOrEqual(-0.9001); expect(hi).toBeLessThanOrEqual(0.9001);
    }
    expect(peakRange(noise, pyr, 64 * 10, 64 * 30)).toEqual(brute(64 * 10, 64 * 30));                      // aligned ranges are exact
    expect(peakRange(noise, pyr, 300_000, 300_010)).toEqual([0, 0]);
    expect(buildPyramid(new Float32Array(0))).toHaveLength(1);
  });
  it('zooms around the pointer and stays inside the audio', () => {
    const v = zoomView({ start: 0, span: 100 }, 4, 0.25, 100);
    expect(v.span).toBe(25); expect(v.start + v.span * 0.25).toBeCloseTo(25, 9);                           // the time under the pointer does not move
    expect(zoomView(v, 1 / 100, 0.5, 100)).toEqual({ start: 0, span: 100 });
    expect(clampView({ start: 95, span: 20 }, 100)).toEqual({ start: 80, span: 20 }); expect(clampView({ start: -5, span: 0 }, 100).span).toBeGreaterThan(0);
    const f = frameView(10, 20, 100);
    expect(f.start).toBeCloseTo(9.2, 6); expect(f.span).toBeCloseTo(11.6, 6); expect(frameView(0, 100, 100)).toEqual({ start: 0, span: 100 });
    expect(xToTime(timeToX(42, v, 800), v, 800)).toBeCloseTo(42, 9);
    expect(normaliseSelection(8, 3, 10)).toEqual([3, 8]); expect(normaliseSelection(-4, 30, 10)).toEqual([0, 10]);
  });
  it('picks readable ruler steps', () => {
    expect(tickStep(600, 900)).toBe(60); expect(tickStep(10, 900)).toBe(1); expect(tickStep(0.2, 900)).toBe(0.02); expect(tickStep(1e6, 100)).toBe(3600);
  });
  it('formats and reads times', () => {
    expect(stamp(65.25)).toBe('1:05.250'); expect(stamp(3725.5, 1)).toBe('1:02:05.5'); expect(stamp(9, 0)).toBe('0:09'); expect(stamp(59.9996)).toBe('1:00.000'); expect(stamp(-3)).toBe('0:00.000');
    expect(parseStamp('83.5')).toBe(83.5); expect(parseStamp('1:23.5')).toBe(83.5); expect(parseStamp('1:02:03')).toBe(3723); expect(parseStamp(' 0:07 ')).toBe(7);
    for (const bad of ['', 'abc', '1:', '1:2:3:4', '-5', '1e3']) expect(parseStamp(bad)).toBeNaN();
    expect(parseStamp(stamp(1234.567))).toBeCloseTo(1234.567, 3);
  });
});

describe('audio editor helpers', () => {
  it('opens the right tool for each slug', () => {
    expect(audioStudio.aliases!.map((a) => STUDIO_BY_SLUG[a.id])).toEqual(['trim', 'fade', 'silence', 'join']);
    expect(typeof audioStudio.view).toBe('function'); expect(audioStudio.category).toBe('media');
  });
  it('reorders a list', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']); expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    const same = ['a', 'b']; expect(moveItem(same, 0, 0)).toBe(same); expect(moveItem(same, 0, 5)).toBe(same); expect(moveItem(same, -1, 0)).toBe(same);
  });
  it('marks the joins where the join really puts them', () => {
    const clip = (sec: number) => ({ sampleRate: 100, channels: [new Float32Array(sec * 100).fill(0.5)] });
    const clips = [clip(4), clip(2), clip(6)], named = clips.map((c, i) => ({ seconds: seconds(c), name: `f${i}` }));
    expect(joinMarkers(named, 0, 0)).toEqual([{ time: 4, label: 'f1' }, { time: 6, label: 'f2' }]);
    expect(joinMarkers(named, 1.5, 0).map((m) => m.time)).toEqual([5.5, 9]);
    const xf = joinMarkers(named, 0, 3).map((m) => m.time);
    expect(xf).toEqual([3, 4]);                                                                             // overlaps are capped at half of the shorter neighbour (1 s)
    expect(seconds(join(clips, 0, 3))).toBe(10); expect(seconds(join(clips, 1.5, 0))).toBe(15);              // and the total agrees with the real join
    expect(joinMarkers(named, 2, 3).map((m) => m.time)).toEqual([6, 10]);                                    // a gap wins over a crossfade, as in join()
    expect(joinMarkers([], 0, 0)).toEqual([]);
  });
});

describe('video editor helpers', () => {
  it('opens trim, crop or the subtitle preview, and no longer needs the backend', () => {
    expect(videoStudio.aliases!.map((a) => a.id)).toEqual(['video-trim', 'video-crop', 'video-subtitle-preview']); expect(videoStudio.needsBackend).toBeUndefined(); expect(videoStudio.usesBackendWhenAvailable).toBe(true);
    expect(typeof videoStudio.view).toBe('function');
    const help = JSON.stringify(videoStudio.help);
    for (const word of ['Engine', 'This device', 'Backend (ffmpeg)', 'keyframes', 'Zoom the timeline', 'Burned in', 'As a track', '1 GB']) expect(help, word).toContain(word);
  });
  it('keeps crop areas inside the frame on even pixels', () => {
    expect(fitRect({ x: -10, y: 5.4, w: 101, h: 3000 }, 1920, 1080)).toEqual({ x: 0, y: 0, w: 102, h: 1080 });
    expect(fitRect({ x: 1900, y: 1000, w: 400, h: 400 }, 1920, 1080)).toEqual({ x: 1520, y: 680, w: 400, h: 400 });
    expect(fitRect({ x: 0, y: 0, w: 999, h: 999 }, 853, 481)).toEqual({ x: 0, y: 0, w: 852, h: 480 });       // odd-sized sources lose one pixel, never gain one
    const r = fitRect({ x: 0, y: 0, w: 1920, h: 1080 }, 1920, 1080, 1);
    expect([r.w, r.h]).toEqual([1080, 1080]);
  });
  it('centres the largest area of a shape', () => {
    expect(centredRect(1920, 1080, 1)).toEqual({ x: 420, y: 0, w: 1080, h: 1080 });
    expect(centredRect(1920, 1080, 9 / 16)).toEqual({ x: 656, y: 0, w: 608, h: 1080 });
    expect(centredRect(1080, 1920, 16 / 9)).toEqual({ x: 0, y: 656, w: 1080, h: 608 });
    expect(centredRect(1280, 720, null)).toEqual({ x: 0, y: 0, w: 1280, h: 720 });
    expect(aspectRatio('original', 1920, 1080)).toBeCloseTo(16 / 9, 9); expect(aspectRatio('free', 1, 1)).toBeNull(); expect(aspectRatio('9:16', 1, 1)).toBe(9 / 16);
    expect(ASPECTS.map((a) => a.value)).toEqual(expect.arrayContaining(['free', 'original', '16:9', '9:16', '1:1', '4:5']));
  });
  it('drags the crop box by its body, edges and corners', () => {
    const start = { x: 100, y: 100, w: 400, h: 200 };
    expect(dragRect(start, 'move', 50, -500, 1920, 1080, null)).toEqual({ x: 150, y: 0, w: 400, h: 200 });
    expect(dragRect(start, 'move', 5000, 5000, 1920, 1080, null)).toEqual({ x: 1520, y: 880, w: 400, h: 200 });
    expect(dragRect(start, 'e', 100, 999, 1920, 1080, null)).toEqual({ x: 100, y: 100, w: 500, h: 200 });
    expect(dragRect(start, 'nw', -40, -60, 1920, 1080, null)).toEqual({ x: 60, y: 40, w: 440, h: 260 });
    const w = dragRect(start, 'w', 1000, 0, 1920, 1080, null);
    expect(w.w).toBe(2); expect(w.x + w.w).toBe(500);                                                        // cannot be dragged inside out; the far edge stays put
    const locked = dragRect(start, 'se', 200, 0, 1920, 1080, 2);
    expect(locked).toEqual({ x: 100, y: 100, w: 600, h: 300 });
    const top = dragRect(start, 'n', 0, -100, 1920, 1080, 2);
    expect([top.w, top.h]).toEqual([600, 300]); expect(top.y + top.h).toBe(300); expect(top.x).toBe(0);      // grows around its centre, clamped to the frame
    const big = dragRect(start, 'se', 9000, 9000, 1920, 1080, 1);
    expect(big.w).toBe(big.h); expect(big.x + big.w).toBeLessThanOrEqual(1920); expect(big.y + big.h).toBeLessThanOrEqual(1080);
  });
  it('snaps to frames and shows timecode', () => {
    expect(snapToFrame(1.02, 25, 10)).toBeCloseTo(1.04, 9); expect(snapToFrame(99, 25, 10)).toBe(10); expect(snapToFrame(-1, 25, 10)).toBe(0); expect(snapToFrame(0.123, 0, 10)).toBe(0.123);
    expect(snapToFrame(1 / 29.97 * 3.4, 29.97, 10)).toBeCloseTo(3 / 29.97, 9);
    expect(timecode(0, 25)).toBe('00:00:00:00'); expect(timecode(3725.48, 25)).toBe('01:02:05:12'); expect(timecode(1.5, 30)).toBe('00:00:01:15'); expect(timecode(2, 0)).toBe('00:00:02:00');
  });
  it('fits thumbnails to the width of the timeline', () => {
    expect(stripCount(800, 56, 16 / 9)).toBe(8);                       // 100 px each
    expect(stripCount(800, 56, 9 / 16)).toBe(25);                      // a vertical video's thumbnails are narrow
    expect(stripCount(200, 56, 16 / 9)).toBe(6); expect(stripCount(6000, 56, 1)).toBe(40);   // never fewer than 6 or more than 40
    expect(stripCount(800, 56, NaN)).toBe(8);
  });
});
