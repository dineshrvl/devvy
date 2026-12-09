/**
 * SAML messages: decode a SAMLResponse or SAMLRequest (Base64, URL-encoded, or deflated for the redirect binding),
 * and pull out what matters when debugging SSO: issuer, status, subject, audience, validity window, attributes,
 * signatures. Signatures are reported, not verified: that needs the identity provider's certificate.
 */

export interface SamlDecoded { xml: string; binding: 'post' | 'redirect' | 'xml'; param?: string }

const SAML_NS = /urn:oasis:names:tc:SAML:2\.0:(assertion|protocol)/;

/** The SAML message from whatever was pasted: raw XML, Base64, a URL or query string with SAMLResponse=..., or a form body. */
export async function decodeSaml(input: string): Promise<SamlDecoded> {
  let s = input.trim();
  if (s.startsWith('<')) return { xml: s, binding: 'xml' };
  let param: string | undefined;
  const m = /(?:^|[?&\s])(SAMLResponse|SAMLRequest)=([^&\s]+)/.exec(s);
  if (m) { param = m[1]; s = m[2]; }
  if (/%[0-9A-F]{2}/i.test(s)) { try { s = decodeURIComponent(s.replace(/\+/g, ' ')); } catch { /* keep as is */ } }
  const clean = s.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]+=*$/.test(clean)) throw new Error('This is not a SAML message: paste the SAMLResponse value (Base64), a URL containing it, or the XML.');
  let bin: string;
  const unpadded = clean.replace(/=+$/, '');
  try { bin = atob(unpadded + '='.repeat((4 - (unpadded.length % 4)) % 4)); }
  catch { throw new Error('The value is not valid Base64.'); }
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const text = new TextDecoder().decode(bytes);
  if (text.trimStart().startsWith('<')) return { xml: text, binding: 'post', param };
  // The HTTP-Redirect binding deflates the XML (raw DEFLATE, no zlib header) before Base64.
  try {
    const { inflateSync, strFromU8 } = await import('fflate');
    const xml = strFromU8(inflateSync(bytes));
    if (xml.trimStart().startsWith('<')) return { xml, binding: 'redirect', param };
  } catch { /* not deflated */ }
  throw new Error('The value decodes, but not to SAML XML. Check that the whole value was copied.');
}

export interface SamlInfo {
  type: string; id: string; issueInstant: string; destination: string; inResponseTo: string; issuer: string;
  status: string; statusMessage: string;
  nameId: string; nameIdFormat: string; recipient: string; subjectNotOnOrAfter: string;
  notBefore: string; notOnOrAfter: string; audiences: string[]; authnInstant: string; sessionIndex: string; sessionNotOnOrAfter: string; authnContext: string;
  attributes: { name: string; friendlyName: string; values: string[] }[];
  signedResponse: boolean; signedAssertion: boolean; encryptedAssertion: boolean; assertions: number;
  certificates: string[];
}

export function readSaml(xml: string): SamlInfo {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('The decoded message is not well-formed XML.');
  const root = doc.documentElement;
  if (!SAML_NS.test(root.namespaceURI ?? '') && !/Response|Request|Assertion|LogoutRequest/.test(root.localName)) throw new Error(`This XML is not a SAML message (root element <${root.nodeName}>).`);
  const all = (el: Element | Document, name: string) => Array.from(el.getElementsByTagNameNS('*', name));
  const first = (el: Element | Document | null | undefined, name: string) => (el ? all(el, name)[0] ?? null : null);
  const child = (el: Element | null, name: string) => (el ? Array.from(el.children).find((c) => c.localName === name) ?? null : null);
  const text = (el: Element | null) => el?.textContent?.trim() ?? '';
  const attr = (el: Element | null, a: string) => el?.getAttribute(a) ?? '';
  const assertion = root.localName === 'Assertion' ? root : first(root, 'Assertion');
  const status = first(root, 'StatusCode');
  const subject = first(assertion, 'Subject');
  const conf = first(subject, 'SubjectConfirmationData');
  const cond = first(assertion, 'Conditions');
  const authn = first(assertion, 'AuthnStatement');
  return {
    type: root.localName, id: attr(root, 'ID'), issueInstant: attr(root, 'IssueInstant'), destination: attr(root, 'Destination'), inResponseTo: attr(root, 'InResponseTo'),
    issuer: text(child(root, 'Issuer')) || text(first(assertion, 'Issuer')),
    status: attr(status, 'Value').replace('urn:oasis:names:tc:SAML:2.0:status:', '') + (first(status, 'StatusCode') ? ` / ${attr(first(status, 'StatusCode'), 'Value').replace('urn:oasis:names:tc:SAML:2.0:status:', '')}` : ''),
    statusMessage: text(first(root, 'StatusMessage')),
    nameId: text(first(subject, 'NameID')), nameIdFormat: attr(first(subject, 'NameID'), 'Format').replace(/^urn:oasis:names:tc:SAML:\d\.\d:nameid-format:/, ''),
    recipient: attr(conf, 'Recipient'), subjectNotOnOrAfter: attr(conf, 'NotOnOrAfter'),
    notBefore: attr(cond, 'NotBefore'), notOnOrAfter: attr(cond, 'NotOnOrAfter'), audiences: cond ? all(cond, 'Audience').map(text) : [],
    authnInstant: attr(authn, 'AuthnInstant'), sessionIndex: attr(authn, 'SessionIndex'), sessionNotOnOrAfter: attr(authn, 'SessionNotOnOrAfter'),
    authnContext: text(first(authn, 'AuthnContextClassRef')).replace('urn:oasis:names:tc:SAML:2.0:ac:classes:', ''),
    attributes: assertion ? all(assertion, 'Attribute').map((a) => ({ name: attr(a, 'Name'), friendlyName: attr(a, 'FriendlyName'), values: all(a, 'AttributeValue').map(text) })) : [],
    signedResponse: !!child(root, 'Signature') && root.localName !== 'Assertion',
    signedAssertion: !!child(assertion, 'Signature'),
    encryptedAssertion: !!first(root, 'EncryptedAssertion'),
    assertions: all(root, 'Assertion').length + (root.localName === 'Assertion' ? 1 : 0),
    certificates: all(root, 'X509Certificate').map((c) => text(c).replace(/\s+/g, '')),
  };
}

export type TimeState = 'valid' | 'expired' | 'not-yet' | '';
/** Where `now` falls in a NotBefore / NotOnOrAfter window, with a clock-skew allowance. */
export function windowState(notBefore: string, notOnOrAfter: string, now = new Date(), skewSec = 0): TimeState {
  const nb = notBefore ? Date.parse(notBefore) : NaN, na = notOnOrAfter ? Date.parse(notOnOrAfter) : NaN;
  if (isNaN(nb) && isNaN(na)) return '';
  if (!isNaN(nb) && now.getTime() + skewSec * 1000 < nb) return 'not-yet';
  if (!isNaN(na) && now.getTime() - skewSec * 1000 >= na) return 'expired';
  return 'valid';
}

export function relative(iso: string, now = new Date()): string {
  const t = Date.parse(iso);
  if (isNaN(t)) return '';
  const s = Math.round((t - now.getTime()) / 1000), a = Math.abs(s);
  const span = a < 60 ? `${a} s` : a < 3600 ? `${Math.round(a / 60)} min` : a < 172800 ? `${Math.round(a / 3600)} h` : `${Math.round(a / 86400)} days`;
  return s >= 0 ? `in ${span}` : `${span} ago`;
}
