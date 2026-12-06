/** Runs the heavier sample maths off the main thread so long files do not freeze the app. */
import * as dsp from './_dsp';

const scope = self as unknown as { onmessage: ((e: MessageEvent) => void) | null; postMessage(msg: unknown): void };
scope.onmessage = (e: MessageEvent<{ id: number; fn: string; args: unknown[] }>) => {
  const { id, fn, args } = e.data;
  try {
    const f = (dsp as unknown as Record<string, (...a: unknown[]) => unknown>)[fn];
    if (typeof f !== 'function') throw new Error(`Unknown operation ${fn}`);
    scope.postMessage({ id, result: f(...args) });
  } catch (err) {
    scope.postMessage({ id, error: (err as Error)?.message || String(err) });
  }
};
