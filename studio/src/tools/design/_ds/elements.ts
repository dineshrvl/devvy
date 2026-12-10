/**
 * Elements beyond plain shapes and text: QR codes and barcodes (drawn by the QR & Barcodes screen's engine),
 * charts and tables from pasted CSV, simple illustrations made of shapes, emoji, and the Tabler icon set.
 */
import { mkShape, uid, type ChartEl, type CodeEl, type El, type IconNode, type TableEl } from './model';

/* ---------- codes ---------- */

/** QR code or Code 128 barcode as SVG markup for a code element. */
export async function codeMarkup(kind: 'qr' | 'barcode', value: string, color: string): Promise<{ markup: string; vw: number; vh: number }> {
  const v = value.trim() || ' ';
  let svg: string;
  if (kind === 'qr') {
    const { drawSymbol } = await import('~/tools/utilities/_codesRun');
    svg = (await drawSymbol('qrcode', v, { fg: color, clear: true, margin: 0, scale: 4 })).svg;
  } else {
    const bwip: any = await import('bwip-js/browser');
    const lib = bwip.default ?? bwip;
    try {
      svg = lib.toSVG({ bcid: 'code128', text: v, scale: 2, height: 14, includetext: true, textxalign: 'center', barcolor: color.replace('#', ''), textcolor: color.replace('#', '') });
    } catch (e) { throw new Error(`That value cannot be a Code 128 barcode: ${String((e as Error).message ?? e).replace(/^.*?:\s*/, '')}`); }
  }
  const m = /viewBox="([\d.\s-]+)"/.exec(svg);
  const [, , vw, vh] = (m?.[1] ?? '0 0 100 100').trim().split(/\s+/).map(Number);
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  return { markup: inner, vw: vw || 100, vh: vh || 100 };
}
export async function mkCode(kind: 'qr' | 'barcode', value: string, x: number, y: number, size: number, color = '#111827'): Promise<CodeEl> {
  const m = await codeMarkup(kind, value, color);
  const w = kind === 'qr' ? size : size * 1.6, h = kind === 'qr' ? size : (w * m.vh) / m.vw;
  return { id: uid(), type: 'code', kind, value, color, bg: '#ffffff', x, y, w, h, rot: 0, ...m };
}

/* ---------- charts and tables from CSV ---------- */

