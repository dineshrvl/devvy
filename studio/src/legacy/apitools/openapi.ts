/**
 * OpenAPI 3.0 / 3.1 and Swagger 2.0 reading: parse JSON or YAML, resolve local $ref, list the
 * operations in one shape for all three versions, build example values from schemas and
 * check a value against a schema.
 */
import { load as yamlLoad } from 'js-yaml';
import { resolveTemplate, type Variable } from '~/core/variables';

export type Json = any;
export interface Param { name: string; in: 'path' | 'query' | 'header' | 'cookie'; required: boolean; schema: Json; example?: Json; description?: string }
export interface Body { contentType: string; schema: Json; required: boolean; example?: Json }
export interface ResponseInfo { status: string; description: string; contentType?: string; schema?: Json }
export interface Security { scheme: string; kind: 'bearer' | 'basic' | 'apiKeyHeader' | 'apiKeyQuery' | 'apiKeyCookie' | 'other'; name: string }
export interface Operation {
  id: string; method: string; path: string; summary: string; description: string; tags: string[]; deprecated: boolean;
  parameters: Param[]; bodies: Body[]; responses: ResponseInfo[]; security: Security[];
}
export interface ParsedSpec { spec: Json; format: 'json' | 'yaml'; version: '2.0' | '3.0' | '3.1'; title: string; apiVersion: string }

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

export function parseSpec(text: string): ParsedSpec {
  const src = (text ?? '').trim();
  if (!src) throw new Error('The specification is empty.');
  let spec: Json; let format: 'json' | 'yaml' = 'json';
  if (src[0] === '{') {
    try { spec = JSON.parse(src); } catch (e) { throw new Error(`The JSON does not parse: ${(e as Error).message}`); }
  } else {
    format = 'yaml';
    try { spec = yamlLoad(src); } catch (e) { throw new Error(`The YAML does not parse: ${(e as Error).message.split('\n')[0]}`); }
  }
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new Error('The document is not an object, so it is not an OpenAPI specification.');
  const v = String(spec.openapi ?? spec.swagger ?? '');
  const version = v.startsWith('3.1') ? '3.1' : v.startsWith('3.') ? '3.0' : v.startsWith('2.') ? '2.0' : null;
  if (!version) throw new Error('No "openapi" (3.x) or "swagger" (2.0) version field was found at the top of the document.');
  if (!spec.paths || typeof spec.paths !== 'object') {
    if (version === '3.1' && spec.webhooks) spec.paths = {};
    else throw new Error('The specification has no "paths" object.');
  }
  return { spec, format, version, title: String(spec.info?.title ?? 'API'), apiVersion: String(spec.info?.version ?? '') };
}

/** Follow a local JSON pointer such as #/components/schemas/Pet. */
export function pointer(spec: Json, ref: string): Json {
  if (typeof ref !== 'string' || !ref.startsWith('#')) return undefined;
  let node = spec;
  for (const raw of ref.slice(1).split('/').filter(Boolean)) {
    const key = decodeURIComponent(raw).replace(/~1/g, '/').replace(/~0/g, '~');
    if (node === null || typeof node !== 'object') return undefined;
    node = node[key];
  }
  return node;
}

/** Resolve a chain of $ref on one node (not its children). Remote references are left as they are. */
export function deref(spec: Json, node: Json, limit = 30): Json {
  let cur = node;
  for (let i = 0; cur && typeof cur === 'object' && typeof cur.$ref === 'string' && i < limit; i++) {
    const target = pointer(spec, cur.$ref);
    if (target === undefined) return cur;
    const { $ref: _ref, ...siblings } = cur;
    cur = Object.keys(siblings).length && target && typeof target === 'object' ? { ...target, ...siblings } : target;
  }
  return cur;
}

const refName = (node: Json) => (node && typeof node === 'object' && typeof node.$ref === 'string' ? node.$ref : null);
const typesOf = (s: Json): string[] => (Array.isArray(s?.type) ? s.type : s?.type ? [s.type] : []);

