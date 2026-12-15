/**
 * AI authoring and explanations (optional, off unless the host turns them on).
 *
 *   writeSuite(description)  → a suite YAML in Dmeter's short form, checked with the suite reader and
 *                              repaired once if the reader finds a problem;
 *   explainRun(tick, …)      → a short performance engineer's read of a finished run, built on the
 *                              rule-based insights and the comparison (numbers, not raw requests).
 *
 * The model is behind a small provider interface: Claude through the Anthropic API (here), or another
 * the host supplies (VS Code's language models). What is sent: the description, or the run's aggregate
 * numbers (row names, percentiles, errors, insights). Never secrets, request bodies or responses.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { Comparison } from '../run/compare';
import type { Insight } from '../run/insights';
import type { SessionTick } from '../run/session';
import { loadQpt } from '../suite/qpt';

export interface AiProvider { name: string; complete(system: string, user: string): Promise<string> }

export class AiError extends Error {}

export const DEFAULT_MODEL = 'claude-opus-5-5';

/** Claude through the Anthropic API. Credentials: the key given, else the SDK's own (ANTHROPIC_API_KEY, `ant auth login`). */
export function anthropicProvider(o: { apiKey?: string; model?: string } = {}): AiProvider {
  const client = new Anthropic(o.apiKey ? { apiKey: o.apiKey } : {});
  const model = o.model || DEFAULT_MODEL;
  return {
    name: `Claude (${model})`,
    async complete(system, user) {
      let res;
      try {
        res = await client.beta.messages.create({
          model, max_tokens: 16000, system,
          output_config: { effort: 'medium' },
          // A declined request is re-run on a fallback model chosen by the API, inside the same call.
          betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
          messages: [{ role: 'user', content: user }],
        });
      } catch (e) {
        if (e instanceof Anthropic.AuthenticationError) throw new AiError('The Claude API key is not valid. Set it again with "Dmeter: Set Claude API Key".');
        if (e instanceof Anthropic.RateLimitError) throw new AiError('Claude is rate limited right now; try again in a minute.');
        if (e instanceof Anthropic.BadRequestError) throw new AiError(`Claude refused the request: ${e.message}`);
        if (e instanceof Anthropic.APIError) throw new AiError(`Claude API error ${e.status ?? ''}: ${e.message}`);
        throw new AiError(`Could not reach Claude: ${(e as Error).message}`);
      }
      if (res.stop_reason === 'refusal') throw new AiError('Claude declined this request.');
      const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim();
      if (!text) throw new AiError('Claude returned no text.');
      return text;
    },
  };
}

/* ---------- authoring ---------- */

export const SUITE_SYSTEM = `You write load tests for Dmeter as a YAML test suite in its short form. Reply with the YAML only, in one \`\`\`yaml block, then nothing else.

The short form:
name: <test name>
users: <people at the same time>        # default for every step
repeat: <journeys per person>
steps:                                  # in order; every step and the whole journey are timed
  - GET https://host/path               # a request line: METHOD URL [JSON body]
  - POST https://host/login {"user": "demo"}
  - parallel:                           # steps that run at the same time
      - GET https://host/a
      - GET https://host/b
  - request: GET https://host/search?q=x   # the long form of one step, with options:
    users: 50                           # users for this step
    repeat: 3                           # times per journey
    wait: 1                             # seconds of think time after each repeat
    on: us-east=60, eu-west=40          # load nodes (names or labels) with shares; omit to run locally
    headers: { Authorization: "Bearer \${TOKEN}" }
  - run: file.k6.js | plan.jmx | step.py | step.sh   # only if the user mentions such a file
  - python: function_name               # only if the user mentions Python code
  - browser: https://host/              # open the page in a real browser and time it
thresholds:                             # pass/fail, k6 syntax
  "step{step:POST /login}": ["p(95)<800"]   # a step is named after its request line, e.g. "POST /login"
  http_req_failed: ["rate<0.01"]
Several journeys: workflows: { <key>: { users, repeat, steps: [...] } } instead of top-level steps; tags in a comment on the workflow line (checkout:  # smoke, load).

Rules: use only URLs, hosts and paths the user gives or clearly implies; if none, use https://test.example.com. Never invent secrets: refer to them as \${NAME}. Keep the load modest unless asked (users 5-20, repeat 5-10). Add thresholds that match the user's goals, otherwise p(95)<800 on the key step and rate<0.01 errors. Comments only where they help.`;

