import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactECharts from 'echarts-for-react';
import { toast } from 'sonner';
import { Badge, Button, Empty, Field, Handle, Icon, IconButton, Note, PaneHead, Panel, PanelGroup, Segmented, Select, Switch, TextInput, cn, copyText, download, downloadText, useAppTheme } from '@/kit';
import { usePersist } from '@/json/ui';
import { PER_YEAR, SCHEDULE_COLUMNS, amortise, byYear, hasExtras, scheduleCells, solve } from '@/misc/loan';
import { api } from '~/platform/api';
import { htmlToPdf, notoSansCovers, useNotoSans } from '~/tools/_shared/pdf-export';

const FREQS = [
  { value: 'weekly', label: 'Weekly' }, { value: 'fortnightly', label: 'Fortnightly' }, { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' }, { value: 'semiannually', label: 'Every 6 months' }, { value: 'annually', label: 'Yearly' },
];
const COMPOUNDS = [
  { value: 'same', label: 'Same as payments' }, { value: 'daily', label: 'Daily' }, { value: 'monthly', label: 'Monthly' }, { value: 'quarterly', label: 'Quarterly' },
  { value: 'semiannually', label: 'Semi-annually (Canada)' }, { value: 'annually', label: 'Annually' }, { value: 'continuous', label: 'Continuous' },
];
const CURRENCIES = ['USD', 'EUR', 'GBP', 'INR', 'AUD', 'CAD', 'NZD', 'SGD', 'JPY', 'CNY', 'CHF', 'SEK', 'NOK', 'DKK', 'ZAR', 'BRL', 'MXN', 'AED', 'SAR', 'KRW', 'HKD', 'PLN', 'TRY', 'IDR', 'PHP', 'THB', 'MYR', 'NGN', 'KES', 'EGP']
  .map((c) => ({ value: c, label: c }));
const SOLVE = [{ value: 'payment', label: 'Payment' }, { value: 'principal', label: 'Loan amount' }, { value: 'rate', label: 'Rate' }, { value: 'term', label: 'Term' }];
const TERM_UNITS = [{ value: 'years', label: 'Years' }, { value: 'months', label: 'Months' }, { value: 'payments', label: 'Payments' }];
const today = () => new Date().toISOString().slice(0, 10);
const num = (v) => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };

const DEFAULT_FORM = {
  amount: '300000', rate: '6', term: '30', termUnit: 'years', frequency: 'monthly', compounding: 'same', method: 'reducing', interestOnly: '', balloon: '',
  extra: '', extraFrom: '', oneOffs: [], afterExtra: 'shorter', upfrontFee: '', financeFee: false, periodFee: '', startDate: '', rateChanges: [], solveFor: 'payment', target: '',
};
/** State saved by v1 of this tool. */
function fromV1(d) {
  if (!d || d.scenarios || d.loanAmount === undefined) return null;
  return { ...DEFAULT_FORM, amount: String(d.loanAmount ?? 100000), rate: String(d.interestRate ?? 5.5), term: String(d.loanTerm ?? 12), termUnit: d.termUnit === 'years' ? 'years' : 'months',
    frequency: ['weekly', 'monthly', 'quarterly'].includes(d.paymentFrequency) ? d.paymentFrequency : d.paymentFrequency === 'biweekly' ? 'fortnightly' : d.paymentFrequency === 'yearly' ? 'annually' : 'monthly', startDate: d.startDate ?? '' };
}

export function toInput(f, decimals) {
  const ppy = PER_YEAR[f.frequency];
  const t = num(f.term);
  const periods = f.termUnit === 'years' ? Math.round(t * ppy) : f.termUnit === 'months' ? Math.round((t / 12) * ppy) : Math.round(t);
  return {
    principal: num(f.amount), annualRate: num(f.rate), periods, frequency: f.frequency, compounding: f.compounding, method: f.method,
    interestOnly: Math.round(num(f.interestOnly)), balloon: num(f.balloon), extra: num(f.extra), extraFrom: Math.max(1, Math.round(num(f.extraFrom)) || 1),
    oneOffs: (f.oneOffs ?? []).map((o) => ({ period: Math.round(num(o.period)), amount: num(o.amount) })), afterExtra: f.afterExtra,
    upfrontFee: num(f.upfrontFee), financeFee: !!f.financeFee, periodFee: num(f.periodFee), startDate: f.startDate || today(),
    rateChanges: (f.rateChanges ?? []).filter((c) => String(c.rate ?? '') !== '').map((c) => ({ period: Math.round(num(c.period)), annualRate: num(c.rate) })), decimals,
  };
}