/** Merge allOf members into one object schema (properties and required are combined). */
export function mergeAllOf(spec: Json, schema: Json, stack: string[] = []): Json {
  const s = deref(spec, schema);
  if (!s || typeof s !== 'object' || !Array.isArray(s.allOf)) return s;
  const { allOf, ...rest } = s;
  const out: Json = { ...rest, properties: { ...(rest.properties ?? {}) }, required: [...(rest.required ?? [])] };
  for (const part of allOf) {
    const r = refName(part);
    if (r && stack.includes(r)) continue;
    const p = mergeAllOf(spec, part, r ? [...stack, r] : stack);
    if (!p || typeof p !== 'object') continue;
    for (const [k, v] of Object.entries(p)) {
      if (k === 'properties') Object.assign(out.properties, v);
      else if (k === 'required') out.required.push(...(v as string[]));
      else if (out[k] === undefined) out[k] = v;
    }
  }
  out.required = [...new Set(out.required)];
  if (!Object.keys(out.properties).length) delete out.properties;
  if (!out.required.length) delete out.required;
  if (out.properties && !out.type) out.type = 'object';
  return out;
}

export interface ExampleOptions { requiredOnly?: boolean; useExamples?: boolean; /** request bodies omit readOnly fields, responses omit writeOnly ones */ direction?: 'request' | 'response' }

const FORMATS: Record<string, Json> = {
  'date-time': '2024-01-15T09:30:00Z', date: '2024-01-15', time: '09:30:00Z', email: 'user@example.com', 'idn-email': 'user@example.com',
  uuid: '3fa85f64-5717-4562-b3fc-2c963f66afa6', uri: 'https://example.com/resource', url: 'https://example.com/resource', 'uri-reference': '/resource',
  hostname: 'example.com', ipv4: '192.0.2.1', ipv6: '2001:db8::1', byte: 'aGVsbG8=', binary: '<binary>', password: 'P@ssw0rd!', duration: 'P1D',
  'json-pointer': '/a/b', regex: '^[a-z]+$', phone: '+15555550100',
};

function stringFor(s: Json, name: string): string {
  if (s.format && FORMATS[s.format] !== undefined) return FORMATS[s.format];
  let v = /e-?mail/i.test(name) ? 'user@example.com' : /(^|_)(url|uri|link|href)$/i.test(name) ? 'https://example.com' : /phone/i.test(name) ? '+15555550100'
    : /(^|_)id$|Id$/.test(name) ? 'abc123' : /name/i.test(name) ? 'Example name' : 'string';
  const min = Number(s.minLength ?? 0); const max = s.maxLength === undefined ? Infinity : Number(s.maxLength);
  if (v.length < min) v = v.padEnd(min, 'x');
  if (v.length > max) v = v.slice(0, max);
  return v;
}
function numberFor(s: Json, integer: boolean): number {
  let v: number;
  if (s.minimum !== undefined) v = Number(s.minimum) + (s.exclusiveMinimum === true ? 1 : 0);
  else if (typeof s.exclusiveMinimum === 'number') v = s.exclusiveMinimum + 1;
  else if (s.maximum !== undefined) v = Number(s.maximum) - (s.exclusiveMaximum === true ? 1 : 0);
  else if (typeof s.exclusiveMaximum === 'number') v = s.exclusiveMaximum - 1;
  else v = integer ? 1 : 1.5;
  if (s.multipleOf) v = Math.ceil(v / s.multipleOf) * s.multipleOf;
  return integer ? Math.round(v) : v;
}

