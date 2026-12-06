import { ArrowRight, CircleCheck, Loader } from 'lucide-react';
import { Window, cn } from '../ui';

const FILES = [
  { from: 'Board deck.pptx', to: 'PDF', tone: 'bg-orange-500', state: 'done', size: '4.2 MB → 1.1 MB' },
  { from: 'Budget 2027.xlsx', to: 'CSV', tone: 'bg-emerald-600', state: 'done', size: '3 sheets → 3 files' },
  { from: 'Proposal.docx', to: 'PDF', tone: 'bg-blue-600', state: 'done', size: '12 pages' },
  { from: 'Scanned form.pdf', to: 'DOCX', tone: 'bg-red-600', state: 'run', size: 'Reading pages…' },
  { from: 'Survey.csv', to: 'XLSX', tone: 'bg-emerald-600', state: 'wait', size: 'Queued' },
];

/** Office conversions: a batch of documents converted in one go. */
export function OfficeMock() {
  return (
    <Window title="Office — Convert documents">
      <div className="p-4">
        <div className="rounded-lg border-2 border-dashed border-line-strong bg-canvas px-4 py-5 text-center">
          <div className="text-xs font-medium text-fg">Drop Word, Excel, PowerPoint, PDF or CSV files</div>
          <div className="mt-1 text-2xs text-fg-subtle">Pick the output for each, or one for all</div>
        </div>
        <ul className="mt-3 divide-y divide-line overflow-hidden rounded-lg border border-line bg-panel">
          {FILES.map((f) => (
            <li key={f.from} className="flex items-center gap-3 px-3 py-2.5">
              <span className={cn('flex h-7 w-6 shrink-0 items-center justify-center rounded-sm text-[8px] font-bold uppercase text-white', f.tone)}>{f.from.split('.').pop()!.slice(0, 4)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium text-fg">{f.from}</span>
                <span className="block truncate text-[10px] text-fg-subtle">{f.size}</span>
              </span>
              <ArrowRight size={12} className="shrink-0 text-fg-subtle" />
              <span className="w-11 shrink-0 rounded border border-line bg-raised py-0.5 text-center font-mono text-[10px] font-semibold text-fg">{f.to}</span>
              <span className="w-4 shrink-0">
                {f.state === 'done' && <CircleCheck size={15} className="text-ok" />}
                {f.state === 'run' && <Loader size={15} className="animate-spin text-accent" />}
                {f.state === 'wait' && <span className="block h-3 w-3 rounded-full border border-line-strong" />}
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex items-center justify-between text-2xs text-fg-subtle">
          <span>3 of 5 done</span>
          <span className="rounded-md bg-accent px-2.5 py-1 font-semibold text-accent-fg">Download all (.zip)</span>
        </div>
      </div>
    </Window>
  );
}
