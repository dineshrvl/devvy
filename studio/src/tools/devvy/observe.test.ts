import { describe, expect, it, vi } from 'vitest';
import { authHeaders, baseUrl, EndpointError, explain, send, sendJson } from '@/observe/transport';
import { KafkaRest, decodePayload, filterMessages, produceConfirmation, startOffsets, toCsv, toNdjson, type KafkaMessage } from '@/observe/kafka';
import { buildSearch, fieldsOf, histogramInterval, levelOf, parseSearch, relativeMs, rowsToCsv } from '@/observe/elastic';
import { parseComponents, parseTapPayload, rates, wsMessages, graphqlWsUrl, tapQuery } from '@/observe/vector';

const b64 = (s: string) => btoa(s);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
/** A proxy reply as the backend's /studio/http/send gives it. */
const proxied = (body: unknown, status = 200) => json({ status, headers: [['Content-Type', 'application/json']], body: b64(typeof body === 'string' ? body : JSON.stringify(body)) });

describe('transport', () => {
  it('builds the Authorization header from the token field', () => {
    expect(authHeaders('')).toEqual({});
    expect(authHeaders('abc')).toEqual({ Authorization: 'Bearer abc' });
    expect(authHeaders('ApiKey Zm9v')).toEqual({ Authorization: 'ApiKey Zm9v' });
    expect(authHeaders('elastic:s3cret')).toEqual({ Authorization: `Basic ${b64('elastic:s3cret')}` });
    expect(baseUrl('localhost:8082/')).toBe('http://localhost:8082');
  });

  it('goes through the backend proxy when it answers', async () => {
    const f = vi.fn(async () => proxied({ ok: true }));
    const { data, res } = await sendJson({ url: 'http://kafka:8082/topics', headers: { A: 'b' } }, { fetch: f, backendUrl: 'http://b' });
    expect(data).toEqual({ ok: true });
    expect(res.via).toBe('backend');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://b/api/studio/http/send');
    expect(JSON.parse(String(init.body))).toMatchObject({ method: 'GET', url: 'http://kafka:8082/topics', headers: { A: 'b' } });
  });

  it('falls back to the browser when the backend is down, and names a blocked cross-origin read', async () => {
    const f = vi.fn(async (url: string) => { if (url.startsWith('http://b/')) throw new TypeError('Failed to fetch'); return json(['a']); });
    const r = await send({ url: 'http://kafka:8082/topics' }, { fetch: f, backendUrl: 'http://b' });
    expect(r.via).toBe('browser');
    const dead = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    const err = await send({ url: 'http://kafka:8082/topics' }, { fetch: dead, backendUrl: 'http://b' }).catch((e) => e);
    expect(err).toBeInstanceOf(EndpointError);
    expect(err.kind).toBe('blocked');
    expect(explain(err, 'Kafka').steps.join(' ')).toMatch(/CORS/);
  });

  it('reports what the proxy could not reach and HTTP errors with the server message', async () => {
    const down = vi.fn(async () => json({ detail: 'Could not connect: refused' }, 502));
    const e1 = await send({ url: 'http://x:1/' }, { fetch: down, backendUrl: 'http://b' }).catch((e) => e);
    expect(e1.kind).toBe('unreachable');
    expect(e1.message).toContain('refused');
    const unauth = vi.fn(async () => proxied({ error: { reason: 'missing authentication credentials' } }, 401));
    const e2 = await sendJson({ url: 'http://es:9200/' }, { fetch: unauth, backendUrl: 'http://b' }).catch((e) => e);
    expect(e2.status).toBe(401);
    expect(e2.message).toContain('missing authentication');
    expect(explain(e2, 'Elasticsearch').steps[0]).toMatch(/credentials/);
    await expect(send({ url: 'kafka:9092' })).rejects.toMatchObject({ kind: 'config' });
  });

  it('passes on that the proxy cut a large body short, and does not read it as JSON', async () => {
    const cut = vi.fn(async () => json({ status: 200, headers: [], body: b64('[{"a":1},{"a"'), truncated: true }));
    const r = await send({ url: 'http://es:9200/_search' }, { fetch: cut, backendUrl: 'http://b' });
    expect(r.truncated).toBe(true);
    const e = await sendJson({ url: 'http://es:9200/_search' }, { fetch: cut, backendUrl: 'http://b' }).catch((x) => x);
    expect(e).toBeInstanceOf(EndpointError);
    expect(e.message).toMatch(/larger than 25 MB.*cut it short/);
    expect(explain(e, 'Elasticsearch').detail).toMatch(/cut it short/);
    const whole = await send({ url: 'http://es:9200/' }, { fetch: vi.fn(async () => proxied({ ok: 1 })), backendUrl: 'http://b' });
    expect(whole.truncated).toBeUndefined();
  });
});

