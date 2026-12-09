/**
 * Small, dependency-free SVG charts for the networking tools, returned as an `html` output.
 * Light and dark steps of one validated categorical palette; one y-axis per chart; a hover
 * crosshair with a tooltip (the preview frame allows scripts); a legend from two series up.
 */
import type { Output } from '~/core/types';

export interface Series { name: string; points: [number, number | null][]; /** Draw dots only (losses, samples). */ dots?: boolean; step?: boolean }
export interface ChartSpec { title: string; x: string; y: string; series: Series[]; /** Lower bound of y; default 0. */ yMin?: number; xFmt?: (v: number) => string; yFmt?: (v: number) => string; markers?: { x: number; label: string }[] }

const LIGHT = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const DARK = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** 1, 2, 5 steps. */
export function niceTicks(lo: number, hi: number, n = 5): number[] {
  if (!(hi > lo)) hi = lo + 1;
  const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) ?? 10 * mag;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

export const shortNum = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1e9) return `${+(v / 1e9).toPrecision(3)}G`;
  if (a >= 1e6) return `${+(v / 1e6).toPrecision(3)}M`;
  if (a >= 1e4) return `${+(v / 1e3).toPrecision(3)}k`;
  return `${+v.toPrecision(4)}`;
};

function chartSvg(c: ChartSpec, idx: number): string {
  const W = 760, H = 300, L = 64, R = 16, T = 34, B = 44;
  const all = c.series.flatMap((s) => s.points.filter((p) => p[1] !== null && isFinite(p[1] as number)));
  if (!all.length) return `<section><h2>${esc(c.title)}</h2><p class="muted">No data to chart.</p></section>`;
  let x0 = Math.min(...all.map((p) => p[0])), x1 = Math.max(...all.map((p) => p[0]));
  if (x1 === x0) x1 = x0 + 1;
  const y0 = c.yMin ?? Math.min(0, ...all.map((p) => p[1] as number));
  let y1 = Math.max(...all.map((p) => p[1] as number));
  if (y1 <= y0) y1 = y0 + 1;
  const yt = niceTicks(y0, y1);
  y1 = Math.max(y1, yt[yt.length - 1]);
  const xt = niceTicks(x0, x1, 6);
  const sx = (v: number) => L + ((v - x0) / (x1 - x0)) * (W - L - R);
  const sy = (v: number) => H - B - ((v - y0) / (y1 - y0)) * (H - T - B);
  const xf = c.xFmt ?? shortNum, yf = c.yFmt ?? shortNum;
  const grid = yt.map((v) => `<line x1="${L}" x2="${W - R}" y1="${sy(v)}" y2="${sy(v)}" class="grid"/><text x="${L - 6}" y="${sy(v) + 4}" text-anchor="end" class="tick">${esc(yf(v))}</text>`).join('')
    + xt.filter((v) => v >= x0 && v <= x1).map((v) => `<text x="${sx(v)}" y="${H - B + 16}" text-anchor="middle" class="tick">${esc(xf(v))}</text>`).join('');
  const marks = c.series.map((s, i) => {
    const col = `var(--s${i % 8})`;
    if (s.dots) return s.points.filter((p) => p[1] !== null).map((p) => `<circle cx="${sx(p[0]).toFixed(1)}" cy="${sy(p[1] as number).toFixed(1)}" r="4" fill="${col}" stroke="var(--bg)" stroke-width="2"/>`).join('');
    let d = '', open = false, prevY = 0;
    for (const [x, y] of s.points) {
      if (y === null || !isFinite(y)) { open = false; continue; }
      const X = sx(x).toFixed(1), Y = sy(y).toFixed(1);
      if (!open) d += `M${X},${Y}`;
      else d += s.step ? `H${X}V${Y}` : `L${X},${Y}`;
      open = true; prevY = y;
    }
    void prevY;
    return `<path d="${d}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round"/>`;
  }).join('');
  const markers = (c.markers ?? []).filter((m) => m.x >= x0 && m.x <= x1).map((m) => `<line x1="${sx(m.x)}" x2="${sx(m.x)}" y1="${T}" y2="${H - B}" class="marker"><title>${esc(m.label)}</title></line>`).join('');
  const legend = c.series.length > 1 ? `<div class="legend">${c.series.map((s, i) => `<span><i style="background:var(--s${i % 8})"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
  const data = JSON.stringify({ x0, x1, L, R, W, s: c.series.map((s) => ({ n: s.name, p: s.points.filter((p) => p[1] !== null).map((p) => [p[0], p[1]]) })), xl: c.x, yl: c.y });
  return `<section><h2>${esc(c.title)}</h2>${legend}<div class="wrap"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(c.title)}" data-chart="${idx}">
<text x="${L}" y="${T - 12}" class="axis">${esc(c.y)}</text><text x="${W - R}" y="${H - 8}" text-anchor="end" class="axis">${esc(c.x)}</text>
${grid}<line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" class="base"/>${markers}${marks}<line class="cross" y1="${T}" y2="${H - B}" x1="-10" x2="-10"/></svg><div class="tip"></div></div>
<script type="application/json" id="d${idx}">${data.replace(/</g, '\\u003c')}</script></section>`;
}

