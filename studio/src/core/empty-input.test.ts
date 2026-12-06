import { describe, expect, it } from 'vitest';
import { allTools } from './registry';
import { runMode } from './runner';
import { api } from '~/platform/api';

describe('empty input', () => {
  it('never shows an error before the user has given a tool anything', async () => {
    const bad: string[] = [];
    for (const tool of allTools()) {
      for (const mode of tool.modes ?? []) {
        if (!(mode.inputs ?? []).length || mode.runsOn === 'backend') continue;
        // jsdom never fires image load events, so a mode that draws without needing input
        // (QR codes from default text, for example) cannot finish here. Those are checked in the browser.
        const r = await Promise.race([
          runMode(mode, { input: {}, opt: {}, files: {} }, [], api, new AbortController().signal),
          new Promise<{ error?: string }>((res) => setTimeout(() => res({}), 1500)),
        ]);
        // jsdom has no canvas; modes that draw without needing input are checked in the browser instead.
        if (r.error && /imageSmoothingQuality|getContext|canvas/i.test(r.error)) continue;
        if (r.error) bad.push(`${mode.id}: ${r.error.split('\n')[0].slice(0, 90)}`);
      }
    }
    expect(bad).toEqual([]);
  }, 60_000);
});
