/**
 * The speed test's transport in a browser (Speed Test screen): fetch streams for downloads, counted
 * chunk by chunk; XMLHttpRequest for uploads, because only it reports upload progress; small GETs
 * for latency, timed with Resource Timing where the server allows it (Timing-Allow-Origin) and with
 * the server's own processing time (Server-Timing) taken off.
 */
import { downUrl, serverTimingMs, type SpeedServer, type SpeedTransport } from './_speed';

let payload: Uint8Array<ArrayBuffer> | null = null;
/** Random bytes to upload (random, so nothing on the way can compress them), made once. */
function body(bytes: number): Blob {
  if (!payload || payload.length < bytes) {
    payload = new Uint8Array(bytes);
    for (let i = 0; i < bytes; i += 65536) crypto.getRandomValues(payload.subarray(i, Math.min(bytes, i + 65536)));
  }
  return new Blob([payload.subarray(0, bytes) as BlobPart]);
}

let seq = 0;
const bust = (url: string) => `${url}${url.includes('?') ? '&' : '?'}r=${Date.now().toString(36)}${(seq++).toString(36)}`;

export function browserTransport(server: SpeedServer): SpeedTransport {
  const pingBase = server.ping || downUrl(server.down, 0);
  return {
    async download(bytes, onBytes, signal) {
      const res = await fetch(bust(downUrl(server.down, bytes)), { cache: 'no-store', signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const reader = res.body?.getReader();
      if (!reader) { onBytes((await res.arrayBuffer()).byteLength); return; }
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        onBytes(value.byteLength);
      }
    },
    upload(bytes, onBytes, signal) {
      return new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        let sent = 0;
        const to = (n: number) => { if (n > sent) { onBytes(n - sent); sent = n; } };
        xhr.upload.onprogress = (e) => to(e.loaded);
        xhr.onload = () => { if (xhr.status >= 200 && xhr.status < 400) { to(bytes); resolve(); } else reject(new Error(`HTTP ${xhr.status}`)); };
        xhr.onerror = () => reject(new Error('The upload failed (network error, or the server does not allow it from this page).'));
        xhr.onabort = () => reject(new DOMException('Stopped', 'AbortError'));
        signal.addEventListener('abort', () => xhr.abort(), { once: true });
        xhr.open('POST', bust(server.up));
        xhr.send(body(bytes));
      });
    },
    async ping(signal) {
      const url = bust(pingBase);
      const t0 = performance.now();
      const res = await fetch(url, { cache: 'no-store', signal });
      await res.arrayBuffer();
      const wall = performance.now() - t0;
      const e = performance.getEntriesByName(url).pop() as PerformanceResourceTiming | undefined;
      // Without Timing-Allow-Origin the detailed times are 0: fall back to the time the page saw.
      const rt = e && e.requestStart > 0 && e.responseStart > e.requestStart ? e.responseStart - e.requestStart : wall;
      return Math.max(0.1, rt - serverTimingMs(res.headers.get('server-timing')));
    },
  };
}
