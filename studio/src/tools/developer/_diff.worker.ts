/** Runs the line comparison off the main thread so large texts do not freeze the screen. */
import { computeDiff, type DiffOptions } from './_diffCore';

addEventListener('message', (e: MessageEvent<{ id: number; left: string; right: string; options: DiffOptions }>) => {
  const { id, left, right, options } = e.data;
  const post = (m: unknown) => (self as unknown as { postMessage(m: unknown): void }).postMessage(m);
  try { post({ id, result: computeDiff(left, right, options) }); }
  catch (err) { post({ id, error: (err as Error).message }); }
});
