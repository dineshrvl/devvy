/**
 * What kind of value a piece of text holds. One rule for every data screen (CSV tools, the data grid and
 * Data Compare), so the same column gets the same type everywhere:
 * - true, false, yes and no (any capitals) are boolean;
 * - a number with a leading zero, such as 007 or 0123, is text: it is a code (postal code, id), not a quantity;
 * - numbers may carry thousands separators, a currency sign, a percent sign or brackets for negatives;
 * - 2024-01-31 is a date, 2024-01-31T10:00 (with or without seconds and zone) a date and time,
 *   and 31/01/2024, Jan 31 2024 or 31 January 2024 are dates.
 */
export type InferredType = 'empty' | 'integer' | 'number' | 'boolean' | 'date' | 'datetime' | 'text';

/** A number from a cell, or NaN. Accepts thousands separators, currency signs, percent signs and brackets for negatives. */
export function toNumber(v: string): number {
  let s = (v ?? '').trim();
  if (!s) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  s = s.replace(/^[$€£¥₹]\s*/, '').replace(/\s*%$/, '');
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) return NaN;
  const n = Number(s);
  return neg ? -n : n;
}

const ISO_DATE = /^\d{4}-\d{1,2}-\d{1,2}$/;
const ISO_DATETIME = /^\d{4}-\d{1,2}-\d{1,2}[T ]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
const OTHER_DATE = /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$|^[A-Za-z]{3,9} \d{1,2},? \d{4}$|^\d{1,2} [A-Za-z]{3,9} \d{4}$/;

export function inferType(text: string): InferredType {
  const s = String(text ?? '').trim();
  if (!s) return 'empty';
  if (/^(true|false|yes|no)$/i.test(s)) return 'boolean';
  if (/^[+-]?0\d/.test(s)) return 'text';
  if (!isNaN(toNumber(s))) return /^[+-]?\d+$/.test(s.replace(/,/g, '')) ? 'integer' : 'number';
  if (ISO_DATE.test(s)) return 'date';
  if (ISO_DATETIME.test(s)) return 'datetime';
  if (OTHER_DATE.test(s)) return 'date';
  return 'text';
}
