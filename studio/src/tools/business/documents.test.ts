import { describe, expect, it } from 'vitest';
import {
  blankDraft, blankItem, cellText, columnsFor, computeTotals, DOC_SPECS, money, parseDraft, pdfSafe, pdfText, renderDocHtml, roundTo, sampleDraft, serializeDraft, summaryRows, type Draft,
} from './_docs';
import { buildDocPdf } from './_docPdf';

const invoice = (items: Partial<ReturnType<typeof blankItem>>[], over: Partial<Draft> = {}): Draft =>
  ({ ...blankDraft('invoice-generator', new Date(2026, 0, 15)), items: items.map((i) => blankItem(i)), ...over });

describe('document totals', () => {
  it('prints a unit price finer than a cent as entered, so quantity times price matches the amount', () => {
    const d = invoice([{ description: 'API calls', quantity: 10000, rate: 0.0125 }, { description: 'Seat', quantity: 3, rate: 19.99 }]);
    const t = computeTotals(d);
    expect(t.total).toBe(184.97);
    expect(cellText(d, d.items[0], t.lines[0], 'rate')).toBe('$0.0125');
    expect(cellText(d, d.items[0], t.lines[0], 'amount')).toBe('$125.00');
    expect(cellText(d, d.items[1], t.lines[1], 'rate')).toBe('$19.99');
    const yen = invoice([{ quantity: 3, rate: 333.5 }, { quantity: 1, rate: 1200 }], { currency: 'JPY' });
    expect(cellText(yen, yen.items[0], computeTotals(yen).lines[0], 'rate')).toBe('¥333.5');
    expect(cellText(yen, yen.items[1], computeTotals(yen).lines[1], 'rate')).toBe('¥1,200');
    expect(money(0.0125, 'EUR', true)).toBe('EUR 0.01');
  });
  it('rounds half up without binary drift', () => {
    expect(roundTo(1.005, 2)).toBe(1.01);
    expect(roundTo(2.675, 2)).toBe(2.68);
    expect(roundTo(-1.005, 2)).toBe(-1.01);
    expect(roundTo(1234.5, 0)).toBe(1235);
  });
  it('applies line discount before tax', () => {
    const t = computeTotals(invoice([{ quantity: 250, rate: 1.4, discount: 10, tax: 20 }]));
    expect(t.subtotal).toBe(350);
    expect(t.lineDiscount).toBe(35);
    expect(t.taxable).toBe(315);
    expect(t.tax).toBe(63);
    expect(t.total).toBe(378);
  });
  it('applies the document discount to every line before tax, then adds shipping and takes off payments', () => {
    const t = computeTotals(invoice([{ quantity: 2, rate: 100, tax: 10 }, { quantity: 1, rate: 50, tax: 0 }], { discount: 20, shipping: 15, paid: 100 }));
    expect(t.subtotal).toBe(250);
    expect(t.docDiscount).toBe(50);
    expect(t.taxable).toBe(200);
    expect(t.tax).toBe(16);
    expect(t.total).toBe(231);
    expect(t.balance).toBe(131);
    expect(t.taxByRate).toEqual([{ rate: 10, amount: 16 }]);
  });
  it('multiplies hours by rate on an hourly invoice', () => {
    const d = { ...blankDraft('invoice-hours'), items: [blankItem({ quantity: 22.5, rate: 85 }), blankItem({ quantity: 6, rate: 95 })] };
    const t = computeTotals(d);
    expect(t.quantity).toBe(28.5);
    expect(t.total).toBe(2482.5);
    expect(summaryRows(d, t)[0]).toEqual({ label: 'Total hours', value: '28.5' });
  });
  it('groups an expense report by category and ignores quantity', () => {
    const d = { ...blankDraft('expense-report'), items: [
      blankItem({ category: 'Meals', rate: 20, quantity: 5 }), blankItem({ category: 'Travel', rate: 100, tax: 20 }), blankItem({ category: 'Meals', rate: 12.5 })] };
    const t = computeTotals(d);
    expect(t.total).toBe(152.5);
    expect(t.byCategory).toEqual([{ category: 'Travel', amount: 120 }, { category: 'Meals', amount: 32.5 }]);
  });
  it('uses no decimals for yen', () => {
    const t = computeTotals(invoice([{ quantity: 3, rate: 333.4, tax: 10 }], { currency: 'JPY' }));
    expect(t.subtotal).toBe(1000);
    expect(t.tax).toBe(100);
    expect(money(t.total, 'JPY')).toBe('¥1,100');
  });
  it('counts items on a packing slip and shows no prices', () => {
    const d = sampleDraft('packing-slip');
    expect(computeTotals(d).quantity).toBe(60);
    expect(columnsFor(d).map((c) => c.key)).toEqual(['description', 'category', 'quantity']);
    expect(renderDocHtml(d)).not.toMatch(/\$/);
  });
});

