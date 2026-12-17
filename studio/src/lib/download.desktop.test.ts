/** In the desktop app a download is written into the Downloads folder by the app: its webview cancels download links. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn();
const toast = { success: vi.fn(), error: vi.fn() };
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
vi.mock('sonner', () => ({ toast }));

const { download, downloadText } = await import('./util');
const settle = () => vi.waitFor(() => expect(toast.success.mock.calls.length + toast.error.mock.calls.length).toBeGreaterThan(0));

describe('download in the desktop app', () => {
  beforeEach(() => { (globalThis as Record<string, unknown>).__TAURI_INTERNALS__ = {}; invoke.mockReset(); toast.success.mockReset(); toast.error.mockReset(); });
  afterEach(() => { delete (globalThis as Record<string, unknown>).__TAURI_INTERNALS__; });

  it('hands the bytes and the name to the app, and says where the file went', async () => {
    invoke.mockResolvedValue('/Users/me/Downloads/résumé (1).csv');
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
    downloadText('a,b\n1,2', 'résumé.csv', 'text/csv');
    await settle();
    const [cmd, bytes, options] = invoke.mock.calls[0] as [string, Uint8Array, { headers: Record<string, string> }];
    expect(cmd).toBe('save_download');
    expect(new TextDecoder().decode(bytes)).toBe('a,b\n1,2');
    // The name as hex, since a header cannot carry "é".
    expect(Buffer.from(options.headers['x-file-name'], 'hex').toString('utf8')).toBe('résumé.csv');
    expect(toast.success).toHaveBeenCalledWith('Saved résumé (1).csv to Downloads', { description: '/Users/me/Downloads/résumé (1).csv' });
    expect(click, 'no download link is clicked: the webview would cancel it').not.toHaveBeenCalled();
    click.mockRestore();
  });

  it('says so when the file cannot be written', async () => {
    invoke.mockRejectedValue(new Error('disk full'));
    download(new Blob(['x']), 'out.bin');
    await settle();
    expect(toast.error).toHaveBeenCalledWith('out.bin could not be saved', { description: 'disk full' });
  });
});

describe('download in a browser', () => {
  it('still clicks a download link', () => {
    invoke.mockReset();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    URL.createObjectURL ??= () => 'blob:x'; URL.revokeObjectURL ??= () => {};
    download(new Blob(['x']), 'out.bin');
    expect(click).toHaveBeenCalledTimes(1);
    expect(invoke).not.toHaveBeenCalled();
    click.mockRestore();
  });
});
