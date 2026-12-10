import { describe, expect, it } from 'vitest';
import { allTools, findEntry, getTool, searchEntries } from './registry';
import { LEGACY_IDS, RETIRED_IDS } from './legacyIds';

const GONE = RETIRED_IDS;

describe('removed and merged ids', () => {
  it('are gone as screens and modes of their own', () => {
    const ids = new Set(allTools().flatMap((t) => [t.id, ...(t.modes ?? []).map((m) => m.id)]));
    expect(GONE.filter((id) => ids.has(id) && id !== 'json-path-extract')).toEqual([]);
  });

  it('each still opens a screen, and a mode where it was one', () => {
    for (const id of GONE) {
      const e = findEntry(id);
      expect(e, id).toBeDefined();
      expect(getTool(id) ?? getTool(e!.tool.id), id).toBeDefined();
    }
  });

  it('legacy ids land on the screen and mode they name, and a removed screen id finds its new screen', () => {
    for (const a of LEGACY_IDS) {
      const e = findEntry(a.id);
      expect(e?.tool.id, a.id).toBe(a.to);
      if (a.mode) expect(e?.mode?.id, a.id).toBe(a.mode);
      expect(getTool(a.id)?.id, a.id).toBe(a.to);
    }
  });

  it('aliases with a mode name a real mode, and their presets name its options', () => {
    for (const t of allTools()) for (const a of t.aliases ?? []) {
      if (!a.mode) continue;
      const m = t.modes?.find((x) => x.id === a.mode);
      expect(m, `${t.id}/${a.id}`).toBeDefined();
      const opts = new Set((m!.options ?? []).map((o) => o.id));
      for (const k of Object.keys(a.opt ?? {})) expect(opts.has(k), `${a.id}: option ${k}`).toBe(true);
    }
  });

  it('old names stay searchable', () => {
    for (const a of LEGACY_IDS) expect(searchEntries(a.name, 200).some((e) => e.slug === a.id || e.tool.id === a.to), a.id).toBe(true);
  });
});