describe('document drafts', () => {
  it('has a spec and a working sample for every document type', () => {
    expect(DOC_SPECS).toHaveLength(10);
    for (const s of DOC_SPECS) {
      const d = sampleDraft(s.id);
      const html = renderDocHtml(d);
      expect(html).toContain(s.title);
      expect(html).toContain(d.number);
      expect(columnsFor(d).reduce((a, c) => a + c.width, 0)).toBeCloseTo(1);
    }
  });
  it('survives a save and load round trip', () => {
    const d = sampleDraft('quote-generator', new Date(2026, 5, 1));
    const back = parseDraft(serializeDraft(d));
    expect({ ...back, items: back.items.map(({ id, ...r }) => r) }).toEqual({ ...d, items: d.items.map(({ id, ...r }) => r) });
  });
  it('rejects files that are not drafts and strips unsafe logos', () => {
    expect(() => parseDraft('nope')).toThrow('not valid JSON');
    expect(() => parseDraft('{"a":1}')).toThrow('does not contain a saved document');
    const d = parseDraft({ type: 'bill-generator', items: [{ rate: 'x' }], logo: { data: 'javascript:alert(1)', width: 1, height: 1 } });
    expect(d.logo).toBeNull();
    expect(d.items[0].rate).toBe(0);
  });
  it('escapes user text in the preview', () => {
    const d = invoice([{ description: '<img src=x onerror=alert(1)>' }]);
    d.seller.name = 'A & B "Ltd"';
    const html = renderDocHtml(d);
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('A &amp; B &quot;Ltd&quot;');
  });
  it('writes money with a code when the PDF fonts lack the symbol', () => {
    expect(money(1234.5, 'USD', true)).toBe('$1,234.50');
    expect(money(1234.5, 'INR', true)).toBe('INR 1,234.50');
    expect(money(-5, 'EUR', true)).toBe('-EUR 5.00');
    expect(pdfText('“Quote” – done…')).toBe('"Quote" - done...');
    expect(pdfSafe(sampleDraft('invoice-generator'))).toBe(true);
    expect(pdfSafe(invoice([{ description: '請求書' }]))).toBe(false);
  });
});

describe('PDF export', () => {
  it('produces a text PDF for every document type', async () => {
    for (const s of DOC_SPECS) {
      const blob = await buildDocPdf(sampleDraft(s.id));
      const head = new TextDecoder().decode(new Uint8Array(await blob.arrayBuffer()).slice(0, 5));
      expect(head).toBe('%PDF-');
      expect(blob.size).toBeGreaterThan(1500);
    }
  }, 30_000);
  it('flows long documents onto more pages', async () => {
    const d = invoice(Array.from({ length: 90 }, (_, i) => ({ description: `Line ${i + 1}`, quantity: 1, rate: 10 })));
    const blob = await buildDocPdf(d);
    const text = new TextDecoder('latin1').decode(new Uint8Array(await blob.arrayBuffer()));
    expect((text.match(/\/Type\s*\/Page\b/g) ?? []).length).toBeGreaterThan(1);
  }, 30_000);
});

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, vi } from 'vitest';
import QRCode from 'qrcode';
import { notoSansCovers } from '~/tools/_shared/pdf-export';
import {
  amountInWords, convertDraft, docText, dueFor, lastNumber, metaRows, nextNumber, numberWords, onAccent, parseClient, parseList, paymentQrText, printPage, qrSvg, TEMPLATES, upsert,
} from './_docs';

