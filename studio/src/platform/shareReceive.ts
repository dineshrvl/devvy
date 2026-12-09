/**
 * The receiving end of a result shared as a link: https://app.thedevvy.com/open#d=… (platform/shareLink.ts).
 *
 * Decodes the fragment, checks it (size, shape, a built-in tool that exists and has that input), opens
 * the tool with that input and options, and removes the fragment from the address. The tab never runs
 * by itself (platform/shareHold.ts): the person checks the input and presses Run, so nothing that
 * reaches the network starts from a link. Nothing is fetched or stored to open it.
 *
 * Loaded by app-main only when the address has a share fragment.
 */
import { toast } from 'sonner';
import { findEntry, isBuiltInTool } from '~/core/registry';
import type { Mode, OptionSpec } from '~/core/types';
import { useStore } from '~/state/store';
import { checkPayload, MAX_UNPACKED, unpackFragment, type SharePayload } from './shareLink';
import { holdTab } from './shareHold';

export interface Received { slug: string; toolId: string; modeId: string; name: string; input: Record<string, string>; opt: Record<string, unknown> }

/** True for an address the receiver should look at: /open (or …/open/) with #d=… */
export function isShareAddress(loc: Pick<Location, 'pathname' | 'hash'>): boolean {
  return /(^|\/)open\/?$/.test(loc.pathname) && /^#d=/.test(loc.hash);
}

function optionOk(spec: OptionSpec, v: unknown): boolean {
  switch (spec.kind) {
    case 'text': return typeof v === 'string' && !spec.secret;
    case 'color': case 'date': return typeof v === 'string';
    case 'select': return typeof v === 'string' && spec.choices.some((c) => c.value === v);
    case 'toggle': return typeof v === 'boolean';
    case 'number': case 'range':
      return typeof v === 'number' && Number.isFinite(v) && (spec.min === undefined || v >= spec.min) && (spec.max === undefined || v <= spec.max);
  }
}

/**
 * What a payload opens, checked against the tools: a built-in tool's mode (no custom screens, none of
 * the user's own tools), only its text inputs and options, each of the right kind. Anything else is
 * dropped; a payload with nothing usable is refused.
 */
export function resolveShared(p: SharePayload): Received | { error: string } {
  const ok = checkPayload(p);
  if (!ok) return { error: 'This share link does not hold anything Devvy can open.' };
  const e = findEntry(ok.t);
  if (!e || !isBuiltInTool(e.tool.id) || e.tool.view || !e.tool.modes?.length) return { error: 'This share link is for a tool this version of Devvy does not have.' };
  const mode: Mode = e.mode ?? e.tool.modes[0];
  const input: Record<string, string> = {};
  let size = 0;
  for (const [k, v] of Object.entries(ok.i ?? {})) {
    if (!mode.inputs?.some((s) => s.id === k && s.kind === 'code')) continue;
    size += v.length;
    input[k] = v;
  }
  if (size > MAX_UNPACKED) return { error: 'This share link holds more than a tool takes from a link.' };
  const opt: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(ok.o ?? {})) {
    const spec = mode.options?.find((o) => o.id === k);
    if (spec && optionOk(spec, v)) opt[k] = v;
  }
  if (!Object.keys(input).length && !Object.keys(opt).length) return { error: 'This share link is empty.' };
  const name = e.mode && e.mode.name !== e.tool.name ? `${e.tool.name}: ${e.mode.name}` : e.tool.name;
  return { slug: ok.t, toolId: e.tool.id, modeId: mode.id, name, input, opt };
}

/** Open the shared input in its tool. Returns the tab id, or null (and a message) when the link is no good. */
export function receiveSharedLink(loc: Pick<Location, 'pathname' | 'hash' | 'search'> = window.location): string | null {
  if (!isShareAddress(loc)) return null;
  const hash = loc.hash;
  // Out of the address bar and the history entry first: a reload does not open it again.
  try { window.history.replaceState(null, '', `${loc.pathname.replace(/open\/?$/, '')}${loc.search}`); } catch { /* sandboxed */ }
  const u = unpackFragment(hash);
  const r = u.ok ? resolveShared(u.payload) : { error: u.error };
  if ('error' in r) { toast.error(r.error); return null; }
  const st = useStore.getState();
  st.openEntry(r.slug, { newTab: true });
  const tabId = useStore.getState().activeTabId;
  const tab = useStore.getState().tabs.find((t) => t.id === tabId);
  if (!tabId || tab?.toolId !== r.toolId) { toast.error('This tool could not be opened here.'); return null; }
  if (tab.modeId !== r.modeId) useStore.getState().setMode(tabId, r.modeId);
  holdTab(tabId);
  useStore.getState().patchValues(tabId, r.modeId, { input: r.input, opt: r.opt });
  toast.message(`Opened a shared ${r.name} input`, { description: 'Check it, then press Run. Nothing runs until you do.' });
  return tabId;
}
