import { describe, expect, it } from 'vitest';
import { BULK_MODES, bulkPlan, canBulk, MAX_FILE_ROWS, MAX_TEXT_ROWS, toolCanBulk } from './bulk';
import { allTools, findEntry, searchEntries } from './registry';

describe('bulk opt-in list', () => {
  it('names only modes that exist, with fields that exist', () => {
    const problems: string[] = [];
    for (const [id] of Object.entries(BULK_MODES)) {
      const e = findEntry(id);
      const mode = e?.mode ?? e?.tool.modes?.find((m) => m.id === id);
      if (!mode) { problems.push(`${id}: no such mode`); continue; }
      const plan = bulkPlan(mode)!;
      const fields = [...(mode.inputs ?? []).map((i) => i.id), ...(mode.options ?? []).map((o) => o.id)];
      if (plan.target && !fields.includes(plan.target)) problems.push(`${id}: no field "${plan.target}"`);
      if (plan.input !== 'rows' && !(mode.inputs ?? []).length) problems.push(`${id}: takes files but has no input`);
      if (plan.input === 'files' && plan.target && !(mode.inputs ?? []).some((i) => i.id === plan.target)) problems.push(`${id}: files go into "${plan.target}", which is not an input`);
    }
    expect(problems).toEqual([]);
  });

  it('turns bulk on for the modes the request names', () => {
    for (const id of ['qr-generator', 'barcode-generator', 'hash-generator', 'camel-case', 'slug-generator', 'base64', 'url-encoder', 'yaml-json', 'json-to-csv',
      'email-list-checker', 'iban-validator', 'aba-routing', 'gstin-validator', 'pan-validator', 'ifsc-validator', 'card-number-checker', 'national-id-checker', 'phone-to-e164',
      'vat-calculator', 'take-home-pay', 'emi-calculator', 'unit-converter', 'date-difference', 'age-calculator', 'amount-in-words',
      'image-resize', 'image-convert', 'pdf-compress', 'pdf-protect', 'pdf-to-text', 'pdf-to-images', 'pdf-page-numbers', 'pdf-watermark',
      'word-to-pdf-office', 'xlsx-to-pdf', 'pptx-to-pdf-office', 'video-compress', 'video-converter', 'extract-audio', 'subtitle-converter']) {
      expect(canBulk(findEntry(id)?.mode), id).toBe(true);
    }
  });

  it('derives rows, files and limits', () => {
    const qr = bulkPlan(findEntry('qr-generator')!.mode)!;
    expect(qr).toMatchObject({ input: 'rows', output: 'files', target: 'content', keep: ['PNG'], combine: true, max: MAX_FILE_ROWS });
    expect(bulkPlan(findEntry('camel-case')!.mode)).toMatchObject({ input: 'rows', output: 'text', target: 'src', max: MAX_TEXT_ROWS });
    expect(bulkPlan(findEntry('pdf-compress')!.mode)).toMatchObject({ input: 'files', output: 'files', target: 'file' });
    expect(bulkPlan(findEntry('base64')!.mode)).toMatchObject({ input: 'both', output: 'text' });
    expect(bulkPlan(findEntry('pdf-merge')!.mode)).toBeNull();
  });

  it('marks screens and lets search find them by "bulk" and "batch"', () => {
    expect(toolCanBulk(allTools().find((t) => t.id === 'codes')!)).toBe(true);
    const bulk = searchEntries('bulk qr', 20).map((e) => e.slug);
    expect(bulk).toContain('qr-generator');
    expect(searchEntries('batch gstin', 20).map((e) => e.slug)).toContain('gstin-validator');
  });
});
