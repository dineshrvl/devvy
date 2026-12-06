/**
 * Chunked hashing and comparison of files of any size.
 *
 * `hashBlob` and `compareBlobs` read a file a few megabytes at a time and feed incremental
 * hashers, so memory use stays flat. `createHasher` runs the same code in a Web Worker and
 * reports progress, so the page never freezes; where workers are unavailable it runs the
 * same chunked loop on the calling thread, yielding between chunks.
 */
import type { ByteDiff } from './_bytes';

export type Algo = 'sha256' | 'sha1' | 'sha512' | 'md5' | 'crc32';
export interface HashResult { hashes: Partial<Record<Algo, string>>; size: number; entropy: number }
export interface CompareResult extends ByteDiff { hashA: string; hashB: string }
export type Progress = (done: number, total: number) => void;

export const CHUNK = 4 * 1024 * 1024;

function stop(signal?: AbortSignal) { if (signal?.aborted) throw new DOMException('Stopped', 'AbortError'); }
const chunkOf = async (b: Blob, from: number, size: number) => new Uint8Array(await b.slice(from, Math.min(b.size, from + size)).arrayBuffer());

async function makeHashers(algos: Algo[]) {
  const h = await import('hash-wasm');
  const make: Record<Algo, () => Promise<{ init(): unknown; update(d: Uint8Array): unknown; digest(): string }>> = {
    sha256: h.createSHA256, sha1: h.createSHA1, sha512: h.createSHA512, md5: h.createMD5, crc32: () => h.createCRC32(),
  };
  const list = await Promise.all(algos.map(async (a) => { const x = await make[a](); x.init(); return [a, x] as const; }));
  return list;
}

/** Hashes a file in chunks with several algorithms in one pass, and measures its byte entropy. */
export async function hashBlob(blob: Blob, algos: Algo[] = ['sha256'], onProgress?: Progress, signal?: AbortSignal, chunk = CHUNK): Promise<HashResult> {
  const hashers = await makeHashers(algos);
  const counts = new Float64Array(256);
  for (let at = 0; at < blob.size; at += chunk) {
    stop(signal);
    const part = await chunkOf(blob, at, chunk);
    for (const [, x] of hashers) x.update(part);
    const c = new Uint32Array(256);
    for (let i = 0; i < part.length; i++) c[part[i]]++;
    for (let i = 0; i < 256; i++) counts[i] += c[i];
    onProgress?.(Math.min(blob.size, at + chunk), blob.size);
  }
  let entropy = 0;
  if (blob.size) for (let i = 0; i < 256; i++) if (counts[i]) { const p = counts[i] / blob.size; entropy -= p * Math.log2(p); }
  return { hashes: Object.fromEntries(hashers.map(([a, x]) => [a, x.digest()])), size: blob.size, entropy };
}

/** Byte-by-byte comparison of two files in chunks, with the SHA-256 of each from the same pass. */
export async function compareBlobs(a: Blob, b: Blob, onProgress?: Progress, signal?: AbortSignal, chunk = CHUNK): Promise<CompareResult> {
  const [[, ha]] = await makeHashers(['sha256']);
  const [[, hb]] = await makeHashers(['sha256']);
  const common = Math.min(a.size, b.size), longest = Math.max(a.size, b.size);
  let firstDiff = -1, differing = 0;
  for (let at = 0; at < longest; at += chunk) {
    stop(signal);
    const [pa, pb] = await Promise.all([at < a.size ? chunkOf(a, at, chunk) : null, at < b.size ? chunkOf(b, at, chunk) : null]);
    if (pa) ha.update(pa);
    if (pb) hb.update(pb);
    if (pa && pb) {
      const n = Math.min(pa.length, pb.length);
      for (let i = 0; i < n; i++) if (pa[i] !== pb[i]) { if (firstDiff < 0) firstDiff = at + i; differing++; }
    }
    onProgress?.(Math.min(longest, at + chunk), longest);
  }
  if (firstDiff < 0 && a.size !== b.size) firstDiff = common;
  return { identical: firstDiff < 0, firstDiff, differing: differing + Math.abs(a.size - b.size), sizeA: a.size, sizeB: b.size, hashA: ha.digest(), hashB: hb.digest() };
}

export interface Hasher {
  /** True when the work runs in a Web Worker. */
  threaded: boolean;
  hash(blob: Blob, algos?: Algo[], onProgress?: Progress, signal?: AbortSignal): Promise<HashResult>;
  compare(a: Blob, b: Blob, onProgress?: Progress, signal?: AbortSignal): Promise<CompareResult>;
  close(): void;
}

