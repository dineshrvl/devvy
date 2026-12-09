import { describe, expect, it } from 'vitest';
import { EXIT_ZEN, MAXIMIZE_GROUP, OFF, WINDOW_FULL_SCREEN, ZEN, fullScreenSteps, isMode, observed, stepsFrom, toggled, FULL_SCREEN_CHOICES } from '../../src/fullScreen';
import { isFromApp } from '../../src/protocol';

describe('full screen', () => {
  it('enters and leaves each mode with the commands that undo each other', () => {
    expect(fullScreenSteps('off', 'tab')).toEqual([MAXIMIZE_GROUP]);
    expect(fullScreenSteps('tab', 'off')).toEqual([MAXIMIZE_GROUP]);
    expect(fullScreenSteps('off', 'window')).toEqual([WINDOW_FULL_SCREEN, MAXIMIZE_GROUP]);
    expect(fullScreenSteps('window', 'off')).toEqual([MAXIMIZE_GROUP, WINDOW_FULL_SCREEN]);
    expect(fullScreenSteps('off', 'zen')).toEqual([ZEN]);
    // Leaving Zen Mode cannot turn it back on when the user already left it with Esc Esc.
    expect(fullScreenSteps('zen', 'off')).toEqual([EXIT_ZEN]);
  });

  it('switches from one mode to another by leaving the first', () => {
    expect(fullScreenSteps('tab', 'zen')).toEqual([MAXIMIZE_GROUP, ZEN]);
    expect(fullScreenSteps('zen', 'window')).toEqual([EXIT_ZEN, WINDOW_FULL_SCREEN, MAXIMIZE_GROUP]);
    expect(fullScreenSteps('tab', 'tab')).toEqual([]);
    expect(fullScreenSteps('off', 'off')).toEqual([]);
  });

  it('a toggle turns its mode on, and any mode off', () => {
    expect(toggled('off', 'window')).toBe('window');
    expect(toggled('window', 'window')).toBe('off');
    expect(toggled('zen', 'tab')).toBe('off');
  });

  describe('follows VS Code when it leaves full screen by its own commands (#36)', () => {
    const win = (was: boolean | undefined, now: boolean, zenFullScreen = true) => ({ window: { was, now }, zenFullScreen });
    const st = (mode: 'off' | 'tab' | 'window' | 'zen', undone: string[] = []) => ({ mode, undone });

    it('a maximised tab is restored when another editor group becomes active', () => {
      expect(observed(st('tab'), { otherGroup: true })).toEqual(OFF);
      expect(observed(st('zen'), { otherGroup: true })).toEqual(st('zen'));
    });

    it('a full screen window whose group was restored only has the window left to undo', () => {
      const s = observed(st('window'), { otherGroup: true });
      expect(s).toEqual(st('window', [MAXIMIZE_GROUP]));
      expect(stepsFrom(s, 'off')).toEqual([WINDOW_FULL_SCREEN]);
      // Then the window leaves full screen too: nothing is left on.
      expect(observed(s, win(true, false))).toEqual(OFF);
    });

    it('a full screen window that left full screen is still a maximised tab', () => {
      const s = observed(st('window'), win(true, false));
      expect(s).toEqual(st('tab'));
      expect(stepsFrom(s, 'off')).toEqual([MAXIMIZE_GROUP]);
    });

    it('Zen Mode left with Esc Esc turns off when Zen Mode filled the screen', () => {
      expect(observed(st('zen'), win(true, false))).toEqual(OFF);
      expect(observed(st('zen'), win(true, false, false))).toEqual(st('zen'));
    });

    it('ignores a measurement that is not a change from filling the screen', () => {
      expect(observed(st('window'), win(undefined, false))).toEqual(st('window'));
      expect(observed(st('window'), win(false, false))).toEqual(st('window'));
      expect(observed(st('window'), win(false, true))).toEqual(st('window'));
      expect(observed(OFF, win(true, false))).toEqual(OFF);
    });

    it('accepts the page\'s window measurement and nothing malformed', () => {
      expect(isFromApp({ type: 'windowState', fullScreen: false })).toBe(true);
      expect(isFromApp({ type: 'windowState', fullScreen: 'yes' })).toBe(false);
    });

    it('steps from a state match the plain steps when VS Code undid nothing', () => {
      for (const from of ['off', 'tab', 'window', 'zen'] as const) for (const to of ['off', 'tab', 'window', 'zen'] as const) {
        expect(stepsFrom(st(from), to)).toEqual(fullScreenSteps(from, to));
      }
    });
  });

  it('offers every mode, and knows the modes', () => {
    expect(FULL_SCREEN_CHOICES.map((c) => c.mode)).toEqual(['tab', 'window', 'zen']);
    expect(isMode('tab') && isMode('off') && !isMode('exit') && !isMode(1)).toBe(true);
  });
});
