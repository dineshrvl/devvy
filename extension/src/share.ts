/**
 * "Devvy: Share…": share a tool, Devvy itself, or (in a tool tab) a result. Also in the Devvy view's
 * menu and on a tool's right-click menu in the Tools view.
 *
 * With a Devvy tool tab in front, the tab's own Share dialog opens (studio/src/components/ShareDialog.tsx),
 * which can also share the result on screen. Otherwise a quick pick: the message is editable, and the
 * link opens in the browser or the message is copied (Slack, Discord). The links and messages are the
 * app's (studio/src/platform/share.ts): plain links, no tracking parameters. Nothing is sent until the
 * user picks where to share.
 *
 * Links open only through `openShareUrl`, which allows the share sites alone (isAllowedShareUrl):
 * the page's 'openShare' request (appHost.ts) goes through it too.
 */
import * as vscode from 'vscode';
import { openExternalUrl } from './report';
import { SERVERS } from './publicServers';
import {
  devvyLink, devvyMessage, isAllowedShareUrl, shareAction, TARGETS, toolLink, toolMessage, type ShareTarget,
} from '../../studio/src/platform/share';

/** Open a share link if it is one (a share site, mailto: or slack://open); refuse anything else. */
export async function openShareUrl(url: unknown): Promise<boolean> {
  if (!isAllowedShareUrl(url)) throw new Error('This share link cannot be opened.');
  return openExternalUrl(url as string);
}

export interface ShareDeps {
  /** A Devvy tool tab is in front: ask it to open its Share dialog. False when there is none. */
  askActiveTab(): boolean;
  /** A tool by tree row or slug: its screen id and name. */
  toolOf(arg: unknown): { id: string; name: string } | undefined;
  /** Let the user pick a tool to share. */
  pickTool(): Promise<{ id: string; name: string } | undefined>;
  /** devvy.myTeam: its id and name, when set. */
  team(): { id: string; name: string } | undefined;
  /** Count "share opened" in the opt-in usage counts (tool id "share"). */
  noteOpened(): void;
}

const TARGET_DETAIL: Partial<Record<ShareTarget, string>> = {
  slack: 'Copies the message for Slack and opens Slack: paste it there',
  discord: 'Copies the message: paste it in Discord',
  linkedin: 'LinkedIn takes the link only',
  copy: 'Copies the link',
};

/** Share a link and message: edit the message, pick where, then open or copy. */
export async function shareTo(link: string, message: string, subject: string): Promise<ShareTarget | undefined> {
  const text = await vscode.window.showInputBox({
    title: 'Share: the message (edit it as you like)', value: message, valueSelection: [0, 0],
    prompt: `Sent with the link ${link}. Nothing is sent until you choose where.`,
  });
  if (text === undefined) return undefined;
  type Item = vscode.QuickPickItem & { id: ShareTarget };
  const items: Item[] = TARGETS.map((t) => {
    const a = shareAction(t.id, { text, url: link, subject });
    return { id: t.id, label: t.name, description: a.kind === 'unavailable' ? a.reason : TARGET_DETAIL[t.id] };
  });
  const pick = await vscode.window.showQuickPick(items, { title: 'Share to', placeHolder: 'Where to share it' });
  if (!pick) return undefined;
  const a = shareAction(pick.id, { text, url: link, subject });
  if (a.kind === 'unavailable') { void vscode.window.showWarningMessage(a.reason); return undefined; }
  if (a.kind === 'open') { await openShareUrl(a.url); return pick.id; }
  await vscode.env.clipboard.writeText(a.text);
  void vscode.window.showInformationMessage(a.toast);
  if (a.open) await openShareUrl(a.open).catch(() => false);
  return pick.id;
}

/** The command: a tool row shares that tool; a tool tab opens its dialog; else Devvy, or a tool. */
export async function runShare(deps: ShareDeps, arg?: unknown): Promise<void> {
  let tool = arg !== undefined ? deps.toolOf(arg) : undefined;
  if (!tool && deps.askActiveTab()) return;  // the tab's dialog counts itself
  deps.noteOpened();
  if (!tool) {
    const team0 = deps.team();
    const what = await vscode.window.showQuickPick([
      { id: 'devvy', label: '$(heart) Share Devvy', description: team0 ? `your team's page: ${devvyLink(team0.id)}` : devvyLink() },
      { id: 'tool', label: '$(tools) Share a tool…', description: SERVERS.toolPages ? `its page on ${SERVERS.homeName}` : 'with a link to Devvy' },
    ], { title: 'Share', placeHolder: 'What to share (open a tool tab to share a result)' });
    if (!what) return;
    if (what.id === 'tool') { tool = await deps.pickTool(); if (!tool) return; }
  }
  if (tool) { await shareTo(toolLink(tool.id), toolMessage(tool.name), `Devvy's ${tool.name}`); return; }
  const team = deps.team();
  await shareTo(devvyLink(team?.id), devvyMessage(team?.name), 'Devvy: free offline tools');
}

export function registerShare(context: vscode.ExtensionContext, deps: ShareDeps) {
  context.subscriptions.push(vscode.commands.registerCommand('devvy.share', (arg?: unknown) => runShare(deps, arg)));
}
