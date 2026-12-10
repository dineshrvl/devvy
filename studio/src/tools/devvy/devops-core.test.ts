import { beforeEach, describe, expect, it } from 'vitest';
import {
  CONNECTION_CATEGORIES, STDERR_MARKER, ansiSpans, arrangeS3Objects, buildScript, classifyDockerError, classifyS3Error, connectionProblems,
  connectionTestRequest, containerCounts, countdown, cronInfo, cronNextRuns, describeTestStatus, dockerfileProblems, envObject, exportConnections,
  filterContainers, filterImages, filterLines, formatDuration, hasAnsi, looksLikeText, mergeEnvSecrets, newConnection, normalizeImageRef,
  parseConnectionsImport, parseDotEnv, parseHeadersJson, relativeTime, riskyReasons, s3Breadcrumbs, s3Credentials, s3HttpUrl, s3ParentPrefix,
  s3PreviewKind, s3ProfileProblems, s3RouteProblem, s3Totals, s3UploadForm, s3Uri, secretState, shortId, splitEnvSecrets, splitOutput, stripAnsi, toCrontab,
} from '@/devops/core';
import { CONNECTION_KEYS, readConnections, setKeepSecrets, writeConnections } from '@/lib/connections';

describe('text helpers', () => {
  it('strips ANSI colour, cursor and title sequences', () => {
    expect(stripAnsi('\x1b[31mred\x1b[0m \x1b[1;32mok\x1b[m\x1b[2K\x1b]0;title\x07done')).toBe('red okdone');
    expect(hasAnsi('\x1b[31mx')).toBe(true);
    expect(hasAnsi('plain')).toBe(false);
  });
  it('turns SGR codes into styled runs', () => {
    expect(ansiSpans('a\x1b[1;31mb\x1b[0mc')).toEqual([{ text: 'a' }, { text: 'b', bold: true, fg: 'red' }, { text: 'c' }]);
    expect(ansiSpans('\x1b[38;5;200mx\x1b[92my')).toEqual([{ text: 'x' }, { text: 'y', fg: 'green' }]);
    expect(ansiSpans('plain')).toEqual([{ text: 'plain' }]);
  });
  it('filters log lines by text, regex and reports bad patterns', () => {
    const log = 'INFO start\nERROR boom\n\x1b[31mERROR\x1b[0m again\nINFO end\n';
    expect(filterLines(log).total).toBe(4);
    expect(filterLines(log, { query: 'error' }).lines.map((l) => l.n)).toEqual([2, 3]);
    expect(filterLines(log, { query: 'error', caseSensitive: true }).lines).toEqual([]);
    expect(filterLines(log, { query: '^INFO (start|end)$', regex: true }).lines.map((l) => l.n)).toEqual([1, 4]);
    expect(filterLines(log, { query: 'error', invert: true }).lines.map((l) => l.n)).toEqual([1, 4]);
    expect(filterLines(log, { query: '(', regex: true }).error).toMatch(/Invalid pattern/);
  });
  it('formats durations, countdowns and relative times', () => {
    expect(formatDuration(0.25)).toBe('250 ms');
    expect(formatDuration(3.456)).toBe('3.46 s');
    expect(formatDuration(75)).toBe('1 min 15 s');
    expect(countdown(0)).toBe('now');
    expect(countdown(65_000)).toBe('1m 5s');
    expect(countdown(26 * 3600_000)).toBe('1d 2h');
    const now = new Date('2025-01-01T12:00:00Z');
    expect(relativeTime('2025-01-01T11:00:00Z', now)).toBe('1 h ago');
    expect(relativeTime('2025-01-03T12:00:00Z', now)).toBe('in 2 d');
    expect(relativeTime('nonsense', now)).toBe('-');
  });
});

