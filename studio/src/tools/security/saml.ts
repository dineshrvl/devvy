import { defineTool, Idle, type KvRow } from '~/core/types';
import { decodeSaml, readSaml, relative, windowState, type TimeState } from './_saml';

const SAMPLE_XML = `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_8e8dc5f69a98cc4c1ff3427e5ce34606fd672f91e6" Version="2.0" IssueInstant="2024-12-03T18:14:01Z" Destination="https://app.example.com/sso/acs" InResponseTo="ONELOGIN_4fee3b046395c4e751011e97f8900b5273d56685"><saml:Issuer>https://idp.example.org/metadata</saml:Issuer><samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status><saml:Assertion ID="_d71a3a8e9fcc45c9e9d248ef7049393fc8f04e5f75" Version="2.0" IssueInstant="2024-12-03T18:14:01Z"><saml:Issuer>https://idp.example.org/metadata</saml:Issuer><saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">sam@example.com</saml:NameID><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData NotOnOrAfter="2024-12-03T18:19:01Z" Recipient="https://app.example.com/sso/acs" InResponseTo="ONELOGIN_4fee3b046395c4e751011e97f8900b5273d56685"/></saml:SubjectConfirmation></saml:Subject><saml:Conditions NotBefore="2024-12-03T18:13:31Z" NotOnOrAfter="2024-12-03T18:19:01Z"><saml:AudienceRestriction><saml:Audience>https://app.example.com/metadata</saml:Audience></saml:AudienceRestriction></saml:Conditions><saml:AuthnStatement AuthnInstant="2024-12-03T18:14:00Z" SessionNotOnOrAfter="2024-12-04T02:14:01Z" SessionIndex="_be9967abd904ddcae3c0eb4189adbe3f71e327cf93"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement><saml:AttributeStatement><saml:Attribute Name="email" NameFormat="urn:oasis:names:tc:SAML:2.0:attrname-format:basic"><saml:AttributeValue>sam@example.com</saml:AttributeValue></saml:Attribute><saml:Attribute Name="groups"><saml:AttributeValue>engineering</saml:AttributeValue><saml:AttributeValue>admins</saml:AttributeValue></saml:Attribute></saml:AttributeStatement></saml:Assertion></samlp:Response>`;
export const SAML_SAMPLE = btoa(SAMPLE_XML);

const STATE: Record<Exclude<TimeState, ''>, string> = { valid: 'Valid now', expired: 'Expired', 'not-yet': 'Not valid yet' };

