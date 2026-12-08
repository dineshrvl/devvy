/**
 * Client for the Confluent Kafka REST Proxy (the API also served by Redpanda's HTTP Proxy for
 * the v2 parts). Metadata comes from v3 when the proxy has it and from v2 otherwise; messages
 * are read with a v2 consumer instance in the binary format, which is removed again afterwards.
 */
import { JSONPath } from 'jsonpath-plus';
import { authHeaders, baseUrl, EndpointError, send, sendJson, TRUNCATED_NOTE, type Transport } from './transport';

const V2 = 'application/vnd.kafka.v2+json';
const V2_BINARY = 'application/vnd.kafka.binary.v2+json';

export interface TopicInfo { name: string; partitions?: number; replication?: number; internal?: boolean }
export interface PartitionInfo { partition: number; leader?: number; replicas?: number[]; inSync?: number[]; beginning?: number; end?: number }
export interface Decoded { format: 'json' | 'text' | 'binary' | 'avro' | 'null'; text: string; json?: unknown; bytes: number; schemaId?: number }
export interface KafkaMessage {
  topic: string; partition: number; offset: number; timestamp?: number;
  key: Decoded; value: Decoded; headers?: { key: string; value: string }[];
}
export type StartAt = 'beginning' | 'latest' | 'offset' | 'end';
export interface ConsumeOptions {
  topic: string; partitions: PartitionInfo[]; start: StartAt; offset?: number; limit: number;
  /** Keep polling for new records after the first read until the signal aborts. */
  tail?: boolean; signal?: AbortSignal; onBatch: (messages: KafkaMessage[]) => void;
}

/* ------------------------------- payload decoding -------------------------------------- */

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export const toHex = (bytes: Uint8Array, max = 4096) =>
  Array.from(bytes.subarray(0, max), (b) => b.toString(16).padStart(2, '0')).join(' ') + (bytes.length > max ? ` ... (${bytes.length} bytes)` : '');

/** Decode a base64 key or value the way a reader wants to see it: JSON, text, or bytes. */
export function decodePayload(b64: string | null | undefined): Decoded {
  if (b64 === null || b64 === undefined) return { format: 'null', text: '', bytes: 0 };
  let bytes: Uint8Array;
  try { bytes = base64ToBytes(b64); } catch { return { format: 'text', text: String(b64), bytes: String(b64).length }; }
  let text: string | null = null;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = null; }
  // eslint-disable-next-line no-control-regex
  if (text !== null && !/[\u0000-\u0008\u000e-\u001f]/.test(text)) {
    const t = text.trim();
    if (t && (t[0] === '{' || t[0] === '[' || t[0] === '"' || /^(-?\d|true$|false$|null$)/.test(t))) {
      try { return { format: 'json', text, json: JSON.parse(t), bytes: bytes.length }; } catch { /* plain text */ }
    }
    return { format: 'text', text, bytes: bytes.length };
  }
  // Confluent wire format: magic byte 0, then a 4-byte big-endian schema id.
  if (bytes.length > 5 && bytes[0] === 0) {
    const schemaId = ((bytes[1] << 24) | (bytes[2] << 16) | (bytes[3] << 8) | bytes[4]) >>> 0;
    if (schemaId > 0 && schemaId < 10_000_000) return { format: 'avro', text: toHex(bytes), bytes: bytes.length, schemaId };
  }
  return { format: 'binary', text: toHex(bytes), bytes: bytes.length };
}

export function pretty(d: Decoded): string {
  return d.format === 'json' ? JSON.stringify(d.json, null, 2) : d.format === 'null' ? 'null' : d.text;
}
const plain = (d: Decoded) => (d.format === 'json' ? JSON.stringify(d.json) : d.format === 'null' ? '' : d.text);

/* ------------------------------- filtering and export ---------------------------------- */

export interface MessageFilter { text?: string; in?: 'any' | 'key' | 'value'; jsonPath?: string; partition?: number | null }

/** Keep messages whose key/value contains the text, and (if given) whose JSON value matches the JSONPath. */
export function filterMessages(messages: KafkaMessage[], f: MessageFilter): KafkaMessage[] {
  const q = (f.text ?? '').toLowerCase();
  const path = (f.jsonPath ?? '').trim();
  return messages.filter((m) => {
    if (f.partition !== null && f.partition !== undefined && m.partition !== f.partition) return false;
    if (q) {
      const hay = f.in === 'key' ? plain(m.key) : f.in === 'value' ? plain(m.value) : `${plain(m.key)}\n${plain(m.value)}`;
      if (!hay.toLowerCase().includes(q)) return false;
    }
    if (path) {
      if (m.value.format !== 'json') return false;
      try {
        const hit = JSONPath({ path, json: m.value.json as any, wrap: true }) as unknown[];
        if (!hit.length || hit.every((h) => h === false || h === null || h === undefined)) return false;
      } catch { return false; }
    }
    return true;
  });
}

