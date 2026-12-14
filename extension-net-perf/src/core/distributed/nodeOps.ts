/** Node chores: test the connection (latency, system, k6) and install the pinned k6 on a node. */
import { assetForNode, installCommand, parseProbe, PINNED_K6, PROBE_COMMAND, type ProbeResult } from './remote';
import type { SshConn } from './ssh';

export interface ConnectionReport extends ProbeResult { latencyMs: number; clockOffsetMs: number; k6Pinned: string; k6Ok: boolean }

/** Round trip of a trivial command, and how far the node's clock is from ours (ms, + = node ahead). */
export async function measureClock(conn: SshConn): Promise<{ latencyMs: number; offsetMs: number }> {
  let best = { latencyMs: Infinity, offsetMs: 0 };
  for (let i = 0; i < 3; i++) {
    const t0 = Date.now();
    const r = await conn.exec('date +%s%3N 2>/dev/null || date +%s', { timeoutMs: 15_000 });
    const t1 = Date.now();
    const m = /^(\d{10})(\d{3})?/.exec(r.stdout.trim());
    if (!m) continue;
    const remote = Number(m[1]) * 1000 + (m[2] && /^\d{13}$/.test(r.stdout.trim()) ? Number(m[2]) : 500);
    if (t1 - t0 < best.latencyMs) best = { latencyMs: t1 - t0, offsetMs: Math.round(remote - (t0 + t1) / 2) };
  }
  if (!Number.isFinite(best.latencyMs)) best.latencyMs = 0;
  return best;
}

export async function testConnection(conn: SshConn): Promise<ConnectionReport> {
  const clock = await measureClock(conn);
  const r = await conn.exec(PROBE_COMMAND, { timeoutMs: 30_000 });
  const p = parseProbe(r.stdout);
  return { ...p, latencyMs: clock.latencyMs, clockOffsetMs: clock.offsetMs, k6Pinned: PINNED_K6, k6Ok: !!p.k6Version };
}

/**
 * Install the pinned k6 into ~/.dmeter/bin on the node. `download`: the node fetches the release itself.
 * `upload`: this machine sends the archive (fetched by `getArchive`, e.g. from the local cache). Either
 * way the node checks the sha256 before unpacking.
 */
export async function installK6(conn: SshConn, o: { source: 'download' | 'upload'; getArchive?: (file: string, url: string) => Promise<Buffer>; asset?: { file: string; sha256: string; url: string } }): Promise<string> {
  const probe = parseProbe((await conn.exec(PROBE_COMMAND, { timeoutMs: 30_000 })).stdout);
  const asset = o.asset ?? assetForNode(probe.os, probe.arch);
  if (!asset) throw new Error(`No k6 ${PINNED_K6} build for ${probe.os} ${probe.arch}.`);
  if (o.source === 'upload') {
    if (!o.getArchive) throw new Error('Nothing to upload.');
    const data = await o.getArchive(asset.file, asset.url);
    const mk = await conn.exec('mkdir -p "$HOME/.dmeter/tmp" && chmod 700 "$HOME/.dmeter" "$HOME/.dmeter/tmp"');
    if (mk.code !== 0) throw new Error(mk.stderr.trim() || 'Could not create ~/.dmeter on the node.');
    await conn.put(`.dmeter/tmp/${asset.file}`, data, 0o600);
  }
  const r = await conn.exec(installCommand(asset, o.source === 'upload' ? 'uploaded' : 'download'), { timeoutMs: 300_000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || `The installation failed (exit ${r.code}).`);
  return r.stdout.trim();
}
