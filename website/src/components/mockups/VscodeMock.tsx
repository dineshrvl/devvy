import { useEffect, useState } from 'react';
import { Files, Search, GitBranch, Puzzle, Play } from 'lucide-react';
import { cn } from '../ui';

const MINIFIED = '{"user":{"id":42,"roles":["admin","dev"]},"active":true}';
const FORMATTED = ['{', '  "user": {', '    "id": 42,', '    "roles": ["admin", "dev"]', '  },', '  "active": true', '}'];
const PICKS = ['JSON Formatter', 'JSON to YAML', 'JSON to TypeScript', 'Base64 Encode', 'JWT Decoder'];

/**
 * Run a tool on the selection in VS Code. Steps through: selected → tool picker → replaced.
 * Static until the visitor presses the button, so it never moves on its own.
 */
export function VscodeMock() {
  const [step, setStep] = useState(0);
  const [pick, setPick] = useState(0);
  useEffect(() => { if (step !== 1) setPick(0); }, [step]);
  const next = () => setStep((s) => (s + 1) % 3);
  return (
    <div className="overflow-hidden rounded-xl bg-[#1f1f1f] text-[#cccccc] shadow-window" role="img" aria-label="Illustration: running a Devvy tool on a selection in VS Code">
      <div className="flex h-8 items-center gap-2 border-b border-black/40 bg-[#181818] px-3 text-[10px] text-[#9d9d9d]">
        <div className="flex gap-1.5" aria-hidden><span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" /><span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" /><span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" /></div>
        <span className="mx-auto">payload.json — my-service — Visual Studio Code</span>
      </div>
      <div className="flex h-[300px]">
        <div className="flex w-10 shrink-0 flex-col items-center gap-4 bg-[#181818] pt-3 text-[#858585]" aria-hidden>
          <Files size={17} /><Search size={17} /><GitBranch size={17} /><Puzzle size={17} />
          <img src="/logo.png" alt="" width={18} height={18} className="rounded opacity-90" />
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="flex h-8 items-center border-b border-black/30 bg-[#181818] text-[11px]">
            <span className="flex h-full items-center border-t border-t-[#0078d4] bg-[#1f1f1f] px-3 text-white">payload.json</span>
          </div>
          <div className="p-3 font-mono text-[11.5px] leading-[19px]">
            {step < 2 ? (
              <div className="flex gap-4"><span className="w-4 text-right text-[#6e7681]">1</span>
                <span className="break-all"><span className={cn(step >= 0 && 'bg-[#264f78]')}>{MINIFIED}</span></span>
              </div>
            ) : FORMATTED.map((l, i) => (
              <div key={i} className="flex gap-4"><span className="w-4 text-right text-[#6e7681]">{i + 1}</span>
                <span className="whitespace-pre">{l.split(/("[^"]*")/).map((s, j) => s.startsWith('"') ? <span key={j} className={s.endsWith('":') || l.includes(`${s}:`) ? 'text-[#9cdcfe]' : 'text-[#ce9178]'}>{s}</span> : <span key={j} className={/\d|true/.test(s) ? 'text-[#b5cea8]' : ''}>{s}</span>)}</span>
              </div>
            ))}
          </div>
          {step === 1 && (
            <div className="absolute left-1/2 top-2 w-[88%] max-w-[380px] -translate-x-1/2 overflow-hidden rounded-md border border-[#454545] bg-[#252526] shadow-2xl">
              <div className="m-1.5 rounded border border-[#0078d4] bg-[#3c3c3c] px-2 py-1 text-[11px] text-white">json<span className="caret" /></div>
              <div className="px-1 pb-1">
                {PICKS.map((p, i) => (
                  <div key={p} onMouseEnter={() => setPick(i)} className={cn('flex items-center justify-between rounded px-2 py-1 text-[11px]', i === pick ? 'bg-[#04395e] text-white' : '')}>
                    <span>{p}</span><span className="text-[10px] text-[#8b8b8b]">Devvy · Data</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {step === 2 && (
            <div className="absolute bottom-3 right-3 rounded-md border border-[#454545] bg-[#252526] px-3 py-2 text-[11px] shadow-xl">
              <span className="text-[#89d185]">✓</span> {PICKS[pick]} · replaced the selection · 3 ms
            </div>
          )}
        </div>
      </div>
      <div className="flex h-10 items-center gap-3 border-t border-black/40 bg-[#181818] px-3 text-[11px]">
        <button type="button" onClick={next} className="flex items-center gap-1.5 rounded bg-[#0078d4] px-2.5 py-1 font-medium text-white hover:bg-[#026ec1]">
          <Play size={11} />{step === 0 ? 'Press Ctrl+Alt+D' : step === 1 ? 'Pick the tool' : 'Start over'}
        </button>
        <span className="truncate text-[#9d9d9d]">{['Select text, then run a tool on it', 'Search 140+ text tools that run in the editor', 'Result written back. Nothing left your machine.'][step]}</span>
      </div>
    </div>
  );
}
