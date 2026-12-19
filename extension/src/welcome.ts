// First run, updates and the one-time rating question:
// - a fresh install opens the "Get started with Devvy Studio" walkthrough once (package.json
//   contributes.walkthroughs; VS Code may open it too when installing from the Extensions view);
// - after an update, one information message names the newest WHATSNEW.md section, and
//   "What's new" previews the sections the user has not seen;
// - after a few days of real use, one "Enjoying Devvy Studio?" question (rating.ts).
// At startup this reads global state only; WHATSNEW.md is read when the extension's version changed.
import * as vscode from 'vscode';
import { FORMS_HERE } from './forms';
import * as path from 'node:path';
import { promises as fsp } from 'node:fs';
import { LINKS } from './help';
import { parseWhatsNew, renderWhatsNew, whatsNewAction, type WhatsNewAction, type WhatsNewSection } from './whatsNew';
import { afterAnswer, dayStamp, noteInstalled, noteUse, ratingButtons, shouldAskForRating, type RatingState } from './rating';

export const WALKTHROUGH_ID = 'getStarted';
export const KEYS = {
  walkthrough: 'devvy.onboarding.walkthroughShown',
  seen: 'devvy.whatsNew.seen',
  checkedVersion: 'devvy.whatsNew.checkedVersion',
  rating: 'devvy.rating',
} as const;

export type WhatsNewResult = WhatsNewAction['kind'] | 'skipped';

export class Welcome {
  /** Something of ours (the walkthrough, What's new) was shown in this window: no rating question too. */
  private shown = false;
  /** The first activation ever: the extension had nothing in global state (an update from before this had its favourites, recent tools…). */
  readonly fresh: boolean;
  /** What the startup check did, for the tests. */
  lastWhatsNew: Promise<WhatsNewResult> = Promise.resolve('skipped');
  lastRating: 'asked' | 'not yet' = 'not yet';

  /** `keysAtStart`: the global state's keys before anything else ran (favourites, recent tools…). */
  constructor(private readonly context: vscode.ExtensionContext, keysAtStart: readonly string[]) {
    this.fresh = keysAtStart.length === 0;
    // Settings Sync carries these, so a second computer is not onboarded again.
    context.globalState.setKeysForSync([KEYS.walkthrough, KEYS.seen, KEYS.rating]);
  }

  private get state() { return this.context.globalState; }
  private get version(): string { return String(this.context.extension.packageJSON?.version ?? ''); }
  private get whatsNewFile() { return path.join(this.context.extensionPath, 'WHATSNEW.md'); }

  /** At activation; never throws, never blocks activation. */
  start(): void {
    const tests = this.context.extensionMode === vscode.ExtensionMode.Test;
    if (!this.state.get(KEYS.walkthrough)) {
      void this.state.update(KEYS.walkthrough, true);
      const openOnInstall = vscode.workspace.getConfiguration('workbench.welcomePage').get('walkthroughs.openOnInstall', true);
      // The test window would lose its editors to it; the tests open it by command instead.
      if (this.fresh && openOnInstall && !tests) { this.shown = true; void this.openWalkthrough().then(undefined, () => undefined); }
    }
    this.lastWhatsNew = this.checkWhatsNew().catch(() => 'skipped' as const);
    void this.lastWhatsNew.then(() => this.maybeAskForRating()).catch(() => undefined);
  }

  openWalkthrough() {
    return vscode.commands.executeCommand('workbench.action.openWalkthrough', `${this.context.extension.id}#${WALKTHROUGH_ID}`, false);
  }

