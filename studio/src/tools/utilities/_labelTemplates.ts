/** Label sheet templates, code types and the sample, for the Label Sheets options; the PDF drawing stays in _labels.ts and loads on first use. */
export const MM = 72 / 25.4;
export const IN = 72;
export interface LabelTemplate {
  id: string; label: string;
  /** Page size in points. */
  page: [number, number];
  cols: number; rows: number;
  /** Label size, margins and gaps in points. */
  w: number; h: number; top: number; left: number; gapX: number; gapY: number;
  thermal?: boolean;
}
export const sheet = (id: string, label: string, page: 'letter' | 'a4', cols: number, rows: number, w: number, h: number, top: number, left: number, gapX: number, gapY: number, unit: number): LabelTemplate =>
  ({ id, label, page: page === 'letter' ? [8.5 * IN, 11 * IN] : [210 * MM, 297 * MM], cols, rows, w: w * unit, h: h * unit, top: top * unit, left: left * unit, gapX: gapX * unit, gapY: gapY * unit });
export const roll = (id: string, label: string, w: number, h: number, unit = MM): LabelTemplate =>
  ({ id, label, page: [w * unit, h * unit], cols: 1, rows: 1, w: w * unit, h: h * unit, top: 0, left: 0, gapX: 0, gapY: 0, thermal: true });
/** Measurements from the makers' published template specifications. */
export const LABEL_TEMPLATES: LabelTemplate[] = [
  sheet('avery-5160', 'Avery 5160 / 8160 (Letter, 30 per sheet, 2 5/8 x 1 in)', 'letter', 3, 10, 2.625, 1, 0.5, 0.1875, 0.125, 0, IN),
  sheet('avery-5161', 'Avery 5161 (Letter, 20 per sheet, 4 x 1 in)', 'letter', 2, 10, 4, 1, 0.5, 0.15625, 0.1875, 0, IN),
  sheet('avery-5163', 'Avery 5163 / 8163 (Letter, 10 per sheet, 4 x 2 in)', 'letter', 2, 5, 4, 2, 0.5, 0.15625, 0.1875, 0, IN),
  sheet('avery-5164', 'Avery 5164 (Letter, 6 per sheet, 4 x 3 1/3 in)', 'letter', 2, 3, 4, 3.3333, 0.5, 0.15625, 0.1875, 0, IN),
  sheet('avery-5167', 'Avery 5167 (Letter, 80 per sheet, 1 3/4 x 1/2 in)', 'letter', 4, 20, 1.75, 0.5, 0.5, 0.3, 0.3, 0, IN),
  sheet('avery-22806', 'Avery 22806 (Letter, 12 per sheet, 2 x 2 in squares)', 'letter', 3, 4, 2, 2, 0.625, 0.625, 0.625, 0.5, IN),
  sheet('avery-l7160', 'Avery L7160 (A4, 21 per sheet, 63.5 x 38.1 mm)', 'a4', 3, 7, 63.5, 38.1, 15.15, 7.25, 2.5, 0, MM),
  sheet('avery-l7161', 'Avery L7161 (A4, 18 per sheet, 63.5 x 46.6 mm)', 'a4', 3, 6, 63.5, 46.6, 8.7, 7.25, 2.5, 0, MM),
  sheet('avery-l7163', 'Avery L7163 (A4, 14 per sheet, 99.1 x 38.1 mm)', 'a4', 2, 7, 99.1, 38.1, 15.15, 4.65, 2.5, 0, MM),
  sheet('avery-l7165', 'Avery L7165 (A4, 8 per sheet, 99.1 x 67.7 mm)', 'a4', 2, 4, 99.1, 67.7, 13.1, 4.65, 2.5, 0, MM),
  sheet('avery-l7173', 'Avery L7173 (A4, 10 per sheet, 99.1 x 57 mm)', 'a4', 2, 5, 99.1, 57, 6, 4.65, 2.5, 0, MM),
  sheet('avery-l7651', 'Avery L7651 (A4, 65 per sheet, 38.1 x 21.2 mm)', 'a4', 5, 13, 38.1, 21.2, 10.7, 4.75, 2.5, 0, MM),
  sheet('a4-24', 'A4, 24 per sheet (3 x 8, 70 x 37 mm, no margins)', 'a4', 3, 8, 70, 37, 0.5, 0, 0, 0, MM),
  sheet('a4-40', 'A4, 40 per sheet (4 x 10, 52.5 x 29.7 mm, no margins)', 'a4', 4, 10, 52.5, 29.7, 0, 0, 0, 0, MM),
  sheet('a4-65', 'A4, 65 per sheet (5 x 13, 38 x 21 mm)', 'a4', 5, 13, 38, 21, 10.7, 4.5, 2.6, 0, MM),
  roll('thermal-50x25', 'Thermal roll, 50 x 25 mm', 50, 25),
  roll('thermal-38x25', 'Thermal roll, 38 x 25 mm', 38, 25),
  roll('thermal-40x30', 'Thermal roll, 40 x 30 mm', 40, 30),
  roll('thermal-57x32', 'Thermal roll, 57 x 32 mm', 57, 32),
  roll('thermal-100x50', 'Thermal roll, 100 x 50 mm', 100, 50),
  roll('thermal-2x1', 'Thermal roll, 2 x 1 in', 2, 1, IN),
  roll('thermal-4x6', 'Thermal shipping label, 4 x 6 in', 4, 6, IN),
  roll('thermal-100x150', 'Thermal shipping label, 100 x 150 mm', 100, 150),
];
export const CODE_TYPES = [
  { value: 'qrcode', label: 'QR code', twoD: true },
  { value: 'code128', label: 'Code 128 (any text, stock and asset tags)', twoD: false },
  { value: 'ean13', label: 'EAN-13 (retail)', twoD: false },
  { value: 'upca', label: 'UPC-A (retail, US)', twoD: false },
  { value: 'code39', label: 'Code 39', twoD: false },
  { value: 'itf14', label: 'ITF-14 (cartons)', twoD: false },
  { value: 'gs1-128', label: 'GS1-128', twoD: false },
  { value: 'datamatrix', label: 'Data Matrix', twoD: true },
  { value: 'none', label: 'None (text only, address labels)', twoD: false },
];
export const SAMPLE_LABELS = `sku,name,price,location
SKU-10001,Blue mug 350 ml,4.50,A-01-03
SKU-10002,Green mug 350 ml,4.50,A-01-04
SKU-10003,Teapot 1 l,18.00,A-02-01
SKU-10004,Coaster set of 4,6.20,B-03-07
SKU-10005,Tea towel,3.80,B-04-02`;
