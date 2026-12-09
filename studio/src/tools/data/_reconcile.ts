/**
 * The matching engine behind Reconcile & Match: two tables matched on a key, an amount within a
 * tolerance and a date within a window, one-to-one first and then several lines that add up to one,
 * with a review queue of suggested pairs. Presets (bank, vendor statement, GSTR-2B, stock count,
 * marketplace settlement) only choose columns and tolerances; they all run this one engine. Pure:
 * it runs in a worker for large files (_match.worker.ts) and on the page in tests.
 */
import { columnIndex, type Table } from './_csv';
import { FuzzyIndex, ratio, tokenSortKey } from './_fuzzy';
import {
  detectDateOrder, detectDecimal, isoDay, money, normaliseDocNumber, parseAmount, parseDay, toCents, trailingNumber, type DateOrder, type Decimal,
} from './_values';

export type PresetId = 'generic' | 'bank' | 'vendor' | 'gstr2b' | 'stock' | 'marketplace';

export interface Preset {
  id: PresetId;
  /** What each file is called in the results. */
  labels: [string, string];
  /** Header names tried, in order, when a column option is left empty. A key may have several parts (GSTIN + invoice number). */
  key: string[][];
  amount: string[]; debit: string[]; credit: string[]; date: string[]; text: string[];
  /** Region the preset belongs to, shown in its name. */
  region?: string;
}

const DATE = ['date', 'transaction date', 'txn date', 'tran date', 'posting date', 'post date', 'booking date', 'value date', 'entry date', 'posted', 'posted date', 'document date', 'doc date', 'invoice date', 'bill date', 'datum', 'buchungstag', 'fecha', 'data'];
const AMOUNT = ['amount', 'transaction amount', 'amt', 'net amount', 'value', 'total', 'betrag', 'importe', 'montant', 'importo', 'bedrag'];
const DEBIT = ['debit', 'debits', 'debit amount', 'withdrawal', 'withdrawals', 'withdrawal amt', 'withdrawal amount', 'paid out', 'money out', 'outflow', 'dr', 'debit amt', 'soll', 'debe'];
const CREDIT = ['credit', 'credits', 'credit amount', 'deposit', 'deposits', 'deposit amt', 'deposit amount', 'paid in', 'money in', 'inflow', 'cr', 'credit amt', 'haben', 'haber'];
const TEXT = ['description', 'narration', 'details', 'transaction details', 'particulars', 'memo', 'payee', 'remarks', 'reference', 'ref', 'cheque no', 'check number', 'chq no', 'name', 'text', 'verwendungszweck', 'concepto', 'libellé', 'libelle'];
const INVOICE = ['invoice number', 'invoice no', 'invoice no.', 'invoice #', 'inv no', 'invoice', 'bill no', 'bill number', 'document number', 'document no', 'doc no', 'doc number', 'document', 'doc', 'reference', 'ref', 'ref no', 'your reference', 'our reference'];

export const PRESETS: Record<PresetId, Preset> = {
  generic: { id: 'generic', labels: ['A', 'B'], key: [['id', 'key', 'reference', 'ref']], amount: AMOUNT, debit: DEBIT, credit: CREDIT, date: DATE, text: TEXT },
  bank: { id: 'bank', labels: ['Bank', 'Books'], key: [], amount: AMOUNT, debit: DEBIT, credit: CREDIT, date: DATE, text: TEXT },
  vendor: { id: 'vendor', labels: ['Statement', 'Ledger'], key: [INVOICE], amount: ['amount', 'invoice amount', 'invoice value', 'balance', 'open amount', 'outstanding', 'total', 'value', 'net amount'], debit: DEBIT, credit: CREDIT, date: DATE, text: TEXT },
  gstr2b: {
    id: 'gstr2b', labels: ['GSTR-2B', 'Register'], region: 'India',
    key: [['gstin of supplier', 'supplier gstin', 'gstin/uin of supplier', 'gstin of the supplier', 'gstin', 'gstin/uin', 'vendor gstin', 'party gstin'],
      ['invoice number', 'invoice no', 'invoice no.', 'inv no', 'bill no', 'bill number', 'document number', 'doc no', 'invoice']],
    amount: ['integrated tax + central tax + state/ut tax', 'igst + cgst + sgst', 'igst amount + cgst amount + sgst amount', 'total tax', 'tax amount', 'total gst', 'gst amount', 'itc available', 'invoice value', 'taxable value'],
    debit: [], credit: [], date: ['invoice date', 'document date', 'bill date', 'date'], text: ['trade/legal name', 'trade name', 'legal name', 'supplier name', 'vendor name', 'party name', 'name'],
  },
  stock: { id: 'stock', labels: ['Count', 'System'], key: [['sku', 'item code', 'item', 'product code', 'article', 'part number', 'part no', 'barcode', 'ean', 'code']], amount: ['quantity', 'qty', 'counted', 'count', 'on hand', 'stock', 'balance', 'units', 'menge', 'cantidad'], debit: [], credit: [], date: [], text: ['description', 'name', 'item name', 'product name'] },
  marketplace: { id: 'marketplace', labels: ['Settlement', 'Orders'], key: [['order id', 'order number', 'order no', 'order', 'amazon order id', 'order_id', 'ordernumber']], amount: ['net amount', 'net payout', 'payout', 'total', 'amount', 'order total', 'grand total', 'net', 'value'], debit: [], credit: [], date: ['date', 'order date', 'settlement date', 'posted date', 'date/time'], text: ['sku', 'description', 'product'] },
};

// ---- columns -------------------------------------------------------------------------------------

const normHead = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, '');

