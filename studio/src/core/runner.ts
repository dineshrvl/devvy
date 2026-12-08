import type { ApiClient } from '~/platform/api';
import { Idle, type Mode, type OptValues, type Output } from './types';
import { resolveTemplate, type Variable } from './variables';
import { secretPending, whenSecretsLoaded } from './secretValues';

export interface RunResult { output?: Output; error?: string; idle?: string; ms: number; missing: string[] }

/** Option values for a mode: saved values over the spec defaults. */
export function withDefaults(mode: Mode, saved: OptValues = {}): OptValues {
  const out: OptValues = {};
  for (const o of mode.options ?? []) {
    const fallback = o.kind === 'toggle' ? false : o.kind === 'number' || o.kind === 'range' ? ('min' in o && o.min !== undefined ? o.min : 0)
      : o.kind === 'select' ? o.choices[0]?.value : o.kind === 'color' ? '#10b981' : '';
    out[o.id] = saved[o.id] !== undefined ? saved[o.id] : o.default !== undefined ? o.default : fallback;
  }
  return out;
}

export async function runMode(
  mode: Mode,
  values: { input: Record<string, string>; opt: OptValues; files: Record<string, File[]> },
  vars: Variable[],
  api: ApiClient,
  signal: AbortSignal,
): Promise<RunResult> {
  // Secret values still loading from the keychain: wait a moment for them (then they count as missing).
  if (vars.some(secretPending)) await whenSecretsLoaded(5000);
  const missing = new Set<string>();
  const input: Record<string, string> = {};
  for (const spec of mode.inputs ?? []) {
    if (spec.kind !== 'code') continue;
    const r = resolveTemplate(values.input[spec.id] ?? '', vars);
    r.missing.forEach((m) => missing.add(m));
    input[spec.id] = r.text;
  }
  const opt = withDefaults(mode, values.opt);
  for (const o of mode.options ?? []) {
    if (o.kind === 'text' && typeof opt[o.id] === 'string') {
      const r = resolveTemplate(opt[o.id], vars);
      r.missing.forEach((m) => missing.add(m));
      opt[o.id] = r.text;
    }
  }
  const t0 = performance.now();
  try {
    const output = await mode.run({ input, opt, files: values.files, api, signal });
    return { output, ms: performance.now() - t0, missing: [...missing] };
  } catch (e) {
    const ms = performance.now() - t0;
    if (e instanceof Idle) return { idle: e.message, ms, missing: [...missing] };
    if ((e as Error)?.name === 'AbortError') return { idle: '', ms, missing: [...missing] };
    return { error: (e as Error)?.message || String(e), ms, missing: [...missing] };
  }
}
