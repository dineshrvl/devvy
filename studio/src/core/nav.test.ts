import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { allTools, findEntry } from './registry';
import { STUDIOS, ownerOf, navProblems, placeOf, studioView, crumbOf, groupIntoStudios, studiosByCategory, searchStudios } from './nav';
import { CATEGORIES } from './types';

describe('navigation model (studios)', () => {
  it('reaches every screen and mode, with no unknown references', () => {
    expect(navProblems()).toEqual([]);
  });

  it('has a few dozen studios, each in a known category', () => {
    expect(STUDIOS.length).toBeGreaterThanOrEqual(25);
    expect(STUDIOS.length).toBeLessThanOrEqual(40);
    const cats = new Set<string>(CATEGORIES.map((c) => c.id));
    for (const s of STUDIOS) for (const c of [s.category, ...(s.also ?? [])]) expect(cats.has(c), `${s.id}: ${c}`).toBe(true);
  });

  it('opens conversions in Converters, and a screen in its own studio', () => {
    expect(placeOf('json-to-csv')).toMatchObject({ studio: { id: 'converters' }, section: { id: 'json' } });
    expect(placeOf('csv-to-json')?.studio.id).toBe('converters');
    expect(placeOf('json-tools')).toMatchObject({ studio: { id: 'json' }, section: { id: 'format' } });
    // A mode of a screen listed whole opens on that screen's section.
    expect(placeOf('json-formatter')).toMatchObject({ studio: { id: 'json' }, section: { id: 'format' }, item: { slug: 'json-tools' } });
    expect(placeOf('json-diff')).toMatchObject({ studio: { id: 'compare' }, section: { id: 'json' } });
    expect(placeOf('csv-tools')).toMatchObject({ studio: { id: 'csv' }, section: { id: 'clean' } });
    expect(placeOf('diff-tool')?.studio.id).toBe('compare');
    expect(placeOf('csv-formatter')).toMatchObject({ studio: { id: 'csv' }, section: { id: 'clean' } });
    expect(placeOf('pdf-merge')).toMatchObject({ studio: { id: 'pdf' }, section: { id: 'organise' } });
  });

  it('prefers the studio the user is in when it lists the slug', () => {
    expect(placeOf('json-to-csv', { studio: 'json' })).toMatchObject({ studio: { id: 'json' }, section: { id: 'convert' } });
    expect(placeOf('json-to-csv', { studio: 'csv' })).toMatchObject({ studio: { id: 'csv' }, section: { id: 'convert' } });
    // A studio that does not list it is ignored.
    expect(placeOf('json-to-csv', { studio: 'pdf' })?.studio.id).toBe('converters');
  });

  it('gives every screen and mode a breadcrumb', () => {
    for (const t of allTools()) {
      expect(crumbOf(t.id), t.id).toBeTruthy();
      for (const m of t.modes ?? []) expect(crumbOf(m.id), m.id).toBeTruthy();
    }
    expect(crumbOf('json-to-csv')).toMatchObject({ category: 'data', studio: { name: 'Converters' }, section: { name: 'JSON from/to' } });
  });

  it('filters a studio to the visible screens and shows a one-screen studio as that screen', () => {
    const json = STUDIOS.find((s) => s.id === 'json')!;
    const only = studioView(json, (t) => t.id === 'json-tools')!;
    expect(only.sections.map((s) => s.id)).toEqual(['format']);
    expect(only.single?.slug).toBe('json-tools');
    expect(studioView(json, () => false)).toBeUndefined();
    expect(studioView(STUDIOS.find((s) => s.id === 'regex')!)?.single?.tool.id).toBe('regex-studio');
    expect(studioView(json)?.single).toBeUndefined();
  });

  it('groups tools into their owning studios, leaving unowned ones loose', () => {
    const tools = ['json-tools', 'csv-tools', 'pdf-merge'].map((s) => findEntry(s)!.tool);
    const fake = { ...tools[0], id: 'my-own', name: 'Mine' };
    const g = groupIntoStudios([...tools, fake]);
    expect(g.studios.map((s) => s.studio.id).sort()).toEqual(['csv', 'json', 'pdf']);
    expect(g.loose.map((t) => t.id)).toEqual(['my-own']);
    const byCat = studiosByCategory(allTools());
    expect(byCat.get('data')!.studios.map((s) => s.studio.id)).toEqual(expect.arrayContaining(['json', 'csv', 'converters', 'compare']));
    const total = new Set([...byCat.values()].flatMap((x) => x.studios.map((s) => s.studio.id)));
    expect(total.size).toBe(STUDIOS.length);
  });

  it('finds studios by name', () => {
    expect(searchStudios('converters')[0].studio.id).toBe('converters');
  });
});

/**
 * The map in docs/navigation.md, between its markers: every studio with its sections and items.
 * `npm run docs` (WRITE_DOCS=1) rewrites it; otherwise it is checked to be current.
 */
describe('docs/navigation.md', () => {
  it('lists every studio, section and item as the model has them', () => {
    const file = resolve(process.cwd(), '../docs/navigation.md');
    const lines: string[] = [];
    const cats = new Map(CATEGORIES.map((c) => [c.id, c.name]));
    for (const c of CATEGORIES) {
      const list = STUDIOS.filter((x) => x.category === c.id);
      if (!list.length) continue;
      lines.push(`### ${c.name}`, '');
      for (const st of list) {
        const also = st.also?.length ? ` (also under ${st.also.map((a) => cats.get(a)).join(', ')})` : '';
        lines.push(`**${st.name}** \`${st.id}\`${also}: ${st.description}`, '');
        lines.push(`Owns: ${st.tools.map((t) => `\`${t}\``).join(', ')}`, '');
        lines.push('| Section | Items |', '|---|---|');
        for (const sec of st.sections) lines.push(`| ${sec.name} (\`${sec.id}\`) | ${sec.items.map((i) => `${i.name ?? findEntry(i.slug)?.name ?? i.slug} \`${i.slug}\``).join(', ')} |`);
        lines.push('');
      }
    }
    const map = lines.join('\n');
    const doc = readFileSync(file, 'utf8');
    const start = '<!-- nav-map:start -->';
    const end = '<!-- nav-map:end -->';
    const next = `${doc.slice(0, doc.indexOf(start) + start.length)}\n\n${map}\n${doc.slice(doc.indexOf(end))}`;
    if (process.env.WRITE_DOCS) writeFileSync(file, next);
    else expect(doc, 'docs/navigation.md is out of date: run npm run docs').toBe(next);
    expect(ownerOf('json-tools')?.id).toBe('json');
  });
});
