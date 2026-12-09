/**
 * Devvy tool helper for Node.js: write one function, Devvy does the rest. No dependencies.
 *
 *   import devvy from './devvy.mjs';
 *   devvy.tool(async (inputs, options) => inputs.text.toUpperCase());
 *
 * What the function returns becomes the reply: a string is the output "result", an object is the
 * outputs by id (or a full reply when it has "outputs", "files" or "error"). Throw for an error.
 * devvy.outputDir() is the folder for output files; list them as { files: [{ name, path }] }.
 *
 * It speaks both Devvy contracts. Started as a command (the default): one JSON request on stdin, one
 * JSON reply on stdout. Started as a service (DEVVY_PORT set, backend type "http"): GET /health and
 * POST /run on 127.0.0.1, refusing requests without the DEVVY_TOOL_TOKEN. Bulk requests
 * ({ items: [...] }) are answered item by item.
 *
 * Vendored by devvy-tool (tools/devvy-tool/sdk/node/devvy.mjs); copy it next to your main file.
 */
import http from 'node:http';

const REPLY_KEYS = new Set(['outputs', 'files', 'error', 'logs']);
let started = false;

/** The folder to write output files into (a fresh temporary folder for each run). */
export const outputDir = () => process.env.DEVVY_OUTPUT_DIR || process.cwd();

function toReply(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const keys = Object.keys(value);
    if (keys.length && keys.every((k) => REPLY_KEYS.has(k)) && ('outputs' in value || 'files' in value || 'error' in value)) return value;
    return { outputs: value };
  }
  if (value === undefined || value === null) return { outputs: {} };
  if (typeof value === 'string') return { outputs: { result: value } };
  if (typeof value === 'number' || typeof value === 'boolean') return { outputs: { result: JSON.stringify(value) } };
  return { outputs: { result: JSON.stringify(value, null, 2) } };
}

async function one(fn, inputs, options) {
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  try { return toReply(await fn(obj(inputs), obj(options))); } catch (e) { return { error: String(e?.message ?? e) || 'Error' }; }
}

/** The reply for one request ({ inputs, options } or { items: [...] }). */
export async function handle(request, fn) {
  if (!request || typeof request !== 'object') return { error: 'The request is not a JSON object.' };
  if (Array.isArray(request.items)) {
    const items = [];
    for (const it of request.items) items.push(await one(fn, it?.inputs, it?.options));
    return { items };
  }
  return one(fn, request.inputs, request.options);
}

async function serveStdin(fn) {
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  let reply;
  try { reply = await handle(text.trim() ? JSON.parse(text) : {}, fn); } catch (e) { reply = { error: `The request is not JSON: ${e.message}` }; }
  process.stdout.write(`${JSON.stringify(reply)}\n`);
}

function serveHttp(fn, port) {
  const token = process.env.DEVVY_TOOL_TOKEN || '';
  const send = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  http.createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true });
    if (req.method !== 'POST' || req.url !== '/run') return send(res, 404, { error: 'not found' });
    if (token && req.headers['x-devvy-tool-token'] !== token) return send(res, 401, { error: 'This service only answers Devvy.' });
    let text = '';
    for await (const chunk of req) text += chunk;
    let request;
    try { request = JSON.parse(text || '{}'); } catch { return send(res, 400, { error: 'The request is not JSON.' }); }
    send(res, 200, await handle(request, fn));
  }).listen(Number(port), '127.0.0.1');
}

/** Answer Devvy with fn: as a service when DEVVY_PORT is set, else one request on stdin. */
export function tool(fn) {
  if (typeof fn !== 'function') throw new TypeError('devvy.tool needs a function (inputs, options) => result');
  if (started) return fn;
  started = true;
  // After the rest of the file has run, so helpers defined below the call exist.
  setImmediate(() => (process.env.DEVVY_PORT ? serveHttp(fn, process.env.DEVVY_PORT) : serveStdin(fn)));
  return fn;
}

export default { tool, handle, outputDir };
