/**
 * REST API Tester: pre-request and post-response scripts in the app.
 *
 * The script API, the wrapper and the result reading live in rest-script-core.ts (shared with the
 * command-line runner). Here: the app's sandbox (`runUserCode`: a Worker in an origin-less frame,
 * no network, no DOM, time-limited), used unless a caller passes another `exec`.
 */
import { runUserCode } from '~/usertools/sandbox';
import { runScript as runScriptWith, type Exec, type ScriptContext, type ScriptOutcome } from './rest-script-core';

export * from './rest-script-core';

/** The real thing: the user-tool sandbox, with no network. */
export const sandboxExec: Exec = (wrapped, input, timeoutMs, signal) => runUserCode(wrapped, { input, options: {}, vars: {} }, { allowNetwork: false, timeoutMs, signal });

/** Run one script in the app's sandbox (or `o.exec`). An empty script does nothing and costs nothing. Never throws. */
export function runScript(code: string, ctx: ScriptContext, o: { exec?: Exec; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<ScriptOutcome> {
  return runScriptWith(code, ctx, { ...o, exec: o.exec ?? sandboxExec });
}
