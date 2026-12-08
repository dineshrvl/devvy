/**
 * SheetVue's formulas against Excel. The audit (see _sheet-audit.ts) runs every case through
 * the real bundled engine in jsdom; the rest checks the parser and the functions on their own.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { readDelimited } from '@/sheet/delimited';
import { emptySheet } from '@/sheet/model';
import { typedEntry } from '@/sheet/engine';
import { compilerInstalled, evaluateFormula, patchEngineSource, setDefinedNames, validName } from '@/sheet/functions';
import { EXCEL, compareValues, meets, parseDateText, parseNumberText, readsAsValue, roundTo, serialOf, serialText } from '@/sheet/formula-fns';
import { compileFormula, compileNode, parseFormula, referencesOf } from '@/sheet/formula-parse';
import { AUDIT, AUDIT_DATA, AUDIT_FUNCTIONS, auditPass } from './_sheet-audit';
import { createGridForTests, dist, evalFormulas, loadEngineForTests, wait } from './_sheet-harness';

const w = window as any;
beforeAll(() => { loadEngineForTests(); }, 60_000);

describe('function audit against Excel', () => {
  it('covers at least 80 of the most used functions', () => {
    expect(AUDIT_FUNCTIONS.length).toBeGreaterThanOrEqual(80);
    expect(AUDIT.length).toBeGreaterThanOrEqual(250);
  });

  it('gives the value Excel gives for every case', async () => {
    const res = await evalFormulas(AUDIT_DATA, AUDIT.map((x) => x.f));
    const failed = AUDIT.map((x, i) => ({ ...x, got: res[i].v })).filter((x) => !auditPass(x.got, x.want))
      .map((x) => `${x.fn}: ${x.f} gave ${JSON.stringify(x.got)}, Excel gives ${typeof x.want === 'object' ? x.want.label : JSON.stringify(x.want)}`);
    expect(failed).toEqual([]);
    // per function, for the report
    const byFn = new Map<string, boolean>();
    AUDIT.forEach((x, i) => byFn.set(x.fn, (byFn.get(x.fn) ?? true) && auditPass(res[i].v, x.want)));
    expect([...byFn.values()].filter(Boolean).length).toBe(AUDIT_FUNCTIONS.length);
  }, 60_000);
});

describe('the engine with SheetVue\'s compiler', () => {
  it('finds the two places in the engine script that the compiler hooks into', () => {
    const source = readFileSync(`${dist}luckysheet.umd.js`, 'utf8');
    const patched = patchEngineSource(source)!;
    expect(patched).not.toBeNull();
    expect(patched.length).toBeGreaterThan(source.length);
    expect(patched).toContain('window.luckysheet_dv_compile');
    expect(patchEngineSource('not the engine')).toBeNull();
    expect(compilerInstalled(w)).toBe(true);
  });

  it('keeps text results as text, makes date results date cells, and follows edits', async () => {
    const { sheet } = readDelimited('a,b\n1,2\n3,4\n', 'Data');
    await createGridForTests([sheet]);
    const L = w.luckysheet;
    const cell = (r: number, c: number) => L.getluckysheetfile()[0].data[r][c];
    L.setCellValue(5, 0, '=TEXT(7,"000")'); L.setCellValue(6, 0, '=DATE(2024,1,31)'); L.setCellValue(7, 0, '=A2*10%'); L.setCellValue(8, 0, '=A2*-1');
    L.setCellValue(9, 0, '=IF(A2>5,7,"007")'); L.setCellValue(10, 0, '=0.1+0.2'); L.setCellValue(11, 0, '=SUM(A2:A3'); L.setCellValue(12, 0, '=NOW()');
    await wait(60);
    expect(cell(5, 0)).toMatchObject({ v: '007', m: '007' });
    expect(cell(6, 0)).toMatchObject({ v: 45322, m: '2024-01-31', ct: { t: 'd' } });
    expect(cell(7, 0).v).toBe(0.1);
    expect(cell(8, 0).v).toBe(-1);
    expect(cell(9, 0).v).toBe('007');
    expect(cell(10, 0).v).toBe(0.3);
    expect(cell(11, 0).v).toBe(4);
    expect(cell(12, 0).ct.t).toBe('d');
    // the IF now gives a number: the cell must stop being text
    L.setCellValue(1, 0, 9); await wait(60);
    expect(cell(9, 0)).toMatchObject({ v: 7, ct: { t: 'n' } });
    expect(cell(7, 0).v).toBe(0.9);
    // a text formula replaced by a numeric one
    L.setCellValue(5, 0, '=1+1'); await wait(60);
    expect(cell(5, 0)).toMatchObject({ v: 2, ct: { t: 'n' } });
    // a date format chosen by the user survives recalculation
    L.setCellFormat(6, 0, 'ct', { fa: 'dd/mm/yyyy', t: 'd' }); L.refreshFormula(); await wait(80);
    expect(cell(6, 0)).toMatchObject({ v: 45322, m: '31/01/2024' });
  }, 30_000);

  it('uses defined names in formulas and recalculates them when their cells change', async () => {
    const { sheet } = readDelimited('a,b\n1,2\n3,4\n', 'Data');
    setDefinedNames({ Total: 'Data!$A$2:$A$3', Rate: "'My Sheet'!$A$1" });
    const second = emptySheet('My Sheet', 1);
    second.celldata = [{ r: 0, c: 0, v: { v: 5, m: '5', ct: { fa: 'General', t: 'n' } } }];
    await createGridForTests([sheet, second]);
    const L = w.luckysheet;
    const cell = (r: number, c: number) => L.getluckysheetfile()[0].data[r][c];
    L.setCellValue(6, 0, '=SUM(Total)*2'); L.setCellValue(7, 0, '=Rate*2'); L.setCellValue(8, 0, '=Missing+1'); L.setCellValue(9, 0, '=SUM(INDIRECT("Total"))');
    await wait(60);
    expect([cell(6, 0).v, cell(7, 0).v, cell(8, 0).v, cell(9, 0).v]).toEqual([8, 10, '#NAME?', 4]);
    L.setCellValue(1, 0, 10); await wait(80);
    expect(cell(6, 0).v).toBe(26);
    setDefinedNames({});
  }, 30_000);

  it('turns typed dates and times the engine leaves as text into date cells', () => {
    expect(typedEntry('3/31/2024')).toEqual({ v: 45382, m: '3/31/2024', ct: { fa: 'm/d/yyyy', t: 'd' } });
    expect(typedEntry('31-Mar-24')).toMatchObject({ v: 45382, ct: { fa: 'd-mmm-yyyy' } });
    expect(typedEntry('14:30')).toEqual({ v: 14.5 / 24, m: '14:30', ct: { fa: 'h:mm', t: 'd' } });
    expect(typedEntry('2:05 pm')).toMatchObject({ v: (14 * 60 + 5) / 1440, ct: { fa: 'h:mm AM/PM' } });
    for (const t of ['abc', '12:75', '2024-03-31', '=1/2/2024', "'1/2/2024", '13/45/2024', '1/2', 5, null]) expect(typedEntry(t), String(t)).toBeNull();
  });
});

describe('formula parser', () => {
  const tree = (f: string) => JSON.stringify(parseFormula(f));
  it('follows Excel\'s operator rules', () => {
    expect(evaluateFormula('=2+3*4', () => null)).toBe(14);
    expect(evaluateFormula('=-2^2', () => null)).toBe(4); // unary minus binds tighter than ^ in Excel
    expect(evaluateFormula('=2^3^2', () => null)).toBe(64);
    expect(evaluateFormula('=2*-3', () => null)).toBe(-6);
    expect(evaluateFormula('=50%*200', () => null)).toBe(100);
    expect(evaluateFormula('=10%+5%', () => null)).toBe(0.15);
    expect(evaluateFormula('="a"&1&TRUE', () => null)).toBe('a1TRUE');
    expect(evaluateFormula('=1=1', () => null)).toBe(true);
    expect(evaluateFormula('="b">"A"', () => null)).toBe(true);
    expect(evaluateFormula('=1/0', () => null)).toBe('#DIV/0!');
    expect(evaluateFormula('="x"+1', () => null)).toBe('#VALUE!');
    expect(evaluateFormula('="2024-03-01"-"2024-02-01"', () => null)).toBe(29);
    expect(evaluateFormula('=(1+2)*(3+4)', () => null)).toBe(21);
  });
  it('reads references, names, arrays, empty arguments and text', () => {
    expect(referencesOf("=SUM(A1:B2,$C$3,Sheet2!A1,'My Sheet'!B2:C3,A:A,2:3)+Rate", { RATE: 'Data!$B$1' })).toEqual(['A1:B2', 'C3', 'Sheet2!A1', "'My Sheet'!B2:C3", 'A:A', '2:3', 'Data!B1']);
    expect(tree('=IF(A1,,5)')).toBe('{"t":"call","name":"IF","args":[{"t":"ref","v":"A1"},{"t":"empty"},{"t":"num","v":5}]}');
    expect(tree('=F(,)')).toContain('"args":[{"t":"empty"},{"t":"empty"}]');
    expect(tree('=LOG10(100)')).toContain('"name":"LOG10"');
    expect(tree('=STDEV.S(1,2)')).toContain('"name":"STDEV.S"');
    expect(tree('="say ""hi"""')).toBe('{"t":"str","v":"say \\"hi\\""}');
    expect(tree('={1,2;3,"x"}')).toBe('{"t":"array","rows":[[{"t":"num","v":1},{"t":"num","v":2}],[{"t":"num","v":3},{"t":"str","v":"x"}]]}');
    expect(tree('=#N/A')).toBe('{"t":"err","v":"#N/A"}');
    expect(tree('=true')).toBe('{"t":"bool","v":true}');
    expect(compileFormula('=A1+')).toBe('"#NAME?"');
    expect(compileFormula('=SUM(A1:A2')).toContain("luckysheet_getcelldata('A1:A2')");
    expect(compileFormula("='It''s'!A1")).toContain("luckysheet_getcelldata('\\'It\\'\\'s\\'!A1')");
    expect(compileFormula('=Unknown*2')).toContain('"#NAME?"');
    // An unknown function is #NAME? also with the engine's own plain function table, where nothing fills the gap.
    const plain: Record<string, { f: (...a: any[]) => unknown }> = { SUM: { f: (...a: any[]) => a.reduce((t, x) => t + x, 0) } };
    const run = (src: string) => new Function('luckysheet_function', 'luckysheet_getcelldata', 'luckysheet_dv', `return ${compileNode(parseFormula(src))}`)(plain, () => null, { op: (a: unknown) => a });
    expect(run('=NOSUCHFN(1,2)')).toBe('#NAME?');
    expect(run('=SUM(1,2)')).toBe(3);
  });
  it('evaluates ranges through a reader', () => {
    const data: Record<string, unknown> = { 'A1:A3': { startCell: 'A1', rowl: 3, coll: 1, data: [[{ v: 1 }], [{ v: 2 }], [{ v: 'x' }]] }, B1: { startCell: 'B1', rowl: 1, coll: 1, data: { v: 10 } } };
    const read = (ref: string) => data[ref];
    expect(evaluateFormula('=SUMIF(A1:A3,">1")+B1', read)).toBe(12);
    expect(evaluateFormula('=COUNTIF(A1:A3,"x")', read)).toBe(1);
    expect(evaluateFormula('=TEXTJOIN("-",TRUE,A1:A3)', read)).toBe('1-2-x');
    expect(evaluateFormula('=SUMIFS(A1:A3,A1:A3,"<>x")*Scale', read, { Scale: 'B1' })).toBe(30);
  });
});

describe('Excel rules for values', () => {
  it('reads dates and numbers written as text', () => {
    expect(parseDateText('2024-02-29')).toBe(45351);
    expect(parseDateText('2/29/2024')).toBe(45351);
    expect(parseDateText('29-Feb-2024')).toBe(45351);
    expect(parseDateText('February 29, 2024')).toBe(45351);
    expect(parseDateText('2/30/2024')).toBeNull();
    expect(parseDateText('2024-02-29 12:00')).toBe(45351.5);
    expect(parseDateText('6:35 AM')).toBeCloseTo(0.2743055556, 9);
    expect(parseDateText('hello')).toBeNull();
    expect([parseNumberText('$1,234.50'), parseNumberText('12%'), parseNumberText('(5)'), parseNumberText('1,23'), parseNumberText('abc')]).toEqual([1234.5, 0.12, -5, null, null]);
    expect([serialOf(1900, 3, 1), serialOf(2024, 2, 29), serialText(45351), serialText(45351.5)]).toEqual([61, 45351, '2024-02-29', '2024-02-29 12:00:00']);
  });
  it('rounds, compares and matches criteria as Excel does', () => {
    expect([roundTo(1.005, 2), roundTo(2.5, 0), roundTo(-2.5, 0), roundTo(1234.5678, -2), roundTo(0.285, 2), roundTo(3.14159, 3, 'up'), roundTo(-3.14159, 1, 'down')]).toEqual([1.01, 3, -3, 1200, 0.29, 3.142, -3.1]);
    expect([compareValues(1, 'a'), compareValues('a', true), compareValues('B', 'a'), compareValues(null, 0), compareValues('', null)].map(Math.sign)).toEqual([-1, -1, 1, 0, 0]);
    expect([meets('East', '<>East'), meets('West', '<>East'), meets(5, '>=5'), meets('apple', 'A*'), meets(45351, '>=2024-01-01'), meets('', ''), meets(null, '<>'), meets('x', '<>'), meets('10', 10), meets(true, 'TRUE'), meets('a*c', 'a~*c'), meets('abc', 'a~*c')]).toEqual([false, true, true, true, true, true, false, true, true, true, true, false]);
    expect([readsAsValue('007'), readsAsValue('1,234.57'), readsAsValue('2011-01-01'), readsAsValue('28.5%'), readsAsValue('TRUE'), readsAsValue('Friday'), readsAsValue('')]).toEqual([true, true, true, true, true, false, false]);
  });
  it('handles wrong and missing arguments without throwing', () => {
    expect(EXCEL.VLOOKUP('x', [['a', 1]], 5, false)).toBe('#REF!');
    expect(EXCEL.VLOOKUP('x', [['a', 1]])).toBe('#N/A');
    expect(EXCEL.DATE('x', 1, 1)).toBe('#VALUE!');
    expect(EXCEL.DATEDIF(45351, 45000, 'D')).toBe('#NUM!');
    expect(EXCEL.IRR([[1, 2, 3]])).toBe('#NUM!');
    expect(EXCEL.PMT(0.05, 0, 100)).toBe('#NUM!');
    expect(EXCEL.MODE(1, 2, 3)).toBe('#N/A');
    expect(EXCEL.STDEV(5)).toBe('#DIV/0!');
    expect(EXCEL.INDEX([[1, 2], [3, 4]], 3, 1)).toBe('#REF!');
    expect(EXCEL['NETWORKDAYS.INTL'](45351, 45360, '1111111')).toBe('#VALUE!');
    expect(EXCEL.RATE(48, -200, 8000)).toBeCloseTo(0.0077014725, 8);
    expect(EXCEL.XLOOKUP('b', [['a', 'b', 'c']], [[1, 2, 3]])).toBe(2);
    expect(EXCEL.SWITCH('#N/A', 1, 2)).toBe('#N/A');
  });
  it('checks names the way Excel does', () => {
    expect(['TaxRate', '_x', 'Sales.2024', 'A1', 'XFD10', 'my name', '1st', 'TRUE', 'R'].map(validName)).toEqual([true, true, true, false, false, false, false, false, false]);
  });
});
