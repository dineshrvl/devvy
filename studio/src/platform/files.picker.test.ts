// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveFileAs } from './files';

afterEach(() => { delete (window as any).showSaveFilePicker; delete (window as any).showOpenFilePicker; vi.restoreAllMocks(); });

describe('saveFileAs when the browser refuses the picker', () => {
  it('downloads instead of failing (a page inside a frame from another site)', async () => {
    const err = Object.assign(new Error("Cross origin sub frames aren't allowed to show a file picker."), { name: 'SecurityError' });
    (window as any).showSaveFilePicker = vi.fn().mockRejectedValue(err);
    (window as any).showOpenFilePicker = vi.fn();
    (URL as any).createObjectURL = vi.fn(() => 'blob:x'); (URL as any).revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const ref = await saveFileAs('book.xlsx', new Uint8Array([1, 2, 3]));
    expect(ref).toEqual({ name: 'book.xlsx', writable: false });
    expect(click).toHaveBeenCalled();
  });

  it('still reports other errors', async () => {
    (window as any).showSaveFilePicker = vi.fn().mockRejectedValue(Object.assign(new Error('disk full'), { name: 'QuotaExceededError' }));
    (window as any).showOpenFilePicker = vi.fn();
    await expect(saveFileAs('book.xlsx', 'x')).rejects.toThrow('disk full');
  });
});
