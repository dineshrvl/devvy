import { describe, expect, it } from 'vitest';
import { afterAnswer, dayStamp, GITHUB_URL, MARKETPLACE_REVIEW_URL, noteInstalled, noteUse, OPENVSX_REVIEW_URL, ratingButtons, shouldAskForRating, type RatingState } from '../../src/rating';

const on = { enabled: true, shownSomethingThisSession: false };
const used: RatingState = { installed: '2026-12-01', days: ['2026-12-01', '2026-12-02', '2026-12-03'] };

describe('rating question: when to ask', () => {
  it('dayStamp is local YYYY-MM-DD', () => {
    expect(dayStamp(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
  it('notes the install day once', () => {
    const s = noteInstalled({}, '2026-12-01');
    expect(s.installed).toBe('2026-12-01');
    expect(noteInstalled(s, '2026-12-09')).toBe(s);
  });
  it('counts distinct days only, and returns the same object when nothing changed', () => {
    let s: RatingState = {};
    s = noteUse(s, '2026-12-01');
    const same = noteUse(s, '2026-12-01');
    expect(same).toBe(s);
    s = noteUse(s, '2026-12-02');
    expect(s.days).toEqual(['2026-12-01', '2026-12-02']);
    for (const d of ['2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07']) s = noteUse(s, d);
    expect(s.days!.length).toBeLessThanOrEqual(5);
  });
  it('never in the first 3 days', () => {
    expect(shouldAskForRating(used, '2026-12-03', on)).toBe(false);
    expect(shouldAskForRating(used, '2026-12-04', on)).toBe(true);
  });
  it('only after use on 3 different days', () => {
    expect(shouldAskForRating({ ...used, days: ['2026-12-01', '2026-12-02'] }, '2026-12-20', on)).toBe(false);
    expect(shouldAskForRating({ installed: '2026-12-01' }, '2026-12-20', on)).toBe(false);
  });
  it('not when turned off, not after the walkthrough or What\'s new in the same session, not without an install day', () => {
    expect(shouldAskForRating(used, '2026-12-20', { enabled: false, shownSomethingThisSession: false })).toBe(false);
    expect(shouldAskForRating(used, '2026-12-20', { enabled: true, shownSomethingThisSession: true })).toBe(false);
    expect(shouldAskForRating({ days: used.days }, '2026-12-20', on)).toBe(false);
  });
  it('"Not now" asks once more, 30 days later; a second "Not now" ends it', () => {
    const later = afterAnswer(used, 'notNow', '2026-12-10');
    expect(later.done).toBeFalsy();
    expect(shouldAskForRating(later, '2026-12-11', on)).toBe(false);
    expect(shouldAskForRating(later, '2027-01-08', on)).toBe(false);
    expect(shouldAskForRating(later, '2027-01-09', on)).toBe(true);
    const ended = afterAnswer(later, 'notNow', '2027-01-09');
    expect(ended.done).toBe(true);
    expect(shouldAskForRating(ended, '2028-01-01', on)).toBe(false);
  });
  it('"Rate it" or "Star" ends it at once', () => {
    expect(afterAnswer(used, 'rate', '2026-12-10').done).toBe(true);
    expect(afterAnswer(used, 'star', '2026-12-10').done).toBe(true);
    expect(noteUse({ ...used, done: true }, '2026-12-11').days).toEqual(used.days);
  });
});

describe('rating question: buttons per editor', () => {
  it('Visual Studio Code: Rate it (Marketplace) first, then the GitHub star', () => {
    for (const app of ['Visual Studio Code', 'Visual Studio Code - Insiders']) {
      const b = ratingButtons(app);
      expect(b.map((x) => x.label)).toEqual(['Rate it', 'Star on GitHub']);
      expect(b[0].url).toBe(MARKETPLACE_REVIEW_URL);
      expect(b[1].url).toBe(GITHUB_URL);
    }
  });
  it('other editors: the GitHub star first, then Open VSX reviews, saying it needs a GitHub sign-in', () => {
    for (const app of ['Cursor', 'VSCodium', 'Windsurf', 'Antigravity']) {
      const b = ratingButtons(app);
      expect(b.map((x) => x.label)).toEqual(['Star on GitHub', 'Review on Open VSX (sign in with GitHub)']);
      expect(b[1].url).toBe(OPENVSX_REVIEW_URL);
      expect(b[1].url.endsWith('/reviews')).toBe(true);
    }
  });
});
