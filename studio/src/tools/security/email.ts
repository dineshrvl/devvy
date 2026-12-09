import { defineTool, Idle, type KvRow, type Output } from '~/core/types';
import { formatBytes } from '~/lib/util';
import {
  analyzeHeaders, decodeWords, formatDelay, headerValue, isCompoundFile, parseMime, parseMsg, readBinary, safeEmailHtml, type Finding, type ParsedEmail,
} from './_email';
import {
  buildDkim, buildDmarc, buildSpf, checkDkim, checkDmarc, checkRecord, checkSpf, generateDkimKey, parseDmarcReport, publicKeyFromPem, reportXmls, rowPasses,
  splitTxt, SPF_PROVIDERS, type DmarcReport, type RecordCheck,
} from './_mailauth';

export const HEADER_SAMPLE = `Delivered-To: sam@example.org
Received: by 2002:a05:6a10:8a4c:b0:5a1:2c3d:4e5f with SMTP id k12csp1234567pxb;
        Tue, 3 Dec 2024 10:15:09 -0800 (PST)
Received: from mail-sor-f41.example.net (mail-sor-f41.example.net. [203.0.113.41])
        by mx.example.org with SMTPS id a1sor2345678qkb.12.2024.12.03.10.15.07
        for <sam@example.org>;
        Tue, 03 Dec 2024 10:15:07 -0800 (PST)
Received: from build-01.internal.example.net (build-01.internal.example.net [10.0.4.17])
        by mail-sor-f41.example.net (Postfix) with ESMTPSA id 4Y2Kq13hZ;
        Tue,  3 Dec 2024 18:14:02 +0000 (UTC)
Authentication-Results: mx.example.org;
       dkim=pass header.i=@example.net header.s=s2024 header.b=Ab12Cd34;
       spf=pass (example.org: domain of billing@example.net designates 203.0.113.41 as permitted sender) smtp.mailfrom=billing@example.net;
       dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=example.net
Return-Path: <billing@example.net>
DKIM-Signature: v=1; a=rsa-sha256; c=relaxed/relaxed; d=example.net; s=s2024;
        h=from:to:subject:date:message-id; bh=47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=; b=Ab12Cd34
From: Example Billing <billing@example.net>
Reply-To: accounts@example-payments.co
To: Sam <sam@example.org>
Subject: =?UTF-8?Q?Your_invoice_=E2=80=94_December?=
Date: Tue, 3 Dec 2024 18:14:01 +0000
Message-ID: <20241203181401.4Y2Kq13hZ@example.net>
MIME-Version: 1.0`;

