/**
 * A stand-in Temporal frontend for tests (not Temporal): StartWorkflowExecution and GetWorkflowExecutionHistory
 * of temporal.api.workflowservice.v1 with server reflection, as Dmeter's temporal step uses them. Workflows
 * "run" on simulated workers: a workflow task waits `workerDelayMs` for a worker, an activity waits the
 * same, then the workflow closes. Workflow type "Flaky" fails every third run.
 */
import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import { ReflectionService } from '@grpc/reflection';
import { join } from 'node:path';

interface Wf { id: string; runId: string; type: string; events: { event_id: number; event_time: { seconds: number; nanos: number }; event_type: string }[]; closeAt: number; close: string }

export async function startFakeTemporal(o: { workerDelayMs?: number; runMs?: number } = {}) {
  const dir = join(__dirname, '..', 'fixtures', 'temporal');
  const def = protoLoader.loadSync(join(dir, 'service.proto'), { includeDirs: [dir], keepCase: true, enums: String, longs: Number });
  const pkg = grpc.loadPackageDefinition(def) as any;
  const wfs = new Map<string, Wf>();
  const starts: { namespace: string; type: string; queue: string; timeout?: unknown }[] = [];
  let n = 0;
  const ts = (ms: number) => ({ seconds: Math.floor(ms / 1000), nanos: (ms % 1000) * 1e6 });
  const wd = o.workerDelayMs ?? 30, run = o.runMs ?? 20;
  const server = new grpc.Server();
  server.addService(pkg.temporal.api.workflowservice.v1.WorkflowService.service, {
    StartWorkflowExecution: (call: any, cb: any) => {
      const r = call.request;
      if (!r.workflow_type?.name || !r.task_queue?.name || !r.workflow_id) return cb({ code: grpc.status.INVALID_ARGUMENT, details: 'missing fields' });
      starts.push({ namespace: r.namespace, type: r.workflow_type.name, queue: r.task_queue.name, timeout: r.workflow_execution_timeout });
      const t0 = Date.now(), runId = `run-${++n}`;
      const failed = r.workflow_type.name === 'Flaky' && n % 3 === 0;
      const close = failed ? 'EVENT_TYPE_WORKFLOW_EXECUTION_FAILED' : 'EVENT_TYPE_WORKFLOW_EXECUTION_COMPLETED';
      const at = [0, 0, wd, wd + 5, wd + 5, 2 * wd + 5, 2 * wd + 5 + run, 2 * wd + 10 + run];
      const types = ['EVENT_TYPE_WORKFLOW_EXECUTION_STARTED', 'EVENT_TYPE_WORKFLOW_TASK_SCHEDULED', 'EVENT_TYPE_WORKFLOW_TASK_STARTED', 'EVENT_TYPE_WORKFLOW_TASK_COMPLETED', 'EVENT_TYPE_ACTIVITY_TASK_SCHEDULED', 'EVENT_TYPE_ACTIVITY_TASK_STARTED', 'EVENT_TYPE_ACTIVITY_TASK_COMPLETED', close];
      wfs.set(r.workflow_id, { id: r.workflow_id, runId, type: r.workflow_type.name, closeAt: t0 + at[at.length - 1], close, events: types.map((e, i) => ({ event_id: i + 1, event_time: ts(t0 + at[i]), event_type: e })) });
      cb(null, { run_id: runId, started: true });
    },
    GetWorkflowExecutionHistory: (call: any, cb: any) => {
      const r = call.request, w = wfs.get(r.execution?.workflow_id);
      if (!w) return cb({ code: grpc.status.NOT_FOUND, details: 'no such workflow' });
      const reply = () => {
        const closed = Date.now() >= w.closeAt;
        const events = r.history_event_filter_type === 'HISTORY_EVENT_FILTER_TYPE_CLOSE_EVENT' ? (closed ? [w.events[w.events.length - 1]] : []) : w.events.filter((e) => e.event_time.seconds * 1000 + e.event_time.nanos / 1e6 <= Date.now());
        cb(null, { history: { events } });
      };
      if (r.wait_new_event && Date.now() < w.closeAt) setTimeout(reply, w.closeAt - Date.now() + 1); else reply();
    },
  });
  new ReflectionService(def).addToServer(server);
  const port = await new Promise<number>((res, rej) => server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (e, p) => (e ? rej(e) : res(p))));
  return { address: `127.0.0.1:${port}`, starts, workflows: wfs, close: () => server.forceShutdown() };
}
