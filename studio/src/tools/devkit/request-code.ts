import { defineTool, type OptionSpec, type OptValues, type Output } from '~/core/types';
import { text } from '~/tools/_shared/files';
import { getHeader, parseCurl, parseHeaderLines, toAxios, toCsharp, toCurl, toFetch, toGo, toHttpie, toJava, toPhp, toPython, type HttpRequest } from './_http';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map((v) => ({ value: v, label: v }));
const hasBody = (o: OptValues) => !['GET', 'HEAD'].includes(o.method) && o.bodyType !== 'none';

const requestOptions: OptionSpec[] = [
  { id: 'method', label: 'Method', kind: 'select', default: 'POST', choices: METHODS },
  { id: 'url', label: 'URL', kind: 'text', default: 'https://api.example.com/v1/users', placeholder: 'https://' },
  { id: 'query', label: 'Query parameters (name=value per line)', kind: 'text', multiline: true, placeholder: 'page=1' },
  { id: 'headers', label: 'Headers (Name: value per line)', kind: 'text', multiline: true, default: 'Accept: application/json' },
  { id: 'auth', label: 'Authorization', kind: 'select', default: 'bearer', help: 'How the request proves who you are. The API\'s documentation says which one it expects.', choices: [{ value: 'none', label: 'None' }, { value: 'bearer', label: 'Bearer token' }, { value: 'basic', label: 'Basic (user and password)' }, { value: 'apikey', label: 'API key header' }] },
  { id: 'token', label: 'Token', kind: 'text', default: 'YOUR_TOKEN', showIf: (o) => o.auth === 'bearer', help: 'Write {{name}} to use a value from Variables.' },
  { id: 'user', label: 'User', kind: 'text', default: 'user', showIf: (o) => o.auth === 'basic' },
  { id: 'pass', label: 'Password', kind: 'text', default: 'password', showIf: (o) => o.auth === 'basic' },
  { id: 'keyName', label: 'Header name', kind: 'text', default: 'X-API-Key', showIf: (o) => o.auth === 'apikey' },
  { id: 'keyValue', label: 'Key', kind: 'text', default: 'YOUR_API_KEY', showIf: (o) => o.auth === 'apikey' },
  { id: 'bodyType', label: 'Body', kind: 'select', default: 'json', help: 'The format of the data sent with the request. The matching Content-Type header is added unless you set one. Multipart form is the format used for file uploads.', choices: [{ value: 'none', label: 'None' }, { value: 'json', label: 'JSON' }, { value: 'form', label: 'Form (URL encoded)' }, { value: 'multipart', label: 'Multipart form' }, { value: 'text', label: 'Plain text' }],
    showIf: (o) => !['GET', 'HEAD'].includes(o.method) },
  { id: 'body', label: 'Body content', kind: 'text', multiline: true, default: '{\n  "name": "Ada Lovelace",\n  "email": "ada@example.com"\n}',
    help: 'For the form types write name=value per line. In multipart, a value starting with @ is a file path.', showIf: hasBody },
];

