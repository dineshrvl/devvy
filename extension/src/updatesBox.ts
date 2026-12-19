// "Get new-tool updates by email" in VS Code: Devvy: Get New-Tool Updates by Email…, What's new and
// Get Help. The address is sent only when the user presses Enter (backend/licensing/updates.py).
import * as vscode from 'vscode';
import { FORMS_HERE, looksLikeEmail, postForm } from './forms';
import { LINKS } from './help';
import { openExternalUrl } from './report';

export const UPDATES_CONSENT = 'We email you when new tools arrive, about once a month. Your address is used for nothing else, and every email has a one-click unsubscribe link.';

export async function subscribeToUpdates(): Promise<boolean> {
  // The open-source line has no mailing list: point at the release notes instead. Nothing is sent.
  if (!FORMS_HERE) {
    const notes = 'Open the release notes';
    const pick = await vscode.window.showInformationMessage('This extension has no mailing list. New tools arrive with its updates, and the release notes list them.', notes);
    if (pick === notes) void openExternalUrl(`${LINKS.website}/#whats-new`);
    return false;
  }
  const started = Date.now();
  const email = await vscode.window.showInputBox({
    title: 'Get new-tool updates by email',
    prompt: `${UPDATES_CONSENT} Press Enter to subscribe.`,
    placeHolder: 'you@example.com',
    ignoreFocusOut: true,
    validateInput: (v) => (v.trim() && !looksLikeEmail(v) ? 'That does not look like an email address.' : undefined),
  });
  if (!email?.trim()) return false;
  try {
    await postForm('updates/subscribe', { email: email.trim(), source: 'vscode', elapsed_ms: Math.max(1500, Date.now() - started) });
  } catch (e) {
    void vscode.window.showWarningMessage(`Could not subscribe: ${(e as Error).message}`);
    return false;
  }
  const discord = LINKS.discord ? 'Join the Discord' : undefined;
  const pick = await vscode.window.showInformationMessage(`Thanks. We'll email ${email.trim()} when new tools arrive.`, ...(discord ? [discord] : []));
  if (pick && discord) void openExternalUrl(LINKS.discord);
  return true;
}
