import { Idle, type OptionSpec, type Tool } from '~/core/types';
import { activeVars, useStore, type UserToolDef, type UserToolKind } from '~/state/store';
import { secretPending, valueOf, whenSecretsLoaded } from '~/core/secretValues';
import { api, BackendDown } from '~/platform/api';
import { HOSTED } from '~/platform/hosted';
import { runUserCode } from './sandbox';
import { asOutput, buildHttpRequest, mapReply, sendHttp } from './http';
import { packageToTool } from './pkg/tool';
import { getTool } from '~/core/registry';

export { exportTools, importTools } from './format';

export const TEMPLATE = `// Your tool. It receives:
//   input   - the text in the input editor ({{variables}} already filled in)
//   options - the values of the options you defined, by id
//   vars    - variables from the active environment (secrets only if allowed)
// Return a string, or any value to show it as JSON. console.log is captured.

return input
  .split('\\n')
  .map((line) => line.trim())
  .filter(Boolean)
  .join('\\n');
`;

export const TRANSFORM_TEMPLATE = `// Optional. Runs on the reply before it is shown, in the same sandbox as script tools.
//   response - the reply: parsed JSON, or text (after the response path, if you set one)
//   input, options, vars - as for a script tool
// Return what the tool should show.
return response;
`;

export const KIND_INFO: Record<UserToolKind, { label: string; icon: string; blurb: string }> = {
  script: { label: 'Script', icon: 'Code', blurb: 'JavaScript that turns the input into the output. Runs in a sandbox on this device.' },
  http: { label: 'HTTP service', icon: 'Send', blurb: 'Your own backend does the work: the tool sends the input to your service and shows the reply.' },
  webapp: { label: 'Web app', icon: 'AppWindow', blurb: 'A standalone tool with its own frontend and backend, shown in its own tab.' },
  package: { label: 'Onboarded', icon: 'Package', blurb: 'A tool from a devvy-tool.json: its own form or web app, and a backend in any language (a command, a service or a container).' },
};

export const newUserTool = (kind: UserToolKind = 'script'): UserToolDef => {
  const base: UserToolDef = {
    id: `my-${Math.random().toString(36).slice(2, 8)}`, kind, name: 'Untitled tool', description: '',
    inputLanguage: 'plaintext', outputLanguage: 'plaintext', options: [], code: kind === 'script' ? TEMPLATE : '',
  };
  // A tool you make yourself may reach the address you typed; an imported one starts without (format.ts).
  if (kind === 'http') return { ...base, outputLanguage: 'json', allowNetwork: true, http: { method: 'POST', url: 'https://api.example.com/run', headers: [{ name: 'Accept', value: 'application/json' }], body: '{ "text": {{input | json}} }', timeoutSeconds: 30 } };
  if (kind === 'webapp') return { ...base, allowNetwork: true, webapp: { url: 'https://', bridge: false } };
  return base;
};

/** The variables a custom tool gets: secret ones only when it was allowed them. */
export function toolVars(def: Pick<UserToolDef, 'allowSecrets'>, secrets = def.allowSecrets): Record<string, string> {
  return Object.fromEntries(activeVars(useStore.getState()).filter((v) => v.key && (secrets || !v.secret) && valueOf(v) !== undefined).map((v) => [v.key, valueOf(v)!]));
}
const secretNames = () => new Set(activeVars(useStore.getState()).filter((v) => v.secret).map((v) => v.key));

/** Run an HTTP tool once: build its request, send it (through the backend when it runs), map the reply. */
export async function runHttpTool(def: UserToolDef, input: string, options: Record<string, unknown>, signal: AbortSignal): Promise<{ text: string; json: boolean; logs: string[]; via: 'backend' | 'direct'; status: number; ms: number }> {
  if (!def.http) throw new Error('This HTTP tool has no request set up. Open it in the Tool Builder.');
  if (!def.allowNetwork) throw new Error('This tool may not use the network yet. It was imported: check where it sends your input, then turn on "Network access" for it in the Tool Builder.');
  if (def.allowSecrets && activeVars(useStore.getState()).some(secretPending)) await whenSecretsLoaded(5000);
  const vars = toolVars(def);
  const req = buildHttpRequest(def.http, { input, options, vars }, secretNames());
  const viaBackend = !HOSTED && useStore.getState().backendUp !== false;
  const backendSend = (body: unknown, sig: AbortSignal) => api.json<any>('POST', '/studio/http/send', body, sig);
  let res;
  try { res = await sendHttp(req, { viaBackend, backendSend }, signal); }
  catch (e) {
    if (!(e instanceof BackendDown)) throw e;
    res = await sendHttp(req, { viaBackend: false }, signal);
  }
  let value = mapReply(res, def.http);
  let logs: string[] = [];
  if (def.http.transform?.trim()) {
    const r = await runUserCode(def.http.transform, { input, options, vars, response: value }, { allowNetwork: false, signal });
    if (!r.ok) throw new Error(['Post-processing failed: ' + (r.error ?? ''), ...r.logs].join('\n'));
    logs = r.logs;
    return { text: r.text ?? '', json: !!r.json, logs, via: res.via, status: res.status, ms: res.ms };
  }
  value = value ?? '';
  return { ...asOutput(value), logs, via: res.via, status: res.status, ms: res.ms };
}

const webAppView = () => import('./WebAppView');

/** A user tool as a normal screen, so it gets the same workbench, search, tabs and favourites. */
export function toTool(def: UserToolDef): Tool {
  const kind = def.kind ?? 'script';
  const options: OptionSpec[] = def.options.map((o) =>
    o.kind === 'toggle' ? { id: o.id, label: o.label, kind: 'toggle', default: o.default === 'true' }
      : o.kind === 'number' ? { id: o.id, label: o.label, kind: 'number', default: Number(o.default ?? 0) }
        : { id: o.id, label: o.label, kind: 'text', default: o.default ?? '' });
  const base = { id: def.id, name: def.name || 'Untitled tool', description: def.description || 'Your own tool', category: 'my-tools' as const, icon: kind === 'script' ? 'Wrench' : KIND_INFO[kind].icon };
  if (kind === 'package' && def.pkg) return packageToTool(def, (id) => getTool(id)?.view);
  if (kind === 'webapp') return { ...base, view: webAppView };
  return {
    ...base,
    modes: [{
      id: def.id, name: def.name, inputs: [{ id: 'src', kind: 'code', language: def.inputLanguage }], options,
      run: async ({ input, opt, signal }) => {
        if (!input.src && !def.options.length) throw new Idle();
        if (kind === 'http') {
          const r = await runHttpTool(def, input.src ?? '', opt, signal);
          const main = { kind: 'code' as const, value: r.text, language: r.json ? 'json' : def.outputLanguage };
          return r.logs.length ? { kind: 'multi', parts: [{ title: 'Result', output: main }, { title: `Console (${r.logs.length})`, output: { kind: 'code', value: r.logs.join('\n') } }] } : main;
        }
        const vars = toolVars(def);
        const r = await runUserCode(def.code, { input: input.src ?? '', options: opt, vars }, { allowNetwork: def.allowNetwork, signal });
        if (!r.ok) throw new Error([r.error, ...r.logs].filter(Boolean).join('\n'));
        const main = { kind: 'code' as const, value: r.text ?? '', language: r.json ? 'json' : def.outputLanguage };
        return r.logs.length ? { kind: 'multi', parts: [{ title: 'Result', output: main }, { title: `Console (${r.logs.length})`, output: { kind: 'code', value: r.logs.join('\n') } }] } : main;
      },
    }],
  };
}
