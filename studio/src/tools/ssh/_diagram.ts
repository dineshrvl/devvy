/**
 * The tunnel diagram: your computer, the jump hosts and the server in a row joined by the SSH connection,
 * and one lane per forward showing which side listens on which port and where the traffic goes.
 * Returns SVG markup (labels escaped) drawn with the app's colour variables, so it follows the theme.
 */
import type { Fwd, TunnelModel } from './_cmdCore';
import { SERVICE } from './_cmdCore';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const col = (name: string, a = 1) => `rgb(var(--${name}) / ${a})`;
const clip = (s: string, n = 22) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const isLocal = (h: string) => ['localhost', '127.0.0.1', '::1', ''].includes(h);

const BOX_W = 150, BOX_H = 46, GAP = 46, TOP = 16, LANE = 58;

export function tunnelSvg(m: TunnelModel): string {
  const hops = m.hops;
  const n = hops.length;
  const extra = m.forwards.some((f) => (f.kind === 'L' && !isLocal(f.host)) || f.kind === 'D') ? 1 : 0;
  const cols = n + extra;
  const W = 20 + cols * (BOX_W + GAP);
  const H = TOP + BOX_H + 30 + Math.max(1, m.forwards.length) * LANE;
  const x = (i: number) => 10 + i * (BOX_W + GAP);
  const cx = (i: number) => x(i) + BOX_W / 2;
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Tunnel diagram" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11">`);
  out.push(`<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:${col('fg-muted')}"/></marker>`
    + `<marker id="arra" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:${col('accent')}"/></marker></defs>`);
  const box = (i: number, label: string, sub: string, strong = false) => {
    out.push(`<rect x="${x(i)}" y="${TOP}" width="${BOX_W}" height="${BOX_H}" rx="8" style="fill:${col('raised')};stroke:${strong ? col('accent') : col('line-strong')};stroke-width:${strong ? 1.6 : 1}"/>`);
    out.push(`<text x="${cx(i)}" y="${TOP + 19}" text-anchor="middle" font-weight="600" style="fill:${col('fg')}">${esc(clip(label))}</text>`);
    out.push(`<text x="${cx(i)}" y="${TOP + 35}" text-anchor="middle" style="fill:${col('fg-subtle')}">${esc(sub)}</text>`);
  };
  hops.forEach((h, i) => box(i, h, i === 0 ? 'ssh client' : i === n - 1 ? 'SSH server' : 'jump host', i === n - 1));
  for (let i = 0; i < n - 1; i++) {
    const y = TOP + BOX_H / 2;
    out.push(`<line x1="${x(i) + BOX_W}" y1="${y}" x2="${x(i + 1) - 2}" y2="${y}" style="stroke:${col('accent')};stroke-width:2" marker-end="url(#arra)"/>`);
    out.push(`<text x="${x(i) + BOX_W + GAP / 2}" y="${y - 6}" text-anchor="middle" style="fill:${col('accent')}" font-size="10">SSH</text>`);
  }
  let destBox = false;
  m.forwards.forEach((f: Fwd, k) => {
    const y = TOP + BOX_H + 34 + k * LANE;
    const pill = (i: number, text: string) => {
      const w = Math.min(BOX_W, 14 + text.length * 6.2);
      out.push(`<rect x="${cx(i) - w / 2}" y="${y - 11}" width="${w}" height="22" rx="11" style="fill:${col('accent', 0.12)};stroke:${col('accent')}"/>`);
      out.push(`<text x="${cx(i)}" y="${y + 4}" text-anchor="middle" style="fill:${col('accent')}" font-weight="600">${esc(text)}</text>`);
      return w / 2;
    };
    const end = (i: number, text: string, sub = '') => {
      out.push(`<text x="${cx(i)}" y="${y + 4}" text-anchor="middle" style="fill:${col('fg')}">${esc(clip(text, 24))}</text>`);
      if (sub) out.push(`<text x="${cx(i)}" y="${y + 18}" text-anchor="middle" style="fill:${col('fg-subtle')}" font-size="10">${esc(sub)}</text>`);
    };
    const line = (x1: number, x2: number, dashed = false) => out.push(`<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" style="stroke:${col('fg-muted')};stroke-width:1.4${dashed ? ';stroke-dasharray:4 3' : ''}" marker-end="url(#arr)"/>`);
    const listenOn = (bind: string) => (bind && !isLocal(bind) ? (bind === '*' || bind === '0.0.0.0' ? 'all interfaces' : bind) : 'localhost');
    out.push(`<text x="4" y="${y - 16}" style="fill:${col('fg-subtle')}" font-size="10">-${f.kind} ${esc(f.kind === 'D' ? f.listen : `${f.listen}${f.host ? ` → ${f.host}:${f.port}` : ''}`)}</text>`);
    if (f.kind === 'L') {
      const half = pill(0, `${listenOn(f.bind)}:${f.listen}`);
      const svc = SERVICE[f.port] ? ` ${SERVICE[f.port]}` : '';
      if (isLocal(f.host)) { line(cx(0) + half, cx(n - 1) - 40); end(n - 1, `:${f.port}${svc}`, 'on the server itself'); }
      else { destBox = true; line(cx(0) + half, cx(n) - 50); end(n, `${f.host}:${f.port}`, `${svc.trim() || 'reached'} from ${clip(hops[n - 1], 14)}`); }
    } else if (f.kind === 'R') {
      const half = pill(n - 1, `${f.bind && !isLocal(f.bind) ? listenOn(f.bind) : 'server localhost'}:${f.listen}`);
      line(cx(n - 1) - half, cx(0) + 40);
      end(0, f.host ? `${f.host}:${f.port}` : 'SOCKS', f.host ? (isLocal(f.host) ? 'on your computer' : 'reached from your computer') : 'leaves from your computer');
    } else {
      destBox = true;
      const half = pill(0, `SOCKS ${listenOn(f.bind)}:${f.listen}`);
      line(cx(0) + half, cx(n) - 40, true);
      end(n, 'any host:port', `leaves from ${clip(hops[n - 1], 14)}`);
    }
  });
  if (!m.forwards.length) out.push(`<text x="10" y="${TOP + BOX_H + 40}" style="fill:${col('fg-subtle')}">No port forwards yet: add -L, -R or -D.</text>`);
  void destBox;
  out.push('</svg>');
  return out.join('');
}
