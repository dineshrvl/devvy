/// <reference lib="webworker" />
import { JsonEngine } from './engine';

const engine = new JsonEngine();
self.onmessage = async (e: MessageEvent<{ id: number; op: string; args: unknown }>) => {
  const { id, op, args } = e.data;
  try { (self as unknown as Worker).postMessage({ id, ok: true, result: await engine.call(op, args) }); }
  catch (err) { (self as unknown as Worker).postMessage({ id, ok: false, error: String((err as Error)?.message ?? err) }); }
};
