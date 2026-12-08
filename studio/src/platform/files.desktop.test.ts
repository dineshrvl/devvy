// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { isScopeError, saveFile } from './files';

vi.mock('sonner', () => ({ toast: { info: vi.fn(), error: vi.fn() } }));
const writeFile = vi.fn();
const save = vi.fn();
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: (...a: unknown[]) => writeFile(...a) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: (...a: unknown[]) => save(...a) }));

// The message tauri-plugin-fs gives for a path outside the scope.
const forbidden = new Error('forbidden path: /home/me/book.xlsx, maybe it is not allowed on the scope for `allow-write-file` permission in your capability file');
const ref = { name: 'book.xlsx', path: '/home/me/book.xlsx', handle: '/home/me/book.xlsx', writable: true };

beforeEach(() => { (window as any).__TAURI_INTERNALS__ = {}; writeFile.mockReset(); save.mockReset(); vi.mocked(toast.info).mockReset(); });
afterEach(() => { delete (window as any).__TAURI_INTERNALS__; });

describe('desktop save to a file picked in an earlier session', () => {
  it('recognises the file-system scope refusal', () => {
    expect(isScopeError(forbidden)).toBe(true);
    expect(isScopeError('forbidden path: /x')).toBe(true);
    expect(isScopeError(new Error('No space left on device'))).toBe(false);
  });

  it('writes in place when access is still granted', async () => {
    writeFile.mockResolvedValue(undefined);
    expect(await saveFile(ref, 'x')).toBe(ref);
    expect(toast.info).not.toHaveBeenCalled();
  });

  it('offers "Pick the file again" instead of an error, and saves to the picked file', async () => {
    writeFile.mockRejectedValueOnce(forbidden).mockResolvedValueOnce(undefined);
    save.mockResolvedValue('/home/me/book.xlsx');
    const p = saveFile(ref, 'x');
    await vi.waitFor(() => expect(toast.info).toHaveBeenCalled());
    const [, opts] = vi.mocked(toast.info).mock.calls[0] as [string, any];
    expect(opts.action.label).toBe('Pick the file again');
    opts.action.onClick();
    expect(await p).toEqual({ name: 'book.xlsx', path: '/home/me/book.xlsx', handle: '/home/me/book.xlsx', writable: true });
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: '/home/me/book.xlsx' }));
    expect(writeFile).toHaveBeenLastCalledWith('/home/me/book.xlsx', new TextEncoder().encode('x'));
  });

  it('resolves to null (cancelled) when the notice is dismissed', async () => {
    writeFile.mockRejectedValue(forbidden);
    const p = saveFile(ref, 'x');
    await vi.waitFor(() => expect(toast.info).toHaveBeenCalled());
    (vi.mocked(toast.info).mock.calls[0][1] as any).onDismiss();
    expect(await p).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it('still reports other write errors', async () => {
    writeFile.mockRejectedValue(new Error('No space left on device'));
    await expect(saveFile(ref, 'x')).rejects.toThrow('No space left');
  });
});