/** An example value for a schema: declared examples and defaults first, then values built from the type, format and limits. */
export function exampleFor(spec: Json, schema: Json, opts: ExampleOptions = {}, name = '', stack: string[] = []): Json {
  const useExamples = opts.useExamples !== false;
  const r = refName(schema);
  if (r) {
    if (stack.includes(r)) return undefined; // a circular reference ends here
    stack = [...stack, r];
  }
  let s = deref(spec, schema);
  if (s === true || s === undefined || s === null) return {};
  if (typeof s !== 'object') return undefined;
  if (useExamples) {
    if (s.example !== undefined) return s.example;
    if (Array.isArray(s.examples) && s.examples.length) return s.examples[0];
  }
  if (s.const !== undefined) return s.const;
  if (s.default !== undefined && useExamples) return s.default;
  if (Array.isArray(s.enum) && s.enum.length) return s.enum.find((e: Json) => e !== null) ?? s.enum[0];
  if (s.allOf) s = mergeAllOf(spec, s, stack);
  const alt = s.oneOf ?? s.anyOf;
  if (Array.isArray(alt) && alt.length) {
    const pick = alt.find((a: Json) => { const d = deref(spec, a); return !(d && typesOf(d).length === 1 && typesOf(d)[0] === 'null') && !(refName(a) && stack.includes(refName(a) as string)); }) ?? alt[0];
    const base = exampleFor(spec, pick, opts, name, stack);
    if (s.properties && base && typeof base === 'object' && !Array.isArray(base)) return { ...exampleFor(spec, { ...s, oneOf: undefined, anyOf: undefined }, opts, name, stack), ...base };
    return base;
  }
  const types = typesOf(s).filter((t) => t !== 'null');
  const type = types[0] ?? (s.properties || s.additionalProperties ? 'object' : s.items ? 'array' : undefined);
  switch (type) {
    case 'object': {
      const out: Record<string, Json> = {};
      const required: string[] = s.required ?? [];
      for (const [key, prop] of Object.entries<Json>(s.properties ?? {})) {
        const p = deref(spec, prop);
        if (opts.requiredOnly && !required.includes(key)) continue;
        if (opts.direction === 'request' && p?.readOnly) continue;
        if (opts.direction === 'response' && p?.writeOnly) continue;
        const v = exampleFor(spec, prop, opts, key, stack);
        if (v !== undefined) out[key] = v;
        else if (required.includes(key)) out[key] = null;
      }
      if (!s.properties && s.additionalProperties && typeof s.additionalProperties === 'object') {
        const v = exampleFor(spec, s.additionalProperties, opts, 'value', stack);
        if (v !== undefined) out.key = v;
      }
      return out;
    }
    case 'array': {
      const item = exampleFor(spec, s.items ?? {}, opts, name.replace(/s$/, ''), stack);
      if (item === undefined) return [];
      return Array.from({ length: Math.max(1, Math.min(Number(s.minItems ?? 1), 5)) }, () => item);
    }
    case 'integer': return numberFor(s, true);
    case 'number': return numberFor(s, false);
    case 'boolean': return true;
    case 'string': return stringFor(s, name);
    case 'file': return '<binary>';
    default: return typesOf(s).includes('null') || s.nullable ? null : {};
  }
}

/**
 * A self-contained JSON Schema for validation: references are inlined (a circular one becomes
 * "anything"), OpenAPI 3.0 `nullable` becomes a type union and OpenAPI-only keywords are removed.
 */
