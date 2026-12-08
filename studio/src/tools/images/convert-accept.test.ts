import { describe, expect, it } from 'vitest';
import tool from './convert';

const acceptOf = (id: string) => {
  const m = tool.modes!.find((x) => x.id === id)!;
  const input = m.inputs![0] as { accept?: string };
  return (input.accept ?? '').split(',');
};

describe('image converter accepted types', () => {
  it('JPG to PNG and JPG to WebP take iPhone HEIC photos like Image Converter does', () => {
    for (const id of ['image-convert', 'jpg-to-png', 'jpg-to-webp']) {
      expect(acceptOf(id), id).toEqual(expect.arrayContaining(['.heic', '.heif']));
    }
    expect(acceptOf('jpg-to-png')).toEqual(expect.arrayContaining(['image/jpeg', '.jpg']));
  });
});
