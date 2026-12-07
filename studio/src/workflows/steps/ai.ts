/**
 * AI step: send a prompt (with the upstream value in it) to a language model and output the reply.
 *
 * Providers: Anthropic, OpenAI, any OpenAI-compatible server (OpenRouter, Groq, LM Studio, vLLM...)
 * and Ollama on this computer. The request goes the same way as the API request step (host.http,
 * else the backend's HTTP proxy), so browser CORS rules do not apply.
 *
 * The API key is never stored in the step: the API key field must be a {{env.NAME}} template, and
 * when it is empty the provider's usual variable is read (ANTHROPIC_API_KEY, OPENAI_API_KEY).
 * Secret variables reach the step only when the workflow may use them (Use secret variables).
 */
import { resolveTemplate, type EvalInfo } from '../expr';
import { toText } from '../values';
import { sendViaBackend } from './http';
import { choice, type HttpRequest, type StepContext, type StepKind } from './types';

export type AiProvider = 'anthropic' | 'openai' | 'openai-compatible' | 'ollama';

export const AI_DEFAULTS: Record<AiProvider, { model: string; baseUrl: string; keyVar: string }> = {
  anthropic: { model: 'claude-sonnet-5-5', baseUrl: 'https://api.anthropic.com', keyVar: 'ANTHROPIC_API_KEY' },
  openai: { model: 'gpt-4o-mini', baseUrl: 'https://api.openai.com/v1', keyVar: 'OPENAI_API_KEY' },
  'openai-compatible': { model: '', baseUrl: '', keyVar: 'AI_API_KEY' },
  ollama: { model: 'llama3.1', baseUrl: 'http://localhost:11434', keyVar: '' },
};

const JSON_RULE = 'Reply with one valid JSON value only: no prose, no code fences.';

export interface AiCall {
  provider: AiProvider; model: string; baseUrl?: string; apiKey?: string;
  system?: string; prompt: string; temperature?: number; maxTokens: number; json: boolean; timeoutS: number;
}

const trimSlash = (u: string) => u.replace(/\/+$/, '');

/** The HTTP request for one prompt, per provider. */
export function buildAiRequest(c: AiCall): HttpRequest {
  const base = trimSlash(c.baseUrl || AI_DEFAULTS[c.provider].baseUrl);
  const system = [c.system?.trim(), c.json ? JSON_RULE : ''].filter(Boolean).join('\n\n');
  const temp = c.temperature === undefined || Number.isNaN(c.temperature) ? {} : { temperature: c.temperature };
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
  let url: string, body: Record<string, unknown>;
  if (c.provider === 'anthropic') {
    url = `${base}/v1/messages`;
    if (c.apiKey) headers['x-api-key'] = c.apiKey;
    headers['anthropic-version'] = '2023-06-01';
    // Lets the request go straight from a browser when there is no backend.
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
    body = { model: c.model, max_tokens: c.maxTokens, ...(system ? { system } : {}), messages: [{ role: 'user', content: c.prompt }], ...temp };
  } else if (c.provider === 'ollama') {
    url = `${base}/api/chat`;
    if (c.apiKey) headers.Authorization = `Bearer ${c.apiKey}`;
    const messages = [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content: c.prompt }];
    body = { model: c.model, messages, stream: false, options: { num_predict: c.maxTokens, ...temp }, ...(c.json ? { format: 'json' } : {}) };
  } else {
    if (!base) throw new Error('Enter the base URL of the OpenAI-compatible server, for example https://openrouter.ai/api/v1.');
    url = `${base}/chat/completions`;
    if (c.apiKey) headers.Authorization = `Bearer ${c.apiKey}`;
    const messages = [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content: c.prompt }];
    body = c.provider === 'openai'
      ? { model: c.model, messages, max_completion_tokens: c.maxTokens, ...temp, ...(c.json ? { response_format: { type: 'json_object' } } : {}) }
      : { model: c.model, messages, max_tokens: c.maxTokens, ...temp };
  }
  return { method: 'POST', url, headers, body: JSON.stringify(body), timeoutS: c.timeoutS, followRedirects: true, verifyTls: true };
}

export interface AiReply { text: string; usage: { input?: number; output?: number; total?: number }; model?: string; stop?: string }

