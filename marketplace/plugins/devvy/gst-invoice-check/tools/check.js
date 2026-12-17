// GST invoice number and HSN/SAC format check (India). Format only: no code lookup, no rates.
// Rules reviewed on RULES_DATE:
// - Invoice number: at most 16 characters; letters, digits, hyphen (-) and slash (/); unique in a
//   financial year (CGST Rules, rule 46(b)). The e-invoice schema also refuses a leading 0, / or -.
// - HSN digits on invoices (Notification 78/2020-Central Tax, from 1 April 2021): turnover up to
//   Rs 5 crore: 4 digits (B2B); above Rs 5 crore: 6 digits. 8 digits is always accepted.
// - HSN chapters run 01 to 98; a services code (SAC) is 6 digits starting with 99.
const RULES_DATE = '2026-12-01';
const minHsn = options.above5cr ? 6 : 4;

const seen = new Map();
const rows = [];
let n = 0, bad = 0;
input.split('\n').forEach((raw, i) => {
  const line = raw.trim();
  if (!line || line.startsWith('#')) return;
  n++;
  const parts = line.split(/[,;\t]/).map((s) => s.trim());
  const inv = parts[0] || '';
  const code = (parts[1] || '').replace(/\s+/g, '');
  const problems = [];

  if (!inv) problems.push('no invoice number');
  else {
    if (inv.length > 16) problems.push('invoice number has ' + inv.length + ' characters (16 at most)');
    const odd = Array.from(new Set(inv.replace(/[A-Za-z0-9\/-]/g, '').split(''))).join(' ');
    if (odd) problems.push('invoice number has characters that are not allowed: ' + (odd.trim() ? odd : 'space'));
    if (/^[0\/-]/.test(inv)) problems.push('e-invoice: the number may not start with 0, / or -');
    const key = inv.toUpperCase();
    if (seen.has(key)) problems.push('same number as line ' + seen.get(key));
    else seen.set(key, i + 1);
  }

  let kind = '';
  if (code) {
    if (!/^\d+$/.test(code)) problems.push('HSN/SAC code must be digits only');
    else if (code.startsWith('99')) {
      kind = 'SAC';
      if (code.length !== 6) problems.push('SAC code has ' + code.length + ' digits (6 needed)');
    } else {
      kind = 'HSN';
      const chapter = parseInt(code.slice(0, 2), 10);
      if (![4, 6, 8].includes(code.length)) problems.push('HSN code has ' + code.length + ' digits (4, 6 or 8)');
      else if (code.length < minHsn) problems.push('HSN code has ' + code.length + ' digits (' + minHsn + ' needed for this turnover)');
      if (!(chapter >= 1 && chapter <= 98) || chapter === 77) problems.push('HSN chapter ' + code.slice(0, 2) + ' does not exist');
    }
  }
  if (problems.length) bad++;
  if (problems.length || !options.onlyProblems) rows.push([i + 1, inv, code, kind, problems.length ? 'Problem' : 'OK', problems.join('; ')]);
});
if (!n) return '';
rows.push(['', n + ' checked', '', '', bad ? bad + ' with a problem' : 'All OK', 'Rules as of ' + RULES_DATE]);
return { $output: 'table', columns: ['Line', 'Invoice number', 'HSN / SAC', 'Type', 'Result', 'What is wrong'], rows, filename: 'gst-invoice-check.csv' };