const LEVEL: Record<Finding['level'], string> = { fail: 'Problem', warn: 'Warning', info: 'Note', ok: 'OK' };
const SEVERITY: Record<string, string> = { error: 'Error', warning: 'Warning', info: 'Note' };
const iso = (d: Date | null) => (d ? d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC') : '');

function checkOutput(c: RecordCheck, extra: KvRow[] = []): Output {
  const errors = c.issues.filter((i) => i.severity === 'error').length, warnings = c.issues.filter((i) => i.severity === 'warning').length;
  const verdict = errors ? `${errors} ${errors === 1 ? 'error' : 'errors'}` : warnings ? `Valid, ${warnings} ${warnings === 1 ? 'warning' : 'warnings'}` : 'Valid';
  const parts: { title: string; output: Output }[] = [
    { title: 'Result', output: { kind: 'kv', hero: true, rows: [{ label: 'Check', value: verdict, hint: `${c.kind === 'unknown' ? 'Unknown record' : c.kind.toUpperCase()} syntax, checked on this device without DNS lookups` }, ...extra,
      ...(c.lookups !== undefined ? [{ label: 'DNS lookups in this record', value: `${c.lookups} of 10` }] : [])] } },
  ];
  if (c.issues.length) parts.push({ title: 'Findings', output: { kind: 'table', columns: ['Level', 'Finding'], rows: c.issues.map((i) => [SEVERITY[i.severity], i.message]) } });
  if (c.terms.length) parts.push({ title: 'Parts of the record', output: { kind: 'table', columns: ['Term', 'Meaning'], rows: c.terms.map((t) => [t.term, t.meaning]) } });
  return { kind: 'multi', parts };
}

function emailOutput(m: ParsedEmail & { recipients?: { name: string; address: string }[] }, kind: string): Output {
  const h = (n: string) => decodeWords(headerValue(m.headers, n) ?? '');
  const files = m.attachments.filter((a) => a.data.length);
  const parts: { title: string; output: Output }[] = [
    { title: 'Message', output: { kind: 'kv', rows: [
      { label: 'Subject', value: h('Subject') || '(no subject)' }, { label: 'From', value: h('From') }, { label: 'To', value: h('To') || (m.recipients ?? []).map((r) => r.address || r.name).join(', ') },
      ...(h('Cc') ? [{ label: 'Cc', value: h('Cc') }] : []), ...(h('Date') ? [{ label: 'Date', value: h('Date') }] : []),
      { label: 'Attachments', value: m.attachments.length ? m.attachments.map((a) => `${a.filename} (${formatBytes(a.size)})`).join(', ') : 'None' },
      { label: 'Format', value: kind }] } },
  ];
  if (m.html) parts.push({ title: 'HTML body', output: { kind: 'html', html: safeEmailHtml(m.html, m.attachments), source: m.html, filename: 'message.html' } });
  if (m.text) parts.push({ title: 'Text body', output: { kind: 'code', value: m.text, filename: 'message.txt' } });
  if (files.length) parts.push({ title: `Attachments (${files.length})`, output: { kind: 'files', files: files.map((a) => ({ blob: new Blob([a.data as BlobPart], { type: a.type || 'application/octet-stream' }), filename: a.filename.replace(/[\\/:*?"<>|]+/g, '_') })) } });
  if (m.headers.length) parts.push({ title: 'Headers', output: { kind: 'table', columns: ['Header', 'Value'], rows: m.headers.map((x) => [x.name, decodeWords(x.value)]) } });
  return { kind: 'multi', parts };
}

function reportOutput(reports: DmarcReport[]): Output {
  const rows = reports.flatMap((r) => r.rows.map((x) => ({ ...x, org: r.org })));
  const total = rows.reduce((n, r) => n + r.count, 0);
  const passed = rows.filter(rowPasses).reduce((n, r) => n + r.count, 0);
  const begin = reports.map((r) => r.begin).filter(Boolean).sort((a, b) => a!.getTime() - b!.getTime())[0] ?? null;
  const end = reports.map((r) => r.end).filter(Boolean).sort((a, b) => b!.getTime() - a!.getTime())[0] ?? null;
  const bySource = new Map<string, { count: number; pass: number; from: Set<string> }>();
  for (const r of rows) { const s = bySource.get(r.sourceIp) ?? { count: 0, pass: 0, from: new Set() }; s.count += r.count; if (rowPasses(r)) s.pass += r.count; s.from.add(r.headerFrom); bySource.set(r.sourceIp, s); }
  const failing = [...bySource].filter(([, s]) => s.pass < s.count).sort((a, b) => (b[1].count - b[1].pass) - (a[1].count - a[1].pass));
  return { kind: 'multi', parts: [
    { title: 'Summary', output: { kind: 'kv', hero: true, rows: [
      { label: 'DMARC pass rate', value: total ? `${((passed / total) * 100).toFixed(1)}%` : '-', hint: `${passed.toLocaleString()} of ${total.toLocaleString()} messages passed DKIM or SPF with alignment` },
      { label: 'Messages failing', value: (total - passed).toLocaleString() },
      { label: 'Domain', value: [...new Set(reports.map((r) => r.domain))].join(', ') },
      { label: 'Published policy', value: [...new Set(reports.map((r) => r.policy))].join(' | ') },
      { label: 'Reported by', value: [...new Set(reports.map((r) => r.org))].join(', ') },
      { label: 'Period', value: begin && end ? `${iso(begin)} to ${iso(end)}` : '' },
      { label: 'Reports', value: String(reports.length) },
      { label: 'Sending sources', value: String(bySource.size) }] } },
    { title: `Failing sources (${failing.length})`, output: { kind: 'table', filename: 'dmarc-failing-sources.csv', columns: ['Source IP', 'Messages', 'Failed', 'Header From'],
      rows: failing.map(([ip, s]) => [ip, s.count, s.count - s.pass, [...s.from].join(', ')]) } },
    { title: `Records (${rows.length})`, output: { kind: 'table', filename: 'dmarc-records.csv', columns: ['Reporter', 'Source IP', 'Messages', 'Disposition', 'DKIM', 'SPF', 'Header From', 'Envelope From', 'DKIM results', 'SPF results'],
      rows: rows.map((r) => [r.org, r.sourceIp, r.count, r.disposition, r.dkim, r.spf, r.headerFrom, r.envelopeFrom, r.dkimAuth, r.spfAuth]) } },
  ] };
}

export const DMARC_SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<feedback>
  <report_metadata><org_name>mail.example.com</org_name><email>noreply-dmarc@example.com</email><report_id>8823711</report_id>
    <date_range><begin>1733097600</begin><end>1733183999</end></date_range></report_metadata>
  <policy_published><domain>example.net</domain><adkim>r</adkim><aspf>r</aspf><p>quarantine</p><sp>quarantine</sp><pct>100</pct></policy_published>
  <record><row><source_ip>203.0.113.41</source_ip><count>412</count><policy_evaluated><disposition>none</disposition><dkim>pass</dkim><spf>pass</spf></policy_evaluated></row>
    <identifiers><header_from>example.net</header_from><envelope_from>example.net</envelope_from></identifiers>
    <auth_results><dkim><domain>example.net</domain><selector>s2024</selector><result>pass</result></dkim><spf><domain>example.net</domain><result>pass</result></spf></auth_results></record>
  <record><row><source_ip>198.51.100.7</source_ip><count>9</count><policy_evaluated><disposition>quarantine</disposition><dkim>fail</dkim><spf>fail</spf></policy_evaluated></row>
    <identifiers><header_from>example.net</header_from></identifiers>
    <auth_results><spf><domain>bulk-mailer.example</domain><result>pass</result></spf></auth_results></record>
</feedback>`;

const domainOpt = { id: 'domain', label: 'Your domain', kind: 'text' as const, default: 'example.com' };

export default defineTool({
  id: 'email-tools', name: 'Email Tools', category: 'security', icon: 'MailCheck',
  description: 'Analyse email headers (hops, delays, SPF, DKIM and DMARC results, spoofing signs), open .eml and .msg files, build and check SPF, DKIM and DMARC records, and read DMARC reports. Everything runs on this device.',
  keywords: ['email', 'mail', 'headers', 'phishing', 'spoofing', 'spf', 'dkim', 'dmarc', 'eml', 'msg', 'outlook', 'mxtoolbox', 'deliverability'],
  modes: [
    { id: 'email-header-analyzer', name: 'Email header analyzer',
      description: 'Paste raw headers to see each hop with its delay, the SPF, DKIM and DMARC results, and signs of spoofing.',
      keywords: ['analyze email headers', 'message header analyzer', 'email header', 'phishing email check', 'received headers', 'authentication-results', 'email delay', 'trace email'],
      help: {
        summary: 'Reads the headers of an email and shows where it went (each server hop, in order, with the time it took), whether it passed SPF, DKIM and DMARC, and anything that suggests it is spoofed or phishing. Headers often hold internal server names and addresses, so they are read on this device only.',
        steps: [
          'Copy the full headers. In Gmail: More, Show original. In Outlook: File, Properties, Internet headers. In Apple Mail: View, Message, All Headers.',
          'Paste them in. The analysis updates as you paste.',
          'Read the Summary first, then the Findings. The Hops table lists the servers in the order the message passed through them.',
        ],
        notes: [
          'SPF, DKIM and DMARC results come from the top Authentication-Results header, which your own mail server added. Older ones lower down were added by other servers and can be forged.',
          'Delays are worked out from the times each server wrote. A server with a wrong clock gives odd or negative delays.',
          'The DKIM signature is not re-checked here: that needs the sender\'s public key from DNS. The result your server recorded is shown instead.',
          'The domain comparison is approximate: it compares the last two labels (three for names such as example.co.uk).',
        ] },
      inputs: [{ id: 'src', kind: 'code', label: 'Email headers', sample: HEADER_SAMPLE }],
      run: ({ input }) => {
        const src = input.src ?? '';
        if (!src.trim()) throw new Idle();
        const a = analyzeHeaders(src);
        const s = a.summary;
        const bad = a.findings.filter((f) => f.level === 'fail').length, warn = a.findings.filter((f) => f.level === 'warn').length;
        const verdict = bad ? `${bad} ${bad === 1 ? 'problem' : 'problems'} found` : warn ? `${warn} ${warn === 1 ? 'warning' : 'warnings'}` : 'No problems found';
        const r = (x: string) => x || 'not found';
        return { kind: 'multi', parts: [
          { title: 'Summary', output: { kind: 'kv', hero: true, rows: [
            { label: 'Verdict', value: verdict, hint: 'From the authentication results and the header checks below' },
            { label: 'SPF / DKIM / DMARC', value: `${r(s.spf)} / ${r(s.dkim)} / ${r(s.dmarc)}` },
            { label: 'From', value: s.from }, { label: 'Return-Path', value: s.returnPath }, ...(s.replyTo ? [{ label: 'Reply-To', value: s.replyTo }] : []),
            { label: 'To', value: s.to }, { label: 'Subject', value: s.subject }, { label: 'Date', value: s.date ? iso(s.date) : '' },
            { label: 'Hops', value: String(a.hops.length) }, { label: 'Total delivery time', value: formatDelay(s.totalDelay) || '-', hint: 'From the first to the last Received time' },
            { label: 'Message-ID', value: s.messageId }] } },
          { title: `Findings (${a.findings.length})`, output: { kind: 'table', columns: ['Level', 'Finding'], rows: a.findings.map((f) => [LEVEL[f.level], f.message]) } },
          { title: `Hops (${a.hops.length})`, output: { kind: 'table', filename: 'email-hops.csv', columns: ['#', 'From', 'By', 'With', 'Time (UTC)', 'Delay'], rows: a.hops.map((h) => [h.index, h.from, h.by, h.with, iso(h.date), formatDelay(h.delay)]) } },
          { title: 'Authentication', output: { kind: 'table', columns: ['Check', 'Result', 'Details', 'From header'], rows: [
            ...a.auth.map((x) => [x.method.toUpperCase(), x.result, [Object.entries(x.props).map(([k, v]) => `${k}=${v}`).join(' '), x.comment].filter(Boolean).join(' · '), x.source]),
            ...a.dkim.map((d) => ['DKIM signature', `d=${d.d}`, `selector ${d.s}, ${d.a}`, 'DKIM-Signature'])] } },
          { title: `All headers (${a.headers.length})`, output: { kind: 'table', columns: ['Header', 'Value'], rows: a.headers.map((h) => [h.name, decodeWords(h.value)]) } },
        ] };
      } },
    { id: 'eml-viewer', name: '.eml and .msg viewer', live: true,
      description: 'Open an .eml or Outlook .msg file: headers, text and HTML body, and its attachments to download.',
      keywords: ['eml viewer', 'msg viewer', 'open msg file without outlook', 'open eml file', 'extract attachments from msg', 'outlook message', 'email file viewer', 'winmail'],
      help: {
        summary: 'Opens a saved email without an email program. Shows who sent it, the text and the HTML body, every header, and lists the attachments so you can download them. .eml files (saved from most mail programs) and Outlook .msg files both work.',
        steps: ['Drop the .eml or .msg file in, or paste the raw message source.', 'Read the message, or download an attachment from the Attachments tab.'],
        notes: [
          'The HTML body is shown with scripts removed and nothing loaded from the internet: remote images and tracking pixels stay blank. Pictures attached to the message are shown.',
          '.msg files are read with an open-source compound-file reader. Subject, sender, recipients, text and HTML bodies and attachments are extracted; messages attached inside a .msg are listed but not opened, and bodies stored only as RTF are not shown.',
          'Paste the headers into Email header analyzer to check where the message came from.',
        ] },
      inputs: [
        { id: 'file', kind: 'file', label: 'Email file', accept: '.eml,.msg,.mht,.txt,message/rfc822,application/vnd.ms-outlook', hint: '.eml or Outlook .msg' },
        { id: 'src', kind: 'code', label: 'Or paste the message source' },
      ],
      run: async (ctx) => {
        const f = ctx.files.file?.[0];
        if (!f && !(ctx.input.src ?? '').trim()) throw new Idle('Choose an .eml or .msg file');
        if (f) {
          const head = new Uint8Array(await f.slice(0, 8).arrayBuffer());
          if (isCompoundFile(head)) return emailOutput(await parseMsg(new Uint8Array(await f.arrayBuffer())), 'Outlook .msg');
          return emailOutput(parseMime(await readBinary(f)), 'MIME (.eml)');
        }
        // Pasted text is already characters: hand the MIME reader UTF-8 bytes as a binary string.
        const bytes = new TextEncoder().encode(ctx.input.src);
        let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return emailOutput(parseMime(bin), 'MIME (pasted)');
      } },
    { id: 'spf-record-builder', name: 'SPF record builder',
      description: 'Build an SPF TXT record from your mail providers and IP addresses, and check it.',
      keywords: ['spf record generator', 'spf generator', 'spf builder', 'spf too many lookups', 'sender policy framework'],
      help: {
        summary: 'SPF lists the servers allowed to send email for your domain. Pick your mail providers, add your own servers\' addresses, and copy the TXT record to publish at your domain.',
        steps: ['Tick the services that send mail for you, or type their include domains.', 'Add the IPv4 and IPv6 addresses of any of your own servers.', 'Publish the record as a TXT record on the domain itself (host @). A domain must have only one SPF record.'],
        notes: [
          'SPF allows at most 10 DNS lookups. Each include, a, mx, ptr, exists and redirect costs one, and each include can cost more inside it. Those are not followed here, because nothing is looked up.',
          'End with ~all (soft fail) while you check DMARC reports, and move to -all when every sender is listed.',
        ] },
      options: [
        domainOpt,
        ...SPF_PROVIDERS.map((p, i) => ({ id: `p${i}`, label: p.label, kind: 'toggle' as const, default: i === 0, help: `Adds include:${p.include}` })),
        { id: 'includes', label: 'Other includes', kind: 'text', placeholder: 'spf.example-esp.com', help: 'Domains your other senders tell you to include, separated by spaces or commas.' },
        { id: 'ip4', label: 'IPv4 addresses', kind: 'text', placeholder: '203.0.113.10, 198.51.100.0/24' },
        { id: 'ip6', label: 'IPv6 addresses', kind: 'text', placeholder: '2001:db8::/32' },
        { id: 'mx', label: 'Allow the domain\'s MX servers', kind: 'toggle' },
        { id: 'a', label: 'Allow the domain\'s A record', kind: 'toggle' },
        { id: 'all', label: 'Everything else', kind: 'select', default: '~all', choices: [{ value: '~all', label: '~all: soft fail (mark as suspicious)' }, { value: '-all', label: '-all: fail (reject)' }, { value: '?all', label: '?all: neutral (no protection)' }] },
      ],
      run: ({ opt }) => {
        const inc = [...SPF_PROVIDERS.filter((_, i) => opt[`p${i}`]).map((p) => p.include), String(opt.includes ?? '')].join(' ');
        const rec = buildSpf({ includes: inc, ip4: opt.ip4, ip6: opt.ip6, a: !!opt.a, mx: !!opt.mx, all: opt.all });
        return checkOutput(checkSpf(rec), [{ label: 'TXT record', value: rec }, { label: 'Host', value: `@ (${String(opt.domain || 'your domain')})` }, ...(rec.length > 255 ? [{ label: 'As quoted strings', value: splitTxt(rec) }] : [])]);
      } },
    { id: 'dkim-record-builder', name: 'DKIM record builder', live: false,
      description: 'Make a DKIM key pair on this device, or turn a public key into the DKIM TXT record.',
      keywords: ['dkim record generator', 'dkim key generator', 'dkim builder', 'domainkey', 'dkim selector'],
      help: {
        summary: 'DKIM signs each message with a private key; receivers check the signature with the public key you publish in DNS. Generate a new key pair here, or paste the public key your mail service gave you, and get the TXT record and the host name to publish it at.',
        steps: ['Enter your domain and a selector (any short name, such as s2025, so you can rotate keys later).', 'Choose Generate a new key, or paste a public key.', 'Press Run, publish the TXT record at the host shown, and install the private key in your mail server.'],
        notes: [
          'The key pair is made with the browser\'s WebCrypto on this device. Keep the private key secret; it is shown once and not stored.',
          'Most DNS providers need a long record split into quoted strings of 255 characters; the split form is shown when needed.',
          'Hosted services (Google Workspace, Microsoft 365) make their own keys: paste the public key they give you instead of generating one.',
        ] },
      options: [
        domainOpt,
        { id: 'selector', label: 'Selector', kind: 'text', default: 's1' },
        { id: 'source', label: 'Key', kind: 'select', default: 'generate', choices: [{ value: 'generate', label: 'Generate a new key pair' }, { value: 'paste', label: 'Use my public key' }] },
        { id: 'bits', label: 'Key size', kind: 'select', default: '2048', showIf: (o) => o.source !== 'paste', choices: [{ value: '2048', label: 'RSA 2048 (recommended)' }, { value: '1024', label: 'RSA 1024 (for DNS panels with short records)' }] },
        { id: 'publicKey', label: 'Public key (PEM)', kind: 'text', multiline: true, showIf: (o) => o.source === 'paste', placeholder: '-----BEGIN PUBLIC KEY-----' },
        { id: 'testing', label: 'Testing mode (t=y)', kind: 'toggle', help: 'Asks receivers not to act on failures while you set it up.' },
      ],
      run: async ({ opt }) => {
        const host = `${String(opt.selector || 's1').trim()}._domainkey.${String(opt.domain || 'example.com').trim()}`;
        let pub: string, priv = '';
        if (opt.source === 'paste') {
          if (!String(opt.publicKey ?? '').trim()) throw new Idle('Paste the public key');
          pub = publicKeyFromPem(String(opt.publicKey));
        } else ({ publicKey: pub, privatePem: priv } = await generateDkimKey(Number(opt.bits) || 2048));
        const rec = buildDkim(pub, { testing: !!opt.testing });
        const out = checkOutput(checkDkim(rec), [{ label: 'Host', value: host }, { label: 'TXT record', value: rec }, ...(rec.length > 255 ? [{ label: 'As quoted strings', value: splitTxt(rec) }] : [])]);
        if (priv && out.kind === 'multi') out.parts.splice(1, 0, { title: 'Private key', output: { kind: 'code', value: priv, filename: `${String(opt.selector || 's1')}.private.pem` } });
        return out;
      } },
    { id: 'dmarc-record-builder', name: 'DMARC record builder',
      description: 'Build a DMARC policy record with report addresses, and check it.',
      keywords: ['dmarc record generator', 'dmarc generator', 'dmarc policy', 'dmarc builder', 'p=reject', 'google yahoo sender requirements'],
      help: {
        summary: 'DMARC tells receivers what to do with mail that fails SPF and DKIM for your domain, and where to send reports about it. Start with p=none and a report address, read the reports, then tighten to quarantine and reject.',
        steps: ['Choose the policy and enter the address that should get aggregate reports.', 'Publish the record as a TXT record at _dmarc.<your domain>.', 'Open the reports that arrive with DMARC report reader.'],
        notes: ['Gmail and Yahoo require a DMARC record (at least p=none) from anyone sending more than 5,000 messages a day.', 'Reports sent to an address at another domain need that domain to accept them with a <your-domain>._report._dmarc record.'] },
      options: [
        domainOpt,
        { id: 'policy', label: 'Policy', kind: 'select', default: 'none', choices: [{ value: 'none', label: 'none: monitor only' }, { value: 'quarantine', label: 'quarantine: send to spam' }, { value: 'reject', label: 'reject: refuse the mail' }] },
        { id: 'sp', label: 'Subdomain policy', kind: 'select', default: 'same', choices: [{ value: 'same', label: 'Same as the domain' }, { value: 'none', label: 'none' }, { value: 'quarantine', label: 'quarantine' }, { value: 'reject', label: 'reject' }] },
        { id: 'pct', label: 'Apply to', kind: 'number', default: 100, min: 0, max: 100, unit: '%' },
        { id: 'rua', label: 'Aggregate reports to', kind: 'text', default: 'dmarc-reports@example.com' },
        { id: 'ruf', label: 'Failure reports to', kind: 'text', placeholder: 'Optional; few receivers send them' },
        { id: 'adkim', label: 'DKIM alignment', kind: 'select', default: 'r', choices: [{ value: 'r', label: 'Relaxed (subdomains match)' }, { value: 's', label: 'Strict (exact domain)' }] },
        { id: 'aspf', label: 'SPF alignment', kind: 'select', default: 'r', choices: [{ value: 'r', label: 'Relaxed (subdomains match)' }, { value: 's', label: 'Strict (exact domain)' }] },
        { id: 'fo', label: 'Failure reports when', kind: 'select', default: '0', choices: [{ value: '0', label: 'Both SPF and DKIM fail' }, { value: '1', label: 'Either fails' }, { value: 'd', label: 'DKIM fails' }, { value: 's', label: 'SPF fails' }] },
      ],
      run: ({ opt }) => {
        const rec = buildDmarc({ policy: opt.policy, sp: opt.sp, pct: Number(opt.pct), rua: opt.rua, ruf: opt.ruf, adkim: opt.adkim, aspf: opt.aspf, fo: opt.fo });
        return checkOutput(checkDmarc(rec), [{ label: 'TXT record', value: rec }, { label: 'Host', value: `_dmarc.${String(opt.domain || 'example.com').trim()}` }]);
      } },
    { id: 'email-record-checker', name: 'SPF, DKIM and DMARC checker',
      description: 'Paste an SPF, DKIM or DMARC TXT record to check its syntax and see what each part means.',
      keywords: ['spf checker', 'dkim checker', 'dmarc checker', 'spf validator', 'dmarc validator', 'txt record check', 'spf syntax'],
      help: {
        summary: 'Checks the syntax of an SPF, DKIM or DMARC record and explains each part, so you can fix a record before publishing it. The type is recognised from how the record starts.',
        steps: ['Paste the TXT value, with or without the quotes your DNS tool shows.', 'Fix anything listed as an Error; Warnings are worth reading.'],
        notes: ['Nothing is looked up in DNS, so the record is checked as written: SPF includes are not followed and the DKIM key is not compared with your mail server\'s.'] },
      inputs: [{ id: 'src', kind: 'code', label: 'TXT record', sample: 'v=spf1 include:_spf.google.com include:sendgrid.net ip4:203.0.113.10 ptr ~all' }],
      run: ({ input }) => {
        if (!(input.src ?? '').trim()) throw new Idle();
        return checkOutput(checkRecord(input.src));
      } },
    { id: 'dmarc-report-reader', name: 'DMARC report reader',
      description: 'Open DMARC aggregate reports (XML, .zip or .gz) and see who sends mail as your domain and what fails.',
      keywords: ['dmarc report analyzer', 'dmarc xml viewer', 'dmarc aggregate report', 'rua report', 'dmarc zip'],
      help: {
        summary: 'Mail providers send DMARC aggregate reports as zipped XML files that are hard to read. Drop them here to see the pass rate, the servers that sent mail as your domain, and which of them fail SPF or DKIM.',
        steps: ['Drop one or more report files (.xml, .zip or .xml.gz) as they arrived, or paste the XML.', 'Check Failing sources: legitimate services there need adding to SPF or signing with DKIM; unknown ones may be spoofing you.'],
        notes: ['A message passes DMARC when aligned DKIM or aligned SPF passed, as the reporter evaluated it.', 'Reports are read on this device, so the addresses in them do not go to a report service.'] },
      inputs: [
        { id: 'files', kind: 'file', label: 'Report files', multiple: true, accept: '.xml,.zip,.gz,application/xml,application/zip,application/gzip' },
        { id: 'src', kind: 'code', language: 'xml', label: 'Or paste the report XML', sample: DMARC_SAMPLE },
      ],
      run: async (ctx) => {
        const files = ctx.files.files ?? [];
        const docs = files.length ? (await Promise.all(files.map((f) => reportXmls(f)))).flat() : (ctx.input.src ?? '').trim() ? [{ name: 'pasted', xml: ctx.input.src }] : [];
        if (!docs.length) throw new Idle();
        const reports = docs.map((d) => { try { return parseDmarcReport(d.xml); } catch (e) { throw new Error(`${d.name}: ${(e as Error).message}`); } });
        return reportOutput(reports);
      } },
  ],
});
