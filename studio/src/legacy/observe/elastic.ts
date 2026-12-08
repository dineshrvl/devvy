/** Elasticsearch / OpenSearch search requests and result shaping for the Filebeat Viewer. */
import { authHeaders, baseUrl, sendJson, type Transport } from './transport';

export interface FieldFilter { field: string; op: 'is' | 'is_not' | 'exists' | 'not_exists'; value?: string }
export interface SearchParams {
  /** Lucene query string, as in Kibana's Lucene mode: `error AND host.name:web-1`. Empty matches everything. */
  query?: string;
  /** ISO time or Elasticsearch date math (`now-15m`). */
  from?: string; to?: string;
  filters?: FieldFilter[];
  size?: number; order?: 'desc' | 'asc';
  timeField?: string;
  /** Sort values of the last hit of the previous page. */
  searchAfter?: unknown[];
  histogram?: boolean;
}

export const RANGES = [
  { value: 'now-15m', label: 'Last 15 minutes' }, { value: 'now-1h', label: 'Last hour' }, { value: 'now-4h', label: 'Last 4 hours' },
  { value: 'now-24h', label: 'Last 24 hours' }, { value: 'now-7d', label: 'Last 7 days' }, { value: 'now-30d', label: 'Last 30 days' },
  { value: 'custom', label: 'Custom range' },
];

/** Milliseconds a relative range such as now-15m covers; null for anything else. */
export function relativeMs(expr?: string): number | null {
  const m = /^now-(\d+)([smhdw])$/.exec((expr ?? '').trim());
  if (!m) return null;
  return Number(m[1]) * { s: 1e3, m: 6e4, h: 36e5, d: 864e5, w: 6048e5 }[m[2] as 's' | 'm' | 'h' | 'd' | 'w'];
}

/** A histogram bucket width that gives roughly 30 to 60 bars over the span. */
export function histogramInterval(spanMs: number): string {
  const steps: [number, string][] = [[1e3, '1s'], [5e3, '5s'], [1e4, '10s'], [3e4, '30s'], [6e4, '1m'], [3e5, '5m'], [6e5, '10m'], [18e5, '30m'], [36e5, '1h'], [108e5, '3h'], [432e5, '12h'], [864e5, '1d'], [6048e5, '7d']];
  for (const [ms, label] of steps) if (spanMs / ms <= 60) return label;
  return '30d';
}

export function spanOf(p: SearchParams, now = Date.now()): number {
  const rel = relativeMs(p.from);
  if (rel !== null && (!p.to || p.to === 'now')) return rel;
  const a = Date.parse(p.from ?? ''); const b = p.to && p.to !== 'now' ? Date.parse(p.to) : now;
  return Number.isFinite(a) && Number.isFinite(b) && b > a ? b - a : 864e5;
}

/** The _search request body. */
export function buildSearch(p: SearchParams): Record<string, any> {
  const timeField = p.timeField || '@timestamp';
  const must: any[] = [];
  const mustNot: any[] = [];
  const filter: any[] = [];
  const q = (p.query ?? '').trim();
  if (q) must.push({ query_string: { query: q, default_operator: 'AND', analyze_wildcard: true, lenient: true } });
  if (p.from || p.to) {
    const range: Record<string, string> = {};
    if (p.from) range.gte = p.from;
    if (p.to) range.lte = p.to;
    if (!relativeMs(p.from) && !/^now/.test(p.from ?? 'now')) range.format = 'strict_date_optional_time';
    filter.push({ range: { [timeField]: range } });
  }
  for (const f of p.filters ?? []) {
    if (!f.field) continue;
    if (f.op === 'exists') filter.push({ exists: { field: f.field } });
    else if (f.op === 'not_exists') mustNot.push({ exists: { field: f.field } });
    else if (f.op === 'is') filter.push({ match_phrase: { [f.field]: f.value ?? '' } });
    else mustNot.push({ match_phrase: { [f.field]: f.value ?? '' } });
  }
  const body: Record<string, any> = {
    size: Math.min(Math.max(p.size ?? 100, 0), 10_000),
    track_total_hits: true,
    sort: [{ [timeField]: { order: p.order ?? 'desc', unmapped_type: 'date' } }, { _doc: { order: p.order ?? 'desc' } }],
    query: { bool: { must: must.length ? must : [{ match_all: {} }], filter, must_not: mustNot } },
  };
  if (p.searchAfter?.length) body.search_after = p.searchAfter;
  if (p.histogram) body.aggs = { over_time: { date_histogram: { field: timeField, fixed_interval: histogramInterval(spanOf(p)), min_doc_count: 0 } } };
  return body;
}

