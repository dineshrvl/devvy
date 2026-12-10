import { describe, expect, it } from 'vitest';
import { CARD_SIZES, MENU_SAMPLE, formatPrice, parseMenu, sheetGrid, vcard } from './_cards';

describe('menu cards', () => {
  it('reads sections, prices and notes', () => {
    const m = parseMenu(MENU_SAMPLE);
    expect(m.map((s) => s.title)).toEqual(['Starters', 'Mains', 'Drinks']);
    expect(m[0].items[0]).toEqual({ name: 'Paneer Tikka', price: '220', note: 'Grilled cottage cheese, mint chutney' });
    expect(m[2].items[1].price).toBe('70');
  });
  it('takes items without a section and other separators', () => {
    const m = parseMenu('Haircut  250\nBeard trim\t100\nFacial - 600\nConsultation');
    expect(m).toHaveLength(1);
    expect(m[0].items.map((i) => [i.name, i.price])).toEqual([['Haircut', '250'], ['Beard trim', '100'], ['Facial', '600'], ['Consultation', '']]);
  });
  it('adds the currency to plain numbers only', () => {
    expect(formatPrice('220', '₹')).toBe('₹220');
    expect(formatPrice('Market price', '₹')).toBe('Market price');
    expect(formatPrice('$5', '₹')).toBe('$5');
    expect(formatPrice('', '₹')).toBe('');
  });
});

describe('visiting cards', () => {
  it('fits ten US cards on an A4 sheet', () => {
    const g = sheetGrid(CARD_SIZES.us.mm);
    expect(g.cols * g.rows).toBe(10);
    expect(g.x0).toBeGreaterThan(0);
  });
  it('makes a vCard that phones can save', () => {
    const v = vcard({ name: 'Ravi Kumar', title: 'Owner', company: 'Kumar, Sons', phone: '+91 98765 43210', email: 'r@example.com', website: 'example.com', address: '' });
    expect(v).toContain('N:Kumar;Ravi;;;');
    expect(v).toContain('ORG:Kumar\\, Sons');
    expect(v).toContain('URL:https://example.com');
    expect(v.startsWith('BEGIN:VCARD') && v.endsWith('END:VCARD')).toBe(true);
  });
});