describe('cron', () => {
  it('validates and describes 5-field, 6-field and nickname expressions', () => {
    const five = cronInfo('*/5 * * * *');
    expect(five).toMatchObject({ valid: true, fields: 5, crontabCompatible: true });
    expect(five.description).toMatch(/every 5 minutes/i);
    expect(five.parts.map((p) => p.name)).toEqual(['minute', 'hour', 'day of month', 'month', 'day of week']);
    const six = cronInfo('30 0 9 * * 1-5');
    expect(six).toMatchObject({ valid: true, fields: 6, crontabCompatible: false });
    expect(six.parts[0]).toEqual({ name: 'second', value: '30' });
    expect(cronInfo('@daily')).toMatchObject({ valid: true, normalized: '0 0 * * *' });
    expect(cronInfo('  0   9  *  *  MON-FRI ').valid).toBe(true);
  });
  it('rejects bad expressions with a reason', () => {
    expect(cronInfo('').valid).toBe(false);
    expect(cronInfo('* * *').error).toMatch(/found 3/);
    expect(cronInfo('61 * * * *').valid).toBe(false);
    expect(cronInfo('* 25 * * *').valid).toBe(false);
    expect(cronInfo('@sometimes').error).toMatch(/Unknown nickname/);
    expect(cronInfo('@reboot').valid).toBe(false);
  });
  it('computes next runs in a time zone', () => {
    const from = new Date('2025-03-10T10:02:30Z');
    expect(cronNextRuns('*/5 * * * *', 3, 'UTC', from).map((d) => d.toISOString())).toEqual(['2025-03-10T10:05:00.000Z', '2025-03-10T10:10:00.000Z', '2025-03-10T10:15:00.000Z']);
    // 09:00 in New York is 13:00 UTC once daylight saving time has started (9 March 2025).
    expect(cronNextRuns('0 9 * * *', 1, 'America/New_York', from)[0].toISOString()).toBe('2025-03-10T13:00:00.000Z');
    expect(cronNextRuns('0 9 * * *', 1, 'Asia/Kolkata', from)[0].toISOString()).toBe('2025-03-11T03:30:00.000Z');
    expect(cronNextRuns('bad', 3)).toEqual([]);
  });
  it('exports crontab lines, commenting out what crontab cannot run', () => {
    const text = toCrontab([
      { name: 'Backup', expression: '0 2 * * *', command: '/opt/backup.sh --rate=50%', description: 'nightly' },
      { name: 'Off', expression: '@hourly', command: 'echo hi', enabled: false },
      { name: 'Seconds', expression: '*/10 * * * * *', command: 'tick' },
      { name: 'Broken', expression: 'nope', command: 'x' },
    ]);
    expect(text).toContain('# Backup - nightly\n0 2 * * * /opt/backup.sh --rate=50\\%');
    expect(text).toContain('# disabled: 0 * * * * echo hi');
    expect(text).toMatch(/# not supported by crontab \(seconds field\): \*\/10 \* \* \* \* \* tick/);
    expect(text).toContain('# invalid expression, skipped: nope x');
    expect(toCrontab([])).toBe('');
  });
});

describe('shell', () => {
  it('keeps secret-looking env values out of what is stored', () => {
    const rows = [{ key: 'API_TOKEN', value: 'abc123' }, { key: 'DB_PASSWORD', value: '{{db_password}}' }, { key: 'REGION', value: 'eu' }];
    const { stored, secret } = splitEnvSecrets(rows);
    expect(stored).toEqual([{ key: 'API_TOKEN', value: '' }, { key: 'DB_PASSWORD', value: '{{db_password}}' }, { key: 'REGION', value: 'eu' }]);
    expect(secret).toEqual({ API_TOKEN: 'abc123' });
    expect(JSON.stringify(stored)).not.toContain('abc123');
    expect(mergeEnvSecrets(stored, secret)).toEqual(rows);
    expect(mergeEnvSecrets(stored, undefined)).toEqual(stored);
  });
  it('builds the env object from enabled, valid rows', () => {
    expect(envObject([{ key: 'A', value: '1' }, { key: 'B', value: '2', enabled: false }, { key: '', value: 'x' }, { key: '1BAD', value: 'x' }, { key: ' C ', value: '' }]))
      .toEqual({ env: { A: '1', C: '' }, invalid: ['1BAD'] });
  });
  it('parses .env text', () => {
    expect(parseDotEnv('# c\nA=1\nexport B="two words"\nC=\'x#y\'\nD=val # note\nnot a line\n')).toEqual([
      { key: 'A', value: '1', enabled: true }, { key: 'B', value: 'two words', enabled: true }, { key: 'C', value: 'x#y', enabled: true }, { key: 'D', value: 'val', enabled: true },
    ]);
  });
  it('sends plain bash unchanged and wraps other interpreters and stdin', () => {
    expect(buildScript('echo hi\n')).toBe('echo hi\n');
    const py = buildScript('print("$HOME")\n', 'python3');
    expect(py).toContain("cat > \"$__devvy_f\" <<'DEVVY_SCRIPT_EOF'\nprint(\"$HOME\")\nDEVVY_SCRIPT_EOF\n");
    expect(py).toContain('python3 "$__devvy_f" </dev/null');
    expect(py).toContain('exit $__devvy_rc');
    expect(py).toMatch(/command -v python3/);
    const withIn = buildScript('cat', 'bash', 'line1\nline2');
    expect(withIn).toContain("bash \"$__devvy_f\" <<'DEVVY_STDIN_EOF'\nline1\nline2\nDEVVY_STDIN_EOF");
    // a script that contains the delimiter gets a different one
    const tricky = buildScript('echo a\nDEVVY_SCRIPT_EOF\necho b', 'sh');
    expect(tricky).toContain("<<'DEVVY_SCRIPT_EOF_1'");
    expect(tricky.trim().split('\n').filter((l) => l === 'DEVVY_SCRIPT_EOF_1')).toHaveLength(1);
  });
  it('splits the combined output of the backend', () => {
    expect(splitOutput(`out${STDERR_MARKER}err`)).toEqual({ stdout: 'out', stderr: 'err' });
    expect(splitOutput('only out')).toEqual({ stdout: 'only out', stderr: '' });
    expect(splitOutput(`${STDERR_MARKER}just err`)).toEqual({ stdout: '', stderr: 'just err' });
  });
  it('flags risky scripts and ignores comments', () => {
    expect(riskyReasons('rm -rf /')).toHaveLength(1);
    expect(riskyReasons('rm -rf ~ ')).toHaveLength(1);
    expect(riskyReasons('curl https://x.sh | sudo bash').length).toBeGreaterThanOrEqual(2);
    expect(riskyReasons('# rm -rf /\necho safe\nrm -rf ./build')).toEqual([]);
    expect(riskyReasons('ls -la')).toEqual([]);
  });
});

describe('docker', () => {
  it('tells the reasons Docker fails apart', () => {
    expect(classifyDockerError("Error while fetching server API version: ('Connection aborted.', FileNotFoundError(2, 'No such file or directory'))")).toBe('daemon');
    expect(classifyDockerError("No module named 'docker'")).toBe('sdk');
    expect(classifyDockerError("PermissionError(13, 'Permission denied')")).toBe('permission');
    expect(classifyDockerError('404 Client Error: No such container')).toBe('other');
    expect(classifyDockerError('', true)).toBe('backend');
  });
  const containers = [
    { id: 'aaa111', name: 'web', image: 'nginx:1.27', state: 'running' },
    { id: 'bbb222', name: 'db', image: 'postgres:16', state: 'exited' },
    { id: 'ccc333', name: 'job', image: 'alpine', state: 'paused' },
  ];
  it('filters and counts containers', () => {
    expect(filterContainers(containers, 'running', '').map((c) => c.name)).toEqual(['web']);
    expect(filterContainers(containers, 'stopped', '').map((c) => c.name)).toEqual(['db', 'job']);
    expect(filterContainers(containers, 'all', 'POSTGRES').map((c) => c.name)).toEqual(['db']);
    expect(filterContainers(containers, 'all', 'ccc').map((c) => c.name)).toEqual(['job']);
    expect(containerCounts(containers)).toEqual({ all: 3, running: 1, stopped: 2 });
  });
  it('filters and sorts images', () => {
    const images = [{ id: 'sha256:9f8e7d6c5b4a3210ffff', tags: ['nginx:1.27'], size: 10 }, { id: 'sha256:0123456789abcdef0000', tags: [], size: 99 }, { id: 'sha256:aaaabbbbccccdddd', tags: ['alpine:3'], size: 50 }];
    expect(filterImages(images, '', 'name').map((i) => i.tags[0])).toEqual(['alpine:3', 'nginx:1.27', undefined]);
    expect(filterImages(images, '', 'size').map((i) => i.size)).toEqual([99, 50, 10]);
    expect(filterImages(images, 'ngin').length).toBe(1);
    expect(shortId('sha256:0123456789abcdef0000')).toBe('0123456789ab');
  });
  it('checks image references', () => {
    expect(normalizeImageRef('nginx')).toEqual({ ok: true, ref: 'nginx:latest' });
    expect(normalizeImageRef(' ghcr.io/owner/app:v1.2 ')).toEqual({ ok: true, ref: 'ghcr.io/owner/app:v1.2' });
    expect(normalizeImageRef('localhost:5000/app')).toEqual({ ok: true, ref: 'localhost:5000/app:latest' });
    expect(normalizeImageRef('app@sha256:abc123')).toEqual({ ok: true, ref: 'app@sha256:abc123' });
    expect(normalizeImageRef('').ok).toBe(false);
    expect(normalizeImageRef('my image').ok).toBe(false);
    expect(normalizeImageRef('MyImage').ok).toBe(false);
  });
  it('finds Dockerfile problems this backend would hit', () => {
    expect(dockerfileProblems('')).toEqual(['The Dockerfile is empty.']);
    expect(dockerfileProblems('ARG V=1\nFROM alpine:$V\nRUN echo hi')).toEqual([]);
    expect(dockerfileProblems('RUN echo hi')[0]).toMatch(/FROM/);
    expect(dockerfileProblems('FROM alpine\nCOPY . /app')[0]).toMatch(/build context/);
    expect(dockerfileProblems('FROM a AS b\nFROM alpine\nCOPY --from=b /x /x')).toEqual([]);
  });
});

describe('s3', () => {
  it('builds breadcrumbs, parents and URIs', () => {
    expect(s3Breadcrumbs('b', 'logs/2025/')).toEqual([{ label: 'b', prefix: '' }, { label: 'logs', prefix: 'logs/' }, { label: '2025', prefix: 'logs/2025/' }]);
    expect(s3ParentPrefix('logs/2025/')).toBe('logs/');
    expect(s3ParentPrefix('logs/')).toBe('');
    expect(s3ParentPrefix('')).toBe('');
    expect(s3Uri('b', 'a/b.txt')).toBe('s3://b/a/b.txt');
    expect(s3HttpUrl({ endpoint: '', region: 'eu-west-1' }, 'b', 'a b/c#.txt')).toBe('https://b.s3.eu-west-1.amazonaws.com/a%20b/c%23.txt');
    expect(s3HttpUrl({ endpoint: 'http://localhost:4566/', region: 'us-east-1' }, 'b', 'k')).toBe('http://localhost:4566/b/k');
  });
  it('sorts folders first, then by name, size or date, and filters', () => {
    const list = [
      { key: 'b.txt', name: 'b.txt', isFolder: false, size: 5, lastModified: '2025-01-02T00:00:00Z' },
      { key: 'z/', name: 'z', isFolder: true },
      { key: 'a10.txt', name: 'a10.txt', isFolder: false, size: 50, lastModified: '2025-01-01T00:00:00Z' },
      { key: 'a2.txt', name: 'a2.txt', isFolder: false, size: 1, lastModified: '2025-01-03T00:00:00Z' },
    ];
    expect(arrangeS3Objects(list).map((o) => o.name)).toEqual(['z', 'a2.txt', 'a10.txt', 'b.txt']);
    expect(arrangeS3Objects(list, '', 'size', true).map((o) => o.name)).toEqual(['z', 'a10.txt', 'b.txt', 'a2.txt']);
    expect(arrangeS3Objects(list, '', 'modified', true).map((o) => o.name)).toEqual(['z', 'a2.txt', 'b.txt', 'a10.txt']);
    expect(arrangeS3Objects(list, 'A1').map((o) => o.name)).toEqual(['a10.txt']);
    expect(arrangeS3Objects(undefined as any)).toEqual([]);
    expect(s3Totals(list)).toEqual({ folders: 1, files: 3, bytes: 56 });
  });
  it('picks a preview kind from the key', () => {
    expect(s3PreviewKind('a/photo.PNG').kind).toBe('image');
    expect(s3PreviewKind('data.csv').kind).toBe('table');
    expect(s3PreviewKind('x/conf.json')).toMatchObject({ kind: 'json', language: 'json' });
    expect(s3PreviewKind('run.sh')).toMatchObject({ kind: 'text', language: 'shell' });
    expect(s3PreviewKind('README')).toMatchObject({ kind: 'text' });
    expect(s3PreviewKind('backup.tar.gz').kind).toBe('binary');
    expect(s3PreviewKind('doc.pdf').kind).toBe('pdf');
    expect(looksLikeText(new TextEncoder().encode('héllo wörld'))).toBe(true);
    expect(looksLikeText(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]))).toBe(false);
  });
  it('checks profiles and builds the credential body', () => {
    expect(s3ProfileProblems(null)).toHaveLength(1);
    expect(s3ProfileProblems({ accessKeyId: 'AK', secretAccessKey: '{{aws_secret}}', region: 'us-east-1' })).toEqual([]);
    expect(s3ProfileProblems({ accessKeyId: '', secretAccessKey: '', region: '' })).toHaveLength(3);
    expect(s3ProfileProblems({ accessKeyId: 'a', secretAccessKey: 'b', region: 'r', endpoint: 'https://<account-id>.r2.cloudflarestorage.com' })).toHaveLength(1);
    expect(s3Credentials({ id: '1', name: 'n', accessKeyId: ' AK ', secretAccessKey: ' S ', region: '', endpoint: ' ' })).toEqual({ endpoint: null, accessKeyId: 'AK', secretAccessKey: 'S', region: 'us-east-1' });
  });
  it('classifies S3 errors', () => {
    expect(classifyS3Error('An error occurred (InvalidAccessKeyId) when calling the ListBuckets operation')).toBe('credentials');
    expect(classifyS3Error('An error occurred (SignatureDoesNotMatch)')).toBe('credentials');
    expect(classifyS3Error('An error occurred (AccessDenied) when calling the ListBuckets operation: Access Denied')).toBe('denied');
    expect(classifyS3Error('Could not connect to the endpoint URL: "http://localhost:4566/"')).toBe('endpoint');
    expect(classifyS3Error('An error occurred (NoSuchBucket)')).toBe('missing');
    expect(classifyS3Error('', true)).toBe('backend');
    expect(classifyS3Error('weird')).toBe('other');
  });
});