export function toJsonSchema(spec: Json, schema: Json, stack: string[] = []): Json {
  const r = refName(schema);
  if (r) { if (stack.includes(r)) return {}; stack = [...stack, r]; }
  const s = deref(spec, schema);
  if (Array.isArray(s)) return s.map((x) => toJsonSchema(spec, x, stack));
  if (!s || typeof s !== 'object') return s;
  const out: Json = {};
  for (const [k, v] of Object.entries<Json>(s)) {
    if (['example', 'examples', 'xml', 'externalDocs', 'discriminator', 'deprecated', 'readOnly', 'writeOnly', 'nullable', '$ref'].includes(k) || k.startsWith('x-')) continue;
    if (k === 'properties' || k === 'patternProperties' || k === '$defs' || k === 'definitions') out[k] = Object.fromEntries(Object.entries<Json>(v ?? {}).map(([pk, pv]) => [pk, toJsonSchema(spec, pv, stack)]));
    else if (['items', 'additionalProperties', 'not', 'if', 'then', 'else', 'contains', 'propertyNames'].includes(k)) out[k] = typeof v === 'object' ? toJsonSchema(spec, v, stack) : v;
    else if (['allOf', 'oneOf', 'anyOf', 'prefixItems'].includes(k)) out[k] = (v as Json[]).map((x) => toJsonSchema(spec, x, stack));
    else if (k === 'exclusiveMinimum' && v === true) { out.exclusiveMinimum = s.minimum; }
    else if (k === 'exclusiveMaximum' && v === true) { out.exclusiveMaximum = s.maximum; }
    else if ((k === 'exclusiveMinimum' || k === 'exclusiveMaximum') && v === false) continue;
    else if (k === 'minimum' && s.exclusiveMinimum === true) continue;
    else if (k === 'maximum' && s.exclusiveMaximum === true) continue;
    else if (k === 'type' && v === 'file') out.type = 'string';
    else if (k === 'format' && ['int32', 'int64', 'float', 'double', 'byte', 'binary', 'password'].includes(v)) continue;
    else out[k] = v;
  }
  if (s.nullable === true) {
    if (out.type) out.type = [...new Set([...(Array.isArray(out.type) ? out.type : [out.type]), 'null'])];
    if (Array.isArray(out.enum) && !out.enum.includes(null)) out.enum = [...out.enum, null];
  }
  return out;
}

export interface Validation { valid: boolean; errors: { path: string; message: string }[] }
/** Check a value against a schema of the spec (JSON Schema draft 2020-12 rules via Ajv). */
export async function validateAgainst(spec: Json, schema: Json, value: Json): Promise<Validation> {
  const [{ default: Ajv }, { default: addFormats }] = await Promise.all([import('ajv'), import('ajv-formats')]);
  const ajv = new (Ajv as any)({ allErrors: true, strict: false, validateFormats: true });
  (addFormats as any)(ajv);
  let check: any;
  try { check = ajv.compile(toJsonSchema(spec, schema)); }
  catch (e) { return { valid: false, errors: [{ path: '', message: `The schema itself is not valid JSON Schema: ${(e as Error).message}` }] }; }
  const valid = check(value) as boolean;
  return { valid, errors: (check.errors ?? []).map((e: any) => ({ path: e.instancePath || '/', message: `${e.message}${e.params?.allowedValues ? `: ${JSON.stringify(e.params.allowedValues)}` : e.params?.additionalProperty ? `: ${e.params.additionalProperty}` : ''}` })) };
}

/** The first server URL, with server variables replaced by their defaults. '' when the spec names none. */
export function serverUrl(spec: Json): string {
  if (spec.swagger) {
    if (!spec.host) return spec.basePath && spec.basePath !== '/' ? spec.basePath : '';
    return `${(spec.schemes ?? ['https'])[0]}://${spec.host}${spec.basePath && spec.basePath !== '/' ? spec.basePath : ''}`.replace(/\/+$/, '');
  }
  const s = spec.servers?.[0];
  if (!s?.url) return '';
  return String(s.url).replace(/\{([^}]+)\}/g, (_: string, n: string) => String(s.variables?.[n]?.default ?? `{${n}}`)).replace(/\/+$/, '');
}

