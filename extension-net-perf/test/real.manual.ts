// Manual check against the real default server and example.com (not part of `npm test`):
//   npx esbuild test/real.manual.ts --bundle --platform=node --outfile=/tmp/netperf-real.js && node /tmp/netperf-real.js
import { CLOUDFLARE, measureSpeed, summaryText } from '../../studio/src/tools/network/_speed';
import { summarize } from '../../studio/src/tools/network/_curlTiming';
import { nodeTransport } from '../src/speedNode';
import { timeWithCurl, timeWithNode } from '../src/httpTiming';

(async () => {
  const t = nodeTransport(CLOUDFLARE);
  const r = await measureSpeed(t, { durationMs: 6000, streams: 6 }, () => undefined, new AbortController().signal, CLOUDFLARE.label);
  t.close();
  console.log(summaryText(r));
  console.log('bytes', r.bytesDown, r.bytesUp, 'pings', r.pings.length);
  const o = { follow: true, timeoutSeconds: 20 };
  const node = [];
  for (let i = 0; i < 3; i++) node.push(await timeWithNode('https://example.com', o));
  const curl = [];
  for (let i = 0; i < 3; i++) curl.push(await timeWithCurl('https://example.com', o));
  for (const [name, runs] of [['node', node], ['curl', curl]] as const) {
    const s = summarize(runs)[0];
    console.log(name, 'median total', s.stats.total.median.toFixed(1), 'ttfb', s.stats.ttfb.median.toFixed(1), 'tls', s.stats.tls.median.toFixed(1), 'failed', s.failed, runs[0].errormsg ?? '');
  }
})();
