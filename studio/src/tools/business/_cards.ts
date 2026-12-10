/** Visiting cards and menu cards: the parts that need no canvas (parsing, sizes, vCard), so tests can reach them. */

export interface MenuItem { name: string; price: string; note: string }
export interface MenuSection { title: string; items: MenuItem[] }

export const MENU_SAMPLE = `# Starters
Paneer Tikka | 220 | Grilled cottage cheese, mint chutney
Veg Spring Rolls | 160
Masala Fries | 120

# Mains
Dal Makhani | 240 | Slow-cooked black lentils
Veg Biryani | 260
Butter Naan | 50

# Drinks
Masala Chai | 40
Fresh Lime Soda | 70 | Sweet or salted
Cold Coffee | 110`;

/**
 * The menu text: `# Section` lines start a section; every other line is `Name | price | note`
 * (price and note optional; a tab or two spaces before a number also work as the separator).
 */
export function parseMenu(src: string): MenuSection[] {
  const out: MenuSection[] = [];
  let cur: MenuSection | null = null;
  for (const raw of src.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const head = /^#+\s*(.+)$/.exec(line);
    if (head) { cur = { title: head[1].trim(), items: [] }; out.push(cur); continue; }
    let parts = line.split('|').map((x) => x.trim());
    if (parts.length === 1) {
      const m = /^(.*?)(?:\t+|\s{2,}|\s+[-–]\s+|\s*\.{2,}\s*)([^\s].*)$/.exec(line);
      if (m && /\d/.test(m[2])) parts = [m[1].trim(), m[2].trim()];
    }
    if (!cur) { cur = { title: '', items: [] }; out.push(cur); }
    cur.items.push({ name: parts[0] ?? '', price: parts[1] ?? '', note: parts.slice(2).join(' | ') });
  }
  return out.filter((s) => s.items.length || s.title);
}

/** "220" -> "₹220"; text prices ("Market price", "₹99", "$5") are kept as typed. */
export function formatPrice(p: string, currency: string): string {
  const v = p.trim();
  if (!v) return '';
  return /^[\d.,\s/-]+$/.test(v) ? `${currency}${v}` : v;
}

export type CardSize = 'us' | 'eu' | 'jp';
/** Pixel size at 300 dpi, and the size in mm for the print sheet. */
export const CARD_SIZES: Record<CardSize, { label: string; px: [number, number]; mm: [number, number] }> = {
  us: { label: '3.5 x 2 in (US, India, Canada)', px: [1050, 600], mm: [88.9, 50.8] },
  eu: { label: '85 x 55 mm (Europe)', px: [1004, 650], mm: [85, 55] },
  jp: { label: '91 x 55 mm (Japan)', px: [1075, 650], mm: [91, 55] },
};

/** How many cards fit on an A4 sheet in a grid, with a gap between them for cutting. */
export function sheetGrid(card: [number, number], page: [number, number] = [210, 297], margin = 10, gap = 4): { cols: number; rows: number; x0: number; y0: number; gap: number } {
  const cols = Math.max(1, Math.floor((page[0] - 2 * margin + gap) / (card[0] + gap)));
  const rows = Math.max(1, Math.floor((page[1] - 2 * margin + gap) / (card[1] + gap)));
  const w = cols * card[0] + (cols - 1) * gap, h = rows * card[1] + (rows - 1) * gap;
  return { cols, rows, x0: (page[0] - w) / 2, y0: (page[1] - h) / 2, gap };
}

export interface CardInfo { name: string; title: string; company: string; phone: string; email: string; website: string; address: string }

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
/** A vCard 3.0 for the card's QR code: scanning it offers to save the contact. */
export function vcard(c: CardInfo): string {
  const [first, ...rest] = c.name.trim().split(/\s+/);
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', `N:${esc(rest.join(' '))};${esc(first ?? '')};;;`, `FN:${esc(c.name.trim())}`];
  if (c.company.trim()) lines.push(`ORG:${esc(c.company.trim())}`);
  if (c.title.trim()) lines.push(`TITLE:${esc(c.title.trim())}`);
  if (c.phone.trim()) lines.push(`TEL;TYPE=CELL:${c.phone.trim()}`);
  if (c.email.trim()) lines.push(`EMAIL:${c.email.trim()}`);
  if (c.website.trim()) lines.push(`URL:${/^https?:/i.test(c.website.trim()) ? c.website.trim() : `https://${c.website.trim()}`}`);
  if (c.address.trim()) lines.push(`ADR:;;${esc(c.address.trim())};;;;`);
  lines.push('END:VCARD');
  return lines.join('\n');
}
