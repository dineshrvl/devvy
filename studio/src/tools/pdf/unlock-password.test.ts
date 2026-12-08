import { describe, expect, it, vi } from 'vitest';
import tool from './security';
import { asFile, filesOf, run } from './_testkit';

// pdf.js runs here through its Node build; the check itself is the app's.
vi.mock('./_pdfjs', async () => {
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { checkPassword } = await import('./_password');
  return { passwordCheck: (f: Blob, pw: string) => checkPassword(f, pw, (data, password) => pdfjs.getDocument({ data, password, verbosity: 0 })) };
});

// AES-128 PDFs made with pikepdf: one needs "open-sesame" to open, the other opens freely but has an owner password.
const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const LOCKED = b64('JVBERi0xLjYKJb/3ov4KMSAwIG9iago8PCAvUGFnZXMgMiAwIFIgL1R5cGUgL0NhdGFsb2cgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL0NvdW50IDEgL0tpZHMgWyAzIDAgUiBdIC9UeXBlIC9QYWdlcyA+PgplbmRvYmoKMyAwIG9iago8PCAvQ29udGVudHMgNCAwIFIgL01lZGlhQm94IFsgMCAwIDEwMCAxMDAgXSAvUGFyZW50IDIgMCBSIC9SZXNvdXJjZXMgPDwgPj4gL1R5cGUgL1BhZ2UgPj4KZW5kb2JqCjQgMCBvYmoKPDwgL0xlbmd0aCAzMiAvRmlsdGVyIC9GbGF0ZURlY29kZSA+PgpzdHJlYW0KUJS+XdGYY1+jSo5d+YUn/9Pmi+5ShfQHLWlAFlC2KagKZW5kc3RyZWFtCmVuZG9iago1IDAgb2JqCjw8IC9DRiA8PCAvU3RkQ0YgPDwgL0F1dGhFdmVudCAvRG9jT3BlbiAvQ0ZNIC9BRVNWMiAvTGVuZ3RoIDE2ID4+ID4+IC9GaWx0ZXIgL1N0YW5kYXJkIC9MZW5ndGggMTI4IC9PIDxmM2Y5ZmFiZTRmNjZhYjI4NjhlMjQ2MzhkNzI4NDkwN2E4YTFiOGNlZDMyOWMyOTIzNjFkYWZiNmZjODkyYzExPiAvT0UgPD4gL1AgLTEwMjggL1IgNCAvU3RtRiAvU3RkQ0YgL1N0ckYgL1N0ZENGIC9VIDxjN2Y0MmEzYjk0YTE1NzM4YTAyYmFkMjMzZTMwNmE0ZjAwMjE0NDY5OTBiOWU0MTE0MDcxYTRkOTEwNDk4NGMxPiAvVUUgPD4gL1YgNCA+PgplbmRvYmoKeHJlZgowIDYKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDE1IDAwMDAwIG4gCjAwMDAwMDAwNjQgMDAwMDAgbiAKMDAwMDAwMDEyMyAwMDAwMCBuIAowMDAwMDAwMjI5IDAwMDAwIG4gCjAwMDAwMDAzMzIgMDAwMDAgbiAKdHJhaWxlciA8PCAvUm9vdCAxIDAgUiAvU2l6ZSA2IC9JRCBbPDg3YzhhNzE2NTUxZmE1MjZiNjg2NjYxYjkyYTdkNmU4Pjw4N2M4YTcxNjU1MWZhNTI2YjY4NjY2MWI5MmE3ZDZlOD5dIC9FbmNyeXB0IDUgMCBSID4+CnN0YXJ0eHJlZgo2NDgKJSVFT0YK');
const RESTRICTED = b64('JVBERi0xLjYKJb/3ov4KMSAwIG9iago8PCAvUGFnZXMgMiAwIFIgL1R5cGUgL0NhdGFsb2cgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL0NvdW50IDEgL0tpZHMgWyAzIDAgUiBdIC9UeXBlIC9QYWdlcyA+PgplbmRvYmoKMyAwIG9iago8PCAvQ29udGVudHMgNCAwIFIgL01lZGlhQm94IFsgMCAwIDEwMCAxMDAgXSAvUGFyZW50IDIgMCBSIC9SZXNvdXJjZXMgPDwgPj4gL1R5cGUgL1BhZ2UgPj4KZW5kb2JqCjQgMCBvYmoKPDwgL0xlbmd0aCAzMiAvRmlsdGVyIC9GbGF0ZURlY29kZSA+PgpzdHJlYW0Kv5yTDoPqRA5TPb9q1PNNqrq2ojeMBpDIP6b0IeRo+UAKZW5kc3RyZWFtCmVuZG9iago1IDAgb2JqCjw8IC9DRiA8PCAvU3RkQ0YgPDwgL0F1dGhFdmVudCAvRG9jT3BlbiAvQ0ZNIC9BRVNWMiAvTGVuZ3RoIDE2ID4+ID4+IC9GaWx0ZXIgL1N0YW5kYXJkIC9MZW5ndGggMTI4IC9PIDxiNDM2ZDE4ZTJjNjA0NDFhNmQ4ZjZkNDY5NzljMTY0MWYzMDVmOTFjMDMwZmFhZWRlMzEwMGU2NmI2ZGFmM2JiPiAvT0UgPD4gL1AgLTEwMjggL1IgNCAvU3RtRiAvU3RkQ0YgL1N0ckYgL1N0ZENGIC9VIDw5MmFiZWZiY2U4YmM2YzFmZmMwNjM4ZGMwOTU4YTg0ZDAwMjE0NDY5OTBiOWU0MTE0MDcxYTRkOTEwNDk4NGMxPiAvVUUgPD4gL1YgNCA+PgplbmRvYmoKeHJlZgowIDYKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDE1IDAwMDAwIG4gCjAwMDAwMDAwNjQgMDAwMDAgbiAKMDAwMDAwMDEyMyAwMDAwMCBuIAowMDAwMDAwMjI5IDAwMDAwIG4gCjAwMDAwMDAzMzIgMDAwMDAgbiAKdHJhaWxlciA8PCAvUm9vdCAxIDAgUiAvU2l6ZSA2IC9JRCBbPDg3YzhhNzE2NTUxZmE1MjZiNjg2NjYxYjkyYTdkNmU4Pjw4N2M4YTcxNjU1MWZhNTI2YjY4NjY2MWI5MmE3ZDZlOD5dIC9FbmNyeXB0IDUgMCBSID4+CnN0YXJ0eHJlZgo2NDgKJSVFT0YK');

