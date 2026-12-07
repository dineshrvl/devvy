/**
 * Desktop app: keep running in the background (system tray / menu bar icon) so scheduled workflows
 * keep firing after the window is closed (src-tauri/src/tray.rs). Outside the desktop app there is
 * no such option and these return null / do nothing.
 */
import { isDesktop } from './files';

export interface BackgroundSettings {
  /** Closing the window hides it to the tray while any schedule is on. */
  keepRunning: boolean;
  /** Start the app (hidden, in the tray) when you log in. */
  startAtLogin: boolean;
  /** Whether "start at login" is available in this build. */
  startAtLoginAvailable: boolean;
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(cmd, args);
}

export async function backgroundSettings(): Promise<BackgroundSettings | null> {
  if (!isDesktop()) return null;
  try { return await invoke<BackgroundSettings>('background_settings'); } catch { return null; }
}

export async function setBackgroundSettings(patch: Partial<Pick<BackgroundSettings, 'keepRunning' | 'startAtLogin'>>): Promise<BackgroundSettings | null> {
  if (!isDesktop()) return null;
  return invoke<BackgroundSettings>('set_background_settings', { patch });
}