export interface LogRow { id: string; index: string; time: string; level: string; message: string; source: Record<string, any>; flat: Record<string, unknown>; sort?: unknown[] }
export interface SearchResult { rows: LogRow[]; total: number; totalRelation: string; tookMs: number; buckets: { t: number; count: number }[]; shardsFailed: number }

/** {a:{b:1}} -> {'a.b': 1}. Arrays of scalars stay as values. */
export function flatten(obj: any, prefix = '', out: Record<string, unknown> = {}): Record<string, unknown> {
  for (const [k, v] of Object.entries(obj ?? {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}

const LEVEL_FIELDS = ['log.level', 'level', 'severity', 'log.severity', 'loglevel', 'levelname', 'syslog.severity_label', 'event.severity'];
/** Normalised level: error, warn, info, debug, trace or '' when the document does not say. */
export function levelOf(flat: Record<string, unknown>): string {
  let raw = '';
  for (const f of LEVEL_FIELDS) if (flat[f] !== undefined && flat[f] !== null) { raw = String(flat[f]); break; }
  if (!raw) {
    const m = /\b(FATAL|CRITICAL|ERROR|WARN(?:ING)?|INFO|DEBUG|TRACE)\b/.exec(String(flat.message ?? '').slice(0, 200));
    raw = m ? m[1] : '';
  }
  const l = raw.toLowerCase();
  if (/^(fatal|crit|emerg|alert|panic|err)/.test(l)) return 'error';
  if (l.startsWith('warn')) return 'warn';
  if (/^(info|notice)/.test(l)) return 'info';
  if (l.startsWith('debug')) return 'debug';
  if (l.startsWith('trace')) return 'trace';
  return l;
}

export function parseSearch(data: any, timeField = '@timestamp'): SearchResult {
  const hits: any[] = data?.hits?.hits ?? [];
  const total = data?.hits?.total;
  const rows = hits.map((h): LogRow => {
    const source = h._source ?? {};
    const flat = flatten(source);
    const msg = flat.message ?? flat['event.original'] ?? flat.msg ?? flat.log;
    return {
      id: `${h._index}/${h._id}`, index: h._index, time: String(flat[timeField] ?? ''), level: levelOf(flat),
      message: typeof msg === 'string' ? msg : msg === undefined ? JSON.stringify(source) : JSON.stringify(msg), source, flat, sort: h.sort,
    };
  });
  return {
    rows,
    total: typeof total === 'number' ? total : Number(total?.value ?? rows.length),
    totalRelation: typeof total === 'object' ? total?.relation ?? 'eq' : 'eq',
    tookMs: Number(data?.took ?? 0),
    buckets: (data?.aggregations?.over_time?.buckets ?? []).map((b: any) => ({ t: Number(b.key), count: Number(b.doc_count) })),
    shardsFailed: Number(data?._shards?.failed ?? 0),
  };
}

/** Field names seen in the rows, most common first. */
export function fieldsOf(rows: LogRow[]): string[] {
  const count = new Map<string, number>();
  for (const r of rows) for (const k of Object.keys(r.flat)) count.set(k, (count.get(k) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
}

export const cell = (v: unknown) => (v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
export const rowsToNdjson = (rows: LogRow[]) => rows.map((r) => JSON.stringify(r.source)).join('\n');
export function rowsToCsv(rows: LogRow[], columns: string[]): string {
  const esc = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return [columns.map(esc).join(','), ...rows.map((r) => columns.map((c) => esc(cell(r.flat[c]))).join(','))].join('\n');
}

export class Elastic {
  readonly api: string;
  private headers: Record<string, string>;
  constructor(apiUrl: string, token?: string, private transport: Transport = {}) {
    this.api = baseUrl(apiUrl);
    this.headers = authHeaders(token);
  }
  searchUrl(index: string) { return `${this.api}/${index.split(',').map((s) => encodeURIComponent(s.trim())).join(',')}/_search?ignore_unavailable=true&allow_no_indices=true`; }
  /** Cluster name and version (GET /). */
  async info(signal?: AbortSignal): Promise<{ name: string; version: string; flavour: string }> {
    const { data } = await sendJson<any>({ url: `${this.api}/`, headers: this.headers, signal }, this.transport);
    return { name: data?.cluster_name ?? '', version: data?.version?.number ?? '', flavour: data?.version?.distribution === 'opensearch' ? 'OpenSearch' : 'Elasticsearch' };
  }
  async search(index: string, p: SearchParams, signal?: AbortSignal): Promise<SearchResult> {
    const { data } = await sendJson<any>({
      method: 'POST', url: this.searchUrl(index), headers: { ...this.headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(buildSearch(p)), signal, // the 30 s default, like the other DevOps tools
    }, this.transport);
    return parseSearch(data, p.timeField || '@timestamp');
  }
}