describe('PDF Unlock with a wrong password', () => {
  const backend = () => {
    const blob = vi.fn(async () => new Blob(['%PDF-1.7 unlocked'], { type: 'application/pdf' }));
    return { blob, api: { blob } };
  };
  it('says the password is wrong without sending a request that fails', async () => {
    const b = backend();
    await expect(run(tool, 'pdf-unlock', { file: [asFile(LOCKED)] }, { password: 'nope' }, b.api)).rejects.toThrow('That password is not correct.');
    await expect(run(tool, 'pdf-unlock', { file: [asFile(LOCKED)] }, {}, b.api)).rejects.toThrow('This PDF is password protected. Enter its current password.');
    expect(b.blob).not.toHaveBeenCalled();
  });
  it('sends the file when the password is right, or when the PDF opens without one', async () => {
    const b = backend();
    const out = await run(tool, 'pdf-unlock', { file: [asFile(LOCKED, 'a.pdf')] }, { password: 'open-sesame' }, b.api);
    expect(filesOf(out)[0].filename).toBe('a-unlocked.pdf');
    await run(tool, 'pdf-unlock', { file: [asFile(RESTRICTED)] }, { password: 'anything' }, b.api);
    await run(tool, 'pdf-unlock', { file: [asFile(RESTRICTED)] }, {}, b.api);
    expect(b.blob).toHaveBeenCalledTimes(3);
  });
});
