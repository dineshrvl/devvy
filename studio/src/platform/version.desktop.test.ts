// The public desktop app's updates: the Rust side reads update.json and installs (src-tauri/src/appupdate.rs).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
let answers: Record<string, () => unknown> = {};
const sent: Record<string, unknown> = {};
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (cmd: string, args?: unknown) => { calls.push(cmd); sent[cmd] = args; const a = answers[cmd]; if (!a) throw new Error(`Command ${cmd} not found`); return a(); } }));
let progress: ((e: { payload: { done: number; total?: number } }) => void) | undefined;
vi.mock('@tauri-apps/api/event', () => ({ listen: async (_: string, f: typeof progress) => { progress = f; return () => { progress = undefined; }; } }));

const offer = (installer: unknown) => ({ version: '99.0.24', released: '2026-12-11', notes: 'New', url: 'https://github.com/dineshrvl/devvy/releases/tag/v99.0.24', current: '2.0.0', newer: true, platform: 'windows-x64', installer });
const nsis = { file: 'Devvy-Studio_x64-setup.exe', size: 100, kind: 'nsis' };

describe('desktop updates', () => {
  beforeAll(() => { (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}; });
  afterAll(() => { delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__; });
  beforeEach(async () => {
    calls.length = 0; localStorage.clear(); vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('the page must not fetch'); }));
    // "Ask first" unless a test chooses Automatic: nothing is downloaded until "Update now".
    (await import('./version')).useUpdate.setState({ auto: false, ready: null, readyOnQuit: false, phase: 'idle', progress: null, error: null, outcome: null, dismissed: null, available: null });
  });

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

  describe('Automatic (downloaded in the background, installed on "Restart to update")', () => {
    it('downloads a new version as soon as it is found, and then only installs it', async () => {
      const { useUpdate, installLabel } = await import('./version');
      useUpdate.setState({ auto: true });
      let finish!: (v: unknown) => void;
      answers = { app_update_check: () => offer(nsis), app_update_download: () => new Promise((r) => { finish = r; }) };
      expect(await useUpdate.getState().check(true)).toBe('newer');
      await vi.waitFor(() => expect(calls).toContain('app_update_download'));
      expect(sent.app_update_download).toEqual({ auto: true });
      expect(useUpdate.getState().phase).toBe('downloading');
      progress?.({ payload: { done: 25, total: 100 } });
      expect(useUpdate.getState().progress).toEqual({ done: 25, total: 100 });
      // A second check while it downloads does not start another download.
      await useUpdate.getState().check(true);
      expect(calls.filter((c) => c === 'app_update_download')).toHaveLength(1);
      finish({ version: '99.0.24', file: 'Devvy-Studio_99.0.24_x64-setup.exe', on_quit: false });
      await vi.waitFor(() => expect(useUpdate.getState().ready).toBe('99.0.24'));
      expect(useUpdate.getState()).toMatchObject({ phase: 'idle', progress: null, readyOnQuit: false, error: null });
      expect(installLabel(useUpdate.getState().available)).toBe('Restart to update');
      // Checking again does not fetch what is already here.
      await useUpdate.getState().check(true);
      expect(calls.filter((c) => c === 'app_update_download')).toHaveLength(1);

      let installed!: (v: unknown) => void;
      answers.app_update_install = () => new Promise((r) => { installed = r; });
      const done = useUpdate.getState().install();
      await vi.waitFor(() => expect(calls).toContain('app_update_install'));
      expect(useUpdate.getState()).toMatchObject({ phase: 'installing', progress: null });
      installed({ kind: 'restarting', version: '99.0.24' });
      await done;
      expect(useUpdate.getState()).toMatchObject({ phase: 'done', outcome: { kind: 'restarting' }, ready: null });
    });

    it('says nothing when the background download fails, and still offers the update', async () => {
      const { useUpdate } = await import('./version');
      useUpdate.setState({ auto: true });
      answers = { app_update_check: () => offer(nsis), app_update_download: () => { throw 'Could not reach github.com.'; } };
      expect(await useUpdate.getState().check(true)).toBe('newer');
      await vi.waitFor(() => expect(calls).toContain('app_update_download'));
      await vi.waitFor(() => expect(useUpdate.getState().phase).toBe('idle'));
      expect(useUpdate.getState()).toMatchObject({ error: null, ready: null, available: { version: '99.0.24' } });
    });

    it('keeps the download when the install fails, so trying again does not fetch it a second time', async () => {
      const { useUpdate } = await import('./version');
      useUpdate.setState({ auto: true });
      answers = { app_update_check: () => offer(nsis), app_update_download: () => ({ version: '99.0.24', on_quit: true }) };
      await useUpdate.getState().check(true);
      await vi.waitFor(() => expect(useUpdate.getState().ready).toBe('99.0.24'));
      expect(useUpdate.getState().readyOnQuit).toBe(true);
      answers.app_update_install = () => { throw 'The installer could not be started.'; };
      await useUpdate.getState().install();
      expect(useUpdate.getState()).toMatchObject({ phase: 'error', ready: '99.0.24', error: expect.stringContaining('could not be started') });
      answers.app_update_install = () => ({ kind: 'opened', version: '99.0.24', path: '/home/me/Downloads/x.deb', platform: 'linux-x64' });
      await useUpdate.getState().install();
      expect(useUpdate.getState()).toMatchObject({ phase: 'done', ready: '99.0.24', outcome: { kind: 'opened' } });
      expect(calls.filter((c) => c === 'app_update_download')).toHaveLength(1);
    });

    it('leaves a version the user hid alone', async () => {
      const { useUpdate } = await import('./version');
      useUpdate.setState({ auto: true, dismissed: '99.0.24' });
      answers = { app_update_check: () => offer(nsis), app_update_download: () => ({ version: '99.0.24' }) };
      await useUpdate.getState().check(true);
      await new Promise((r) => setTimeout(r, 20));
      expect(calls).not.toContain('app_update_download');
    });
  });

  describe('Ask first', () => {
    it('downloads nothing until "Update now", and the choice is remembered and told to the app', async () => {
      const { useUpdate, autoHint } = await import('./version');
      answers = { app_update_check: () => offer(nsis), app_update_download: () => ({ version: '99.0.24' }), app_update_auto: () => false };
      await useUpdate.getState().check(true);
      await new Promise((r) => setTimeout(r, 20));
      expect(calls).toEqual(['app_update_check']);
      expect(useUpdate.getState().available?.platform).toBe('windows-x64');

      useUpdate.getState().setAuto(true);
      expect(localStorage.getItem('devvy.update.auto')).toBe('on');
      await vi.waitFor(() => expect(sent.app_update_auto).toEqual({ on: true }));
      await vi.waitFor(() => expect(useUpdate.getState().ready).toBe('99.0.24'));

      useUpdate.getState().setAuto(false);
      expect(localStorage.getItem('devvy.update.auto')).toBe('off');
      await vi.waitFor(() => expect(sent.app_update_auto).toEqual({ on: false }));
      expect(useUpdate.getState()).toMatchObject({ auto: false, readyOnQuit: false });

      expect(autoHint(false, 'macos-arm64', 'Devvy')).toMatch(/choose when/);
      expect(autoHint(true, 'macos-arm64', 'Devvy')).toMatch(/restart or quit Devvy/);
      expect(autoHint(true, 'windows-x64', 'Devvy')).toMatch(/Restart to update/);
      expect(autoHint(true, 'windows-x64', 'Devvy')).not.toMatch(/quit/);
      expect(autoHint(true, 'linux-x64', 'Devvy')).toMatch(/software installer/);
    });
  });
});