  /**
   * Compares the newest WHATSNEW.md date with the one the user saw. Skipped (no file read) when this
   * version was checked already, unless `force`.
   */
  async checkWhatsNew(opts: { force?: boolean } = {}): Promise<WhatsNewResult> {
    if (!opts.force && this.version && this.state.get(KEYS.checkedVersion) === this.version) return 'skipped';
    const sections = parseWhatsNew(await fsp.readFile(this.whatsNewFile, 'utf8'));
    const seen = this.state.get<string>(KEYS.seen);
    const action = whatsNewAction({
      // A date seen means What's new was set up already: from then on, newer sections are news.
      sections, seen, fresh: this.fresh && seen === undefined,
      enabled: vscode.workspace.getConfiguration('devvy').get('showWhatsNew', true),
    });
    // Remembered before anything is shown, so one date is never announced twice.
    if (action.kind !== 'none') await this.state.update(KEYS.seen, action.date);
    await this.state.update(KEYS.checkedVersion, this.version);
    if (action.kind === 'show') {
      this.shown = true;
      void vscode.window.showInformationMessage(`Devvy Studio was updated: ${action.title}.`, 'What\'s new', ...(FORMS_HERE ? ['Email me new tools'] : []), 'Dismiss').then(async (pick) => {
        if (pick === 'What\'s new') await this.showNew(action.sections);
        else if (pick === 'Email me new tools') await vscode.commands.executeCommand('devvy.subscribeUpdates');
      }, () => undefined);
    }
    return action.kind;
  }

  /** What is remembered, for the tests. */
  stored() {
    return { walkthroughShown: this.state.get<boolean>(KEYS.walkthrough), seen: this.state.get<string>(KEYS.seen), checkedVersion: this.state.get<string>(KEYS.checkedVersion), rating: this.state.get<RatingState>(KEYS.rating) };
  }

  /** For the tests: pretend the user last saw the section of `date`. */
  setSeen(date: string | undefined) { return this.state.update(KEYS.seen, date); }

  /** The sections new to the user, in a Markdown preview, with a link to the full list. */
  async showNew(sections: WhatsNewSection[]) {
    const dir = this.context.globalStorageUri;
    await vscode.workspace.fs.createDirectory(dir);
    const file = vscode.Uri.joinPath(dir, 'whats-new.md');
    await vscode.workspace.fs.writeFile(file, Buffer.from(renderWhatsNew(sections, vscode.Uri.file(this.whatsNewFile).toString(), LINKS.discord, FORMS_HERE)));
    await preview(file);
    return file;
  }

  /** Devvy: What's New: every section. */
  showAll() { return preview(vscode.Uri.file(this.whatsNewFile)); }

  /** A tool was opened or run: counts the day for the rating question. */
  noteUse() {
    const s = this.state.get<RatingState>(KEYS.rating) ?? {};
    const next = noteUse(noteInstalled(s, dayStamp()), dayStamp());
    if (next !== s) void this.state.update(KEYS.rating, next);
  }

  async maybeAskForRating(): Promise<void> {
    const today = dayStamp();
    const before = this.state.get<RatingState>(KEYS.rating) ?? {};
    const s = noteInstalled(before, today);
    if (s !== before) await this.state.update(KEYS.rating, s);
    if (!shouldAskForRating(s, today, { enabled: vscode.workspace.getConfiguration('devvy').get('askForRating', true), shownSomethingThisSession: this.shown })) return;
    this.shown = true;
    this.lastRating = 'asked';
    // Counted as "Not now" until answered, so a closed window does not ask again tomorrow.
    await this.state.update(KEYS.rating, afterAnswer(s, 'notNow', today));
    const buttons = ratingButtons(vscode.env.appName);
    const pick = await vscode.window.showInformationMessage('Enjoying Devvy Studio? A rating helps other developers find it.', ...buttons.map((b) => b.label), 'Not now');
    const chosen = buttons.find((b) => b.label === pick);
    if (chosen) {
      await this.state.update(KEYS.rating, afterAnswer(s, chosen.kind, today));
      await vscode.env.openExternal(vscode.Uri.parse(chosen.url));
    }
  }
}

/** Markdown preview of a file; the file itself if the editor has no Markdown preview. */
async function preview(file: vscode.Uri) {
  try { await vscode.commands.executeCommand('markdown.showPreview', file); }
  catch { await vscode.window.showTextDocument(file, { preview: true }); }
}
