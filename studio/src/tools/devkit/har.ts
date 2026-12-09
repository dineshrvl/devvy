import { defineTool, Idle, type RunContext } from '~/core/types';
import { formatBytes } from '~/lib/util';
import { harRows, parseHar, REDACTED, sanitizeHar, sensitiveCounts, waterfallHtml } from './_har';

export const HAR_SAMPLE = JSON.stringify({
  log: {
    version: '1.2', creator: { name: 'WebInspector', version: '537.36' }, pages: [],
    entries: [
      { startedDateTime: '2024-12-03T18:14:01.000Z', time: 182.4,
        request: { method: 'GET', url: 'https://app.example.com/api/me?access_token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJl&lang=en', httpVersion: 'HTTP/2',
          headers: [{ name: 'Accept', value: 'application/json' }, { name: 'Authorization', value: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJl' }, { name: 'Cookie', value: 'sid=s%3A8f2b1c; theme=dark' }],
          queryString: [{ name: 'access_token', value: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJl' }, { name: 'lang', value: 'en' }], cookies: [{ name: 'sid', value: 's%3A8f2b1c' }], headersSize: -1, bodySize: 0 },
        response: { status: 200, statusText: 'OK', httpVersion: 'HTTP/2', headers: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Set-Cookie', value: 'sid=s%3A9a7c; HttpOnly; Secure' }],
          cookies: [{ name: 'sid', value: 's%3A9a7c' }], content: { size: 64, mimeType: 'application/json', text: '{"id":123,"email":"sam@example.com","refresh_token":"rt_5f1e9a"}' }, redirectURL: '', headersSize: -1, bodySize: 64, _transferSize: 412 },
        cache: {}, timings: { blocked: 2, dns: 12, connect: 30, ssl: 18, send: 1, wait: 120.4, receive: 17 } },
      { startedDateTime: '2024-12-03T18:14:01.210Z', time: 640,
        request: { method: 'POST', url: 'https://app.example.com/api/login', httpVersion: 'HTTP/2', headers: [{ name: 'Content-Type', value: 'application/json' }],
          queryString: [], cookies: [], postData: { mimeType: 'application/json', text: '{"email":"sam@example.com","password":"hunter2"}' }, headersSize: -1, bodySize: 48 },
        response: { status: 401, statusText: 'Unauthorized', httpVersion: 'HTTP/2', headers: [{ name: 'Content-Type', value: 'application/json' }], cookies: [],
          content: { size: 31, mimeType: 'application/json', text: '{"error":"invalid_credentials"}' }, redirectURL: '', headersSize: -1, bodySize: 31 },
        cache: {}, timings: { blocked: 1, dns: 0, connect: 0, send: 1, wait: 610, receive: 28 } },
      { startedDateTime: '2024-12-03T18:14:01.300Z', time: 95,
        request: { method: 'GET', url: 'https://cdn.example.com/app.js', httpVersion: 'HTTP/2', headers: [], queryString: [], cookies: [], headersSize: -1, bodySize: 0 },
        response: { status: 200, statusText: 'OK', httpVersion: 'HTTP/2', headers: [{ name: 'Content-Type', value: 'text/javascript' }], cookies: [],
          content: { size: 48213, mimeType: 'text/javascript' }, redirectURL: '', headersSize: -1, bodySize: 15022 },
        cache: {}, timings: { blocked: 1, dns: 0, connect: 0, send: 0, wait: 40, receive: 54 } },
    ],
  },
}, null, 2);

const harInputs = [
  { id: 'src', kind: 'code' as const, language: 'json', label: 'HAR (JSON)', sample: HAR_SAMPLE },
  { id: 'file', kind: 'file' as const, label: 'Or a .har file', accept: '.har,.json,application/json', hint: 'Read on this device. Used instead of the text above.' },
];
async function readHar(ctx: RunContext) {
  const f = ctx.files.file?.[0];
  const src = f ? await f.text() : ctx.input.src ?? '';
  if (!src.trim()) throw new Idle();
  return { har: parseHar(src), name: f?.name ?? 'session.har' };
}

export default defineTool({
  id: 'har-tools', name: 'HAR Viewer', category: 'api', icon: 'Waypoints',
  description: 'Open a HAR file from the browser\'s developer tools: every request with status, size and timing, a waterfall, and a sanitiser that strips cookies, auth headers and tokens before you share it. Runs on this device.',
  keywords: ['har', 'http archive', 'network log', 'devtools export', 'network tab'],
  modes: [
    { id: 'har-viewer', name: 'HAR viewer',
      keywords: ['har viewer', 'har analyzer', 'open har file', 'har file viewer', 'network waterfall', 'slow requests'],
      help: {
        summary: 'Shows what a HAR file recorded: each request with its method, status, type, size and time, a waterfall of when they ran, and totals. Use it to find the slow or failing request in a recording someone sent you.',
        steps: ['In Chrome or Edge: Developer tools, Network, then the download arrow (Export HAR). In Firefox: Network, the gear, Save All As HAR.', 'Drop the file here or paste its JSON.', 'Sort the Requests table by Time or Status to find the problem.'],
        notes: [
          'The summary says how many cookies, auth headers and tokens the file holds. HAR files carry live session tokens: sanitise one before sending it to anyone, including a vendor\'s support team.',
          'Size is the bytes transferred over the network where the browser recorded it, otherwise the body size.',
          'Wait is the time to the first byte of the response.',
        ] },
      inputs: harInputs,
      run: async (ctx) => {
        const { har } = await readHar(ctx);
        const rows = harRows(har);
        const s = sensitiveCounts(har);
        const errors = rows.filter((r) => r.status >= 400 || r.status === 0).length;
        const slowest = [...rows].sort((a, b) => b.time - a.time)[0];
        const span = rows.length ? Math.max(...rows.map((r) => r.start + r.time)) : 0;
        const secrets = s.cookies + s.authHeaders + s.tokens;
        return { kind: 'multi', parts: [
          { title: 'Summary', output: { kind: 'kv', hero: true, rows: [
            { label: 'Requests', value: rows.length.toLocaleString(), hint: errors ? `${errors} failed (status 400 or above, or no response)` : 'None failed' },
            { label: 'Transferred', value: formatBytes(rows.reduce((n, r) => n + r.size, 0)) },
            { label: 'From first request to last response', value: `${Math.round(span).toLocaleString()} ms` },
            ...(slowest ? [{ label: 'Slowest request', value: `${Math.round(slowest.time)} ms`, hint: `${slowest.method} ${slowest.url.slice(0, 120)}` }] : []),
            { label: 'Hosts', value: String(new Set(rows.map((r) => r.host)).size) },
            { label: 'Sensitive data', value: secrets ? `${s.cookies} cookies, ${s.authHeaders} auth headers, ${s.tokens} tokens or secret fields` : 'None found',
              hint: secrets ? 'Use the HAR sanitiser mode before sharing this file' : undefined },
            { label: 'Recorded by', value: [har.log.creator?.name, har.log.creator?.version].filter(Boolean).join(' ') || 'unknown' }] } },
          { title: `Requests (${rows.length})`, output: { kind: 'table', filename: 'har-requests.csv', columns: ['#', 'Method', 'Status', 'Type', 'Size', 'Time (ms)', 'Wait (ms)', 'Start (ms)', 'URL'],
            rows: rows.map((r) => [r.index, r.method, r.status, r.type, r.size, Math.round(r.time), Math.round(r.wait), Math.round(r.start), r.url]) } },
          { title: 'Waterfall', output: { kind: 'html', html: waterfallHtml(rows) } },
        ] };
      } },
    { id: 'har-sanitizer', name: 'HAR sanitiser',
      keywords: ['har sanitizer', 'har file sanitizer', 'remove cookies from har', 'redact har', 'scrub har', 'clean har file', 'har tokens'],
      help: {
        summary: 'Makes a copy of a HAR file that is safe to share: cookies, authorization headers, API keys, tokens in URLs and bodies, passwords and other secret fields are replaced with [REDACTED]. In 2023, session tokens taken from HAR files uploaded to a support portal were used to break into customer accounts; sanitising first prevents that.',
        steps: ['Drop the .har file here or paste it.', 'Keep the defaults, or also remove whole request and response bodies when they may hold personal data.', 'Download the sanitised file and check the summary of what was removed.'],
        notes: [
          'Redacted: Cookie and Set-Cookie headers and the cookie lists; Authorization and any header whose name contains token, auth, secret, session, key or password; query parameters such as access_token, code, state, key and signature; JSON and form fields named like password, token, secret or session; and any JSON Web Token or Bearer value found in other text.',
          'Names and structure are kept, so the file still opens in browser developer tools and HAR viewers, and the request that failed can still be found.',
          'Personal data such as names and email addresses in bodies is not detected. Remove the bodies if the file goes outside your company.',
          'Nothing is sent anywhere: the file is read and rewritten on this device.',
        ] },
      inputs: harInputs,
      options: [
        { id: 'cookies', label: 'Cookies', kind: 'toggle', default: true },
        { id: 'authHeaders', label: 'Auth and API key headers', kind: 'toggle', default: true },
        { id: 'queryParams', label: 'Tokens in URLs', kind: 'toggle', default: true },
        { id: 'bodies', label: 'Secret fields and tokens in bodies', kind: 'toggle', default: true },
        { id: 'removeResponseBodies', label: 'Remove all response bodies', kind: 'toggle' },
        { id: 'removePostData', label: 'Remove all request bodies', kind: 'toggle' },
        { id: 'extraNames', label: 'Also redact these names', kind: 'text', placeholder: 'x-tenant-id, customer_id', help: 'Header, parameter or field names, separated by commas.' },
      ],
      run: async (ctx) => {
        const { har, name } = await readHar(ctx);
        const { har: clean, report } = sanitizeHar(har, ctx.opt);
        const total = report.cookies + report.headers + report.query + report.bodyFields + report.tokens;
        const text = JSON.stringify(clean, null, 2);
        const filename = name.replace(/(\.har|\.json)?$/i, '.sanitized.har');
        return { kind: 'multi', parts: [
          { title: 'Summary', output: { kind: 'kv', hero: true, rows: [
            { label: 'Values redacted', value: total.toLocaleString(), hint: `Each replaced with ${REDACTED}` },
            { label: 'Cookies', value: String(report.cookies) }, { label: 'Auth and key headers', value: String(report.headers) },
            { label: 'URL parameters', value: String(report.query) }, { label: 'Body fields', value: String(report.bodyFields) }, { label: 'Tokens found in other text', value: String(report.tokens) },
            ...(report.responseBodies ? [{ label: 'Response bodies removed', value: String(report.responseBodies) }] : []),
            ...(report.postBodies ? [{ label: 'Request bodies removed', value: String(report.postBodies) }] : [])] } },
          { title: 'Sanitised HAR', output: text.length > 1_500_000 ? { kind: 'files', files: [{ blob: new Blob([text], { type: 'application/json' }), filename }] } : { kind: 'code', language: 'json', value: text, filename } },
          ...(report.names.size ? [{ title: 'Names redacted', output: { kind: 'table' as const, columns: ['Name', 'Times'], rows: [...report.names].sort((a, b) => b[1] - a[1]).map(([n, c]) => [n, c]) } }] : []),
        ] };
      } },
  ],
});
