import { describe, expect, it } from 'vitest';
import partition from '../../../catalogue/partition.json';
import { findEntry } from '~/core/registry';
import { runMode } from '~/core/runner';
import type { Output } from '~/core/types';

const slugs = (partition as Record<string, string[]>)['text'];
const NEEDS_MORE = new Set(['encrypt-text', 'decrypt-text', 'pdf-to-text', 'image-to-ascii']); // need a passphrase or a file

const isEmpty = (o: Output): boolean =>
  o.kind === 'code' ? !o.value.trim() : o.kind === 'kv' ? !o.rows.length : o.kind === 'multi' ? o.parts.every((p) => isEmpty(p.output)) : o.kind === 'files' ? !o.files.length : false;

describe('every text mode gives a result for its sample', () => {
  for (const slug of slugs) {
    const entry = findEntry(slug);
    const mode = entry?.tool.modes?.find((m) => m.id === slug);
    if (!mode) continue; // custom views are covered by their own tests
    it(slug, async () => {
      const input = Object.fromEntries((mode.inputs ?? []).filter((i) => i.kind === 'code').map((i) => [i.id, (i as { sample?: string }).sample ?? '']));
      const r = await runMode(mode, { input, opt: {}, files: {} }, [], {} as any, new AbortController().signal);
      expect(r.error).toBeUndefined();
      if (NEEDS_MORE.has(slug)) { expect(r.output).toBeUndefined(); expect(r.idle).toBeDefined(); return; }
      expect(r.output).toBeDefined();
      expect(isEmpty(r.output!)).toBe(false);
    });
    it(`${slug} waits quietly when the input is empty`, async () => {
      if (!(mode.inputs ?? []).length) return;
      const r = await runMode(mode, { input: {}, opt: {}, files: {} }, [], {} as any, new AbortController().signal);
      expect(r.error).toBeUndefined();
      expect(r.output).toBeUndefined();
    });
  }
  it('custom views are registered under their slugs', () => {
    for (const slug of ['markdown-editor', 'markdown-preview', 'text-diff', 'markdown-diff', 'latex-editor']) expect(findEntry(slug)?.tool.view, slug).toBeTypeOf('function');
  });
});
