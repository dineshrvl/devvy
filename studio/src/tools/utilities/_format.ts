import type { OptionSpec, Output } from '~/core/types';

/** How digits are grouped and which decimal mark is used. */
export type NumberStyle = 'intl' | 'indian' | 'eu' | 'space' | 'plain';

export const NUMBER_STYLES: { value: NumberStyle; label: string }[] = [
  { value: 'intl', label: 'International: 1,234,567.89' },
  { value: 'indian', label: 'Indian: 12,34,567.89' },
  { value: 'eu', label: 'European: 1.234.567,89' },
  { value: 'space', label: 'SI: 1 234 567.89' },
  { value: 'plain', label: 'No grouping: 1234567.89' },
];

function groupDigits(int: string, style: NumberStyle): string {
  if (style === 'plain' || int.length <= 3) return int;
  const sep = style === 'eu' ? '.' : style === 'space' ? ' ' : ',';
  if (style === 'indian') {
    // Last three digits, then pairs: 1,23,45,678.
    const tail = int.slice(-3), head = int.slice(0, -3);
    return `${head.replace(/\B(?=(\d{2})+(?!\d))/g, sep)}${sep}${tail}`;
  }
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

/** A number with a fixed count of decimals in the chosen grouping style. Does not depend on the device's locale data. */
export function formatNumber(n: number, digits = 2, style: NumberStyle = 'intl'): string {
  if (!isFinite(n)) return '-';
  const fixed = Math.abs(n).toFixed(digits);
  const [int, frac] = fixed.split('.');
  const neg = n < 0 && Number(fixed) !== 0;
  return `${neg ? '-' : ''}${groupDigits(int, style)}${frac ? `${style === 'eu' ? ',' : '.'}${frac}` : ''}`;
}

/** A short spoken size for a large amount: lakh and crore in the Indian style, otherwise thousand, million, billion. */
export function scaleWords(n: number, style: NumberStyle = 'intl'): string {
  const a = Math.abs(n);
  const steps: [number, string][] = style === 'indian'
    ? [[1e7, 'crore'], [1e5, 'lakh'], [1e3, 'thousand']]
    : [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']];
  for (const [size, word] of steps) {
    if (a >= size) return `${n < 0 ? '-' : ''}${Number((a / size).toFixed(2)).toString()} ${word}`;
  }
  return '';
}

/** The two options every money calculator shares. */
export const formatOptions: OptionSpec[] = [
  { id: 'numfmt', label: 'Number format', kind: 'select', default: 'intl', choices: NUMBER_STYLES, help: 'How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore.' },
  { id: 'cur', label: 'Currency symbol (optional)', kind: 'text', default: '', placeholder: '$, €, ₹, £', help: 'Shown in front of every amount, up to 6 characters. It does not convert between currencies.' },
];

export const styleOf = (opt: Record<string, any>): NumberStyle =>
  (NUMBER_STYLES.some((s) => s.value === opt?.numfmt) ? opt.numfmt : 'intl') as NumberStyle;

// ---- Charts ------------------------------------------------------------------------------------

export interface Series { name: string; color: string; points: [number, number][]; fill?: boolean; dashed?: boolean }
export interface ChartSpec { title: string; xLabel: string; yLabel?: string; series: Series[]; /** Formats axis and tooltip values. */ format?: (n: number) => string; xFormat?: (n: number) => string }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** A round step (1, 2, 2.5 or 5 times a power of ten) that gives about `count` ticks. */
export function niceStep(span: number, count = 5): number {
  if (!(span > 0)) return 1;
  const raw = span / count, pow = 10 ** Math.floor(Math.log10(raw)), f = raw / pow;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pow;
}

const compact = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e9) return `${Number((n / 1e9).toFixed(2))}B`;
  if (a >= 1e6) return `${Number((n / 1e6).toFixed(2))}M`;
  if (a >= 1e3) return `${Number((n / 1e3).toFixed(1))}k`;
  return String(Number(n.toFixed(2)));
};

