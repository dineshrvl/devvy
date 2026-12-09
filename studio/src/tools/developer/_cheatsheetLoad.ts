/**
 * Loads cheat sheets (one chunk per sheet, on first use) and searches across them.
 * Only the Cheatsheets screen imports this module.
 */
import { CHEATSHEETS, cheatMeta } from './_cheatsheetMeta';
import { parseSheet, type CheatEntry, type CheatSheet, type CheatSection } from './_cheatsheetTypes';
import { HTTP_HEADERS, HTTP_STATUS, STATUS_CLASS } from '../devkit/_refdata';

const files = import.meta.glob<string>('./_cheatsheets/*.md', { query: '?raw', import: 'default' });
const fileOf = (id: string) => `./_cheatsheets/${id}.md`;

/** Every status code and the common headers, from the same data the old Developer Reference used. */
function httpTables(): CheatSection[] {
  const status: CheatSection[] = Object.entries(STATUS_CLASS).map(([d, cls]) => ({
    title: `Status codes: ${d}xx ${cls}`,
    entries: HTTP_STATUS.filter(([c]) => String(c)[0] === d).map(([c, name, meaning]) => ({ title: `${c} ${name}`, code: `HTTP/1.1 ${c} ${name}`, note: meaning })),
  }));
  const groups = [...new Set(HTTP_HEADERS.map((h) => h[2]))].sort();
  const headers: CheatSection[] = groups.map((g) => ({
    title: `Headers: ${g}`,
    entries: HTTP_HEADERS.filter((h) => h[2] === g).map(([name, dir, , meaning, example]) => ({
      title: name, code: `${name}: ${example}`, note: `${dir === 'Both' ? 'Requests and responses' : `${dir}s`}. ${meaning}`,
    })),
  }));
  return [...status, ...headers];
}

const cache = new Map<string, Promise<CheatSheet>>();
export function loadSheet(id: string): Promise<CheatSheet> {
  let p = cache.get(id);
  if (!p) {
    const load = files[fileOf(id)];
    if (!load) return Promise.reject(new Error(`There is no cheat sheet called ${id}.`));
    p = load().then((src) => {
      const s = parseSheet(id, src);
      if (id === 'http') s.sections.push(...httpTables());
      return s;
    });
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}
export const loadAllSheets = () => Promise.all(CHEATSHEETS.map((m) => loadSheet(m.id)));
/** Ids of the sheet files that exist (tests check they match the list). */
export const sheetFileIds = () => Object.keys(files).map((f) => f.replace(/^.*\/(.*)\.md$/, '$1'));

export interface Hit { sheet: string; section: string; entry: CheatEntry; score: number }

/** Letters of `q` appear in `s` in order (a typo-tolerant fallback for short titles). */
function subsequence(q: string, s: string): boolean {
  let i = 0;
  for (const c of s) if (c === q[i] && ++i === q.length) return true;
  return false;
}

/**
 * Search every loaded sheet. Each word of the query must appear in the entry (title, note, code,
 * section or sheet name); words found in the title count most. A word that is not found exactly may
 * still match the title as a subsequence ("gtswtch" finds "git switch"), for a lower score.
 */
export function searchSheets(sheets: CheatSheet[], query: string, limit = 120): Hit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits: Hit[] = [];
  for (const sheet of sheets) {
    const meta = cheatMeta(sheet.id);
    const sheetText = `${meta?.name ?? sheet.id} ${meta?.keywords.join(' ') ?? ''}`.toLowerCase();
    for (const sec of sheet.sections) {
      const secText = sec.title.toLowerCase();
      for (const e of sec.entries) {
        const title = e.title.toLowerCase();
        const note = (e.note ?? '').toLowerCase();
        const code = e.code.toLowerCase();
        let score = 0;
        let ok = true;
        for (const w of words) {
          if (title.includes(w)) score += title.startsWith(w) ? 12 : 9;
          else if (code.includes(w)) score += 6;
          else if (secText.includes(w)) score += 5;
          else if (note.includes(w)) score += 4;
          else if (sheetText.includes(w)) score += 3;
          else if (w.length > 2 && subsequence(w, title)) score += 1;
          else { ok = false; break; }
        }
        if (ok) hits.push({ sheet: sheet.id, section: sec.title, entry: e, score: score - title.length / 200 });
      }
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
