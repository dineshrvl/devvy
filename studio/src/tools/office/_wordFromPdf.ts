/**
 * Rebuild document structure from the positioned text of a PDF page: lines, paragraphs,
 * headings by font size, bullet and numbered lists, and tables found from columns of white space.
 * Pure functions over text items, so they can be tested without a PDF.
 */
export interface Item { str: string; x: number; y: number; width: number; height: number; bold?: boolean; italic?: boolean; angle?: number }
export interface Span { text: string; bold?: boolean; italic?: boolean }
export type Block =
  | { kind: 'heading'; level: number; spans: Span[]; y: number; rtl?: true }
  | { kind: 'para'; spans: Span[]; y: number; align?: 'center' | 'right'; rtl?: true }
  | { kind: 'list'; ordered: boolean; level: number; spans: Span[]; y: number; rtl?: true }
  | { kind: 'table'; rows: string[][]; y: number }
  | { kind: 'image'; src: string; width: number; height: number; y: number }
  | { kind: 'pagebreak'; y: number };

interface Cell { x: number; x2: number; items: Item[]; rtl?: boolean }
interface Line { y: number; size: number; x: number; x2: number; cells: Cell[]; bottom: number; rtl?: boolean }

const RTL_CHARS = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/g, LTR_CHARS = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/g;
/** Mostly Hebrew, Arabic or another right-to-left script. */
export const isRtl = (s: string) => (s.match(RTL_CHARS)?.length ?? 0) > (s.match(LTR_CHARS)?.length ?? 0);
// Arabic presentation forms (the shaped glyphs some PDFs store) back to ordinary letters, so the text can be searched and edited.
const unshape = (s: string) => s.replace(/[\uFB50-\uFDFF\uFE70-\uFEFC]+/g, (m) => m.normalize('NFKC'));

const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

/** Group the items of a page into lines, and each line into cells separated by wide gaps. */
export function toLines(items: Item[]): Line[] {
  const its = items.filter((i) => i.str.trim() && !(i.angle && Math.abs(i.angle) > 0.01)).sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: Item[][] = [];
  for (const it of its) {
    const mid = it.y + it.height / 2;
    const row = rows.length ? rows[rows.length - 1] : null;
    const ref = row ? row[0] : null;
    // Same line when the vertical centres are within half the smaller height (keeps superscripts with their line).
    if (row && ref && Math.abs(ref.y + ref.height / 2 - mid) <= Math.max(ref.height, it.height) * 0.5) row.push(it);
    else rows.push([it]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    const size = median(row.map((i) => i.height)) || 10;
    const cells: Cell[] = [];
    for (const it of row) {
      const last = cells[cells.length - 1];
      if (last && it.x - last.x2 <= size * 1.6) { last.items.push(it); last.x2 = Math.max(last.x2, it.x + it.width); }
      else cells.push({ x: it.x, x2: it.x + it.width, items: [it] });
    }
    const y = Math.min(...row.map((i) => i.y)), x = cells[0].x, x2 = cells[cells.length - 1].x2;
    // pdf.js gives each run in reading order but places runs left to right, so a right-to-left line (often one
    // glyph per run in Arabic) reads backwards. Put its runs and cells back into reading order.
    if (isRtl(row.map((i) => i.str).join(''))) {
      for (const c of cells) { c.items.reverse(); c.items = c.items.map((i) => ({ ...i, str: unshape(i.str) })); c.rtl = true; }
      cells.reverse();
      return { y, size, x, x2, cells, bottom: Math.max(...row.map((i) => i.y + i.height)), rtl: true };
    }
    return { y, size, x, x2, cells, bottom: Math.max(...row.map((i) => i.y + i.height)) };
  });
}

function spansOf(items: Item[], rtl = false): Span[] {
  const out: Span[] = [];
  let prev: Item | null = null;
  for (const it of items) {
    let text = it.str;
    if (prev) {
      const gap = rtl ? prev.x - (it.x + it.width) : it.x - (prev.x + prev.width);
      if (gap > Math.max(prev.height, it.height) * 0.15 && !/\s$/.test(prev.str) && !/^\s/.test(text)) text = ` ${text}`;
    }
    const last = out[out.length - 1];
    if (last && !!last.bold === !!it.bold && !!last.italic === !!it.italic) last.text += text;
    else out.push({ text, bold: it.bold || undefined, italic: it.italic || undefined });
    prev = it;
  }
  return out;
}
const textOfSpans = (s: Span[]) => s.map((x) => x.text).join('');
const cellText = (c: Cell) => textOfSpans(spansOf(c.items, c.rtl)).replace(/\s+/g, ' ').trim();