describe('kafka', () => {
  it('decodes keys and values', () => {
    expect(decodePayload(null).format).toBe('null');
    expect(decodePayload(b64('{"a":1}'))).toMatchObject({ format: 'json', json: { a: 1 }, bytes: 7 });
    expect(decodePayload(b64('order-7'))).toMatchObject({ format: 'text', text: 'order-7' });
    const framed = btoa(String.fromCharCode(0, 0, 0, 0, 42, 6, 102, 111, 111, 255));
    expect(decodePayload(framed)).toMatchObject({ format: 'avro', schemaId: 42 });
    expect(decodePayload(btoa(String.fromCharCode(255, 254, 1, 2)))).toMatchObject({ format: 'binary', text: 'ff fe 01 02' });
  });

  it('works out where to start reading', () => {
    const parts = [{ partition: 0, beginning: 10, end: 500 }, { partition: 1, beginning: 0, end: 20 }];
    expect(startOffsets(parts, 'beginning', 100)).toEqual([{ partition: 0, offset: 10 }, { partition: 1, offset: 0 }]);
    expect(startOffsets(parts, 'latest', 100)).toEqual([{ partition: 0, offset: 450 }, { partition: 1, offset: 0 }]);
    expect(startOffsets(parts, 'offset', 100, 5)).toEqual([{ partition: 0, offset: 10 }, { partition: 1, offset: 5 }]);
    expect(startOffsets(parts, 'end', 100)).toEqual([{ partition: 0, offset: 500 }, { partition: 1, offset: 20 }]);
  });

  const msg = (offset: number, key: string, value: unknown): KafkaMessage => ({ topic: 't', partition: 0, offset, key: decodePayload(b64(key)), value: decodePayload(b64(typeof value === 'string' ? value : JSON.stringify(value))) });
  it('filters by text and JSONPath and exports', () => {
    const ms = [msg(0, 'a', { total: 50, id: 'x' }), msg(1, 'b', { total: 150, id: 'y' }), msg(2, 'c', 'plain text')];
    expect(filterMessages(ms, { text: 'PLAIN' }).map((m) => m.offset)).toEqual([2]);
    expect(filterMessages(ms, { text: 'b', in: 'key' }).map((m) => m.offset)).toEqual([1]);
    expect(filterMessages(ms, { jsonPath: '$[?(@.total>100)]' }).map((m) => m.offset)).toEqual([]);
    expect(filterMessages(ms, { jsonPath: '$.id' }).map((m) => m.offset)).toEqual([0, 1]);
    expect(toNdjson(ms).split('\n')[1]).toBe('{"topic":"t","partition":0,"offset":1,"key":"b","value":{"total":150,"id":"y"}}');
    expect(toCsv(ms).split('\n')[1]).toBe('t,0,0,,a,"{""total"":50,""id"":""x""}"');
  });

  it('lists topics from v3 and falls back to v2', async () => {
    const v3 = vi.fn(async (_u: string, init?: RequestInit) => {
      const url = JSON.parse(String(init!.body)).url as string;
      if (url.endsWith('/v3/clusters')) return proxied({ data: [{ cluster_id: 'c1' }] });
      if (url.endsWith('/v3/clusters/c1/topics')) return proxied({ data: [{ topic_name: 'orders', partitions_count: 3, replication_factor: 2, is_internal: false }, { topic_name: '_schemas', partitions_count: 1, replication_factor: 1, is_internal: true }] });
      return proxied({ message: 'nope' }, 404);
    });
    expect(await new KafkaRest('http://k:8082', '', { fetch: v3, backendUrl: 'http://b' }).topics()).toEqual([
      { name: '_schemas', partitions: 1, replication: 1, internal: true }, { name: 'orders', partitions: 3, replication: 2, internal: false }]);
    const v2 = vi.fn(async (_u: string, init?: RequestInit) => {
      const url = JSON.parse(String(init!.body)).url as string;
      return url.endsWith('/topics') ? proxied(['b', 'a']) : proxied({ error_code: 404 }, 404);
    });
    expect((await new KafkaRest('http://k:8082', '', { fetch: v2, backendUrl: 'http://b' }).topics()).map((t) => t.name)).toEqual(['a', 'b']);
  });

  it('reads with a temporary consumer, seeks, and removes it', async () => {
    const calls: { method: string; url: string; body: any }[] = [];
    let polls = 0;
    const f = vi.fn(async (_u: string, init?: RequestInit) => {
      const req = JSON.parse(String(init!.body));
      calls.push({ method: req.method, url: req.url, body: req.body ? JSON.parse(req.body) : null });
      if (req.url.includes('/records')) { polls++; return proxied(polls === 1 ? [{ topic: 't', key: null, value: b64('{"n":1}'), partition: 0, offset: 3 }, { topic: 't', key: b64('k'), value: b64('two'), partition: 0, offset: 4 }] : []); }
      return proxied(req.method === 'POST' && /\/consumers\/[^/]+$/.test(req.url) ? { instance_id: 'i', base_uri: 'http://internal/x' } : '');
    });
    const got: KafkaMessage[] = [];
    const r = await new KafkaRest('http://k:8082', 'u:p', { fetch: f, backendUrl: 'http://b' })
      .consume({ topic: 't', partitions: [{ partition: 0, beginning: 0, end: 5 }], start: 'latest', limit: 2, onBatch: (b) => got.push(...b) });
    expect(r).toEqual({ count: 2, reachedEnd: true });
    expect(got.map((m) => [m.offset, m.value.format])).toEqual([[3, 'json'], [4, 'text']]);
    expect(calls[0].body).toMatchObject({ format: 'binary', 'auto.commit.enable': 'false' });
    expect(calls[1].url).toMatch(/\/assignments$/);
    expect(calls[2].body).toEqual({ offsets: [{ topic: 't', partition: 0, offset: 3 }] });
    const last = calls[calls.length - 1];
    expect(last.method).toBe('DELETE');
    expect(last.url).toMatch(/^http:\/\/k:8082\/consumers\/devvy-viewer-[a-z0-9]+\/instances\/devvy-/);
  });
});

