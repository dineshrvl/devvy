// The one-time "Enjoying Devvy Studio?" question. Kept in VS Code's global state as day stamps
// only (YYYY-MM-DD, local time); nothing is sent anywhere. Pure: no vscode import, unit tested.

export interface RatingState {
  /** The first day this extension ran with the question in it. */
  installed?: string;
  /** Distinct days a tool was opened or run, oldest first (only a few are kept). */
  days?: string[];
  /** The day the question was first asked and put off ("Not now", or closed). */
  askedOn?: string;
  /** Never ask again. */
  done?: boolean;
}

export const MIN_DAYS_INSTALLED = 3;
export const MIN_DAYS_USED = 3;
export const ASK_AGAIN_AFTER_DAYS = 30;
const KEEP_DAYS = 5;

export const MARKETPLACE_REVIEW_URL = 'https://marketplace.visualstudio.com/items?itemName=Devvy.devvy&ssr=false#review-details';
export const OPENVSX_REVIEW_URL = 'https://open-vsx.org/extension/Devvy/devvy/reviews';
export const GITHUB_URL = 'https://github.com/dineshrvl/devvy';

/** Today as YYYY-MM-DD in local time. */
export function dayStamp(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Note the first day the extension ran, once. */
export function noteInstalled(s: RatingState, today: string): RatingState {
  return s.installed ? s : { ...s, installed: today };
}

/** A tool was used today. Unchanged (same object) when today is already counted or it is over. */
export function noteUse(s: RatingState, today: string): RatingState {
  const days = s.days ?? [];
  if (s.done || days.includes(today) || days.length >= KEEP_DAYS) return s;
  return { ...s, days: [...days, today] };
}

export function shouldAskForRating(s: RatingState, today: string, o: { enabled: boolean; shownSomethingThisSession: boolean }): boolean {
  if (!o.enabled || o.shownSomethingThisSession || s.done || !s.installed) return false;
  if (daysBetween(s.installed, today) < MIN_DAYS_INSTALLED) return false;
  if ((s.days?.length ?? 0) < MIN_DAYS_USED) return false;
  return !s.askedOn || daysBetween(s.askedOn, today) >= ASK_AGAIN_AFTER_DAYS;
}

export type RatingAnswer = 'rate' | 'star' | 'notNow';

/**
 * The state after an answer. "Not now" (or closing the message) puts it off once, for
 * ASK_AGAIN_AFTER_DAYS; a second "Not now", "Rate it" or "Star" ends it.
 */
export function afterAnswer(s: RatingState, answer: RatingAnswer, today: string): RatingState {
  if (answer !== 'notNow' || s.askedOn) return { ...s, done: true };
  return { ...s, askedOn: today };
}

export interface RatingButton { label: string; url: string; kind: 'rate' | 'star' }

/**
 * The buttons, in order, for this editor. Visual Studio Code: the Marketplace review page first.
 * Elsewhere (Cursor, VSCodium, Windsurf…) reviews are on Open VSX, which needs a GitHub sign-in, so
 * the GitHub star comes first and the review button says so.
 */
export function ratingButtons(appName: string): RatingButton[] {
  const star: RatingButton = { label: 'Star on GitHub', url: GITHUB_URL, kind: 'star' };
  return /^Visual Studio Code\b/.test(appName)
    ? [{ label: 'Rate it', url: MARKETPLACE_REVIEW_URL, kind: 'rate' }, star]
    : [star, { label: 'Review on Open VSX (sign in with GitHub)', url: OPENVSX_REVIEW_URL, kind: 'rate' }];
}
