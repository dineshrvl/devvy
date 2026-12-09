/**
 * Full screen for Devvy tabs, three ways, each with the same way back:
 * - 'tab': the tab's editor group fills the editor area (VS Code's Maximize Editor Group);
 * - 'window': the window goes full screen and the tab's group fills it;
 * - 'zen': VS Code's Zen Mode (full screen, only the editor).
 *
 * VS Code does not tell extensions whether a group is maximised or the window is full screen, so the
 * mode Devvy entered is remembered here and undone step by step by Exit Full Screen (the tool's header,
 * the tab's title bar and the status bar all offer it). Zen Mode entered from VS Code's own menu is left
 * by the same button (the inZenMode context key shows it).
 *
 * Kept free of the `vscode` module so it can be tested on its own.
 */

export type FullScreenMode = 'off' | 'tab' | 'window' | 'zen';

export const MAXIMIZE_GROUP = 'workbench.action.toggleMaximizeEditorGroup';
export const WINDOW_FULL_SCREEN = 'workbench.action.toggleFullScreen';
export const ZEN = 'workbench.action.toggleZenMode';
export const EXIT_ZEN = 'workbench.action.exitZenMode';

const ENTER: Record<Exclude<FullScreenMode, 'off'>, string[]> = {
  tab: [MAXIMIZE_GROUP],
  window: [WINDOW_FULL_SCREEN, MAXIMIZE_GROUP],
  zen: [ZEN],
};
const LEAVE: Record<Exclude<FullScreenMode, 'off'>, string[]> = {
  tab: [MAXIMIZE_GROUP],
  window: [MAXIMIZE_GROUP, WINDOW_FULL_SCREEN],
  // Exit Zen Mode does nothing when Zen Mode was already left another way (Esc Esc).
  zen: [EXIT_ZEN],
};

/** The VS Code commands that take the window from `from` to `to`. */
export function fullScreenSteps(from: FullScreenMode, to: FullScreenMode): string[] {
  if (from === to) return [];
  return [...(from === 'off' ? [] : LEAVE[from]), ...(to === 'off' ? [] : ENTER[to])];
}

/** What a toggle command does: the mode on, or off when that mode (or another one) is on. */
export function toggled(current: FullScreenMode, mode: Exclude<FullScreenMode, 'off'>): FullScreenMode {
  return current === 'off' ? mode : 'off';
}

export const isMode = (v: unknown): v is FullScreenMode => v === 'off' || v === 'tab' || v === 'window' || v === 'zen';

export const FULL_SCREEN_CHOICES: { mode: Exclude<FullScreenMode, 'off'>; label: string; detail: string }[] = [
  { mode: 'tab', label: '$(screen-full) Maximise this tab', detail: 'The tab fills the editor area; the side bar and other editors are hidden.' },
  { mode: 'window', label: '$(device-desktop) Full screen window', detail: 'The window fills the screen and the tab fills the window.' },
  { mode: 'zen', label: '$(zap) Zen mode', detail: 'Full screen with only the tab: no tabs, side bar or status bar.' },
];
