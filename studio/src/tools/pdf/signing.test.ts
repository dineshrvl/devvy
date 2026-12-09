import { afterEach, describe, expect, it } from 'vitest';
import tool from './security';
import { engineLabel } from './_securityRun';
import { pdfBackend, type SignatureCheck, type SignOptions } from './_backend';
import { MM } from './_pages';
import { asFile, filesOf, makePdf, run } from './_testkit';

const real = { ...pdfBackend };
afterEach(() => { Object.assign(pdfBackend, real); });
const signer = { subject: 'Ada Tester', issuer: 'Ada Tester', self_signed: true, subject_full: 'Common Name: Ada Tester', valid_from: '2026-01-01T00:00:00+00:00', valid_to: '2027-01-01T00:00:00+00:00' };
const cert = new File([Uint8Array.of(1, 2, 3)], 'me.p12');

describe('certificate signatures', () => {
  it('sends the certificate and options to the backend and reports how the result will be seen', async () => {
    let sent: SignOptions | null = null;
    pdfBackend.sign = async (_f, o) => { sent = o; return { bytes: Uint8Array.of(37, 80, 68, 70), info: { ...signer, field: 'Signature1', level: 'PAdES B-B', visible: true, expired: false } }; };
    const f = { file: [asFile(await makePdf(1), 'deal.pdf')], cert: [cert] };
    const out: any = await run(tool, 'pdf-sign-certificate', f, { password: 'pw', reason: ' Approved ', visible: true, page: 2, x: 10, y: 20, w: 60, h: 20 });
    expect(sent!.certPassword).toBe('pw');
    expect(sent!.reason).toBe('Approved');
    expect(sent!.box).toEqual({ page: 2, x: 10 * MM, y: 20 * MM, w: 60 * MM, h: 20 * MM });
    expect(filesOf(out)[0].filename).toBe('deal-signed.pdf');
    const rows = out.parts[1].output.rows;
    expect(rows[0]).toMatchObject({ label: 'Signed by', value: 'Ada Tester' });
    expect(rows[1].value).toBe('PAdES B-B, visible on page 2');
    expect(rows[2].value).toBe("Self-signed: not trusted by other people's readers");
    expect(rows[3]).toMatchObject({ label: 'Certificate valid until', value: '2027-01-01' });
    await run(tool, 'pdf-sign-certificate', f, { password: 'pw' });
    expect(sent!.box).toBeUndefined();
    await expect(run(tool, 'pdf-sign-certificate', { file: f.file }, {})).rejects.toThrow(/idle: Add your certificate file/);
    pdfBackend.sign = async () => { throw new Error('The certificate could not be opened. Check that it is a .p12 or .pfx file and that its password is right.'); };
    await expect(run(tool, 'pdf-sign-certificate', f, { password: 'bad' })).rejects.toThrow(/password is right/);
  });
  it('reports each signature with integrity and trust kept apart', async () => {
    const base: SignatureCheck = { field: 'Signature1', kind: 'signature', summary: 'Intact, but the signer is not verified', signer, intact: true, valid: true, trusted: false, changes_allowed: true,
      time: '2026-12-06T07:20:25.106262+00:00', time_source: "the signer's own computer clock, which is not proof", integrity: 'Not changed after signing.', coverage_text: 'The signature covers the whole file.',
      trust: 'Trust is not established. The certificate is self-signed.', revocation: 'Not checked.', format: 'ETSI.CAdES.detached', digest: 'sha256', reason: 'Approved' };
    let args: unknown[] = [];
    pdfBackend.verify = async (_f, roots, system, _s, _a, password) => { args = [roots?.length, system, password]; return { count: 2, note: 'A signature is trusted only when its certificate chains to a trusted root.', trust_roots_supplied: 0, system_trust_store: false,
      signatures: [base, { field: 'Signature2', summary: 'Could not be checked', error: 'This signature could not be checked (ValueError).', intact: false, valid: false, trusted: false }] }; };
    const out: any = await run(tool, 'pdf-verify-signatures', { file: [asFile(await makePdf(1))] }, { system: false, password: 'open' });
    expect(args).toEqual([0, false, 'open']);
    expect(out.parts.map((p: any) => p.title)).toEqual(['Summary', 'Signature1', 'Signature2', 'Table']);
    expect(out.parts[0].output.rows[0].value).toBe('2: 1 intact, 0 trusted');
    expect(out.parts[0].output.rows.at(-1)).toMatchObject({ label: 'Trusted roots used', value: 'none', hint: 'With no trusted root, no signature can be shown as trusted.' });
    const first = Object.fromEntries(out.parts[1].output.rows.map((r: any) => [r.label, r]));
    expect(first['Signed at']).toMatchObject({ value: '2026-12-06 07:20:25+00:00', hint: "According to the signer's own computer clock, which is not proof." });
    expect(first.Integrity.value).toBe('Not changed after signing.');
    expect(first.Trust).toMatchObject({ value: 'Not established', hint: 'Trust is not established. The certificate is self-signed.' });
    expect(first.Issuer.value).toMatch(/^Self-signed/);
    expect(first['Certificate valid'].value).toBe('2026-01-01 to 2027-01-01');
    expect(out.parts[2].output.rows).toEqual([{ label: 'Result', value: 'Could not be checked', hint: 'This signature could not be checked (ValueError).' }]);
    expect(out.parts[3].output.rows[0]).toEqual(['Signature1', 'Intact, but the signer is not verified', 'Ada Tester', '2026-12-06 07:20:25+00:00', 'Not changed after signing.', 'Not established']);
    pdfBackend.verify = async () => ({ count: 0, signatures: [], note: '', trust_roots_supplied: 0, system_trust_store: true });
    const none: any = await run(tool, 'pdf-verify-signatures', { file: [asFile(await makePdf(1))] });
    expect(none.rows[0].value).toBe('No certificate signatures');
  });
  it('makes a test certificate that is labelled as not trusted', async () => {
    let args: unknown[] = [];
    pdfBackend.testCertificate = async (name, password, days) => { args = [name, password, days]; return new Blob([Uint8Array.of(48)]); };
    const out: any = await run(tool, 'pdf-test-certificate', {}, { name: ' Ada ', password: 'secret', days: 30 });
    expect(args).toEqual(['Ada', 'secret', 30]);
    expect(filesOf(out)[0].filename).toBe('test-certificate.p12');
    expect(out.parts[1].output.rows[0]).toMatchObject({ value: 'Self-signed test certificate', hint: expect.stringContaining('Not trusted by other people') });
    await expect(run(tool, 'pdf-test-certificate', {}, { name: 'Ada' })).rejects.toThrow(/idle: Type a password/);
  });
  it('declares the new jobs as backend modes with help, and never as live', () => {
    for (const id of ['pdf-sign-certificate', 'pdf-verify-signatures', 'pdf-test-certificate']) {
      const m = tool.modes!.find((x) => x.id === id)!;
      expect(m.runsOn, id).toBe('backend');
      expect(m.help?.summary, id).toBeTruthy();
      expect(m.help?.notes?.length, id).toBeGreaterThan(1);
    }
    const redact = tool.modes!.find((x) => x.id === 'pdf-search-redact')!;
    expect([redact.runsOn, redact.usesBackendWhenAvailable]).toEqual([undefined, true]);
    expect(tool.modes!.find((x) => x.id === 'pdf-sign-certificate')!.help!.notes!.join(' ')).toMatch(/not written to disk, kept or logged/);
    expect(tool.modes!.find((x) => x.id === 'pdf-compress')!.help!.notes!.join(' ')).toMatch(/PDF\/A conversion is not offered/);
  });
  it('names the engines the backend used to compress', () => {
    expect(engineLabel('pypdf+pillow+qpdf').value).toBe('Devvy backend (pypdf, Pillow and qpdf)');
    expect(engineLabel('qpdf').value).toBe('Devvy backend (qpdf)');
    expect(engineLabel('pypdf+pillow').value).toBe('Devvy backend (pypdf and Pillow)');
  });
});
