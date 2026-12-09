import { afterEach, describe, expect, it } from 'vitest';
import security from './security';
import { backendCompress } from './_securityRun';
import { guessFileColumn, LADDER, mask, matchFiles, searchLadder, withGrayscale } from './_bulk';
import { asFile, filesOf, makePdf, run } from './_testkit';

const real = { ...backendCompress };
afterEach(() => { Object.assign(backendCompress, real); });
const down = async () => { throw new Error('Backend not connected. Start the Devvy backend to use this tool.'); };

describe('matching files to rows', () => {
  const rows = [{ file: '1001.pdf', id: '1001', pan: 'ABCPR1234K' }, { file: 'Vikram.PDF', id: '1002', pan: 'BCDPS2345L' }, { file: '', id: '10', pan: 'X' }];
  it('finds the file-name column', () => {
    expect(guessFileColumn(['id', 'File Name'], [])).toBe('File Name');
    expect(guessFileColumn(['id', 'doc'], [{ id: '1', doc: 'a.pdf' }])).toBe('doc');
    expect(guessFileColumn(['id'], [{ id: '1' }])).toBeNull();
  });
  it('matches by exact name, with or without .pdf and capitals', () => {
    const m = matchFiles(['1001.pdf', 'vikram.pdf', 'nobody.pdf'], rows, { by: 'name', column: 'file' });
    expect(m.map((x) => x.row?.id ?? x.why)).toEqual(['1001', '1002', 'No row has this file name in column file']);
  });
  it('matches an ID that is a whole word in the file name, and refuses an ambiguous one', () => {
    const m = matchFiles(['payslip-1001-march.pdf', 'payslip-10010.pdf', 'payslip-10-1001.pdf'], rows, { by: 'name', column: 'id' });
    expect(m[0].row?.pan).toBe('ABCPR1234K');
    expect(m[1].row).toBeNull();
    expect(m[2].why).toMatch(/More than one row/);
  });
  it('matches in natural order', () => {
    const m = matchFiles(['f10.pdf', 'f2.pdf', 'f1.pdf', 'f3.pdf'], rows, { by: 'order' });
    expect(m.map((x) => x.row?.id ?? 'none')).toEqual(['none', '1002', '1001', '10']);
  });
  it('masks passwords', () => { expect(mask('12031990')).toBe('1••••••0'); expect(mask('ab')).toBe('••'); });
});

describe('searching for the setting that fits', () => {
  const sizes = [900, 700, 500, 400, 300, 250, 200, 150];
  it('takes the gentlest setting under the target in a few tries', async () => {
    let calls = 0;
    const r = await searchLadder(sizes.length, 420, async (i) => { calls++; return { size: sizes[i] }; });
    expect([r.index, r.reached, r.best.size]).toEqual([3, true, 400]);
    expect(calls).toBeLessThanOrEqual(4);
  });
  it('returns the smallest result when nothing fits', async () => {
    const r = await searchLadder(sizes.length, 100, async (i) => ({ size: sizes[i] }));
    expect([r.index, r.reached]).toEqual([7, false]);
  });
  it('adds grayscale steps at the end', () => {
    expect(withGrayscale()).toHaveLength(LADDER.length + 3);
    expect(withGrayscale().at(-1)).toMatchObject({ grayscale: true, dpi: 40 });
  });
});

describe('Compress to a size', () => {
  it('keeps trying stronger settings on the backend until the file fits', async () => {
    const pdf = asFile(await makePdf(2), 'scan.pdf');
    const big = new File([new Uint8Array(3 * 1024 * 1024)], 'scan.pdf', { type: 'application/pdf' });
    const tried: string[] = [];
    backendCompress.post = async (_api, form) => {
      const dpi = Number(form.get('dpi'));
      tried.push(`${dpi}/${form.get('quality')}`);
      return { blob: new Blob([new Uint8Array(dpi * 10 * 1024)]), engine: 'pypdf+pillow+qpdf', recompressed: 3, found: 3 };
    };
    const out = await run(security, 'pdf-compress-target', { file: [big] }, { target: 1, unit: 'mb' });
    const [file] = filesOf(out);
    expect(file.filename).toBe('scan-under-1MB.pdf');
    expect(file.blob.size).toBeLessThanOrEqual(1024 * 1024);
    expect(file.blob.size).toBe(100 * 10 * 1024); // 100 DPI is the gentlest step under 1 MB
    expect(tried.length).toBeLessThanOrEqual(4);
    const result = out.kind === 'multi' ? out.parts[1].output : null;
    expect(result?.kind === 'kv' && result.rows.find((r) => r.label === 'Setting used')?.value).toBe('100 DPI, JPEG quality 55');
    // a file already under the limit is left alone
    const small = await run(security, 'pdf-compress-target', { file: [pdf] }, { target: 1, unit: 'mb' });
    expect(small.kind === 'kv' && small.rows[0].label).toBe('Already under the limit');
  });
  it('says when the limit cannot be reached, and stops when the backend is required but down', async () => {
    const big = new File([new Uint8Array(3 * 1024 * 1024)], 'text.pdf', { type: 'application/pdf' });
    backendCompress.post = async () => ({ blob: new Blob([new Uint8Array(2 * 1024 * 1024)]), engine: 'qpdf', recompressed: 0, found: 0 });
    const out = await run(security, 'pdf-compress-target', { file: [big] }, { target: 500, unit: 'kb' });
    const result = out.kind === 'multi' ? out.parts[1].output : null;
    expect(result?.kind === 'kv' && result.rows[0].label).toBe('Could not reach the limit');
    expect(filesOf(out)[0].filename).toBe('text-compressed.pdf');
    backendCompress.post = down;
    await expect(run(security, 'pdf-compress-target', { file: [big] }, { target: 1, unit: 'mb', engine: 'backend' })).rejects.toThrow(/Backend not connected/);
  });
});