function compute(f, decimals) {
  try {
    const input = toInput(f, decimals);
    const solveFor = f.solveFor ?? 'payment';
    if (solveFor !== 'payment') {
      // give the value being solved a harmless placeholder so validation looks at the others
      if (solveFor === 'principal') input.principal = Math.max(input.principal, input.balloon + 1, 1);
      if (solveFor === 'term') input.periods = Math.max(input.periods, input.interestOnly + 1, 1);
    }
    const solved = solve(input, solveFor, num(f.target));
    return { ...amortise(solved), input: solved, error: null };
  } catch (e) { return { rows: [], summary: null, input: null, error: String(e.message ?? e) }; }
}

function termText(periods, frequency) {
  const ppy = PER_YEAR[frequency]; const years = Math.floor(periods / ppy); const rest = periods - years * ppy;
  const unit = { weekly: 'week', fortnightly: 'fortnight', monthly: 'month', quarterly: 'quarter', semiannually: 'half-year', annually: 'year' }[frequency];
  if (frequency === 'annually') return `${periods} ${periods === 1 ? 'year' : 'years'}`;
  return [years ? `${years} ${years === 1 ? 'year' : 'years'}` : '', rest ? `${rest} ${rest === 1 ? unit : `${unit}s`}` : ''].filter(Boolean).join(' ') || '0';
}

/* ------------------------------------------------------------------------------------------ */

const ROW_H = 26;
function VTable({ columns, rows, align }) {
  const box = useRef(null);
  const [top, setTop] = useState(0);
  const [h, setH] = useState(500);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const m = () => setH(el.clientHeight || 500); m();
    const ro = new ResizeObserver(m); ro.observe(el); return () => ro.disconnect();
  }, []);
  const start = Math.max(0, Math.floor(top / ROW_H) - 8); const end = Math.min(rows.length, Math.ceil((top + h) / ROW_H) + 8);
  const grid = { gridTemplateColumns: columns.map((_, i) => (i === 0 ? '56px' : i === 1 && align?.[1] === 'left' ? '104px' : 'minmax(84px, 1fr)')).join(' ') };
  return (
    <div ref={box} className="scroll-thin h-full overflow-auto text-xs" onScroll={(e) => setTop(e.currentTarget.scrollTop)}>
      <div className="sticky top-0 z-10 grid min-w-max border-b border-line bg-raised" style={grid}>
        {columns.map((c, i) => <div key={c} className={cn('px-2 py-1.5 text-2xs font-medium text-fg-muted', align?.[i] === 'left' ? 'text-left' : 'text-right')}>{c}</div>)}
      </div>
      <div style={{ height: rows.length * ROW_H, position: 'relative' }} className="min-w-max">
        {rows.slice(start, end).map((r, i) => (
          <div key={start + i} className={cn('absolute left-0 right-0 grid border-b border-line font-mono tabular-nums hover:bg-hover', r.mark && 'bg-accent/5')} style={{ ...grid, top: (start + i) * ROW_H, height: ROW_H }}>
            {r.cells.map((c, j) => <div key={j} className={cn('truncate px-2 leading-[25px]', align?.[j] === 'left' ? 'text-left text-fg-muted' : 'text-right', j === r.cells.length - 1 ? 'text-fg' : 'text-fg-muted')}>{c}</div>)}
          </div>
        ))}
      </div>
    </div>
  );
}

function Stat({ label, value, sub, hero, tone }) {
  return (
    <div className={cn('min-w-0 rounded-lg border border-line bg-panel px-3 py-2', hero && 'border-accent/30 bg-accent/5')}>
      <div className="eyebrow truncate">{label}</div>
      <div className={cn('truncate font-mono tabular-nums', hero ? 'text-xl font-semibold text-fg' : 'text-[15px] font-medium text-fg', tone === 'ok' && 'text-ok')} title={String(value)}>{value}</div>
      {sub && <div className="truncate text-2xs text-fg-subtle" title={typeof sub === 'string' ? sub : undefined}>{sub}</div>}
    </div>
  );
}

