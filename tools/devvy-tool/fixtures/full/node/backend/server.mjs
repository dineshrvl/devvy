// The Devvy HTTP tool contract in Node.js, no dependencies.
//
//   GET  /health   -> {"ok": true}
//   POST /run      {"inputs": {"text": "..."}, "options": {"wpm": 200}} -> {"outputs": {"stats": {...}}}
//
// Devvy starts it with PORT set and, when it sets DEVVY_TOOL_TOKEN, sends that token in the
// X-Devvy-Tool-Token header; requests without it are refused. It listens on 127.0.0.1 only.
import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';

const TOKEN = process.env.DEVVY_TOOL_TOKEN ?? '';

/** The tool itself. */
export function stats(text, wpm = 200) {
  if (typeof text !== 'string') throw new Error("The input 'text' is required.");
  const words = (text.match(/\S+/g) ?? []).length;
  const speed = Number(wpm) > 0 ? Number(wpm) : 200;
  return {
    words,
    lines: text === '' ? 0 : text.split(/\r\n|\r|\n/).length,
    characters: [...text].length,
    readingSeconds: Math.round((words / speed) * 60),
  };
}

const authorised = (req) => {
  if (!TOKEN) return true;
  const given = Buffer.from(String(req.headers['x-devvy-tool-token'] ?? ''));
  const want = Buffer.from(TOKEN);
  return given.length === want.length && timingSafeEqual(given, want);
};

function send(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) });
  res.end(data);
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true });
  if (req.method !== 'POST' || req.url !== '/run') return send(res, 404, { error: 'Not found' });
  if (!authorised(req)) return send(res, 401, { error: 'Missing or wrong X-Devvy-Tool-Token' });
  const chunks = [];
  let size = 0;
  req.on('data', (c) => { size += c.length; if (size > 10 * 1024 * 1024) req.destroy(); else chunks.push(c); });
  req.on('end', () => {
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { return send(res, 400, { error: 'The body is not JSON' }); }
    try { send(res, 200, { outputs: { stats: stats(body.inputs?.text, body.options?.wpm) } }); }
    catch (e) { send(res, 400, { error: e.message }); }
  });
});

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).pop())) {
  const port = Number(process.env.PORT ?? 8080);
  server.listen(port, '127.0.0.1', () => console.log(`text-stats listening on http://127.0.0.1:${port}`));
}
