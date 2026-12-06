/**
 * Calls to the Devvy backend that need more than `api.blob` gives: a JSON report in a response header,
 * or a stream of progress lines. Collected here so that views and modes share them and tests can swap them.
 */
import { api as defaultApi, BackendDown, type ApiClient } from '~/platform/api';

export interface Rect { x: number; y: number; w: number; h: number }
/** `page` counts from 1. The rectangle is in points from the top left of the page as displayed. */
export interface PageRect extends Rect { page: number }

export interface RedactedPage { page: number; method: 'content' | 'raster'; areas: number; reason?: string; glyphs?: number; images_cropped?: number; images_removed?: number; paths?: number; annotations?: number; hidden?: number }
export interface RedactReport { pages: RedactedPage[]; raster_pages: number[]; metadata_removed: number; layers_removed: number; signatures_invalidated: boolean }
export interface TextMatch { page: number; kind: string; text: string; rects: Rect[] }
export interface FindResult { matches: TextMatch[]; unread_pages: { page: number; reason: string }[]; truncated: boolean }
export interface Query { kind: string; value?: string; case?: boolean; whole_word?: boolean }

export interface SignerInfo { subject: string; issuer: string; self_signed: boolean; serial?: string; subject_full?: string; issuer_full?: string; valid_from?: string; valid_to?: string }
export interface SignInfo extends SignerInfo { field: string; level: string; visible: boolean; expired: boolean }
export interface SignatureCheck {
  field: string; kind?: string; summary: string; error?: string; signer?: SignerInfo; intact: boolean; valid: boolean; trusted: boolean;
  time?: string | null; time_source?: string | null; integrity?: string; coverage_text?: string; trust?: string; revocation?: string;
  reason?: string; location?: string; name?: string; format?: string; digest?: string; changed_after_signing?: boolean; changes_allowed?: boolean;
  timestamp?: { time: string; valid: boolean; trusted: boolean; authority: string };
}
export interface VerifyResult { signatures: SignatureCheck[]; count: number; note: string; trust_roots_supplied: number; system_trust_store: boolean }
export interface SignOptions {
  certificate: Blob; certPassword: string; name?: string; reason?: string; location?: string; contact?: string; timestampUrl?: string;
  /** A visible signature box. Leave out for an invisible signature. */
  box?: PageRect; image?: Blob | null; pdfPassword?: string;
}

async function send(api: ApiClient, path: string, init: RequestInit): Promise<Response> {
  let res: Response;
  try { res = await fetch(`${api.base}/api/studio${path}`, init); }
  catch (e) { if ((e as Error)?.name === 'AbortError') throw e; throw new BackendDown(); }
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try { const j = await res.json(); if (j?.detail) detail = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail); } catch { /* not json */ }
    if (res.status === 404 && /not found/i.test(detail)) detail = 'The running Devvy backend does not have this feature yet. Restart the backend and try again.';
    throw new Error(detail);
  }
  return res;
}
const header = <T,>(res: Response, name: string, fallback: T): T => { try { const v = res.headers.get(name); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; } };
const pdfPart = (bytes: Uint8Array | Blob, name: string) => (bytes instanceof Blob ? bytes : new File([bytes as unknown as BlobPart], name, { type: 'application/pdf' }));

/** True when the error means the backend is not running (as opposed to the backend refusing the job). */
export const isBackendDown = (e: unknown) => e instanceof BackendDown || /backend not connected|no backend/i.test(String((e as Error)?.message ?? ''));

