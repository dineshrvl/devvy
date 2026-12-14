/** Small inline-SVG charts (line charts, sparklines, bars), shared by the webviews and the HTML reports. No libraries. */

export interface Line { name: string; color: string; points: [number, number][]; dashed?: boolean }

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export function niceMax(v: number): number {
  if (!isFinite(v) || v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

export const fmtNum = (v: number, unit = ''): string => (!isFinite(v) ? '–' : `${Math.abs(v) >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1) + 'k' : Math.abs(v) >= 100 || Number.isInteger(v) ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)}${unit}`);
export const fmtSec = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)}h${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m` : s >= 60 ? `${Math.floor(s / 60)}m${String(Math.round(s % 60)).padStart(2, '0')}s` : `${Math.round(s)}s`);

/** A line chart over time (x in seconds) with a legend. */
export function lineChart(lines: Line[], o: { title?: string; unit?: string; w?: number; h?: number; yMax?: number } = {}): string {
  const W = o.w ?? 560, H = o.h ?? 180, L = 46, R = 10, T = o.title ? 22 : 8, B = 34;
  const xs = lines.flatMap((l) => l.points.map((p) => p[0])), ys = lines.flatMap((l) => l.points.map((p) => p[1])).filter(isFinite);
  const xMax = Math.max(1, ...xs), yMax = o.yMax ?? niceMax(Math.max(0, ...ys));
  const sx = (x: number) => L + (x / xMax) * (W - L - R), sy = (y: number) => T + (H - T - B) * (1 - Math.min(1, Math.max(0, y / yMax)));
  let g = '';
  for (let i = 0; i <= 4; i++) { const y = (yMax * i) / 4; g += `<line x1="${L}" x2="${W - R}" y1="${sy(y).toFixed(1)}" y2="${sy(y).toFixed(1)}" style="stroke:currentColor;opacity:.12"/><text x="${L - 4}" y="${(sy(y) + 4).toFixed(1)}" text-anchor="end" style="fill:currentColor;opacity:.6">${fmtNum(y)}</text>`; }
  for (let i = 0; i <= 4; i++) { const x = (xMax * i) / 4; g += `<text x="${sx(x).toFixed(1)}" y="${H - B + 14}" text-anchor="middle" style="fill:currentColor;opacity:.6">${fmtSec(x)}</text>`; }
  for (const l of lines) {
    const pts = l.points.filter((p) => isFinite(p[1]));
    if (!pts.length) continue;
    g += `<polyline fill="none" style="stroke:${l.color};stroke-width:1.6${l.dashed ? ';stroke-dasharray:4 3' : ''}" points="${pts.map((p) => `${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)}`).join(' ')}"><title>${esc(l.name)}</title></polyline>`;
  }
  let lx = L;
  for (const l of lines) { g += `<rect x="${lx}" y="${H - 12}" width="10" height="3" style="fill:${l.color}"/><text x="${lx + 14}" y="${H - 8}" style="fill:currentColor">${esc(l.name)}</text>`; lx += 24 + l.name.length * 6.2; }
  const title = o.title ? `<text x="0" y="14" style="fill:currentColor;font-weight:600">${esc(o.title)}${o.unit ? ` <tspan style="opacity:.6;font-weight:400">(${esc(o.unit)})</tspan>` : ''}</text>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px;font:11px system-ui,sans-serif" role="img" aria-label="${esc(o.title ?? 'chart')}">${title}${g}</svg>`;
}

/** A tiny trend line for a list of values (oldest first); the last point is marked. */
export function sparkline(values: number[], color = 'currentColor', w = 90, h = 22): string {
  const v = values.filter(isFinite);
  if (v.length < 2) return `<svg width="${w}" height="${h}"></svg>`;
  const max = Math.max(...v), min = Math.min(...v), span = max - min || 1;
  const pts = v.map((y, i) => [(i / (v.length - 1)) * (w - 4) + 2, h - 3 - ((y - min) / span) * (h - 6)]);
  const last = pts[pts.length - 1];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline fill="none" style="stroke:${color};stroke-width:1.4" points="${pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')}"/><circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="2" style="fill:${color}"/></svg>`;
}

/** Horizontal bars: label, value. */
export function bars(items: { label: string; value: number; color?: string }[], o: { unit?: string; w?: number } = {}): string {
  const W = o.w ?? 560, row = 20, L = 170;
  const max = Math.max(1, ...items.map((i) => i.value));
  const body = items.map((it, k) => {
    const y = k * row, w = ((W - L - 70) * it.value) / max;
    return `<text x="0" y="${y + 14}" style="fill:currentColor">${esc(it.label.length > 28 ? it.label.slice(0, 27) + '…' : it.label)}<title>${esc(it.label)}</title></text><rect x="${L}" y="${y + 4}" width="${Math.max(1, w).toFixed(1)}" height="12" rx="2" style="fill:${it.color ?? '#3794ff'}"/><text x="${(L + w + 6).toFixed(1)}" y="${y + 14}" style="fill:currentColor;opacity:.8">${fmtNum(it.value, o.unit ?? '')}</text>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${items.length * row + 4}" width="100%" style="max-width:${W}px;font:11px system-ui,sans-serif">${body}</svg>`;
}

export const PALETTE = { blue: '#3794ff', orange: '#f47230', green: '#2ea043', red: '#e5534b', purple: '#9b6bdf', yellow: '#d29922', grey: '#8a8a8a', teal: '#00a888' };
