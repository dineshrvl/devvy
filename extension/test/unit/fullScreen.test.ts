import { describe, expect, it } from 'vitest';
import { EXIT_ZEN, MAXIMIZE_GROUP, WINDOW_FULL_SCREEN, ZEN, fullScreenSteps, isMode, toggled, FULL_SCREEN_CHOICES } from '../../src/fullScreen';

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

  it('offers every mode, and knows the modes', () => {
    expect(FULL_SCREEN_CHOICES.map((c) => c.mode)).toEqual(['tab', 'window', 'zen']);
    expect(isMode('tab') && isMode('off') && !isMode('exit') && !isMode(1)).toBe(true);
  });
});