/** A column found from a list of header names: exact names first, then headers starting with a longer name. -1 when none fits. */
export function findColumn(t: Table, names: string[], taken: number[] = []): number {
  const heads = t.columns.map(normHead);
  for (const n of names) { const i = heads.findIndex((h, j) => h === normHead(n) && !taken.includes(j)); if (i >= 0) return i; }
  for (const n of names) { const k = normHead(n); if (k.length < 5) continue; const i = heads.findIndex((h, j) => h.startsWith(k) && !taken.includes(j)); if (i >= 0) return i; }
  return -1;
}

/** "Integrated Tax + Central Tax - Discount": column indexes with their signs. Operators need spaces around them. */
export function amountTerms(t: Table, expr: string): { col: number; sign: 1 | -1 }[] {
  const parts = (` + ${expr.trim()}`).split(/\s+([+-])\s+/).slice(1);
  const out: { col: number; sign: 1 | -1 }[] = [];
  for (let i = 0; i < parts.length; i += 2) out.push({ col: columnIndex(t, parts[i + 1]), sign: parts[i] === '-' ? -1 : 1 });
  return out;
}

export interface SideSpec {
  /** Key column(s), comma-separated. Empty: found from the preset, or none. */
  key?: string;
  /** Amount column, or several joined with " + " / " - ". */
  amount?: string;
  /** Debit (out) and credit (in) columns, used instead of one amount column: amount = credit - debit. */
  debit?: string; credit?: string;
  date?: string; text?: string;
  /** Rows above the header row to skip (bank exports often start with account details). */
  skip?: number;
}

export interface ResolvedSide { key: number[]; amount: { col: number; sign: 1 | -1 }[]; debit: number; credit: number; date: number; text: number }

/** Which columns a side uses: the ones named, otherwise the preset's guesses. Throws a plain message when the amount cannot be found. */
export function resolveSide(t: Table, s: SideSpec, p: Preset, label: string, needAmount = true): ResolvedSide {
  const named = (v?: string) => (v ?? '').trim();
  const key = named(s.key) === '-' ? [] : named(s.key) ? named(s.key).split(',').map((x) => columnIndex(t, x.trim())).filter((i) => i >= 0)
    : (() => { const cols: number[] = []; for (const part of p.key) { const i = findColumn(t, part, cols); if (i < 0) return []; cols.push(i); } return cols; })();
  let amount: ResolvedSide['amount'] = [], debit = -1, credit = -1;
  if (named(s.amount)) amount = amountTerms(t, named(s.amount));
  else if (named(s.debit) || named(s.credit)) { debit = named(s.debit) ? columnIndex(t, named(s.debit)) : -1; credit = named(s.credit) ? columnIndex(t, named(s.credit)) : -1; }
  else {
    for (const name of p.amount) {
      if (name.includes(' + ')) { try { amount = amountTerms(t, name.split(' + ').map((n) => t.columns[findColumn(t, [n])] ?? '\u0000').join(' + ')); break; } catch { continue; } }
      const i = findColumn(t, [name], key);
      if (i >= 0) { amount = [{ col: i, sign: 1 }]; break; }
    }
    if (!amount.length) { debit = findColumn(t, p.debit, key); credit = findColumn(t, p.credit, key); }
  }
  if (needAmount && !amount.length && debit < 0 && credit < 0) throw new Error(`Name the amount column of ${label} (or its debit and credit columns). Its columns are: ${t.columns.join(', ')}`);
  const pick = (v: string | undefined, guess: string[]) => (named(v) === '-' ? -1 : named(v) ? columnIndex(t, named(v)) : findColumn(t, guess, [...key, ...amount.map((a) => a.col), debit, credit]));
  return { key, amount, debit, credit, date: pick(s.date, p.date), text: pick(s.text, p.text) };
}

export function describeSide(t: Table, r: ResolvedSide): string {
  const c = (i: number) => t.columns[i];
  const parts: string[] = [];
  if (r.key.length) parts.push(`key ${r.key.map(c).join(' + ')}`);
  if (r.amount.length) parts.push(`amount ${r.amount.map((a, i) => `${i ? (a.sign < 0 ? '- ' : '+ ') : a.sign < 0 ? '-' : ''}${c(a.col)}`).join(' ')}`);
  else parts.push(`amount ${[r.credit >= 0 ? c(r.credit) : '', r.debit >= 0 ? `- ${c(r.debit)}` : ''].filter(Boolean).join(' ')}`);
  if (r.date >= 0) parts.push(`date ${c(r.date)}`);
  if (r.text >= 0) parts.push(`text ${c(r.text)}`);
  return parts.join(', ');
}

// ---- records -------------------------------------------------------------------------------------

export type KeyMode = 'exact' | 'document';
export interface Side {
  n: number;
  /** Amount in cents; NaN for rows skipped (no amount). */
  amt: Float64Array;
  day: Float64Array;
  key: string[];
  /** Trailing number of the last key part, for "same number, different prefix" suggestions. */
  num: string[];
  text: string[];
  decimal: Decimal; dateOrder: DateOrder;
}

function column(t: Table, i: number) { return { [Symbol.iterator]: function* () { if (i < 0) return; for (const r of t.rows) yield r[i]; } }; }