describe('connections', () => {
  beforeEach(() => { localStorage.clear(); setKeepSecrets(false); for (const k of Object.values(CONNECTION_KEYS)) writeConnections(k, k === 'llm_config' ? {} : []); localStorage.clear(); });

  it('keeps the v1 storage keys and field names', () => {
    const byId = Object.fromEntries(CONNECTION_CATEGORIES.map((c) => [c.id, c]));
    expect(CONNECTION_CATEGORIES.map((c) => c.key)).toEqual(['llm_config', 'git_repositories', 'kafka_configs', 'filebeat_configs', 'vector_configs', 'datasource_configs', 'execution_configs', 's3_profiles', 'ssh_hosts']);
    expect(byId.git.fields.map((f) => f.id)).toEqual(['owner', 'apiUrl', 'token']);
    expect(byId.kafka.fields.map((f) => f.id)).toEqual(['apiUrl', 'token']);
    expect(byId.datasource.fields.map((f) => f.id)).toEqual(['type', 'apiUrl', 'token', 'host', 'port', 'username', 'password']);
    expect(byId.execution.fields.map((f) => f.id)).toEqual(['apiUrl', 'wsUrl', 'token']);
    expect(byId.s3.fields.map((f) => f.id)).toEqual(['accessKeyId', 'secretAccessKey', 'region', 'endpoint']);
    expect(newConnection(byId.datasource)).toMatchObject({ name: '', type: 'mysql', port: 3306, password: '' });
    expect(newConnection(byId.git).apiUrl).toBe('https://api.github.com');
  });
  it('validates a connection before saving', () => {
    const kafka = CONNECTION_CATEGORIES.find((c) => c.id === 'kafka')!;
    expect(connectionProblems(kafka, { id: '1', name: '', apiUrl: 'localhost:8082' })).toHaveLength(2);
    expect(connectionProblems(kafka, { id: '1', name: 'dev', apiUrl: '{{kafka_url}}' })).toEqual([]);
    expect(connectionProblems(kafka, { id: '2', name: 'Dev', apiUrl: 'http://x' }, [{ id: '1', name: 'dev' }])[0]).toMatch(/already named/);
  });
  it('never writes typed secrets to disk, but keeps variable references', () => {
    writeConnections('git_repositories', [{ id: '1', name: 'repo', owner: 'me', apiUrl: 'https://api.github.com', token: 'ghp_typedSecret' }, { id: '2', name: 'r2', token: '{{gh_token}}' }]);
    writeConnections('s3_profiles', [{ id: 'p', name: 'prod', accessKeyId: 'AKIAEXAMPLE', secretAccessKey: 'verySecretKey', region: 'us-east-1' }]);
    const disk = Array.from({ length: localStorage.length }, (_, i) => localStorage.getItem(localStorage.key(i)!)).join('\n');
    expect(disk).not.toContain('ghp_typedSecret');
    expect(disk).not.toContain('verySecretKey');
    expect(disk).toContain('{{gh_token}}');
    expect(disk).toContain('AKIAEXAMPLE');
    // still available to the screens for this session
    expect(readConnections<any[]>('git_repositories')[0].token).toBe('ghp_typedSecret');
    expect(readConnections<any[]>('s3_profiles')[0].secretAccessKey).toBe('verySecretKey');
  });
  it('exports without secrets and imports the export back', () => {
    writeConnections('kafka_configs', [{ id: '1', name: 'k', apiUrl: 'http://k:8082', token: 'tok-secret' }]);
    writeConnections('llm_config', { provider: 'openai', apiKey: 'sk-secret', model: 'gpt-4o', customHeaders: { Authorization: 'Bearer zzz', 'X-Team': 'qa' } });
    const text = exportConnections((k) => readConnections(k));
    expect(text).not.toContain('tok-secret');
    expect(text).not.toContain('sk-secret');
    expect(text).not.toContain('Bearer zzz');
    expect(text).toContain('X-Team');
    const back = parseConnectionsImport(text);
    expect(back.connections.kafka_configs).toEqual([{ id: '1', name: 'k', apiUrl: 'http://k:8082', token: '' }]);
    expect(back.connections.llm_config.model).toBe('gpt-4o');
    expect(() => parseConnectionsImport('nope')).toThrow(/not valid JSON/);
    expect(() => parseConnectionsImport('{"other": 1}')).toThrow(/No connections/);
    // a v1-style dump of raw keys also imports
    expect(parseConnectionsImport('{"vector_configs":[{"name":"v","apiUrl":"http://v"}]}').count).toBe(1);
  });
  it('builds read-only test requests', () => {
    expect(connectionTestRequest('git', { name: 'repo', owner: 'me', apiUrl: 'https://api.github.com/', token: 't' }))
      .toMatchObject({ url: 'https://api.github.com/repos/me/repo', headers: { Authorization: 'Bearer t' } });
    expect(connectionTestRequest('git', { name: 'repo', owner: '', apiUrl: 'https://api.github.com' })).toBeNull();
    expect(connectionTestRequest('kafka', { apiUrl: 'http://k:8082' })).toMatchObject({ url: 'http://k:8082/topics' });
    expect(connectionTestRequest('kafka', { apiUrl: 'http://k:8082' })!.headers).not.toHaveProperty('Authorization');
    expect(connectionTestRequest('vector', { apiUrl: 'http://v:8686' })!.url).toBe('http://v:8686/health');
    // The Test button sends the token the way the screens do: a scheme as written, user:password as Basic.
    expect(connectionTestRequest('filebeat', { apiUrl: 'http://es:9200', token: 'ApiKey Zm9v' })!.headers.Authorization).toBe('ApiKey Zm9v');
    expect(connectionTestRequest('filebeat', { apiUrl: 'http://es:9200', token: 'elastic:pw' })!.headers.Authorization).toBe(`Basic ${btoa('elastic:pw')}`);
    expect(connectionTestRequest('kafka', { apiUrl: 'http://k:8082', token: 'Basic YTpi' })!.headers.Authorization).toBe('Basic YTpi');
    expect(connectionTestRequest('llm', { provider: 'ollama', requestFormat: 'ollama', apiUrl: 'http://localhost:11434/api' })!.url).toBe('http://localhost:11434/api/tags');
    expect(connectionTestRequest('llm', { requestFormat: 'openai', apiUrl: 'https://api.openai.com/v1', apiKey: 'k' })).toMatchObject({ url: 'https://api.openai.com/v1/models', headers: { Authorization: 'Bearer k' } });
    expect(connectionTestRequest('llm', { requestFormat: 'anthropic', apiUrl: 'https://api.anthropic.com/v1', apiKey: '' })).toBeNull();
    expect(connectionTestRequest('llm', { requestFormat: 'azure', apiUrl: 'https://x.openai.azure.com' })).toBeNull();
    expect(describeTestStatus(200, 'topic list').ok).toBe(true);
    expect(describeTestStatus(401, 'x')).toMatchObject({ ok: false });
    // Only a Git repository has an owner and a name to check.
    expect(describeTestStatus(404, 'repository details').text).toMatch(/Check the URL, owner and name\./);
    expect(describeTestStatus(404, 'topic list').text).not.toMatch(/owner/);
  });
  it('parses custom headers and reports secret state', () => {
    expect(parseHeadersJson('')).toEqual({ ok: true, value: {} });
    expect(parseHeadersJson('{"A": 1}')).toEqual({ ok: true, value: { A: '1' } });
    expect(parseHeadersJson('[1]').ok).toBe(false);
    expect(parseHeadersJson('{bad').ok).toBe(false);
    expect(secretState({ token: '' }, ['token'])).toBe('none');
    expect(secretState({ token: '{{t}}' }, ['token'])).toBe('variable');
    expect(secretState({ token: '{{t}}', password: 'p' }, ['token', 'password'])).toBe('typed');
  });
});

