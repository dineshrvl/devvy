/**
 * The quick network measurements behind the network panel's tabs: DNS, TCP, TLS, WebSocket, gRPC
 * (a unary call timed by k6) and throughput of a URL. Run in the extension host, never in the page.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { generateScript } from './core/k6/generate';
import { newSpec, type GrpcStep } from './core/k6/model';
import { startRun } from './core/k6/runner';
import type { NetTool } from './protocol';
import { measureDns } from './measure/dns';
import { measureTcp, measureTls, measureThroughput, measureWs } from './measure/sockets';

export const HEALTH_PROTO = `syntax = "proto3";
package grpc.health.v1;
message HealthCheckRequest { string service = 1; }
message HealthCheckResponse { enum ServingStatus { UNKNOWN = 0; SERVING = 1; NOT_SERVING = 2; SERVICE_UNKNOWN = 3; } ServingStatus status = 1; }
service Health { rpc Check(HealthCheckRequest) returns (HealthCheckResponse); }
`;

const num = (v: unknown, d: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(Number(v)) || d));
const str = (v: unknown) => String(v ?? '').trim();

export interface ToolEnv { k6?: () => Promise<{ bin: string; version: string } | null> }

/** host:port → [host, port] (IPv6 in brackets). */
export function splitHostPort(s: string, defPort: number): [string, number] {
  const t = s.trim().replace(/^\w+:\/\//, '').split('/')[0];
  const m6 = /^\[([^\]]+)\](?::(\d+))?$/.exec(t);
  if (m6) return [m6[1], Number(m6[2]) || defPort];
  const i = t.lastIndexOf(':');
  if (i > 0 && t.indexOf(':') === i) return [t.slice(0, i), Number(t.slice(i + 1)) || defPort];
  return [t, defPort];
}

export async function runNetTool(tool: NetTool, p: Record<string, unknown>, env: ToolEnv, signal: AbortSignal, progress: (done: number, total: number, text?: string) => void): Promise<unknown> {
  const repeats = num(p.repeats, 10, 1, 200);
  switch (tool) {
    case 'dns': {
      const name = str(p.name).replace(/^\w+:\/\//, '').split(/[/:]/)[0];
      if (!name) throw new Error('Enter a host name.');
      const resolvers = (Array.isArray(p.resolvers) ? p.resolvers : []).map(str).filter(Boolean);
      return measureDns({ name, resolvers: resolvers.length ? resolvers : ['system'], repeats, family: p.family === 6 ? 6 : 4, gapMs: 50 }, signal, progress);
    }
    case 'tcp': {
      const targets = str(p.targets).split(/\s*[\n,]\s*/).filter(Boolean).slice(0, 10);
      if (!targets.length) throw new Error('Enter host:port.');
      const out = [];
      for (const t of targets) { const [h, port] = splitHostPort(t, 443); out.push(await measureTcp(h, port, repeats, { timeoutMs: num(p.timeoutMs, 3000, 100, 30000) }, signal, (d, n) => progress(d, n, t))); }
      return out;
    }
    case 'tls': {
      const [h, port] = splitHostPort(str(p.target), 443);
      if (!h) throw new Error('Enter host or host:port.');
      return measureTls(h, port, Math.min(repeats, 50), { servername: str(p.servername) || undefined }, signal, progress);
    }
    case 'ws': {
      const url = str(p.url);
      return measureWs(url, { repeats, mode: p.mode === 'echo' ? 'echo' : 'ping', message: str(p.message) || undefined }, signal, progress);
    }
    case 'throughput': {
      const urls = str(p.urls).split(/\s*\n\s*/).filter(Boolean).slice(0, 6);
      if (!urls.length) throw new Error('Enter a URL.');
      const out = [];
      for (const u of urls) {
        out.push(await measureThroughput(u, { direction: p.direction === 'upload' ? 'upload' : 'download', streams: num(p.streams, 1, 1, 16), uploadBytes: num(p.uploadMB, 10, 1, 1000) * 1e6, maxSeconds: num(p.maxSeconds, 20, 1, 120) }, signal, (b, s) => progress(Math.round(b / 1e6), 0, `${u}: ${(b / 1e6).toFixed(1)} MB in ${s.toFixed(1)} s`)));
        if (signal.aborted) break;
      }
      return out;
    }
    case 'grpc': return grpcQuick(p, env, signal, progress);
  }
}

/** A unary gRPC call timed by k6: by server reflection, the standard health check, or .proto files. */
async function grpcQuick(p: Record<string, unknown>, env: ToolEnv, signal: AbortSignal, progress: (d: number, t: number, text?: string) => void) {
  const k6 = await env.k6?.();
  if (!k6) throw new Error('The gRPC check runs a call with k6, which was not found. Use "Download k6" in the Dmeter Hub or the side bar (or set netPerf.k6.path), then try again. Without k6 it is skipped.');
  const mode = str(p.mode) || 'health';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-grpc-'));
  try {
    const step: GrpcStep = { type: 'grpc', name: 'call', address: str(p.address), plaintext: !!p.plaintext, reflect: mode === 'reflect', protoFiles: [], importPaths: [], method: str(p.method), message: str(p.message) || '{}', metadata: [], timeout: '10s', checks: [{ type: 'grpcStatus', value: 'OK' }], extract: [] };
    if (mode === 'health') { fs.writeFileSync(path.join(dir, 'health.proto'), HEALTH_PROTO); step.protoFiles = ['health.proto']; step.importPaths = [dir]; step.method = 'grpc.health.v1.Health/Check'; step.message = '{}'; }
    if (mode === 'proto') { step.protoFiles = (Array.isArray(p.protoFiles) ? p.protoFiles : []).map(str); step.importPaths = (Array.isArray(p.importPaths) ? p.importPaths : []).map(str); }
    if (!step.address) throw new Error('Enter the server address (host:port).');
    if (!step.method) throw new Error('Enter the method (package.Service/Method).');
    const spec = newSpec('grpc', 'gRPC check');
    spec.steps = [step];
    const n = num(p.repeats, 10, 1, 200);
    spec.load = { ...spec.load, preset: 'per-vu-iterations', vus: 1, iterations: n, duration: '2m' };
    const script = path.join(dir, 'check.js');
    fs.writeFileSync(script, generateScript(spec, { embedSpec: false }));
    const h = startRun({ bin: k6.bin, script, cwd: dir, workDir: path.join(dir, 'out'), snapshotMs: 500, onSnapshot: (s) => progress(s.requests, n) });
    signal.addEventListener('abort', () => h.stop(), { once: true });
    const r = await h.done;
    const parts = r.agg.finish(r.summaryExport);
    const lat = parts.metrics.grpc_req_duration?.values;
    if (!lat) throw new Error(`k6 made no gRPC call. ${r.log.split('\n').filter((l) => /level=(error|warning)|error/i.test(l)).slice(-3).join(' ').slice(0, 600) || `k6 exited with code ${r.exitCode}.`}`);
    return { k6: k6.version, latency: lat, statuses: parts.statusCodes, errors: parts.errors, checks: parts.checks, iterations: n, mode, method: step.method };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