describe('taxes and discounts', () => {
  it('adds document taxes on the taxable amount beside the per-line rate', () => {
    const t = computeTotals(invoice([{ quantity: 1, rate: 1000, tax: 10 }], { taxes: [{ name: 'City tax', rate: 2 }, { name: 'TDS', rate: -10 }], taxLabel: 'VAT' }));
    expect(t.taxLines).toEqual([{ label: 'VAT 10%', rate: 10, amount: 100 }, { label: 'City tax 2%', rate: 2, amount: 20 }, { label: 'TDS -10%', rate: -10, amount: -100 }]);
    expect(t.tax).toBe(20);
    expect(t.total).toBe(1020);
  });
  it('takes tax out of tax-inclusive prices', () => {
    const d = invoice([{ quantity: 1, rate: 118, tax: 18 }, { quantity: 2, rate: 52.5, tax: 5 }], { taxInclusive: true });
    const t = computeTotals(d);
    expect(t.subtotal).toBe(223);
    expect(t.total).toBe(223);
    expect(t.taxByRate).toEqual([{ rate: 5, amount: 5 }, { rate: 18, amount: 18 }]);
    expect(t.taxable).toBe(200);
    expect(summaryRows(d, t).map((r) => r.label)).toEqual(['Subtotal (tax included)', 'Net of tax', 'Includes Tax 5%', 'Includes Tax 18%', 'Total']);
  });
  it('splits GST into CGST and SGST halves that add up, or labels it IGST', () => {
    const d = invoice([{ quantity: 1, rate: 100.25, tax: 18 }], { gstSplit: 'cgst-sgst' });
    const t = computeTotals(d);
    expect(t.taxLines.map((x) => x.label)).toEqual(['CGST 9%', 'SGST 9%']);
    expect(roundTo(t.taxLines[0].amount + t.taxLines[1].amount, 2)).toBe(t.tax);
    expect(computeTotals({ ...d, gstSplit: 'igst' }).taxLines[0].label).toBe('IGST 18%');
    expect(columnsFor({ ...d, items: [blankItem({ category: '9983', tax: 18 })] }).find((c) => c.key === 'category')!.label).toBe('HSN/SAC');
  });
  it('takes a fixed-amount document discount before tax and taxes shipping at its own rate', () => {
    const t = computeTotals(invoice([{ quantity: 1, rate: 200, tax: 10 }], { discount: 50, discountType: 'amount', shipping: 20, shippingTax: 5 }));
    expect(t.docDiscount).toBe(50);
    expect(t.taxable).toBe(150);
    expect(t.taxLines).toEqual([{ label: 'Tax 5%', rate: 5, amount: 1 }, { label: 'Tax 10%', rate: 10, amount: 15 }]);
    expect(t.total).toBe(186);
    expect(computeTotals(invoice([{ quantity: 1, rate: 30 }], { discount: 50, discountType: 'amount' })).total).toBe(0);
  });
});

