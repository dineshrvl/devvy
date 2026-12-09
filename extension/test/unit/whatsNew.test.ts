import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseWhatsNew, renderWhatsNew, sectionsNewerThan, whatsNewAction } from '../../src/whatsNew';

const sample = `# What's new

Intro text.

<!-- A comment with
## 2000-01-01 — not a section
-->

## 2026-12-09 — Collections in the sidebar

- one
- two

**Do this:** run it.

## 2026-11-20 – Older thing

- three

## 2026-12-01 - Middle, out of order
- four

## Notes
not part of any section
`;

describe('parseWhatsNew', () => {
  const s = parseWhatsNew(sample);
  it('reads dated sections newest first, ignoring comments and other headings', () => {
    expect(s.map((x) => x.date)).toEqual(['2026-12-09', '2026-12-01', '2026-11-20']);
    expect(s[0].title).toBe('Collections in the sidebar');
    expect(s[0].body).toBe('- one\n- two\n\n**Do this:** run it.');
    expect(s[1].title).toBe('Middle, out of order');
    expect(s[2].body).toBe('- three');
  });
  it('skips invalid dates and keeps the first of two sections with one date', () => {
    const t = parseWhatsNew('## 2026-13-40 — Bad\n- x\n## 2026-01-02 — A\n- a\n## 2026-01-02 — B\n- b\n');
    expect(t).toEqual([{ date: '2026-01-02', title: 'A', body: '- a' }]);
  });
  it('handles CRLF and an empty file', () => {
    expect(parseWhatsNew('## 2026-01-02 — A\r\n- a\r\n')[0].body).toBe('- a');
    expect(parseWhatsNew('')).toEqual([]);
  });
  it('the shipped WHATSNEW.md parses, with 2 to 6 bullets per section', () => {
    const real = parseWhatsNew(readFileSync(path.join(__dirname, '..', '..', 'WHATSNEW.md'), 'utf8'));
    expect(real.length).toBeGreaterThan(0);
    for (const sec of real) {
      const bullets = sec.body.split('\n').filter((l) => l.startsWith('- ')).length;
      expect(bullets, sec.date).toBeGreaterThanOrEqual(2);
      expect(bullets, sec.date).toBeLessThanOrEqual(6);
    }
  });
});

describe('which sections are new', () => {
  const s = parseWhatsNew(sample);
  it('sectionsNewerThan', () => {
    expect(sectionsNewerThan(s, '2026-11-20').map((x) => x.date)).toEqual(['2026-12-09', '2026-12-01']);
    expect(sectionsNewerThan(s, '2026-12-09')).toEqual([]);
    expect(sectionsNewerThan(s, undefined)).toHaveLength(3);
  });
  it('a fresh install records the newest date and shows nothing', () => {
    expect(whatsNewAction({ sections: s, seen: undefined, fresh: true, enabled: true })).toEqual({ kind: 'record', date: '2026-12-09' });
  });
  it('an older seen date shows the newer sections under the newest title', () => {
    const a = whatsNewAction({ sections: s, seen: '2026-11-20', fresh: false, enabled: true });
    expect(a.kind).toBe('show');
    if (a.kind !== 'show') return;
    expect(a.title).toBe('Collections in the sidebar');
    expect(a.date).toBe('2026-12-09');
    expect(a.sections.map((x) => x.date)).toEqual(['2026-12-09', '2026-12-01']);
  });
  it('an update from before What\'s new existed (no date, not fresh) shows every section', () => {
    const a = whatsNewAction({ sections: s, seen: undefined, fresh: false, enabled: true });
    expect(a.kind === 'show' && a.sections.length).toBe(3);
  });
  it('the same date is never shown twice; a later stored date shows nothing', () => {
    expect(whatsNewAction({ sections: s, seen: '2026-12-09', fresh: false, enabled: true }).kind).toBe('none');
    expect(whatsNewAction({ sections: s, seen: '2027-01-01', fresh: false, enabled: true }).kind).toBe('none');
  });
  it('turned off: records without showing', () => {
    expect(whatsNewAction({ sections: s, seen: '2026-11-20', fresh: false, enabled: false })).toEqual({ kind: 'record', date: '2026-12-09' });
  });
  it('no sections: nothing', () => {
    expect(whatsNewAction({ sections: [], seen: undefined, fresh: false, enabled: true }).kind).toBe('none');
  });
});

describe('renderWhatsNew', () => {
  it('lists the sections and links the full list', () => {
    const md = renderWhatsNew(parseWhatsNew(sample).slice(0, 1), 'file:///x/WHATSNEW.md');
    expect(md).toContain('## Collections in the sidebar');
    expect(md).toContain('*2026-12-09*');
    expect(md).toContain('- one');
    expect(md).not.toContain('Older thing');
    expect(md).toContain('](file:///x/WHATSNEW.md)');
  });
});

describe('a second release on one day', () => {
  const two = '## 2026-12-09.2 — Second\n\n- b\n- c\n\n## 2026-12-09 — First\n\n- a\n- d\n';
  it('is newer than that day\'s first section, so people who saw the first still get it', () => {
    const s = parseWhatsNew(two);
    expect(s.map((x) => x.date)).toEqual(['2026-12-09.2', '2026-12-09']);
    expect(sectionsNewerThan(s, '2026-12-09').map((x) => x.title)).toEqual(['Second']);
  });
  it('shows only the date', () => {
    expect(renderWhatsNew(parseWhatsNew(two), "x")).toContain('*2026-12-09*');
    expect(renderWhatsNew(parseWhatsNew(two), "x")).not.toContain('.2*');
  });
});
