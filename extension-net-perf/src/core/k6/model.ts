/**
 * The test builder's state: what the webview edits, what is saved next to a generated k6 script, and
 * what the script is generated from (generate.ts). Plain JSON, no secrets: a secret is only a name here;
 * its value lives in VS Code's SecretStorage and reaches k6 as an environment variable when it runs.
 */

export interface KV { name: string; value: string; enabled?: boolean }

export type Protocol = 'http' | 'graphql' | 'soap' | 'grpc' | 'ws' | 'scenario';

export type Auth =
  | { type: 'none' }
  | { type: 'bearer'; secret: string }
  | { type: 'basic'; username: string; secret: string }
  | { type: 'apikey'; name: string; in: 'header' | 'query'; secret: string };

export type Check =
  | { type: 'status'; value: string }            // "200", "2xx", "200,201"
  | { type: 'bodyContains'; value: string }
  | { type: 'bodyNotContains'; value: string }
  | { type: 'jsonPath'; path: string; op: 'equals' | 'exists' | 'contains'; value?: string }
  | { type: 'xpath'; path: string; op: 'equals' | 'exists' | 'contains'; value?: string }
  | { type: 'header'; name: string; value?: string }
  | { type: 'responseTime'; maxMs: number }
  | { type: 'noSoapFault' }
  | { type: 'graphqlNoErrors' }
  | { type: 'grpcStatus'; value: string };        // "OK" or a number

export interface Extract { var: string; from: 'json' | 'regex' | 'xpath' | 'header'; expr: string }

export interface Think { min: number; max: number }

export interface HttpBody {
  mode: 'none' | 'json' | 'form' | 'raw' | 'graphql' | 'soap';
  text?: string;
  form?: KV[];
  contentType?: string;
  graphql?: { query: string; variables?: string; operationName?: string };
  soap?: { version: '1.1' | '1.2'; action: string; envelope: string };
}

export interface HttpStep {
  type: 'http';
  name: string;
  method: string;
  url: string;
  query: KV[];
  headers: KV[];
  body: HttpBody;
  auth: Auth;
  checks: Check[];
  extract: Extract[];
  think?: Think;
}

export interface GrpcStep {
  type: 'grpc';
  name: string;
  /** host:port */
  address: string;
  plaintext: boolean;
  reflect: boolean;
  protoFiles: string[];
  importPaths: string[];
  /** package.Service/Method */
  method: string;
  /** The request message as JSON text. */
  message: string;
  metadata: KV[];
  timeout?: string;
  checks: Check[];
  extract: Extract[];
  think?: Think;
}

export interface WsStep {
  type: 'ws';
  name: string;
  url: string;
  headers: KV[];
  /** Messages sent once the socket opens, in order; with `expect`, wait for a message containing it (its round trip goes to ws_rtt). */
  messages: { send: string; expect?: string }[];
  /** How long each session stays open, at most. */
  sessionSeconds: number;
  checks: Check[];
  think?: Think;
}

export type Step = HttpStep | GrpcStep | WsStep;

export type Preset = 'smoke' | 'average' | 'stress' | 'spike' | 'soak' | 'breakpoint' | 'constant-rps' | 'per-vu-iterations' | 'shared-iterations' | 'custom';

export interface Stage { duration: string; target: number }

export interface LoadProfile {
  preset: Preset;
  vus: number;
  duration: string;
  iterations: number;
  rate: number;
  timeUnit: string;
  preAllocatedVUs: number;
  maxVUs: number;
  stages: Stage[];
  gracefulStop: string;
}

export interface Threshold { metric: string; expr: string; abortOnFail?: boolean }

export interface TestOptions {
  insecureSkipTLSVerify?: boolean;
  userAgent?: string;
  discardResponseBodies?: boolean;
  noConnectionReuse?: boolean;
  /** Wrap each step in a k6 group named after it. */
  groups?: boolean;
}

export interface TestSpec {
  version: 1;
  name: string;
  protocol: Protocol;
  steps: Step[];
  load: LoadProfile;
  thresholds: Threshold[];
  /** Non-secret variables: defaults written into the script (__ENV.NAME || 'value'), overridable with -e. */
  env: KV[];
  /** Names of secrets: read from __ENV only, values kept in SecretStorage, never written to the script. */
  secrets: string[];
  options: TestOptions;
}

