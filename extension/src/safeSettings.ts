// Settings writes that survive an extension update the window has not caught up with.
//
// When VS Code updates Devvy in the background, the new code can run in a window whose settings
// registry still describes the old version. Writing a setting the old version did not have then fails
// with "Unable to write to User Settings because devvy.x is not a registered configuration". Instead of
// an error, we keep the value in our own storage, use it at once, offer to reload the window, and move
// it into the real setting the next time the extension starts. Nobody has to reinstall.
import * as vscode from 'vscode';

const PREFIX = 'devvy.pendingSetting:';

/** VS Code's error for a setting this window does not know yet. */
export function isUnregisteredSettingError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e ?? '');
  return /not a registered configuration/i.test(msg);
}

/** The storage key for a setting such as ("devvy", "tools.groupBy"). */
export const pendingKey = (section: string, key: string) => `${PREFIX}${section}.${key}`;

/** Split a storage key back into its setting, or undefined for other keys. */
export function parsePendingKey(k: string): { section: string; key: string } | undefined {
  if (!k.startsWith(PREFIX)) return undefined;
  const full = k.slice(PREFIX.length);
  // Sections we write: "devvy" and "devvy.ai"; the key is what follows.
  const section = full.startsWith('devvy.ai.') ? 'devvy.ai' : 'devvy';
  const key = full.slice(section.length + 1);
  return key ? { section, key } : undefined;
}

let state: vscode.Memento & { keys?: () => readonly string[] } | undefined;
let offered = false;

export function initSafeSettings(globalState: vscode.Memento) { state = globalState; }

export function offerReload() {
  if (offered) return;
  offered = true;
  void vscode.window.showInformationMessage(
    'Devvy was updated in the background. Reload this window to finish the update; your choice is kept until then.',
    'Reload Window',
  ).then((a) => { if (a) void vscode.commands.executeCommand('workbench.action.reloadWindow'); });
}

/** Write a user setting. Returns false when it was kept aside because this window does not know it yet. */
export async function writeSetting(section: string, key: string, value: unknown): Promise<boolean> {
  try {
    await vscode.workspace.getConfiguration(section).update(key, value, vscode.ConfigurationTarget.Global);
    if (state?.get(pendingKey(section, key)) !== undefined) await state.update(pendingKey(section, key), undefined);
    return true;
  } catch (e) {
    if (!isUnregisteredSettingError(e) || !state) throw e;
    await state.update(pendingKey(section, key), value === undefined ? null : value);
    offerReload();
    return false;
  }
}

/** Read a setting, preferring a value kept aside by writeSetting. */
export function readSetting<T>(section: string, key: string): T | undefined {
  const kept = state?.get<unknown>(pendingKey(section, key));
  if (kept !== undefined) return (kept === null ? undefined : kept) as T | undefined;
  return vscode.workspace.getConfiguration(section).get<T>(key);
}

/** At start-up: move values kept aside into the real settings, now that this window knows them. */
export async function flushPendingSettings(): Promise<void> {
  const keys = state?.keys?.() ?? [];
  for (const k of keys) {
    const s = parsePendingKey(k);
    if (!s) continue;
    const v = state!.get<unknown>(k);
    try {
      await vscode.workspace.getConfiguration(s.section).update(s.key, v === null ? undefined : v, vscode.ConfigurationTarget.Global);
      await state!.update(k, undefined);
    } catch (e) {
      if (!isUnregisteredSettingError(e)) await state!.update(k, undefined);
    }
  }
}

/** Setting names (without "devvy.") that this version's package.json contributes. */
export function contributedSettings(packageJSON: unknown): string[] {
  const conf = (packageJSON as { contributes?: { configuration?: unknown } })?.contributes?.configuration;
  const list = Array.isArray(conf) ? conf : conf ? [conf] : [];
  const out: string[] = [];
  for (const c of list) for (const k of Object.keys((c as { properties?: object })?.properties ?? {})) if (k.startsWith('devvy.')) out.push(k.slice('devvy.'.length));
  return out;
}

/**
 * At start-up: if this window's settings registry is missing settings this version contributes,
 * the window has not caught up with an update yet. Tell the person straight away, before anything fails.
 */
export function checkWindowKnowsSettings(packageJSON: unknown): boolean {
  const c = vscode.workspace.getConfiguration('devvy');
  const missing = contributedSettings(packageJSON).filter((k) => c.inspect(k) === undefined);
  if (missing.length) offerReload();
  return missing.length === 0;
}