export function readSide(t: Table, r: ResolvedSide, o: { keyMode: KeyMode; decimal?: Decimal | 'auto'; dateOrder?: DateOrder | 'auto' }): Side {
  const amountCols = [...r.amount.map((a) => a.col), r.debit, r.credit].filter((i) => i >= 0);
  const decimal = o.decimal && o.decimal !== 'auto' ? o.decimal : detectDecimal((function* () { for (const c of amountCols) yield* column(t, c); })());
  const dateOrder = o.dateOrder && o.dateOrder !== 'auto' ? o.dateOrder : detectDateOrder(column(t, r.date));
  const n = t.rows.length;
  const amt = new Float64Array(n), day = new Float64Array(n);
  const key: string[] = new Array(n), num: string[] = new Array(n), text: string[] = new Array(n);
  const normKey = (v: string) => (o.keyMode === 'document' ? normaliseDocNumber(v) : v.trim().toUpperCase().replace(/\s+/g, ' '));
  for (let i = 0; i < n; i++) {
    const row = t.rows[i];
    let total = 0, any = false, bad = false;
    const add = (col: number, sign: number) => {
      const v = row[col] ?? '';
      if (!String(v).trim()) return;
      const x = parseAmount(v, decimal);
      if (Number.isNaN(x)) { bad = true; return; }
      any = true; total += sign * x;
    };
    for (const a of r.amount) add(a.col, a.sign);
    if (r.credit >= 0) add(r.credit, 1);
    if (r.debit >= 0) add(r.debit, -1);
    amt[i] = any && !bad ? toCents(total) : NaN;
    day[i] = r.date >= 0 ? parseDay(row[r.date], dateOrder) : NaN;
    const parts = r.key.map((c) => normKey(String(row[c] ?? '')));
    key[i] = parts.every((p) => p) ? parts.join('\u0001') : '';
    num[i] = r.key.length ? trailingNumber(String(row[r.key[r.key.length - 1]] ?? '')) : '';
    text[i] = r.text >= 0 ? tokenSortKey(String(row[r.text] ?? '')).slice(0, 60) : '';
  }
  return { n, amt, day, key, num, text, decimal, dateOrder };
}

/**
 * Rows that share a key added up into one (a settlement with principal, fee and shipping lines for one
 * order; an invoice entered once per tax rate). Each group shows its first row and how many were added.
 */
export function collapseByKey(t: Table, s: Side): { t: Table; s: Side; origin: number[] } {
  const groups: number[][] = [], at = new Map<string, number>();
  for (let i = 0; i < s.n; i++) {
    const k = s.key[i];
    const g = k ? at.get(k) : undefined;
    if (g === undefined) { if (k) at.set(k, groups.length); groups.push([i]); } else groups[g].push(i);
  }
  if (groups.length === s.n) return { t, s, origin: groups.map((g) => g[0]) };
  const n = groups.length, amt = new Float64Array(n), day = new Float64Array(n);
  groups.forEach((g, k) => {
    const vals = g.map((i) => s.amt[i]).filter((v) => !Number.isNaN(v));
    amt[k] = vals.length ? vals.reduce((x, y) => x + y, 0) : NaN;
    day[k] = s.day[g[0]];
  });
  return {
    t: { columns: [...t.columns, 'Rows added up'], rows: groups.map((g) => [...t.rows[g[0]], String(g.length)]) },
    s: { ...s, n, amt, day, key: groups.map((g) => s.key[g[0]]), num: groups.map((g) => s.num[g[0]]), text: groups.map((g) => s.text[g[0]]) },
    origin: groups.map((g) => g[0]),
  };
}

// ---- matching ------------------------------------------------------------------------------------

export type SignMode = 'auto' | 'same' | 'opposite' | 'ignore';
export interface MatchOptions {
  /** Absolute tolerance on amounts, in currency units. */
  tolerance?: number;
  /** Tolerance as a percent of the amount; the larger of the two applies. */
  tolerancePct?: number;
  /** Dates may differ by up to this many days. Negative: dates are not compared. */
  window?: number;
  sign?: SignMode;
  /** Match rows on amount and date when their keys do not settle it (one key empty, or no key columns). */
  amountDate?: boolean;
  /** Find up to this many lines on one side that add up to one line on the other. 0 or 1: off. */
  manyToOne?: number;
  /** Suggest pairs whose keys are this similar (0 to 100); 0: off. */
  fuzzy?: number;
  /** Suggest pairs whose amounts differ by up to this much (currency units); 0: off. */
  suggestTolerance?: number;
  /** Suggestions to accept and to reject: "all", or numbers and ranges such as "1, 4-6". */
  accept?: string; reject?: string;
}

export interface Pair {
  a: number[]; b: number[];
  how: string;
  /** Sum of A minus sum of B, in cents, after lining up the signs. */
  diff: number;
  /** Days between the dates, when both have one. */
  days: number | null;
  score?: number;
}
export interface Suggestion extends Pair { n: number; status: 'pending' | 'accepted' | 'rejected' }
export interface MatchResult {
  matched: Pair[]; differences: Pair[]; suggested: Suggestion[];
  unmatchedA: number[]; unmatchedB: number[]; skippedA: number[]; skippedB: number[];
  /** How B's amounts were lined up with A's. */
  sign: 'same' | 'opposite' | 'ignore';
  notes: string[];
}

const abs = Math.abs;
/** "all", "none", or "1, 3-5": the set of numbers named. */
export function parseNumberList(spec: string | undefined, max: number): Set<number> | 'all' {
  const s = (spec ?? '').trim().toLowerCase();
  if (s === 'all' || s === '*') return 'all';
  const out = new Set<number>();
  for (const part of s.split(/[\s,;]+/).filter(Boolean)) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!m) throw new Error(`"${part}" is not a number or a range such as 4-6.`);
    const from = +m[1], to = m[2] ? +m[2] : from;
    for (let i = from; i <= Math.min(to, max); i++) out.add(i);
  }
  return out;
}

