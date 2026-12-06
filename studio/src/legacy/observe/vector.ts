/**
 * Vector's own API (api.enabled = true, default 127.0.0.1:8686): GET /health and GraphQL at
 * /graphql. Components and their counters are queried; live events use the same subscription
 * `vector tap` uses, over a WebSocket.
 */
import { authHeaders, baseUrl, EndpointError, send, sendJson, type Transport } from './transport';

export interface VectorComponent {
  id: string; type: string; kind: 'source' | 'transform' | 'sink';
  inputs: string[];
  receivedEvents: number | null; sentEvents: number | null; receivedBytes: number | null; sentBytes: number | null;
}
export interface VectorOverview { version: string; hostname: string; components: VectorComponent[]; at: number }

export const COMPONENTS_QUERY = `query DevvyComponents {
  meta { versionString hostname }
  components(first: 1000) {
    edges { node {
      __typename componentId componentType
      ... on Source { metrics { receivedBytesTotal { receivedBytesTotal } receivedEventsTotal { receivedEventsTotal } sentEventsTotal { sentEventsTotal } } }
      ... on Transform { inputs { componentId } metrics { receivedEventsTotal { receivedEventsTotal } sentEventsTotal { sentEventsTotal } } }
      ... on Sink { inputs { componentId } metrics { receivedEventsTotal { receivedEventsTotal } sentBytesTotal { sentBytesTotal } sentEventsTotal { sentEventsTotal } } }
    } }
  }
}`;

export const tapQuery = (limit: number, intervalMs: number) => `subscription DevvyTap($patterns: [String!]!) {
  outputEventsByComponentIdPatterns(outputsPatterns: $patterns, limit: ${Math.max(1, Math.floor(limit))}, interval: ${Math.max(100, Math.floor(intervalMs))}) {
    __typename
    ... on Log { componentId componentType componentKind message timestamp string(encoding: JSON) }
    ... on Metric { componentId componentType componentKind timestamp string(encoding: JSON) }
    ... on Trace { componentId componentType componentKind string(encoding: JSON) }
    ... on EventNotification { message }
  }
}`;

const num = (v: unknown): number | null => (v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));

export function parseComponents(data: any, at = Date.now()): VectorOverview {
  const nodes: any[] = (data?.components?.edges ?? []).map((e: any) => e?.node).filter(Boolean);
  const order = { source: 0, transform: 1, sink: 2 };
  const components = nodes.map((n): VectorComponent => {
    const m = n.metrics ?? {};
    return {
      id: n.componentId, type: n.componentType, kind: String(n.__typename ?? '').toLowerCase() as VectorComponent['kind'],
      inputs: (n.inputs ?? []).map((i: any) => i.componentId),
      receivedEvents: num(m.receivedEventsTotal?.receivedEventsTotal), sentEvents: num(m.sentEventsTotal?.sentEventsTotal),
      receivedBytes: num(m.receivedBytesTotal?.receivedBytesTotal), sentBytes: num(m.sentBytesTotal?.sentBytesTotal),
    };
  }).sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9) || a.id.localeCompare(b.id));
  return { version: data?.meta?.versionString ?? '', hostname: data?.meta?.hostname ?? '', components, at };
}

/** Events per second for each component between two polls. */
export function rates(prev: VectorOverview | null, cur: VectorOverview): Record<string, { inRate: number | null; outRate: number | null }> {
  const out: Record<string, { inRate: number | null; outRate: number | null }> = {};
  const secs = prev ? (cur.at - prev.at) / 1000 : 0;
  const before = new Map((prev?.components ?? []).map((c) => [c.id, c]));
  const rate = (a: number | null | undefined, b: number | null) => (secs > 0 && a !== null && a !== undefined && b !== null && b >= a ? (b - a) / secs : null);
  for (const c of cur.components) {
    const p = before.get(c.id);
    out[c.id] = { inRate: rate(p?.receivedEvents, c.receivedEvents), outRate: rate(p?.sentEvents, c.sentEvents) };
  }
  return out;
}

export function graphqlWsUrl(apiUrl: string): string {
  return `${baseUrl(apiUrl).replace(/^http/i, 'ws')}/graphql`;
}

export class Vector {
  readonly api: string;
  private headers: Record<string, string>;
  constructor(apiUrl: string, token?: string, private transport: Transport = {}) {
    this.api = baseUrl(apiUrl);
    this.headers = authHeaders(token);
  }
  async health(signal?: AbortSignal): Promise<boolean> {
    const res = await send({ url: `${this.api}/health`, headers: this.headers, signal, timeoutMs: 8000 }, this.transport);
    if (res.status === 404) throw new EndpointError('http', 'HTTP 404: this address has no /health. It does not look like the Vector API.', `${this.api}/health`, { status: 404, via: res.via });
    try { return res.status === 200 && JSON.parse(res.text)?.ok === true; } catch { return false; }
  }
  async graphql<T = any>(query: string, variables?: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    const { data } = await sendJson<any>({
      method: 'POST', url: `${this.api}/graphql`, headers: { ...this.headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }), signal,
    }, this.transport);
    if (data?.errors?.length && !data.data) throw new EndpointError('http', `GraphQL: ${data.errors.map((e: any) => e.message).join('; ')}`, `${this.api}/graphql`);
    return data.data as T;
  }
  async overview(signal?: AbortSignal): Promise<VectorOverview> {
    return parseComponents(await this.graphql(COMPONENTS_QUERY, undefined, signal));
  }
}

