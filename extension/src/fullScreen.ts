/**
 * Full screen for Devvy tabs, three ways, each with the same way back:
 * - 'tab': the tab's editor group fills the editor area (VS Code's Maximize Editor Group);
 * - 'window': the window goes full screen and the tab's group fills it;
 * - 'zen': VS Code's Zen Mode (full screen, only the editor).
 *
 * VS Code does not tell extensions whether a group is maximised or the window is full screen, so the
 * mode Devvy entered is remembered here and undone step by step by Exit Full Screen (the tool's header,
 * the tab's title bar and the status bar all offer it). Zen Mode entered from VS Code's own menu is left
 * by the same button (the inZenMode context key shows it). When VS Code leaves the mode by its own
 * commands, what can be observed of it (`observed` below) brings the mode back in step, so the
 * header button and the status bar item do not go on saying Exit (#36).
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

/**
 * What VS Code is seen to do under Devvy's mode (#36). VS Code does not report its window state to
 * extensions, so the mode follows what can be observed:
 * - `window`: whether the window fills the screen, as the page in the tab measures it (its outer size
 *   against the screen's). Only a change from filling to not filling counts, so a page that cannot
 *   measure it, or one that measured before the window finished growing, changes nothing.
 * - `otherGroup`: an editor group other than the one Devvy maximised became active, which VS Code
 *   only allows once the maximised group is restored.
 */
export type Observed = { window: { was?: boolean; now: boolean }; zenFullScreen: boolean } | { otherGroup: true };

/** Devvy's mode, and the commands of it that VS Code has already undone by itself (so Exit skips them). */
export interface FullState { mode: FullScreenMode; undone: string[] }
export const OFF: FullState = { mode: 'off', undone: [] };

/** The commands that take the window from `from` to `to`, skipping what VS Code already undid. */
export function stepsFrom(from: FullState, to: FullScreenMode): string[] {
  if (from.mode === to) return [];
  const leave = from.mode === 'off' ? [] : LEAVE[from.mode].filter((c) => !from.undone.includes(c));
  return [...leave, ...(to === 'off' ? [] : ENTER[to])];
}

/** The state after VS Code left (part of) Devvy's mode by its own commands. */
export function observed(state: FullState, seen: Observed): FullState {
  const { mode, undone } = state;
  if ('otherGroup' in seen) {
    if (mode === 'tab') return OFF;
    // Full screen window: the window still fills the screen; Exit only has to leave that.
    if (mode === 'window' && !undone.includes(MAXIMIZE_GROUP)) return { mode, undone: [...undone, MAXIMIZE_GROUP] };
    return state;
  }
  const left = seen.window.was === true && !seen.window.now;
  if (!left) return state;
  // The window left full screen (View: Toggle Full Screen, F11): the group may still be maximised.
  if (mode === 'window') return undone.includes(MAXIMIZE_GROUP) ? OFF : { mode: 'tab', undone: [] };
  // Zen Mode makes the window full screen unless zenMode.fullScreen is off; leaving Zen Mode restores it.
  if (mode === 'zen' && seen.zenFullScreen) return OFF;
  return state;
}

export const isMode =(v: unknown): v is FullScreenMode => v === 'off' || v === 'tab' || v === 'window' || v === 'zen';

export const FULL_SCREEN_CHOICES: { mode: Exclude<FullScreenMode, 'off'>; label: string; detail: string }[] = [
  { mode: 'tab', label: '$(screen-full) Maximise this tab', detail: 'The tab fills the editor area; the side bar and other editors are hidden.' },
  { mode: 'window', label: '$(device-desktop) Full screen window', detail: 'The window fills the screen and the tab fills the window.' },
  { mode: 'zen', label: '$(zap) Zen mode', detail: 'Full screen with only the tab: no tabs, side bar or status bar.' },
];