export function matchSides(A: Side, B: Side, o: MatchOptions = {}): MatchResult {
  const notes: string[] = [];
  const tol = Math.max(0, Math.round((o.tolerance ?? 0) * 100));
  const pct = Math.max(0, o.tolerancePct ?? 0) / 100;
  const window = o.window ?? -1;
  const useDates = window >= 0;
  const tolOf = (c: number) => Math.max(tol, Math.round(abs(c) * pct));

  // Line up signs: a deposit is +100 on the statement but may be -100 (or a credit) in the books.
  const a = Float64Array.from(A.amt), b = Float64Array.from(B.amt);
  let sign: MatchResult['sign'] = o.sign === 'opposite' ? 'opposite' : o.sign === 'ignore' ? 'ignore' : 'same';
  if (!o.sign || o.sign === 'auto') {
    const counts = new Map<number, number>();
    for (const v of a) if (!Number.isNaN(v) && v !== 0) counts.set(v, (counts.get(v) ?? 0) + 1);
    let same = 0, flip = 0;
    for (const v of b) { if (Number.isNaN(v) || v === 0) continue; if (counts.has(v)) same++; if (counts.has(-v)) flip++; }
    if (flip > same) sign = 'opposite';
  }
  if (sign === 'opposite') for (let i = 0; i < b.length; i++) b[i] = -b[i];
  if (sign === 'ignore') { for (let i = 0; i < a.length; i++) a[i] = abs(a[i]); for (let i = 0; i < b.length; i++) b[i] = abs(b[i]); }

  const usedA = new Uint8Array(A.n), usedB = new Uint8Array(B.n);
  const skippedA: number[] = [], skippedB: number[] = [];
  for (let i = 0; i < A.n; i++) if (Number.isNaN(a[i])) { usedA[i] = 2; skippedA.push(i); }
  for (let j = 0; j < B.n; j++) if (Number.isNaN(b[j])) { usedB[j] = 2; skippedB.push(j); }
  const dayGap = (i: number, j: number) => (Number.isNaN(A.day[i]) || Number.isNaN(B.day[j]) ? null : abs(A.day[i] - B.day[j]));
  const inWindow = (i: number, j: number, w = window) => { if (w < 0) return true; const g = dayGap(i, j); return g === null || g <= w; };
  const textSim = (i: number, j: number) => (A.text[i] && B.text[j] ? ratio(A.text[i], B.text[j]) : 0);
  const pair = (ai: number[], bj: number[], how: string, score?: number): Pair => {
    const sa = ai.reduce((s, i) => s + a[i], 0), sb = bj.reduce((s, j) => s + b[j], 0);
    const gaps = ai.flatMap((i) => bj.map((j) => dayGap(i, j))).filter((g): g is number => g !== null);
    return { a: ai, b: bj, how, diff: sa - sb, days: gaps.length ? Math.max(...gaps) : null, ...(score !== undefined ? { score } : {}) };
  };
  /** Assign candidate pairs best score first, each row at most once. */
  const greedy = (cands: { i: number; j: number; s: number }[], take: (i: number, j: number) => void) => {
    cands.sort((x, y) => x.s - y.s || x.i - y.i || x.j - y.j);
    for (const c of cands) if (!usedA[c.i] && !usedB[c.j]) { usedA[c.i] = 1; usedB[c.j] = 1; take(c.i, c.j); }
  };
  const matched: Pair[] = [], differences: Pair[] = [];
  const pending: Pair[] = [];

  // 1. Same key: within tolerance is a match; the same key with a different amount is a difference to look at.
  const hasKeys = A.key.some(Boolean) && B.key.some(Boolean);
  if (hasKeys) {
    const byKey = new Map<string, number[]>();
    for (let j = 0; j < B.n; j++) if (!usedB[j] && B.key[j]) { const l = byKey.get(B.key[j]); if (l) l.push(j); else byKey.set(B.key[j], [j]); }
    const exact: { i: number; j: number; s: number }[] = [], near: { i: number; j: number; s: number }[] = [];
    for (let i = 0; i < A.n; i++) {
      if (usedA[i] || !A.key[i]) continue;
      for (const j of byKey.get(A.key[i]) ?? []) {
        const d = abs(a[i] - b[j]), g = dayGap(i, j) ?? 0;
        if (d <= tolOf(a[i]) && inWindow(i, j)) exact.push({ i, j, s: d * 1e5 + g });
        else near.push({ i, j, s: d * 1e5 + g });
      }
    }
    greedy(exact, (i, j) => matched.push(pair([i], [j], a[i] === b[j] ? 'Key and amount' : 'Key, amount within tolerance')));
    greedy(near, (i, j) => differences.push(pair([i], [j], inWindow(i, j) ? 'Same key, amount differs' : 'Same key, amount or date differs')));
  }
  const keysClash = (i: number, j: number) => !!(A.key[i] && B.key[j] && A.key[i] !== B.key[j]);

  // Unused rows of B by amount, each amount's rows by date: candidates for a row of A in a few binary searches.
  const amountIndex = () => {
    const ids: number[] = [];
    for (let j = 0; j < B.n; j++) if (!usedB[j]) ids.push(j);
    ids.sort((x, y) => b[x] - b[y] || (B.day[x] || 0) - (B.day[y] || 0) || x - y);
    const amts: number[] = [], starts: number[] = [];
    ids.forEach((j, k) => { if (!amts.length || amts[amts.length - 1] !== b[j]) { amts.push(b[j]); starts.push(k); } });
    starts.push(ids.length);
    return { ids, amts, starts };
  };
  const lowerBound = (arr: ArrayLike<number>, v: number, lo = 0, hi = arr.length) => { while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < v) lo = m + 1; else hi = m; } return lo; };
  /** Pairs (i, j) with amounts within `t(amount)` cents and dates within `w` days, at most `per` for each row of A, nearest first. */
  const candidates = (t: (amount: number) => number, w: number, per: number, score: (i: number, j: number, d: number, g: number) => number) => {
    const { ids, amts, starts } = amountIndex();
    const out: { i: number; j: number; s: number }[] = [];
    const dayOf = (k: number) => B.day[ids[k]];
    for (let i = 0; i < A.n; i++) {
      if (usedA[i]) continue;
      const lo = a[i] - t(a[i]), hi = a[i] + t(a[i]);
      const local: { j: number; s: number }[] = [];
      for (let k = lowerBound(amts, lo), seen = 0; k < amts.length && amts[k] <= hi && seen < 200; k++, seen++) {
        const s0 = starts[k], s1 = starts[k + 1];
        const d = abs(a[i] - amts[k]);
        const di = A.day[i];
        let from = s0, to = s1;
        if (w >= 0 && !Number.isNaN(di)) {
          // Rows without a date sort first in a block; dated rows are in date order.
          let firstDated = s0; while (firstDated < s1 && Number.isNaN(dayOf(firstDated))) firstDated++;
          let l = firstDated, h = s1;
          while (l < h) { const m = (l + h) >> 1; if (dayOf(m) < di - w) l = m + 1; else h = m; }
          from = l; to = l; while (to < s1 && dayOf(to) <= di + w) to++;
          for (let k2 = s0; k2 < firstDated && local.length < per * 4; k2++) if (!keysClash(i, ids[k2])) local.push({ j: ids[k2], s: score(i, ids[k2], d, 0) });
        }
        for (let k2 = from; k2 < to && k2 - from < 400; k2++) {
          const j = ids[k2];
          if (keysClash(i, j)) continue;
          const g = dayGap(i, j);
          if (w >= 0 && g !== null && g > w) continue;
          local.push({ j, s: score(i, j, d, g ?? 0) });
        }
      }
      local.sort((x, y) => x.s - y.s);
      for (const c of local.slice(0, per)) out.push({ i, j: c.j, s: c.s });
    }
    return out;
  };

  // 2. Amount and date, for rows the keys did not settle.
  if (o.amountDate || !hasKeys) {
    const cands = candidates(tolOf, window, 10, (i, j, d, g) => d * 1e7 + (100 - textSim(i, j)) * 1e4 + g);
    greedy(cands, (i, j) => matched.push(pair([i], [j], a[i] === b[j] ? (useDates ? 'Amount and date' : 'Amount') : (useDates ? 'Amount within tolerance and date' : 'Amount within tolerance'))));
  }

  // 3. Several lines that add up to one (a deposit of three cheques, one payment for two invoices), offered for review.
  const groupMax = Math.min(8, Math.floor(o.manyToOne ?? 0));
  if (groupMax >= 2) {
    let budget = 4_000_000;
    const search = (oneIsA: boolean) => {
      const oneAmt = oneIsA ? a : b, manyAmt = oneIsA ? b : a, oneUsed = oneIsA ? usedA : usedB, manyUsed = oneIsA ? usedB : usedA;
      const oneSide = oneIsA ? A : B, manySide = oneIsA ? B : A;
      const byDay: number[] = [];
      for (let j = 0; j < manySide.n; j++) if (!manyUsed[j] && !Number.isNaN(manySide.day[j])) byDay.push(j);
      byDay.sort((x, y) => manySide.day[x] - manySide.day[y]);
      const days = byDay.map((j) => manySide.day[j]);
      const sizeIds: number[] = [];
      for (let j = 0; j < manySide.n; j++) if (!manyUsed[j]) sizeIds.push(j);
      sizeIds.sort((x, y) => abs(manyAmt[x]) - abs(manyAmt[y]));
      const bySize = sizeIds.map((j) => abs(manyAmt[j]));
      const byKey = new Map<string, number[]>();
      for (let j = 0; j < manySide.n; j++) if (!manyUsed[j] && manySide.key[j]) { const l = byKey.get(manySide.key[j]); if (l) l.push(j); else byKey.set(manySide.key[j], [j]); }
      const order: number[] = [];
      for (let i = 0; i < oneSide.n; i++) if (!oneUsed[i] && oneAmt[i] !== 0) order.push(i);
      order.sort((x, y) => abs(oneAmt[y]) - abs(oneAmt[x]));
      for (const i of order) {
        if (budget <= 0) break;
        const target = oneAmt[i], t = tolOf(target), positive = target > 0;
        let pool: number[] = [];
        if (oneSide.key[i] && byKey.has(oneSide.key[i])) pool = byKey.get(oneSide.key[i])!.filter((j) => !manyUsed[j]);
        else if (useDates && !Number.isNaN(oneSide.day[i])) {
          const lo = lowerBound(days, oneSide.day[i] - window);
          for (let k = lo; k < days.length && days[k] <= oneSide.day[i] + window && k - lo < 400; k++) {
            const j = byDay[k];
            if (manyUsed[j] || (oneSide.key[i] && manySide.key[j] && oneSide.key[i] !== manySide.key[j])) continue;
            pool.push(j);
          }
          pool.sort((x, y) => abs(manySide.day[x] - oneSide.day[i]) - abs(manySide.day[y] - oneSide.day[i]));
        } else if (!useDates) {
          // No dates to narrow the search: the largest amounts that still fit under the target.
          for (let k = lowerBound(bySize, abs(target) + t + 0.5) - 1; k >= 0 && pool.length < 60; k--) {
            const j = sizeIds[k];
            if (!manyUsed[j] && !(oneSide.key[i] && manySide.key[j] && oneSide.key[i] !== manySide.key[j])) pool.push(j);
          }
        }
        pool = pool.filter((j) => manyAmt[j] !== 0 && (manyAmt[j] > 0) === positive && abs(manyAmt[j]) <= abs(target) + t).slice(0, 24);
        if (pool.length < 2) continue;
        pool.sort((x, y) => abs(manyAmt[y]) - abs(manyAmt[x]));
        const vals = pool.map((j) => abs(manyAmt[j]));
        const rest = new Float64Array(vals.length + 1);
        for (let k = vals.length - 1; k >= 0; k--) rest[k] = rest[k + 1] + vals[k];
        const goal = abs(target);
        const pick: number[] = [];
        let found: number[] | null = null;
        const dfs = (start: number, sum: number): boolean => {
          if (--budget <= 0) return false;
          if (pick.length >= 2 && abs(sum - goal) <= t) { found = pick.slice(); return true; }
          if (pick.length >= groupMax) return false;
          for (let k = start; k < vals.length; k++) {
            if (sum + vals[k] > goal + t) continue;
            if (sum + rest[k] < goal - t) return false;
            pick.push(k);
            if (dfs(k + 1, sum + vals[k])) return true;
            pick.pop();
          }
          return false;
        };
        dfs(0, 0);
        if (!found) continue;
        const many = (found as number[]).map((k) => pool[k]).sort((x, y) => x - y);
        oneUsed[i] = 1; for (const j of many) manyUsed[j] = 1;
        const label = `${many.length} lines of ${oneIsA ? 'B' : 'A'} add up to 1 of ${oneIsA ? 'A' : 'B'}`;
        pending.push(oneIsA ? pair([i], many, label) : pair(many, [i], label));
      }
    };
    search(true);
    search(false);
    if (budget <= 0) notes.push('The search for lines that add up to one stopped early on this large file. Narrow the date window, or lower the number of lines, to search further.');
  }

  // 4. Suggestions: similar keys ("INV-0042" / "42", a typo), and amounts that differ a little (bank fees, FX).
  const fuzzy = o.fuzzy ?? 0;
  const near = Math.max(tol, Math.round((o.suggestTolerance ?? 0) * 100));
  if (hasKeys && fuzzy > 0) {
    const free: number[] = [];
    for (let j = 0; j < B.n; j++) if (!usedB[j] && B.key[j]) free.push(j);
    const keyText = (k: string) => k.replace(/\u0001/g, ' ').toLowerCase();
    const index = new FuzzyIndex(free.map((j) => keyText(B.key[j])));
    const byNum = new Map<string, number[]>();
    for (const j of free) if (B.num[j]) { const l = byNum.get(B.num[j]); if (l) l.push(j); else byNum.set(B.num[j], [j]); }
    const cands: { i: number; j: number; s: number; score: number; why: string }[] = [];
    for (let i = 0; i < A.n; i++) {
      if (usedA[i] || !A.key[i]) continue;
      const q = keyText(A.key[i]);
      const seen = new Set<number>();
      const consider = (j: number, score: number, why: string) => {
        if (seen.has(j) || usedB[j]) return;
        seen.add(j);
        const d = abs(a[i] - b[j]);
        if (o.suggestTolerance !== undefined && d > Math.max(near, tolOf(a[i]))) return;
        cands.push({ i, j, s: (100 - score) * 1e9 + d, score, why });
      };
      for (const k of index.candidates(q, 6)) { const s = ratio(q, index.keys[k], fuzzy); if (s >= fuzzy) consider(free[k], s, `Similar key (${s})`); }
      if (A.num[i]) for (const j of byNum.get(A.num[i]) ?? []) {
        // Same document number with a different prefix or year; for composite keys the other parts must agree.
        const pa = A.key[i].split('\u0001'), pb = B.key[j].split('\u0001');
        if (pa.slice(0, -1).join() === pb.slice(0, -1).join()) consider(j, ratio(q, keyText(B.key[j])), `Same number ${A.num[i]}, different prefix`);
      }
    }
    cands.sort((x, y) => x.s - y.s);
    for (const c of cands) if (!usedA[c.i] && !usedB[c.j]) { usedA[c.i] = 1; usedB[c.j] = 1; pending.push(pair([c.i], [c.j], c.why, c.score)); }
  }
  if (near > 0) {
    const w = useDates ? Math.max(window * 2, window + 3) : -1;
    const cands = candidates(() => near, w, 5, (i, j, d, g) => d * 1e7 + (100 - textSim(i, j)) * 1e4 + g);
    greedy(cands, (i, j) => pending.push(pair([i], [j], 'Amount differs a little')));
  }

  // Review: numbered suggestions, accepted ones become matches, rejected ones go back to unmatched.
  const accept = parseNumberList(o.accept, pending.length), reject = parseNumberList(o.reject, pending.length);
  const suggested: Suggestion[] = pending.map((p, k) => {
    const n = k + 1;
    const status = reject === 'all' || reject.has(n) ? 'rejected' : accept === 'all' || accept.has(n) ? 'accepted' : 'pending';
    return { ...p, n, status };
  });
  for (const s of suggested) {
    if (s.status === 'accepted') matched.push({ ...s, how: `${s.how} (suggestion ${s.n}, accepted)` });
    if (s.status === 'rejected') { for (const i of s.a) usedA[i] = 0; for (const j of s.b) usedB[j] = 0; }
  }
  const unmatchedA: number[] = [], unmatchedB: number[] = [];
  for (let i = 0; i < A.n; i++) if (!usedA[i]) unmatchedA.push(i);
  for (let j = 0; j < B.n; j++) if (!usedB[j]) unmatchedB.push(j);
  matched.sort((x, y) => x.a[0] - y.a[0]);
  differences.sort((x, y) => x.a[0] - y.a[0]);
  return { matched, differences, suggested, unmatchedA, unmatchedB, skippedA, skippedB, sign, notes };
}

