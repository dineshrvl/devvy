/**
 * Simple mode: performance numbers with nothing to learn. A quick test is a short, readable k6 script
 * (written to Dmeter's own storage, never into the workspace unasked) that opens in the editor with a
 * ▶ Run button; editing a line and running again is the whole workflow. From a URL or a pasted curl.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fromCurl } from './core/k6/importers';
import { generateScript } from './core/k6/generate';
import { newSpec } from './core/k6/model';

export const quickDir = (storage: string) => path.join(storage, 'quick-tests');

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const safe = (s: string) => s.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'test';

/** A quick test of one URL: a few users for 30 seconds, a check, and the time of the whole request. */
export function quickScript(url: string, method = 'GET'): string {
  return `// Dmeter quick test. Change anything and press ▶ Run above (or save and run again).
import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  vus: 5,              // users at the same time
  duration: '30s',     // how long
  thresholds: {
    http_req_duration: ['p(95)<800'],   // 95 % of requests faster than 800 ms
    http_req_failed: ['rate<0.01'],     // fewer than 1 % errors
  },
};

export default function () {
  const res = http.request(${JSON.stringify(method)}, ${JSON.stringify(url)});
  check(res, { 'status is 2xx': (r) => r.status >= 200 && r.status < 300 });
  sleep(1);            // think time between requests, per user
}
`;
}

/** A quick test from a curl command; header secrets (Authorization, API keys) become __ENV values. */
export function curlScript(curl: string): { script: string; name: string; secrets: { name: string; value: string }[]; notes: string[] } {
  const imp = fromCurl(curl);
  if (!imp.steps.length || !imp.steps[0].url) throw new Error('That does not look like a curl command with a URL.');
  let host = 'request';
  try { host = new URL(imp.steps[0].url).host; } catch { /* keep */ }
  const spec = newSpec('http', `Quick test of ${host}`);
  spec.steps = imp.steps;
  spec.env = imp.env;
  spec.secrets = imp.secrets.map((s) => s.name);
  spec.load = { ...spec.load, preset: 'average', vus: 5, duration: '30s' };
  spec.thresholds = [{ metric: 'http_req_duration', expr: 'p(95)<800' }, { metric: 'http_req_failed', expr: 'rate<0.01' }];
  return { script: generateScript(spec), name: host, secrets: imp.secrets, notes: imp.notes };
}

/** Write a quick test file and return its path. */
export function writeQuick(storage: string, name: string, script: string): string {
  const dir = quickDir(storage);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${safe(name)}-${stamp()}.k6.js`);
  fs.writeFileSync(file, script);
  return file;
}