/* --------------------------------- live tap (WebSocket) -------------------------------- */

export interface TapEvent { kind: 'log' | 'metric' | 'trace' | 'notice'; componentId: string; componentType?: string; timestamp?: string; message?: string; json: string }

/** Shape one subscription payload into rows. */
export function parseTapPayload(payload: any): TapEvent[] {
  const list = payload?.data?.outputEventsByComponentIdPatterns;
  if (!Array.isArray(list)) return [];
  return list.map((e: any): TapEvent => {
    const kind = e.__typename === 'Log' ? 'log' : e.__typename === 'Metric' ? 'metric' : e.__typename === 'Trace' ? 'trace' : 'notice';
    return { kind, componentId: e.componentId ?? '', componentType: e.componentType, timestamp: e.timestamp ?? undefined, message: e.message ?? undefined, json: e.string ?? (e.message ? JSON.stringify({ message: e.message }) : '') };
  });
}

/**
 * The two GraphQL-over-WebSocket dialects. Vector answers `graphql-ws` (the older
 * subscriptions-transport-ws messages); `graphql-transport-ws` is the current one.
 */
export function wsMessages(protocol: string, id: string, query: string, variables: Record<string, unknown>) {
  const modern = protocol === 'graphql-transport-ws';
  return {
    init: JSON.stringify({ type: 'connection_init', payload: {} }),
    start: JSON.stringify({ id, type: modern ? 'subscribe' : 'start', payload: { query, variables } }),
    stop: JSON.stringify({ id, type: modern ? 'complete' : 'stop' }),
    /** What an incoming frame means. */
    read(raw: string): { type: 'ack' | 'data' | 'error' | 'done' | 'ping' | 'other'; payload?: any } {
      let m: any;
      try { m = JSON.parse(raw); } catch { return { type: 'other' }; }
      if (m.type === 'connection_ack') return { type: 'ack' };
      if (m.type === 'next' || m.type === 'data') return { type: 'data', payload: m.payload };
      if (m.type === 'error' || m.type === 'connection_error') return { type: 'error', payload: m.payload };
      if (m.type === 'complete') return { type: 'done' };
      if (m.type === 'ping') return { type: 'ping' };
      return { type: 'other' };
    },
  };
}

export interface TapHandle { close(): void }
/** Open a tap. `patterns` are component id globs, as for `vector tap` (["*"] for everything). */
export function openTap(apiUrl: string, patterns: string[], opts: { limit?: number; intervalMs?: number; onEvents: (e: TapEvent[]) => void; onState: (s: 'connecting' | 'open' | 'closed', error?: string) => void; WebSocketImpl?: typeof WebSocket }): TapHandle {
  const WS = opts.WebSocketImpl ?? WebSocket;
  const url = graphqlWsUrl(apiUrl);
  let ws: WebSocket;
  let closed = false;
  opts.onState('connecting');
  try { ws = new WS(url, ['graphql-ws', 'graphql-transport-ws']); }
  catch (e: any) { opts.onState('closed', e?.message ?? 'Could not open the WebSocket.'); return { close() {} }; }
  let msgs = wsMessages('graphql-ws', '1', tapQuery(opts.limit ?? 100, opts.intervalMs ?? 500), { patterns });
  let opened = false;
  ws.onopen = () => {
    msgs = wsMessages(ws.protocol || 'graphql-ws', '1', tapQuery(opts.limit ?? 100, opts.intervalMs ?? 500), { patterns });
    ws.send(msgs.init);
  };
  ws.onmessage = (ev) => {
    const m = msgs.read(String(ev.data));
    if (m.type === 'ack') { opened = true; ws.send(msgs.start); opts.onState('open'); }
    else if (m.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
    else if (m.type === 'data') {
      if (m.payload?.errors?.length) { opts.onState('closed', m.payload.errors.map((e: any) => e.message).join('; ')); closed = true; ws.close(); return; }
      const events = parseTapPayload(m.payload);
      if (events.length) opts.onEvents(events);
    } else if (m.type === 'error') {
      const p = m.payload;
      opts.onState('closed', Array.isArray(p) ? p.map((e: any) => e.message).join('; ') : p?.message ?? 'The subscription was refused.');
      closed = true; ws.close();
    }
  };
  ws.onerror = () => { /* onclose follows with the reason */ };
  ws.onclose = (ev) => {
    if (closed) return;
    closed = true;
    opts.onState('closed', opened ? (ev.reason || undefined) : `Could not open ${url}. Check that the Vector API is enabled and reachable from this machine.`);
  };
  return { close() { if (closed) return; closed = true; try { if (ws.readyState === 1) ws.send(msgs.stop); ws.close(); } catch { /* already closed */ } opts.onState('closed'); } };
}
