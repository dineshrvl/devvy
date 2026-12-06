/** Shared by every mode that can run on this device or on the backend: the Engine option and the choice it leads to. */
import type { OptionSpec, RunContext } from '~/core/types';
import { deviceCaps, probeMedia } from './_device';
import { chooseEngine, deviceVerdict, ENGINE_CHOICES, ENGINE_HELP, NO_CAPS, offlineAfterFallback, type Choice, type DeviceCaps, type DeviceJob, type EnginePref, type MediaProbe, type Plan } from './_engine';
import { isOffline, type JobInput, type JobResult } from './_jobs';
import { jobWithToast } from './_progress';

export const engineOpt: OptionSpec = { id: 'engine', label: 'Engine', kind: 'select', default: 'auto', choices: ENGINE_CHOICES, help: ENGINE_HELP };
export const enginePref = (opt: Record<string, any>): EnginePref => ((['auto', 'device', 'backend'] as const).includes(opt.engine) ? opt.engine : 'auto');

export interface Route { choice: Choice; job: DeviceJob | null; probe: MediaProbe | null; caps: DeviceCaps }
/**
 * Decide where a job runs. Choosing the backend skips reading the file here. Otherwise the file is opened on this
 * device, the job is planned, and the engine is picked from what this device can really do.
 */
export async function route(ctx: Pick<RunContext, 'opt'>, f: File, plan: (probe: MediaProbe | null, caps: DeviceCaps) => Plan): Promise<Route> {
  const pref = enginePref(ctx.opt);
  if (pref === 'backend') return { choice: chooseEngine('backend', { ok: true }, f.size), job: null, probe: null, caps: NO_CAPS };
  const [caps, probe] = await Promise.all([deviceCaps(), probeMedia(f)]);
  const p = plan(probe, caps);
  const choice = chooseEngine(pref, p.ok ? deviceVerdict(p.job, probe, caps) : p, f.size);
  return { choice, job: p.ok ? p.job : null, probe, caps };
}

/** A backend job that, when Automatic fell back and the backend is not running, says why this device could not do it instead. */
export async function backendJob(ctx: Pick<RunContext, 'api' | 'signal'>, choice: Choice, title: string, op: string, input: JobInput, params: Record<string, unknown>): Promise<JobResult> {
  try { return await jobWithToast(ctx, title, op, input, params); }
  catch (e) { if (choice.fellBack && isOffline(e)) throw new Error(offlineAfterFallback(choice)); throw e; }
}