export default defineTool({
  id: 'saml-tools', name: 'SAML Decoder', category: 'security', icon: 'IdCard',
  description: 'Decode a SAML response or request (Base64, URL-encoded or deflated) into readable XML, with the issuer, subject, audience, validity window and attributes picked out. Runs on this device.',
  keywords: ['saml', 'sso', 'single sign-on', 'idp', 'okta', 'entra', 'adfs', 'assertion'],
  modes: [
    { id: 'saml-decoder', name: 'SAML decoder',
      keywords: ['saml decoder', 'saml response decoder', 'decode saml assertion', 'saml tracer', 'samlresponse', 'samlrequest', 'saml base64', 'saml inflate'],
      help: {
        summary: 'Turns the SAMLResponse (or SAMLRequest) an identity provider sends during single sign-on into readable XML, and lists what usually breaks a login: who issued it, the status, the user (NameID), the audience, the time window and the attributes. Assertions hold personal data, so they are decoded on this device instead of on a website.',
        steps: [
          'Copy the SAMLResponse value from your browser\'s developer tools (Network tab, the POST to your app\'s ACS URL) or from a SAML tracer extension. A whole URL or form body with SAMLResponse= in it works too.',
          'Paste it. The summary and the XML update as you paste.',
          'Check Validity first: an expired or not-yet-valid assertion is the most common cause of a failed login, often from clock skew.',
        ],
        notes: [
          'Base64 (HTTP-POST binding), deflated Base64 (HTTP-Redirect binding), URL-encoded values and raw XML are all recognised.',
          'Signatures are detected but not verified: that needs the identity provider\'s certificate. The certificate in the message is listed so you can compare it with the one your app trusts.',
          'An EncryptedAssertion cannot be read without the service provider\'s private key, so only the outer response is shown.',
          'Validity is judged against this device\'s clock, with the clock-skew allowance you set.',
        ] },
      inputs: [{ id: 'src', kind: 'code', label: 'SAMLResponse, SAMLRequest or XML', sample: SAML_SAMPLE }],
      options: [
        { id: 'skew', label: 'Clock skew allowed', kind: 'number', default: 0, min: 0, max: 3600, step: 30, unit: 's', help: 'Many service providers accept a few minutes of difference between clocks.' },
        { id: 'pretty', label: 'Pretty-print the XML', kind: 'toggle', default: true },
      ],
      run: async ({ input, opt }) => {
        const src = input.src ?? '';
        if (!src.trim()) throw new Idle();
        const d = await decodeSaml(src);
        const s = readSaml(d.xml);
        const now = new Date();
        const skew = Number(opt.skew) || 0;
        const state = windowState(s.notBefore, s.notOnOrAfter, now, skew);
        const when = (v: string) => (v ? `${v} (${relative(v, now)})` : '');
        const rows: KvRow[] = [
          { label: 'Validity', value: state ? STATE[state] : s.encryptedAssertion ? 'Encrypted assertion' : 'No conditions', hint: state ? `Conditions ${s.notBefore || '…'} to ${s.notOnOrAfter || '…'}, checked against this device's clock` : undefined },
          { label: 'Message', value: `${s.type}${d.param ? ` (${d.param})` : ''}`, hint: { post: 'Base64, HTTP-POST binding', redirect: 'Deflated Base64, HTTP-Redirect binding', xml: 'Pasted as XML' }[d.binding] },
          { label: 'Issuer', value: s.issuer },
          ...(s.status ? [{ label: 'Status', value: s.status + (s.statusMessage ? `: ${s.statusMessage}` : '') }] : []),
          ...(s.nameId ? [{ label: 'Subject (NameID)', value: s.nameId, hint: s.nameIdFormat }] : []),
          ...(s.audiences.length ? [{ label: 'Audience', value: s.audiences.join(', ') }] : []),
          ...(s.destination ? [{ label: 'Destination', value: s.destination }] : []),
          ...(s.recipient ? [{ label: 'Recipient', value: s.recipient }] : []),
          ...(s.inResponseTo ? [{ label: 'In response to', value: s.inResponseTo }] : []),
          ...(s.notBefore ? [{ label: 'Not before', value: when(s.notBefore) }] : []),
          ...(s.notOnOrAfter ? [{ label: 'Not on or after', value: when(s.notOnOrAfter) }] : []),
          ...(s.subjectNotOnOrAfter && s.subjectNotOnOrAfter !== s.notOnOrAfter ? [{ label: 'Subject confirmation until', value: when(s.subjectNotOnOrAfter) }] : []),
          ...(s.authnInstant ? [{ label: 'Signed in at', value: when(s.authnInstant), hint: s.authnContext }] : []),
          ...(s.sessionNotOnOrAfter ? [{ label: 'Session ends', value: when(s.sessionNotOnOrAfter) }] : []),
          ...(s.sessionIndex ? [{ label: 'Session index', value: s.sessionIndex }] : []),
          { label: 'Signatures', value: [s.signedResponse ? 'response signed' : 'response not signed', s.assertions ? (s.signedAssertion ? 'assertion signed' : 'assertion not signed') : ''].filter(Boolean).join(', '), hint: 'Detected, not verified' },
          ...(s.encryptedAssertion ? [{ label: 'Encrypted assertion', value: 'Yes: needs the service provider\'s private key to read' }] : []),
          { label: 'Certificates in the message', value: String(s.certificates.length) },
        ];
        let xml = d.xml;
        if (opt.pretty !== false) {
          const xmlFormat = (await import('xml-formatter')).default;
          try { xml = xmlFormat(d.xml, { indentation: '  ', collapseContent: true, lineSeparator: '\n' }); } catch { /* keep the original */ }
        }
        return { kind: 'multi', parts: [
          { title: 'Summary', output: { kind: 'kv', hero: true, rows } },
          ...(s.attributes.length ? [{ title: `Attributes (${s.attributes.length})`, output: { kind: 'table' as const, columns: ['Name', 'Friendly name', 'Values'], rows: s.attributes.map((a) => [a.name, a.friendlyName, a.values.join(', ')]) } }] : []),
          { title: 'XML', output: { kind: 'code', language: 'xml', value: xml, filename: 'saml.xml' } },
          ...(s.certificates.length ? [{ title: 'Certificates', output: { kind: 'code' as const, value: s.certificates.map((c) => `-----BEGIN CERTIFICATE-----\n${c.match(/.{1,64}/g)!.join('\n')}\n-----END CERTIFICATE-----`).join('\n'), filename: 'saml-certificates.pem' } }] : []),
        ] };
      } },
  ],
});