function ListEditor({ label, hint, items, onChange, a, b, add }) {
  return (
    <div>
      <div className="mb-1 text-2xs font-medium text-fg-muted">{label}</div>
      <div className="space-y-1.5">
        {items.map((it, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <TextInput type="number" min={1} value={it[a.key] ?? ''} onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, [a.key]: e.target.value } : x)))} placeholder={a.ph} className="w-[104px] shrink-0" aria-label={a.ph} />
            <TextInput inputMode="decimal" value={it[b.key] ?? ''} onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, [b.key]: e.target.value } : x)))} placeholder={b.ph} aria-label={b.ph} />
            <IconButton label="Remove" icon="X" onClick={() => onChange(items.filter((_, j) => j !== i))} />
          </div>
        ))}
        <Button variant="ghost" onClick={() => onChange([...items, { [a.key]: '', [b.key]: '' }])}><Icon name="Plus" size={13} />{add}</Button>
      </div>
      {hint && <div className="mt-1 text-2xs text-fg-subtle">{hint}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */

/**
 * Repayment Calculator: loan payment and full amortisation schedule with payment frequency
 * and compounding, interest-only periods, balloon, extra repayments, fees, rate changes,
 * APR, solving for any one value, and a second scenario to compare with.
 */
function RepaymentCalculator({ tab, setTabs }) {
  const { dark } = useAppTheme();
  const persist = usePersist(tab, setTabs);
  const [scenarios, setScenarios] = useState(() => (Array.isArray(tab.data?.scenarios) && tab.data.scenarios.length ? tab.data.scenarios.map((s) => ({ ...DEFAULT_FORM, ...s })) : [fromV1(tab.data) ?? { ...DEFAULT_FORM, startDate: today() }]));
  const [active, setActive] = useState(0);
  const [currency, setCurrency] = useState(tab.data?.currency ?? 'USD');
  const [view, setView] = useState(tab.data?.view ?? 'schedule');
  const [advanced, setAdvanced] = useState(tab.data?.advanced ?? false);
  const [busy, setBusy] = useState('');
  const f = scenarios[Math.min(active, scenarios.length - 1)];
  const up = (p) => setScenarios((list) => list.map((s, i) => (i === Math.min(active, list.length - 1) ? { ...s, ...p } : s)));

  useEffect(() => { persist({ scenarios, currency, view, advanced }); }, [scenarios, currency, view, advanced, persist]);

  const locale = typeof navigator !== 'undefined' ? navigator.language : 'en-US';
  const money = useMemo(() => { try { return new Intl.NumberFormat(locale, { style: 'currency', currency }); } catch { return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }); } }, [locale, currency]);
  const decimals = money.resolvedOptions().maximumFractionDigits ?? 2;
  const plain = useMemo(() => new Intl.NumberFormat(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }), [locale, decimals]);
  const fmt = (v) => money.format(v);
  const dateFmt = useMemo(() => new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }), [locale]);
  const fmtDate = (iso) => { try { return dateFmt.format(new Date(`${iso}T00:00:00Z`)); } catch { return iso; } };

  const results = useMemo(() => scenarios.map((s) => compute(s, decimals)), [scenarios, decimals]);
  const res = results[Math.min(active, results.length - 1)];
  const other = scenarios.length > 1 ? results[active === 0 ? 1 : 0] : null;
  const s = res.summary;
  const years = useMemo(() => byYear(res.rows, decimals), [res.rows, decimals]);
  const flat = f.method === 'flat';

  const scheduleRows = useMemo(() => res.rows.map((r) => ({
    mark: r.extra > 0 || r.balloon > 0,
    cells: [r.n, fmtDate(r.date), `${r.rate}%`, plain.format(r.payment), plain.format(r.interest), plain.format(r.principal), r.extra ? plain.format(r.extra) : '', r.fee ? plain.format(r.fee) : '', r.balloon ? plain.format(r.balloon) : '', plain.format(r.total), plain.format(r.balance)],
  })), [res.rows, plain, dateFmt]); // eslint-disable-line react-hooks/exhaustive-deps
  const yearRows = useMemo(() => years.map((y) => ({ cells: [y.year, y.payments, plain.format(y.interest), plain.format(y.principal), y.fees ? plain.format(y.fees) : '', plain.format(y.total), plain.format(y.balance)] })), [years, plain]);

  /* ----- chart ----- */
  const chart = useMemo(() => {
    if (!res.rows.length) return null;
    const css = typeof window !== 'undefined' ? getComputedStyle(document.documentElement) : null;
    const v = (name, fallback) => { const t = css?.getPropertyValue(name).trim(); return t ? `rgb(${t.replace(/ /g, ', ')})` : fallback; };
    const fg = v('--fg-muted', '#888'); const line = v('--line', '#333'); const accent = v('--accent', '#22d3ee'); const warn = v('--warn', '#f59e0b'); const info = v('--info', '#60a5fa');
    const otherYears = other?.rows?.length ? byYear(other.rows, decimals) : null;
    const labels = [...new Set([...years.map((y) => y.year), ...(otherYears ?? []).map((y) => y.year)])].sort();
    const pickY = (list, key) => labels.map((l) => { const y = list.find((x) => x.year === l); return y ? y[key] : null; });
    const short = (n) => new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
    return {
      backgroundColor: 'transparent', textStyle: { fontFamily: 'Inter Variable, Inter, sans-serif', color: fg }, animationDuration: 250,
      grid: { left: 56, right: 56, top: 36, bottom: 28 },
      legend: { top: 4, textStyle: { color: fg, fontSize: 11 }, itemWidth: 12, itemHeight: 8 },
      tooltip: { trigger: 'axis', backgroundColor: v('--raised', '#222'), borderColor: line, textStyle: { color: v('--fg', '#eee'), fontSize: 12 }, valueFormatter: (x) => (x == null ? '-' : fmt(x)) },
      xAxis: { type: 'category', data: labels, axisLine: { lineStyle: { color: line } }, axisLabel: { color: fg, fontSize: 11 } },
      yAxis: [
        { type: 'value', name: 'Paid per year', nameTextStyle: { color: fg, fontSize: 10 }, axisLabel: { color: fg, fontSize: 11, formatter: short }, splitLine: { lineStyle: { color: line } } },
        { type: 'value', name: 'Balance', nameTextStyle: { color: fg, fontSize: 10 }, axisLabel: { color: fg, fontSize: 11, formatter: short }, splitLine: { show: false } },
      ],
      series: [
        { name: 'Principal', type: 'bar', stack: 'paid', data: pickY(years, 'principal'), itemStyle: { color: accent }, barMaxWidth: 22 },
        { name: 'Interest', type: 'bar', stack: 'paid', data: pickY(years, 'interest'), itemStyle: { color: warn }, barMaxWidth: 22 },
        { name: scenarios.length > 1 ? `Balance (${active === 0 ? 'A' : 'B'})` : 'Balance', type: 'line', yAxisIndex: 1, data: pickY(years, 'balance'), smooth: true, symbol: 'none', lineStyle: { color: info, width: 2 }, itemStyle: { color: info } },
        ...(otherYears ? [{ name: `Balance (${active === 0 ? 'B' : 'A'})`, type: 'line', yAxisIndex: 1, data: pickY(otherYears, 'balance'), smooth: true, symbol: 'none', lineStyle: { color: fg, width: 1.5, type: 'dashed' }, itemStyle: { color: fg } }] : []),
      ],
    };
  }, [res.rows, other, years, dark, currency, locale]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ----- export ----- */
  const summaryPairs = () => (s ? [
    ['Loan amount', fmt(res.input.principal)], ['Interest rate', `${res.input.annualRate}% a year`], ['Term', `${termText(res.input.periods, f.frequency)} (${res.input.periods} payments)`],
    ['Payment frequency', FREQS.find((x) => x.value === f.frequency)?.label ?? f.frequency], ['Regular payment', fmt(s.payment)], ['Total interest', fmt(s.totalInterest)],
    ['Total fees', fmt(s.totalFees)], ['Total paid', fmt(s.totalPaid)], ['APR (with fees)', `${s.apr.toFixed(3)}%`], ['Effective annual rate', `${s.effectiveRate.toFixed(3)}%`],
    ['First payment', fmtDate(s.firstDate)], ['Last payment', fmtDate(s.payoffDate)], ...(s.balloon ? [['Balloon', fmt(s.balloon)]] : []),
    ...(s.interestSaved > 0 ? [['Interest saved by extra repayments', fmt(s.interestSaved)], ['Payments saved', String(s.periodsSaved)]] : []),
  ] : []);
  const matrix = () => [SCHEDULE_COLUMNS, ...res.rows.map(scheduleCells)];
  const csvCell = (c) => { const t = String(c); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const saveCsv = () => downloadText(matrix().map((r) => r.map(csvCell).join(',')).join('\n'), 'repayment-schedule.csv', 'text/csv');
  const copyTsv = () => copyText(matrix().map((r) => r.join('\t')).join('\n'), 'Schedule copied. Paste it into a spreadsheet.');
  const saveJson = () => downloadText(JSON.stringify({ currency, input: res.input, summary: s, schedule: res.rows }, null, 2), 'repayment-schedule.json', 'application/json');
  const saveXlsx = async () => {
    setBusy('xlsx');
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.utils.book_new();
      const sum = XLSX.utils.aoa_to_sheet([['Repayment summary'], [], ...summaryPairs()]);
      sum['!cols'] = [{ wch: 36 }, { wch: 28 }];
      XLSX.utils.book_append_sheet(wb, sum, 'Summary');
      const sheet = XLSX.utils.aoa_to_sheet(matrix());
      const z = decimals ? `#,##0.${'0'.repeat(decimals)}` : '#,##0';
      for (let r = 1; r <= res.rows.length; r++) for (let c = 3; c <= 10; c++) { const cell = sheet[XLSX.utils.encode_cell({ r, c })]; if (cell) cell.z = z; }
      sheet['!cols'] = SCHEDULE_COLUMNS.map((_, i) => ({ wch: i === 0 ? 6 : i === 1 ? 12 : 14 }));
      sheet['!freeze'] = { xSplit: 0, ySplit: 1 };
      XLSX.utils.book_append_sheet(wb, sheet, 'Schedule');
      const yr = XLSX.utils.aoa_to_sheet([['Year', 'Payments', 'Interest', 'Principal', 'Fees', 'Total paid', 'Balance'], ...years.map((y) => [y.year, y.payments, y.interest, y.principal, y.fees, y.total, y.balance])]);
      XLSX.utils.book_append_sheet(wb, yr, 'By year');
      download(new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'repayment-schedule.xlsx');
    } catch (e) { toast.error(`Excel export failed: ${e.message ?? e}`); } finally { setBusy(''); }
  };
  const savePdf = async () => {
    setBusy('pdf');
    try {
      const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
      const head = SCHEDULE_COLUMNS;
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Repayment schedule</title><style>
        body{font-family:Inter,Arial,sans-serif;font-size:9px;color:#16181d;margin:0} h1{font-size:16px;margin:0 0 8px} table{border-collapse:collapse;width:100%}
        .sum{width:auto;margin-bottom:14px} .sum td{padding:2px 14px 2px 0;font-size:10px} .sum td:first-child{color:#525866}
        th,td{padding:3px 6px;text-align:right;white-space:nowrap} th{background:#f4f5f7;border-bottom:1px solid #d0d4dc;font-weight:600} td{border-bottom:1px solid #eceef1}
        th:nth-child(2),td:nth-child(2){text-align:left} thead{display:table-header-group} tr{break-inside:avoid}
      </style></head><body><h1>Repayment schedule</h1><table class="sum">${summaryPairs().map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>
      <table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${scheduleRows.map((r) => `<tr>${r.cells.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`;
      const blob = await htmlToPdf(api, html, { pageSize: 'A4', landscape: true, marginMm: 10 });
      if (blob) { download(blob, 'repayment-schedule.pdf'); return; }
      // No backend: draw the table on the device with jsPDF.
      const { jsPDF } = await import('jspdf');
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const pairs = summaryPairs();
      const needsFont = !pairs.every(([, val]) => /^[\x20-\x7e]*$/.test(val));
      if (needsFont && notoSansCovers(pairs.map((p) => p[1]).join(''))) { try { await useNotoSans(doc); doc.setFont('NotoSans', 'normal'); } catch { /* keep the built-in font */ } }
      const W = 297; const left = 10; const colW = (W - 20) / head.length; let y = 14;
      doc.setFontSize(14); doc.text('Repayment schedule', left, y); y += 7; doc.setFontSize(8.5);
      pairs.forEach(([k, val], i) => { const col = i % 2; doc.setTextColor(90); doc.text(k, left + col * 130, y); doc.setTextColor(20); doc.text(String(val), left + col * 130 + 62, y); if (col) y += 4.4; });
      y += 8;
      const header = () => { doc.setFillColor(244, 245, 247); doc.rect(left, y - 3.6, W - 20, 5, 'F'); doc.setTextColor(20); head.forEach((h, i) => doc.text(h, i === 1 ? left + colW + 1 : left + (i + 1) * colW - 1, y, { align: i === 1 ? 'left' : 'right' })); y += 5; };
      doc.setFontSize(7.5); header();
      for (const r of scheduleRows) {
        if (y > 200) { doc.addPage(); y = 14; header(); }
        doc.setTextColor(40);
        r.cells.forEach((c, i) => doc.text(String(c), i === 1 ? left + colW + 1 : left + (i + 1) * colW - 1, y, { align: i === 1 ? 'left' : 'right' }));
        y += 4.2;
      }
      doc.save('repayment-schedule.pdf');
    } catch (e) { toast.error(`PDF export failed: ${e.message ?? e}`); } finally { setBusy(''); }
  };

  const toggleCompare = () => {
    if (scenarios.length > 1) { setScenarios((l) => [l[Math.min(active, l.length - 1)]]); setActive(0); }
    else { setScenarios((l) => [l[0], { ...l[0] }]); setActive(1); }
  };
  const solved = f.solveFor !== 'payment' && res.input;
  const diff = (a, b, money_ = true) => { const d = a - b; return `${d > 0 ? '+' : ''}${money_ ? fmt(d) : d}`; };

  return (
    <PanelGroup direction="horizontal" autoSaveId="devvy:repayment" className="h-full">
      <Panel defaultSize={30} minSize={22}>
        <div className="flex h-full min-h-0 flex-col bg-panel">
          <PaneHead title="Loan" right={<>
            <Select value={currency} onChange={setCurrency} choices={CURRENCIES} className="h-6 w-[76px]" />
            <Button variant="ghost" onClick={toggleCompare}>{scenarios.length > 1 ? 'Stop comparing' : 'Compare'}</Button>
          </>}>
            {scenarios.length > 1 && <Segmented value={String(active)} onChange={(v) => setActive(Number(v))} items={[{ value: '0', label: 'Scenario A' }, { value: '1', label: 'Scenario B' }]} />}
          </PaneHead>
          <div className="scroll-thin min-h-0 flex-1 space-y-3 overflow-auto p-3">
            <Field label="Calculate"><Segmented value={f.solveFor} onChange={(solveFor) => up({ solveFor, target: solveFor !== 'payment' && !f.target && s ? String(s.payment) : f.target })} items={SOLVE} className="w-full flex-wrap [&>button]:flex-1" /></Field>
            {f.solveFor !== 'payment' && <Field label="Payment you want to make" hint="Per payment period, without fees or extra repayments."><TextInput inputMode="decimal" value={f.target} onChange={(e) => up({ target: e.target.value })} placeholder="1500" /></Field>}
            <div className="grid grid-cols-2 gap-2">
              <Field label={`Loan amount (${currency})`}>
                {f.solveFor === 'principal' ? <div className="flex h-7 items-center rounded-md border border-accent/30 bg-accent/5 px-2 font-mono text-xs text-fg">{solved ? plain.format(res.input.principal) : '-'}</div>
                  : <TextInput inputMode="decimal" value={f.amount} onChange={(e) => up({ amount: e.target.value })} />}
              </Field>
              <Field label="Interest rate (% a year)">
                {f.solveFor === 'rate' ? <div className="flex h-7 items-center rounded-md border border-accent/30 bg-accent/5 px-2 font-mono text-xs text-fg">{solved ? `${res.input.annualRate}%` : '-'}</div>
                  : <TextInput inputMode="decimal" value={f.rate} onChange={(e) => up({ rate: e.target.value })} />}
              </Field>
            </div>
            <Field label="Term">
              {f.solveFor === 'term' ? <div className="flex h-7 items-center rounded-md border border-accent/30 bg-accent/5 px-2 font-mono text-xs text-fg">{solved ? `${termText(res.input.periods, f.frequency)} (${res.input.periods} payments)` : '-'}</div>
                : <div className="flex flex-wrap gap-1.5"><TextInput inputMode="decimal" value={f.term} onChange={(e) => up({ term: e.target.value })} className="w-24 shrink-0" /><Segmented value={f.termUnit} onChange={(termUnit) => up({ termUnit })} items={TERM_UNITS} /></div>}
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Payments"><Select value={f.frequency} onChange={(frequency) => up({ frequency })} choices={FREQS} /></Field>
              <Field label="Loan starts" hint="First payment one period later."><TextInput type="date" value={f.startDate || today()} onChange={(e) => up({ startDate: e.target.value })} /></Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label={`Extra each payment (${currency})`}><TextInput inputMode="decimal" value={f.extra} onChange={(e) => up({ extra: e.target.value })} placeholder="0" disabled={flat} /></Field>
              <Field label="Starting at payment no."><TextInput type="number" min={1} value={f.extraFrom} onChange={(e) => up({ extraFrom: e.target.value })} placeholder="1" disabled={flat} /></Field>
            </div>

            <button type="button" onClick={() => setAdvanced((a) => !a)} className="flex w-full items-center gap-1 border-t border-line pt-3 text-left">
              <Icon name={advanced ? 'ChevronDown' : 'ChevronRight'} size={13} className="text-fg-subtle" /><span className="eyebrow">More options</span>
            </button>
            {advanced && <>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Interest is charged"><Select value={f.method} onChange={(method) => up({ method })} choices={[{ value: 'reducing', label: 'On the reducing balance' }, { value: 'flat', label: 'Flat, on the original amount' }]} /></Field>
                <Field label="Compounding"><Select value={f.compounding} onChange={(compounding) => up({ compounding })} choices={COMPOUNDS} /></Field>
                <Field label="Interest-only payments" hint="At the start of the loan."><TextInput type="number" min={0} value={f.interestOnly} onChange={(e) => up({ interestOnly: e.target.value })} placeholder="0" disabled={flat} /></Field>
                <Field label={`Balloon / residual (${currency})`} hint="Paid with the last payment."><TextInput inputMode="decimal" value={f.balloon} onChange={(e) => up({ balloon: e.target.value })} placeholder="0" /></Field>
                <Field label={`Upfront fee (${currency})`}><TextInput inputMode="decimal" value={f.upfrontFee} onChange={(e) => up({ upfrontFee: e.target.value })} placeholder="0" /></Field>
                <Field label={`Fee each payment (${currency})`}><TextInput inputMode="decimal" value={f.periodFee} onChange={(e) => up({ periodFee: e.target.value })} placeholder="0" /></Field>
              </div>
              <label className="flex items-center gap-1.5 text-xs text-fg-muted"><Switch checked={!!f.financeFee} onChange={(financeFee) => up({ financeFee })} />Add the upfront fee to the loan</label>
              {flat && <Note>With flat interest, extra repayments and interest-only periods do not apply: interest is fixed on the original amount. Compare the APR below with the quoted rate.</Note>}
              {!flat && <>
                <ListEditor label="One-off extra repayments" items={f.oneOffs ?? []} onChange={(oneOffs) => up({ oneOffs })} a={{ key: 'period', ph: 'Payment no.' }} b={{ key: 'amount', ph: `Amount (${currency})` }} add="One-off repayment" />
                {(f.oneOffs ?? []).length > 0 && <Field label="After a one-off repayment"><Segmented value={f.afterExtra} onChange={(afterExtra) => up({ afterExtra })} items={[{ value: 'shorter', label: 'Keep the payment, finish sooner' }, { value: 'lower', label: 'Keep the term, lower the payment' }]} /></Field>}
                <ListEditor label="Rate changes" items={f.rateChanges ?? []} onChange={(rateChanges) => up({ rateChanges })} a={{ key: 'period', ph: 'From payment no.' }} b={{ key: 'rate', ph: 'New rate (% a year)' }} add="Rate change"
                  hint="The payment is worked out again for the remaining term each time the rate changes." />
              </>}
            </>}
          </div>
        </div>
      </Panel>
      <Handle />
      <Panel defaultSize={70} minSize={35}>
        <div className="flex h-full min-h-0 flex-col bg-canvas">
          {res.error ? <div className="p-3"><Note tone="danger">{res.error}</Note></div> : s && (
            <div className="shrink-0 space-y-2 border-b border-line p-3">
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                <Stat hero label={`${FREQS.find((x) => x.value === f.frequency)?.label} payment`} value={fmt(s.payment)}
                  sub={num(f.interestOnly) > 0 && !flat ? `${fmt(res.rows[0].payment)} during ${Math.round(num(f.interestOnly))} interest-only payments` : s.totalExtra > 0 ? `plus extra repayments, ${fmt(s.totalExtra)} in total` : `${s.periods} payments`} />
                <Stat label="Total interest" value={fmt(s.totalInterest)} sub={`${((s.totalInterest / res.input.principal) * 100).toFixed(1)}% of the amount borrowed`} />
                <Stat label="Total paid" value={fmt(s.totalPaid)} sub={s.totalFees ? `includes ${fmt(s.totalFees)} in fees` : s.balloon ? `includes a balloon of ${fmt(s.balloon)}` : 'principal and interest'} />
                <Stat label="Paid off" value={fmtDate(s.payoffDate)} sub={`${termText(s.periods, f.frequency)} · APR ${s.apr.toFixed(2)}% · effective ${s.effectiveRate.toFixed(2)}%`} />
              </div>
              {s.interestSaved > 0 && hasExtras(res.input) && (
                <Note tone="ok">Extra repayments save {fmt(s.interestSaved)} in interest{s.periodsSaved > 0 ? ` and finish ${termText(s.periodsSaved, f.frequency)} sooner (${s.periodsSaved} fewer payments)` : ''}.</Note>
              )}
              {other?.summary && (
                <div className="overflow-hidden rounded-lg border border-line bg-panel">
                  <div className="grid grid-cols-[1.2fr_1fr_1fr_1fr] border-b border-line bg-raised px-3 py-1 text-2xs font-medium text-fg-muted">
                    <span>Comparison</span><span className="text-right">Scenario {active === 0 ? 'A' : 'B'}</span><span className="text-right">Scenario {active === 0 ? 'B' : 'A'}</span><span className="text-right">Difference</span>
                  </div>
                  {[['Payment', s.payment, other.summary.payment], ['Total interest', s.totalInterest, other.summary.totalInterest], ['Total paid', s.totalPaid, other.summary.totalPaid]].map(([label, a, b]) => (
                    <div key={label} className="grid grid-cols-[1.2fr_1fr_1fr_1fr] border-b border-line px-3 py-1 font-mono text-xs tabular-nums last:border-0">
                      <span className="font-sans text-fg-muted">{label}</span><span className="text-right text-fg">{fmt(a)}</span><span className="text-right text-fg-muted">{fmt(b)}</span>
                      <span className={cn('text-right', a - b < 0 ? 'text-ok' : a - b > 0 ? 'text-warn' : 'text-fg-subtle')}>{diff(a, b)}</span>
                    </div>
                  ))}
                  <div className="grid grid-cols-[1.2fr_1fr_1fr_1fr] px-3 py-1 font-mono text-xs tabular-nums">
                    <span className="font-sans text-fg-muted">Payments / APR</span><span className="text-right text-fg">{s.periods} / {s.apr.toFixed(2)}%</span>
                    <span className="text-right text-fg-muted">{other.summary.periods} / {other.summary.apr.toFixed(2)}%</span><span className="text-right text-fg-subtle">{diff(s.periods, other.summary.periods, false)} payments</span>
                  </div>
                </div>
              )}
              {scenarios.length > 1 && other && !other.summary && <Note tone="warn">The other scenario has a problem: {other.error}</Note>}
            </div>
          )}
          <div className="flex min-h-0 flex-1 flex-col bg-panel">
            <PaneHead title="Schedule" right={<>
              <IconButton label="Copy the schedule (tab separated, for a spreadsheet)" icon="Copy" disabled={!s} onClick={copyTsv} />
              <Button variant="ghost" disabled={!s} onClick={saveCsv}><Icon name="Download" size={13} />CSV</Button>
              <Button variant="ghost" disabled={!s || busy === 'xlsx'} onClick={saveXlsx}><Icon name="Download" size={13} />Excel</Button>
              <Button variant="ghost" disabled={!s || busy === 'pdf'} onClick={savePdf}><Icon name={busy === 'pdf' ? 'LoaderCircle' : 'Download'} size={13} className={busy === 'pdf' ? 'animate-spin' : ''} />PDF</Button>
              <Button variant="ghost" disabled={!s} onClick={saveJson}><Icon name="Download" size={13} />JSON</Button>
            </>}>
              <Segmented value={view} onChange={setView} items={[{ value: 'schedule', label: 'Every payment' }, { value: 'yearly', label: 'By year' }, { value: 'chart', label: 'Chart' }]} />
              {s && <Badge>{s.periods} payments</Badge>}
            </PaneHead>
            <div className="min-h-0 flex-1">
              {!s ? <Empty icon="Calculator" title="No schedule yet" hint="Enter a loan amount, a rate and a term." />
                : view === 'schedule' ? <VTable columns={SCHEDULE_COLUMNS} rows={scheduleRows} align={{ 1: 'left' }} />
                : view === 'yearly' ? <VTable columns={['Year', 'Payments', 'Interest', 'Principal', 'Fees', 'Total paid', 'Balance']} rows={yearRows} />
                : chart ? <ReactECharts option={chart} notMerge style={{ height: '100%', width: '100%' }} /> : null}
            </div>
          </div>
        </div>
      </Panel>
    </PanelGroup>
  );
}

export default RepaymentCalculator;