describe('formats, numbering and terms', () => {
  it('groups digits by locale, Indian grouping for rupees by default', () => {
    expect(money(12345678.5, 'INR')).toBe('₹1,23,45,678.50');
    expect(money(12345678.5, 'INR', false, 'en-US')).toBe('₹12,345,678.50');
    expect(money(1234.5, 'EUR', false, 'de-DE').replace(/\s/g, ' ')).toBe('1.234,50 €');
    expect(notoSansCovers(money(1234.5, 'INR') + money(1, 'EUR') + money(1, 'GBP'))).toBe(true);
  });
  it('writes amounts in words, with lakh and crore for rupees', () => {
    expect(numberWords(1234567)).toBe('one million two hundred thirty-four thousand five hundred sixty-seven');
    expect(numberWords(12345678, true)).toBe('one crore twenty-three lakh forty-five thousand six hundred seventy-eight');
    expect(amountInWords(370020.5, 'INR')).toBe('Three lakh seventy thousand twenty rupees and fifty paise only');
    expect(amountInWords(1, 'USD')).toBe('One dollar only');
    expect(amountInWords(1100, 'JPY')).toBe('One thousand one hundred yen only');
  });
  it('finds the next document number and keeps the padding', () => {
    expect(nextNumber('INV-0099')).toBe('INV-0100');
    expect(nextNumber('2026/INV/999')).toBe('2026/INV/1000');
    expect(nextNumber('INV-007-A')).toBe('INV-008-A');
    expect(nextNumber('', 'QUO')).toBe('QUO-0001');
    expect(nextNumber('DRAFT')).toBe('DRAFT-2');
    const hist = [{ id: 'a', savedAt: 1, draft: invoice([], { number: 'INV-0012' }) }, { id: 'b', savedAt: 2, draft: { ...sampleDraft('quote-generator'), number: 'QUO-0090' } }];
    expect(nextNumber(lastNumber('invoice-generator', 'INV-0003', hist))).toBe('INV-0013');
  });
  it('works out due dates from payment terms', () => {
    expect(dueFor('2026-01-15', 'net30')).toBe('2026-02-14');
    expect(dueFor('2026-01-15', 'receipt')).toBe('2026-01-15');
    expect(dueFor('2026-01-15', 'eom')).toBe('2026-01-31');
    expect(dueFor('2026-01-31', 'eonm')).toBe('2026-02-28');
    expect(dueFor('2026-01-15', 'custom')).toBeNull();
    expect(blankDraft('invoice-generator').termsPreset).toBe('net30');
    expect(metaRows(invoice([], { number: 'INV-1' })).map(([k]) => k)).toEqual(['Invoice no.', 'Issue date', 'Due date', 'Terms']);
  });
  it('turns a quote into an invoice and an invoice into a credit note', () => {
    const q = sampleDraft('quote-generator', new Date(2026, 0, 1));
    const inv = convertDraft(q, 'invoice-generator', 'INV-0007', new Date(2026, 1, 1));
    expect(inv.type).toBe('invoice-generator');
    expect(inv.number).toBe('INV-0007');
    expect(inv.date).toBe('2026-02-01');
    expect(inv.due).toBe('2026-03-03');
    expect(inv.buyer).toEqual(q.buyer);
    expect(inv.items.map((i) => i.description)).toEqual(q.items.map((i) => i.description));
    expect(inv.notes).toBe('Thank you for your business.');
    expect(computeTotals(inv).total).toBe(computeTotals(q).total);
    expect(convertDraft(inv, 'credit-note', 'CN-0001').reference).toBe('INV-0007');
  });
  it('keeps saved lists unique by name and drops broken entries', () => {
    const a = { name: 'Acme', address: '', email: '', phone: '', taxId: '' };
    expect(upsert([a, { ...a, name: 'Beta' }], { ...a, name: 'acme', email: 'x@y.z' }, (c) => c.name).map((c) => c.name)).toEqual(['acme', 'Beta']);
    expect(parseList('[{"name":"Acme"},{"name":""},7]', parseClient)).toHaveLength(1);
    expect(parseList('not json', parseClient)).toEqual([]);
  });
});

describe('payment QR code and templates', () => {
  it('builds a UPI request with the balance due, or falls back to the payment link', () => {
    const d = invoice([{ quantity: 1, rate: 1000, tax: 18 }], { currency: 'INR', paid: 180, payment: { details: '', link: 'https://pay.example/x', upi: 'shop@okaxis' } });
    d.seller.name = 'A & B Stores';
    expect(paymentQrText(d)).toBe('upi://pay?pa=shop%40okaxis&pn=A%20%26%20B%20Stores&am=1000.00&cu=INR&tn=Invoice%20INV-0001');
    expect(paymentQrText({ ...d, payment: { ...d.payment, upi: '' } })).toBe('https://pay.example/x');
    expect(paymentQrText({ ...d, payment: { details: 'x', upi: 'not an id', link: 'javascript:alert(1)' } })).toBe('');
  });
  it('prints the QR code, payment details and a distinct layout for every template', () => {
    const d = { ...sampleDraft('invoice-generator'), showWords: true };
    const m = QRCode.create(paymentQrText(d), { errorCorrectionLevel: 'M' }).modules;
    const qr = { size: m.size, data: m.data };
    expect(qrSvg(qr)).toMatch(new RegExp(`^<svg[^>]+viewBox="0 0 ${m.size + 8} ${m.size + 8}"`));
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(3);
    for (const t of TEMPLATES) {
      const page = printPage({ ...d, template: t.id, accent: '#2563eb', paper: 'Letter' }, { qr });
      expect(page).toContain(`class="bdoc t-${t.id}"`);
      expect(page).toContain('--a:#2563eb;--on:#ffffff');
      expect(page).toContain('@page{size:Letter');
      expect(page).toContain('Scan to pay');
      expect(page).toContain('Amount in words');
      expect(page).toContain('<a href="https://pay.northwind.example/i/0001">');
      expect(DOC_CSS_HAS(t.id)).toBe(true);
    }
    expect(onAccent('#fde047')).toBe('#111827');
    const evil = renderDocHtml({ ...d, accent: 'red;background:url(x)', payment: { details: '', upi: '', link: 'https://x.example/"><script>' } });
    expect(evil).not.toContain('<script>');
    expect(evil).not.toContain('url(x)');
  });
});