/** Columns of a run of lines: bands of x that some cell covers, separated by white space no cell crosses. */
export function columnBands(lines: Line[]): [number, number][] {
  const spans = lines.flatMap((l) => l.cells.map((c) => [c.x, c.x2] as [number, number])).sort((a, b) => a[0] - b[0]);
  const bands: [number, number][] = [];
  for (const s of spans) {
    const last = bands[bands.length - 1];
    if (last && s[0] <= last[1] + 2) last[1] = Math.max(last[1], s[1]); else bands.push([s[0], s[1]]);
  }
  return bands;
}

const BULLET = /^\s*([•●○▪■◦‣·∙–—*-])\s+(?=\S)/;
const NUMBER = /^\s*(?:\(?(\d{1,3}|[a-zA-Z]|[ivxIVX]{1,4})[.)])\s+(?=\S)/;

export interface LayoutOptions { bodySize: number; tables?: boolean }

/** Turn the lines of one page into blocks in reading order. */
export function layoutLines(lines: Line[], pageWidth: number, o: LayoutOptions): Block[] {
  const blocks: Block[] = [];
  if (!lines.length) return blocks;
  const right = Math.max(...lines.map((l) => l.x2)), left = Math.min(...lines.map((l) => l.x));
  const textWidth = Math.max(1, right - left);
  const body = o.bodySize || median(lines.map((l) => l.size));

  // --- find tables: runs of lines that each have two or more cells and share white-space columns
  const isTable: (number | undefined)[] = [];
  const tables: { from: number; to: number; bands: [number, number][] }[] = [];
  if (o.tables !== false) {
    for (let i = 0; i < lines.length;) {
      if (lines[i].cells.length < 2) { i++; continue; }
      let j = i;
      while (j + 1 < lines.length) {
        const next = lines[j + 1];
        const gap = next.y - lines[j].bottom;
        if (gap > lines[j].size * 2.5) break;
        if (next.cells.length >= 2) { j++; continue; }
        // A single-cell line inside a table is a wrapped cell: allowed when the table carries on after it.
        const after = lines[j + 2];
        if (after && after.cells.length >= 2 && after.y - next.bottom <= next.size * 2.5 && next.x2 - next.x < textWidth * 0.6) { j++; continue; }
        break;
      }
      const run = lines.slice(i, j + 1);
      const multi = run.filter((l) => l.cells.length >= 2);
      const bands = columnBands(multi);
      // Two columns of long text are a two-column page, not a table.
      const longText = bands.length === 2 && multi.reduce((n, l) => n + l.cells.reduce((m, c) => m + cellText(c).length, 0), 0) / (multi.length * 2) > 45;
      if (multi.length >= 2 && bands.length >= 2 && !longText) { tables.push({ from: i, to: j, bands }); for (let k = i; k <= j; k++) isTable[k] = tables.length - 1; }
      else if (longText) {
        // Read the left column first, then the right one.
        const mid = (bands[0][1] + bands[1][0]) / 2;
        const leftCol: Line[] = [], rightCol: Line[] = [];
        for (const l of run) for (const c of l.cells) (c.x < mid ? leftCol : rightCol).push({ ...l, x: c.x, x2: c.x2, cells: [c] });
        lines.splice(i, run.length, ...leftCol, ...rightCol);
        isTable.length = 0;
        j = i + leftCol.length + rightCol.length - 1;
        for (const t of tables) for (let k = t.from; k <= t.to; k++) isTable[k] = tables.indexOf(t);
      }
      i = j + 1;
    }
  }

  const colRight = new Map<Line, number>();
  // Right edge of the text each line belongs to: the widest line near it (handles columns).
  for (const l of lines) colRight.set(l, right);

  let para: { lines: Line[]; items: Item[] } | null = null;
  const flush = () => {
    if (!para) return;
    const first = para.lines[0];
    const spans = spansOf(para.items, first.rtl), rtl = first.rtl ? true as const : undefined;
    const text = textOfSpans(spans).replace(/\s+/g, ' ').trim();
    const size = first.size;
    para = null;
    if (!text) return;
    const allBold = spans.every((s) => s.bold || !s.text.trim());
    const single = first.x2 - first.x < textWidth * 0.85;
    let level = size >= body * 1.6 ? 1 : size >= body * 1.3 ? 2 : size >= body * 1.12 ? 3 : 0;
    if (!level && allBold && single && text.length < 90 && !/[.,;:]$/.test(text) && size >= body * 0.98) level = 4;
    if (level && text.length > 200) level = 0;
    if (level) { blocks.push({ kind: 'heading', level, spans: spans.map((s) => ({ ...s, bold: undefined })), y: first.y, rtl }); return; }
    const b = BULLET.exec(text), n = b ? null : NUMBER.exec(text);
    if (b || n) {
      const cut = (b ?? n)![0].length;
      // Remove the marker from the first spans.
      let left2 = cut;
      const rest: Span[] = [];
      let seenLead = false;
      for (const s of spans) {
        let t = s.text;
        if (!seenLead) { const lead = /^\s*/.exec(t)![0].length; t = t.slice(lead); if (t) seenLead = true; left2 -= 0; }
        if (left2 > 0) { const take = Math.min(left2, t.length); t = t.slice(take); left2 -= take; }
        if (t) rest.push({ ...s, text: t });
      }
      if (rest.length) rest[0] = { ...rest[0], text: rest[0].text.replace(/^\s+/, '') };
      const inset = rtl ? right - first.x2 : first.x - left;
      const level2 = Math.max(0, Math.min(4, Math.round(inset / 18) - (inset > 30 ? 1 : 0)));
      blocks.push({ kind: 'list', ordered: !!n, level: level2, spans: rest, y: first.y, rtl });
      return;
    }
    const centre = (first.x + first.x2) / 2, mid = (left + right) / 2;
    const align = para === null && single && Math.abs(centre - mid) < 6 && first.x - left > 24 ? 'center' as const : undefined;
    blocks.push({ kind: 'para', spans, y: first.y, align: align, rtl });
  };

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const t = isTable[i];
    if (t !== undefined) {
      flush();
      const tb = tables[t];
      const rows: string[][] = [];
      for (let k = tb.from; k <= tb.to; k++) {
        const row = Array(tb.bands.length).fill('');
        for (const c of lines[k].cells) {
          const mid = (c.x + c.x2) / 2;
          let col = tb.bands.findIndex((b) => mid >= b[0] - 2 && mid <= b[1] + 2);
          if (col < 0) col = tb.bands.reduce((best, b, idx) => (Math.abs((b[0] + b[1]) / 2 - mid) < Math.abs((tb.bands[best][0] + tb.bands[best][1]) / 2 - mid) ? idx : best), 0);
          row[col] = row[col] ? `${row[col]} ${cellText(c)}` : cellText(c);
        }
        // A row whose first column is empty and which follows closely is the wrapped rest of the row above.
        const prev = rows[rows.length - 1];
        const close = k > tb.from && lines[k].y - lines[k - 1].bottom < lines[k].size * 0.6;
        if (prev && !row[0] && close && row.filter(Boolean).length < tb.bands.length) row.forEach((v, c) => { if (v) prev[c] = prev[c] ? `${prev[c]} ${v}` : v; });
        else rows.push(row);
      }
      blocks.push({ kind: 'table', rows, y: lines[tb.from].y });
      i = tb.to;
      continue;
    }
    const items = l.cells.flatMap((c) => c.items);
    const lineText = l.cells.map(cellText).join(' ');
    if (para) {
      const prev = para.lines[para.lines.length - 1];
      const gap = l.y - prev.y;
      const sameSize = Math.abs(l.size - prev.size) <= Math.max(0.6, prev.size * 0.06);
      // A right-to-left line is full when it reaches the left edge, and its lines start at the right.
      const full = prev.rtl ? prev.x <= left + Math.max(textWidth * 0.18, prev.size * 3) : prev.x2 >= (colRight.get(prev) ?? right) - Math.max(textWidth * 0.18, prev.size * 3);
      const isHeading = prev.size >= body * 1.12;
      const marker = BULLET.test(lineText) || NUMBER.test(lineText);
      const aligned = prev.rtl ? Math.abs(l.x2 - prev.x2) < prev.size * 3 || l.x2 < prev.x2 : Math.abs(l.x - prev.x) < prev.size * 3 || l.x > prev.x;
      if (gap > 0 && gap <= prev.size * 1.55 && sameSize && !marker && (full || isHeading || para.lines.length > 1 && l.x - para.lines[1].x < 2 && full) && (aligned || para.lines.length === 1)) {
        const lastItem = para.items[para.items.length - 1];
        // A word broken with a hyphen at the end of a line is put back together.
        if (/[\p{L}]-$/u.test(lastItem.str) && /^\p{Ll}/u.test(items[0].str)) para.items[para.items.length - 1] = { ...lastItem, str: lastItem.str.slice(0, -1), width: lastItem.width };
        else if (!/\s$/.test(lastItem.str)) para.items.push({ ...items[0], str: ' ', x: lastItem.x + lastItem.width, width: 0, bold: lastItem.bold, italic: lastItem.italic });
        // Positions restart on a new line, so mark the join to stop gap detection across lines.
        para.items.push(...items.map((it, k) => (k === 0 ? { ...it, x: prev.rtl ? 1e6 : -1e6 } : it)));
        para.lines.push(l);
        continue;
      }
      flush();
    }
    para = { lines: [l], items: [...items] };
  }
  flush();
  return blocks;
}

