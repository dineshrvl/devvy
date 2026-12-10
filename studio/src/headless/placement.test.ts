import { describe, expect, it } from 'vitest';
import { entries, functionConfig } from '~/headless';
import { placeOf } from '~/core/nav';

/**
 * What the JetBrains plugin's catalogue is exported from (jetbrains/scripts/export-catalog.mjs): each
 * entry says where the app opens it, so the IDE's breadcrumb and the place it opens agree.
 */
describe('the headless catalogue for hosts', () => {
  it('gives each entry the studio and section the app opens it in', () => {
    const all = entries();
    const diff = all.find((e) => e.slug === 'json-diff')!;
    const p = placeOf('json-diff')!;
    expect(diff).toMatchObject({ studio: p.studio.id, section: p.section.id });
    for (const e of all.slice(0, 200)) {
      const place = placeOf(e.slug);
      if (place) expect(e, e.slug).toMatchObject({ studio: place.studio.id, section: place.section.id });
      else expect(e.studio, e.slug).toBeUndefined();
    }
  });

  it('has no business functions in the public app', () => {
    expect(functionConfig()).toEqual({ functions: [], ownCategories: [] });
  });
});
