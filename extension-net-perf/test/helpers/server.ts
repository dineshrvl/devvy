/** A small local HTTP server for tests: JSON, XML, echo, login with a token, slow and failing endpoints. */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface TestServer { url: string; port: number; hits: Map<string, number>; bodies: { path: string; body: string; headers: Record<string, unknown> }[]; close(): Promise<void> }

export async function startTestServer(): Promise<TestServer> {
  const hits = new Map<string, number>();
  const bodies: TestServer['bodies'] = [];
  const srv: Server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x');
    hits.set(u.pathname, (hits.get(u.pathname) ?? 0) + 1);
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      bodies.push({ path: u.pathname + u.search, body, headers: req.headers });
      const json = (code: number, v: unknown, extra: Record<string, string> = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...extra }); res.end(JSON.stringify(v)); };
      switch (u.pathname) {
        case '/login': {
          let user = '';
          try { user = JSON.parse(body).user; } catch { user = new URLSearchParams(body).get('user') ?? ''; }
          return json(user ? 200 : 401, user ? { token: `tok-${user}`, items: [{ id: 1, name: 'a' }, { id: 2, name: 'b' }, { id: 3, name: 'c' }] } : { error: 'no user' }, { 'Set-Cookie': `sid=${user}; Path=/` });
        }
        case '/me': {
          const auth = String(req.headers.authorization ?? '');
          return auth.startsWith('Bearer tok-') ? json(200, { user: auth.slice(11), cookie: req.headers.cookie ?? '' }) : json(401, { error: 'bad token' });
        }
        case '/item': return json(200, { id: Number(u.searchParams.get('id')), q: u.searchParams.get('q') });
        case '/xml': res.writeHead(200, { 'Content-Type': 'text/xml' }); return res.end('<?xml version="1.0"?><root><user id="7"><name>Ann</name></user><user id="8"><name>Bob</name></user></root>');
        case '/html': res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<html><input name="csrf" value="abc123"/><title>Hello page</title></html>');
        case '/slow': return setTimeout(() => json(200, { slow: true }), Number(u.searchParams.get('ms') ?? 300));
        case '/fail': return json(500, { error: 'boom' });
        case '/soap': {
          const a = Number(/<a>(\d+)<\/a>/.exec(body)?.[1] ?? 0), b = Number(/<b>(\d+)<\/b>/.exec(body)?.[1] ?? 0);
          res.writeHead(200, { 'Content-Type': 'text/xml' });
          return res.end(`<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><AddResponse><AddResult>${a + b}</AddResult></AddResponse></soap:Body></soap:Envelope>`);
        }
        case '/graphql': {
          let q: { query?: string; variables?: { id?: string } } = {};
          try { q = JSON.parse(body); } catch { /* empty */ }
          return json(200, q.query?.includes('bad') ? { errors: [{ message: 'bad query' }] } : { data: { user: { id: q.variables?.id ?? '0', name: 'Ann' } } });
        }
        default: return json(200, { ok: true, path: u.pathname, method: req.method, body });
      }
    });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const port = (srv.address() as AddressInfo).port;
  return { url: `http://127.0.0.1:${port}`, port, hits, bodies, close: () => new Promise((r) => { srv.closeAllConnections?.(); srv.close(() => r()); }) };
}
