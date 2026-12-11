// The public desktop app's updates: the Rust side reads update.json and installs (src-tauri/src/appupdate.rs).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
let answers: Record<string, () => unknown> = {};
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (cmd: string) => { calls.push(cmd); const a = answers[cmd]; if (!a) throw new Error(`Command ${cmd} not found`); return a(); } }));
let progress: ((e: { payload: { done: number; total?: number } }) => void) | undefined;
vi.mock('@tauri-apps/api/event', () => ({ listen: async (_: string, f: typeof progress) => { progress = f; return () => { progress = undefined; }; } }));

const offer = (installer: unknown) => ({ version: '99.0.24', released: '2026-12-11', notes: 'New', url: 'https://github.com/dineshrvl/devvy/releases/tag/v99.0.24', current: '2.0.0', newer: true, platform: 'windows-x64', installer });
const nsis = { file: 'Devvy-Studio_x64-setup.exe', size: 100, kind: 'nsis' };

describe('desktop updates', () => {
  beforeAll(() => { (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}; });
  afterAll(() => { delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__; });
  beforeEach(() => { calls.length = 0; localStorage.clear(); vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('the page must not fetch'); })); });

  it('reads the release through the app and offers "Update now"', async () => {
    const { useUpdate } = await import('./version');
    answers = { app_update_check: () => offer(nsis) };
    expect(await useUpdate.getState().check(true)).toBe('newer');
    expect(calls).toEqual(['app_update_check']);
    expect(useUpdate.getState().available).toMatchObject({ version: '99.0.24', install: 'app', installer: { kind: 'nsis' } });
  });

  it('offers nothing when the release has no installer for this computer', async () => {
    const { useUpdate } = await import('./version');
    answers = { app_update_check: () => offer(null) };
    expect(await useUpdate.getState().check(true)).toBe('current');
    expect(useUpdate.getState().available).toBeNull();
    expect(useUpdate.getState().latest).toMatchObject({ version: '99.0.24', noInstaller: true });
    answers = { app_update_check: () => null };
    expect(await useUpdate.getState().check(true)).toBe('current');
  });

  it('installs with progress, and reports errors and cancelling in plain words', async () => {
    const { useUpdate } = await import('./version');
    answers = { app_update_check: () => offer(nsis) };
    await useUpdate.getState().check(true);
    let finish!: (v: unknown) => void;
    answers.app_update_install = () => new Promise((r) => { finish = r; });
    const done = useUpdate.getState().install();
    await vi.waitFor(() => expect(calls).toContain('app_update_install'));
    expect(useUpdate.getState().phase).toBe('downloading');
    progress?.({ payload: { done: 50, total: 100 } });
    expect(useUpdate.getState().progress).toEqual({ done: 50, total: 100 });
    finish({ kind: 'restarting', version: '99.0.24' });
    await done;
    expect(useUpdate.getState()).toMatchObject({ phase: 'done', outcome: { kind: 'restarting' } });

    useUpdate.setState({ phase: 'idle', outcome: null });
    answers.app_update_install = () => { throw 'The downloaded installer does not match the release\'s checksum.'; };
    await useUpdate.getState().install();
    expect(useUpdate.getState()).toMatchObject({ phase: 'error', error: expect.stringContaining('checksum') });

    answers.app_update_install = () => { throw 'The download was cancelled.'; };
    await useUpdate.getState().install();
    expect(useUpdate.getState()).toMatchObject({ phase: 'idle', progress: null });
  });

  it('falls back to the website when the app has no update command', async () => {
    const { useUpdate } = await import('./version');
    answers = {};
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ version: '99.0.0', url: 'https://example.com/r' }))));
    expect(await useUpdate.getState().check(true)).toBe('newer');
    expect(useUpdate.getState().available?.install).toBeUndefined();
  });
});
