import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import checklist from '../../catalogue/checklist.json';
import { allTools, findEntry } from './registry';

/**
 * The list `scripts/e2e/all-tools.mjs` walks: every catalogue slug and every screen, with what the
 * script needs to drive it (sample input, file inputs, Run or live). Written to $WRITE_TOOL_LIST
 * when that is set; otherwise only checked.
 */
describe('tool list for the all-tools smoke test', () => {
  it('lists every catalogue slug and every screen', () => {
    const rows: Record<string, unknown>[] = [];
    const seen = new Set<string>();
    const describe = (slug: string, source: 'catalogue' | 'screen') => {
      const e = findEntry(slug);
      if (!e) return { slug, source, missing: true };
      const t = e.tool;
      const mode = e.mode ?? (t.modes?.find((m) => m.id === slug) ?? t.modes?.[0]);
      const view = !!t.view || !!mode?.view;
      return {
        slug, source, tool: t.id, name: e.name, screen: t.name, category: t.category, view,
        needsBackend: !!t.needsBackend || mode?.runsOn === 'backend',
        mode: view ? undefined : mode?.id,
        live: view ? undefined : (mode?.live ?? mode?.runsOn !== 'backend'),
        sample: view ? undefined : (mode?.inputs ?? []).some((i) => i.kind === 'code' && !!i.sample),
        files: view ? undefined : (mode?.inputs ?? []).filter((i) => i.kind === 'file').map((i) => ({ accept: (i as { accept?: string }).accept ?? '', multiple: !!(i as { multiple?: boolean }).multiple })),
        codeInputs: view ? undefined : (mode?.inputs ?? []).filter((i) => i.kind === 'code').length,
      };
    };
    for (const slug of checklist as string[]) { rows.push(describe(slug, 'catalogue')); seen.add(findEntry(slug)?.tool.id ?? slug); }
    for (const t of allTools()) if (!seen.has(t.id)) { rows.push(describe(t.id, 'screen')); seen.add(t.id); }
    expect(rows.filter((r) => r.missing)).toEqual([]);
    expect(rows.length).toBeGreaterThanOrEqual((checklist as string[]).length);
    if (process.env.WRITE_TOOL_LIST) writeFileSync(process.env.WRITE_TOOL_LIST, JSON.stringify(rows, null, 1));
  });
});
