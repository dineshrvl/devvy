import { defineTool } from '~/core/types';
import { GITIGNORE } from './_gitignore';

/** A safe Git branch name from free text: ASCII, lower case by default, one separator between words. */
export function branchName(o: { title: string; type?: string; ticket?: string; sep?: string; maxLength?: number; keepCase?: boolean; user?: string }): string {
  const sep = o.sep || '-';
  const slug = (s: string) => {
    let t = s.normalize('NFKD').replace(/[̀-ͯ]/g, '');
    if (!o.keepCase) t = t.toLowerCase();
    return t.replace(/['"`]/g, '').replace(/[^A-Za-z0-9]+/g, sep).replace(new RegExp(`^\\${sep}+|\\${sep}+$`, 'g'), '');
  };
  const ticket = (o.ticket ?? '').trim().replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  let body = [ticket, slug(o.title)].filter(Boolean).join(sep);
  let prefix = [slug(o.user ?? ''), o.type && o.type !== 'none' ? o.type : ''].filter(Boolean).join('/');
  const total = Math.max(8, o.maxLength ?? 60);
  // The whole name stays within the limit: a long prefix is shortened so the title keeps at least 8 characters.
  const room = total - 1 - Math.min(body.length, 8);
  if (prefix && prefix.length > room) prefix = room > 0 ? prefix.slice(0, room).replace(/[/\-_.]+$/, '') : '';
  const max = total - (prefix ? prefix.length + 1 : 0);
  if (body.length > max) {
    body = body.slice(0, max);
    const cut = body.lastIndexOf(sep);
    if (cut > max * 0.6) body = body.slice(0, cut);
    body = body.replace(new RegExp(`\\${sep}+$`), '');
  }
  return [prefix, body].filter(Boolean).join('/');
}

export function conventionalCommit(o: { type: string; scope?: string; subject: string; body?: string; breaking?: boolean; breakingNote?: string; issues?: string; coAuthors?: string; wrap?: number }): string {
  let subject = o.subject.trim().replace(/\.$/, '');
  if (!subject) throw new Error('Write a short summary of the change.');
  subject = subject[0].toLowerCase() + subject.slice(1);
  const scope = (o.scope ?? '').trim().toLowerCase().replace(/\s+/g, '-');
  const head = `${o.type}${scope ? `(${scope})` : ''}${o.breaking ? '!' : ''}: ${subject}`;
  const wrap = (s: string) => s.split('\n').map((line) => wrapLine(line, o.wrap ?? 72)).join('\n');
  const parts = [head];
  if (o.body?.trim()) parts.push(wrap(o.body.trim()));
  const footers: string[] = [];
  if (o.breaking) footers.push(wrap(`BREAKING CHANGE: ${o.breakingNote?.trim() || subject}`));
  for (const ref of (o.issues ?? '').split(/[,\n]+/).map((x) => x.trim()).filter(Boolean)) {
    const close = ref.match(/^(close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+#?(\S+)$/i);
    if (close) footers.push(`${close[1][0].toUpperCase()}${close[1].slice(1).toLowerCase()} #${close[2]}`);
    else footers.push(`Refs: ${/^\d+$/.test(ref) ? `#${ref}` : ref}`);
  }
  for (const a of (o.coAuthors ?? '').split('\n').map((s) => s.trim()).filter(Boolean)) footers.push(`Co-authored-by: ${a}`);
  if (footers.length) parts.push(footers.join('\n'));
  return parts.join('\n\n');
}
function wrapLine(line: string, width: number): string {
  if (line.length <= width) return line;
  const out: string[] = [];
  let cur = '';
  for (const w of line.split(' ')) {
    if (cur && (cur + ' ' + w).length > width) { out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) out.push(cur);
  return out.join('\n');
}

/** Combine rule sets by key or alias. Later duplicates are dropped unless `keepDuplicates`. */
export function gitignore(names: string[], o: { extra?: string; keepDuplicates?: boolean } = {}): string {
  const unknown: string[] = [], picked: typeof GITIGNORE = [];
  for (const raw of names) {
    const n = raw.trim().toLowerCase();
    if (!n) continue;
    const t = GITIGNORE.find((g) => g.key === n || g.name.toLowerCase() === n || g.also.includes(n));
    if (!t) unknown.push(raw.trim()); else if (!picked.includes(t)) picked.push(t);
  }
  if (unknown.length) throw new Error(`No template called ${unknown.map((u) => `"${u}"`).join(', ')}. Available: ${GITIGNORE.map((g) => g.key).join(', ')}.`);
  const seen = new Set<string>(), blocks: string[] = [];
  const block = (title: string, rules: string) => {
    const lines = rules.split('\n').map((l) => l.trimEnd()).filter((l) => {
      if (!l || l.startsWith('#') || o.keepDuplicates) return !!l;
      if (seen.has(l)) return false;
      seen.add(l); return true;
    });
    if (lines.some((l) => !l.startsWith('#'))) blocks.push(`# ${title}\n${lines.join('\n')}`);
  };
  for (const t of picked) block(t.name, t.rules);
  if (o.extra?.trim()) block('Project', o.extra.trim());
  return blocks.join('\n\n') + (blocks.length ? '\n' : '');
}

export interface GithubUrl { host: string; owner: string; repo: string; kind: string; ref?: string; path?: string; number?: string; lines?: string; sha?: string; extra?: string }
/** Understand the common forms of a GitHub address: web pages, raw files, SSH and HTTPS clone addresses. */
export function parseGithubUrl(input: string): GithubUrl {
  let s = input.trim();
  if (!s) throw new Error('Enter a GitHub address.');
  const ssh = s.match(/^(?:ssh:\/\/)?git@([^:/]+)[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/);
  if (ssh) return { host: ssh[1], owner: ssh[2], repo: ssh[3], kind: 'Repository (SSH clone address)' };
  if (/^[\w.-]+\/[\w.-]+$/.test(s)) s = `https://github.com/${s}`;
  if (!/^[a-z+]+:\/\//i.test(s)) s = `https://${s}`;
  let u: URL;
  try { u = new URL(s.replace(/^git\+/, '')); } catch { throw new Error('This is not a valid address.'); }
  const seg = u.pathname.split('/').filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  const host = u.hostname.replace(/^www\./, '');
  if (host === 'raw.githubusercontent.com') {
    if (seg.length < 4) throw new Error('A raw file address needs an owner, repository, branch and path.');
    const rest = seg[2] === 'refs' && seg[3] === 'heads' ? seg.slice(4) : seg.slice(2);
    return { host: 'github.com', owner: seg[0], repo: seg[1], kind: 'Raw file', ref: rest[0], path: rest.slice(1).join('/') };
  }
  if (host === 'gist.github.com') return { host, owner: seg[0] ?? '', repo: seg[1] ?? '', kind: 'Gist' };
  if (host === 'api.github.com' && seg[0] === 'repos' && seg.length >= 3) return { host: 'github.com', owner: seg[1], repo: seg[2], kind: 'API address', extra: seg.slice(3).join('/') };
  // GitHub Enterprise Server: https://HOST/api/v3/repos/owner/repo and https://HOST/raw/owner/repo/ref/path
  if (seg[0] === 'api' && seg[1] === 'v3' && seg[2] === 'repos' && seg.length >= 5) return { host, owner: seg[3], repo: seg[4], kind: 'API address', extra: seg.slice(5).join('/') };
  const dotCom = /^api\.([\w-]+\.ghe\.com)$/.exec(host);
  if (dotCom && seg[0] === 'repos' && seg.length >= 3) return { host: dotCom[1], owner: seg[1], repo: seg[2], kind: 'API address', extra: seg.slice(3).join('/') };
  if (seg[0] === 'raw' && seg.length >= 5 && host !== 'github.com') return { host, owner: seg[1], repo: seg[2], kind: 'Raw file', ref: seg[3], path: seg.slice(4).join('/') };
  if (seg.length === 1) return { host, owner: seg[0], repo: '', kind: 'User or organisation' };
  if (seg.length < 2) throw new Error('No owner and repository were found in this address.');
  const out: GithubUrl = { host, owner: seg[0], repo: seg[1].replace(/\.git$/, ''), kind: 'Repository' };
  const [, , a, ...rest] = seg;
  const lines = u.hash.match(/^#L(\d+)(?:C\d+)?(?:-L(\d+))?/);
  switch (a) {
    case undefined: break;
    case 'blob': case 'tree': case 'raw': case 'blame': case 'edit':
      out.kind = a === 'tree' ? 'Folder' : a === 'blame' ? 'Blame view' : 'File'; out.ref = rest[0]; out.path = rest.slice(1).join('/');
      if (lines) out.lines = lines[2] ? `${lines[1]}-${lines[2]}` : lines[1];
      break;
    case 'commits': out.kind = 'Commit history'; out.ref = rest[0]; out.path = rest.slice(1).join('/'); break;
    case 'pull': out.kind = 'Pull request'; out.number = rest[0]; out.extra = rest.slice(1).join('/'); break;
    case 'issues': out.kind = rest[0] ? 'Issue' : 'Issue list'; out.number = rest[0]; break;
    case 'commit': out.kind = 'Commit'; out.sha = rest[0]; break;
    case 'compare': out.kind = 'Comparison'; out.extra = rest.join('/'); break;
    case 'releases': out.kind = rest[0] === 'tag' ? 'Release' : rest[0] === 'download' ? 'Release download' : 'Releases'; out.ref = rest[0] === 'tag' || rest[0] === 'download' ? rest[1] : undefined; if (rest[0] === 'download') out.path = rest.slice(2).join('/'); break;
    case 'actions': out.kind = rest[0] === 'runs' ? 'Actions run' : 'Actions'; out.number = rest[0] === 'runs' ? rest[1] : undefined; break;
    case 'discussions': out.kind = 'Discussion'; out.number = rest[0]; break;
    case 'archive': out.kind = 'Source archive'; out.extra = rest.join('/'); break;
    default: out.kind = `Repository page (${a})`; out.extra = rest.join('/');
  }
  return out;
}

/** Where the API of a GitHub host lives: api.github.com, api.NAME.ghe.com, or /api/v3 on a GitHub Enterprise Server. */
export const githubApiBase = (host: string) => (host === 'github.com' ? 'https://api.github.com' : /\.ghe\.com$/.test(host) ? `https://api.${host}` : `https://${host}/api/v3`);
/** The other forms of a parsed repository address. Every link stays on the host the address came from. */
export function githubLinks(g: GithubUrl): { label: string; value: string; hint?: string }[] {
  if (!g.repo || g.host === 'gist.github.com') return [];
  const host = g.host || 'github.com', dotCom = host === 'github.com';
  const base = `https://${host}/${g.owner}/${g.repo}`, api = `${githubApiBase(host)}/repos/${g.owner}/${g.repo}`;
  const isFile = !!g.ref && !!g.path && (g.kind === 'File' || g.kind === 'Raw file' || g.kind === 'Blame view');
  return [
    ...(dotCom ? [] : [{ label: 'Host', value: host, hint: 'Not github.com, so it is treated as a GitHub Enterprise host. The links below point to it.' }]),
    { label: 'Web page', value: base },
    { label: 'Clone (HTTPS)', value: `${base}.git` },
    { label: 'Clone (SSH)', value: `git@${host}:${g.owner}/${g.repo}.git` },
    { label: 'GitHub CLI', value: `gh repo clone ${dotCom ? '' : `${host}/`}${g.owner}/${g.repo}` },
    { label: 'API', value: api },
    ...(isFile ? [
      { label: 'Raw file', value: dotCom ? `https://raw.githubusercontent.com/${g.owner}/${g.repo}/${g.ref}/${g.path}` : `${base}/raw/${g.ref}/${g.path}` },
      { label: 'File page', value: `${base}/blob/${g.ref}/${g.path}` },
      { label: 'Contents API', value: `${api}/contents/${g.path}?ref=${g.ref}` }] : []),
    ...(g.ref ? [{ label: 'Download ZIP', value: `${base}/archive/${g.ref}.zip` }] : []),
  ];
}

const TYPES = [
  ['feat', 'feat: a new feature'], ['fix', 'fix: a bug fix'], ['docs', 'docs: documentation only'], ['style', 'style: formatting, no code change'],
  ['refactor', 'refactor: neither fixes a bug nor adds a feature'], ['perf', 'perf: a performance improvement'], ['test', 'test: adding or fixing tests'],
  ['build', 'build: build system or dependencies'], ['ci', 'ci: CI configuration'], ['chore', 'chore: other maintenance'], ['revert', 'revert: reverts an earlier commit'],
].map(([value, label]) => ({ value, label }));

export default defineTool({
  id: 'git-helpers', name: 'Git Helpers', category: 'developer', icon: 'GitBranch',
  description: 'Branch names, Conventional Commit messages, .gitignore files and GitHub address parsing.',
  keywords: ['git', 'github'],
  modes: [
    { id: 'git-branch-name', name: 'Branch name',
      help: {
        summary: 'Turns a task title into a tidy Git branch name: lower case, no spaces or special characters, with an optional type prefix and ticket number. Also gives the commands to create and push the branch.',
        example: { input: 'Title "Add OAuth login for Google & GitHub accounts", type feature, ticket PROJ-142', output: 'feature/PROJ-142-add-oauth-login-for-google-github-accounts' },
        notes: [
          'Accents are removed (é becomes e) and every other character that is not a letter or digit becomes the separator. Text in non-Latin scripts is dropped, so give such titles an English summary.',
          'The ticket ID keeps its capitals. The title is lower-cased unless "Keep capital letters" is on.',
          'A name over the maximum length is cut at a word boundary where possible. The prefix counts towards the length.',
          'The commands are for you to copy. Nothing is run and no repository is touched.',
        ],
      },
      keywords: ['branch naming', 'slug', 'ticket branch'],
      options: [
        { id: 'title', label: 'Task or ticket title', kind: 'text', default: 'Add OAuth login for Google & GitHub accounts' },
        { id: 'type', label: 'Type', kind: 'select', default: 'feature', choices: ['feature', 'feat', 'fix', 'bugfix', 'hotfix', 'chore', 'docs', 'refactor', 'test', 'release', 'none'].map((v) => ({ value: v, label: v === 'none' ? 'No prefix' : `${v}/` })) },
        { id: 'ticket', label: 'Ticket ID', kind: 'text', default: 'PROJ-142', placeholder: 'Optional' },
        { id: 'user', label: 'User prefix', kind: 'text', placeholder: 'Optional, for example ada', help: 'Put in front of everything, for teams that name branches ada/feature/...' },
        { id: 'sep', label: 'Word separator', kind: 'select', default: '-', choices: [{ value: '-', label: 'Hyphen' }, { value: '_', label: 'Underscore' }] },
        { id: 'maxLength', label: 'Maximum length', kind: 'number', default: 60, min: 10, max: 200, unit: 'chars' },
        { id: 'keepCase', label: 'Keep capital letters', kind: 'toggle' },
      ],
      run: ({ opt }) => {
        if (!String(opt.title ?? '').trim() && !String(opt.ticket ?? '').trim()) throw new Error('Enter a title or a ticket ID.');
        const name = branchName({ title: opt.title ?? '', type: opt.type, ticket: opt.ticket, user: opt.user, sep: opt.sep, maxLength: Number(opt.maxLength) || 60, keepCase: !!opt.keepCase });
        return { kind: 'kv', hero: true, rows: [
          { label: 'Branch name', value: name, hint: `${name.length} characters` },
          { label: 'Create and switch', value: `git switch -c ${name}` },
          { label: 'Older Git', value: `git checkout -b ${name}` },
          { label: 'Push the first time', value: `git push -u origin ${name}` },
        ] };
      } },
    { id: 'conventional-commit', name: 'Commit message',
      help: {
        summary: 'Writes a commit message in the Conventional Commits format, type(scope): summary, which many projects require and which release tools read to work out the next version number and the changelog.',
        steps: [
          'Choose the type of change and, if useful, a scope: the part of the project it touches.',
          'Write a one-line summary and, optionally, a longer body.',
          'Add issue numbers, co-authors, or mark a breaking change.',
          'Copy the Message, or the ready git commit command from the Command tab.',
        ],
        example: { input: 'Type fix, scope api, summary "handle empty response", issues 142', output: 'fix(api): handle empty response\n\nRefs: #142' },
        notes: [
          'The first letter of the summary is lower-cased and a final full stop is removed, as the convention asks.',
          'Body lines are wrapped at 72 characters.',
          'A breaking change adds "!" after the type and a "BREAKING CHANGE:" footer. Release tools treat that as a major version.',
          'The Checks tab warns when the first line is longer than 72 characters and shows the usual version effect of the type.',
          'Nothing is committed. Paste the message or command into your own terminal.',
        ],
      },
      description: 'Messages in the Conventional Commits layout: type(scope): summary.', keywords: ['commit message', 'semantic commit', 'commitlint'],
      options: [
        { id: 'type', label: 'Type', kind: 'select', default: 'feat', choices: TYPES },
        { id: 'scope', label: 'Scope', kind: 'text', default: 'auth', placeholder: 'Optional, for example api', help: 'The part of the project the change touches. Shown in brackets after the type.' },
        { id: 'subject', label: 'Summary', kind: 'text', default: 'add OAuth login for Google accounts', help: 'Imperative mood, no full stop: "add", not "added".' },
        { id: 'body', label: 'Body', kind: 'text', multiline: true, default: 'Users can now sign in with a Google account. Existing password accounts are linked by email address.' },
        { id: 'breaking', label: 'Breaking change', kind: 'toggle', help: 'Turn on when people who use the code must change something after this commit.' },
        { id: 'breakingNote', label: 'What breaks', kind: 'text', multiline: true, showIf: (o) => !!o.breaking, placeholder: 'What users must change' },
        { id: 'issues', label: 'Issues', kind: 'text', default: '142', placeholder: '142, Closes #150', help: 'Numbers become "Refs: #142". Write Closes #150 to close one.' },
        { id: 'coAuthors', label: 'Co-authors (Name <email> per line)', kind: 'text', multiline: true },
      ],
      run: ({ opt }) => {
        const msg = conventionalCommit({ type: opt.type, scope: opt.scope, subject: String(opt.subject ?? ''), body: opt.body, breaking: !!opt.breaking, breakingNote: opt.breakingNote, issues: opt.issues, coAuthors: opt.coAuthors });
        const head = msg.split('\n')[0];
        return { kind: 'multi', parts: [
          { title: 'Message', output: { kind: 'code', value: msg, filename: 'COMMIT_EDITMSG' } },
          { title: 'Command', output: { kind: 'code', language: 'shell', value: `git commit ${msg.split('\n\n').map((p) => `-m '${p.replace(/'/g, `'\\''`)}'`).join(' \\\n  ')}` } },
          { title: 'Checks', output: { kind: 'kv', rows: [
            { label: 'First line', value: `${head.length} characters`, hint: head.length > 72 ? 'Longer than 72: it will be cut off in many tools.' : head.length > 50 ? 'Fine. Under 50 is ideal.' : 'Good length.' },
            { label: 'Version effect', value: opt.breaking ? 'Major (breaking change)' : opt.type === 'feat' ? 'Minor (new feature)' : opt.type === 'fix' || opt.type === 'perf' ? 'Patch' : 'No release by default' },
          ] } },
        ] };
      } },
    { id: 'gitignore-generator', name: '.gitignore',
      help: {
        summary: 'Builds a .gitignore file, the list that tells Git which files not to track (dependencies, build output, editor settings, secrets), by combining ready-made rule sets for your languages, tools and operating system.',
        steps: [
          'Type the template names separated by commas, for example "node, macos, vscode". The Templates option lists every name available.',
          'Add any project-specific patterns under "Your own rules".',
          'Download the result and save it as .gitignore in the root folder of the repository.',
        ],
        notes: [
          'The templates are built in and cover common cases. They are not the full github/gitignore collection, and nothing is downloaded.',
          'An unknown template name stops with an error that lists the valid names.',
          'A rule that appears in several templates is written once unless you choose to keep repeats.',
          'Adding a file to .gitignore does not remove it from Git if it was already committed. Run git rm --cached on it first.',
        ],
      },
      description: 'Combine rule sets for languages, frameworks, editors and operating systems.', keywords: ['gitignore', 'ignore file', 'node gitignore', 'python gitignore'],
      options: [
        { id: 'stacks', label: 'Templates (comma separated)', kind: 'text', default: 'node, macos, vscode', help: `Available: ${GITIGNORE.map((g) => g.key).join(', ')}.` },
        { id: 'extra', label: 'Your own rules', kind: 'text', multiline: true, placeholder: 'One pattern per line' },
        { id: 'keepDuplicates', label: 'Keep rules repeated across templates', kind: 'toggle' },
      ],
      run: ({ opt }) => {
        const out = gitignore(String(opt.stacks ?? '').split(/[,\n]+/), { extra: opt.extra, keepDuplicates: !!opt.keepDuplicates });
        if (!out) throw new Error(`Name at least one template. Available: ${GITIGNORE.map((g) => g.key).join(', ')}.`);
        return { kind: 'code', value: out, filename: '.gitignore' };
      } },
    { id: 'github-url-parser', name: 'GitHub address',
      help: {
        summary: 'Reads any GitHub address (a file page, pull request, raw file, clone address or just owner/repo) and breaks it into owner, repository, branch, path and line numbers. It then gives you the other forms of the same address: HTTPS and SSH clone addresses, the raw file link, the API link and a ZIP download.',
        example: { input: 'https://github.com/facebook/react/blob/main/packages/react/index.js#L10-L24', output: 'Kind: File\nOwner: facebook\nRepository: react\nBranch, tag or commit: main\nPath: packages/react/index.js\nLines: 10-24\nRaw file: https://raw.githubusercontent.com/facebook/react/main/packages/react/index.js', note: 'Some of the rows.' },
        notes: [
          'The address is only read as text. GitHub is not contacted, so the tool cannot tell whether the repository, branch or file exists.',
          'If a branch name contains a slash (feature/login), only the part before the slash is taken as the branch and the rest is treated as the path. The address alone does not say where one ends.',
          'The generated links use the host from the address. For a GitHub Enterprise host such as github.example.com, the clone, raw, API and download links all point to that host (the API at /api/v3, or api.NAME.ghe.com for ghe.com addresses). Any host other than github.com is assumed to be GitHub Enterprise; the tool cannot check.',
        ],
      },
      keywords: ['github url', 'repo url', 'clone url', 'raw url'],
      options: [{ id: 'url', label: 'GitHub address', kind: 'text', default: 'https://github.com/facebook/react/blob/main/packages/react/index.js#L10-L24', placeholder: 'A page, clone address or owner/repo' }],
      run: ({ opt }) => {
        const g = parseGithubUrl(String(opt.url ?? ''));
        const rows = [
          { label: 'Kind', value: g.kind }, { label: 'Owner', value: g.owner },
          ...(g.repo ? [{ label: g.host === 'gist.github.com' ? 'Gist ID' : 'Repository', value: g.repo }] : []),
          ...(g.ref ? [{ label: 'Branch, tag or commit', value: g.ref, hint: g.path?.includes('/') ? 'A branch name that contains a slash cannot be told apart from the path.' : undefined }] : []),
          ...(g.path ? [{ label: 'Path', value: g.path }] : []),
          ...(g.lines ? [{ label: 'Lines', value: g.lines }] : []),
          ...(g.number ? [{ label: 'Number', value: g.number }] : []),
          ...(g.sha ? [{ label: 'Commit', value: g.sha }] : []),
          ...(g.extra ? [{ label: 'Rest of the path', value: g.extra }] : []),
          ...githubLinks(g),
        ];
        return { kind: 'kv', rows };
      } },
  ],
});
