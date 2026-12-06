/** A stand-in for the backend's job API, for tests. */
import { BackendDown, type ApiClient } from '~/platform/api';
import { transport, type JobStatus } from './_jobs';

export interface FakeJob { op: string; params: Record<string, any>; files: string[]; uploadId: string }
export interface FakeBackend {
  api: ApiClient; jobs: FakeJob[]; deleted: string[]; polls: number;
  /** Other form posts (inspect, uploads): path and plain fields. */
  forms: { path: string; fields: Record<string, string>; files: string[] }[];
}

const base = (id: string, op: string): JobStatus => ({ id, op, state: 'running', percent: 0, eta: null, speed: null, stage: 'Encoding', elapsed: 0, error: '', filename: null, media_type: null, size: null, extra: {} });

/**
 * `steps` are the statuses returned by successive polls (the last one repeats). By default a job is done at the first poll.
 * `result(job)` supplies the downloaded blob and its file name; `form(path)` answers the non-job form posts.
 */
export function fakeBackend(o: { steps?: Partial<JobStatus>[]; result?: (job: FakeJob) => { blob: Blob; filename?: string; extra?: Record<string, any> }; form?: (path: string, form: FormData) => unknown; offline?: boolean } = {}): FakeBackend {
  const state: FakeBackend = { jobs: [], deleted: [], polls: 0, forms: [], api: null as unknown as ApiClient };
  const out = (job: FakeJob) => o.result?.(job) ?? { blob: new Blob(['data'], { type: 'application/octet-stream' }), filename: 'output.bin' };
  const names = (form: FormData) => [...form.entries()].filter(([, v]) => v instanceof File).map(([k, v]) => `${k}:${(v as File).name}`);
  state.api = {
    base: 'http://test',
    async form(path: string, form: FormData) {
      if (o.offline) throw new BackendDown();
      if (!path.endsWith('/jobs')) {
        state.forms.push({ path, files: names(form), fields: Object.fromEntries([...form.entries()].filter(([, v]) => !(v instanceof File)).map(([k, v]) => [k, String(v)])) });
        return o.form?.(path, form) ?? {};
      }
      const job: FakeJob = { op: String(form.get('op')), params: JSON.parse(String(form.get('params') ?? '{}')), files: names(form), uploadId: String(form.get('upload_id') ?? '') };
      state.jobs.push(job);
      return { ...base(`job${state.jobs.length}`, job.op), state: 'queued', stage: 'Waiting to start' };
    },
    async json(method: string, path: string) {
      if (o.offline) throw new BackendDown();
      const id = path.split('/').pop()!;
      if (method === 'DELETE') { state.deleted.push(id); return { id }; }
      const job = state.jobs[Number(id.replace('job', '')) - 1];
      const steps = o.steps ?? [{ state: 'done' as const, percent: 100 }];
      const step = steps[Math.min(state.polls++, steps.length - 1)];
      const r = out(job);
      return { ...base(id, job.op), ...(step.state === 'done' ? { filename: r.filename ?? 'output.bin', media_type: r.blob.type, size: r.blob.size, extra: r.extra ?? {} } : {}), ...step };
    },
    async blob() { throw new Error('not used'); },
    async health() { return !o.offline; },
  } as unknown as ApiClient;
  transport.download = async (_api, jobId) => out(state.jobs[Number(jobId.replace('job', '')) - 1]).blob;
  return state;
}

/** Make decodeFile work under test: every file "decodes" to the given samples. Returns a function that removes the stand-in. */
export function fakeDecoder(sampleRate: number, channels: Float32Array[]): () => void {
  const g = globalThis as unknown as { AudioContext?: unknown };
  const before = g.AudioContext;
  g.AudioContext = class {
    async decodeAudioData() { return { length: channels[0].length, numberOfChannels: channels.length, sampleRate, getChannelData: (i: number) => channels[i] }; }
    async close() { /* nothing to release */ }
  };
  return () => { g.AudioContext = before; };
}