const SCRIPT = `document.querySelectorAll('svg[data-chart]').forEach(function(svg){var d=JSON.parse(document.getElementById('d'+svg.dataset.chart).textContent);var tip=svg.parentNode.querySelector('.tip');var cr=svg.querySelector('.cross');
svg.addEventListener('mousemove',function(e){var r=svg.getBoundingClientRect();var px=(e.clientX-r.left)*d.W/r.width;var x=d.x0+(px-d.L)/(d.W-d.L-d.R)*(d.x1-d.x0);if(px<d.L||px>d.W-d.R){tip.style.display='none';cr.setAttribute('x1',-10);cr.setAttribute('x2',-10);return;}
var lines=[];d.s.forEach(function(s){var best=null,bd=1/0;for(var i=0;i<s.p.length;i++){var dd=Math.abs(s.p[i][0]-x);if(dd<bd){bd=dd;best=s.p[i];}}if(best)lines.push((d.s.length>1?s.n+': ':'')+(+best[1].toPrecision(5)));});
cr.setAttribute('x1',px);cr.setAttribute('x2',px);tip.style.display='block';tip.textContent=d.xl+' '+(+x.toPrecision(5))+'\\n'+lines.join('\\n');tip.style.left=Math.min(e.clientX-r.left+12,r.width-180)+'px';tip.style.top=(e.clientY-r.top+12)+'px';});
svg.addEventListener('mouseleave',function(){tip.style.display='none';cr.setAttribute('x1',-10);cr.setAttribute('x2',-10);});});`;

const vars = (p: string[]) => p.map((c, i) => `--s${i}:${c};`).join('');

export function chartsHtml(charts: ChartSpec[], note?: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
:root{color-scheme:light;--bg:#fff;--fg:#191919;--muted:#666;--grid:#e6e6e6;${vars(LIGHT)}}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;--bg:#191919;--fg:#efefef;--muted:#9c9c9c;--grid:#333;${vars(DARK)}}}
body{margin:0;padding:12px 16px;background:var(--bg);color:var(--fg);font:13px system-ui,sans-serif}
h2{font-size:13px;font-weight:600;margin:12px 0 4px}.muted{color:var(--muted)}
.wrap{position:relative;max-width:900px}svg{width:100%;height:auto;display:block}
.grid{stroke:var(--grid);stroke-width:1}.base{stroke:var(--muted);stroke-width:1}.tick,.axis{fill:var(--muted);font-size:11px}
.cross{stroke:var(--muted);stroke-width:1;stroke-dasharray:3 3}.marker{stroke:var(--muted);stroke-width:1;stroke-dasharray:2 4}
.legend{display:flex;flex-wrap:wrap;gap:12px;font-size:12px;color:var(--fg)}.legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px;vertical-align:-1px}
.tip{display:none;position:absolute;pointer-events:none;background:var(--bg);color:var(--fg);border:1px solid var(--grid);border-radius:6px;padding:4px 8px;font-size:12px;white-space:pre;box-shadow:0 2px 8px rgba(0,0,0,.15)}
</style></head><body>${note ? `<p class="muted">${esc(note)}</p>` : ''}${charts.map(chartSvg).join('')}<script>${SCRIPT}</script></body></html>`;
}

export const chartOutput = (charts: ChartSpec[], filename = 'charts.html', note?: string): Output => {
  const html = chartsHtml(charts, note);
  return { kind: 'html', html, source: html, filename };
};