export type WorkerRequest = { id: number } & ({ op: 'hash'; blob: Blob; algos: Algo[] } | { op: 'compare'; a: Blob; b: Blob } | { op: 'cancel' });
export type WorkerReply = { id: number } & ({ kind: 'progress'; done: number; total: number } | { kind: 'done'; result: unknown } | { kind: 'error'; message: string; aborted: boolean });

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

/** A hashing service. Call `close()` when finished to release the worker. */
export function createHasher(): Hasher {
  let worker: Worker | null = null;
  try {
    if (typeof Worker !== 'undefined') worker = new Worker(new URL('./_hash.worker.ts', import.meta.url), { type: 'module' });
  } catch { worker = null; }

  if (!worker) {
    // Same chunked code on this thread, giving the page a turn between chunks.
    const paced = (p?: Progress): Progress | undefined => p;
    return {
      threaded: false,
      hash: async (blob, algos = ['sha256'], onProgress, signal) => { await tick(); return hashBlob(blob, algos, paced(onProgress), signal); },
      compare: async (a, b, onProgress, signal) => { await tick(); return compareBlobs(a, b, paced(onProgress), signal); },
      close: () => {},
    };
  }

  let seq = 0;
  const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; onProgress?: Progress }>();
  const w = worker;
  w.onmessage = (e: MessageEvent<WorkerReply>) => {
    const m = e.data, p = pending.get(m.id);
    if (!p) return;
    if (m.kind === 'progress') p.onProgress?.(m.done, m.total);
    else if (m.kind === 'done') { pending.delete(m.id); p.resolve(m.result); }
    else { pending.delete(m.id); p.reject(m.aborted ? new DOMException('Stopped', 'AbortError') : new Error(m.message)); }
  };
  w.onerror = (e) => { for (const p of pending.values()) p.reject(new Error(e.message || 'The hashing worker stopped unexpectedly.')); pending.clear(); };
  const call = <T>(req: Record<string, unknown>, onProgress?: Progress, signal?: AbortSignal) => new Promise<T>((resolve, reject) => {
    if (signal?.aborted) { reject(new DOMException('Stopped', 'AbortError')); return; }
    const id = ++seq;
    pending.set(id, { resolve, reject, onProgress });
    signal?.addEventListener('abort', () => w.postMessage({ id, op: 'cancel' }), { once: true });
    w.postMessage({ id, ...req });
  });
  return {
    threaded: true,
    hash: (blob, algos = ['sha256'], onProgress, signal) => call<HashResult>({ op: 'hash', blob, algos }, onProgress, signal),
    compare: (a, b, onProgress, signal) => call<CompareResult>({ op: 'compare', a, b }, onProgress, signal),
    close: () => { w.terminate(); for (const p of pending.values()) p.reject(new DOMException('Stopped', 'AbortError')); pending.clear(); },
  };
}

/**
 * Finds identical files without reading more than needed: files of a unique size are skipped,
 * the rest are hashed in full with SHA-256. `onProgress` reports bytes hashed out of bytes to hash.
 */
export async function findDuplicates<T extends { size: number }>(items: T[], blobOf: (item: T) => Blob, hasher: Hasher, onProgress?: (done: number, total: number, current: T) => void, signal?: AbortSignal): Promise<{ item: T; hash: string; size: number }[][]> {
  const bySize = new Map<number, T[]>();
  for (const it of items) { const g = bySize.get(it.size); if (g) g.push(it); else bySize.set(it.size, [it]); }
  const candidates = [...bySize.values()].filter((g) => g.length > 1).flat();
  const total = candidates.reduce((a, c) => a + c.size, 0);
  let done = 0;
  const hashed: { item: T; hash: string; size: number }[] = [];
  for (const it of candidates) {
    stop(signal);
    // Every empty file is identical: no need to read anything.
    const hash = it.size === 0 ? 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
      : (await hasher.hash(blobOf(it), ['sha256'], (d) => onProgress?.(done + d, total, it), signal)).hashes.sha256!;
    done += it.size;
    onProgress?.(done, total, it);
    hashed.push({ item: it, hash, size: it.size });
  }
  const groups = new Map<string, typeof hashed>();
  for (const h of hashed) { const g = groups.get(h.hash); if (g) g.push(h); else groups.set(h.hash, [h]); }
  return [...groups.values()].filter((g) => g.length > 1).sort((x, y) => y[0].size * (y.length - 1) - x[0].size * (x.length - 1));
}
