import { defineTool, type OptionSpec } from '~/core/types';
import { GIT_COMMANDS, HTTP_HEADERS, HTTP_STATUS, STATUS_CLASS } from './_refdata';

/** Rows where every word of the filter appears somewhere in the row. */
export function filterRows<T extends (string | number)[]>(rows: T[], q: string): T[] {
  const words = String(q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((r) => { const hay = r.join(' ').toLowerCase(); return words.every((w) => hay.includes(w)); });
}
const filterOpt = (placeholder: string): OptionSpec => ({ id: 'q', label: 'Filter', kind: 'text', placeholder });
const groupChoices = (names: string[]) => [{ value: 'all', label: 'All' }, ...[...new Set(names)].map((v) => ({ value: v, label: v }))];

export interface MimeRow { type: string; extensions: string[]; compressible?: boolean; charset?: string; source?: string }
let mimeCache: MimeRow[] | null = null;
export async function mimeTable(): Promise<MimeRow[]> {
  if (!mimeCache) {
    const db = (await import('mime-db/db.json')).default as unknown as Record<string, { extensions?: string[]; compressible?: boolean; charset?: string; source?: string }>;
    mimeCache = Object.entries(db).map(([type, v]) => ({ type, extensions: v.extensions ?? [], compressible: v.compressible, charset: v.charset, source: v.source }));
  }
  return mimeCache;
}
/** Look up by extension ("png", ".png", "photo.png"), by full type, or by any part of a type. */
export async function mimeLookup(q: string, onlyWithExt = false): Promise<MimeRow[]> {
  const all = (await mimeTable()).filter((r) => !onlyWithExt || r.extensions.length);
  const s = q.trim().toLowerCase();
  if (!s) return all.filter((r) => r.extensions.length);
  if (s.includes('/')) return all.filter((r) => r.type.includes(s));
  const ext = s.includes('.') ? s.slice(s.lastIndexOf('.') + 1) : s;
  const exact = all.filter((r) => r.extensions.includes(ext));
  if (exact.length) return exact.sort((a, b) => rank(a) - rank(b));
  return all.filter((r) => r.type.includes(s) || r.extensions.some((e) => e.includes(s)));
}
// Registered types first, vendor and experimental types last.
const rank = (r: MimeRow) => (r.source === 'iana' ? 0 : r.source === 'apache' ? 1 : 2) + (/\/(x-|vnd\.)/.test(r.type) ? 1 : 0);

export default defineTool({
  id: 'dev-reference', name: 'Developer Reference', category: 'developer', icon: 'BookOpen',
  description: 'Searchable tables of HTTP status codes, HTTP headers, MIME types and Git commands.',
  keywords: ['cheat sheet', 'lookup', 'reference'],
  modes: [
    { id: 'http-status', name: 'HTTP status codes',
      help: {
        summary: 'A searchable list of HTTP status codes, the three-digit numbers a web server sends back to say how a request went (200 OK, 404 Not Found, 500 Internal Server Error), each with its name and what it means.',
        example: { input: 'Filter: 404', output: '404  Not Found  Client error' },
        notes: [
          'The first digit gives the class: 1xx information, 2xx success, 3xx redirect, 4xx a problem with the request, 5xx a problem on the server.',
          'The filter matches any column, and every word you type must appear somewhere in the row. Try "rate limit" or "redirect".',
          'This is a reference table. It does not check a live URL; use the HTTP Client for that.',
        ],
      },
      keywords: ['404', '500', 'status code', 'response code', '301', '429'],
      options: [filterOpt('404, redirect, rate limit'),
        { id: 'cls', label: 'Class', kind: 'select', default: 'all', choices: [{ value: 'all', label: 'All' }, ...Object.entries(STATUS_CLASS).map(([k, v]) => ({ value: k, label: `${k}xx ${v}` }))] }],
      run: ({ opt }) => ({ kind: 'table', filename: 'http-status-codes.csv', columns: ['Code', 'Name', 'Class', 'Meaning'],
        rows: filterRows(HTTP_STATUS.filter(([c]) => opt.cls === 'all' || String(c)[0] === opt.cls).map(([c, n, m]) => [String(c), n, STATUS_CLASS[String(c)[0]], m]), opt.q) }) },
    { id: 'http-headers-reference', name: 'HTTP headers',
      help: {
        summary: 'A searchable list of common HTTP headers, the name: value lines sent with every web request and response to control caching, content type, cookies, security and cross-origin access (CORS). Each has its meaning and an example value.',
        steps: [
          'Type a word in Filter, such as cache, cors or cookie.',
          'Narrow the list by whether the header is sent in requests or responses, or by topic.',
          'Copy a row, or download the table as CSV.',
        ],
        notes: [
          'The list covers the headers in everyday use, not every registered header.',
          'Headers marked for both directions appear whichever direction you choose.',
        ],
      },
      keywords: ['cors headers', 'cache-control', 'security headers', 'content-type', 'request headers', 'response headers'],
      options: [filterOpt('cache, cors, cookie'),
        { id: 'dir', label: 'Sent in', kind: 'select', default: 'all', choices: [{ value: 'all', label: 'Any' }, { value: 'Request', label: 'Requests' }, { value: 'Response', label: 'Responses' }] },
        { id: 'group', label: 'Topic', kind: 'select', default: 'all', choices: groupChoices(HTTP_HEADERS.map((h) => h[2]).sort()) }],
      run: ({ opt }) => ({ kind: 'table', filename: 'http-headers.csv', columns: ['Header', 'Sent in', 'Topic', 'Meaning', 'Example'],
        rows: filterRows(HTTP_HEADERS.filter((h) => (opt.dir === 'all' || h[1] === opt.dir || h[1] === 'Both') && (opt.group === 'all' || h[2] === opt.group)).map((h) => [...h]), opt.q) }) },
    { id: 'mime-lookup', name: 'MIME types',
      help: {
        summary: 'A MIME type (also called media type or content type) is the label, such as image/png or application/json, that tells browsers and servers what kind of file something is. Look one up by file extension, or find the extensions that belong to a type.',
        example: { input: 'json', output: 'application/json  .json .map' },
        notes: [
          'Type an extension (png or .png), a whole file name (report.pdf) or part of a type (image/).',
          'When several types share an extension, officially registered types are listed first and vendor (vnd.) and experimental (x-) types last.',
          'With the box empty, every type that has a file extension is listed.',
          '"Compressible" says whether gzip or Brotli compression is worth applying to that type.',
          'The data is the public mime-db list bundled with the app. The type is looked up from the name only; no file is examined.',
        ],
      },
      description: 'Type an extension, a file name or part of a media type.', keywords: ['content type', 'media type', 'file extension', 'mime type'],
      options: [{ id: 'q', label: 'Extension, file name or type', kind: 'text', default: 'json', placeholder: 'png, report.pdf, image/' },
        { id: 'onlyExt', label: 'Only types with a file extension', kind: 'toggle' }],
      run: async ({ opt }) => {
        const rows = await mimeLookup(String(opt.q ?? ''), !!opt.onlyExt);
        return { kind: 'table', filename: 'mime-types.csv', columns: ['Media type', 'Extensions', 'Compressible', 'Charset', 'Registry'],
          rows: rows.map((r) => [r.type, r.extensions.map((e) => `.${e}`).join(' '), r.compressible === undefined ? '' : r.compressible ? 'yes' : 'no', r.charset ?? '', r.source ?? '']) };
      } },
    { id: 'git-commands', name: 'Git commands',
      help: {
        summary: 'A searchable cheat sheet of Git commands grouped by task: starting a repository, branching, undoing changes, stashing, rebasing and more. Each row gives the command and what it does.',
        steps: [
          'Type what you want to do in Filter, such as undo, branch or stash.',
          'Or choose a topic to see the commands for that task.',
          'Copy the command and replace the placeholder names with your own.',
        ],
        notes: [
          'Commands are shown for you to copy. Nothing is run.',
          'Some commands rewrite history or discard work (reset --hard, push --force, clean). Read the description before running them.',
        ],
      },
      keywords: ['git cheat sheet', 'git undo', 'git rebase', 'git stash', 'git reset'],
      options: [filterOpt('undo, branch, stash'), { id: 'group', label: 'Topic', kind: 'select', default: 'all', choices: groupChoices(GIT_COMMANDS.map((g) => g[0])) }],
      run: ({ opt }) => ({ kind: 'table', filename: 'git-commands.csv', columns: ['Command', 'What it does', 'Topic'],
        rows: filterRows(GIT_COMMANDS.filter((g) => opt.group === 'all' || g[0] === opt.group).map(([g, c, d]) => [c, d, g]), opt.q) }) },
  ],
});