/** The text and token counts from a provider's answer. */
export function readAiReply(provider: AiProvider, j: any): AiReply {
  if (provider === 'anthropic') {
    const text = (Array.isArray(j?.content) ? j.content : []).filter((b: any) => b?.type === 'text').map((b: any) => b.text).join('');
    const u = j?.usage ?? {};
    return { text, usage: { input: u.input_tokens, output: u.output_tokens, total: (u.input_tokens ?? 0) + (u.output_tokens ?? 0) }, model: j?.model, stop: j?.stop_reason };
  }
  if (provider === 'ollama') {
    return { text: j?.message?.content ?? '', usage: { input: j?.prompt_eval_count, output: j?.eval_count, total: (j?.prompt_eval_count ?? 0) + (j?.eval_count ?? 0) }, model: j?.model, stop: j?.done_reason };
  }
  const c = j?.choices?.[0];
  const content = c?.message?.content;
  const text = typeof content === 'string' ? content : Array.isArray(content) ? content.map((p: any) => p?.text ?? '').join('') : '';
  const u = j?.usage ?? {};
  return { text, usage: { input: u.prompt_tokens, output: u.completion_tokens, total: u.total_tokens }, model: j?.model, stop: c?.finish_reason };
}

/** JSON from a reply, tolerating a ```json fence or a sentence around it. */
export function parseJsonReply(text: string): unknown {
  const t = text.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
  const candidates = [fenced?.[1], t];
  const first = t.search(/[[{]/);
  if (first >= 0) candidates.push(t.slice(first, Math.max(t.lastIndexOf('}'), t.lastIndexOf(']')) + 1));
  for (const c of candidates) { if (!c?.trim()) continue; try { return JSON.parse(c.trim()); } catch { /* next */ } }
  throw new Error(`The reply is not valid JSON: ${t.slice(0, 200)}`);
}

function errorText(body: string): string {
  try { const j = JSON.parse(body); return toText(j?.error?.message ?? j?.error ?? j?.message ?? j?.detail ?? body); } catch { return body; }
}

const PROVIDERS = choice(['anthropic', 'Anthropic (Claude)'], ['openai', 'OpenAI'], ['openai-compatible', 'OpenAI-compatible (OpenRouter, Groq, LM Studio...)'], ['ollama', 'Ollama (on this computer)']);
const provOf = (s: Record<string, any>): AiProvider => (s.provider in AI_DEFAULTS ? s.provider : 'anthropic');

export const aiStep: StepKind = {
  kind: 'ai', label: 'AI prompt', group: 'ai', icon: 'Sparkles', feature: 'workflow-ai',
  description: 'Sends a prompt to an AI model (Anthropic, OpenAI, an OpenAI-compatible server or Ollama) with the upstream value in it, and outputs the reply as text, or as data with Reply as JSON. The API key comes from a secret variable.',
  settings: (step) => {
    const p = provOf(step.settings);
    const d = AI_DEFAULTS[p];
    return [
      { id: 'provider', label: 'Provider', kind: 'select', choices: PROVIDERS, default: 'anthropic' },
      { id: 'model', label: 'Model', kind: 'text', placeholder: d.model || 'model name, for example meta-llama/llama-3.1-8b-instruct', help: d.model ? `Empty uses ${d.model}.` : 'The model name the server expects.' },
      { id: 'baseUrl', label: 'Base URL', kind: 'text', placeholder: d.baseUrl || 'https://openrouter.ai/api/v1', showIf: (s) => s.provider === 'openai-compatible' || s.provider === 'ollama', help: baseUrlHelp(p) },
      { id: 'apiKey', label: 'API key', kind: 'text', secret: true, placeholder: d.keyVar ? `{{env.${d.keyVar}}}` : 'Not needed for Ollama', help: d.keyVar ? `Empty reads the secret variable ${d.keyVar}. Or write {{env.NAME}}. Turn on Use secret variables for this workflow.` : 'Usually not needed. Write {{env.NAME}} if your server wants one.' },
      { id: 'system', label: 'System prompt', kind: 'textarea', placeholder: 'You are a concise analyst.', help: 'Optional instructions that apply to the whole conversation.' },
      { id: 'prompt', label: 'Prompt', kind: 'textarea', raw: true, placeholder: 'Summarise these stories in five bullet points:\n\n{{input}}', help: '{{input}} is the value on the Input port. If the prompt does not use it, the input is added at the end. Other {{templates}} work too.' },
      { id: 'json', label: 'Reply as JSON', kind: 'toggle', default: false, help: 'Asks for JSON and parses the reply, so the next steps get data.' },
      { id: 'temperature', label: 'Temperature', kind: 'number', placeholder: 'Model default', help: 'Optional. 0 is focused, higher is more varied.' },
      { id: 'maxTokens', label: 'Max tokens', kind: 'number', default: 1024, help: 'The longest reply, in tokens.' },
      { id: 'timeout', label: 'Timeout', kind: 'number', default: 120, help: 'Seconds, up to 300.' },
    ];
  },
  create: () => ({ settings: { provider: 'anthropic', model: '', apiKey: '', system: '', prompt: '{{input}}', json: false, maxTokens: 1024, timeout: 120 } }),
  ports: () => ({
    inputs: [{ id: 'input', label: 'Input', type: 'any', hint: 'Read in the prompt as {{input}}' }],
    outputs: [
      { id: 'output', label: 'Reply', type: 'any', primary: true, hint: 'Text, or data with Reply as JSON' },
      { id: 'text', label: 'Text', type: 'text' }, { id: 'json', label: 'JSON', type: 'json' },
      { id: 'usage', label: 'Tokens used', type: 'json', hint: '{input, output, total}' },
    ],
  }),
  validate(step) {
    const errs: string[] = [];
    const key = String(step.settings.apiKey ?? '').trim();
    if (key && !key.includes('{{')) errs.push('Do not paste the API key here. Save it as a secret variable and write {{env.NAME}}, so it is never stored in the workflow.');
    if (step.settings.provider === 'openai-compatible' && !String(step.settings.baseUrl ?? '').trim()) errs.push('Enter the base URL of the OpenAI-compatible server.');
    if (step.settings.provider === 'openai-compatible' && !String(step.settings.model ?? '').trim()) errs.push('Enter the model name.');
    if (!String(step.settings.prompt ?? '').trim()) errs.push('Write the prompt.');
    return errs;
  },
  async run(ctx) {
    const s = ctx.settings;
    const provider = provOf(s);
    const d = AI_DEFAULTS[provider];
    const info: EvalInfo = { missing: new Set() };
    const input = ctx.inputs.input;
    const raw = String(s.prompt ?? '');
    let prompt = toText(resolveTemplate(raw, { ...ctx.scope, input, value: input }, info));
    if (input !== undefined && !/\{\{\s*(input|value)\b/.test(raw)) prompt = `${prompt.trim()}\n\n${toText(input)}`.trim();
    if (info.missing.size) ctx.log(`Unknown name${info.missing.size > 1 ? 's' : ''} in the prompt: ${[...info.missing].join(', ')}.`);
    if (!prompt.trim()) throw new Error('The prompt is empty.');

    let apiKey = String(s.apiKey ?? '').trim();
    if (!apiKey && d.keyVar) apiKey = ctx.host.env.find((v) => v.key === d.keyVar)?.value ?? '';
    if (!apiKey && (provider === 'anthropic' || provider === 'openai')) {
      throw new Error(`No API key. Create a secret variable named ${d.keyVar} in your environment, then turn on Use secret variables for this workflow.`);
    }
    const temperature = s.temperature === undefined || s.temperature === '' ? undefined : Number(s.temperature);
    const model = String(s.model ?? '').trim() || d.model;
    if (!model) throw new Error('Enter the model name.');
    const req = buildAiRequest({
      provider, model, baseUrl: String(s.baseUrl ?? '').trim(), apiKey, system: String(s.system ?? ''), prompt, temperature,
      maxTokens: Math.max(1, Math.round(Number(s.maxTokens) || 1024)), json: !!s.json, timeoutS: Math.min(300, Math.max(1, Number(s.timeout) || 120)),
    });
    ctx.log(`${provider} ${model}: ${prompt.length.toLocaleString()} characters of prompt.`);
    const send = ctx.host.http ?? ((r: HttpRequest, sig: AbortSignal) => sendViaBackend(ctx.host, r, sig));
    let res;
    try { res = await send(req, ctx.signal); } catch (e) {
      if (provider === 'ollama' && (e as Error)?.name !== 'AbortError') throw new Error(`Could not reach Ollama at ${req.url.replace(/\/api\/chat$/, '')}. Is it running? (${(e as Error).message})`);
      throw e;
    }
    if (res.status >= 400) throw new Error(`The AI service answered ${res.status}: ${errorText(res.body).slice(0, 400)}`);
    let j: unknown;
    try { j = JSON.parse(res.body); } catch { throw new Error(`The AI service sent something that is not JSON: ${res.body.slice(0, 200)}`); }
    const reply = readAiReply(provider, j);
    ctx.log(`Reply: ${reply.text.length.toLocaleString()} characters, ${reply.usage.input ?? '?'} tokens in, ${reply.usage.output ?? '?'} out${reply.stop ? ` (${reply.stop})` : ''}, ${Math.round(res.ms)} ms.`);
    if (reply.stop === 'max_tokens' || reply.stop === 'length') ctx.log('The reply hit the Max tokens limit and may be cut off.');
    const json = s.json ? parseJsonReply(reply.text) : undefined;
    return { output: s.json ? json : reply.text, text: reply.text, json, usage: reply.usage };
  },
};

function baseUrlHelp(p: AiProvider): string {
  return p === 'ollama' ? 'Empty uses http://localhost:11434.' : 'The server\'s OpenAI-style base URL, ending before /chat/completions.';
}