// ---- the whole job, with tables to show and export --------------------------------------------------

export interface ReconcileJob {
  a: Table; b: Table;
  preset: PresetId;
  sideA: SideSpec; sideB: SideSpec;
  keyMode: KeyMode;
  decimal?: Decimal | 'auto'; dateOrder?: DateOrder | 'auto';
  match: MatchOptions;
  /** Add up rows that share a key before matching. */
  sumByKey?: boolean;
  /** Opening balances, for the bank reconciliation summary (text as typed; empty when not given). */
  openingA?: string; openingB?: string;
}
export interface Sheet { name: string; columns: string[]; rows: string[][] }
export interface ReconcileOutput {
  labels: [string, string];
  summary: { label: string; value: string; hint?: string }[];
  sheets: { matched: Sheet; differences: Sheet; suggested: Sheet; unmatchedA: Sheet; unmatchedB: Sheet; skipped: Sheet };
  counts: { matched: number; differences: number; suggested: number; pending: number; unmatchedA: number; unmatchedB: number; skipped: number };
}

const uniqueNames = (cols: string[], prefix: string) => cols.map((c) => `${prefix}: ${c}`);

export function reconcile(job: ReconcileJob): ReconcileOutput {
  const p = PRESETS[job.preset] ?? PRESETS.generic;
  const [la, lb] = p.labels;
  const ra = resolveSide(job.a, job.sideA, p, la), rb = resolveSide(job.b, job.sideB, p, lb);
  if (ra.key.length !== rb.key.length && ra.key.length && rb.key.length) throw new Error(`${la} has ${ra.key.length} key columns and ${lb} ${rb.key.length}. Name the same number in each.`);
  let A = readSide(job.a, ra, { keyMode: job.keyMode, decimal: job.decimal, dateOrder: job.dateOrder });
  let B = readSide(job.b, rb, { keyMode: job.keyMode, decimal: job.decimal, dateOrder: job.dateOrder });
  if (!ra.key.length || !rb.key.length) { A.key.fill(''); B.key.fill(''); }
  let ta = job.a, tb = job.b, originA = [...Array(A.n).keys()], originB = [...Array(B.n).keys()];
  if (job.sumByKey && ra.key.length && rb.key.length) {
    ({ t: ta, s: A, origin: originA } = collapseByKey(ta, A));
    ({ t: tb, s: B, origin: originB } = collapseByKey(tb, B));
  }
  const r = matchSides(A, B, job.match);
  const flip = r.sign === 'opposite' ? -1 : 1;
  const amtA = (i: number) => (r.sign === 'ignore' ? abs(A.amt[i]) : A.amt[i]);
  const amtB = (j: number) => (r.sign === 'ignore' ? abs(B.amt[j]) : flip * B.amt[j]);
  const colsA = uniqueNames(ta.columns, la), colsB = uniqueNames(tb.columns, lb);
  const blankA = ta.columns.map(() => ''), blankB = tb.columns.map(() => '');
  const lines = (prefix: string[], ai: number[], bj: number[]) => Array.from({ length: Math.max(ai.length, bj.length) }, (_, k) => [
    ...(k === 0 ? prefix : prefix.map(() => '')),
    ai[k] !== undefined ? money(amtA(ai[k])) : '', ai[k] !== undefined ? isoDay(A.day[ai[k]]) : '',
    bj[k] !== undefined ? money(amtB(bj[k])) : '', bj[k] !== undefined ? isoDay(B.day[bj[k]]) : '',
    ...(ai[k] !== undefined ? ta.rows[ai[k]] : blankA), ...(bj[k] !== undefined ? tb.rows[bj[k]] : blankB),
  ]);
  const mid = [`${la} amount`, `${la} date`, `${lb} amount`, `${lb} date`];
  const pairSheet = (name: string, pairs: Pair[], head: string[], pre: (p: Pair, k: number) => string[]): Sheet =>
    ({ name, columns: [...head, ...mid, ...colsA, ...colsB], rows: pairs.flatMap((x, k) => lines(pre(x, k), x.a, x.b)) });
  const days = (x: Pair) => (x.days === null ? '' : String(x.days));
  const matchedSheet = pairSheet('Matched', r.matched, ['#', 'How', 'Difference', 'Days apart'], (x, k) => [String(k + 1), x.how, money(x.diff), days(x)]);
  const diffSheet = pairSheet('Differences', r.differences, ['#', 'How', 'Difference', 'Days apart'], (x, k) => [String(k + 1), x.how, money(x.diff), days(x)]);
  const suggestedSheet = pairSheet('Suggested', r.suggested, ['Suggestion', 'Status', 'Why', 'Score', 'Difference', 'Days apart'], (x) => {
    const s = x as Suggestion; return [String(s.n), s.status, s.how, s.score === undefined ? '' : String(s.score), money(s.diff), days(s)];
  });
  // Row numbers as in the file: the header is line 1, after any skipped lines.
  const oneSide = (name: string, ids: number[], t: Table, amt: (i: number) => number, day: Float64Array, origin: number[], skip = 0): Sheet =>
    ({ name, columns: ['Row', 'Amount', 'Date', ...t.columns], rows: ids.map((i) => [String(origin[i] + 2 + skip), Number.isNaN(amt(i)) ? '' : money(amt(i)), isoDay(day[i]), ...t.rows[i]]) });
  const unA = oneSide(`Only in ${la}`, r.unmatchedA, ta, amtA, A.day, originA, job.sideA.skip);
  const unB = oneSide(`Only in ${lb}`, r.unmatchedB, tb, amtB, B.day, originB, job.sideB.skip);
  const skipped: Sheet = { name: 'Skipped', columns: ['File', 'Row', 'Why', 'Values'], rows: [
    ...r.skippedA.map((i) => [la, String(originA[i] + 2 + (job.sideA.skip ?? 0)), 'No amount, or an amount that could not be read', ta.rows[i].join(' | ')]),
    ...r.skippedB.map((j) => [lb, String(originB[j] + 2 + (job.sideB.skip ?? 0)), 'No amount, or an amount that could not be read', tb.rows[j].join(' | ')]),
  ] };

  const sum = (ids: number[], f: (i: number) => number) => ids.reduce((s, i) => s + f(i), 0);
  const allA = sum([...Array(A.n).keys()].filter((i) => !Number.isNaN(A.amt[i])), amtA);
  const allB = sum([...Array(B.n).keys()].filter((j) => !Number.isNaN(B.amt[j])), amtB);
  const onlyA = sum(r.unmatchedA, amtA), onlyB = sum(r.unmatchedB, amtB);
  const pendingList = r.suggested.filter((s) => s.status === 'pending');
  const pendingA = sum(pendingList.flatMap((s) => s.a), amtA), pendingB = sum(pendingList.flatMap((s) => s.b), amtB);
  const diffs = r.differences.reduce((s, x) => s + x.diff, 0) + r.matched.reduce((s, x) => s + x.diff, 0);
  const summary: ReconcileOutput['summary'] = [
    { label: 'Matched', value: `${r.matched.length}`, hint: `${r.matched.reduce((s, x) => s + x.a.length, 0)} rows of ${la}, ${r.matched.reduce((s, x) => s + x.b.length, 0)} of ${lb}` },
    { label: `Only in ${la}`, value: `${r.unmatchedA.length}`, hint: `total ${money(onlyA)}` },
    { label: `Only in ${lb}`, value: `${r.unmatchedB.length}`, hint: `total ${money(onlyB)}` },
    { label: 'Differences (same key, different amount)', value: `${r.differences.length}`, hint: r.differences.length ? `net ${money(r.differences.reduce((s, x) => s + x.diff, 0))}` : undefined },
    { label: 'Suggested pairs to review', value: `${pendingList.length}`, hint: `${r.suggested.filter((s) => s.status === 'accepted').length} accepted, ${r.suggested.filter((s) => s.status === 'rejected').length} rejected` },
    { label: `Total of ${la}`, value: money(allA), hint: `${A.n - r.skippedA.length} rows with an amount` },
    { label: `Total of ${lb}`, value: money(allB), hint: `${B.n - r.skippedB.length} rows with an amount${r.sign === 'opposite' ? ', signs reversed to match' : r.sign === 'ignore' ? ', signs ignored' : ''}` },
    { label: 'Difference between the totals', value: money(allA - allB) },
  ];
  const openA = parseAmount(job.openingA ?? '', A.decimal), openB = parseAmount(job.openingB ?? '', B.decimal);
  if (job.preset === 'bank' || !Number.isNaN(openA) || !Number.isNaN(openB)) {
    const oa = Number.isNaN(openA) ? 0 : toCents(openA), ob = Number.isNaN(openB) ? 0 : flip * toCents(openB);
    const closeA = oa + allA, closeB = ob + allB;
    // Adjusted balances: each side plus the items only the other side has recorded so far.
    const adjA = closeA + onlyB + pendingB, adjB = closeB + onlyA + pendingA;
    summary.push(
      { label: `${la} closing balance`, value: money(closeA), hint: Number.isNaN(openA) ? 'from an opening balance of 0: enter it to get the real closing balance' : `opening ${money(oa)} + movements` },
      { label: `${lb} closing balance`, value: money(closeB), hint: Number.isNaN(openB) ? 'from an opening balance of 0' : `opening ${money(ob)} + movements` },
      { label: `Adjusted ${la} balance`, value: money(adjA), hint: `plus items only in ${lb} (outstanding cheques, deposits in transit)` },
      { label: `Adjusted ${lb} balance`, value: money(adjB), hint: `plus items only in ${la} (fees, interest, direct debits to record)` },
      { label: 'Difference after reconciling items', value: money(adjA - adjB), hint: `amount differences on matched pairs ${money(diffs)}, difference of the opening balances ${money(oa - ob)}` },
    );
  }
  summary.push({ label: 'Columns used', value: `${la}: ${describeSide(job.a, ra)}`, hint: `${lb}: ${describeSide(job.b, rb)}` });
  summary.push({ label: 'Read as', value: `${la}: decimal ${A.decimal}, dates ${A.dateOrder}`, hint: `${lb}: decimal ${B.decimal}, dates ${B.dateOrder}` });
  for (const n of r.notes) summary.push({ label: 'Note', value: n });
  return {
    labels: [la, lb], summary,
    sheets: { matched: matchedSheet, differences: diffSheet, suggested: suggestedSheet, unmatchedA: unA, unmatchedB: unB, skipped },
    counts: { matched: r.matched.length, differences: r.differences.length, suggested: r.suggested.length, pending: pendingList.length, unmatchedA: r.unmatchedA.length, unmatchedB: r.unmatchedB.length, skipped: r.skippedA.length + r.skippedB.length },
  };
}
