import { describe, expect, it } from 'vitest';
import { convertConfig, detectConfig, parseConfig, parseEnv, parseIni, parseProperties, stringifyConfig, stringifyEnv, stringifyIni, stringifyProperties } from './_config';
import jsonConvert from './json-convert';
import { withDefaults } from '~/core/runner';
import type { Output } from '~/core/types';

describe('config formats', () => {
  it('reads INI sections, nested sections, lists, comments and quotes', () => {
    const ini = '; top\nname = demo\n[server]\nport = 8080\nhost = "0.0.0.0" ; inline\nzip = 007\n[server.tls]\non = true\n[db]\nhosts[] = a\nhosts[] = b\n[server]\nextra = 1';
    expect(parseIni(ini)).toEqual({ name: 'demo', server: { port: 8080, host: '0.0.0.0', zip: '007', tls: { on: true }, extra: 1 }, db: { hosts: ['a', 'b'] } });
    expect(parseIni('a = 1', { typed: false })).toEqual({ a: '1' });
    expect(() => parseIni('[x]\nnot a pair')).toThrow(/INI line 2/);
  });
  it('writes INI that reads back', () => {
    const data = { name: 'demo', server: { port: 8080, tls: { on: true } }, list: ['a', 'b'], note: 'a ; b' };
    const ini = stringifyIni(data);
    expect(ini).toContain('[server]\nport = 8080');
    expect(ini).toContain('[server.tls]');
    expect(parseIni(ini)).toEqual(data);
  });
  it('reads .env with export, quotes, escapes, multi-line values and comments', () => {
    const env = '# c\nexport API_URL=https://x.test/v1 # comment\nNAME="Sam \\"S\\" Smith"\nRAW=\'a $b\'\nMULTI="line1\nline2"\nESC="a\\nb"\nEMPTY=\nPORT=8080';
    expect(parseEnv(env)).toEqual({ API_URL: 'https://x.test/v1', NAME: 'Sam "S" Smith', RAW: 'a $b', MULTI: 'line1\nline2', ESC: 'a\nb', EMPTY: '', PORT: '8080' });
    expect(parseEnv('PORT=8080', { typed: true })).toEqual({ PORT: 8080 });
    expect(() => parseEnv('X="open')).toThrow(/no closing/);
  });
  it('writes .env with upper-case joined names and quoting', () => {
    expect(stringifyEnv({ database: { host: 'db', password: 'p w$' }, apiKey: 'k', debug: true })).toBe('DATABASE_HOST=db\nDATABASE_PASSWORD="p w\\$"\nAPI_KEY=k\nDEBUG=true');
  });
  it('reads and writes .properties', () => {
    const p = '# c\n! c\nserver.port=8080\nserver.name : My\\ App\nkey\\=x = v\nlong = one \\\n    two\nunicode=caf\\u00e9\nlist[0]=a';
    expect(parseProperties(p)).toEqual({ 'server.port': '8080', 'server.name': 'My App', 'key=x': 'v', long: 'one two', unicode: 'café', 'list[0]': 'a' });
    expect(parseProperties('server.port=8080\nserver.ssl.on=true', { nest: true, typed: true })).toEqual({ server: { port: 8080, ssl: { on: true } } });
    expect(stringifyProperties({ server: { port: 8080, hosts: ['a', 'b'] }, 'a b': 'café\n' })).toBe('server.port=8080\nserver.hosts[0]=a\nserver.hosts[1]=b\na\\ b=caf\\u00e9\\n');
  });
  it('detects the format from the text or the file name', () => {
    expect(detectConfig('{"a":1}')).toBe('json');
    expect(detectConfig('[server]\nport = 8080\nname = "x"')).toBe('toml');
    expect(detectConfig('[server]\nport = 8080\nname = x')).toBe('ini');
    expect(detectConfig('API_KEY=abc\nexport DEBUG=1')).toBe('env');
    expect(detectConfig('server.port=8080\nspring.app.name=x')).toBe('properties');
    expect(detectConfig('a:\n  b: 1')).toBe('yaml');
    expect(detectConfig('x', 'Cargo.toml')).toBe('toml');
    expect(detectConfig('x', '.env.local')).toBe('env');
  });
  it('converts TOML to JSON and YAML, and JSON to TOML, dropping nulls with a note', async () => {
    const toml = '[project]\nname = "demo"\ndependencies = ["a", "b"]\n[tool.ruff]\nline-length = 100';
    const json = await convertConfig(toml, { to: 'json' });
    expect(JSON.parse(json.value)).toEqual({ project: { name: 'demo', dependencies: ['a', 'b'] }, tool: { ruff: { 'line-length': 100 } } });
    expect(json.from).toBe('toml');
    expect((await convertConfig(toml, { to: 'yaml' })).value).toContain('line-length: 100');
    const back = await convertConfig('{"a": 1, "b": null, "t": {"x": "y"}}', { to: 'toml' });
    expect(back.value).toContain('a = 1');
    expect(back.value).toContain('[t]');
    expect(back.notes.join(' ')).toMatch(/left out: b/);
    await expect(stringifyConfig([1, 2], 'toml')).rejects.toThrow(/table/);
    await expect(parseConfig('a = ', 'toml')).rejects.toThrow(/not valid TOML/);
  });
  it('round-trips a TOML date as text in JSON', async () => {
    const r = await convertConfig('when = 2024-12-03T18:14:01Z', { from: 'toml', to: 'json' });
    expect(JSON.parse(r.value).when).toMatch(/^2024-12-03T18:14:01/);
  });
  it('the mode converts its sample', async () => {
    const mode = jsonConvert.modes!.find((m) => m.id === 'config-convert')!;
    const src = (mode.inputs![0] as { sample: string }).sample;
    const out = await mode.run({ input: { src }, opt: withDefaults(mode), files: {}, api: {} as any, signal: new AbortController().signal }) as Output;
    const code = out.kind === 'multi' ? out.parts[0].output : out;
    expect(code.kind).toBe('code');
    if (code.kind === 'code') expect(JSON.parse(code.value).project.name).toBe('devvy-demo');
    const env = await mode.run({ input: { src }, opt: { ...withDefaults(mode), to: 'env' }, files: {}, api: {} as any, signal: new AbortController().signal }) as Output;
    const envCode = env.kind === 'multi' ? env.parts[0].output : env;
    if (envCode.kind === 'code') expect(envCode.value).toContain('TOOL_RUFF_LINE_LENGTH=100');
  });
});