function yamlOf(text: string): string {
  const m = /```(?:ya?ml)?\s*\n([\s\S]*?)```/.exec(text);
  return (m ? m[1] : text).trim() + '\n';
}

/** A suite from a description; checked by the suite reader, repaired once if it finds a problem. */
export async function writeSuite(ai: AiProvider, description: string, file = 'generated.suite.yml'): Promise<{ yaml: string; notes: string[] }> {
  if (!description.trim()) throw new AiError('Describe the test first.');
  let yaml = yamlOf(await ai.complete(SUITE_SYSTEM, description.trim()));
  for (let attempt = 0; ; attempt++) {
    try {
      const s = loadQpt(yaml, file);
      return { yaml, notes: s.notes };
    } catch (e) {
      if (attempt >= 1) throw new AiError(`The generated suite has a problem: ${(e as Error).message}`);
      yaml = yamlOf(await ai.complete(SUITE_SYSTEM, `${description.trim()}\n\nYour previous suite:\n\`\`\`yaml\n${yaml}\`\`\`\nDmeter could not read it: ${(e as Error).message}\nReply with the corrected suite.`));
    }
  }
}

/* ---------- explanations ---------- */

export const EXPLAIN_SYSTEM = `You are a senior performance engineer reading the results of a load test run with Dmeter (k6). Explain them to a developer in plain words: what happened, where the time goes, what is wrong or at risk, and the 2-4 most useful next steps (what to check or change in the system, and what to test next). Be specific with the numbers given; do not invent numbers, endpoints or causes you cannot see, and say when the data cannot tell. Times are milliseconds. Use short Markdown: a one-sentence verdict, then "What we see" and "Next steps" as bullet lists. Under 250 words.`;

/** The numbers a model needs, not the run's raw data. */
export function runDigest(t: SessionTick, insights: Insight[], cmp?: Comparison | null): string {
  const r = (x: number | null | undefined) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 10) / 10 : null);
  const st = t.stats;
  const rows = st.rows.filter((x) => x.count > 0).sort((a, b) => (b.p95 ?? 0) - (a.p95 ?? 0)).slice(0, 40)
    .map((x) => ({ name: x.label, kind: x.kind, count: x.count, avg: r(x.avg), p50: r(x.med), p95: r(x.p95), p99: r(x.p99), max: r(x.max), errPct: r(x.errPct), perSec: r(x.rps) }));
  const digest = {
    test: t.name, state: t.state, message: t.message, where: t.mode, durationSec: r(st.elapsed), peakUsers: st.vusMax,
    total: { requests: st.count, perSec: r(st.rps), avg: r(st.avg), p95: r(st.p95), errPct: r(st.errPct) },
    checks: st.checks, thresholds: t.thresholds, rows,
    overTime: { users: st.series.vus.slice(0, 120), perSec: st.series.rps.map(r).slice(0, 120), avg: st.series.avg.map(r).slice(0, 120), errPct: st.series.errPct.map(r).slice(0, 120) },
    nodes: st.nodes.map((n) => ({ source: n.source, requests: n.count, errors: n.errors, perSec: r(n.rps), avg: r(n.avg), p95: r(n.p95) })),
    errors: st.errorRows.slice(0, 15),
    insights: insights.map((i) => `${i.level}: ${i.title}. ${i.detail}`),
    comparison: cmp ? { against: cmp.baseStartedAt, worse: cmp.slower, better: cmp.faster, rows: cmp.rows.filter((x) => x.verdict !== 'same').slice(0, 20).map((x) => ({ name: x.label, verdict: x.verdict, p95Before: r(x.base?.p95), p95Now: r(x.cur?.p95), errBefore: r(x.base?.errPct), errNow: r(x.cur?.errPct) })) } : null,
  };
  return JSON.stringify(digest);
}

export async function explainRun(ai: AiProvider, t: SessionTick, insights: Insight[], cmp?: Comparison | null): Promise<string> {
  return ai.complete(EXPLAIN_SYSTEM, `Results of the run (JSON):\n${runDigest(t, insights, cmp)}`);
}
