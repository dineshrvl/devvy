import { describe, expect, it } from 'vitest';
import { deflateSync, strToU8 } from 'fflate';
import { decodeSaml, readSaml, relative, windowState } from './_saml';
import samlTools, { SAML_SAMPLE } from './saml';
import { withDefaults } from '~/core/runner';
import type { Output } from '~/core/types';

const XML = atob(SAML_SAMPLE);
const b64 = (u8: Uint8Array) => btoa(String.fromCharCode(...u8));

describe('decodeSaml', () => {
  it('reads Base64 (POST binding) and raw XML', async () => {
    expect(await decodeSaml(SAML_SAMPLE)).toEqual({ xml: XML, binding: 'post', param: undefined });
    expect((await decodeSaml(`  ${XML}`)).binding).toBe('xml');
  });
  it('reads deflated, URL-encoded values from a redirect URL', async () => {
    const v = encodeURIComponent(b64(deflateSync(strToU8(XML))));
    const d = await decodeSaml(`https://idp.example.org/sso?SAMLRequest=${v}&RelayState=abc`);
    expect(d).toEqual({ xml: XML, binding: 'redirect', param: 'SAMLRequest' });
  });
  it('reads a form body and Base64 without padding or with line breaks', async () => {
    expect((await decodeSaml(`SAMLResponse=${encodeURIComponent(SAML_SAMPLE)}&RelayState=x`)).param).toBe('SAMLResponse');
    expect((await decodeSaml(SAML_SAMPLE.replace(/=+$/, '').replace(/(.{76})/g, '$1\n'))).xml).toBe(XML);
  });
  it('explains what is wrong', async () => {
    await expect(decodeSaml('not saml!')).rejects.toThrow(/not a SAML message/);
    await expect(decodeSaml(btoa('hello world'))).rejects.toThrow(/not to SAML XML/);
  });
});

describe('readSaml', () => {
  it('picks out the fields that matter for SSO', () => {
    const s = readSaml(XML);
    expect(s).toMatchObject({
      type: 'Response', issuer: 'https://idp.example.org/metadata', status: 'Success', nameId: 'sam@example.com',
      audiences: ['https://app.example.com/metadata'], notBefore: '2024-12-03T18:13:31Z', notOnOrAfter: '2024-12-03T18:19:01Z',
      recipient: 'https://app.example.com/sso/acs', signedResponse: false, signedAssertion: false, encryptedAssertion: false, assertions: 1,
    });
    expect(s.attributes).toEqual([{ name: 'email', friendlyName: '', values: ['sam@example.com'] }, { name: 'groups', friendlyName: '', values: ['engineering', 'admins'] }]);
  });
  it('notices signatures, certificates and encrypted assertions', () => {
    const signed = XML.replace('<saml:Subject>', '<ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:KeyInfo><ds:X509Data><ds:X509Certificate>MIIC\nAAAA</ds:X509Certificate></ds:X509Data></ds:KeyInfo></ds:Signature><saml:Subject>');
    const s = readSaml(signed);
    expect([s.signedResponse, s.signedAssertion]).toEqual([false, true]);
    expect(s.certificates).toHaveLength(1);
    const enc = readSaml('<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion"><saml:EncryptedAssertion/></samlp:Response>');
    expect(enc.encryptedAssertion).toBe(true);
    expect(() => readSaml('<html/>')).toThrow(/not a SAML message/);
    expect(() => readSaml('<a')).toThrow(/well-formed/);
  });
});

describe('validity window', () => {
  const nb = '2024-12-03T18:13:31Z', na = '2024-12-03T18:19:01Z';
  it('judges now against the window, with skew', () => {
    expect(windowState(nb, na, new Date('2024-12-03T18:15:00Z'))).toBe('valid');
    expect(windowState(nb, na, new Date('2024-12-03T18:19:01Z'))).toBe('expired');
    expect(windowState(nb, na, new Date('2024-12-03T18:19:30Z'), 60)).toBe('valid');
    expect(windowState(nb, na, new Date('2024-12-03T18:13:00Z'))).toBe('not-yet');
    expect(windowState('', '')).toBe('');
  });
  it('describes times relative to now', () => {
    const now = new Date('2024-12-03T18:14:00Z');
    expect(relative('2024-12-03T18:19:00Z', now)).toBe('in 5 min');
    expect(relative('2024-12-03T18:13:30Z', now)).toBe('30 s ago');
  });
});

describe('saml-decoder mode', () => {
  it('shows the summary, attributes and XML', async () => {
    const mode = samlTools.modes!.find((m) => m.id === 'saml-decoder')!;
    const o = await mode.run({ input: { src: SAML_SAMPLE }, opt: withDefaults(mode), files: {}, api: {} as any, signal: new AbortController().signal }) as Output;
    if (o.kind !== 'multi') throw new Error('expected multi');
    const sum = o.parts[0].output;
    expect(sum.kind === 'kv' && sum.rows.find((r) => r.label === 'Validity')?.value).toBe('Expired');
    expect(o.parts.some((p) => p.title === 'Attributes (2)')).toBe(true);
    const xml = o.parts.find((p) => p.output.kind === 'code')?.output;
    expect(xml?.kind === 'code' && xml.value.split('\n').length).toBeGreaterThan(10);
  });
});
