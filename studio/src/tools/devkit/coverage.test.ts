import { describe, expect, it } from 'vitest';
import partition from '../../../catalogue/partition.json';
import { allTools, findEntry } from '~/core/registry';
import { runMode } from '~/core/runner';
import { RETIRED_IDS } from '~/core/legacyIds';
import { api } from '~/platform/api';
import type { Output } from '~/core/types';
import { CHEATSHEETS, cheatAliasId } from '../developer/_cheatsheetMeta';

const PACK = (partition as Record<string, string[]>)['developer-b'];
// Screens in other folders that took in a mode from this pack in the tool quality pass: only that mode is counted here.
const FOLDED_INTO = new Set(['colour-picker', 'pdf-convert', 'data-generator']);
const ownIds = (t: { id: string }, ids: string[]) => FOLDED_INTO.has(t.id) ? ids.filter((i) => PACK.includes(i)) : ids;
const mine = () => allTools().filter((t) => (t.modes ?? []).some((m) => PACK.includes(m.id)) || (t.aliases ?? []).some((a) => PACK.includes(a.id)));

it('covers every slug in the pack', () => {
  const missing = PACK.filter((s) => !findEntry(s));
  expect(missing).toEqual([]);
});

it('uses each slug once, and screen ids do not collide with catalogue slugs', () => {
  const all = new Set(Object.values(partition as Record<string, string[]>).flat());
  const seen: string[] = [];
  for (const t of mine()) {
    const modes = t.modes ?? [];
    if (!(modes.length === 1 && modes[0].id === t.id)) expect(all.has(t.id), `screen id ${t.id}`).toBe(false);
    seen.push(...ownIds(t, [...modes.map((m) => m.id), ...(t.aliases ?? []).map((a) => a.id)]));
  }
  expect(seen.filter((s, i) => seen.indexOf(s) !== i)).toEqual([]);
  // Search entries added after the catalogue was partitioned; they are extra ways in, not catalogue slugs.
  // 'api-client' was the HTTP Client's own id; that screen was merged into the API Client, which also took over 'http-client'.
  // 'bcrypt-hash' and 'argon2-hash' are newer modes of Hashing, added after the partition, as are the
  // VLSM, CIDR list and EUI-64 modes of Network Calculators.
  const EXTRAS = ['bcrypt-hash', 'argon2-hash', 'vlsm-planner', 'cidr-aggregate', 'cidr-exclude', 'cidr-overlap-check', 'cidr-lookup',
    'ipv6-eui64', 'ip-address-list', 'react-playground', 'api-client',
    // Developer Reference became Cheatsheets: its id and a search entry per sheet.
    'dev-reference', ...CHEATSHEETS.map((m) => cheatAliasId(m.id)),
    // The JWT Inspector screen became a mode of JWT.
    'jwt-inspect'];
  expect(seen.filter((s) => !PACK.includes(s)).sort()).toEqual([...EXTRAS].sort());
  // Retired slugs open their new home through legacyIds instead of a mode or alias here.
  const live = PACK.filter((s) => !RETIRED_IDS.includes(s));
  expect(live.filter((s) => !seen.includes(s))).toEqual([]);
  expect(seen.filter((s) => !RETIRED_IDS.includes(s)).length).toBe(live.length + EXTRAS.length);
});

// Modes that need a file, a canvas or a real layout engine cannot run under jsdom.
const NEEDS_BROWSER = new Set(['file-hash', 'placeholder-image', 'favicon-generator', 'app-icon-generator', 'og-image-maker', 'code-to-image', 'sprite-sheet-generator', 'html-to-pdf']);
const size = (o: Output): number => o.kind === 'code' ? o.value.length : o.kind === 'kv' ? o.rows.length : o.kind === 'table' ? o.rows.length
  : o.kind === 'multi' ? Math.min(...o.parts.map((p) => size(p.output))) : o.kind === 'html' ? o.html.length : 1;

describe('every mode gives a result with its defaults and sample', () => {
  for (const tool of mine()) {
    for (const mode of tool.modes ?? []) {
      if (NEEDS_BROWSER.has(mode.id) || ownIds(tool, [mode.id]).length === 0) continue;
      it(mode.id, async () => {
        const input = Object.fromEntries((mode.inputs ?? []).filter((i) => i.kind === 'code').map((i) => [i.id, (i as { sample?: string }).sample ?? '']));
        const r = await runMode(mode, { input, opt: {}, files: {} }, [], api, new AbortController().signal);
        expect(r.error, r.error).toBeUndefined();
        expect(r.idle).toBeUndefined();
        expect(size(r.output!)).toBeGreaterThan(0);
      }, 30000);
    }
  }
});
