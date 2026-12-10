/** Drawing visiting cards and menu cards on a canvas, and their print PDFs. Loaded when a mode runs. */
import type { Output, RunContext } from '~/core/types';
import { Idle } from '~/core/types';
import { CARD_SIZES, formatPrice, parseMenu, sheetGrid, vcard, type CardInfo, type CardSize, type MenuSection } from './_cards';

const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", Arial, sans-serif';
const SERIF = 'Georgia, "Times New Roman", "Noto Serif", serif';

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, g: c.getContext('2d')! };
}
const toBlob = (c: HTMLCanvasElement, type = 'image/png', q?: number) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not draw the image'))), type, q));

/** Shrink the font until the text fits the width. */
function fit(g: CanvasRenderingContext2D, text: string, weight: string, size: number, family: string, max: number): number {
  let s = size;
  for (; s > 8; s -= 1) { g.font = `${weight} ${s}px ${family}`; if (g.measureText(text).width <= max) break; }
  return s;
}

function wrap(g: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const w of text.split(/\s+/)) {
    const t = line ? `${line} ${w}` : w;
    if (g.measureText(t).width > max && line) { out.push(line); line = w; } else line = t;
  }
  if (line) out.push(line);
  return out;
}

async function qrCanvas(text: string, size: number, dark: string, light: string): Promise<HTMLCanvasElement> {
  const QR = (await import('qrcode')).default;
  const c = document.createElement('canvas');
  await QR.toCanvas(c, text, { width: size, margin: 1, errorCorrectionLevel: 'M', color: { dark, light } });
  return c;
}

// ---------------- visiting card ----------------

