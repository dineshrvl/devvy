import { describe, expect, it } from 'vitest';
import { PRESETS, encodeUnder, layerBox, makeTemplate, photoLayer, presetForEntry, reviveDesign } from './_compose';
import { findEntry } from '~/core/registry';

describe('thumbnails and covers', () => {
  it('has the creator sizes with their file limits', () => {
    expect(PRESETS.find((p) => p.id === 'youtube-thumbnail-image')).toMatchObject({ w: 1280, h: 720, maxBytes: 2_000_000 });
    expect(presetForEntry('podcast-cover-maker')).toMatchObject({ w: 3000, h: 3000 });
    expect(presetForEntry('twitch-banner-maker')).toMatchObject({ w: 1200, h: 480 });
    expect(presetForEntry('facebook-cover-maker')).toMatchObject({ w: 1640, h: 624 });
    expect(presetForEntry('youtube-thumbnail-maker').id).toBe('youtube-thumbnail-image');
    for (const id of ['youtube-thumbnail-maker', 'podcast-cover-maker', 'twitch-banner-maker', 'facebook-cover-maker']) expect(findEntry(id)?.tool.id, id).toBe('social-images');
    const t = makeTemplate('yt-face');
    expect(t.overlay).toBe('left');
    expect(t.layers.some((l) => l.type === 'shape' && l.shape === 'ring')).toBe(true);
    expect(t.layers.some((l) => l.type === 'text' && l.font === 'anton' && l.stroke > 0)).toBe(true);
  });

  it('keeps a download under the 2 MB budget by lowering quality', async () => {
    // A fake encoder: 3 MB at full quality, shrinking with quality.
    const calls: number[] = [];
    const enc = async (q: number) => { calls.push(q); return new Blob([new Uint8Array(Math.round(3_000_000 * q))]); };
    const r = await encodeUnder(enc, 2_000_000);
    expect(r.fits).toBe(true);
    expect(r.blob.size).toBeLessThanOrEqual(2_000_000);
    expect(r.quality).toBeGreaterThan(0.6); // the best quality that fits, not the floor
    expect(calls.length).toBeLessThanOrEqual(8);
    expect(await encodeUnder(async () => new Blob([new Uint8Array(10)]), 2_000_000)).toMatchObject({ fits: true, quality: 0.92 });
    const huge = await encodeUnder(async (q) => new Blob([new Uint8Array(Math.round(9_000_000 * q))]), 2_000_000);
    expect(huge).toMatchObject({ fits: false, quality: 0.4 });
  });

  it('boxes photo layers and leaves them out of a saved design', () => {
    const p = photoLayer({ x: 50, y: 50, w: 50, aspect: 2 });
    expect(layerBox(() => 0, p, 1000, 1000)).toEqual({ x: 250, y: 0, w: 500, h: 1000 });
    expect(reviveDesign({ layers: [p, { type: 'text', text: 'x' }] }).layers.map((l) => l.type)).toEqual(['text']);
  });
});
