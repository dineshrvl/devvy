/** Call a function from _dsp in a Web Worker when the input is large; small inputs (and tests) run in place. */
import * as dsp from './_dsp';

type Fn = { [K in keyof typeof dsp]: (typeof dsp)[K] extends (...a: any[]) => any ? K : never }[keyof typeof dsp];
const SMALL = 1_500_000;   // samples; below this a worker round trip costs more than it saves

let worker: Worker | null | undefined;
let seq = 0;
const waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();

function start(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    if (typeof Worker === 'undefined') throw new Error('no workers');
    worker = new Worker(new URL('./_dsp.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
      const w = waiting.get(e.data.id);
      if (!w) return;
      waiting.delete(e.data.id);
      if (e.data.error !== undefined) w.reject(new Error(e.data.error)); else w.resolve(e.data.result);
    };
    worker.onerror = () => { for (const w of waiting.values()) w.reject(new Error('worker failed')); waiting.clear(); worker = null; };
  } catch { worker = null; }
  return worker;
}

const sizeOf = (v: unknown): number => {
  if (v instanceof Float32Array || v instanceof Float64Array) return v.length;
  if (Array.isArray(v)) return v.reduce((n: number, x) => n + sizeOf(x), 0);
  if (v && typeof v === 'object' && 'channels' in v) return sizeOf((v as dsp.Pcm).channels);
  return 0;
};

export async function offload<K extends Fn>(fn: K, ...args: Parameters<(typeof dsp)[K]>): Promise<ReturnType<(typeof dsp)[K]>> {
  const direct = () => (dsp[fn] as (...a: unknown[]) => unknown)(...args) as ReturnType<(typeof dsp)[K]>;
  if (sizeOf(args) < SMALL) return direct();
  const w = start();
  if (!w) return direct();
  try {
    return await new Promise((resolve, reject) => { const id = ++seq; waiting.set(id, { resolve, reject }); w.postMessage({ id, fn, args }); });
  } catch (e) {
    if ((e as Error).message === 'worker failed') return direct();   // the worker could not load; errors from the maths itself are passed on
    throw e;
  }
}
