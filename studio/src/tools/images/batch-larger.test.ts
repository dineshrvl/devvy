import { describe, expect, it } from 'vitest';
import { largerThanOriginal, type Compressed } from './_compress';

const file = (name: string, size: number, type: string) => new File([new Uint8Array(size)], name, { type });
const result = (size: number, ext: string, resized = false): Compressed => ({
  blob: new Blob([new Uint8Array(size)]), ext, width: resized ? 50 : 100, height: 100, srcWidth: 100, srcHeight: 100, engine: 'On this device', encoder: 'libwebp',
});

describe('batch compress: a result larger than its source', () => {
  it('keeps the original web image and says why', () => {
    expect(largerThanOriginal(file('a.avif', 1000, 'image/avif'), result(1900, 'webp'))).toEqual({ keep: true, note: 'The WebP result was larger (+90%), so the original file is kept.' });
  });
  it('leaves smaller results alone', () => {
    expect(largerThanOriginal(file('a.avif', 1000, 'image/avif'), result(900, 'webp'))).toBeNull();
  });
  it('notes the growth but converts a HEIC or a resized image anyway', () => {
    expect(largerThanOriginal(file('a.heic', 1000, 'image/heic'), result(1200, 'jpg'))).toEqual({ keep: false, note: 'Larger than the original (+20%).' });
    expect(largerThanOriginal(file('a.avif', 1000, 'image/avif'), result(1200, 'webp', true))?.keep).toBe(false);
  });
});
