import { defineTool } from '~/core/types';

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

export const harInputs = [
  { id: 'src', kind: 'code' as const, language: 'json', label: 'HAR (JSON)', sample: HAR_SAMPLE },
  { id: 'file', kind: 'file' as const, label: 'Or a .har file', accept: '.har,.json,application/json', hint: 'Read on this device. Used instead of the text above.' },
];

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
      run: async (ctx) => (await import('./_harRun')).runHarViewer(ctx) },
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
      run: async (ctx) => (await import('./_harRun')).runHarSanitizer(ctx) },
  ],
});
