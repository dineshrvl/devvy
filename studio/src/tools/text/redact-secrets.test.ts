import { describe, expect, it } from 'vitest';
import { findEntry } from '~/core/registry';
import { runMode } from '~/core/runner';
import { entropy, looksRandom, redact, redactFile, Redactor, SECRET_RULES } from './_redact';
import { shownValue } from './_redactModesRun';

// Fake tokens are put together at run time, so this file holds no string a secret scanner would flag.
const j = (...p: string[]) => p.join('');
const FAKE = {
  jwt: j('eyJhbGciOiJIUzI1NiJ9', '.', 'eyJzdWIiOiJhZGEifQ', '.', 'c2lnbmF0dXJlLXNpZ25hdHVyZQ'),
  aws: 'AKIAIOSFODNN7EXAMPLE', // AWS's own documentation example
  awsSecret: j('wJalrXUtnFEMI/K7MDENG/', 'bPxRfiCYEXAMPLEKEY'),
  google: j('AIza', 'SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q'),
  github: j('ghp', '_', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'),
  githubPat: j('github', '_pat_', 'A'.repeat(22), '_', 'b'.repeat(59)),
  gitlab: j('glpat', '-', 'xYz12AbC34dEf56GhI78'),
  slack: j('xoxb', '-', '123456789012-1234567890123-AbCdEfGhIjKlMnOp'),
  slackHook: j('https://hooks.slack.com/services/', 'T00000000/B00000000/', 'XXXXXXXXXXXXXXXXXXXXXXXX'),
  stripe: j('sk', '_live_', '4eC39HqLyjWDarjtT1zdp7dc'),
  azureSecret: j('abc', '8Q~', 'aBcDeFgHiJkLmNoPqRsTuVwXyZ012345.-'),
  azureKey: j('AccountKey=', 'A'.repeat(43), 'b'.repeat(43), '=='),
  pem: j('-----BEGIN ', 'RSA PRIVATE KEY-----\nMIIEow', 'IBAAKCAQEA\nabc\n-----END RSA ', 'PRIVATE KEY-----'),
};

describe('secrets and tokens', () => {
  it('finds each kind of secret and labels it', () => {
    const text = [
      `token ${FAKE.jwt}`, `aws_access_key_id = ${FAKE.aws}`, `aws_secret_access_key = ${FAKE.awsSecret}`, `key=${FAKE.google}`,
      `gh ${FAKE.github}`, `pat ${FAKE.githubPat}`, `gl ${FAKE.gitlab}`, `slack ${FAKE.slack}`, `hook ${FAKE.slackHook}`,
      `stripe ${FAKE.stripe}`, `entra ${FAKE.azureSecret}`, `DefaultEndpointsProtocol=https;${FAKE.azureKey};EndpointSuffix=core.windows.net`,
      FAKE.pem, 'db=postgres://admin:s3cretPass@db.internal:5432/app', 'Authorization: Bearer abcdefghijklmnop1234', 'password: "hunter2!"',
    ].join('\n');
    const r = redact(text, { secrets: true });
    for (const tag of ['JWT', 'AWS_KEY', 'AWS_SECRET', 'GOOGLE_KEY', 'GITHUB_TOKEN', 'GITLAB_TOKEN', 'SLACK_TOKEN', 'SLACK_WEBHOOK', 'STRIPE_KEY', 'AZURE_SECRET', 'AZURE_KEY', 'PRIVATE_KEY', 'URL_PASSWORD', 'BEARER', 'PASSWORD']) {
      expect(r.byTag[tag], tag).toBeGreaterThan(0);
    }
    expect(r.byTag.GITHUB_TOKEN).toBe(2);
    for (const v of Object.values(FAKE)) expect(r.value).not.toContain(v.replace(/^AccountKey=/, ''));
    expect(r.value).not.toContain('hunter2');
    expect(r.value).not.toContain('s3cretPass');
    expect(r.value).toContain('postgres://admin:[URL_PASSWORD]@db.internal');
    expect(r.value).toContain('aws_access_key_id = [AWS_KEY]');
    expect(r.counts.secret).toBe(r.findings.length);
  });
  it('leaves ordinary text alone', () => {
    const plain = 'The deploy at 2026-03-04 finished in 42 s. Commit 9fceb02d0ae598e95dc970b74767f19372d61af8, request 550e8400-e29b-41d4-a716-446655440000.';
    expect(redact(plain, { secrets: true, entropy: true }).value).toBe(plain);
  });
  it('the random-looking rule finds unknown keys and only when asked', () => {
    const key = j('q7Lr9XvB2', 'mN4kP8sT1wZ6yC3dF5gH0');
    expect(looksRandom(key)).toBe(true);
    expect(looksRandom('getUserAccountSettingsHandler')).toBe(false);
    expect(looksRandom('9fceb02d0ae598e95dc970b74767f19372d61af8')).toBe(false);
    expect(entropy('aaaa')).toBe(0);
    expect(redact(`x-api: ${key}`, { secrets: true }).value).toContain(key);
    expect(redact(`x-api: ${key}`, { secrets: true, entropy: true }).value).toBe('x-api: [SECRET]');
  });
  it('every rule has a tag and a name', () => {
    for (const r of SECRET_RULES) { expect(r.tag).toMatch(/^[A-Z_]+$/); expect(r.name).toBeTruthy(); expect(r.re.flags).toContain('g'); }
  });
});

describe('national IDs, IBANs and cards in text', () => {
  it('hides IDs that pass their checks, and not look-alikes', () => {
    const r = redact('Aadhaar 2341 2341 2346, bad 2341 2341 2347; SSN 536-90-4399; NINO AB 12 34 56 C; CPF 390.533.447-05; NRIC S1234567D', { ids: 'all' });
    expect(r.value).toBe('Aadhaar [AADHAAR], bad 2341 2341 2347; SSN [SSN]; NINO [NINO]; CPF [CPF]; NRIC [NRIC]');
  });
  it('bare 9-digit numbers only when the country is chosen', () => {
    expect(redact('BSN 111222333', { ids: 'all' }).value).toBe('BSN 111222333');
    expect(redact('BSN 111222333', { ids: 'NL' }).value).toBe('BSN [BSN]');
    expect(redact('SIN 123 456 782', { ids: 'CA' }).value).toBe('SIN [SIN]');
  });
  it('IBANs must pass MOD 97', () => {
    expect(redact('pay DE89 3704 0044 0532 0130 00 not DE89 3704 0044 0532 0130 01', { ibans: true }).value).toBe('pay [IBAN] not DE89 3704 0044 0532 0130 01');
  });
});

describe('replacement styles', () => {
  it('keeps the last 4 (masked Aadhaar style) or first 6 and last 4 for cards', () => {
    expect(redact('Aadhaar 2341 2341 2346', { ids: 'IN', style: 'keep', keepLast: 4, maskChar: 'X' }).value).toBe('Aadhaar XXXX XXXX 2346');
    expect(redact('card 4111 1111 1111 1111', { cards: true, style: 'keep', keepFirst: 6, keepLast: 4, maskChar: '*' }).value).toBe('card 4111 11** **** 1111');
  });
  it('gives each distinct value the same numbered placeholder', () => {
    const r = redact('a@x.com wrote to b@y.org; A@X.com replied. Card 4111-1111-1111-1111 and 4111 1111 1111 1111.', { emails: true, cards: true, style: 'pseudonym' });
    expect(r.value).toBe('<EMAIL_1> wrote to <EMAIL_2>; <EMAIL_1> replied. Card <CARD_1> and <CARD_1>.');
  });
  it('keeps placeholders consistent across pieces of one run', () => {
    const red = new Redactor({ emails: true, style: 'pseudonym' });
    expect(red.run('from a@x.com\n')).toBe('from <EMAIL_1>\n');
    expect(red.run('to b@x.com, cc a@x.com\n')).toBe('to <EMAIL_2>, cc <EMAIL_1>\n');
    expect([...red.originals]).toEqual([['<EMAIL_1>', 'a@x.com'], ['<EMAIL_2>', 'b@x.com']]);
    expect(red.findings.map((f) => f.line)).toEqual([1, 2, 2]);
  });
  it('shows findings masked', () => {
    const f = redact(`k ${FAKE.aws}`, { secrets: true }).findings[0];
    expect(shownValue(f)).toBe('AKIA••••••••••••MPLE');
  });
});

describe('large files', () => {
  const line = (i: number) => `2026-03-04 10:00:${String(i % 60).padStart(2, '0')} user${i % 7}@example.com from 10.0.${i % 250}.1 token ${FAKE.jwt}\n`;
  it('gives the same result in slices as in one piece, even when a key block straddles a cut', async () => {
    let text = '';
    for (let i = 0; i < 400; i++) text += line(i) + (i === 200 ? `${FAKE.pem}\n` : '');
    const o = { emails: true, ips: true, secrets: true, style: 'pseudonym' as const };
    const whole = redact(text, o).value;
    for (const slice of [1000, 4096, 7777]) {
      const { parts, redactor } = await redactFile(new Blob([text]), o, { slice });
      expect(parts.join(''), `slice ${slice}`).toBe(whole);
      expect(redactor.byTag.PRIVATE_KEY).toBe(1);
      expect(redactor.findings.find((f) => f.tag === 'PRIVATE_KEY')!.line).toBe(202);
    }
  });
  it('keeps multi-byte characters whole across slices', async () => {
    const text = 'Zoë 🎉 ada@example.com\n'.repeat(500);
    const { parts } = await redactFile(new Blob([text]), { emails: true }, { slice: 333 });
    expect(parts.join('')).toBe('Zoë 🎉 [EMAIL]\n'.repeat(500));
  });
  it('works through a 50 MB log in slices, giving the page a turn between them', async () => {
    const block = Array.from({ length: 200 }, (_, i) => line(i)).join('');
    const reps = Math.ceil((50 * 1024 * 1024) / block.length);
    const blob = new Blob(Array.from({ length: reps }, () => block));
    expect(blob.size).toBeGreaterThanOrEqual(50 * 1024 * 1024);
    let turns = 0;
    const timer = setInterval(() => turns++, 0);
    const t0 = Date.now();
    const { parts, redactor } = await redactFile(blob, { emails: true, ips: true, secrets: true }, { onProgress: () => {} });
    clearInterval(timer);
    expect(redactor.counts.email).toBe(200 * reps);
    expect(parts.length).toBeGreaterThan(40);
    expect(turns).toBeGreaterThan(10);
    expect(Date.now() - t0).toBeLessThan(60_000);
  }, 90_000);
});

describe('the modes', () => {
  const run = async (slug: string, input: Record<string, string>, opt: Record<string, unknown> = {}, files: Record<string, File[]> = {}) => {
    const mode = findEntry(slug)!.tool.modes!.find((m) => m.id === slug)!;
    return runMode(mode, { input, opt, files }, [], {} as any, new AbortController().signal);
  };
  it('text-redactor redacts its sample with the defaults', async () => {
    const mode = findEntry('text-redactor')!.tool.modes!.find((m) => m.id === 'text-redactor')!;
    const sample = (mode.inputs![0] as { sample: string }).sample;
    const r = await run('text-redactor', { src: sample });
    const out = (r.output as any).parts[0].output.value as string;
    for (const s of ['ada.lovelace@example.com', 'AKIAIOSFODNN7EXAMPLE', 'hunter2', '4111 1111 1111 1111', 'DE89', '2341 2341 2346', '536-90-4399', 'AB 12 34 56 C', 'eyJhbGci']) expect(out).not.toContain(s);
  });
  it('text-redactor reads a file and lists placeholders when asked', async () => {
    const file = new File(['a@x.com and a@x.com and b@x.com\n'], 'app.log', { type: 'text/plain' });
    const r = await run('text-redactor', {}, { emails: true, style: 'pseudonym', showMap: true }, { file: [file] });
    const parts = (r.output as any).parts;
    expect(parts[0].output).toMatchObject({ kind: 'code', value: '<EMAIL_1> and <EMAIL_1> and <EMAIL_2>\n', filename: 'app-redacted.log' });
    expect(parts.find((p: any) => p.title === 'Placeholders').output.rows).toEqual([['<EMAIL_1>', 'a@x.com'], ['<EMAIL_2>', 'b@x.com']]);
  });
  it('secret-scanner lists findings with lines and masked values', async () => {
    const r = await run('secret-scanner', { src: `ok\naws_access_key_id = ${FAKE.aws}\n${FAKE.github}` });
    const table = (r.output as any).parts[0].output;
    expect(table.columns).toEqual(['Line', 'What', 'Value (masked)']);
    expect(table.rows).toEqual([[2, 'AWS access key ID', 'AKIA••••••••••••MPLE'], [3, 'GitHub token', expect.stringMatching(/^ghp_A•+Q7r8$/)]]);
  });
  it('both modes wait quietly with no input', async () => {
    for (const slug of ['text-redactor', 'secret-scanner']) {
      const r = await run(slug, {});
      expect(r.error).toBeUndefined();
      expect(r.output).toBeUndefined();
    }
  });
});
