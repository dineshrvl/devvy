import { FileText, Download, Minimize2, Stamp, Combine } from 'lucide-react';
import { Window, cn } from '../ui';

const NW = 120, NH = 48;
const NODES = [
  { id: 'in', x: 12, y: 90, title: 'Input files', sub: '12 invoices (.pdf)', icon: FileText, tone: 'text-info' },
  { id: 'merge', x: 150, y: 36, title: 'Merge PDFs', sub: 'by file name', icon: Combine, tone: 'text-accent' },
  { id: 'compress', x: 288, y: 8, title: 'Compress', sub: 'ebook quality', icon: Minimize2, tone: 'text-accent' },
  { id: 'stamp', x: 288, y: 132, title: 'Watermark', sub: '“PAID”, 30% opacity', icon: Stamp, tone: 'text-warn' },
  { id: 'out', x: 424, y: 70, title: 'Download', sub: 'invoices-q3.pdf', icon: Download, tone: 'text-ok' },
];
const EDGES: [string, string][] = [['in', 'merge'], ['merge', 'compress'], ['merge', 'stamp'], ['compress', 'out'], ['stamp', 'out']];

/** Workflows: chain tools into a pipeline on a canvas. One SVG coordinate space, so it scales as a whole. */
export function WorkflowMock() {
  const at = (id: string) => NODES.find((n) => n.id === id)!;
  return (
    <Window title="Workflow — Monthly invoices">
      <div className="relative bg-canvas dots">
        <svg viewBox="0 0 556 196" className="block w-full" aria-hidden>
          {EDGES.map(([a, b]) => {
            const s = at(a), t = at(b);
            const x1 = s.x + NW, y1 = s.y + NH / 2, x2 = t.x, y2 = t.y + NH / 2, mx = (x1 + x2) / 2;
            return <path key={a + b} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} fill="none" className="stroke-accent flow-dash" strokeWidth="2" />;
          })}
          {NODES.map((n) => (
            <g key={n.id}>
              <foreignObject x={n.x} y={n.y} width={NW} height={NH}>
                <div className="h-full rounded-lg border border-line-strong bg-panel px-2.5 py-2 shadow-sm">
                  <div className="flex items-center gap-1.5">
                    <n.icon size={12} className={cn('shrink-0', n.tone)} />
                    <span className="truncate text-[11px] font-semibold text-fg">{n.title}</span>
                  </div>
                  <div className="mt-1 truncate text-[9.5px] text-fg-subtle">{n.sub}</div>
                </div>
              </foreignObject>
              <circle cx={n.x} cy={n.y + NH / 2} r="4" className="fill-panel stroke-accent" strokeWidth="1.5" />
              <circle cx={n.x + NW} cy={n.y + NH / 2} r="4" className="fill-accent" />
            </g>
          ))}
        </svg>
        <div className="flex flex-wrap items-center gap-2 border-t border-line bg-panel px-3 py-2 text-2xs">
          <span className="flex items-center gap-1.5 font-medium text-ok"><span className="h-1.5 w-1.5 rounded-full bg-ok" />Finished in 1.8 s</span>
          <span className="text-fg-subtle">5 steps · 12 files in · 1 file out · ran on this device</span>
          <span className="ml-auto rounded-md bg-accent px-2 py-1 font-semibold text-accent-fg">Run again</span>
        </div>
      </div>
    </Window>
  );
}