/** Most common text height, weighted by how much text uses it: the body size. */
export function bodySizeOf(pages: Item[][]): number {
  const w = new Map<number, number>();
  for (const items of pages) for (const it of items) { if (!it.str.trim()) continue; const k = Math.round(it.height * 2) / 2; w.set(k, (w.get(k) ?? 0) + it.str.length); }
  let best = 11, n = 0;
  for (const [k, v] of w) if (v > n) { best = k; n = v; }
  return best;
}

/** Lines that repeat at the top or bottom of most pages (running headers, footers, page numbers). */
export function repeatedEdges(pages: { lines: Line[]; height: number }[]): Set<Line> {
  const out = new Set<Line>();
  if (pages.length < 3) return out;
  const need = Math.max(2, Math.ceil(pages.length * 0.5));
  const seen = new Map<string, { l: Line; text: string; margin: boolean }[]>();
  for (const p of pages) {
    const body = median(p.lines.map((l) => l.size));
    for (const l of p.lines) {
      const top = l.y < p.height * 0.09, bottom = l.bottom > p.height * 0.92;
      if (!top && !bottom) continue;
      const text = l.cells.map(cellText).join(' ').toLowerCase();
      // Running headers whose text changes from page to page (page numbers) sit in the outer margin and are not heading-sized.
      const margin = (l.y < p.height * 0.06 || l.bottom > p.height * 0.94) && l.size <= body * 1.12;
      const key = `${top ? 't' : 'b'}|${text.replace(/\d+/g, '#')}`;
      (seen.get(key) ?? seen.set(key, []).get(key)!).push({ l, text, margin });
    }
  }
  for (const ls of seen.values()) {
    if (ls.length < need) continue;
    const exact = new Map<string, number>();
    for (const x of ls) exact.set(x.text, (exact.get(x.text) ?? 0) + 1);
    // The same text on most pages is a running header wherever it sits near the edge. A line that only matches
    // after its numbers are ignored ("Page 2 heading") is dropped only when it is in the outer margin.
    if (exact.size === 1) { ls.forEach((x) => out.add(x.l)); continue; }
    const inMargin = ls.filter((x) => x.margin);
    if (inMargin.length >= need) inMargin.forEach((x) => out.add(x.l));
  }
  return out;
}

