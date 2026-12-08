/** Edits made directly inside an .xlsx package, so styles, charts, pictures and everything else stay exactly as they were. */
import { attr, els, NS, parseXml, readText, readXml, relsOf, writeXml, xmlString, type Zip } from './_ooxml';

export interface SheetPart { name: string; path: string; state: 'visible' | 'hidden' | 'veryHidden'; kind: string }
export async function sheetParts(zip: Zip): Promise<SheetPart[]> {
  const wb = await readXml(zip, 'xl/workbook.xml');
  if (!wb) throw new Error('This file is not an Excel workbook (.xlsx).');
  const rels = await relsOf(zip, 'xl/workbook.xml');
  return els(wb, NS.s, 'sheet').map((s) => {
    const rel = rels.find((r) => r.id === attr(s, 'id'));
    return { name: s.getAttribute('name') ?? '', path: rel?.target ?? '', state: (s.getAttribute('state') as SheetPart['state']) || 'visible', kind: rel?.type ?? 'worksheet' };
  });
}
const esc = (s: string) => s.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]!));
const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');

export interface ReplaceOpts { find: string; replace: string; regex?: boolean; matchCase?: boolean; wholeCell?: boolean; formulas?: boolean }
export function buildPattern(o: ReplaceOpts): RegExp {
  if (!o.find) throw new Error('Enter the text to find.');
  let src = o.regex ? o.find : o.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (o.wholeCell) src = `^(?:${src})$`;
  try { return new RegExp(src, o.matchCase ? 'gu' : 'giu'); } catch (e) { throw new Error(`The pattern is not a valid regular expression: ${(e as Error).message}`); }
}
/** Replace text in every text cell (shared and inline strings) and, when asked, inside formulas. Returns counts. */
/** $1, $<name>, $& and $$ in a replacement, as String.replace expands them. */
const expandMatch = (to: string, m: RegExpExecArray) =>
  to.replace(/\$(\$|&|(\d{1,2})|<([^>]+)>)/g, (all, a: string, n: string | undefined, name: string | undefined) => (a === '$' ? '$' : a === '&' ? m[0] : n !== undefined ? (+n > 0 && +n < m.length ? m[+n] ?? '' : all) : m.groups?.[name!] ?? ''));

/**
 * Replace every match of `re` in the text of several runs read as one. Text outside the matches stays in its run;
 * each replacement goes into the run where its match starts, and the rest of that match is taken out of the following runs.
 */
export function replaceAcrossRuns(runs: string[], re: RegExp, rep: string): string[] {
  const text = runs.join('');
  const hits: { start: number; end: number; out: string }[] = [];
  re.lastIndex = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    hits.push({ start: m.index, end: m.index + m[0].length, out: expandMatch(rep, m) });
    if (!m[0]) re.lastIndex++;
    if (!re.global) break;
  }
  const out = runs.map(() => '');
  let k = 0, runEnd = runs[0]?.length ?? 0, h = 0;
  const runAt = (c: number) => { while (k < runs.length - 1 && c >= runEnd) { k++; runEnd += runs[k].length; } return k; };
  for (let c = 0; c <= text.length; c++) {
    // Empty matches insert at this position, in the run that holds the next letter (or the last run at the end).
    while (h < hits.length && hits[h].start === c && hits[h].end === c) { out[runAt(c)] += hits[h].out; h++; }
    if (c === text.length) break;
    if (h < hits.length && hits[h].start === c) { out[runAt(c)] += hits[h].out; c = hits[h].end - 1; h++; continue; }
    out[runAt(c)] += text[c];
  }
  return out;
}