export async function runVisitingCard({ opt }: RunContext): Promise<Output> {
  const info: CardInfo = { name: String(opt.name ?? ''), title: String(opt.title ?? ''), company: String(opt.company ?? ''), phone: String(opt.phone ?? ''), email: String(opt.email ?? ''), website: String(opt.website ?? ''), address: String(opt.address ?? '') };
  if (!info.name.trim() && !info.company.trim()) throw new Idle('Type a name or a business name');
  const size = CARD_SIZES[(opt.size as CardSize) ?? 'us'] ?? CARD_SIZES.us;
  const [W, H] = size.px;
  const tpl = String(opt.template ?? 'clean');
  const accent = String(opt.accent ?? '#0e7490');
  const dark = tpl === 'dark';
  const bg = dark ? '#111827' : '#ffffff', ink = dark ? '#f9fafb' : '#111827', soft = dark ? '#d1d5db' : '#4b5563';
  const qrWhat = String(opt.qr ?? 'vcard');
  const qrText = qrWhat === 'vcard' ? vcard(info) : qrWhat === 'website' && info.website.trim() ? (/^https?:/i.test(info.website) ? info.website : `https://${info.website.trim()}`) : '';
  const front = canvas(W, H);
  const g = front.g;
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const pad = Math.round(H * 0.1);
  const qrSize = qrText ? Math.round(H * 0.42) : 0;
  const contacts = [info.phone, info.email, info.website, info.address].map((x) => x.trim()).filter(Boolean);
  const textMax = W - pad * 2 - (qrSize ? qrSize + pad * 0.6 : 0);
  g.textBaseline = 'alphabetic';

  if (tpl === 'band') {
    const bandH = Math.round(H * 0.42);
    g.fillStyle = accent; g.fillRect(0, 0, W, bandH);
    g.fillStyle = '#ffffff';
    let s = fit(g, info.name, '700', 64, SANS, W - pad * 2); g.font = `700 ${s}px ${SANS}`; g.fillText(info.name, pad, bandH * 0.55);
    s = fit(g, [info.title, info.company].filter((x) => x.trim()).join(' · '), '500', 32, SANS, W - pad * 2); g.font = `500 ${s}px ${SANS}`;
    g.globalAlpha = 0.92; g.fillText([info.title, info.company].filter((x) => x.trim()).join(' · '), pad, bandH * 0.55 + s * 1.5); g.globalAlpha = 1;
    drawContacts(g, contacts, pad, bandH + pad * 0.9, textMax, H - pad, soft, accent);
    if (qrSize) g.drawImage(await qrCanvas(qrText, qrSize, '#111827', '#ffffff'), W - pad - qrSize, H - pad - qrSize + pad * 0.3, qrSize - pad * 0.3, qrSize - pad * 0.3);
  } else if (tpl === 'centered') {
    g.textAlign = 'center';
    g.fillStyle = accent; g.fillRect(W / 2 - 50, H * 0.2, 100, 6);
    g.fillStyle = ink; let s = fit(g, info.name, '700', 64, SERIF, W - pad * 2); g.font = `700 ${s}px ${SERIF}`; g.fillText(info.name, W / 2, H * 0.2 + s * 1.4);
    const sub = [info.title, info.company].filter((x) => x.trim()).join(' · ');
    g.fillStyle = soft; s = fit(g, sub, '400', 30, SANS, W - pad * 2); g.font = `400 ${s}px ${SANS}`; g.fillText(sub, W / 2, H * 0.2 + 64 * 1.4 + s * 1.2);
    g.font = `400 ${fit(g, contacts.join('   '), '400', 26, SANS, W - pad * 2)}px ${SANS}`; g.fillStyle = soft;
    g.fillText(contacts.slice(0, 3).join('   '), W / 2, H - pad * 1.2);
    if (contacts[3]) g.fillText(contacts[3], W / 2, H - pad * 0.55);
    g.textAlign = 'left';
  } else {
    // clean and dark: a bar of colour on the left.
    g.fillStyle = accent; g.fillRect(0, 0, Math.round(W * 0.018), H);
    g.fillStyle = dark ? accent : ink;
    let s = fit(g, info.name, '700', 62, SANS, textMax); g.font = `700 ${s}px ${SANS}`; g.fillText(info.name, pad * 1.2, pad + s);
    let y = pad + s;
    if (info.title.trim()) { g.fillStyle = soft; s = fit(g, info.title, '500', 30, SANS, textMax); g.font = `500 ${s}px ${SANS}`; y += s * 1.45; g.fillText(info.title, pad * 1.2, y); }
    if (info.company.trim()) { g.fillStyle = dark ? ink : accent; s = fit(g, info.company, '700', 30, SANS, textMax); g.font = `700 ${s}px ${SANS}`; y += s * 1.45; g.fillText(info.company, pad * 1.2, y); }
    drawContacts(g, contacts, pad * 1.2, Math.max(y + pad * 0.8, H * 0.55), textMax, H - pad * 0.7, soft, accent);
    if (qrSize) g.drawImage(await qrCanvas(qrText, qrSize, dark ? '#111827' : '#111827', '#ffffff'), W - pad - qrSize, (H - qrSize) / 2, qrSize, qrSize);
  }

  const parts: { title: string; output: Output }[] = [];
  const frontBlob = await toBlob(front.c);
  const base = (info.name.trim() || info.company.trim() || 'card').replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase();
  parts.push({ title: 'Front', output: { kind: 'image', blob: frontBlob, filename: `${base}-visiting-card.png` } });
  let back: HTMLCanvasElement | null = null;
  if (opt.back) {
    const b = canvas(W, H);
    b.g.fillStyle = accent; b.g.fillRect(0, 0, W, H);
    b.g.fillStyle = '#ffffff'; b.g.textAlign = 'center';
    const t = info.company.trim() || info.name.trim();
    const s = fit(b.g, t, '700', 80, SANS, W - pad * 2); b.g.font = `700 ${s}px ${SANS}`; b.g.fillText(t, W / 2, H / 2 + s * 0.2);
    const tag = String(opt.tagline ?? '').trim();
    if (tag) { const s2 = fit(b.g, tag, '400', 32, SANS, W - pad * 2); b.g.font = `400 ${s2}px ${SANS}`; b.g.globalAlpha = 0.9; b.g.fillText(tag, W / 2, H / 2 + s * 0.2 + s2 * 1.8); }
    back = b.c;
    parts.push({ title: 'Back', output: { kind: 'image', blob: await toBlob(b.c), filename: `${base}-visiting-card-back.png` } });
  }
  // Print sheet: A4, as many as fit, with cut marks; backs on page 2 mirrored left to right for double-sided printing.
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const grid = sheetGrid(size.mm);
  const sheet = (img: HTMLCanvasElement, mirror: boolean) => {
    const data = img.toDataURL('image/jpeg', 0.92);
    for (let r = 0; r < grid.rows; r++) for (let c = 0; c < grid.cols; c++) {
      const col = mirror ? grid.cols - 1 - c : c;
      const x = grid.x0 + col * (size.mm[0] + grid.gap), y = grid.y0 + r * (size.mm[1] + grid.gap);
      doc.addImage(data, 'JPEG', x, y, size.mm[0], size.mm[1]);
      doc.setDrawColor(160); doc.setLineWidth(0.1); doc.rect(x, y, size.mm[0], size.mm[1]);
    }
  };
  sheet(front.c, false);
  if (back) { doc.addPage(); sheet(back, true); }
  parts.push({ title: 'Print sheet (PDF)', output: { kind: 'files', files: [{ blob: doc.output('blob'), filename: `${base}-cards-a4.pdf` }] } });
  return { kind: 'multi', parts };
}