/** A line chart as a self-contained SVG. No scripts and no outside files. */
export function lineChartSvg(spec: ChartSpec): string {
  const W = 760, H = 380, L = 64, R = 16, T = 44, B = 46;
  const all = spec.series.flatMap((s) => s.points);
  if (!all.length) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"></svg>`;
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs) === x0 ? x0 + 1 : Math.max(...xs);
  const yLo = Math.min(0, ...ys), yStep = niceStep(Math.max(...ys) - yLo || 1), yHi = Math.max(yStep, Math.ceil(Math.max(...ys) / yStep) * yStep);
  const px = (x: number) => L + ((x - x0) / (x1 - x0)) * (W - L - R);
  const py = (y: number) => T + (1 - (y - yLo) / (yHi - yLo)) * (H - T - B);
  const fmt = spec.format ?? compact, xf = spec.xFormat ?? ((n: number) => String(Number(n.toFixed(2))));
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(spec.title)}" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="11">`,
    `<rect width="${W}" height="${H}" fill="#fff"/>`, `<text x="${L}" y="18" font-size="13" font-weight="600" fill="#111827">${esc(spec.title)}</text>`];
  let lx = L;
  for (const s of spec.series) {
    out.push(`<line x1="${lx}" x2="${lx + 18}" y1="32" y2="32" stroke="${s.color}" stroke-width="2.5"${s.dashed ? ' stroke-dasharray="5 4"' : ''}/><text x="${lx + 23}" y="36" fill="#374151">${esc(s.name)}</text>`);
    lx += 34 + s.name.length * 6.2;
  }
  for (let y = Math.ceil(yLo / yStep) * yStep; y <= yHi + yStep * 1e-6; y += yStep) {
    out.push(`<line x1="${L}" x2="${W - R}" y1="${py(y).toFixed(1)}" y2="${py(y).toFixed(1)}" stroke="${Math.abs(y) < yStep * 1e-6 ? '#9ca3af' : '#e5e7eb'}"/><text x="${L - 6}" y="${(py(y) + 4).toFixed(1)}" text-anchor="end" fill="#6b7280">${esc(compact(y))}</text>`);
  }
  const xStep = niceStep(x1 - x0, 8);
  for (let x = Math.ceil(x0 / xStep) * xStep; x <= x1 + xStep * 1e-6; x += xStep) {
    out.push(`<line x1="${px(x).toFixed(1)}" x2="${px(x).toFixed(1)}" y1="${H - B}" y2="${H - B + 4}" stroke="#9ca3af"/><text x="${px(x).toFixed(1)}" y="${H - B + 17}" text-anchor="middle" fill="#6b7280">${esc(xf(x))}</text>`);
  }
  out.push(`<text x="${(L + W - R) / 2}" y="${H - 8}" text-anchor="middle" fill="#6b7280">${esc(spec.xLabel)}</text>`);
  if (spec.yLabel) out.push(`<text x="14" y="${(T + H - B) / 2}" text-anchor="middle" fill="#6b7280" transform="rotate(-90 14 ${(T + H - B) / 2})">${esc(spec.yLabel)}</text>`);
  for (const s of spec.series) {
    if (!s.points.length) continue;
    const d = s.points.map((p, i) => `${i ? 'L' : 'M'}${px(p[0]).toFixed(1)} ${py(p[1]).toFixed(1)}`).join('');
    if (s.fill) out.push(`<path d="${d}L${px(s.points[s.points.length - 1][0]).toFixed(1)} ${py(0).toFixed(1)}L${px(s.points[0][0]).toFixed(1)} ${py(0).toFixed(1)}Z" fill="${s.color}" opacity="0.12"/>`);
    out.push(`<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round"${s.dashed ? ' stroke-dasharray="5 4"' : ''}/>`);
    // Hover targets with the exact value; thinned so a 30-year monthly schedule stays light.
    const every = Math.max(1, Math.ceil(s.points.length / 120));
    s.points.forEach((p, i) => {
      if (i % every && i !== s.points.length - 1) return;
      out.push(`<circle cx="${px(p[0]).toFixed(1)}" cy="${py(p[1]).toFixed(1)}" r="5" fill="${s.color}" fill-opacity="0"><title>${esc(`${s.name}, ${spec.xLabel.toLowerCase()} ${xf(p[0])}: ${fmt(p[1])}`)}</title></circle>`);
    });
  }
  out.push('</svg>');
  return out.join('');
}

/** A chart as an `html` output. Copy and Download give the SVG itself. */
export function chartOutput(spec: ChartSpec, filename = 'chart.svg'): Output {
  const svg = lineChartSvg(spec);
  return { kind: 'html', html: `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#fff}body{display:flex;align-items:center;justify-content:center}svg{width:100%;height:100%;max-height:100vh}</style>${svg}`, source: svg, filename };
}

export const CHART_COLORS = ['#2563eb', '#dc2626', '#059669', '#d97706', '#7c3aed'];