describe('elasticsearch', () => {
  it('builds the search body', () => {
    const body = buildSearch({ query: 'error AND host:web', from: 'now-15m', to: 'now', size: 50, histogram: true, filters: [{ field: 'log.level', op: 'is', value: 'error' }, { field: 'agent.name', op: 'is_not', value: 'x' }, { field: 'trace.id', op: 'exists' }] });
    expect(body.size).toBe(50);
    expect(body.sort[0]).toEqual({ '@timestamp': { order: 'desc', unmapped_type: 'date' } });
    expect(body.query.bool.must[0].query_string.query).toBe('error AND host:web');
    expect(body.query.bool.filter).toEqual([{ range: { '@timestamp': { gte: 'now-15m', lte: 'now' } } }, { match_phrase: { 'log.level': 'error' } }, { exists: { field: 'trace.id' } }]);
    expect(body.query.bool.must_not).toEqual([{ match_phrase: { 'agent.name': 'x' } }]);
    expect(body.aggs.over_time.date_histogram.fixed_interval).toBe('30s');
    expect(buildSearch({ searchAfter: [1, 2] }).search_after).toEqual([1, 2]);
    expect(buildSearch({}).query.bool.must).toEqual([{ match_all: {} }]);
    expect(buildSearch({ from: '2024-01-01T00:00:00.000Z', to: '2024-01-02T00:00:00.000Z' }).query.bool.filter[0].range['@timestamp'].format).toBe('strict_date_optional_time');
  });
  it('picks intervals and levels', () => {
    expect(relativeMs('now-24h')).toBe(864e5);
    expect(histogramInterval(864e5)).toBe('30m');
    expect(histogramInterval(7 * 864e5)).toBe('3h');
    expect(levelOf({ 'log.level': 'WARNING' })).toBe('warn');
    expect(levelOf({ message: '2024 ERROR boom' })).toBe('error');
    expect(levelOf({ message: 'hello' })).toBe('');
  });
  it('shapes results and exports', () => {
    const r = parseSearch({ took: 4, hits: { total: { value: 2, relation: 'eq' }, hits: [
      { _index: 'filebeat-1', _id: 'a', sort: [1, 2], _source: { '@timestamp': '2024-01-01T00:00:00Z', message: 'boom, "x"', log: { level: 'error' }, host: { name: 'web-1' } } },
      { _index: 'filebeat-1', _id: 'b', _source: { '@timestamp': '2024-01-01T00:00:01Z', host: { name: 'web-2' } } }] },
      aggregations: { over_time: { buckets: [{ key: 1, doc_count: 2 }] } } });
    expect(r.total).toBe(2);
    expect(r.rows[0]).toMatchObject({ level: 'error', message: 'boom, "x"', time: '2024-01-01T00:00:00Z', sort: [1, 2] });
    expect(r.rows[1].message).toContain('web-2');
    expect(r.buckets).toEqual([{ t: 1, count: 2 }]);
    expect(fieldsOf(r.rows).slice(0, 2)).toEqual(['@timestamp', 'host.name']);
    expect(rowsToCsv(r.rows, ['host.name', 'message'])).toBe('host.name,message\nweb-1,"boom, ""x"""\nweb-2,');
  });
});

