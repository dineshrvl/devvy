/**
 * Where users get help: report a bug on GitHub (with versions filled in), ask on Discord, the
 * website, email. "Devvy: Get Help / Report an Issue" and the help button in the Devvy view.
 */
import * as vscode from 'vscode';
import * as os from 'node:os';
import { openExternalUrl } from './report';

export const LINKS = {
  website: 'https://thedevvy.com',
  repo: 'https://github.com/dineshrvl/devvy',
  issues: 'https://github.com/dineshrvl/devvy/issues',
  /** The community Discord invite. Empty: the Discord entry is not shown. */
  discord: 'https://discord.gg/N4AWwxfkE',
  email: 'admin@thedevvy.com',
};

/** A new GitHub issue with the versions filled in (no file names, paths or content). */
export function bugReportUrl(info: { extension: string; vscode: string; app: string; platform: string }, kind: 'bug' | 'tool' = 'bug'): string {
  const body = kind === 'bug'
    ? `**What happened**\n\n\n**What you expected**\n\n\n**Steps to reproduce**\n1. \n\n**Tool**\n\n\n---\nDevvy extension ${info.extension} · ${info.app} ${info.vscode} · ${info.platform}`
    : `**The tool you would like**\n\n\n**What it should take and give**\n\n\n---\nDevvy extension ${info.extension} · ${info.app} ${info.vscode}`;
  const q = new URLSearchParams({ template: kind === 'bug' ? 'bug_report.md' : 'tool_request.md', labels: kind === 'bug' ? 'bug,vscode' : 'tool request', body });
  return `${LINKS.issues}/new?${q.toString()}`;
}

export function registerHelp(context: vscode.ExtensionContext) {
  const info = () => ({
    extension: String(context.extension.packageJSON.version ?? ''),
    vscode: vscode.version,
    app: vscode.env.appName,
    platform: `${os.platform()} ${os.arch()}`,
  });
  // As given: Uri.parse would re-encode the prefilled issue text (report.ts).
  const open = (url: string) => openExternalUrl(url);
  context.subscriptions.push(
    vscode.commands.registerCommand('devvy.reportIssue', () => open(bugReportUrl(info(), 'bug'))),
    vscode.commands.registerCommand('devvy.help', async () => {
      type Item = vscode.QuickPickItem & { url: string; command?: string };
      const items: Item[] = [
        { label: '$(bug) Report a bug', description: 'GitHub issue, with your Devvy and VS Code versions filled in', url: bugReportUrl(info(), 'bug') },
        { label: '$(lightbulb) Request a tool', description: 'Sent to the Devvy team', url: '', command: 'devvy.requestTool' },
        { label: '$(mail) Get new-tool updates by email', description: 'Nothing is sent until you enter your address', url: '', command: 'devvy.subscribeUpdates' },
        ...(LINKS.discord ? [{ label: '$(comment-discussion) Ask on Discord', description: 'Questions, ideas, help from others', url: LINKS.discord }] : []),
        { label: '$(github) Source and known issues', description: LINKS.repo.replace('https://', ''), url: LINKS.issues },
        { label: '$(globe) Website and guides', description: 'thedevvy.com', url: LINKS.website },
        { label: '$(mail) Email us', description: LINKS.email, url: `mailto:${LINKS.email}?subject=${encodeURIComponent(`Devvy ${info().extension} in ${info().app}`)}` },
      ];
      const pick = await vscode.window.showQuickPick(items, { title: 'Devvy: get help or report an issue', matchOnDescription: true });
      if (pick?.command) await vscode.commands.executeCommand(pick.command);
      else if (pick) await open(pick.url);
    }),
  );
}