const esc = (s: string) => s.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]!));
const spanHtml = (spans: Span[]) => spans.map((s) => { let t = esc(s.text); if (s.italic) t = `<i>${t}</i>`; if (s.bold) t = `<b>${t}</b>`; return t; }).join('');

/** Blocks to simple HTML that `htmlToDocx` turns into Word structures. */
export function blocksToHtml(blocks: Block[]): string {
  const out: string[] = [];
  const stack: string[] = [];
  let cur = '', base = 0;
  const close = (to: number) => { while (stack.length > to) cur += `</li></${stack.pop()}>`; };
  const end = () => { close(0); if (cur) out.push(cur); cur = ''; };
  for (const b of blocks) {
    if (b.kind === 'list') {
      const tag = b.ordered ? 'ol' : 'ul';
      // Levels are relative to the first item of the list, and can only go one deeper at a time.
      if (!stack.length) base = b.level;
      const depth = Math.min(Math.max(0, b.level - base), stack.length) + 1;
      close(depth);
      if (stack.length === depth && stack[depth - 1] !== tag) close(depth - 1);
      if (stack.length === depth) cur += '</li><li>';
      else { cur += `<${tag}${b.rtl ? ' dir="rtl"' : ''}><li>`; stack.push(tag); }
      cur += spanHtml(b.spans);
      continue;
    }
    end();
    if (b.kind === 'heading') out.push(`<h${b.level}${b.rtl ? ' dir="rtl"' : ''}>${spanHtml(b.spans)}</h${b.level}>`);
    else if (b.kind === 'para') out.push(`<p${b.rtl ? ' dir="rtl"' : ''}${b.align && !(b.rtl && b.align === 'right') ? ` style="text-align:${b.align}"` : ''}>${spanHtml(b.spans)}</p>`);
    else if (b.kind === 'table') out.push(`<table>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`);
    else if (b.kind === 'image') out.push(`<p><img src="${b.src}" width="${Math.round(b.width)}" height="${Math.round(b.height)}"></p>`);
    else out.push('<hr class="page-break">');
  }
  end();
  return out.join('\n');
}
