import { describe, expect, it } from 'vitest';
import { allTools } from '~/core/registry';
import { DESKTOP_ONLY, reachOf } from './reach';

describe('reach', () => {
  it('every desktop-only id is a real tool that needs the backend', () => {
    const tools = new Map(allTools().map((t) => [t.id, t]));
    for (const id of DESKTOP_ONLY) {
      const t = tools.get(id);
      expect(t, id).toBeTruthy();
      expect(reachOf(t!), id).toBe('desktop');
    }
  });
  it('heavy tools need the backend and the rest run in the browser', () => {
    const tools = allTools();
    expect(tools.some((t) => reachOf(t) === 'heavy' || t.modes?.some((m) => reachOf(t, m) === 'heavy'))).toBe(true);
    expect(tools.filter((t) => reachOf(t) === 'browser').length).toBeGreaterThan(50);
  });
});