const pairs = (s: string): [string, string][] => String(s ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
  .map((l) => { const eq = l.indexOf('='); return eq < 0 ? [l, ''] : [l.slice(0, eq).trim(), l.slice(eq + 1).trim()]; });

/** Build a request description from the form options shared by the generator modes. */
export function requestFromOptions(o: OptValues): HttpRequest {
  let url = String(o.url ?? '').trim();
  if (!url) throw new Error('Enter a URL.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url) && !url.startsWith('{{')) url = `https://${url}`;
  const q = pairs(o.query).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  if (q) url += (url.includes('?') ? '&' : '?') + q;
  const req: HttpRequest = { method: String(o.method || 'GET').toUpperCase(), url, headers: parseHeaderLines(String(o.headers ?? '')) };
  if (o.auth === 'bearer') req.headers.push(['Authorization', `Bearer ${o.token ?? ''}`]);
  else if (o.auth === 'basic') req.auth = { user: String(o.user ?? ''), pass: String(o.pass ?? '') };
  else if (o.auth === 'apikey' && String(o.keyName ?? '').trim()) req.headers.push([String(o.keyName).trim(), String(o.keyValue ?? '')]);
  if (hasBody(o)) {
    const body = String(o.body ?? '');
    const setType = (t: string) => { if (getHeader(req.headers, 'Content-Type') === undefined) req.headers.push(['Content-Type', t]); };
    if (o.bodyType === 'json') {
      try { req.body = JSON.stringify(JSON.parse(body)); } catch (e) { throw new Error(`The body is not valid JSON: ${(e as Error).message}`); }
      setType('application/json');
    } else if (o.bodyType === 'form') {
      req.body = pairs(body).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
      setType('application/x-www-form-urlencoded');
    } else if (o.bodyType === 'multipart') req.form = pairs(body);
    else { req.body = body; setType('text/plain'); }
  }
  return req;
}

const code = (value: string, language: string, filename: string): Output => ({ kind: 'code', value, language, filename });
const styleOpt: OptionSpec = { id: 'style', label: 'Style', kind: 'select', default: 'async', help: 'Two ways of writing the same asynchronous code. async/await is the modern form.', choices: [{ value: 'async', label: 'async/await' }, { value: 'then', label: '.then()' }] };
const SAMPLE_CURL = `curl -X POST 'https://api.example.com/v1/users?notify=true' \\
  -H 'Accept: application/json' \\
  -H 'Content-Type: application/json' \\
  -H 'Authorization: Bearer YOUR_TOKEN' \\
  --data-raw '{"name":"Ada Lovelace","email":"ada@example.com","roles":["admin"]}'`;

export default defineTool({
  id: 'request-code', name: 'HTTP Request Code', category: 'developer', icon: 'TerminalSquare',
  description: 'Write a request as curl, fetch, axios or HTTPie, or convert a curl command to fetch, axios, Python, Go, Java, C#, PHP or HTTPie code.',
  keywords: ['api request', 'snippet', 'http', 'rest'],
  modes: [
    { id: 'curl-converter', name: 'Convert curl',
      help: {
        summary: 'Turns a curl command into working code in other languages: JavaScript (fetch and axios), Python, Go, Java, C#, PHP and HTTPie. curl is the command-line tool for making web requests, and API documentation and browser developer tools ("Copy as cURL") give examples in it.',
        steps: [
          'Paste the curl command. Line continuations with a backslash are fine.',
          'Open the tab for your language and copy the code.',
          'Check the Parsed tab to confirm the method, URL, headers and body were understood.',
        ],
        notes: [
          'Understood: method, URL, headers, data and JSON bodies (-d, --data-raw, --data-binary, --data-urlencode, --json), -G, form fields and file uploads (-F, -T), basic auth (-u), cookies (-b), user agent (-A), referer (-e), range (-r), redirects (-L), insecure (-k), --compressed, the time limit (--max-time) and the proxy (-x).',
          'Options with no equivalent, such as client certificates, retries and --connect-timeout, are left out of the code and listed in a Warnings tab, which opens first so they are not missed. Options that only change what curl prints or where it saves the response (-s, -v, -i, -o and similar) are left out without a warning, because they do not change the request.',
          'Values that curl would read from a file (-b cookies.txt, --data-urlencode name@file) cannot be read here and are listed in the Warnings tab.',
          'A command copied from a browser includes your cookies and tokens. Remove them before sharing the result.',
          'Shell variables such as $TOKEN are kept as plain text, not replaced.',
          'The request is only written as code. Nothing is sent. To send it and see the response, use the HTTP Client.',
        ],
      },
      description: 'Paste a curl command, including one copied from browser developer tools.', keywords: ['curl to fetch', 'curl to axios', 'curl to python', 'curl to httpie', 'curl to code', 'curl to go', 'curl to java', 'curl to php', 'curl to c#'],
      inputs: [{ id: 'src', kind: 'code', language: 'shell', label: 'curl command', sample: SAMPLE_CURL }],
      options: [{ ...styleOpt, label: 'JavaScript style' }],
      run: (ctx) => {
        const r = parseCurl(text(ctx));
        return { kind: 'multi', parts: [
          ...(r.warnings?.length ? [{ title: `Warnings (${r.warnings.length})`, output: { kind: 'kv' as const, rows: r.warnings.map((w, n) => ({ label: n === 0 && r.skipped?.length ? 'Left out' : 'Check', value: w, hint: 'The code in the other tabs does not include this.' })) } }] : []),
          { title: 'fetch', output: code(toFetch(r, { style: ctx.opt.style }), 'javascript', 'request.js') },
          { title: 'axios', output: code(toAxios(r, { style: ctx.opt.style }), 'javascript', 'request.js') },
          { title: 'Python', output: code(toPython(r), 'python', 'request.py') },
          { title: 'Go', output: code(toGo(r), 'go', 'main.go') },
          { title: 'Java', output: code(toJava(r), 'java', 'Main.java') },
          { title: 'C#', output: code(toCsharp(r), 'csharp', 'Program.cs') },
          { title: 'PHP', output: code(toPhp(r), 'php', 'request.php') },
          { title: 'HTTPie', output: code(toHttpie(r), 'shell', 'request.sh') },
          { title: 'Parsed', output: { kind: 'kv', rows: [
            { label: 'Method', value: r.method }, { label: 'URL', value: r.url },
            ...r.headers.map(([k, v]) => ({ label: k, value: v, hint: 'header' })),
            ...(r.auth ? [{ label: 'Basic auth', value: `${r.auth.user}:${r.auth.pass}` }] : []),
            ...(r.body !== undefined ? [{ label: 'Body', value: r.body }] : []),
            ...(r.form ?? []).map(([k, v]) => ({ label: k, value: v, hint: 'form field' })),
            ...(r.bodyFile ? [{ label: 'Body from file', value: r.bodyFile }] : []),
            ...(r.followRedirects ? [{ label: 'Follow redirects', value: 'Yes' }] : []),
            ...(r.insecure ? [{ label: 'Certificate checks', value: 'Skipped' }] : []),
            ...(r.compressed ? [{ label: 'Compressed response', value: 'Requested' }] : []),
            ...(r.timeout ? [{ label: 'Time limit', value: `${r.timeout} s` }] : []),
            ...(r.proxy ? [{ label: 'Proxy', value: r.proxy }] : []),
            ...(r.skipped?.length ? [{ label: 'Left out', value: r.skipped.join(', '), hint: 'curl options with no equivalent in the generated code' }] : []),
          ] } },
        ] };
      } },
    { id: 'curl-generator', name: 'curl',
      help: {
        summary: 'Builds a curl command from a form. curl is the command-line tool for making web requests, available on almost every system, so a curl command is the usual way to share an API call.',
        steps: [
          'Fill in the method, URL, headers, authorisation and body.',
          'The code updates as you type. Copy or download it.',
          'Paste it into a terminal to run it.',
        ],
        notes: [
          'The command is quoted for macOS and Linux shells (bash, zsh). In Windows Command Prompt the single quotes will not work; use PowerShell, Git Bash or WSL.',
          '"Skip certificate checks" turns off TLS verification. Use it only against your own test servers.',
          'Tokens and passwords you type appear in the generated code. Use a placeholder such as YOUR_TOKEN, or a {{variable}}, before sharing it.',
          'The request is only written as code. Nothing is sent. To send it and see the response, use the HTTP Client.',
        ],
      },
      keywords: ['curl command', 'curl builder'],
      options: [...requestOptions,
        { id: 'follow', label: 'Follow redirects (-L)', kind: 'toggle' }, { id: 'insecure', label: 'Skip certificate checks (-k)', kind: 'toggle' },
        { id: 'long', label: 'Long option names', kind: 'toggle', help: 'Writes --header and --request in place of -H and -X, which is easier to read in scripts.' }, { id: 'oneLine', label: 'Single line', kind: 'toggle' }],
      run: ({ opt }) => code(toCurl({ ...requestFromOptions(opt), followRedirects: !!opt.follow, insecure: !!opt.insecure }, { long: !!opt.long, multiline: !opt.oneLine }), 'shell', 'request.sh') },
    { id: 'fetch-generator', name: 'fetch',
      help: {
        summary: 'Writes a request as JavaScript using fetch, the function for making web requests that is built into browsers and into Node.js 18 and later.',
        steps: [
          'Fill in the method, URL, headers, authorisation and body.',
          'The code updates as you type. Copy or download it.',
        ],
        notes: [
          'fetch does not treat 404 or 500 as an error. With "Include response handling" on, the code checks the status for you and reads the response as JSON. Change that line if the API returns something else.',
          'When run in a browser, the target server must allow your site through CORS, or the browser blocks the response.',
          'Tokens and passwords you type appear in the generated code. Use a placeholder such as YOUR_TOKEN, or a {{variable}}, before sharing it.',
          'The request is only written as code. Nothing is sent. To send it and see the response, use the HTTP Client.',
        ],
      },
      keywords: ['javascript fetch', 'fetch api'],
      options: [...requestOptions, styleOpt, { id: 'handle', label: 'Include response handling', kind: 'toggle', default: true }],
      run: ({ opt }) => code(toFetch(requestFromOptions(opt), { style: opt.style, handle: !!opt.handle }), 'javascript', 'request.js') },
    { id: 'axios-generator', name: 'axios',
      help: {
        summary: 'Writes a request as JavaScript using axios, a widely used request library for browsers and Node.js.',
        steps: [
          'Fill in the method, URL, headers, authorisation and body.',
          'The code updates as you type. Copy or download it.',
        ],
        notes: [
          'axios is a separate package. Install it in your project with npm install axios.',
          'Turn on "CommonJS require" for older Node.js projects that use require() in place of import.',
          'Tokens and passwords you type appear in the generated code. Use a placeholder such as YOUR_TOKEN, or a {{variable}}, before sharing it.',
          'The request is only written as code. Nothing is sent. To send it and see the response, use the HTTP Client.',
        ],
      },
      keywords: ['axios request', 'node http'],
      options: [...requestOptions, styleOpt, { id: 'node', label: 'CommonJS require', kind: 'toggle' }],
      run: ({ opt }) => code(toAxios(requestFromOptions(opt), { style: opt.style, node: !!opt.node }), 'javascript', 'request.js') },
    { id: 'httpie-generator', name: 'HTTPie',
      help: {
        summary: 'Builds a command for HTTPie, a command-line tool for calling APIs with a shorter, more readable syntax than curl.',
        steps: [
          'Fill in the method, URL, headers, authorisation and body.',
          'The code updates as you type. Copy or download it.',
          'Paste it into a terminal where HTTPie is installed.',
        ],
        notes: [
          'HTTPie is not installed by default. The command starts with "http" or "https".',
          'Tokens and passwords you type appear in the generated code. Use a placeholder such as YOUR_TOKEN, or a {{variable}}, before sharing it.',
          'The request is only written as code. Nothing is sent. To send it and see the response, use the HTTP Client.',
        ],
      },
      keywords: ['httpie command', 'http cli'],
      options: [...requestOptions, { id: 'follow', label: 'Follow redirects', kind: 'toggle' }, { id: 'oneLine', label: 'Single line', kind: 'toggle' }],
      run: ({ opt }) => code(toHttpie({ ...requestFromOptions(opt), followRedirects: !!opt.follow }, { multiline: !opt.oneLine }), 'shell', 'request.sh') },
  ],
});