export async function findReplace(zip: Zip, o: ReplaceOpts): Promise<{ strings: number; replacements: number; formulas: number; samples: [string, string][] }> {
  const re = buildPattern(o);
  const rep = o.regex ? o.replace : o.replace.replace(/\$/g, '$$$$');
  let strings = 0, replacements = 0, formulas = 0;
  const samples: [string, string][] = [];
  const apply = (items: Element[]) => {
    for (const si of items) {
      const ts = Array.from(si.getElementsByTagNameNS(NS.s, 't')).filter((t) => t.parentElement?.localName !== 'rPh');
      if (!ts.length) continue;
      const before = ts.map((t) => t.textContent ?? '').join('');
      re.lastIndex = 0;
      const hits = before.match(re)?.length ?? 0;
      if (!hits) continue;
      const set = (t: Element, v: string) => { t.textContent = v; if (/^\s|\s$|\n/.test(v)) t.setAttribute('xml:space', 'preserve'); };
      if (ts.length === 1) set(ts[0], before.replace(re, rep));
      else {
        // Rich text: each match is replaced on its own, so the run formatting stays. A match that spans runs
        // moves into the run where it starts; only the runs it covers lose those letters.
        const next = replaceAcrossRuns(ts.map((t) => t.textContent ?? ''), re, rep);
        ts.forEach((t, k) => set(t, next[k]));
      }
      strings++; replacements += hits;
      if (samples.length < 50) samples.push([before, ts.map((t) => t.textContent ?? '').join('')]);
    }
  };
  const sst = await readXml(zip, 'xl/sharedStrings.xml');
  if (sst) { apply(els(sst, NS.s, 'si')); writeXml(zip, 'xl/sharedStrings.xml', sst); }
  for (const s of await sheetParts(zip)) {
    if (s.kind !== 'worksheet' || !zip.file(s.path)) continue;
    let xml = (await readText(zip, s.path))!;
    let changed = false;
    if (xml.includes('<is>') || xml.includes('<is ')) {
      xml = xml.replace(/<is>[\s\S]*?<\/is>/g, (m) => {
        const doc = parseXml(`<x xmlns="${NS.s}">${m}</x>`);
        const n = strings;
        apply(els(doc, NS.s, 'is'));
        if (strings === n) return m;
        changed = true;
        return xmlString(doc.documentElement.firstElementChild!).replace(/^<\?xml[^>]*\?>\s*/, '').replace(` xmlns="${NS.s}"`, '');
      });
    }
    // Text written in place (t="str" without a formula), as some programs store it.
    if (xml.includes('t="str"')) {
      xml = xml.replace(/<c\b([^>]*\bt="str"[^>]*)>((?:(?!<\/c>)[\s\S])*?)<\/c>/g, (m, attrs: string, body: string) => {
        if (/<f\b/.test(body)) return m;
        const v = /<v>([\s\S]*?)<\/v>/.exec(body);
        if (!v) return m;
        const before = unesc(v[1]);
        re.lastIndex = 0;
        const hits = before.match(re)?.length ?? 0;
        if (!hits) return m;
        const after = before.replace(re, rep);
        strings++; replacements += hits; changed = true;
        if (samples.length < 50) samples.push([before, after]);
        return `<c${attrs}>${body.replace(v[0], `<v>${esc(after)}</v>`)}</c>`;
      });
    }
    if (o.formulas) {
      xml = xml.replace(/(<f\b[^>]*>)([^<]+)(<\/f>)/g, (m, a: string, body: string, z: string) => {
        const f = unesc(body);
        re.lastIndex = 0;
        const hits = f.match(re)?.length ?? 0;
        if (!hits) return m;
        formulas += hits; changed = true;
        return `${a}${esc(f.replace(re, rep))}${z}`;
      });
    }
    if (changed) zip.file(s.path, xml);
  }
  if (formulas) await dropCalcChain(zip);
  return { strings, replacements, formulas, samples };
}

/** The calculation chain lists formula cells; Excel rebuilds it, and it must go when formulas are removed or changed. */
export async function dropCalcChain(zip: Zip): Promise<void> {
  if (zip.file('xl/calcChain.xml')) zip.remove('xl/calcChain.xml');
  const rels = await readText(zip, 'xl/_rels/workbook.xml.rels');
  if (rels) zip.file('xl/_rels/workbook.xml.rels', rels.replace(/<Relationship\b[^>]*calcChain[^>]*\/>/g, ''));
  const ct = await readText(zip, '[Content_Types].xml');
  if (ct) zip.file('[Content_Types].xml', ct.replace(/<Override\b[^>]*calcChain[^>]*\/>/g, ''));
}