/** Rows of a small pasted table (comma, tab or semicolon separated; quotes allowed). */
export function parseCsv(src: string): string[][] {
  const text = src.replace(/\r\n?/g, '\n').trim();
  if (!text) return [];
  const first = text.split('\n')[0];
  const sep = first.includes('\t') ? '\t' : (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"' && !cell) quoted = true;
    else if (ch === sep) { row.push(cell.trim()); cell = ''; }
    else if (ch === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  row.push(cell.trim()); rows.push(row);
  return rows.filter((r) => r.some((c) => c !== ''));
}
const num = (s: string) => Number(String(s).replace(/[^\d.eE+-]/g, ''));
/** Label and value pairs from CSV: the first column is the label and the first numeric column the value. A header row is skipped. */
export function chartData(src: string): { label: string; value: number }[] {
  const rows = parseCsv(src);
  if (!rows.length) return [];
  const body = rows.length > 1 && rows[0].slice(1).every((c) => !Number.isFinite(num(c)) || c === '') ? rows.slice(1) : rows;
  const out = body.map((r) => {
    const valIdx = r.findIndex((c, i) => i > 0 && c !== '' && Number.isFinite(num(c)));
    return { label: r[0] ?? '', value: valIdx > 0 ? num(r[valIdx]) : NaN };
  }).filter((d) => Number.isFinite(d.value));
  if (out.length > 24) throw new Error('A chart takes up to 24 rows. Shorten the data or use the CSV charts screen for big tables.');
  return out;
}
export function mkChart(src: string, x: number, y: number, w: number, h: number, colors: string[], chart: ChartEl['chart'] = 'column'): ChartEl {
  return { id: uid(), type: 'chart', chart, data: chartData(src), colors, font: 'inter', color: '#374151', showValues: true, x, y, w, h, rot: 0 };
}
export function mkTable(src: string, x: number, y: number, w: number, color = '#111827', head = '#4f46e5'): TableEl {
  const rows = parseCsv(src);
  if (rows.length > 30 || Math.max(0, ...rows.map((r) => r.length)) > 10) throw new Error('A table takes up to 30 rows and 10 columns.');
  const size = 18, rh = size * 2.2;
  return { id: uid(), type: 'table', rows: rows.length ? rows : [['', ''], ['', '']], header: true, font: 'inter', size, color, headFill: head, headColor: '#ffffff', lineColor: '#d1d5db', x, y, w, h: rh * Math.max(1, rows.length), rot: 0 };
}

/* ---------- illustrations made from shapes ---------- */

export const ILLUSTRATIONS: { id: string; label: string; make: (x: number, y: number, s: number, c: string[]) => El[] }[] = [
  { id: 'sun', label: 'Sun', make: (x, y, s, c) => [mkShape('burst', x, y, s, s, c[2] ?? '#fbbf24'), mkShape('ellipse', x + s * 0.2, y + s * 0.2, s * 0.6, s * 0.6, '#f59e0b')] },
  { id: 'cloud', label: 'Cloud', make: (x, y, s) => [mkShape('ellipse', x, y + s * 0.3, s * 0.5, s * 0.4, '#e5e7eb'), mkShape('ellipse', x + s * 0.25, y + s * 0.1, s * 0.5, s * 0.55, '#e5e7eb'), mkShape('ellipse', x + s * 0.5, y + s * 0.3, s * 0.5, s * 0.4, '#e5e7eb'), mkShape('rect', x + s * 0.2, y + s * 0.45, s * 0.6, s * 0.25, '#e5e7eb')] },
  { id: 'mountains', label: 'Mountains', make: (x, y, s, c) => [mkShape('triangle', x, y + s * 0.2, s * 0.7, s * 0.6, c[0] ?? '#4f46e5'), mkShape('triangle', x + s * 0.35, y + s * 0.35, s * 0.65, s * 0.45, c[1] ?? '#0f172a')] },
  { id: 'tree', label: 'Tree', make: (x, y, s) => [mkShape('rect', x + s * 0.44, y + s * 0.6, s * 0.12, s * 0.4, '#92400e'), mkShape('ellipse', x + s * 0.15, y, s * 0.7, s * 0.7, '#16a34a')] },
  { id: 'house', label: 'House', make: (x, y, s, c) => [mkShape('triangle', x, y, s, s * 0.45, c[0] ?? '#ef4444'), mkShape('rect', x + s * 0.12, y + s * 0.45, s * 0.76, s * 0.55, '#fde68a'), mkShape('rect', x + s * 0.42, y + s * 0.65, s * 0.16, s * 0.35, '#92400e')] },
  { id: 'balloons', label: 'Balloons', make: (x, y, s, c) => [mkShape('ellipse', x, y, s * 0.4, s * 0.5, c[0] ?? '#ec4899'), mkShape('ellipse', x + s * 0.3, y + s * 0.1, s * 0.4, s * 0.5, c[2] ?? '#facc15'), mkShape('ellipse', x + s * 0.6, y, s * 0.4, s * 0.5, c[1] ?? '#3b82f6')] },
  { id: 'badge', label: 'Ribbon badge', make: (x, y, s, c) => [mkShape('triangle', x + s * 0.2, y + s * 0.5, s * 0.3, s * 0.5, c[1] ?? '#1d4ed8', { rot: 180 }), mkShape('triangle', x + s * 0.5, y + s * 0.5, s * 0.3, s * 0.5, c[1] ?? '#1d4ed8', { rot: 180 }), mkShape('burst', x + s * 0.1, y, s * 0.8, s * 0.8, c[2] ?? '#f59e0b'), mkShape('ellipse', x + s * 0.25, y + s * 0.15, s * 0.5, s * 0.5, '#ffffff')] },
  { id: 'gift', label: 'Gift box', make: (x, y, s, c) => [mkShape('rect', x, y + s * 0.3, s, s * 0.7, c[0] ?? '#ef4444', { radius: s * 0.04 }), mkShape('rect', x - s * 0.04, y + s * 0.2, s * 1.08, s * 0.18, c[0] ?? '#ef4444', { radius: s * 0.03 }), mkShape('rect', x + s * 0.44, y + s * 0.2, s * 0.12, s * 0.8, c[2] ?? '#facc15'), mkShape('heart', x + s * 0.3, y, s * 0.4, s * 0.25, c[2] ?? '#facc15', { rot: 180 })] },
];

/* ---------- emoji ---------- */
export const EMOJI = '😀 😂 😍 🥳 😎 🤩 🙌 👏 👍 👉 💪 🙏 ❤️ 🧡 💛 💚 💙 💜 🔥 ✨ ⭐ 🌟 ⚡ 🎉 🎊 🎁 🎈 🎂 🍰 ☕ 🍕 🍔 🌮 🍎 🌸 🌻 🌿 🌍 ☀️ 🌙 ⛅ 🌈 ❄️ 🏆 🥇 🎯 📣 📢 💡 📌 📍 📅 ⏰ ✅ ❌ ❓ ❗ 💬 💰 🛒 🏷️ 📈 🚀 🎵 🎤 📷 🎬 📚 ✏️ 🎓 🏠 🚗 ✈️ 🐶 🐱'.split(' ');

/* ---------- the full Tabler icon set (MIT), loaded only when someone searches for an icon ---------- */
let iconSet: Promise<Record<string, IconNode[]>> | null = null;
let filledSet: Promise<Record<string, IconNode[]>> | null = null;
export function loadIcons(filled = false): Promise<Record<string, IconNode[]>> {
  if (filled) return (filledSet ??= import('@tabler/icons/tabler-nodes-filled.json').then((m) => (m.default ?? m) as unknown as Record<string, IconNode[]>));
  return (iconSet ??= import('@tabler/icons/tabler-nodes-outline.json').then((m) => (m.default ?? m) as unknown as Record<string, IconNode[]>));
}
/** Icon names matching a search: whole-word matches first, then names containing the words. */
export function searchIcons(names: string[], q: string, limit = 160): string[] {
  const words = q.toLowerCase().trim().split(/[\s-]+/).filter(Boolean);
  if (!words.length) return names.slice(0, limit);
  const scored: [string, number][] = [];
  for (const n of names) {
    const parts = n.split('-');
    if (!words.every((w) => n.includes(w))) continue;
    const exact = words.every((w) => parts.includes(w));
    scored.push([n, (exact ? 0 : 1) * 1000 + n.length]);
  }
  return scored.sort((a, b) => a[1] - b[1]).slice(0, limit).map(([n]) => n);
}
