import { beforeEach, describe, expect, it, vi } from 'vitest';
const { openExternal, showInputBox, showQuickPick, writeText, info } = vi.hoisted(() => ({
  openExternal: vi.fn(async (_u: unknown) => true),
  showInputBox: vi.fn(),
  showQuickPick: vi.fn(),
  writeText: vi.fn(async (_t: string) => undefined),
  info: vi.fn(),
}));
vi.mock('vscode', () => ({
  env: { openExternal, appName: 'Visual Studio Code', clipboard: { writeText } },
  Uri: { parse: (s: string) => ({ parsed: s }) },
  version: '1.99.0',
  commands: { registerCommand: () => ({ dispose() {} }) },
  window: { showInputBox, showQuickPick, showInformationMessage: info, showWarningMessage: info },
  extensions: { getExtension: () => undefined },
}));
import { openShareUrl, runShare, type ShareDeps } from '../../src/share';

const deps = (over: Partial<ShareDeps> = {}): ShareDeps => ({
  askActiveTab: () => false,
  toolOf: (arg) => (arg === 'json-tools' ? { id: 'json-tools', name: 'JSON Formatter' } : undefined),
  pickTool: async () => undefined,
  team: () => undefined,
  noteOpened: vi.fn(),
  ...over,
});
/** The quick pick picks the item with this label. */
const pickLabel = (label: string) => showQuickPick.mockImplementationOnce(async (items: { label: string }[]) => items.find((i) => i.label === label));

describe('share links from the extension', () => {
  beforeEach(() => { openExternal.mockClear(); showInputBox.mockReset(); showQuickPick.mockReset(); writeText.mockClear(); info.mockClear(); });

  it('opens only the share sites, mailto: and slack://open (the host bridge allowlist)', async () => {
    for (const ok of ['https://wa.me/?text=hi', 'https://teams.microsoft.com/share?href=x', 'mailto:?subject=a&body=b', 'slack://open']) {
      await expect(openShareUrl(ok)).resolves.toBe(true);
    }
    for (const bad of ['https://evil.example/', 'http://wa.me/', 'file:///etc/passwd', 'command:workbench.action.terminal.new', 'vscode://x', 'slack://channel?id=1', 7]) {
      await expect(openShareUrl(bad)).rejects.toThrow('cannot be opened');
    }
    // Opened as given, not re-encoded by Uri.parse.
    expect(openExternal).toHaveBeenCalledWith('https://wa.me/?text=hi');
  });

  it('a tool row: edit the message, pick WhatsApp, its page opens in the browser', async () => {
    showInputBox.mockResolvedValueOnce('Try this');
    pickLabel('WhatsApp');
    const d = deps();
    await runShare(d, 'json-tools');
    expect(d.noteOpened).toHaveBeenCalledTimes(1);
    const url = new URL(openExternal.mock.calls[0][0] as string);
    expect(url.host).toBe('wa.me');
    expect(url.searchParams.get('text')).toBe('Try this\nhttps://thedevvy.com/tools/json-tools/');
  });

  it('Slack: copies mrkdwn, opens Slack and says to paste', async () => {
    showInputBox.mockResolvedValueOnce('Devvy <3');
    pickLabel('Slack');
    await runShare(deps(), 'json-tools');
    expect(writeText).toHaveBeenCalledWith('Devvy &lt;3\n<https://thedevvy.com/tools/json-tools/>');
    expect(openExternal).toHaveBeenCalledWith('slack://open');
    expect(info).toHaveBeenCalledWith('Copied — paste in Slack');
  });

  it('a Devvy tool tab in front opens its own Share dialog (which can share the result)', async () => {
    const d = deps({ askActiveTab: () => true });
    await runShare(d);
    expect(showQuickPick).not.toHaveBeenCalled();
    expect(d.noteOpened).not.toHaveBeenCalled();
  });

  it('no tab: Share Devvy links to your team’s page when My team is set', async () => {
    pickLabel('$(heart) Share Devvy');
    showInputBox.mockResolvedValueOnce('Free tools');
    pickLabel('Copy link');
    await runShare(deps({ team: () => ({ id: 'marketing', name: 'Marketing' }) }));
    expect(writeText).toHaveBeenCalledWith('https://thedevvy.com/teams/marketing/');
  });
});
