/**
 * The Data Profiler's downloadable report: one self-contained HTML file (styles and charts inline, no
 * scripts, no links to anything), so it opens anywhere and can be mailed or attached to a ticket.
 */
import { fmtNum, type ColumnProfile, type Profile } from './_profile';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Bars as an inline SVG (no script, scales with the page). */
export function barsSvg(counts: number[], labels: string[] = [], w = 280, h = 70, colour = '#10b981'): string {
  if (!counts.length) return '';
  const max = Math.max(...counts, 1), bw = w / counts.length;
  const bars = counts.map((c, i) => {
    const bh = Math.max(c ? 1 : 0, (c / max) * (h - 2));
    return `<rect x="${(i * bw + 0.5).toFixed(1)}" y="${(h - bh).toFixed(1)}" width="${Math.max(1, bw - 1).toFixed(1)}" height="${bh.toFixed(1)}" fill="${colour}"><title>${esc(labels[i] ?? '')}: ${c.toLocaleString('en-US')}</title></rect>`;
  }).join('');
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Histogram">${bars}</svg>`;
}

/** A blue-white-red colour for a correlation from -1 to 1. */
export function corrColour(r: number | null): string {
  if (r == null) return '#f3f4f6';
  const a = Math.min(1, Math.abs(r));
  const [cr, cg, cb] = r >= 0 ? [220, 38, 38] : [37, 99, 235];
  const mix = (c: number) => Math.round(255 + (c - 255) * a);
  return `rgb(${mix(cr)},${mix(cg)},${mix(cb)})`;
}

export function statRows(c: ColumnProfile): [string, string][] {
  const rows: [string, string][] = [
    ['Type', c.type], ['Values', c.count.toLocaleString('en-US')], ['Missing', `${c.missing.toLocaleString('en-US')} (${fmtNum(c.missingPct, 1)}%)`],
    ['Distinct', c.distinct.toLocaleString('en-US')],
  ];
  if (c.mean !== undefined) {
    rows.push(['Min', fmtNum(c.min)], ['Max', fmtNum(c.max)], ['Mean', fmtNum(c.mean)], ['Median', fmtNum(c.median)],
      ['Std deviation', fmtNum(c.std)], ['25th percentile', fmtNum(c.p25)], ['75th percentile', fmtNum(c.p75)], ['Sum', fmtNum(c.sum)],
      ['Zeros', (c.zeros ?? 0).toLocaleString('en-US')], ['Negative', (c.negatives ?? 0).toLocaleString('en-US')]);
  }
  if (c.first) rows.push(['Earliest', c.first], ['Latest', c.last ?? '']);
  if (c.minLength !== undefined) rows.push(['Length', `${c.minLength} to ${c.maxLength} characters, ${fmtNum(c.meanLength, 1)} on average`]);
  if (c.invalid) rows.push(['Not of this type', c.invalid.toLocaleString('en-US')]);
  return rows;
}

export function profileReportHtml(p: Profile, title: string): string {
  const cols = p.columns.map((c) => {
    const stats = statRows(c).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('');
    const max = Math.max(1, ...c.top.map((t) => t.count));
    const top = c.top.length ? `<h4>Most common</h4><table class="top">${c.top.map((t) => `<tr><td class="v">${esc(t.value.length > 60 ? `${t.value.slice(0, 60)}...` : t.value)}</td><td class="bar"><span style="width:${((t.count / max) * 100).toFixed(1)}%"></span></td><td class="n">${t.count.toLocaleString('en-US')}</td></tr>`).join('')}</table>` : '';
    const hist = c.histogram ? `<h4>Distribution</h4>${barsSvg(c.histogram.counts, c.histogram.labels)}` : '';
    return `<section class="col"><h3>${esc(c.name)} <small>${esc(c.type)}</small></h3><div class="grid"><table class="stats">${stats}</table><div>${hist}${top}</div></div></section>`;
  }).join('\n');
  const corr = p.correlation.columns.length > 1 ? `<h2>Correlation (Pearson)</h2><div class="scroll"><table class="corr"><tr><th></th>${p.correlation.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>${
    p.correlation.matrix.map((row, i) => `<tr><th>${esc(p.correlation.columns[i])}</th>${row.map((r) => `<td style="background:${corrColour(r)}">${r == null ? '' : r.toFixed(2)}</td>`).join('')}</tr>`).join('')
  }</table></div>` : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style>
body{font:14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#111827;margin:0;padding:24px;background:#fff}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:28px 0 10px}h3{font-size:15px;margin:0 0 8px}h3 small{font-weight:400;color:#6b7280;font-size:12px}
h4{font-size:12px;color:#6b7280;margin:8px 0 4px;text-transform:uppercase;letter-spacing:.04em}
.meta{color:#6b7280;margin-bottom:16px}.kpis{display:flex;flex-wrap:wrap;gap:12px}.kpi{border:1px solid #e5e7eb;border-radius:8px;padding:8px 12px}.kpi b{display:block;font-size:18px}
.col{border:1px solid #e5e7eb;border-radius:8px;padding:12px 14px;margin:12px 0;break-inside:avoid}.grid{display:grid;grid-template-columns:minmax(220px,1fr) minmax(280px,1fr);gap:16px}
table{border-collapse:collapse}.stats th{text-align:left;font-weight:400;color:#6b7280;padding:2px 12px 2px 0}.stats td{font-variant-numeric:tabular-nums;padding:2px 0}
.top td{padding:1px 6px 1px 0;font-size:12.5px}.top .v{max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.top .bar{width:120px}.top .bar span{display:block;height:8px;background:#93c5fd;border-radius:2px}.top .n{text-align:right;color:#6b7280}
.corr th,.corr td{border:1px solid #e5e7eb;padding:4px 6px;font-size:12px;text-align:center;font-variant-numeric:tabular-nums}.corr th{background:#f9fafb;font-weight:500}
.scroll{overflow:auto}@media (max-width:700px){.grid{grid-template-columns:1fr}}
</style></head><body>
<h1>${esc(title)}</h1>
<div class="meta">Data profile made with Devvy Studio on ${esc(new Date().toISOString().slice(0, 10))}.</div>
<div class="kpis"><div class="kpi">Rows<b>${p.rows.toLocaleString('en-US')}</b></div><div class="kpi">Columns<b>${p.columns.length.toLocaleString('en-US')}</b></div>
<div class="kpi">Missing cells<b>${p.missingCells.toLocaleString('en-US')}</b></div><div class="kpi">Duplicate rows<b>${p.duplicateRows.toLocaleString('en-US')}</b></div></div>
<h2>Columns</h2>
${cols}
${corr}
</body></html>`;
}
