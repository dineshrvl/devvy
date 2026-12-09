/** File and sheet naming helpers and the Sheets option, shared by the Excel tools' definitions without loading _excel.ts. */
export const baseName = (name: string) => name.replace(/\.[^.]+$/, '');
export const SHEET_OPTIONS = [
  { id: 'sheets', label: 'Sheets', kind: 'select' as const, default: 'first', choices: [{ value: 'first', label: 'First sheet' }, { value: 'all', label: 'All sheets' }, { value: 'named', label: 'One sheet by name or number' }] },
  { id: 'sheetName', label: 'Sheet name or number', kind: 'text' as const, default: '', placeholder: 'Sales or 2', showIf: (o: Record<string, any>) => o.sheets === 'named', help: 'The name on the sheet tab, or its position counting from 1.' },
];
