/**
 * Trust for onboarded tools that run something outside the app's sandbox (a command, a local or
 * remote HTTP service, a container). The first run asks the person, showing what will run: the
 * publisher, the command, the hosts it may reach and the secrets it gets. What they accepted is kept
 * as a fingerprint of exactly those fields, so any change to them asks again.
 *
 * Tools run by the local engine are trusted in the engine (it refuses to run them otherwise; the
 * fingerprint is the engine's own, computed by the same rules in backend/studio/toolhost.py). A
 * remote HTTP tool called straight from the browser (the hosted web app) is trusted on this device.
 */
import { stableStringify, trustMaterial, trustSummary, needsTrust, type Manifest } from './manifest.mjs';

const KEY = 'devvy-tool-trust';

/** sha256 of the fields a person trusts, hex. Equal to the engine's fingerprint for the same manifest. */
export async function fingerprint(m: Manifest): Promise<string> {
  const data = new TextEncoder().encode(stableStringify(trustMaterial(m)));
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

const read = (): Record<string, string> => {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
};

/** Whether this device trusts the tool as it is now. Tools that run nothing outside the sandbox need no trust. */
export async function trustedHere(m: Manifest): Promise<boolean> {
  if (!needsTrust(m)) return true;
  return read()[m.id] === await fingerprint(m);
}

export async function trustHere(m: Manifest): Promise<void> {
  const all = read();
  all[m.id] = await fingerprint(m);
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* storage blocked: asked again next time */ }
}

export function forgetTrust(id: string): void {
  const all = read();
  delete all[id];
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* ignore */ }
}

/** The words of the trust prompt. */
export function trustPrompt(m: Manifest, changed = false): { title: string; body: string; confirmLabel: string } {
  const lines = trustSummary(m).map((l) => `${l.label}: ${l.value}`);
  return {
    title: changed ? `"${m.name}" changed since you trusted it` : `Run "${m.name}" on this computer?`,
    body: [
      changed ? 'What it runs, the hosts it reaches or the secrets it gets are different now. Check them again.' : 'This tool runs a program or calls a service outside Devvy\'s sandbox. Only run tools from people you trust.',
      '',
      ...lines,
    ].join('\n'),
    confirmLabel: 'Trust and run',
  };
}