export const SPEC_MARK = '// devvy-perf-spec: ';

export function blankHttp(url = 'https://example.com/'): HttpStep {
  return { type: 'http', name: 'Request', method: 'GET', url, query: [], headers: [], body: { mode: 'none' }, auth: { type: 'none' }, checks: [{ type: 'status', value: '2xx' }], extract: [] };
}

export function blankStep(p: Protocol): Step {
  switch (p) {
    case 'graphql': return { ...blankHttp('https://example.com/graphql'), name: 'GraphQL query', method: 'POST', body: { mode: 'graphql', graphql: { query: 'query {\n  __typename\n}', variables: '{}' } }, checks: [{ type: 'status', value: '200' }, { type: 'graphqlNoErrors' }] };
    case 'soap': return { ...blankHttp('https://example.com/soap'), name: 'SOAP call', method: 'POST', body: { mode: 'soap', soap: { version: '1.1', action: '', envelope: '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">\n  <soap:Body>\n  </soap:Body>\n</soap:Envelope>' } }, checks: [{ type: 'status', value: '200' }, { type: 'noSoapFault' }] };
    case 'grpc': return { type: 'grpc', name: 'gRPC call', address: 'grpcb.in:9001', plaintext: false, reflect: true, protoFiles: [], importPaths: [], method: '', message: '{}', metadata: [], timeout: '10s', checks: [{ type: 'grpcStatus', value: 'OK' }], extract: [] };
    case 'ws': return { type: 'ws', name: 'WebSocket', url: 'wss://example.com/socket', headers: [], messages: [{ send: 'ping', expect: '' }], sessionSeconds: 5, checks: [{ type: 'status', value: '101' }] };
    default: return blankHttp();
  }
}

export function newSpec(p: Protocol = 'http', name = ''): TestSpec {
  return {
    version: 1, name: name || { http: 'REST API test', graphql: 'GraphQL test', soap: 'SOAP test', grpc: 'gRPC test', ws: 'WebSocket test', scenario: 'Scenario' }[p],
    protocol: p, steps: [blankStep(p === 'scenario' ? 'http' : p)],
    load: { preset: 'smoke', vus: 1, duration: '30s', iterations: 10, rate: 10, timeUnit: '1s', preAllocatedVUs: 10, maxVUs: 50, stages: [], gracefulStop: '30s' },
    thresholds: [], env: [], secrets: [], options: { groups: p === 'scenario' },
  };
}

/** Fill the gaps of a spec read from a file or a webview, so the generator never meets undefined. */
export function normalizeSpec(raw: unknown): TestSpec {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<TestSpec>;
  const base = newSpec((s.protocol as Protocol) || 'http');
  const arr = <T>(v: unknown, d: T[] = []): T[] => (Array.isArray(v) ? (v as T[]) : d);
  return {
    version: 1,
    name: typeof s.name === 'string' && s.name ? s.name : base.name,
    protocol: base.protocol,
    steps: arr<Step>(s.steps, base.steps).map(normalizeStep),
    load: { ...base.load, ...(s.load ?? {}), stages: arr((s.load as LoadProfile | undefined)?.stages) },
    thresholds: arr(s.thresholds),
    env: arr(s.env),
    secrets: arr<string>(s.secrets).filter((x) => typeof x === 'string'),
    options: { ...(s.options ?? {}) },
  };
}

function normalizeStep(st: Step): Step {
  const a = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  if (st?.type === 'grpc') return { ...blankStep('grpc') as GrpcStep, ...st, protoFiles: a(st.protoFiles), importPaths: a(st.importPaths), metadata: a(st.metadata), checks: a(st.checks), extract: a(st.extract) };
  if (st?.type === 'ws') return { ...blankStep('ws') as WsStep, ...st, headers: a(st.headers), messages: a(st.messages), checks: a(st.checks) };
  const h = (st ?? {}) as Partial<HttpStep>;
  return { ...blankHttp(), ...h, type: 'http', query: a(h.query), headers: a(h.headers), checks: a(h.checks), extract: a(h.extract), body: { mode: 'none', ...(h.body ?? {}) }, auth: h.auth ?? { type: 'none' } };
}

/** A name usable as an environment variable: letters, digits and underscores, not starting with a digit. */
export function envName(s: string): string {
  const n = s.trim().replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1');
  return n || 'VAR';
}
