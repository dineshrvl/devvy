/// <reference lib="webworker" />
import { callEngine, JsonEngine } from './_jsonEngine';

// One engine per worker. Each message is { id, method, args }; the reply is { id, result } or { id, error }.
const engine = new JsonEngine();

self.onmessage = async (e: MessageEvent<{ id: number; method: string; args: unknown[] }>) => {
  const { id, method, args } = e.data;
  try {
    const result = await callEngine(engine, String(method), Array.isArray(args) ? args : []);
    (self as unknown as Worker).postMessage({ id, result });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: (err as Error)?.message ?? String(err) });
  }
};
