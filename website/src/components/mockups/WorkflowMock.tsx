import { useState } from 'react';
import { Braces, Combine, Download, FileSpreadsheet, FileText, GitBranch, Globe, Minimize2, Send, Server, Siren, Sparkles, Stamp, Terminal, ThumbsUp, type LucideIcon } from 'lucide-react';
import { Window, cn } from '../ui';

const NW = 120, NH = 48;
interface Node { id: string; x: number; y: number; title: string; sub: string; icon: LucideIcon; tone: string }
interface Example { id: string; tab: string; title: string; nodes: Node[]; edges: [string, string][]; status: string; detail: string }

/** The same workflows as the app's templates (studio/src/workflows/templates.ts). */
const EXAMPLES: Example[] = [
  {
    id: 'apis-ai', tab: 'APIs + AI + Python', title: 'Workflow — Morning briefing',
    nodes: [
      { id: 'weather', x: 12, y: 8, title: 'Weather', sub: 'open-meteo.com', icon: Send, tone: 'text-info' },
      { id: 'country', x: 12, y: 74, title: 'Countries', sub: 'restcountries.com', icon: Globe, tone: 'text-info' },
      { id: 'rates', x: 12, y: 140, title: 'FX rates', sub: 'open.er-api.com', icon: Send, tone: 'text-info' },
      { id: 'js', x: 150, y: 74, title: 'JavaScript', sub: 'merge and reshape', icon: Braces, tone: 'text-warn' },
      { id: 'ai', x: 288, y: 74, title: 'AI', sub: 'summarise the day', icon: Sparkles, tone: 'text-accent' },
      { id: 'py', x: 424, y: 74, title: 'Python', sub: 'stats, save CSV', icon: Terminal, tone: 'text-warn' },
    ],
    edges: [['weather', 'js'], ['country', 'js'], ['rates', 'js'], ['js', 'ai'], ['ai', 'py']],
    status: 'Finished in 3.4 s', detail: '3 API calls at once · code between steps · ran on this device',
  },
  {
    id: 'api-python', tab: 'API → Python → CSV', title: 'Workflow — Weekly forecast',
    nodes: [
      { id: 'in', x: 12, y: 74, title: 'Input', sub: 'city = Chennai', icon: FileText, tone: 'text-info' },
      { id: 'http', x: 150, y: 74, title: 'API request', sub: '7-day forecast JSON', icon: Send, tone: 'text-info' },
      { id: 'py', x: 288, y: 74, title: 'Python', sub: 'min, max, rainy days', icon: Terminal, tone: 'text-warn' },
      { id: 'csv', x: 424, y: 30, title: 'Save CSV', sub: 'forecast.csv', icon: FileSpreadsheet, tone: 'text-ok' },
      { id: 'table', x: 424, y: 118, title: 'Table', sub: 'preview in the app', icon: Download, tone: 'text-ok' },
    ],
    edges: [['in', 'http'], ['http', 'py'], ['py', 'csv'], ['py', 'table']],
    status: 'Finished in 1.2 s', detail: 'your own Python and packages · or the one built in',
  },
  {
    id: 'ssh', tab: 'SSH health check', title: 'Workflow — Server disk check',
    nodes: [
      { id: 'ssh', x: 12, y: 74, title: 'SSH command', sub: 'uptime && df -hP', icon: Server, tone: 'text-info' },
      { id: 'parse', x: 150, y: 74, title: 'JavaScript', sub: 'parse disk usage', icon: Braces, tone: 'text-warn' },
      { id: 'if', x: 288, y: 74, title: 'If / else', sub: 'any disk over 90%?', icon: GitBranch, tone: 'text-accent' },
      { id: 'alert', x: 424, y: 22, title: 'Alert', sub: '/var is 93% full', icon: Siren, tone: 'text-danger' },
      { id: 'ok', x: 424, y: 126, title: 'All good', sub: 'uptime 41 days', icon: ThumbsUp, tone: 'text-ok' },
    ],
    edges: [['ssh', 'parse'], ['parse', 'if'], ['if', 'alert'], ['if', 'ok']],
    status: 'Finished in 0.9 s', detail: 'keys and passwords stay in secret variables',
  },
  {
    id: 'pdf', tab: 'PDF invoices', title: 'Workflow — Monthly invoices',
    nodes: [
      { id: 'in', x: 12, y: 74, title: 'Input files', sub: '12 invoices (.pdf)', icon: FileText, tone: 'text-info' },
      { id: 'merge', x: 150, y: 74, title: 'Merge PDFs', sub: 'by file name', icon: Combine, tone: 'text-accent' },
      { id: 'compress', x: 288, y: 22, title: 'Compress', sub: 'ebook quality', icon: Minimize2, tone: 'text-accent' },
      { id: 'stamp', x: 288, y: 126, title: 'Watermark', sub: '“PAID”, 30% opacity', icon: Stamp, tone: 'text-warn' },
      { id: 'out', x: 424, y: 74, title: 'Download', sub: 'invoices-q3.pdf', icon: Download, tone: 'text-ok' },
    ],
    edges: [['in', 'merge'], ['merge', 'compress'], ['merge', 'stamp'], ['compress', 'out'], ['stamp', 'out']],
    status: 'Finished in 1.8 s', detail: '12 files in · 1 file out · ran on this device',
  },
];

/** Workflows: chain APIs, code, AI, SSH and tools on a canvas. One SVG coordinate space, so it scales as a whole. */
export function WorkflowMock() {
  const [pick, setPick] = useState(EXAMPLES[0].id);
  const ex = EXAMPLES.find((e) => e.id === pick) ?? EXAMPLES[0];
  const at = (id: string) => ex.nodes.find((n) => n.id === id)!;
  return (
    <Window title={ex.title}>
      <div className="flex gap-1 overflow-x-auto border-b border-line bg-panel px-2 py-1.5" role="tablist" aria-label="Example workflows">
        {EXAMPLES.map((e) => (
          <button key={e.id} type="button" role="tab" aria-selected={e.id === pick} onClick={() => setPick(e.id)}
            className={cn('whitespace-nowrap rounded-md px-2 py-1 text-2xs font-medium', e.id === pick ? 'bg-accent/15 text-accent' : 'text-fg-muted hover:bg-hover hover:text-fg')}>
            {e.tab}
          </button>
        ))}
      </div>
      <div className="relative bg-canvas dots">
        <svg key={ex.id} viewBox="0 0 556 196" className="block w-full" role="img" aria-label={`${ex.title}: ${ex.nodes.map((n) => n.title).join(', ')}`}>
          {ex.edges.map(([a, b]) => {
            const s = at(a), t = at(b);
            const x1 = s.x + NW, y1 = s.y + NH / 2, x2 = t.x, y2 = t.y + NH / 2, mx = (x1 + x2) / 2;
            return <path key={a + b} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} fill="none" className="stroke-accent flow-dash" strokeWidth="2" />;
          })}
          {ex.nodes.map((n) => (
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
          <span className="flex items-center gap-1.5 font-medium text-ok"><span className="h-1.5 w-1.5 rounded-full bg-ok" />{ex.status}</span>
          <span className="text-fg-subtle">{ex.detail}</span>
          <span className="ml-auto rounded-md bg-accent px-2 py-1 font-semibold text-accent-fg">Run again</span>
        </div>
      </div>
    </Window>
  );
}
