import { beforeAll, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { createGridForTests, loadEngineForTests, wait } from './_sheet-harness';
import { readDelimited } from '@/sheet/delimited';
import { emptySheet } from '@/sheet/model';
import { writeXlsx } from '@/sheet/xlsx-write';
beforeAll(() => { loadEngineForTests(); }, 60000);
it('probe', async () => {
  const w = window as any; const L = () => w.luckysheet;
  const { sheet } = readDelimited('region,product,qty\nN,pen,2\nS,pen,3\nN,ink,5\nS,ink,1\n', 'Data');
  (sheet as any).dvCharts = [{ id: 'c1' }];
  const two = emptySheet('Two', 1); two.celldata = [{ r: 0, c: 0, v: { v: 5, m: '5', ct: { fa: 'General', t: 'n' } } }]; (two as any).dvCharts = [{ id: 'c2' }];
  await createGridForTests([sheet, two]);
  const out: any[] = [];
  const files = L().getluckysheetfile();
  out.push(['keys', files.map((f: any) => [f.dvCharts, !!f.data, f.load, f.celldata?.length])]);
  files[0].dvCharts.push({ id: 'x' });
  L().setRangeShow('A1:C5'); w.$('#luckysheet-pivot-btn-title').click(); await wait(300);
  const f2 = L().getluckysheetfile();
  const pv = f2.find((x: any) => x.isPivotTable);
  out.push(['pivot', pv?.name, pv?.data?.slice(0, 6).map((r: any) => r.slice(0, 4).map((c: any) => c?.v ?? null)), Object.keys(pv?.pivotTable ?? {})]);
  out.push(['still', f2[0].dvCharts?.length, L().getRange()]);
  // styles through SheetJS for xls / ods
  const st = { ...sheet, celldata: [...sheet.celldata!] } as any;
  st.celldata[0] = { r: 0, c: 0, v: { v: 'region', m: 'region', bl: 1, it: 1, bg: '#FFFF00', fc: '#FF0000', fs: 14, ht: 0, ct: { fa: 'General', t: 'g' } } };
  st.config = { borderInfo: [{ rangeType: 'range', borderType: 'border-all', style: 1, color: '#000000', range: [{ row: [0, 1], column: [0, 1] }] }] };
  const wb = XLSX.read(writeXlsx([st]), { type: 'array', cellStyles: true });
  for (const bt of ['xls', 'ods', 'biff5'] as const) {
    try {
      const bytes = XLSX.write(wb, { type: 'array', bookType: bt as any, cellStyles: true });
      const back = XLSX.read(bytes, { type: 'array', cellStyles: true, cellNF: true });
      out.push([bt, back.Sheets.Data.A1, back.Sheets.Data['!cols']?.[0], Object.keys(back).join(',')]);
    } catch (e) { out.push([bt, String(e)]); }
  }
  out.push(['xlsx A1 via sheetjs', wb.Sheets.Data.A1]);
  writeFileSync('/private/tmp/claude-501/s/527362809885/scratchpad/probe.txt', out.map((o) => JSON.stringify(o)).join('\n'));
}, 60000);