function drawContacts(g: CanvasRenderingContext2D, items: string[], x: number, y0: number, max: number, bottom: number, color: string, accent: string) {
  if (!items.length) return;
  const room = bottom - y0;
  let s = Math.min(28, Math.floor(room / (items.length * 1.45)));
  s = Math.max(14, s);
  let y = y0 + s;
  for (const t of items) {
    const size = fit(g, t, '400', s, SANS, max - s);
    g.fillStyle = accent; g.beginPath(); g.arc(x + s * 0.25, y - size * 0.35, s * 0.18, 0, Math.PI * 2); g.fill();
    g.fillStyle = color; g.font = `400 ${size}px ${SANS}`; g.fillText(t, x + s * 0.8, y);
    y += s * 1.45;
  }
}

// ---------------- menu card / price list ----------------

const PAPERS = { a4: [1240, 1754], a5: [874, 1240], letter: [1275, 1650] } as const;
const MM = { a4: [210, 297], a5: [148, 210], letter: [215.9, 279.4] } as const;

export async function runMenuCard({ input, opt }: RunContext): Promise<Output> {
  const sections = parseMenu(input.menu ?? '');
  if (!sections.some((s) => s.items.length)) throw new Idle('Type the menu: a line per item, "Name | price | note", and "# Section" for headings');
  const paper = (String(opt.paper ?? 'a4') as keyof typeof PAPERS);
  const [W, H] = PAPERS[paper] ?? PAPERS.a4;
  const tpl = String(opt.template ?? 'classic');
  const accent = String(opt.accent ?? '#b45309');
  const cols = Number(opt.columns ?? 1) === 2 ? 2 : 1;
  const theme = tpl === 'chalk' ? { bg: '#1f2a24', ink: '#f8fafc', soft: '#cbd5e1', head: '#fde68a', family: SANS }
    : tpl === 'modern' ? { bg: '#ffffff', ink: '#111827', soft: '#6b7280', head: accent, family: SANS }
    : { bg: '#fffaf0', ink: '#1f2937', soft: '#6b7280', head: accent, family: SERIF };
  const title = String(opt.title ?? '').trim(), subtitle = String(opt.subtitle ?? '').trim(), footer = String(opt.footer ?? '').trim();
  const currency = String(opt.currency ?? '');
  const pad = Math.round(W * 0.08);
  const colGap = Math.round(W * 0.05);
  const colW = (W - pad * 2 - colGap * (cols - 1)) / cols;

  const pages: HTMLCanvasElement[] = [];
  type Page = { c: HTMLCanvasElement; g: CanvasRenderingContext2D };
  let cur = null as Page | null;
  const page = (): Page => { if (!cur) newPage(); return cur as unknown as Page; };
  let col = 0, y = 0, top = 0;
  const bottom = H - pad - (footer ? 50 : 0);
  const newPage = () => {
    const made = canvas(W, H);
    cur = made;
    const g = made.g;
    g.fillStyle = theme.bg; g.fillRect(0, 0, W, H);
    if (tpl === 'classic') { g.strokeStyle = accent; g.lineWidth = 4; g.strokeRect(pad * 0.45, pad * 0.45, W - pad * 0.9, H - pad * 0.9); }
    y = pad;
    if (!pages.length && title) {
      g.textAlign = 'center'; g.fillStyle = tpl === 'chalk' ? theme.head : theme.ink;
      const s = fit(g, title, '700', 96, theme.family, W - pad * 2); g.font = `700 ${s}px ${theme.family}`; g.fillText(title, W / 2, y + s); y += s * 1.3;
      if (subtitle) { g.fillStyle = theme.soft; const s2 = fit(g, subtitle, 'italic 400', 36, theme.family, W - pad * 2); g.font = `italic 400 ${s2}px ${theme.family}`; g.fillText(subtitle, W / 2, y + s2); y += s2 * 1.6; }
      g.fillStyle = tpl === 'chalk' ? theme.head : accent; g.fillRect(W / 2 - 60, y + 6, 120, 4); y += 50;
      g.textAlign = 'left';
    }
    if (footer) { const g2 = made.g; g2.textAlign = 'center'; g2.fillStyle = theme.soft; g2.font = `400 26px ${SANS}`; g2.fillText(footer, W / 2, H - pad * 0.75); g2.textAlign = 'left'; }
    top = y; col = 0;
    pages.push(made.c);
  };
  const need = (h: number) => {
    page();
    if (y + h <= bottom) return;
    if (col + 1 < cols) { col++; y = top; return; }
    newPage();
  };
  const xOf = () => pad + col * (colW + colGap);
  for (const sec of sections as MenuSection[]) {
    if (sec.title) {
      need(110);
      const g = page().g;
      g.fillStyle = theme.head; g.font = `700 44px ${theme.family}`;
      g.fillText(tpl === 'modern' ? sec.title.toUpperCase() : sec.title, xOf(), y + 44);
      y += 62;
      g.fillStyle = theme.head; g.globalAlpha = 0.5; g.fillRect(xOf(), y, Math.min(colW, 160), 2); g.globalAlpha = 1;
      y += 22;
    }
    for (const it of sec.items) {
      const g = page().g;
      g.font = `400 26px ${SANS}`;
      const notes = it.note ? wrap(g, it.note, colW - 20) : [];
      need(50 + notes.length * 34 + 14);
      const gg = page().g;
      const price = formatPrice(it.price, currency);
      gg.font = `600 32px ${theme.family}`;
      const pw = price ? gg.measureText(price).width : 0;
      const nameMax = colW - pw - 40;
      const nameSize = fit(gg, it.name, '600', 32, theme.family, nameMax);
      gg.font = `600 ${nameSize}px ${theme.family}`; gg.fillStyle = theme.ink;
      const x = xOf();
      gg.fillText(it.name, x, y + 34);
      const nw = gg.measureText(it.name).width;
      if (price) {
        gg.font = `600 32px ${theme.family}`; gg.textAlign = 'right'; gg.fillText(price, x + colW, y + 34); gg.textAlign = 'left';
        // Dotted leader between the name and the price.
        gg.fillStyle = theme.soft; for (let dx = x + nw + 14; dx < x + colW - pw - 14; dx += 12) gg.fillRect(dx, y + 30, 3, 3);
      }
      y += 46;
      gg.fillStyle = theme.soft; gg.font = `400 26px ${SANS}`;
      for (const n of notes) { gg.fillText(n, x, y + 24); y += 34; }
      y += 16;
    }
    y += 20;
  }
  const blobs = await Promise.all(pages.map((c) => toBlob(c)));
  const { jsPDF } = await import('jspdf');
  const [mw, mh] = MM[paper] ?? MM.a4;
  const doc = new jsPDF({ unit: 'mm', format: [mw, mh] });
  pages.forEach((c, i) => { if (i) doc.addPage([mw, mh]); doc.addImage(c.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, mw, mh); });
  const base = (title || 'menu').replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase();
  return { kind: 'multi', parts: [
    ...blobs.map((b, i) => ({ title: blobs.length > 1 ? `Page ${i + 1}` : 'Image', output: { kind: 'image' as const, blob: b, filename: `${base}${blobs.length > 1 ? `-${i + 1}` : ''}.png` } })),
    { title: 'PDF', output: { kind: 'files', files: [{ blob: doc.output('blob'), filename: `${base}.pdf` }] } },
  ] };
}
