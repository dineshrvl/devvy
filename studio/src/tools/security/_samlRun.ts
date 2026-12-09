// Run functions of saml.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { decodeSaml, readSaml, relative, windowState, type TimeState } from './_saml';

const STATE: Record<Exclude<TimeState, ''>, string> = { valid: 'Valid now', expired: 'Expired', 'not-yet': 'Not valid yet' };

export async function runSamlDecoder({ input, opt }: RunContext): Promise<Output> {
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
}