import { DOC_CSS } from './_docs';
const DOC_CSS_HAS = (id: string) => id === 'classic' || DOC_CSS.includes(`.bdoc.t-${id} `);

describe('on-device PDF with the Unicode font', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('embeds Noto Sans so rupee and euro signs are real text, in every template', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      const file = resolve(process.cwd(), 'public/fonts', String(url).split('/').pop()!);
      const buf = readFileSync(file);
      return { ok: true, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
    });
    const d = { ...sampleDraft('invoice-generator'), currency: 'INR', showWords: true, payment: { details: 'Bank: Ελληνική Τράπεζα', link: '', upi: 'shop@okaxis' } };
    d.buyer.name = 'Żółć Привет GmbH €';
    expect(notoSansCovers(docText(d))).toBe(true);
    const m = QRCode.create(paymentQrText(d)).modules;
    for (const t of TEMPLATES) {
      const blob = await buildDocPdf({ ...d, template: t.id }, { qr: { size: m.size, data: m.data } });
      const text = new TextDecoder('latin1').decode(new Uint8Array(await blob.arrayBuffer()));
      expect(text.startsWith('%PDF-')).toBe(true);
      expect(text).toMatch(/NotoSans/);
    }
  }, 60_000);
});

import { docFileName, encodeDocFile, parseDocFile, DOC_FILE_APP } from './_docs';
describe('document files', () => {
  it('writes an envelope and reads it back unchanged', () => {
    const d = { ...sampleDraft('invoice-generator', new Date(2026, 5, 1)), number: 'INV-0007', template: 'modern' as const, accent: '#2563eb', taxes: [{ name: 'City tax', rate: 2 }] };
    const env = JSON.parse(encodeDocFile(d));
    expect(env.app).toBe(DOC_FILE_APP);
    expect(env.version).toBe(1);
    expect(env.document.type).toBe('invoice-generator');
    expect(env.document.items[0].id).toBeUndefined();
    const back = parseDocFile(encodeDocFile(d));
    expect({ ...back, items: back.items.map(({ id, ...r }) => r) }).toEqual({ ...d, items: d.items.map(({ id, ...r }) => r) });
    expect(encodeDocFile(back)).toBe(encodeDocFile(d));
    expect(docFileName(d)).toBe('INV-0007.json');
    expect(docFileName({ ...d, number: ' 2026/INV 12 ' })).toBe('2026-INV-12.json');
    expect(docFileName({ ...d, number: '' })).toBe('invoice.json');
  });
  it('opens files saved by the earlier draft format and refuses other JSON in plain words', () => {
    const d = sampleDraft('quote-generator');
    expect(parseDocFile(JSON.stringify({ app: DOC_FILE_APP, version: 1, draft: d })).number).toBe(d.number);
    expect(() => parseDocFile('<html>')).toThrow('not valid JSON');
    expect(() => parseDocFile('[1,2]')).toThrow('not a Devvy document');
    expect(() => parseDocFile('{"name":"package","version":"1.0.0"}')).toThrow('not a Devvy business document');
    expect(() => parseDocFile('{"app":"other-app","document":{}}')).toThrow('made by something else');
    expect(() => parseDocFile(JSON.stringify({ app: DOC_FILE_APP, version: 9, document: d }))).toThrow('newer version');
  });
});

import documentsTool from './documents';
describe('Business Documents and the backend', () => {
  it('is marked as sending the document to the backend when it is running', () => {
    expect(documentsTool.needsBackend).toBeFalsy();
    expect(documentsTool.usesBackendWhenAvailable).toBe(true);
  });
});
