// WHATSNEW.md: one "## YYYY-MM-DD — Title" section per user-visible release, newest first. The
// extension remembers the date of the newest section a user has seen (version numbers are made at
// publish time, so dates are the stable key). Pure: no vscode import, unit tested.

export interface WhatsNewSection {
  /** YYYY-MM-DD */
  date: string;
  title: string;
  /** The section's markdown below its heading, trimmed. */
  body: string;
}

const HEADING = /^##\s+(\d{4}-\d{2}-\d{2}(?:\.[2-9])?)\s*[—–-]+\s*(.+?)\s*$/;

/** The dated sections of WHATSNEW.md, newest first. Other headings and text are ignored. */
export function parseWhatsNew(text: string): WhatsNewSection[] {
  const out: WhatsNewSection[] = [];
  let cur: { date: string; title: string; lines: string[] } | undefined;
  let inComment = false;
  const flush = () => { if (cur) out.push({ date: cur.date, title: cur.title, body: cur.lines.join('\n').trim() }); cur = undefined; };
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (inComment) { if (line.includes('-->')) inComment = false; continue; }
    if (line.trimStart().startsWith('<!--') && !line.includes('-->')) { inComment = true; continue; }
    const m = HEADING.exec(line);
    if (m && validDate(m[1])) { flush(); cur = { date: m[1], title: m[2], lines: [] }; continue; }
    if (/^#{1,2}\s/.test(line)) { flush(); continue; }
    cur?.lines.push(line);
  }
  flush();
  // Newest first whatever the file order; the first of two sections with one date wins.
  const seen = new Set<string>();
  return out.filter((s) => !seen.has(s.date) && seen.add(s.date)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

// A second release on one day is "YYYY-MM-DD.2" (up to .9): it sorts after that day's first section.
function validDate(key: string): boolean {
  const d = key.slice(0, 10);
  const t = Date.parse(`${d}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
}

/** Sections dated after `seen` (all of them when nothing was seen). */
export function sectionsNewerThan(sections: WhatsNewSection[], seen: string | undefined): WhatsNewSection[] {
  return seen ? sections.filter((s) => s.date > seen) : sections.slice();
}

export type WhatsNewAction =
  | { kind: 'none' }
  /** Remember `date` as seen without saying anything (a fresh install, or the user turned it off). */
  | { kind: 'record'; date: string }
  /** Tell the user about `sections` (newest first) and remember `date`. */
  | { kind: 'show'; date: string; title: string; sections: WhatsNewSection[] };

export function whatsNewAction(o: { sections: WhatsNewSection[]; seen: string | undefined; fresh: boolean; enabled: boolean }): WhatsNewAction {
  const newest = o.sections[0];
  if (!newest || (o.seen && o.seen >= newest.date)) return { kind: 'none' };
  if (o.fresh || !o.enabled) return { kind: 'record', date: newest.date };
  return { kind: 'show', date: newest.date, title: newest.title, sections: sectionsNewerThan(o.sections, o.seen) };
}

/**
 * The box under What's new: email updates (nothing is sent until the user subscribes) and the Discord.
 * Without a mailing list (`email` false: the open-source line) only the Discord line is left.
 */
export function stayInTouch(discord: string, email = true): string[] {
  if (!email) return discord ? [`Questions or ideas? [Join the Devvy Discord](${discord}).`, ''] : [];
  return [
    '## Get new-tool updates by email', '',
    'Run **Devvy: Get New-Tool Updates by Email…** from the Command Palette and enter your address. We email you when new tools arrive; nothing is sent until you press Enter, and every email has a one-click unsubscribe link.',
    ...(discord ? ['', `Questions or ideas? [Join the Devvy Discord](${discord}).`] : []), '',
  ];
}

/** The markdown shown after an update: the new sections, a link to the full list, and how to stay in touch. */
export function renderWhatsNew(sections: WhatsNewSection[], fullListLink: string, discord = '', email = true): string {
  const parts = ['# What\'s new in Devvy Studio', ''];
  for (const s of sections) parts.push(`## ${s.title}`, '', `*${s.date.slice(0, 10)}*`, '', s.body, '');
  parts.push('---', '', `[Everything that changed, from the start](${fullListLink})`, '', '---', '', ...stayInTouch(discord, email));
  return parts.join('\n');
}