/** Swapped out in tests. */
export const pdfBackend = {
  /** Remove what lies under the rectangles from the file itself. Pages in `report.raster_pages` come back unchanged. */
  async redact(bytes: Uint8Array | Blob, rects: PageRect[], opts: { stripMetadata?: boolean; removeHiddenLayers?: boolean } = {}, signal?: AbortSignal, api: ApiClient = defaultApi): Promise<{ bytes: Uint8Array; report: RedactReport }> {
    const form = new FormData();
    form.append('file', pdfPart(bytes, 'document.pdf'), 'document.pdf');
    form.append('rects', JSON.stringify(rects.map((r) => ({ page: r.page, x: r.x, y: r.y, w: r.w, h: r.h }))));
    form.append('strip_metadata', String(!!opts.stripMetadata));
    form.append('remove_hidden_layers', String(!!opts.removeHiddenLayers));
    const res = await send(api, '/pdf/redact', { method: 'POST', body: form, signal });
    const report = header<RedactReport | null>(res, 'X-Redaction-Report', null);
    if (!report) throw new Error('The backend did not say what it redacted, so its result cannot be trusted. Restart the backend and try again.');
    return { bytes: new Uint8Array(await res.arrayBuffer()), report };
  },
  async find(bytes: Uint8Array | Blob, queries: Query[], signal?: AbortSignal, api: ApiClient = defaultApi): Promise<FindResult> {
    const form = new FormData();
    form.append('file', pdfPart(bytes, 'document.pdf'), 'document.pdf');
    form.append('queries', JSON.stringify(queries));
    return (await send(api, '/pdf/find-text', { method: 'POST', body: form, signal })).json();
  },
  async sign(bytes: Uint8Array | Blob, o: SignOptions, signal?: AbortSignal, api: ApiClient = defaultApi): Promise<{ bytes: Uint8Array; info: SignInfo | null }> {
    const form = new FormData();
    form.append('file', pdfPart(bytes, 'document.pdf'), 'document.pdf');
    form.append('certificate', o.certificate, 'certificate.p12');
    form.append('cert_password', o.certPassword);
    for (const [k, v] of Object.entries({ name: o.name, reason: o.reason, location: o.location, contact: o.contact, timestamp_url: o.timestampUrl, password: o.pdfPassword })) if (v) form.append(k, v);
    if (o.box) {
      form.append('visible', 'true'); form.append('page', String(o.box.page));
      for (const k of ['x', 'y', 'w', 'h'] as const) form.append(k, String(o.box[k]));
      if (o.image) form.append('image', o.image, 'signature.png');
    }
    const res = await send(api, '/pdf/sign', { method: 'POST', body: form, signal });
    return { bytes: new Uint8Array(await res.arrayBuffer()), info: header<SignInfo | null>(res, 'X-Signature-Info', null) };
  },
  async verify(file: Blob, roots: Blob[] = [], useSystemTrust = true, signal?: AbortSignal, api: ApiClient = defaultApi, password = ''): Promise<VerifyResult> {
    const form = new FormData();
    form.append('file', file, 'document.pdf');
    if (password) form.append('password', password);
    roots.forEach((r, i) => form.append('trust_roots', r, `root-${i}.pem`));
    form.append('use_system_trust', String(useSystemTrust));
    return (await send(api, '/pdf/verify-signatures', { method: 'POST', body: form, signal })).json();
  },
  async testCertificate(name: string, password: string, days: number, signal?: AbortSignal, api: ApiClient = defaultApi): Promise<Blob> {
    const form = new FormData();
    form.append('name', name); form.append('password', password); form.append('days', String(days));
    return (await send(api, '/pdf/test-certificate', { method: 'POST', body: form, signal })).blob();
  },
};

export interface OcrLanguage { code: string; name: string; installed: boolean; downloadable: boolean; bytes?: number; source?: 'system' | 'downloaded' }
export const ocrBackend = {
  async list(signal?: AbortSignal, api: ApiClient = defaultApi): Promise<{ available: boolean; folder: string; languages: OcrLanguage[] }> {
    return (await send(api, '/ocr/languages', { signal })).json();
  },
  async size(code: string, signal?: AbortSignal, api: ApiClient = defaultApi): Promise<number> {
    return ((await (await send(api, `/ocr/languages/${encodeURIComponent(code)}/size`, { signal })).json()) as { bytes: number }).bytes;
  },
  /** Download a language to the backend, reporting bytes received as they arrive. */
  async download(code: string, onProgress?: (received: number, total: number) => void, signal?: AbortSignal, api: ApiClient = defaultApi): Promise<number> {
    const res = await send(api, `/ocr/languages/${encodeURIComponent(code)}/download?progress=true`, { method: 'POST', signal });
    const reader = res.body?.getReader();
    const lines = async function* () {
      if (!reader) { yield* (await res.text()).split('\n'); return; }
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let at: number;
        while ((at = buf.indexOf('\n')) >= 0) { yield buf.slice(0, at); buf = buf.slice(at + 1); }
      }
      if (buf.trim()) yield buf;
    };
    let bytes = -1;
    for await (const line of lines()) {
      if (!line.trim()) continue;
      const step = JSON.parse(line) as { received?: number; total?: number; done?: boolean; bytes?: number; error?: string };
      if (step.error) throw new Error(step.error);
      if (step.done) bytes = step.bytes ?? 0;
      else if (step.received !== undefined) onProgress?.(step.received, step.total ?? 0);
    }
    if (bytes < 0) throw new Error('The download stopped before it finished. Nothing was installed.');
    return bytes;
  },
  async remove(code: string, signal?: AbortSignal, api: ApiClient = defaultApi): Promise<void> {
    await send(api, `/ocr/languages/${encodeURIComponent(code)}`, { method: 'DELETE', signal });
  },
};