/**
 * Messages for the list, newest first. Batches arrive partition by partition, so arrival order is not time order:
 * messages with a timestamp are ordered by it across partitions; ties, and proxies that send no timestamps, keep
 * the arrival order (latest arrival first).
 */
export function newestFirst(messages: KafkaMessage[]): KafkaMessage[] {
  return messages.map((m, i) => ({ m, i }))
    .sort((a, b) => ((b.m.timestamp ?? -Infinity) - (a.m.timestamp ?? -Infinity)) || b.i - a.i)
    .map((x) => x.m);
}

const exportRow = (m: KafkaMessage) => ({
  topic: m.topic, partition: m.partition, offset: m.offset,
  ...(m.timestamp !== undefined ? { timestamp: new Date(m.timestamp).toISOString() } : {}),
  key: m.key.format === 'json' ? m.key.json : m.key.format === 'null' ? null : m.key.text,
  value: m.value.format === 'json' ? m.value.json : m.value.format === 'null' ? null : m.value.text,
  ...(m.headers?.length ? { headers: m.headers } : {}),
});
export const toJson = (ms: KafkaMessage[]) => JSON.stringify(ms.map(exportRow), null, 2);
export const toNdjson = (ms: KafkaMessage[]) => ms.map((m) => JSON.stringify(exportRow(m))).join('\n');
export function toCsv(ms: KafkaMessage[]): string {
  const esc = (v: unknown) => { const s = v === undefined || v === null ? '' : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = ms.map((m) => [m.topic, m.partition, m.offset, m.timestamp !== undefined ? new Date(m.timestamp).toISOString() : '', plain(m.key), plain(m.value)].map(esc).join(','));
  return ['topic,partition,offset,timestamp,key,value', ...rows].join('\n');
}

/** Starting offset per partition for a read. */
export function startOffsets(parts: PartitionInfo[], start: StartAt, limit: number, offset = 0): { partition: number; offset: number }[] {
  const per = Math.max(1, Math.ceil(limit / Math.max(1, parts.length)));
  return parts.map((p) => {
    const begin = p.beginning ?? 0;
    const end = p.end ?? begin;
    const at = start === 'beginning' ? begin : start === 'end' ? end : start === 'latest' ? Math.max(begin, end - per) : Math.min(Math.max(offset, begin), end);
    return { partition: p.partition, offset: at };
  });
}

/* ------------------------------------- client ------------------------------------------ */

export class KafkaRest {
  readonly api: string;
  private headers: Record<string, string>;
  private clusterId: string | null | undefined;
  constructor(apiUrl: string, token?: string, private transport: Transport = {}) {
    this.api = baseUrl(apiUrl);
    this.headers = authHeaders(token);
  }

  private get<T = any>(path: string, accept = 'application/json', signal?: AbortSignal) {
    return sendJson<T>({ url: `${this.api}${path}`, headers: { ...this.headers, Accept: accept }, signal }, this.transport).then((r) => r.data);
  }
  private async post(path: string, body: unknown, contentType = V2, signal?: AbortSignal) {
    const res = await send({ method: 'POST', url: `${this.api}${path}`, headers: { ...this.headers, 'Content-Type': contentType, Accept: V2 }, body: JSON.stringify(body), signal }, this.transport);
    if (res.status < 200 || res.status >= 300) {
      let msg = res.text.slice(0, 300);
      try { msg = JSON.parse(res.text).message ?? msg; } catch { /* keep text */ }
      throw new EndpointError('http', `HTTP ${res.status}: ${msg}`, `${this.api}${path}`, { status: res.status, via: res.via });
    }
    return res.text ? JSON.parse(res.text) : null;
  }

  /** The v3 cluster id, or null when the proxy only has the v2 API. */
  async cluster(signal?: AbortSignal): Promise<string | null> {
    if (this.clusterId !== undefined) return this.clusterId;
    try {
      const r = await this.get<{ data: { cluster_id: string }[] }>('/v3/clusters', 'application/json', signal);
      this.clusterId = r?.data?.[0]?.cluster_id ?? null;
    } catch (e) {
      if (e instanceof EndpointError && e.kind === 'http' && (e.status === 404 || e.status === 405 || e.status === 406)) this.clusterId = null;
      else throw e;
    }
    return this.clusterId;
  }

  async topics(signal?: AbortSignal): Promise<TopicInfo[]> {
    const id = await this.cluster(signal);
    if (id) {
      const r = await this.get<{ data: any[] }>(`/v3/clusters/${encodeURIComponent(id)}/topics`, 'application/json', signal);
      return (r.data ?? []).map((t) => ({ name: t.topic_name, partitions: t.partitions_count, replication: t.replication_factor, internal: !!t.is_internal }))
        .sort((a, b) => a.name.localeCompare(b.name));
    }
    const names = await this.get<string[]>('/topics', V2, signal);
    if (!Array.isArray(names)) throw new EndpointError('http', 'GET /topics did not return a list of topic names. The API URL does not look like a Kafka REST Proxy.', `${this.api}/topics`);
    return names.map((name) => ({ name, internal: name.startsWith('_') })).sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Partitions with leader and replicas (v2), and the topic's configuration. */
  async topic(name: string, signal?: AbortSignal): Promise<{ partitions: PartitionInfo[]; configs: { name: string; value: string; isDefault?: boolean }[] }> {
    const t = await this.get<any>(`/topics/${encodeURIComponent(name)}`, V2, signal);
    const partitions: PartitionInfo[] = (t.partitions ?? []).map((p: any) => ({
      partition: p.partition, leader: p.leader,
      replicas: (p.replicas ?? []).map((r: any) => r.broker), inSync: (p.replicas ?? []).filter((r: any) => r.in_sync).map((r: any) => r.broker),
    })).sort((a: PartitionInfo, b: PartitionInfo) => a.partition - b.partition);
    let configs = Object.entries(t.configs ?? {}).map(([k, v]) => ({ name: k, value: String(v) }));
    const id = await this.cluster(signal);
    if (id) {
      try {
        const r = await this.get<{ data: any[] }>(`/v3/clusters/${encodeURIComponent(id)}/topics/${encodeURIComponent(name)}/configs`, 'application/json', signal);
        configs = (r.data ?? []).map((c) => ({ name: c.name, value: c.value === null ? '' : String(c.value), isDefault: !!c.is_default }));
      } catch { /* keep the v2 configs */ }
    }
    return { partitions, configs: configs.sort((a, b) => a.name.localeCompare(b.name)) };
  }

  /** Beginning and end offset of each partition. */
  async offsets(topic: string, parts: PartitionInfo[], signal?: AbortSignal): Promise<PartitionInfo[]> {
    return Promise.all(parts.map(async (p) => {
      try {
        const o = await this.get<any>(`/topics/${encodeURIComponent(topic)}/partitions/${p.partition}/offsets`, V2, signal);
        return { ...p, beginning: Number(o.beginning_offset), end: Number(o.end_offset) };
      } catch (e) { if ((e as Error)?.name === 'AbortError') throw e; return p; }
    }));
  }

  /** Consumer groups (v3 only). Returns null when the proxy does not list them. */
  async groups(signal?: AbortSignal): Promise<{ id: string; state?: string; coordinator?: string }[] | null> {
    const id = await this.cluster(signal);
    if (!id) return null;
    try {
      const r = await this.get<{ data: any[] }>(`/v3/clusters/${encodeURIComponent(id)}/consumer-groups`, 'application/json', signal);
      return (r.data ?? []).map((g) => ({ id: g.consumer_group_id, state: g.state })).sort((a, b) => a.id.localeCompare(b.id));
    } catch (e) { if ((e as Error)?.name === 'AbortError') throw e; return null; }
  }

  /** Lag per partition of a group (Confluent Server only). Returns null when the proxy does not offer it. */
  async lag(group: string, signal?: AbortSignal): Promise<{ topic: string; partition: number; current: number; end: number; lag: number; consumer?: string }[] | null> {
    const id = await this.cluster(signal);
    if (!id) return null;
    try {
      const r = await this.get<{ data: any[] }>(`/v3/clusters/${encodeURIComponent(id)}/consumer-groups/${encodeURIComponent(group)}/lags`, 'application/json', signal);
      return (r.data ?? []).map((l) => ({ topic: l.topic_name, partition: l.partition_id, current: l.current_offset, end: l.log_end_offset, lag: l.lag, consumer: l.consumer_id }));
    } catch (e) { if ((e as Error)?.name === 'AbortError') throw e; return null; }
  }

  /**
   * Read messages. Creates a consumer instance with a throwaway group, assigns the partitions
   * (no group subscription, no commits), seeks, polls, and deletes the instance when done.
   */
  async consume(o: ConsumeOptions): Promise<{ count: number; reachedEnd: boolean }> {
    const group = `devvy-viewer-${Math.random().toString(36).slice(2, 10)}`;
    const name = `devvy-${Date.now().toString(36)}`;
    const base = `/consumers/${group}/instances/${name}`;
    await this.post(`/consumers/${group}`, { name, format: 'binary', 'auto.offset.reset': 'earliest', 'auto.commit.enable': 'false' }, V2, o.signal);
    let count = 0;
    let reachedEnd = false;
    try {
      const assigned = o.partitions.map((p) => ({ topic: o.topic, partition: p.partition }));
      await this.post(`${base}/assignments`, { partitions: assigned }, V2, o.signal);
      const starts = startOffsets(o.partitions, o.start, o.limit, o.offset);
      await this.post(`${base}/positions`, { offsets: starts.map((s) => ({ topic: o.topic, partition: s.partition, offset: s.offset })) }, V2, o.signal);
      const position = new Map(starts.map((s) => [s.partition, s.offset]));
      const ends = new Map(o.partitions.map((p) => [p.partition, p.end]));
      const atEnd = () => o.partitions.every((p) => ends.get(p.partition) !== undefined && (position.get(p.partition) ?? 0) >= (ends.get(p.partition) as number));
      let idle = 0;
      while (!o.signal?.aborted) {
        if (!o.tail && (count >= o.limit || atEnd() || idle >= 3)) break;
        const res = await send({ url: `${this.api}${base}/records?timeout=${o.tail ? 2000 : 1000}&max_bytes=1048576`, headers: { ...this.headers, Accept: V2_BINARY }, signal: o.signal, timeoutMs: 20_000 }, this.transport);
        if (res.status < 200 || res.status >= 300) throw new EndpointError('http', `HTTP ${res.status}: ${res.text.slice(0, 300)}`, `${this.api}${base}/records`, { status: res.status, via: res.via });
        if (res.truncated) throw new EndpointError('http', TRUNCATED_NOTE, `${this.api}${base}/records`, { status: res.status, via: res.via });
        const records: any[] = res.text ? JSON.parse(res.text) : [];
        if (!records.length) { idle++; continue; }
        idle = 0;
        let batch = records.map((r): KafkaMessage => ({
          topic: r.topic, partition: r.partition, offset: r.offset,
          timestamp: typeof r.timestamp === 'number' ? r.timestamp : undefined,
          key: decodePayload(r.key), value: decodePayload(r.value),
          headers: Array.isArray(r.headers) ? r.headers.map((h: any) => ({ key: String(h.key ?? h.name ?? ''), value: h.value === null || h.value === undefined ? '' : pretty(decodePayload(h.value)) })) : undefined,
        }));
        for (const m of batch) position.set(m.partition, m.offset + 1);
        if (!o.tail && count + batch.length > o.limit) batch = batch.slice(0, o.limit - count);
        count += batch.length;
        o.onBatch(batch);
      }
      reachedEnd = atEnd();
    } finally {
      // Remove the consumer instance even when the read was cancelled.
      try { await send({ method: 'DELETE', url: `${this.api}${base}`, headers: { ...this.headers, 'Content-Type': V2 }, timeoutMs: 5000 }, this.transport); } catch { /* the proxy expires idle instances itself */ }
    }
    return { count, reachedEnd };
  }

  /** Produce one record (v2, JSON or string embedded format). */
  async produce(topic: string, record: { key?: string; value: string; partition?: number | null }): Promise<{ partition: number; offset: number }> {
    let value: unknown = record.value;
    let json = false;
    try { value = JSON.parse(record.value); json = true; } catch { /* send as a JSON string */ }
    const rec: Record<string, unknown> = { value };
    if (record.key) rec.key = record.key;
    if (record.partition !== null && record.partition !== undefined) rec.partition = record.partition;
    void json;
    const r = await this.post(`/topics/${encodeURIComponent(topic)}`, { records: [rec] }, 'application/vnd.kafka.json.v2+json');
    const o = r?.offsets?.[0];
    if (!o || o.error) throw new Error(o?.error ?? 'The proxy did not confirm the record.');
    return { partition: o.partition, offset: o.offset };
  }
}

/**
 * What the Produce confirmation says. Producing writes to the topic, so the question names the
 * topic, the partition and the connection, and shows the record that would be written.
 */
export function produceConfirmation(o: { topic: string; partition?: number | null; connection?: string; key?: string; value: string }) {
  const where = o.partition === null || o.partition === undefined ? 'a partition chosen by Kafka' : `partition ${o.partition}`;
  const value = o.value.length > 600 ? `${o.value.slice(0, 600)}... (${o.value.length.toLocaleString()} characters)` : o.value;
  return {
    title: `Write 1 record to the topic "${o.topic}"?`,
    confirmLabel: `Produce to ${o.topic}`,
    danger: true,
    subject: `topic: ${o.topic}\npartition: ${where}${o.connection ? `\nconnection: ${o.connection}` : ''}${o.key ? `\nkey: ${o.key}` : ''}\nvalue: ${value}`,
    body: `This adds a record to "${o.topic}" on the cluster${o.connection ? ` behind the connection "${o.connection}"` : ''}. Every consumer of the topic receives it, and a record cannot be removed from a topic afterwards.`,
  };
}
