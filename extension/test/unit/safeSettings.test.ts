import { describe, expect, it, vi } from 'vitest';

vi.mock('vscode', () => ({}));
import { isUnregisteredSettingError, parsePendingKey, pendingKey } from '../../src/safeSettings';

describe('settings written while the window still has the old version', () => {
  it("recognises VS Code's error for a setting this window does not know yet", () => {
    expect(isUnregisteredSettingError(new Error('Unable to write to User Settings because devvy.tools.groupBy is not a registered configuration.'))).toBe(true);
    expect(isUnregisteredSettingError(new Error('Unable to write into user settings. Please open the user settings to correct errors/warnings in it and try again.'))).toBe(false);
    expect(isUnregisteredSettingError(undefined)).toBe(false);
  });
  it('keeps each setting under its own key and finds it again', () => {
    expect(parsePendingKey(pendingKey('devvy', 'tools.groupBy'))).toEqual({ section: 'devvy', key: 'tools.groupBy' });
    expect(parsePendingKey(pendingKey('devvy', 'myTeam'))).toEqual({ section: 'devvy', key: 'myTeam' });
    expect(parsePendingKey(pendingKey('devvy.ai', 'allowedTools'))).toEqual({ section: 'devvy.ai', key: 'allowedTools' });
    expect(parsePendingKey('devvy.recentTools')).toBeUndefined();
  });
});