describe('vector', () => {
  const data = (n: number) => ({ meta: { versionString: 'vector 0.39.0 (x)', hostname: 'h' }, components: { edges: [
    { node: { __typename: 'Sink', componentId: 'out', componentType: 'console', inputs: [{ componentId: 'in' }], metrics: { receivedEventsTotal: { receivedEventsTotal: n }, sentEventsTotal: { sentEventsTotal: n }, sentBytesTotal: { sentBytesTotal: 10 } } } },
    { node: { __typename: 'Source', componentId: 'in', componentType: 'demo_logs', metrics: { receivedEventsTotal: null, sentEventsTotal: { sentEventsTotal: n }, receivedBytesTotal: { receivedBytesTotal: 5 } } } }] } });
  it('reads components and rates', () => {
    const a = parseComponents(data(100), 1000);
    const b = parseComponents(data(300), 3000);
    expect(a.components.map((c) => [c.kind, c.id])).toEqual([['source', 'in'], ['sink', 'out']]);
    expect(a.components[0]).toMatchObject({ receivedEvents: null, sentEvents: 100, receivedBytes: 5 });
    expect(a.components[1].inputs).toEqual(['in']);
    expect(rates(a, b).out).toEqual({ inRate: 100, outRate: 100 });
    expect(rates(null, a).in).toEqual({ inRate: null, outRate: null });
  });
  it('speaks both GraphQL WebSocket dialects', () => {
    expect(graphqlWsUrl('https://v:8686/')).toBe('wss://v:8686/graphql');
    expect(tapQuery(50, 500)).toContain('limit: 50, interval: 500');
    const old = wsMessages('graphql-ws', '1', 'q', { patterns: ['*'] });
    expect(JSON.parse(old.start)).toEqual({ id: '1', type: 'start', payload: { query: 'q', variables: { patterns: ['*'] } } });
    expect(old.read('{"type":"data","payload":{"data":{}}}').type).toBe('data');
    const cur = wsMessages('graphql-transport-ws', '1', 'q', {});
    expect(JSON.parse(cur.start).type).toBe('subscribe');
    expect(cur.read('{"type":"next","payload":1}')).toEqual({ type: 'data', payload: 1 });
    expect(cur.read('{"type":"connection_ack"}').type).toBe('ack');
    expect(parseTapPayload({ data: { outputEventsByComponentIdPatterns: [{ __typename: 'Log', componentId: 'in', message: 'hi', timestamp: 't', string: '{"message":"hi"}' }, { __typename: 'EventNotification', message: 'matched' }] } }))
      .toEqual([{ kind: 'log', componentId: 'in', componentType: undefined, timestamp: 't', message: 'hi', json: '{"message":"hi"}' }, { kind: 'notice', componentId: '', componentType: undefined, timestamp: undefined, message: 'matched', json: '{"message":"matched"}' }]);
  });
});

describe('kafka produce confirmation', () => {
  it('names the topic, the partition and the connection, and shows the record', () => {
    const c = produceConfirmation({ topic: 'orders.v1', partition: 2, connection: 'prod', key: 'k1', value: '{"id":7}' });
    expect(c.title).toBe('Write 1 record to the topic "orders.v1"?');
    expect(c.confirmLabel).toBe('Produce to orders.v1');
    expect(c.danger).toBe(true);
    expect(c.subject).toContain('topic: orders.v1');
    expect(c.subject).toContain('partition: partition 2');
    expect(c.subject).toContain('connection: prod');
    expect(c.subject).toContain('value: {"id":7}');
    expect(c.body).toMatch(/cannot be removed/);
  });
  it('says when Kafka picks the partition, and shortens a long value', () => {
    const c = produceConfirmation({ topic: 't', partition: null, value: 'x'.repeat(5000) });
    expect(c.subject).toContain('a partition chosen by Kafka');
    expect(c.subject.length).toBeLessThan(800);
    expect(c.subject).toContain('5,000 characters');
  });
});
