import { useState } from 'react';
import { Window, cn } from '../ui';

const ROWS = [
  { region: 'North', price: 24 },
  { region: 'South', price: 24 },
  { region: 'East', price: 26 },
  { region: 'West', price: 22 },
  { region: 'Online', price: 19 },
];
const COLS = ['A', 'B', 'C', 'D'];
const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

/** SheetVue: an Excel-style grid with live formulas and a chart. The Units column is editable. */
export function SheetMock() {
  const [units, setUnits] = useState([420, 310, 505, 280, 640]);
  const [sel, setSel] = useState('D7');
  const rev = ROWS.map((r, i) => r.price * units[i]);
  const total = rev.reduce((a, b) => a + b, 0);
  const max = Math.max(...rev);
  const formula: Record<string, string> = {
    D7: '=SUM(D2:D6)', B7: '=SUM(B2:B6)', C7: '=AVERAGE(C2:C6)',
    ...Object.fromEntries(ROWS.map((_, i) => [`D${i + 2}`, `=B${i + 2}*C${i + 2}`])),
    ...Object.fromEntries(ROWS.map((_, i) => [`B${i + 2}`, String(units[i])])),
  };
  const cell = (id: string, content: React.ReactNode, cls?: string) => (
    <td key={id} onClick={() => setSel(id)}
      className={cn('h-7 cursor-cell border-b border-r border-line px-2 text-right tabular-nums', sel === id && 'outline outline-2 -outline-offset-2 outline-accent', cls)}>{content}</td>
  );
  return (
    <Window title="Q3 sales.xlsx — SheetVue">
      <div className="flex items-center gap-2 border-b border-line bg-panel px-2 py-1.5 text-xs">
        <span className="w-10 rounded border border-line bg-raised px-1.5 py-0.5 text-center font-mono text-2xs text-fg-muted">{sel}</span>
        <span className="font-serif italic text-fg-subtle">fx</span>
        <span className="min-w-0 flex-1 truncate rounded border border-line bg-canvas px-2 py-0.5 font-mono text-2xs text-fg">{formula[sel] ?? ''}</span>
      </div>
      <div className="grid gap-0 sm:grid-cols-[1fr_200px]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[340px] border-collapse text-xs">
            <thead>
              <tr className="bg-raised text-2xs text-fg-subtle">
                <th className="w-8 border-b border-r border-line" />
                {COLS.map((c) => <th key={c} className="h-6 border-b border-r border-line font-medium">{c}</th>)}
              </tr>
            </thead>
            <tbody>
              <tr className="font-semibold text-fg">
                <td className="border-b border-r border-line bg-raised text-center text-2xs text-fg-subtle">1</td>
                <td className="border-b border-r border-line px-2">Region</td>
                <td className="border-b border-r border-line px-2 text-right">Units</td>
                <td className="border-b border-r border-line px-2 text-right">Price</td>
                <td className="border-b border-r border-line px-2 text-right">Revenue</td>
              </tr>
              {ROWS.map((r, i) => (
                <tr key={r.region}>
                  <td className="border-b border-r border-line bg-raised text-center text-2xs text-fg-subtle">{i + 2}</td>
                  <td className="border-b border-r border-line px-2 text-fg-muted">{r.region}</td>
                  {cell(`B${i + 2}`, (
                    <input type="number" min={0} max={9999} value={units[i]} aria-label={`Units for ${r.region}`}
                      onFocus={() => setSel(`B${i + 2}`)}
                      onChange={(e) => { const n = Math.max(0, Math.min(9999, Number(e.target.value) || 0)); setUnits(units.map((u, j) => (j === i ? n : u))); }}
                      className="w-full bg-transparent text-right text-info focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" />
                  ))}
                  {cell(`C${i + 2}`, money(r.price), 'text-fg-muted')}
                  {cell(`D${i + 2}`, money(rev[i]), 'text-fg')}
                </tr>
              ))}
              <tr className="bg-accent/5 font-semibold">
                <td className="border-r border-line bg-raised text-center text-2xs text-fg-subtle">7</td>
                <td className="border-r border-line px-2">Total</td>
                {cell('B7', units.reduce((a, b) => a + b, 0))}
                {cell('C7', money(ROWS.reduce((a, r) => a + r.price, 0) / ROWS.length))}
                {cell('D7', money(total), 'text-accent')}
              </tr>
            </tbody>
          </table>
        </div>
        <div className="border-t border-line p-3 sm:border-l sm:border-t-0">
          <div className="text-2xs font-medium text-fg-muted">Revenue by region</div>
          <svg viewBox="0 0 180 120" className="mt-2 w-full" aria-hidden>
            {[0, 1, 2, 3].map((g) => <line key={g} x1="0" x2="180" y1={10 + g * 30} y2={10 + g * 30} className="stroke-line" strokeWidth="1" />)}
            {rev.map((v, i) => {
              const h = max ? (v / max) * 96 : 0;
              return <rect key={i} x={10 + i * 34} y={100 - h} width="22" height={h} rx="3" className="fill-accent transition-all duration-300" opacity={0.55 + (v / (max || 1)) * 0.45} />;
            })}
          </svg>
          <div className="mt-1 flex justify-between px-1 text-[9px] text-fg-subtle">{ROWS.map((r) => <span key={r.region}>{r.region.slice(0, 2)}</span>)}</div>
        </div>
      </div>
      <div className="flex gap-px border-t border-line bg-raised px-2 text-2xs">
        {['Summary', 'Raw data', 'Pivot'].map((s, i) => <span key={s} className={cn('px-3 py-1.5', i === 0 ? 'bg-panel font-medium text-accent' : 'text-fg-subtle')}>{s}</span>)}
      </div>
    </Window>
  );
}
