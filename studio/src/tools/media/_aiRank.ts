/**
 * "Rank with AI" for Auto clips: an opt-in second opinion from the AI service the user already set up for
 * workflow AI steps (a secret variable ANTHROPIC_API_KEY or OPENAI_API_KEY in the active environment). Only the
 * candidates' transcript text is sent, and only when the user presses the button; without a key the button is
 * not offered and everything stays on this computer.
 */
import type { ApiClient } from '~/platform/api';
import { valueOf } from '~/core/secretValues';
import { activeVars, useStore } from '~/state/store';
import type { Candidate } from './_speech';

export interface AiKey { provider: 'anthropic' | 'openai'; key: string; label: string }

/** The AI key from the active environment, the way the workflow AI step finds it. */
export function aiKey(): AiKey | null {
  const vars = activeVars(useStore.getState());
  const get = (name: string) => { const v = vars.find((x) => x.key === name); return (v ? valueOf(v) ?? '' : '').trim(); };
  const a = get('ANTHROPIC_API_KEY');
  if (a) return { provider: 'anthropic', key: a, label: 'Anthropic (ANTHROPIC_API_KEY)' };
  const o = get('OPENAI_API_KEY');
  if (o) return { provider: 'openai', key: o, label: 'OpenAI (OPENAI_API_KEY)' };
  return null;
}

export const MAX_TEXT = 900;

export function rankPrompt(cands: Candidate[], topics: string[]): string {
  const list = cands.map((c) => ({ id: c.id, seconds: Math.round(c.duration), text: c.text.length > MAX_TEXT ? `${c.text.slice(0, MAX_TEXT)}...` : c.text }));
  return [
    'These are candidate short clips (for Reels, TikTok or YouTube Shorts) cut from one long recording.',
    'Rank them from the one most likely to hold a viewer to the least. Judge the opening hook, whether the clip makes sense on its own, and how interesting or useful it is.',
    topics.length ? `The creator cares most about: ${topics.join(', ')}.` : '',
    'Reply with JSON: {"ranking": [{"id": "...", "reason": "one short sentence"}]}, every id exactly once.',
    '', JSON.stringify(list),
  ].filter((l) => l !== '').join('\n');
}

/** Apply a reply: candidates in the AI's order (any it left out keep their order at the end), each with its reason. */
export function applyRanking(cands: Candidate[], reply: unknown): { ordered: Candidate[]; reasons: Record<string, string> } {
  const ranking = (reply as { ranking?: unknown })?.ranking;
  if (!Array.isArray(ranking)) throw new Error('The AI did not send a ranking.');
  const byId = new Map(cands.map((c) => [c.id, c]));
  const ordered: Candidate[] = [], reasons: Record<string, string> = {};
  for (const r of ranking) {
    const id = String((r as { id?: unknown })?.id ?? '');
    const c = byId.get(id);
    if (!c || ordered.includes(c)) continue;
    ordered.push(c);
    const why = String((r as { reason?: unknown })?.reason ?? '').trim();
    if (why) reasons[id] = why.slice(0, 200);
  }
  for (const c of cands) if (!ordered.includes(c)) ordered.push(c);
  return { ordered, reasons };
}

/** Ask the AI. The request goes through the engine's HTTP proxy, as workflow AI steps do. */
export async function rankWithAi(api: ApiClient, key: AiKey, cands: Candidate[], topics: string[], signal: AbortSignal) {
  const [{ buildAiRequest, readAiReply, parseJsonReply, AI_DEFAULTS }, { sendViaBackend }] = await Promise.all([import('~/workflows/steps/ai'), import('~/workflows/steps/http')]);
  const req = buildAiRequest({ provider: key.provider, model: AI_DEFAULTS[key.provider].model, apiKey: key.key, prompt: rankPrompt(cands, topics),
    maxTokens: 1500, json: true, timeoutS: 120, temperature: 0 });
  const res = await sendViaBackend({ api } as Parameters<typeof sendViaBackend>[0], req, signal);
  if (res.status >= 400) throw new Error(`The AI service answered ${res.status}. Check the key in your environment.`);
  return applyRanking(cands, parseJsonReply(readAiReply(key.provider, JSON.parse(res.body)).text));
}
