/// <reference lib="webworker" />
/** Runs image jobs (decode, geometry, photo adjustments, encoding) off the main thread. See _pipeline.ts. */
import { runJob, type Job } from './_pipeline';

const post = (m: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

self.onmessage = async (e: MessageEvent<{ id: number; job: Job }>) => {
  const { id, job } = e.data;
  try {
    const result: any = await runJob(job, (stage, done) => post({ id, stage, done }));
    const buf = (result.bytes ?? result.data)?.buffer as ArrayBuffer | undefined;
    post({ id, result }, buf ? [buf] : []);
  } catch (err) {
    post({ id, error: (err as Error)?.message || 'The image could not be processed.', name: (err as Error)?.name });
  }
};

post({ ready: true });