function securityOf(spec: Json, op: Json): Security[] {
  const reqs: Json[] | undefined = op.security ?? spec.security;
  if (!Array.isArray(reqs) || !reqs.length) return [];
  if (reqs.some((r) => r && !Object.keys(r).length)) return []; // an empty requirement means auth is optional
  const schemes = spec.components?.securitySchemes ?? spec.securityDefinitions ?? {};
  return Object.keys(reqs[0] ?? {}).map((scheme): Security => {
    const d = deref(spec, schemes[scheme]) ?? {};
    if (d.type === 'http') return { scheme, kind: String(d.scheme).toLowerCase() === 'basic' ? 'basic' : 'bearer', name: 'Authorization' };
    if (d.type === 'basic') return { scheme, kind: 'basic', name: 'Authorization' };
    if (d.type === 'oauth2' || d.type === 'openIdConnect') return { scheme, kind: 'bearer', name: 'Authorization' };
    if (d.type === 'apiKey') return { scheme, kind: d.in === 'query' ? 'apiKeyQuery' : d.in === 'cookie' ? 'apiKeyCookie' : 'apiKeyHeader', name: d.name ?? 'X-API-Key' };
    return { scheme, kind: 'other', name: scheme };
  });
}

const firstExample = (spec: Json, holder: Json): Json => {
  if (!holder || typeof holder !== 'object') return undefined;
  if (holder.example !== undefined) return holder.example;
  const ex = holder.examples && typeof holder.examples === 'object' ? Object.values<Json>(holder.examples)[0] : undefined;
  const d = deref(spec, ex);
  return d && typeof d === 'object' && 'value' in d ? d.value : undefined;
};

/** Every operation of the spec, in document order, in one shape for Swagger 2.0 and OpenAPI 3.x. */
export function listOperations(spec: Json): Operation[] {
  const ops: Operation[] = [];
  const swagger = !!spec.swagger;
  for (const [path, rawItem] of Object.entries<Json>(spec.paths ?? {})) {
    const item = deref(spec, rawItem);
    if (!item || typeof item !== 'object') continue;
    for (const method of METHODS) {
      const op = item[method];
      if (!op || typeof op !== 'object') continue;
      const merged = new Map<string, Json>();
      for (const p of [...(item.parameters ?? []), ...(op.parameters ?? [])]) { const d = deref(spec, p); if (d?.name && d?.in) merged.set(`${d.in}:${d.name}`, d); }
      const parameters: Param[] = [];
      const bodies: Body[] = [];
      const form: Json = { type: 'object', properties: {}, required: [] };
      for (const p of merged.values()) {
        if (swagger && p.in === 'body') {
          for (const ct of (op.consumes ?? spec.consumes ?? ['application/json'])) bodies.push({ contentType: ct, schema: p.schema ?? {}, required: !!p.required, example: firstExample(spec, p) });
        } else if (swagger && p.in === 'formData') {
          const { name, in: _in, required, description, ...schema } = p;
          form.properties[name] = { ...schema, description };
          if (required) form.required.push(name);
        } else if (['path', 'query', 'header', 'cookie'].includes(p.in)) {
          const content = p.content && typeof p.content === 'object' ? Object.values<Json>(p.content)[0] : null;
          const { name, in: where, required, description, schema, example, examples, content: _c, ...rest } = p;
          parameters.push({
            name, in: where, required: !!required || where === 'path', description,
            schema: schema ?? content?.schema ?? (swagger ? rest : {}), example: firstExample(spec, { example, examples }) ?? (swagger ? p['x-example'] : undefined),
          });
        }
      }
      if (Object.keys(form.properties).length) {
        const consumes: string[] = op.consumes ?? spec.consumes ?? [];
        bodies.push({ contentType: consumes.find((c) => /multipart|urlencoded/.test(c)) ?? 'application/x-www-form-urlencoded', schema: form, required: form.required.length > 0 });
      }
      const rb = deref(spec, op.requestBody);
      if (rb?.content) for (const [ct, media] of Object.entries<Json>(rb.content)) bodies.push({ contentType: ct, schema: media?.schema ?? {}, required: !!rb.required, example: firstExample(spec, media) });
      const responses: ResponseInfo[] = Object.entries<Json>(op.responses ?? {}).map(([status, raw]) => {
        const res = deref(spec, raw) ?? {};
        if (swagger) return { status, description: res.description ?? '', contentType: res.schema ? (op.produces ?? spec.produces ?? ['application/json'])[0] : undefined, schema: res.schema };
        const [ct, media] = Object.entries<Json>(res.content ?? {})[0] ?? [];
        return { status, description: res.description ?? '', contentType: ct, schema: media?.schema };
      });
      ops.push({
        id: op.operationId ?? `${method}_${path.replace(/[{}]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'root'}`,
        method: method.toUpperCase(), path, summary: op.summary ?? '', description: op.description ?? '', tags: op.tags ?? [], deprecated: !!op.deprecated,
        parameters, bodies, responses, security: securityOf(spec, op),
      });
    }
  }
  return ops;
}

