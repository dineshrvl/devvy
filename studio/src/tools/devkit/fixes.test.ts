import { describe, expect, it } from 'vitest';
import browser from './browser';
import httpClient from './http-client';
import mock, { fillTemplate } from './mock';
import hashing, { compareChecksum, digest, expectedCandidates } from './hash';
import imageGen, { faviconMeta, MIN_SPRITES } from './image-gen';
import git, { githubApiBase, githubLinks, parseGithubUrl } from './git';
import requestCode from './request-code';
import { parseCurl, toAxios, toCsharp, toCurl, toFetch, toGo, toHttpie, toJava, toPhp, toPython } from './_http';
import { curlImportWarnings, stateFromCurl } from './_httpClient';
import { toBase64 } from './_random';

const modeOf = (tool: { modes?: any[] }, id: string) => tool.modes!.find((m) => m.id === id)!;
const ctx = (input: Record<string, string>, opt: Record<string, unknown>, files: Record<string, File[]> = {}) => ({ input, opt, files, api: {} as any, signal: new AbortController().signal });

describe('modes that use the backend when it is running say so', () => {
  it('flags HTML to PDF and the HTTP client', () => {
    expect(modeOf(browser, 'html-to-pdf').usesBackendWhenAvailable).toBe(true);
    expect(httpClient.usesBackendWhenAvailable).toBe(true);
  });
  it('flags every screen in developer/ and devkit/ whose code reaches the backend', () => {
    const sources = { ...import.meta.glob('./*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }), ...import.meta.glob('../developer/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) } as Record<string, string>;
    const tools = { ...import.meta.glob(['./*.{ts,tsx}', '!./*.test.*', '!./_*'], { eager: true }), ...import.meta.glob(['../developer/*.{ts,tsx}', '!../developer/*.test.*', '!../developer/_*'], { eager: true }) } as Record<string, { default?: any }>;
    const BACKEND = /htmlToPdf|hasPdfEngine|BACKEND_URL|ctx\.api\b|\bapi\.(json|blob|base|text)\b|platform\/api|\/api\/studio\//;
    /** The file's own text plus that of every helper it imports from its folder, followed to any depth. */
    const reach = (file: string, seen = new Set<string>()): string => {
      if (seen.has(file) || sources[file] === undefined) return '';
      seen.add(file);
      const dir = file.slice(0, file.lastIndexOf('/') + 1);
      const local = [...sources[file].matchAll(/(?:from|import\()\s*'\.\/([\w.-]+)'/g)].map((m) => [`${dir}${m[1]}.ts`, `${dir}${m[1]}.tsx`]).flat();
      return sources[file] + local.map((f) => reach(f, seen)).join('');
    };
    const screens = Object.keys(sources).filter((f) => !/\/_|\.test\.|\.d\.ts$/.test(f));
    expect(screens.length).toBeGreaterThan(30);
    const reaching: string[] = [];
    for (const file of screens) {
      if (!BACKEND.test(reach(file))) continue;
      reaching.push(file);
      const tool = tools[file].default;
      const modes: any[] = tool.modes ?? [];
      // A screen-level flag covers a custom view; otherwise the modes that are not backend modes must carry it.
      const flagged = tool.needsBackend || tool.usesBackendWhenAvailable || modes.some((m) => m.usesBackendWhenAvailable || m.runsOn === 'backend');
      expect(flagged, file).toBe(true);
    }
    expect(reaching.sort()).toEqual(['./browser.ts', './http-client.tsx', './mock-api.ts']);
  });
});

describe('mock-json placeholders', () => {
  it('keeps plain strings exactly as written, including words that are type names', async () => {
    const tpl = { name: 'name', date: 'date', url: 'url', text: 'text', color: 'color', kind: 'int(1,5)', mixed: 'Contact: @email', spaced: '  email  ' };
    for (const row of await fillTemplate(tpl, 3, 5)) expect(row).toEqual(tpl);
  });
  it('replaces only @placeholders', async () => {
    const [r] = await fillTemplate({ id: '@uuid', n: '@int(3,3)', who: '@name', at: '@date', handle: '@@ada', list: ['@word', 2] }, 1, 5) as any[];
    expect(r.id).toMatch(/^[0-9a-f-]{36}$/); expect(r.n).toBe(3); expect(r.who).not.toBe('@name'); expect(r.at).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(r.handle).toBe('@ada'); expect(r.list).toHaveLength(2);
  });
  it('keeps an unknown @word and reports it', async () => {
    const unknown = new Set<string>();
    expect(await fillTemplate({ a: '@nosuchtype', b: '@ada' }, 1, 5, { unknown })).toEqual([{ a: '@nosuchtype', b: '@ada' }]);
    expect([...unknown]).toEqual(['@nosuchtype', '@ada']);
  });
  it('has the old bare-name behaviour only behind an option that is off by default', async () => {
    const m = modeOf(mock, 'mock-json'), bare = m.options.find((o: any) => o.id === 'bare');
    expect(bare.default).toBe(false); expect(bare.label).toMatch(/bare type names/);
    const [on] = await fillTemplate({ id: 'uuid', keep: 'Hello world' }, 1, 5, { bareTypes: true }) as any[];
    expect(on.id).toMatch(/^[0-9a-f-]{36}$/); expect(on.keep).toBe('Hello world');
    const out = await m.run(ctx({ src: '{"type":"name","id":"@id","x":"@oops"}' }, { rows: 2, seed: 1, wrap: 'array' }));
    expect(JSON.parse(out.parts[0].output.value)).toEqual([{ type: 'name', id: 1, x: '@oops' }, { type: 'name', id: 2, x: '@oops' }]);
    expect(out.parts.map((p: any) => p.title)).toContain('Not replaced (1)');
    // The sample must produce data with the new syntax.
    const sample = await m.run(ctx({ src: m.inputs[0].sample }, { rows: 1, seed: 1, wrap: 'array' }));
    const row = JSON.parse(sample.parts[0].output.value)[0];
    expect(row.id).toMatch(/^[0-9a-f-]{36}$/); expect(row.source).toBe('import'); expect(row.type).toBe('user');
    expect(sample.parts.some((p: any) => /Not replaced/.test(p.title))).toBe(false);
  });
});

describe('file-hash comparison', () => {
  const bytes = new TextEncoder().encode('hello');
  const SHA256 = '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824';
  const b64 = toBase64(Uint8Array.from(SHA256.match(/.{2}/g)!, (x) => parseInt(x, 16)));
  const run = (format: string, expected: string, set = 'common') => modeOf(hashing, 'file-hash').run(ctx({}, { format, set, expected }, { file: [new File([bytes], 'hello.txt')] }));
  it('accepts hex or Base64 whatever the output format is', async () => {
    expect(await digest('SHA-256', bytes)).toBe(SHA256);
    for (const format of ['hex', 'HEX', 'base64']) {
      for (const expected of [SHA256, SHA256.toUpperCase(), `  ${SHA256}\n`, `${SHA256}  hello.txt`, `sha256:${SHA256}`, `SHA256 (hello.txt) = ${SHA256}`, b64, ` ${b64} `, `sha256-${b64}`, b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')]) {
        const out = await run(format, expected);
        expect(out.rows[0], `${format} / ${expected}`).toMatchObject({ label: 'Comparison', value: 'Match (SHA-256)' });
      }
    }
    const shown = (await run('base64', SHA256)).rows.find((r: any) => r.label === 'SHA-256').value;
    expect(shown).toBe(b64);
  });
  it('names the algorithm by length when nothing matches', async () => {
    const wrong = SHA256.replace(/^2/, '3');
    const miss = (await run('base64', wrong)).rows[0];
    expect(miss.value).toBe('No match');
    expect(miss.hint).toMatch(/256 bits \(hex\).*SHA-256.*differs from this file's SHA-256 or SHA3-256.*BLAKE3 was not calculated/);
    // SHA-224 is not in the common set.
    expect((await run('hex', 'a'.repeat(56))).rows[0].hint).toMatch(/224 bits.*SHA-224, which was not calculated.*"All"/);
    expect((await run('hex', 'abcdef0123')).rows[0].hint).toMatch(/not the length of any algorithm/);
    expect((await run('hex', 'not a checksum!')).rows[0].hint).toMatch(/not a checksum in hex or Base64/);
    expect(compareChecksum(SHA256, { 'SHA-256': SHA256, MD5: 'x' })).toMatchObject({ match: true, algo: 'SHA-256', as: 'hex' });
    expect(expectedCandidates(`0x${SHA256.toUpperCase()}`)[0]).toEqual({ hex: SHA256, as: 'hex' });
  });
  it('does not describe the old limitation in its help', () => {
    expect(JSON.stringify(modeOf(hashing, 'file-hash').help)).not.toMatch(/must be Base64 too/);
  });
});

describe('favicon theme colour and sprite hint', () => {
  it('writes the theme colour only when the background is filled', () => {
    const on = faviconMeta({ appName: 'Shop', useBg: true, bg: '#112233' });
    expect(JSON.parse(on.manifest)).toMatchObject({ name: 'Shop', theme_color: '#112233', background_color: '#112233' });
    expect(on.html).toContain('<meta name="theme-color" content="#112233">');
    const off = faviconMeta({ appName: 'Shop', useBg: false, bg: '#112233' });
    const m = JSON.parse(off.manifest);
    expect(m.theme_color).toBeUndefined(); expect(m.background_color).toBeUndefined(); expect(m.icons).toHaveLength(2);
    expect(off.html).not.toContain('theme-color'); expect(off.html).not.toContain('#112233');
    expect(JSON.stringify(modeOf(imageGen, 'favicon-generator').help)).not.toMatch(/even when/);
  });
  it('asks for as many sprite images as it accepts', () => {
    const m = modeOf(imageGen, 'sprite-sheet-generator');
    expect(MIN_SPRITES).toBe(1);
    expect(m.inputs[0].hint).toBe('One or more images');
    expect(JSON.stringify(m)).not.toMatch(/two or more/i);
  });
});

describe('github-url-parser hosts', () => {
  const links = (url: string) => Object.fromEntries(githubLinks(parseGithubUrl(url)).map((r) => [r.label, r.value]));
  it('keeps github.com links as they were', () => {
    expect(links('https://github.com/facebook/react/blob/main/packages/react/index.js#L10-L24')).toEqual({
      'Web page': 'https://github.com/facebook/react', 'Clone (HTTPS)': 'https://github.com/facebook/react.git', 'Clone (SSH)': 'git@github.com:facebook/react.git',
      'GitHub CLI': 'gh repo clone facebook/react', API: 'https://api.github.com/repos/facebook/react',
      'Raw file': 'https://raw.githubusercontent.com/facebook/react/main/packages/react/index.js', 'File page': 'https://github.com/facebook/react/blob/main/packages/react/index.js',
      'Contents API': 'https://api.github.com/repos/facebook/react/contents/packages/react/index.js?ref=main', 'Download ZIP': 'https://github.com/facebook/react/archive/main.zip' });
    expect(links('https://raw.githubusercontent.com/a/b/main/README.md')['Web page']).toBe('https://github.com/a/b');
  });
  it('uses the host of a GitHub Enterprise address in every link', () => {
    const l = links('https://github.example.com/team/app/blob/main/src/a.ts');
    expect(l).toEqual({ Host: 'github.example.com',
      'Web page': 'https://github.example.com/team/app', 'Clone (HTTPS)': 'https://github.example.com/team/app.git', 'Clone (SSH)': 'git@github.example.com:team/app.git',
      'GitHub CLI': 'gh repo clone github.example.com/team/app', API: 'https://github.example.com/api/v3/repos/team/app',
      'Raw file': 'https://github.example.com/team/app/raw/main/src/a.ts', 'File page': 'https://github.example.com/team/app/blob/main/src/a.ts',
      'Contents API': 'https://github.example.com/api/v3/repos/team/app/contents/src/a.ts?ref=main', 'Download ZIP': 'https://github.example.com/team/app/archive/main.zip' });
    expect(Object.values(l).join(' ')).not.toMatch(/github\.com|githubusercontent/);
    expect(links('git@git.corp.example:team/app.git')['Clone (HTTPS)']).toBe('https://git.corp.example/team/app.git');
    expect(parseGithubUrl('https://github.example.com/api/v3/repos/team/app/pulls')).toMatchObject({ host: 'github.example.com', owner: 'team', repo: 'app', kind: 'API address', extra: 'pulls' });
    expect(githubApiBase('acme.ghe.com')).toBe('https://api.acme.ghe.com');
    expect(parseGithubUrl('https://api.acme.ghe.com/repos/team/app')).toMatchObject({ host: 'acme.ghe.com', owner: 'team', repo: 'app' });
  });
  it('shows them in the tool and no longer documents the old limit', async () => {
    const m = modeOf(git, 'github-url-parser');
    const out = await m.run(ctx({}, { url: 'https://github.example.com/team/app/tree/dev/src' }));
    const get = (label: string) => out.rows.find((r: any) => r.label === label)?.value;
    expect(get('Clone (SSH)')).toBe('git@github.example.com:team/app.git');
    expect(get('Download ZIP')).toBe('https://github.example.com/team/app/archive/dev.zip');
    expect(JSON.stringify(m.help)).not.toMatch(/always point to github\.com/);
  });
});

describe('parseCurl options', () => {
  it('translates the common options', () => {
    const r = parseCurl(`curl --compressed -k -L -u ada:pw -b 'sid=1; x=2' -A 'UA/1' -e https://ref.example/ --max-time 12.5 -x http://proxy.local:3128 https://e.com/a`);
    expect(r).toEqual({ method: 'GET', url: 'https://e.com/a', compressed: true, insecure: true, followRedirects: true, auth: { user: 'ada', pass: 'pw' }, timeout: 12.5, proxy: 'http://proxy.local:3128',
      headers: [['Cookie', 'sid=1; x=2'], ['User-Agent', 'UA/1'], ['Referer', 'https://ref.example/']] });
    expect(r.warnings).toBeUndefined();
    expect(parseCurl('curl --insecure --location --user a:b --cookie c=1 --user-agent U --referer R --proxy p:1 --max-time=3 https://e.com')).toMatchObject({ insecure: true, followRedirects: true, auth: { user: 'a', pass: 'b' }, proxy: 'p:1', timeout: 3,
      headers: [['Cookie', 'c=1'], ['User-Agent', 'U'], ['Referer', 'R']] });
    const g = parseCurl(`curl -G --get https://e.com/s --data-urlencode 'q=a b&c' --data-urlencode '=x y' -d page=2`);
    expect(g).toMatchObject({ method: 'GET', url: 'https://e.com/s?q=a%20b%26c&x%20y&page=2' }); expect(g.body).toBeUndefined();
    expect(parseCurl(`curl https://e.com --data-urlencode 'q=a b'`)).toMatchObject({ method: 'POST', body: 'q=a%20b' });
    expect(parseCurl(`curl https://e.com/up -F 'f=@a.png;type=image/png' --form n=1`)).toMatchObject({ method: 'POST', form: [['f', '@a.png;type=image/png'], ['n', '1']] });
    expect(parseCurl('curl https://e.com/f --data-binary @dump.bin')).toMatchObject({ method: 'POST', bodyFile: 'dump.bin' });
    expect(parseCurl(`curl https://e.com/f --data-binary '{"a":1}'`)).toMatchObject({ method: 'POST', body: '{"a":1}' });
    expect(parseCurl('curl -T report.pdf https://e.com/f')).toMatchObject({ method: 'PUT', bodyFile: 'report.pdf' });
    expect(parseCurl('curl -r 0-99 https://e.com/f').headers).toEqual([['Range', 'bytes=0-99']]);
  });
  it('reads clusters of short options', () => {
    expect(parseCurl('curl -sSLk https://e.com')).toEqual({ method: 'GET', url: 'https://e.com', headers: [], followRedirects: true, insecure: true });
    expect(parseCurl('curl -sXPOST -Lm5 https://e.com -ume:pw')).toMatchObject({ method: 'POST', followRedirects: true, timeout: 5, auth: { user: 'me', pass: 'pw' } });
    expect(parseCurl('curl -kLu me:pw https://e.com')).toMatchObject({ insecure: true, followRedirects: true, auth: { user: 'me', pass: 'pw' } });
  });
  it('lists what it cannot translate and still imports the request', () => {
    const r = parseCurl(`curl https://e.com/a -H 'A: b' --cacert ca.pem --retry 3 -E client.pem --http2 --connect-timeout 5 --frobnicate -s -o out.txt -w '%{http_code}'`);
    expect(r).toMatchObject({ method: 'GET', url: 'https://e.com/a', headers: [['A', 'b']] });
    expect(r.skipped).toEqual(['--cacert', '--retry', '-E (--cert)', '--http2', '--connect-timeout', '--frobnicate']);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings![0]).toMatch(/^These curl options have no equivalent here and were left out: --cacert, --retry, -E \(--cert\), --http2, --connect-timeout, --frobnicate\.$/);
    // Values of skipped options are not mistaken for the URL.
    expect(parseCurl('curl --retry 3 --cacert ca.pem https://e.com').url).toBe('https://e.com');
    expect(parseCurl('curl -Z https://e.com').warnings![0]).toMatch(/^This curl option has no equivalent here and was left out: -Z \(--parallel\)\.$/);
  });
  it('warns about values curl would read from files and about extra URLs', () => {
    const c = parseCurl('curl -b cookies.txt https://e.com https://other.example');
    expect(c.headers).toEqual([]);
    expect(c.warnings!.join('\n')).toMatch(/-b cookies\.txt reads cookies from a file[\s\S]*Only the first URL is used\. Left out: https:\/\/other\.example\./);
    const d = parseCurl('curl https://e.com --data-urlencode name@file.txt -d a=1');
    expect(d.body).toBe('a=1'); expect(d.warnings![0]).toMatch(/--data-urlencode name@file\.txt reads its value from a file/);
    expect(parseCurl('curl -m soon https://e.com').warnings![0]).toMatch(/-m soon is not a number of seconds/);
  });
  it('carries the time limit and proxy into the generated code', () => {
    const r = parseCurl('curl -m 7 -x http://proxy.local:3128 --compressed https://e.com/a');
    expect(toCurl(r, { multiline: false })).toBe(`curl --compressed 'https://e.com/a' -m 7 -x 'http://proxy.local:3128'`);
    expect(parseCurl(toCurl(r))).toEqual(r);
    expect(toCurl(r, { long: true })).toContain('--max-time 7'); expect(toCurl(r, { long: true })).toContain(`--proxy 'http://proxy.local:3128'`);
    expect(toFetch(r)).toMatch(/proxy http:\/\/proxy\.local:3128[\s\S]*signal: AbortSignal\.timeout\(7000\)/);
    expect(toAxios(r)).toMatch(/timeout: 7000[\s\S]*proxy: \{ protocol: "http", host: "proxy\.local", port: 3128 \}/);
    expect(toPython(r)).toMatch(/proxies = \{'http': 'http:\/\/proxy\.local:3128', 'https': 'http:\/\/proxy\.local:3128'\}[\s\S]*proxies=proxies, timeout=7\)/);
    expect(toGo(r)).toMatch(/"net\/url"[\s\S]*"time"[\s\S]*url\.Parse\("http:\/\/proxy\.local:3128"\)[\s\S]*Timeout: 7 \* time\.Second[\s\S]*Proxy: http\.ProxyURL\(proxyURL\)/);
    expect(toJava(r)).toMatch(/import java\.time\.Duration;[\s\S]*\.proxy\(ProxySelector\.of\(new InetSocketAddress\("proxy\.local", 3128\)\)\)[\s\S]*\.timeout\(Duration\.ofMillis\(7000\)\)/);
    expect(toCsharp(r)).toMatch(/Proxy = new System\.Net\.WebProxy\("http:\/\/proxy\.local:3128"\)[\s\S]*client\.Timeout = TimeSpan\.FromSeconds\(7\);/);
    expect(toPhp(r)).toMatch(/CURLOPT_ENCODING => '',[\s\S]*CURLOPT_TIMEOUT => 7,[\s\S]*CURLOPT_PROXY => 'http:\/\/proxy\.local:3128',/);
    expect(toHttpie(r, { multiline: false })).toBe(`http --timeout=7 --proxy='http:http://proxy.local:3128' --proxy='https:http://proxy.local:3128' GET 'https://e.com/a'`);
    expect(toPython(parseCurl('curl https://e.com'))).toContain('timeout=30');
  });
  it('shows the warnings in the converter and the HTTP client', async () => {
    const m = modeOf(requestCode, 'curl-converter');
    const out = await m.run(ctx({ src: 'curl https://e.com --cacert ca.pem -x p:1' }, { style: 'async' }));
    expect(out.parts[0].title).toBe('Warnings (1)');
    expect(out.parts[0].output.rows[0].value).toMatch(/--cacert/);
    const parsed = out.parts.find((p: any) => p.title === 'Parsed').output.rows;
    expect(parsed).toContainEqual(expect.objectContaining({ label: 'Left out', value: '--cacert' }));
    expect(parsed).toContainEqual(expect.objectContaining({ label: 'Proxy', value: 'p:1' }));
    expect((await m.run(ctx({ src: 'curl -sS https://e.com' }, { style: 'async' }))).parts[0].title).toBe('fetch');
    expect(JSON.stringify(m.help)).not.toMatch(/ignored without a warning/);

    const r = parseCurl('curl https://e.com --cacert ca.pem -x p:1 -m 2.2');
    expect(stateFromCurl(r)).toMatchObject({ url: 'https://e.com/', timeout: 3 });
    expect(curlImportWarnings(r)).toEqual([expect.stringMatching(/--cacert/), expect.stringMatching(/proxy \(p:1\) was left out/)]);
    expect(curlImportWarnings(parseCurl('curl https://e.com'))).toEqual([]);
  });
});
