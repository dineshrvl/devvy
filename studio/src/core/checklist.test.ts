import { describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { allTools } from './registry';
import { CATEGORIES } from './types';

/**
 * Writes docs/TESTING.md: a manual test checklist, ordered so the things automated
 * tests cannot reach come first. Regenerate with `npm run checklist`.
 */
describe('test checklist', () => {
  it('writes docs/TESTING.md when asked (WRITE_DOCS=1)', () => {
    const tools = allTools();
    type Row = { tool: string; what: string; why: string; cat: string };
    const views: Row[] = [], files: Row[] = [], backend: Row[] = [], live: Row[] = [];

    for (const t of tools) {
      const cat = CATEGORIES.find((c) => c.id === t.category)?.name ?? t.category;
      if (t.view) {
        views.push({ tool: t.name, what: t.aliases?.length ? `${t.aliases.length + 1} entry points` : 'whole screen', why: 'interaction', cat });
        continue;
      }
      for (const m of t.modes ?? []) {
        const name = (t.modes?.length ?? 0) > 1 ? `${t.name} · ${m.name}` : t.name;
        const hasFile = (m.inputs ?? []).some((i) => i.kind === 'file');
        if (m.view) views.push({ tool: name, what: m.id, why: 'interaction', cat });
        else if (m.runsOn === 'backend') backend.push({ tool: name, what: m.id, why: 'needs the backend', cat });
        else if (hasFile) files.push({ tool: name, what: m.id, why: 'needs a real file', cat });
        else live.push({ tool: name, what: m.id, why: 'runs as you type', cat });
      }
    }

    const section = (title: string, note: string, rows: Row[]) => {
      if (!rows.length) return [];
      const byCat = new Map<string, Row[]>();
      for (const r of rows) byCat.set(r.cat, [...(byCat.get(r.cat) ?? []), r]);
      return [`## ${title} (${rows.length})`, '', note, '',
        ...[...byCat.entries()].flatMap(([cat, list]) => [`### ${cat}`, '', ...list.map((r) => `- [ ] **${r.tool}** — \`${r.what}\``), '']),
      ];
    };

    const md = ['# Manual test checklist', '',
      `Generated from the tool registry by \`npm run checklist\` in \`studio/\`. ${tools.length} screens.`,
      'Automated tests already run every text and option tool with its sample input, so those',
      'are the least likely to be broken. This list is ordered by what automation cannot reach.',
      '', '**Before you start:** run the backend (`backend/scripts/dev_backend.sh`) and the app',
      '(`cd studio && npm run dev`). Press F1 on any tool to see what it should do.', '',
      '**End-to-end scripts:** `studio/scripts/e2e/` drives the built app in Chrome against the real backend (and, for gRPC, a local grpcio test server, `backend/tests/grpc_demo_server.py`).', 'Build once in `studio/` with `npx vite build && npm run build:runner`, then run `node scripts/e2e/grpc.mjs` or `node scripts/e2e/workflows.mjs`.', 'They need Chrome or Chromium (`CHROME=<path>` if it is not on the PATH) and Python with the backend requirements plus grpcio-tools and grpcio-reflection.', '`E2E_SHOTS=<folder>` keeps the screenshots and `E2E_HEADED=1` shows the browser. Each prints PASS or FAIL per scenario and exits non-zero on a failure.', '',
      ...section('1. Screens with their own interface', 'These need a person: dragging, drawing, canvases, editors. Nothing else can check them.', views),
      ...section('2. Tools that take a file', 'Give each a real file of its kind. Check the result opens correctly elsewhere.', files),
      ...section('3. Tools that use the backend', 'Confirm the backend is connected first. Check the error message when it is stopped.', backend),
      ...section('4. Tools that run as you type', 'Automated tests cover these with sample input. Spot-check and look at the layout.', live),
    ].join('\n');

    expect(md.length).toBeGreaterThan(1000);
    if (process.env.WRITE_DOCS === '1') {
      const dir = join(process.cwd(), '..', 'docs');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'TESTING.md'), md);
    }
  });
});
