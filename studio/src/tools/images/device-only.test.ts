import { describe, expect, it, vi } from 'vitest';

const { serverDecode, serverEncode, serverOptimise } = vi.hoisted(() => ({
  serverDecode: vi.fn(async () => null), serverEncode: vi.fn(async () => null), serverOptimise: vi.fn(async () => null),
}));
vi.mock('./_backend', () => ({ serverDecode, serverEncode, serverOptimise, backendMayBeUp: () => true }));

import { bitmapOnDevice, decodeBitmap } from './_canvas';
import { compress } from './_compress';

const tiff = () => new File([new Uint8Array([0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0])], 'scan.tiff', { type: 'image/tiff' });
const heic = () => new File([new Uint8Array(16)], 'photo.heic', { type: 'image/heic' });

describe('"This device only" never uploads', () => {
  it('refuses TIFF and HEIC with a clear message instead of sending them to the backend', async () => {
    await expect(decodeBitmap(tiff(), { deviceOnly: true })).rejects.toThrow(/cannot open TIFF files by itself.*not sent to the Devvy backend/);
    await expect(bitmapOnDevice(heic())).rejects.toThrow(/cannot open HEIC files/);
    expect(serverDecode).not.toHaveBeenCalled();
  });

  it('compress with engine "device" touches no backend route, even for a TIFF', async () => {
    await expect(compress(tiff(), { engine: 'device', format: 'jpg' })).rejects.toThrow(/TIFF/);
    expect(serverDecode).not.toHaveBeenCalled();
    expect(serverEncode).not.toHaveBeenCalled();
    expect(serverOptimise).not.toHaveBeenCalled();
  });

  it('without the setting, a TIFF is offered to the backend to decode', async () => {
    await expect(decodeBitmap(tiff())).rejects.toThrow(/Start the Devvy backend/);
    expect(serverDecode).toHaveBeenCalledTimes(1);
  });
});
