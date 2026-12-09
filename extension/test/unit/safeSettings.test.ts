import { describe, expect, it, vi } from 'vitest';

vi.mock('vscode', () => ({}));
import { contributedSettings, isUnregisteredSettingError, parsePendingKey, pendingKey } from '../../src/safeSettings';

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
  it("lists this version's own settings from its package.json", async () => {
    const fs = await import('node:fs'); const path = await import('node:path');
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../../package.json'), 'utf8'));
    const names = contributedSettings(pkg);
    expect(names).toContain('tools.groupBy');
    expect(names).toContain('myTeam');
    expect(names.every((n) => !n.startsWith('devvy.'))).toBe(true);
  });
});