describe('Protect each file from a list', () => {
  const list = () => new File(['file,employee_id,name,pan,dob\n1001.pdf,1001,Asha Rao,ABCPR1234K,1990-03-12\n1002.pdf,1002,Vikram Shah,BCDPS2345L,14/07/1988\n1003.pdf,1003,No Date,CDEPT3456M,'], 'staff.csv', { type: 'text/csv' });
  const pdfs = (...names: string[]) => names.map((n) => new File(['%PDF-1.7'], n, { type: 'application/pdf' }));
  const backend = (sent: [string, string, string][], fail = '') => ({
    blob: async (path: string, form: FormData) => {
      expect(path).toBe('/studio/pdf/protect');
      const f = form.get('file') as File;
      if (f.name === fail) throw new Error('This PDF is already protected. Use Change password instead.');
      sent.push([f.name, String(form.get('user_password')), String(form.get('owner_password'))]);
      return new Blob(['%PDF-locked'], { type: 'application/pdf' });
    },
  });
  it('sends each file to the backend with its own password and reports the rest', async () => {
    const sent: [string, string, string][] = [];
    const out = await run(security, 'pdf-protect-bulk', { files: pdfs('1001.pdf', '1002.pdf', 'stranger.pdf', '1003.pdf'), list: [list()] },
      { password: '{name|upper|first:4}{dob|date:DDMM}', by: 'name', owner: '' }, backend(sent));
    expect(sent).toEqual([['1001.pdf', 'ASHA1203', 'ASHA1203'], ['1002.pdf', 'VIKR1407', 'VIKR1407'], ['1003.pdf', 'NO D', 'NO D']]);
    expect(filesOf(out).map((f) => f.filename)).toEqual(['1001.pdf', '1002.pdf', '1003.pdf']);
    const report = out.kind === 'multi' ? out.parts[1] : null;
    expect(report?.title).toBe('Report (1 not protected)');
    expect(report?.output.kind === 'table' && report.output.rows).toEqual([
      ['1001.pdf', '1001.pdf', 'A••••••3', 'Protected'], ['1002.pdf', '1002.pdf', 'V••••••7', 'Protected'],
      ['stranger.pdf', '', '', 'No row has this file name in column file'], ['1003.pdf', '1003.pdf', 'N••D', 'Protected']]);
  });
  it('matches by an ID column and order, uses one owner password, and shows passwords when asked', async () => {
    const sent: [string, string, string][] = [];
    const out = await run(security, 'pdf-protect-bulk', { files: pdfs('payslip-1002-mar.pdf', 'already.pdf'), list: [list()] },
      { password: '{pan|lower}', by: 'name', column: 'Employee ID', owner: 'hr-master', show: true }, backend(sent, 'already.pdf'));
    expect(sent).toEqual([['payslip-1002-mar.pdf', 'bcdps2345l', 'hr-master']]);
    const report = out.kind === 'multi' ? out.parts[1].output : null;
    expect(report?.kind === 'table' && report.rows[0]).toEqual(['payslip-1002-mar.pdf', '1002', 'bcdps2345l', 'Protected']);
    const sent2: [string, string, string][] = [];
    await run(security, 'pdf-protect-bulk', { files: pdfs('b.pdf', 'a.pdf'), list: [list()] }, { password: '{dob|date:DD-MM-YYYY}', by: 'order' }, backend(sent2));
    expect(sent2).toEqual([['b.pdf', '14-07-1988', '14-07-1988'], ['a.pdf', '12-03-1990', '12-03-1990']]);
  });
  it('stops before sending anything when the pattern names a missing column, and waits for a pattern', async () => {
    const sent: [string, string, string][] = [];
    await expect(run(security, 'pdf-protect-bulk', { files: pdfs('1001.pdf'), list: [list()] }, { password: '{aadhaar}' }, backend(sent))).rejects.toThrow(/no column named "aadhaar"/);
    expect(sent).toEqual([]);
    await expect(run(security, 'pdf-protect-bulk', { files: pdfs('1001.pdf'), list: [list()] }, {}, backend(sent))).rejects.toThrow(/idle: Enter the password pattern/);
    await expect(run(security, 'pdf-protect-bulk', { files: pdfs('1001.pdf'), list: [list()] }, { password: '{pan}', column: 'nope' }, backend(sent))).rejects.toThrow(/no column named "nope"/);
  });
});