/** Replace every formula with its last calculated value. Returns formula counts per sheet. */
export async function formulasToValues(zip: Zip, only?: string[]): Promise<{ sheet: string; formulas: number; noValue: number }[]> {
  const out: { sheet: string; formulas: number; noValue: number }[] = [];
  for (const s of await sheetParts(zip)) {
    if (s.kind !== 'worksheet' || !zip.file(s.path) || (only && !only.includes(s.name))) continue;
    let formulas = 0, noValue = 0;
    const xml = (await readText(zip, s.path))!.replace(/<c\b([^>]*)>([\s\S]*?)<\/c>/g, (m, attrs: string, body: string) => {
      if (!/<f\b/.test(body)) return m;
      formulas++;
      const rest = body.replace(/<f\b[^>]*\/>|<f\b[^>]*>[\s\S]*?<\/f>/g, '');
      if (!/<v>/.test(rest)) noValue++;
      return `<c${attrs}>${rest}</c>`;
    });
    if (formulas) zip.file(s.path, xml);
    out.push({ sheet: s.name, formulas, noValue });
  }
  if (out.some((o) => o.formulas)) await dropCalcChain(zip);
  return out;
}

/** Remove sheet and workbook structure protection and the read-only recommendation. Returns what was removed. */
export async function unprotect(zip: Zip): Promise<{ sheets: string[]; workbook: boolean; readOnly: boolean; ranges: number }> {
  const sheets: string[] = [];
  let ranges = 0;
  for (const s of await sheetParts(zip)) {
    const xml = await readText(zip, s.path);
    if (!xml) continue;
    let hit = false;
    const next = xml.replace(/<sheetProtection\b[^>]*\/>|<sheetProtection\b[^>]*>[\s\S]*?<\/sheetProtection>/g, () => { hit = true; return ''; })
      .replace(/<protectedRanges>[\s\S]*?<\/protectedRanges>/g, (m) => { ranges += (m.match(/<protectedRange\b/g) ?? []).length; hit = true; return ''; });
    if (hit) { sheets.push(s.name); zip.file(s.path, next); }
  }
  let workbook = false, readOnly = false;
  const wb = await readText(zip, 'xl/workbook.xml');
  if (wb) {
    const next = wb.replace(/<workbookProtection\b[^>]*\/>/g, () => { workbook = true; return ''; }).replace(/<fileSharing\b[^>]*\/>/g, () => { readOnly = true; return ''; });
    if (workbook || readOnly) zip.file('xl/workbook.xml', next);
  }
  return { sheets, workbook, readOnly, ranges };
}

export interface Validation { sheet: string; range: string; type: string; rule: string; message: string }
export async function listValidations(zip: Zip): Promise<Validation[]> {
  const out: Validation[] = [];
  for (const s of await sheetParts(zip)) {
    const xml = await readText(zip, s.path);
    if (!xml || !xml.includes('dataValidation')) continue;
    const doc = parseXml(xml);
    for (const v of Array.from(doc.getElementsByTagName('*')).filter((e) => e.localName === 'dataValidation')) {
      const f = (n: string) => Array.from(v.children).find((c) => c.localName === n)?.textContent ?? '';
      const type = v.getAttribute('type') ?? 'any', op = v.getAttribute('operator') ?? (['whole', 'decimal', 'date', 'time', 'textLength'].includes(type) ? 'between' : '');
      const range = v.getAttribute('sqref') || Array.from(v.children).find((c) => c.localName === 'sqref')?.textContent || '';
      out.push({ sheet: s.name, range, type, rule: [op, f('formula1'), f('formula2')].filter(Boolean).join(' '), message: [v.getAttribute('promptTitle'), v.getAttribute('prompt'), v.getAttribute('errorTitle'), v.getAttribute('error')].filter(Boolean).join(' / ') });
    }
  }
  return out;
}
export async function externalLinks(zip: Zip): Promise<{ part: string; target: string; kind: string }[]> {
  const out: { part: string; target: string; kind: string }[] = [];
  for (const path of Object.keys(zip.files)) {
    if (!/_rels\/.*\.rels$/.test(path)) continue;
    const doc = await readXml(zip, path).catch(() => null);
    if (!doc) continue;
    for (const r of els(doc, NS.rel, 'Relationship')) {
      if (r.getAttribute('TargetMode') !== 'External') continue;
      const kind = (r.getAttribute('Type') ?? '').split('/').pop() ?? '';
      out.push({ part: path.replace(/_rels\/(.*)\.rels$/, '$1'), target: r.getAttribute('Target') ?? '', kind });
    }
  }
  return out;
}