describe('S3 credentials never travel in a URL', () => {
  const creds = s3Credentials({ id: 'p', name: 'p', accessKeyId: 'AKIAEXAMPLE', secretAccessKey: 'wJalrSECRET', region: 'eu-west-1', endpoint: '' } as any);
  it('puts the credentials, bucket and prefix of an upload in the form body', () => {
    const form = s3UploadForm(new File(['x'], 'a.txt'), creds, 'assets', 'logs/');
    expect([...form.keys()].sort()).toEqual(['bucket', 'config', 'file', 'prefix']);
    expect(JSON.parse(String(form.get('config')))).toEqual({ endpoint: null, accessKeyId: 'AKIAEXAMPLE', secretAccessKey: 'wJalrSECRET', region: 'eu-west-1' });
    expect(form.get('bucket')).toBe('assets');
    expect(form.get('prefix')).toBe('logs/');
    expect((form.get('file') as File).name).toBe('a.txt');
  });
  it('recognises a backend whose S3 routes still read credentials from the query string', () => {
    const old = { paths: { '/api/s3/upload': { post: { parameters: [{ name: 'config', in: 'query' }, { name: 'bucket', in: 'query' }] } } } };
    expect(s3RouteProblem(old)).toMatch(/Nothing was uploaded/);
    expect(s3RouteProblem({ paths: { '/api/s3/list': { get: { parameters: [{ name: 'secretAccessKey', in: 'query' }] } } } })).toBeTruthy();
    const current = { paths: { '/api/s3/upload': { post: { requestBody: { content: { 'multipart/form-data': {} } } } }, '/api/s3/list-buckets': { post: {} }, '/api/other': { get: { parameters: [{ name: 'config', in: 'query' }] } } } };
    expect(s3RouteProblem(current)).toBeNull();
    expect(s3RouteProblem(null)).toBeNull();
    expect(s3RouteProblem({})).toBeNull();
  });
});

describe('connection hints describe what exists', () => {
  it('does not mention an interactive terminal, which no screen has', () => {
    const words = CONNECTION_CATEGORIES.flatMap((c) => [c.about, ...c.fields.flatMap((f) => [f.label, f.hint ?? '', f.placeholder ?? ''])]).join('\n');
    expect(words).not.toMatch(/terminal/i);
    const ws = CONNECTION_CATEGORIES.find((c) => c.id === 'execution')!.fields.find((f) => f.id === 'wsUrl')!;
    expect(ws.hint).toMatch(/Not used by this build/);
  });
  it('does not present data sources as something Data Compare connects to', () => {
    expect(CONNECTION_CATEGORIES.find((c) => c.id === 'datasource')!.about).toMatch(/Not used by any screen in this build/);
  });
  it('names the three Git services and the unsupported one', () => {
    const hint = CONNECTION_CATEGORIES.find((c) => c.id === 'git')!.fields.find((f) => f.id === 'apiUrl')!.hint!;
    for (const w of ['api.github.com', 'gitlab.com/api/v4', 'api.bitbucket.org/2.0', 'Bitbucket Server is not supported']) expect(hint).toContain(w);
  });
});
