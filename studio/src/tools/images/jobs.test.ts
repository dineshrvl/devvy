import { afterEach, describe, expect, it, vi } from 'vitest';

/** The first worker reports in and then never answers; any later one fails before reporting in. */
class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  posted: unknown[] = [];
  terminated = false;
  constructor() {
    const n = FakeWorker.made.push(this);
    setTimeout(() => { if (n === 1) this.onmessage?.({ data: { ready: true } } as MessageEvent); else this.onerror?.(); }, 5);
  }
  postMessage(m: unknown) { this.posted.push(m); }
  terminate() { this.terminated = true; }
}

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); FakeWorker.made = []; });

describe('image job pool', () => {
  it('settles a job already handed to a worker when the pool gives up on workers', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    vi.stubGlobal('navigator', { hardwareConcurrency: 4 });
    const { run, WORKERS_LOST } = await import('./_jobs');
    const first = run({ kind: 'repack', bytes: new Uint8Array([1, 2, 3]) });
    const firstDone = first.then(() => 'resolved', (e: Error) => e.message);
    await new Promise((r) => setTimeout(r, 20));
    expect(FakeWorker.made[0].posted).toHaveLength(1);
    // The second job starts another worker, which fails before it reports in: workers are given up on.
    const second = run({ kind: 'repack', bytes: new Uint8Array([1, 2, 3]) });
    expect(await firstDone).toBe(WORKERS_LOST);
    const done = await Promise.race([second.then(() => 'settled', () => 'settled'), new Promise((r) => setTimeout(() => r('hung'), 3000))]);
    expect(done).toBe('settled');
    expect(FakeWorker.made.every((w) => w.terminated)).toBe(true);
  });
});
