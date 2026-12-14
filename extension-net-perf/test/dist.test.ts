/** Distributed parts that need no network: segments, host-key pinning, remote commands, merged statistics. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkHostKey, fingerprint, hostKeyId, keyType, MemoryKnownHosts } from '../src/core/distributed/knownHosts';
import { normalizeNode, validateNode } from '../src/core/distributed/nodes';
import { assetForNode, checkRelFile, cleanupCommand, installCommand, launcherScript, mkdirCommand, nodeK6Args, parseProbe, q, startCommand } from '../src/core/distributed/remote';
import { splitSegments, weightsFor } from '../src/core/distributed/segments';
import { PlanStats } from '../src/core/run/planStats';
import { evaluateThresholds } from '../src/core/run/thresholds';

describe('execution segments', () => {
  it('splits evenly or by weight, with exact fractions', () => {
    expect(splitSegments([1, 1]).map((s) => s.segment)).toEqual(['0:1/2', '1/2:1']);
    expect(splitSegments([1, 1, 1]).map((s) => [s.segment, s.sequence])).toEqual([['0:1/3', '0,1/3,2/3,1'], ['1/3:2/3', '0,1/3,2/3,1'], ['2/3:1', '0,1/3,2/3,1']]);
    expect(splitSegments([100, 300]).map((s) => [s.segment, s.share])).toEqual([['0:1/4', 0.25], ['1/4:1', 0.75]]);
    expect(splitSegments([2, 4, 6]).map((s) => s.segment)).toEqual(['0:1/6', '1/6:1/2', '1/2:1']);
    expect(splitSegments([5])[0]).toMatchObject({ segment: '0:1', sequence: '0,1' });
    expect(weightsFor([100, undefined, 300])).toEqual([100, 200, 300]);
    expect(weightsFor([undefined, undefined])).toEqual([1, 1]);
  });
});

describe('host keys', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dmeter-keys-'));
  it('computes OpenSSH fingerprints and key types, and pins / refuses', () => {
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', join(dir, 'k')]);
    const pub = execFileSync('cat', [join(dir, 'k.pub')], { encoding: 'utf8' });
    const blob = Buffer.from(pub.split(' ')[1], 'base64');
    const want = execFileSync('ssh-keygen', ['-lf', join(dir, 'k.pub')], { encoding: 'utf8' }).split(' ')[1];
    expect(fingerprint(blob)).toBe(want);
    expect(keyType(blob)).toBe('ssh-ed25519');
    const store = new MemoryKnownHosts();
    const id = hostKeyId('Node.example.com', 2222);
    expect(id).toBe('[node.example.com]:2222');
    expect(hostKeyId('a.example.com', 22)).toBe('a.example.com');
    const first = checkHostKey(store, id, blob);
    expect(first.status).toBe('unknown');
    store.set(id, first.key);
    expect(checkHostKey(store, id, blob).status).toBe('match');
    const other = Buffer.from(blob); other[other.length - 1] ^= 1;
    const c = checkHostKey(store, id, other);
    expect(c.status).toBe('mismatch');
  });
});

describe('remote commands', () => {
  const base = { runId: 'run-abc1', script: 'plan.k6.js', segment: '0:1/2', sequence: '0,1/2,1', nodeIndex: 0, nodeCount: 2, apiPort: 40000 };
  it('quotes every value', () => {
    expect(q("a'b")).toBe(`'a'\\''b'`);
    expect(q('$(rm -rf ~)')).toBe(`'$(rm -rf ~)'`);
    expect(() => q('a\nb')).toThrow();
  });
  it('builds the k6 command from validated parts only', () => {
    expect(nodeK6Args(base)).toEqual(['run', '--paused', '--address', '127.0.0.1:40000', '--no-usage-report', '--no-color', '--quiet', '--log-format', 'json', '--out', 'json=/dev/stdout', '--summary-mode', 'disabled', '--no-thresholds', '--execution-segment', '0:1/2', '--execution-segment-sequence', '0,1/2,1', '-e', 'DMETER_RUN_ID=run-abc1', '-e', 'DMETER_NODE_INDEX=0', '-e', 'DMETER_NODE_COUNT=2', 'plan.k6.js']);
    const cmd = startCommand({ ...base, vars: { GREETING: "it's $(whoami); `id`" } });
    expect(cmd).toContain(`'-e' 'GREETING=it'\\''s $(whoami); \`id\`'`);
    expect(cmd).toContain(`exec sh '.dmeter/runs/run-abc1/launch.sh' "$K6" 'run' '--paused'`);
    for (const bad of [{ segment: '0:1;rm -rf /' }, { sequence: '0,1 && id' }, { runId: '../../etc' }, { script: '../x.js' }, { script: 'a b.js' }, { apiPort: 22 }, { k6Path: '/opt/k6;id' }, { vars: { 'A;B': 'x' } }]) {
      expect(() => startCommand({ ...base, ...bad } as typeof base)).toThrow();
    }
    expect(startCommand({ ...base, k6Path: '~/bin/k6' })).toContain('K6="$HOME"/bin/k6 &&');
    expect(startCommand({ ...base, k6Path: '/opt/k6/k6' })).toContain("K6='/opt/k6/k6' &&");
    expect(mkdirCommand('run-abc1')).toBe(`mkdir -p "$HOME"/'.dmeter/runs/run-abc1' && chmod 700 "$HOME/.dmeter" "$HOME/.dmeter/runs" "$HOME"/'.dmeter/runs/run-abc1'`);
    expect(cleanupCommand('run-abc1')).toBe(`rm -rf "$HOME"/'.dmeter/runs/run-abc1'`);
    expect(() => cleanupCommand('')).toThrow();
    expect(() => checkRelFile('data/../../x')).toThrow();
    expect(checkRelFile('data/users.csv')).toBe('data/users.csv');
  });
  it('installs only the pinned archive, checked on the node', () => {
    const asset = assetForNode('Linux', 'x86_64')!;
    expect(asset.file).toBe('k6-v2.4.0-linux-amd64.tar.gz');
    expect(assetForNode('Darwin', 'arm64')!.file).toBe('k6-v2.4.0-macos-arm64.zip');
    expect(assetForNode('SunOS', 'sparc')).toBeNull();
    const cmd = installCommand(asset, 'download');
    expect(cmd).toContain(`if [ "$got" != '${asset.sha256}' ]`);
    expect(cmd.indexOf('sha256sum')).toBeLessThan(cmd.indexOf('tar -xzf'));
    expect(() => installCommand({ ...asset, url: 'https://evil.example.com/k6.tar.gz' }, 'download')).toThrow();
    expect(() => installCommand({ ...asset, sha256: 'x' }, 'download')).toThrow();
  });
  it('reads the probe output', () => {
    expect(parseProbe('os=Linux\narch=x86_64\ncpus=8\nmemkb=16384000\nk6path=/home/u/.dmeter/bin/k6\nk6=k6 v2.4.0 (commit/abc, go1.24)\nnow=1\n')).toEqual({ os: 'Linux', arch: 'x86_64', cpus: 8, memMB: 16000, k6Path: '/home/u/.dmeter/bin/k6', k6Version: '2.4.0', k6: 'k6 v2.4.0 (commit/abc, go1.24)' });
  });
  it('the launcher rejects bad secret names and passes good ones to k6 only', () => {
    // stdin closes right after the secrets here, which the launcher treats as "stop"; the child ignores INT so the check is not a race.
    const dir = mkdtempSync(join(tmpdir(), 'dmeter-launch-'));
    writeFileSync(join(dir, 'launch.sh'), launcherScript());
    const run = (stdin: string) => { try { return execFileSync('sh', [join(dir, 'launch.sh'), 'sh', '-c', 'trap "" INT; echo "$TOKEN|$OTHER"'], { input: stdin, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { return `exit ${(e as { status: number }).status}`; } };
    expect(run(`TOKEN ${Buffer.from("s3cr'et $(id)").toString('base64')}\nOTHER ${Buffer.from('x').toString('base64')}\n\n`)).toBe("s3cr'et $(id)|x\n");
    expect(run(`BAD;NAME eA==\n\n`)).toBe('exit 91');
  });
});

describe('nodes', () => {
  it('validates node settings', () => {
    expect(validateNode(normalizeNode({ id: 'a', name: 'A', host: 'node1.example.com', port: 22, user: 'k6', auth: 'agent' }))).toEqual([]);
    expect(validateNode({ name: 'x', host: 'a;b', port: 0, user: 'r oot', auth: 'key' }).length).toBe(4);
    expect(validateNode({ name: 'x', host: 'h', port: 22, user: 'u', auth: 'agent', k6Path: '/opt/k 6' })).toHaveLength(1);
  });
});

describe('merged statistics from several nodes', () => {
  const point = (metric: string, t: number, value: number, tags: Record<string, string>) => JSON.stringify({ type: 'Point', metric, data: { time: new Date(t).toISOString(), value, tags } });
  it('merges NDJSON streams (split across chunks), with clock offsets and per-node rows', () => {
    const s = new PlanStats();
    const t0 = Date.UTC(2026, 0, 1);
    s.setClockOffset('b', 5000);
    const a = [point('vus', t0, 2, {}), point('dmeter_sample', t0 + 100, 100, { name: 'Login', ok: 'true', proto: 'http' }), point('dmeter_sample', t0 + 1100, 300, { name: 'Login', ok: 'false', proto: 'http', code: '500' }), point('dmeter_bytes_received', t0 + 1100, 2048, { name: 'Login' })].join('\n') + '\n';
    const b = [point('vus', t0 + 5000, 3, {}), point('dmeter_sample', t0 + 5100, 200, { name: 'Login', ok: 'true', proto: 'http' }), point('dmeter_sample', t0 + 5200, 600, { name: 'Flow', ok: 'true', proto: 'tx' })].join('\n') + '\n';
    s.push(a.slice(0, 50), 'a'); s.push(b.slice(0, 77), 'b'); s.push(a.slice(50), 'a'); s.push(b.slice(77), 'b');
    const t = s.tick();
    expect(t.vus).toBe(5);
    expect(t.vusMax).toBe(5);
    const login = t.rows.find((r) => r.label === 'Login')!;
    expect(login).toMatchObject({ count: 3, errors: 1, min: 100, max: 300 });
    expect(login.avg).toBeCloseTo(200, 5);
    expect(login.std).toBeCloseTo(Math.sqrt((100 ** 2 + 0 + 100 ** 2) / 3), 5);
    expect(t.rows.find((r) => r.label === 'Flow')).toMatchObject({ kind: 'tx', count: 1 });
    expect(t.total.count).toBe(3);
    expect(t.errorRows).toEqual([{ label: 'Login', code: '500', count: 1 }]);
    expect(t.nodes.map((n) => [n.source, n.count, n.errors, n.vus])).toEqual([['a', 2, 1, 2], ['b', 1, 0, 3]]);
    expect(t.series.t).toEqual([0, 1]);
    expect(t.series.vus[0]).toBe(5);
    expect(t.elapsed).toBeCloseTo(1.1, 3);
    expect(evaluateThresholds(s, [{ metric: 'dmeter_errors', expr: 'rate<0.5' }, { metric: 'dmeter_sample{name:Login}', expr: 'max<=300' }, { metric: 'dmeter_sample', expr: 'p(95)<200' }, { metric: 'foo', expr: 'avg<1' }]).map((x) => x.ok)).toEqual([true, true, false, null]);
  });
  it('keeps memory flat: a million samples are a histogram, not a list', () => {
    const s = new PlanStats();
    const t0 = Date.UTC(2026, 0, 1);
    for (let i = 0; i < 200_000; i++) s.line(point('dmeter_sample', t0 + i, (i % 1000) + 1, { name: `L${i % 5}`, ok: 'true', proto: 'http' }));
    const t = s.tick();
    expect(t.total.count).toBe(200_000);
    expect(t.total.p95).toBeGreaterThan(930);
    expect(t.total.p95).toBeLessThan(970);
    expect(JSON.stringify(t).length).toBeLessThan(200_000);
  });
});