/* --------------------------------- concrete requests ----------------------------------- */

export interface BuiltRequest { method: string; path: string; query: [string, string][]; headers: Record<string, string>; body?: Json; contentType?: string; bodyText?: string }

const scalar = (v: Json) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
export function paramValue(spec: Json, p: Param, opts: ExampleOptions = {}): Json {
  if (p.example !== undefined && opts.useExamples !== false) return p.example;
  return exampleFor(spec, p.schema, opts, p.name);
}

/** The preferred request body: JSON when the operation accepts it, otherwise the first content type. */
export const pickBody = (op: Operation, contentType?: string): Body | undefined =>
  op.bodies.find((b) => b.contentType === contentType) ?? op.bodies.find((b) => /json/i.test(b.contentType)) ?? op.bodies[0];

export function encodeBody(contentType: string, body: Json): string {
  if (body === undefined) return '';
  if (/json/i.test(contentType)) return JSON.stringify(body, null, 2);
  if (/x-www-form-urlencoded/i.test(contentType) && body && typeof body === 'object') return Object.entries(body).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(scalar(v))}`).join('&');
  return typeof body === 'string' ? body : JSON.stringify(body, null, 2);
}

/** A request for the operation filled with example values. `requiredOnly` leaves optional parameters and fields out. */
export function buildRequest(spec: Json, op: Operation, opts: ExampleOptions & { contentType?: string; body?: Json } = {}): BuiltRequest {
  let path = op.path;
  const query: [string, string][] = [];
  const headers: Record<string, string> = {};
  for (const p of op.parameters) {
    if (p.in !== 'path' && opts.requiredOnly && !p.required) continue;
    const v = paramValue(spec, p, opts);
    if (p.in === 'path') path = path.split(`{${p.name}}`).join(encodeURIComponent(scalar(v)));
    else if (p.in === 'query') { if (Array.isArray(v)) v.forEach((x) => query.push([p.name, scalar(x)])); else query.push([p.name, scalar(v)]); }
    else if (p.in === 'header' && !/^(accept|content-type|authorization)$/i.test(p.name)) headers[p.name] = scalar(v);
  }
  const b = pickBody(op, opts.contentType);
  const req: BuiltRequest = { method: op.method, path, query, headers };
  if (b) {
    req.contentType = b.contentType;
    req.body = opts.body !== undefined ? opts.body : (b.example !== undefined && opts.useExamples !== false ? b.example : exampleFor(spec, b.schema, { ...opts, direction: 'request' }));
    req.bodyText = encodeBody(b.contentType, req.body);
    headers['Content-Type'] = b.contentType;
  }
  const ok = op.responses.find((r) => /^2/.test(r.status) && r.contentType);
  if (ok?.contentType) headers.Accept = ok.contentType;
  return req;
}

export const queryString = (q: [string, string][]) => (q.length ? `?${q.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')}` : '');
const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** A cURL command for the request. `base` is usually {{baseUrl}} or the spec's server URL. */
export function toCurl(req: BuiltRequest, base: string, security: Security[] = [], fill: (s: string) => string = (s) => s): string {
  const q = [...req.query];
  const headers = { ...req.headers };
  for (const s of security) {
    if (s.kind === 'bearer') headers.Authorization = 'Bearer {{token}}';
    else if (s.kind === 'basic') headers.Authorization = 'Basic {{basicAuth}}';
    else if (s.kind === 'apiKeyHeader') headers[s.name] = '{{apiKey}}';
    else if (s.kind === 'apiKeyQuery') q.push([s.name, '{{apiKey}}']);
    else if (s.kind === 'apiKeyCookie') headers.Cookie = `${s.name}={{apiKey}}`;
  }
  // Placeholders are filled in before shell quoting, so a value with a quote in it stays one argument.
  const url = fill(`${base}${req.path}${queryString(q).replace(/%7B%7B/g, '{{').replace(/%7D%7D/g, '}}')}`);
  const lines = [`curl -X ${req.method} ${shq(url)}`];
  for (const [k, v] of Object.entries(headers)) lines.push(`  -H ${shq(`${k}: ${fill(String(v))}`)}`);
  if (req.bodyText) lines.push(`  --data-raw ${shq(/json/i.test(req.contentType ?? '') ? JSON.stringify(req.body) : req.bodyText)}`);
  return lines.join(' \\\n');
}

export interface ResolvedCurl {
  text: string;
  /** Placeholder names with no variable in the active environment: left as {{name}} in the command. */
  missing: string[];
  /** Secret variables left as {{name}} because `includeSecrets` is off. */
  hidden: string[];
  /** Names that were replaced by their value. */
  filled: string[];
}

/**
 * The cURL command with {{baseUrl}}, {{token}}, {{apiKey}} and {{basicAuth}} filled in from the
 * app's variables. Only the URL and the headers are filled in: the request body is sent as written.
 * A name that is not defined stays as {{name}} and is reported in `missing`. Secret variables are
 * filled in only with `includeSecrets`; otherwise they stay as {{name}} and are reported in `hidden`.
 */
export function resolvedCurl(req: BuiltRequest, security: Security[] = [], vars: Variable[] = [], o: { includeSecrets?: boolean } = {}): ResolvedCurl {
  const secret = new Set(vars.filter((v) => v.secret).map((v) => v.key));
  const usable = o.includeSecrets ? vars : vars.filter((v) => !v.secret);
  const missing = new Set<string>(), hidden = new Set<string>(), filled = new Set<string>();
  const fill = (s: string) => {
    for (const m of s.matchAll(/\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g)) {
      if (usable.some((v) => v.key === m[1])) filled.add(m[1]);
      else if (secret.has(m[1])) hidden.add(m[1]);
    }
    const r = resolveTemplate(s, usable);
    r.missing.filter((n) => !secret.has(n)).forEach((n) => missing.add(n));
    return r.text;
  };
  const text = toCurl(req, '{{baseUrl}}', security, fill);
  return { text, missing: [...missing], hidden: [...hidden], filled: [...filled] };
}

/** A short text rendering of a schema's type, for parameter tables. */
export function typeLabel(spec: Json, schema: Json): string {
  const r = refName(schema);
  const s = deref(spec, schema);
  if (!s || typeof s !== 'object') return 'any';
  const named = r ? r.split('/').pop() : '';
  const t = typesOf(s).join(' | ') || (s.properties ? 'object' : s.oneOf ? 'oneOf' : s.anyOf ? 'anyOf' : s.allOf ? 'allOf' : 'any');
  if (t === 'array') return `${typeLabel(spec, s.items ?? {})}[]`;
  return `${named || t}${s.format ? ` (${s.format})` : ''}${s.enum ? `: ${s.enum.slice(0, 6).map((e: Json) => JSON.stringify(e)).join(' | ')}${s.enum.length > 6 ? ' ...' : ''}` : ''}`;
}
