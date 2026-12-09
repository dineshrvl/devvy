import type { RunKind } from './_cheatsheetMeta';

export interface CheatEntry {
  title: string;
  code: string;
  note?: string;
  /** Monaco language id for highlighting; the sheet's when missing. */
  lang?: string;
  /** How this entry runs; the sheet's when missing. null: copy only. */
  run?: RunKind | null;
  /** Text the regex is tested on, or the JSON a jq filter reads. */
  input?: string;
}
export interface CheatSection { title: string; entries: CheatEntry[] }
export interface CheatSheet {
  id: string;
  /** Monaco language id of the code. */
  lang: string;
  run?: RunKind;
  intro?: string;
  /** SQL: tables the examples query (run before each example). HTML and CSS: the page an example is shown in ({{code}}). */
  setup?: string;
  /** Official documentation. */
  docs: { label: string; url: string }[];
  sections: CheatSection[];
}

const RUN_KINDS = new Set<string>(['js', 'ts', 'python', 'sql', 'regex', 'jq', 'json', 'yaml', 'cron', 'html', 'css', 'markdown', 'go', 'rust', 'java']);

/**
 * Sheets are written as Markdown (_cheatsheets/<id>.md), so code needs no escaping:
 *
 *   ---                         front matter: lang, run, docs (Label | URL, repeatable)
 *   Intro paragraph.
 *   ```setup  ...  ```          SQL tables, or the HTML page examples are shown in ({{code}})
 *   ## Section
 *   ### Entry title
 *   Note (one paragraph, optional).
 *   ```<lang?> <norun | run=kind>?   the code
 *   ```input  ...  ```          optional: regex test text or jq input
 *
 * Fences can be ``` or ~~~ (the Markdown sheet uses ~~~~ to show ``` inside).
 */
export function parseSheet(id: string, src: string): CheatSheet {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out: CheatSheet = { id, lang: 'plaintext', docs: [], sections: [] };
  let i = 0;
  const fail = (msg: string) => { throw new Error(`Cheat sheet ${id}, line ${i + 1}: ${msg}`); };
  if (lines[0] === '---') {
    for (i = 1; i < lines.length && lines[i] !== '---'; i++) {
      const m = /^(\w+):\s*(.*)$/.exec(lines[i]);
      if (!m) fail('bad front matter');
      const [, k, v] = m!;
      if (k === 'lang') out.lang = v;
      else if (k === 'run') { if (!RUN_KINDS.has(v)) fail(`unknown run kind ${v}`); out.run = v as RunKind; }
      else if (k === 'docs') { const [label, url] = v.split('|').map((s) => s.trim()); out.docs.push({ label, url }); }
      else fail(`unknown key ${k}`);
    }
    i++;
  }
  let section: CheatSection | null = null;
  let entry: CheatEntry | null = null;
  let para: string[] = [];
  const flush = () => {
    const text = para.join(' ').replace(/\s+/g, ' ').trim();
    para = [];
    if (!text) return;
    if (entry) entry.note = entry.note ? `${entry.note} ${text}` : text;
    else if (!section) out.intro = out.intro ? `${out.intro} ${text}` : text;
    else fail('text outside an entry');
  };
  for (; i < lines.length; i++) {
    const line = lines[i];
    const fence = /^(`{3,}|~{3,})\s*(.*)$/.exec(line);
    if (fence) {
      flush();
      const [, mark, info] = fence;
      const body: string[] = [];
      const start = i;
      const closes = (l: string) => { const t = l.trimEnd(); return t.length >= mark.length && t === mark[0].repeat(t.length); };
      for (i++; i < lines.length && !closes(lines[i]); i++) body.push(lines[i]);
      if (i >= lines.length) { i = start; fail('unclosed code block'); }
      const code = body.join('\n');
      const words = info.split(/\s+/).filter(Boolean);
      if (words[0] === 'setup') { out.setup = code; continue; }
      if (!entry) fail('code outside an entry');
      if (words[0] === 'input') { entry!.input = code; continue; }
      if (entry!.code) fail(`entry "${entry!.title}" has two code blocks`);
      entry!.code = code;
      for (const w of words) {
        if (w === 'norun') entry!.run = null;
        else if (w.startsWith('run=')) { const k = w.slice(4); if (!RUN_KINDS.has(k)) fail(`unknown run kind ${k}`); entry!.run = k as RunKind; }
        else entry!.lang = w;
      }
      continue;
    }
    const h = /^(#{2,3})\s+(.*)$/.exec(line);
    if (h) {
      flush();
      if (h[1] === '##') { section = { title: h[2].trim(), entries: [] }; out.sections.push(section); entry = null; }
      else {
        if (!section) fail('entry before the first section');
        entry = { title: h[2].trim(), code: '' };
        section!.entries.push(entry);
      }
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    para.push(line);
  }
  flush();
  for (const s of out.sections) for (const e of s.entries) if (!e.code) throw new Error(`Cheat sheet ${id}: entry "${e.title}" has no code`);
  return out;
}

/** How an entry runs, taking the sheet's default; null when it is copy only. */
export const runOf = (sheet: Pick<CheatSheet, 'run'>, e: CheatEntry): RunKind | null => (e.run === undefined ? sheet.run ?? null : e.run);
