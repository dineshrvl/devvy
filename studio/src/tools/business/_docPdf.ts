import { useNotoSans } from '~/tools/_shared/pdf-export';
import {
  amountInWords, cellText, columnsFor, computeTotals, hexRgb, metaRows, money, onAccent, paymentLines, pdfText, specOf, summaryRows,
  type Draft, type Party, type RenderOptions,
} from './_docs';

type Rgb = [number, number, number];

/**
 * On-device fallback for when the backend's browser engine is not available: draws the document as a text PDF
 * (selectable, searchable) with jsPDF. It embeds Noto Sans so currency symbols and Latin, Greek and Cyrillic text are
 * correct; if the font cannot be loaded it uses the built-in fonts and writes currency codes instead of symbols.
 */
export async function buildDocPdf(d: Draft, opts: RenderOptions = {}): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: d.paper === 'Letter' ? 'letter' : 'a4', compress: true });
  let family = 'helvetica', unicode = false;
  try { await useNotoSans(doc); family = 'NotoSans'; unicode = true; } catch { /* font file not reachable: built-in fonts */ }
  const clean = unicode ? (v: string) => v.replace(/[  -  ]/g, ' ').replace(/\t/g, '  ') : pdfText;
  const plain = !unicode;

  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const M = 42, right = W - M, inner = W - 2 * M, bottom = H - M - 16;
  const spec = specOf(d.type);
  const t = computeTotals(d);
  const tpl = d.template;
  const ACCENT = hexRgb(d.accent), ON = hexRgb(onAccent(d.accent));
  const INK: Rgb = [17, 24, 39], BODY: Rgb = [55, 65, 81], MUTED: Rgb = [107, 114, 128], RULE: Rgb = tpl === 'ledger' ? [55, 65, 81] : [229, 231, 235];
  const font = (size: number, bold = false, color: Rgb = BODY) => { doc.setFont(family, bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(...color); };
  const wrap = (v: string, width: number): string[] => clean(v).split('\n').flatMap((line) => (line ? doc.splitTextToSize(line, width) as string[] : ['']));
  let y = M;
  const need = (h: number, onBreak?: () => void) => { if (y + h > bottom) { doc.addPage(); y = M; onBreak?.(); } };
  const label = (v: string, x: number, yy: number) => { font(7.5, true, tpl === 'modern' || tpl === 'minimal' ? ACCENT : MUTED); doc.text(clean(v).toUpperCase(), x, yy, { charSpace: 0.5 }); };

  // Header: logo on the left, title and reference lines on the right. The modern template puts both on an accent band.
  const meta = metaRows(d);
  const band = tpl === 'modern';
  const headInk = band ? ON : INK, headMuted = band ? ON : MUTED;
  if (band) {
    font(9.5, true);
    const metaH = meta.reduce((a, [, v]) => a + wrap(v, 170).length * 12.5, 0);
    doc.setFillColor(...ACCENT);
    doc.rect(0, 0, W, Math.max(M + 38 + metaH + 12, 110), 'F');
  }
  let leftY = y;
  if (d.logo) {
    const k = Math.min(160 / d.logo.width, 48 / d.logo.height, 1);
    const w = d.logo.width * k, h = d.logo.height * k;
    try {
      if (band) { doc.setFillColor(255, 255, 255); doc.roundedRect(M - 5, y - 5, w + 10, h + 10, 4, 4, 'F'); }
      doc.addImage(d.logo.data, d.logo.data.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG', M, y, w, h);
      leftY = y + h;
    } catch { /* unreadable logo: leave it out */ }
  } else if (band && d.seller.name) {
    font(14, true, ON);
    doc.text(wrap(d.seller.name, inner / 2), M, y + 16);
  }
  if (tpl === 'minimal') { font(26, false, INK); doc.text(clean(spec.title), right, y + 22, { align: 'right' }); doc.setFillColor(...ACCENT); doc.rect(right - 34, y + 31, 34, 2.4, 'F'); }
  else { font(tpl === 'ledger' ? 18 : 22, true, band ? ON : ACCENT); doc.text(clean(spec.title).toUpperCase(), right, y + 18, { align: 'right' }); }
  let ry = y + (tpl === 'minimal' ? 50 : 38);
  for (const [k, v] of meta) {
    font(9.5, true, headInk);
    const lines = wrap(v, 170);
    const widest = Math.max(...lines.map((l) => doc.getTextWidth(l)));
    doc.text(lines, right, ry, { align: 'right' });
    font(9.5, false, headMuted);
    doc.text(clean(k), right - widest - 12, ry, { align: 'right' });
    ry += lines.length * 12.5;
  }
  y = Math.max(leftY, ry) + (band ? 26 : 18);

  // Parties side by side.
  const colW = (inner - 24) / 2;
  const idLabel = spec.layout === 'expenses' ? '' : `${d.taxIdLabel || 'Tax ID'}: `;
  const partyLines = (p: Party) => {
    const out: { text: string; bold?: boolean }[] = [];
    for (const l of wrap(p.name || 'Not set', colW - 12)) out.push({ text: l, bold: true });
    for (const v of [p.address, p.email, p.phone, p.taxId ? `${idLabel}${p.taxId}` : '']) if (v) for (const l of wrap(v, colW - 12)) out.push({ text: l });
    return out;
  };
  const partyTop = y;
  const drawParty = (title: string, p: Party, x: number) => {
    const inset = tpl === 'modern' || tpl === 'ledger' ? 8 : 0;
    label(title, x + inset, y + (inset ? 6 : 0));
    let yy = y + 14 + (inset ? 6 : 0);
    for (const l of partyLines(p)) { font(l.bold ? 10.5 : 9.5, l.bold, l.bold ? INK : BODY); doc.text(l.text, x + inset, yy); yy += l.bold ? 13.5 : 12.5; }
    return yy;
  };
  const partyEnd = Math.max(drawParty(spec.sellerLabel, d.seller, M), drawParty(spec.buyerLabel, d.buyer, M + colW + 24));
  if (tpl === 'modern') { doc.setFillColor(...ACCENT); doc.rect(M, partyTop - 4, 2.2, partyEnd - partyTop, 'F'); doc.rect(M + colW + 24, partyTop - 4, 2.2, partyEnd - partyTop, 'F'); }
  if (tpl === 'ledger') { doc.setDrawColor(...RULE); doc.setLineWidth(0.6); doc.rect(M, partyTop - 4, colW + 12, partyEnd - partyTop); doc.rect(M + colW + 12, partyTop - 4, inner - colW - 12, partyEnd - partyTop); }
  y = partyEnd + 14;

  // Line items.
  const cols = columnsFor(d);
  const pad = 6;
  const xs: number[] = [];
  cols.reduce((x, c, i) => { xs[i] = x; return x + c.width * inner; }, M);
  const grid = (top: number, h: number) => {
    if (tpl !== 'ledger') return;
    doc.setDrawColor(...RULE); doc.setLineWidth(0.6);
    cols.forEach((c, i) => doc.rect(xs[i], top, c.width * inner, h));
  };
  const tableHead = () => {
    const filled = tpl === 'ledger';
    if (filled) { doc.setFillColor(...ACCENT); doc.rect(M, y, inner, 20, 'F'); }
    else if (tpl === 'classic') { doc.setFillColor(243, 244, 246); doc.rect(M, y, inner, 20, 'F'); }
    cols.forEach((c, i) => {
      font(7.5, true, filled ? ON : tpl === 'modern' ? ACCENT : BODY);
      doc.text(clean(c.label).toUpperCase(), c.right ? xs[i] + c.width * inner - pad : xs[i] + pad, y + 13, { align: c.right ? 'right' : 'left', charSpace: 0.4 });
    });
    grid(y, 20);
    y += 20;
    if (tpl === 'modern' || tpl === 'minimal') { doc.setDrawColor(...(tpl === 'modern' ? ACCENT : INK)); doc.setLineWidth(tpl === 'modern' ? 1.4 : 0.8); doc.line(M, y, right, y); }
  };
  need(60);
  tableHead();
  d.items.forEach((it, i) => {
    font(9.5);
    const cells = cols.map((c) => wrap(cellText(d, it, t.lines[i], c.key, plain), c.width * inner - 2 * pad));
    const h = Math.max(...cells.map((c) => c.length)) * 12 + 10;
    need(h, tableHead);
    cells.forEach((lines, j) => {
      const c = cols[j];
      font(9.5, false, c.key === 'amount' ? INK : BODY);
      doc.text(lines, c.right ? xs[j] + c.width * inner - pad : xs[j] + pad, y + 14, { align: c.right ? 'right' : 'left', lineHeightFactor: 12 / 9.5 });
    });
    grid(y, h);
    y += h;
    if (tpl !== 'ledger') { doc.setDrawColor(...RULE); doc.setLineWidth(0.6); doc.line(M, y, right, y); }
  });
  y += 14;

  // Totals on the right, expense categories on the left.
  const rows = summaryRows(d, t, plain);
  const sumW = 240, sumX = right - sumW;
  need(Math.max(rows.length, t.byCategory.length + 1) * 16 + 16);
  const top = y;
  if (spec.layout === 'expenses' && t.byCategory.length) {
    label('By category', M, y + 8);
    let cy = y + 24;
    for (const c of t.byCategory) { font(9.5); doc.text(clean(c.category), M, cy); doc.text(clean(money(c.amount, d.currency, plain, d.locale)), M + 200, cy, { align: 'right' }); cy += 15; }
  }
  for (const r of rows) {
    if (r.strong && tpl === 'modern') {
      doc.setFillColor(...ACCENT); doc.roundedRect(sumX - 8, y + 1, sumW + 16, 22, 3, 3, 'F');
      font(11.5, true, ON);
      doc.text(clean(r.label), sumX, y + 16); doc.text(clean(r.value), right, y + 16, { align: 'right' });
      y += 28;
      continue;
    }
    if (r.strong) { doc.setDrawColor(...(tpl === 'classic' ? ACCENT : INK)); doc.setLineWidth(tpl === 'classic' ? 1.2 : 0.8); doc.line(sumX, y + 2, right, y + 2); y += 6; }
    font(r.strong ? 11.5 : 9.5, !!r.strong, r.strong ? INK : BODY);
    doc.text(clean(r.label), sumX, y + 10);
    doc.text(clean(r.value), right, y + 10, { align: 'right' });
    y += r.strong ? 20 : 16;
  }
  y = Math.max(y, top + (t.byCategory.length ? t.byCategory.length * 15 + 28 : 0)) + 14;

  if (d.showWords && spec.layout !== 'packing') {
    const lines = wrap(amountInWords(spec.payments && t.paid > 0 ? t.balance : t.total, d.currency), inner);
    need(16 + lines.length * 12.5);
    label('Amount in words', M, y);
    y += 14;
    for (const l of lines) { font(9.5); doc.text(l, M, y); y += 12.5; }
    y += 10;
  }

  // Payment details with the QR code drawn as vector squares.
  const pay = paymentLines(d);
  if (pay) {
    const qr = opts.qr ?? null;
    const qrSide = qr ? 84 : 0;
    const textW = inner - 24 - (qr ? qrSide + 16 : 0);
    font(9.5);
    const lines = [...(pay.details ? wrap(pay.details, textW) : []), ...(pay.upi ? wrap(`UPI ID: ${pay.upi}`, textW) : []), ...(pay.link ? wrap(`Pay online: ${pay.link}`, textW) : [])];
    const boxH = Math.max(lines.length * 12.5 + 34, qr ? qrSide + 34 : 0);
    need(boxH + 8);
    doc.setDrawColor(...RULE); doc.setLineWidth(0.6);
    if (tpl === 'minimal') doc.line(M, y, right, y); else doc.roundedRect(M, y, inner, boxH, tpl === 'ledger' ? 0 : 5, tpl === 'ledger' ? 0 : 5);
    label('Payment details', M + 12, y + 16);
    let py = y + 30;
    for (const l of lines) { font(9.5); doc.text(l, M + 12, py); py += 12.5; }
    if (qr) {
      const side = qr.size + 8, cell = qrSide / side, qx = right - 12 - qrSide, qy = y + 10;
      doc.setFillColor(255, 255, 255); doc.rect(qx, qy, qrSide, qrSide, 'F');
      doc.setFillColor(0, 0, 0);
      for (let r = 0; r < qr.size; r++) for (let c = 0; c < qr.size; c++) {
        if (!qr.data[r * qr.size + c]) continue;
        let w = 1;
        while (c + w < qr.size && qr.data[r * qr.size + c + w]) w++;
        doc.rect(qx + (c + 4) * cell, qy + (r + 4) * cell, w * cell + 0.05, cell + 0.05, 'F');
        c += w - 1;
      }
      font(7.5, false, MUTED);
      doc.text('Scan to pay', qx + qrSide / 2, qy + qrSide + 9, { align: 'center' });
    }
    y += boxH + 16;
  }

  for (const [title, body] of [['Notes', d.notes], ['Terms', d.terms]] as const) {
    if (!body.trim()) continue;
    font(9.5);
    const lines = wrap(body, inner);
    need(26);
    label(title, M, y);
    y += 14;
    for (const l of lines) { need(12.5); font(9.5); doc.text(l, M, y); y += 12.5; }
    y += 12;
  }

  const pages = doc.getNumberOfPages();
  if (pages > 1) for (let p = 1; p <= pages; p++) {
    doc.setPage(p); font(8, false, MUTED);
    doc.text(`${clean(spec.title)} ${clean(d.number)}`, M, H - 24);
    doc.text(`Page ${p} of ${pages}`, right, H - 24, { align: 'right' });
  }
  doc.setProperties({ title: `${spec.title} ${clean(d.number)}`.trim(), creator: 'Devvy Studio' });
  return new Blob([doc.output('arraybuffer')], { type: 'application/pdf' });
}
