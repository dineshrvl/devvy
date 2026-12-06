/// <reference lib="webworker" />
import { JsonEngine } from './_jsonEngine';

// One engine per worker. Each message is { id, method, args }; the reply is { id, result } or { id, error }.
const engine = new JsonEngine() as unknown as Record<string, (...a: unknown[]) => unknown>;

self.onmessage = async (e: MessageEvent<{ id: number; method: string; args: unknown[] }>) => {
  const { id, method, args } = e.data;
  try {
    if (typeof engine[method] !== 'function' || method.startsWith('_')) throw new Error(`Unknown request: ${method}`);
    const result = await engine[method](...args);
    (self as unknown as Worker).postMessage({ id, result });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: (err as Error)?.message ?? String(err) });
  }
};
