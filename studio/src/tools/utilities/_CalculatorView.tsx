import { useEffect, useMemo, useRef, useState } from 'react';
import { Panel, PanelGroup } from '~/components/panels';
import type { ToolViewProps } from '~/core/types';
import { Button, Empty, IconButton, Segmented } from '~/components/ui';
import { Handle, PaneHead } from '~/workbench/Workbench';
import { cn, copyText, downloadText } from '~/lib/util';
import { createEngine } from './_calcEngine';
import GraphPane, { type GraphState } from './_GraphPane';
import { screenStart, useScreenState } from '~/state/screenState';

const EXAMPLES: { group: string; items: [string, string][] }[] = [
  { group: 'Complex numbers', items: [['(2 + 3i) * (1 - i)', 'Multiply'], ['sqrt(-9)', 'Root of a negative'], ['abs(3 + 4i)', 'Modulus'], ['arg(1 + i)', 'Argument, in radians'], ['conj(2 - 5i)', 'Conjugate'], ['e^(i * pi)', "Euler's identity"]] },
  { group: 'Matrices', items: [['A = [1, 2; 3, 4]', 'Store a matrix (rows split by ;)'], ['det(A)', 'Determinant'], ['inv(A)', 'Inverse'], ['A * [5; 6]', 'Multiply by a column'], ["A'", 'Transpose'], ['lusolve(A, [5; 6])', 'Solve A x = b'], ['eigs(A).values', 'Eigenvalues'], ['cross([1, 0, 0], [0, 1, 0])', 'Cross product']] },
  { group: 'Units', items: [['5 km + 300 m', 'Add lengths'], ['90 km/h to m/s', 'Convert speed'], ['72 degF to degC', 'Temperature'], ['2 kW * 3 h to kWh', 'Energy'], ['80 kg * 9.81 m/s^2 to N', 'Force'], ['1.5 GB / (20 Mb/s) to minute', 'Download time'], ['sin(30 deg)', 'An angle with its unit']] },
  { group: 'Functions and statistics', items: [['f(x) = x^2 + 2x + 1', 'Define a function'], ['f(3)', 'Use it'], ['mean(4, 8, 15, 16, 23, 42)', 'Mean'], ['std([4, 8, 15, 16, 23, 42])', 'Standard deviation'], ['median([3, 1, 4, 1, 5])', 'Median'], ['gcd(84, 36)', 'Greatest common divisor'], ['combinations(52, 5)', 'Ways to choose']] },
  { group: 'Other bases and numbers', items: [['0xff + 0b1010', 'Hex and binary input'], ['hex(255)', 'To hex'], ['bin(10)', 'To binary'], ['1/3 + 1/6', 'Decimals'], ['fraction(0.375)', 'As a fraction'], ['bignumber(2)^200', 'Exact large powers'], ['12!', 'Factorial']] },
];

interface HistoryItem { id: number; expr: string; result: string; error?: boolean }
const KEY = 'devvy:calculator:';
const load = <T,>(k: string, fallback: T): T => { try { const v = localStorage.getItem(KEY + k); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; } };
const save = (k: string, v: unknown) => { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };

/** What a tab of the calculator saves to a collection (state/screenState.ts). */
interface CalcState { expr: string; degrees: boolean; pane: 'calc' | 'graph'; history: HistoryItem[]; vars: { name: string; value: string }[]; graph?: GraphState }
/** The parts of a saved state that have the right shape. */
function cleanStart(raw: Record<string, unknown> | undefined): Partial<CalcState> | undefined {
  if (!raw) return undefined;
  const out: Partial<CalcState> = {};
  if (typeof raw.expr === 'string') out.expr = raw.expr;
  if (typeof raw.degrees === 'boolean') out.degrees = raw.degrees;
  if (raw.pane === 'calc' || raw.pane === 'graph') out.pane = raw.pane;
  if (Array.isArray(raw.history)) out.history = raw.history.filter((h): h is HistoryItem => !!h && typeof h.expr === 'string' && typeof h.result === 'string').map((h, i) => ({ ...h, id: typeof h.id === 'number' ? h.id : i }));
  if (Array.isArray(raw.vars)) out.vars = raw.vars.filter((v): v is CalcState['vars'][number] => !!v && typeof v.name === 'string' && typeof v.value === 'string');
  if (raw.graph && typeof raw.graph === 'object') out.graph = raw.graph as GraphState;
  return out;
}

type Key = { label: string; insert?: string; act?: 'eq' | 'clear' | 'back' | 'mc' | 'mr' | 'm+' | 'm-'; tone?: 'num' | 'op' | 'fn' | 'eq' | 'warn'; tip?: string; span?: number };
const KEYS: Key[] = [
  { label: 'sin', insert: 'sin(', tone: 'fn' }, { label: 'cos', insert: 'cos(', tone: 'fn' }, { label: 'tan', insert: 'tan(', tone: 'fn' }, { label: 'ln', insert: 'log(', tone: 'fn', tip: 'Natural logarithm' }, { label: 'log', insert: 'log10(', tone: 'fn', tip: 'Logarithm base 10' }, { label: '√', insert: 'sqrt(', tone: 'fn', tip: 'Square root' },
  { label: 'sin⁻¹', insert: 'asin(', tone: 'fn' }, { label: 'cos⁻¹', insert: 'acos(', tone: 'fn' }, { label: 'tan⁻¹', insert: 'atan(', tone: 'fn' }, { label: 'x²', insert: '^2', tone: 'fn' }, { label: 'xʸ', insert: '^', tone: 'fn', tip: 'Power' }, { label: 'n!', insert: '!', tone: 'fn', tip: 'Factorial' },
  { label: 'π', insert: 'pi', tone: 'fn' }, { label: 'e', insert: 'e', tone: 'fn' }, { label: 'nCr', insert: 'combinations(', tone: 'fn', tip: 'Combinations: nCr(n, r)' }, { label: 'nPr', insert: 'permutations(', tone: 'fn', tip: 'Permutations: nPr(n, r)' }, { label: '|x|', insert: 'abs(', tone: 'fn', tip: 'Absolute value' }, { label: 'mod', insert: ' mod ', tone: 'fn', tip: 'Remainder' },
  { label: 'MC', act: 'mc', tone: 'fn', tip: 'Clear memory' }, { label: 'MR', act: 'mr', tone: 'fn', tip: 'Recall memory' }, { label: 'M+', act: 'm+', tone: 'fn', tip: 'Add the result to memory' }, { label: 'M−', act: 'm-', tone: 'fn', tip: 'Subtract the result from memory' }, { label: '(', insert: '(', tone: 'op' }, { label: ')', insert: ')', tone: 'op' },
  { label: '7', insert: '7' }, { label: '8', insert: '8' }, { label: '9', insert: '9' }, { label: '÷', insert: ' / ', tone: 'op' }, { label: 'AC', act: 'clear', tone: 'warn', tip: 'Clear the entry' }, { label: '⌫', act: 'back', tone: 'warn', tip: 'Delete one character' },
  { label: '4', insert: '4' }, { label: '5', insert: '5' }, { label: '6', insert: '6' }, { label: '×', insert: ' * ', tone: 'op' }, { label: '%', insert: '%', tone: 'op', tip: 'Percent' }, { label: 'ans', insert: 'ans', tone: 'op', tip: 'Previous result' },
  { label: '1', insert: '1' }, { label: '2', insert: '2' }, { label: '3', insert: '3' }, { label: '−', insert: ' - ', tone: 'op' }, { label: ',', insert: ', ', tone: 'op', tip: 'Separates function arguments' }, { label: 'x =', insert: ' = ', tone: 'op', tip: 'Store in a variable: x = 5' },
  { label: '0', insert: '0' }, { label: '.', insert: '.' }, { label: 'EE', insert: 'e', tip: 'Times ten to the power: 3e8' }, { label: '+', insert: ' + ', tone: 'op' }, { label: '=', act: 'eq', tone: 'eq', span: 2 },
];
const TONES: Record<string, string> = {
  num: 'bg-raised text-fg hover:bg-hover text-[15px] font-medium',
  op: 'bg-raised/60 text-fg hover:bg-hover text-[13px]',
  fn: 'bg-canvas text-fg-muted hover:bg-hover hover:text-fg text-xs',
  warn: 'bg-raised/60 text-danger hover:bg-danger/10 text-xs font-medium',
  eq: 'bg-accent text-accent-fg hover:brightness-110 text-base font-semibold',
};

export default function CalculatorView({ entry, tabId }: ToolViewProps) {
  const engine = useMemo(() => createEngine(), []);
  // A tab opened from a saved item (or a copy of a tab) starts from its state; otherwise from this device's.
  const [start] = useState(() => cleanStart(screenStart(tabId)));
  const [expr, setExpr] = useState(() => start?.expr ?? '');
  const [degrees, setDegrees] = useState<boolean>(() => start?.degrees ?? load('deg', true));
  const [history, setHistory] = useState<HistoryItem[]>(() => start?.history ?? load('history', []));
  const [error, setError] = useState('');
  const [side, setSide] = useState<'history' | 'vars' | 'examples'>('history');
  const [pane, setPane] = useState<'calc' | 'graph'>(() => start?.pane ?? (load<string>('pane', 'calc') === 'graph' ? 'graph' : 'calc'));
  const [graph, setGraph] = useState<GraphState | undefined>(() => start?.graph);
  const [version, setVersion] = useState(0);
  const [, bumpOnly] = useState(0);
  const bump = (f: (n: number) => number) => { bumpOnly(f); setVersion((n) => n + 1); };
  const [recall, setRecall] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const listEnd = useRef<HTMLDivElement>(null);

  // Restore stored variables once, by replaying their saved text through the evaluator.
  useEffect(() => {
    for (const v of start?.vars ?? load<{ name: string; value: string }[]>('vars', [])) { try { engine.run(`${v.name} = ${v.value}`, false); } catch { /* skip values that no longer parse */ } }
    engine.remove('ans');
    const last = (start?.history ?? load<HistoryItem[]>('history', [])).filter((h) => !h.error).pop();
    if (last) { try { engine.run(last.result, false); } catch { /* not a plain value */ } }
    if (start?.vars) persistVars();
    bump((n) => n + 1);
  }, [engine]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => save('deg', degrees), [degrees]);
  useEffect(() => save('pane', pane), [pane]);
  useEffect(() => { save('history', history.slice(-200)); listEnd.current?.scrollIntoView({ block: 'end' }); }, [history]);
  const persistVars = () => save('vars', engine.vars().filter((v) => v.name !== 'ans' && v.value !== 'function'));

  const preview = useMemo(() => engine.peek(expr, degrees), [engine, expr, degrees, history, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const vars = engine.vars();
  useScreenState(tabId, { expr, degrees, pane, history: history.slice(-200), vars: vars.filter((v) => v.name !== 'ans' && v.value !== 'function'), ...(graph ? { graph } : {}) } satisfies CalcState);
  const memory = vars.find((v) => v.name === 'M');

  const insert = (text: string) => {
    const el = input.current;
    const start = el?.selectionStart ?? expr.length, end = el?.selectionEnd ?? expr.length;
    // After a result, starting with an operator continues from the previous answer.
    const lead = !expr && /^( [-+*/] |\^|!|%)/.test(text) && engine.get('ans') !== undefined ? 'ans' : '';
    const next = expr.slice(0, start) + lead + text + expr.slice(end);
    setExpr(next); setError(''); setRecall(-1);
    requestAnimationFrame(() => { el?.focus(); const p = start + lead.length + text.length; el?.setSelectionRange(p, p); });
  };

  const evaluate = (source = expr) => {
    if (!source.trim()) return;
    try {
      const r = engine.run(source, degrees);
      setHistory((h) => [...h, { id: Date.now() + Math.random(), expr: source.trim(), result: r.text }]);
      setExpr(''); setError(''); setRecall(-1); setVersion((n) => n + 1);
      persistVars();
    } catch (e) { setError((e as Error).message); }
    input.current?.focus();
  };

  const memoryOp = (op: 'mc' | 'mr' | 'm+' | 'm-') => {
    if (op === 'mc') { engine.remove('M'); persistVars(); bump((n) => n + 1); return; }
    if (op === 'mr') { if (memory) insert('M'); else setError('Memory is empty. Use M+ to store a result.'); return; }
    const source = expr.trim() || 'ans';
    try {
      const had = engine.get('ans');
      engine.run(`M = ${memory ? 'M' : '0'} ${op === 'm+' ? '+' : '-'} (${source})`, degrees);
      if (had !== undefined) engine.set('ans', had); else engine.remove('ans');
      persistVars(); setError(''); bump((n) => n + 1);
    } catch (e) { setError(expr.trim() ? (e as Error).message : 'There is no result to store yet.'); }
  };

  const press = (k: Key) => {
    if (k.insert !== undefined) return insert(k.insert);
    switch (k.act) {
      case 'eq': return evaluate();
      case 'clear': setExpr(''); setError(''); input.current?.focus(); return;
      case 'back': {
        const el = input.current, start = el?.selectionStart ?? expr.length, end = el?.selectionEnd ?? expr.length;
        const from = start === end ? Math.max(0, start - 1) : start;
        setExpr(expr.slice(0, from) + expr.slice(end)); setError('');
        requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(from, from); });
        return;
      }
      default: return memoryOp(k.act!);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); evaluate(); }
    else if (e.key === 'Escape' && expr) { e.stopPropagation(); setExpr(''); setError(''); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      if (!history.length) return;
      e.preventDefault();
      const next = e.key === 'ArrowUp' ? (recall < 0 ? history.length - 1 : Math.max(0, recall - 1)) : recall < 0 ? -1 : recall + 1;
      if (next >= history.length || next < 0) { setRecall(-1); setExpr(''); } else { setRecall(next); setExpr(history[next].expr); }
    }
  };

  const historyText = () => history.map((h) => `${h.expr} = ${h.result}`).join('\n');

  return (
    <PanelGroup direction="horizontal" autoSaveId="calculator-view" className="h-full">
      <Panel defaultSize={62} minSize={40}>
        <div className="flex h-full min-h-0 flex-col">
          <PaneHead title="" right={<>
            {memory && <span className="mr-1 font-mono text-2xs text-fg-muted" title="Value in memory">M = {memory.value}</span>}
            <Segmented value={degrees ? 'deg' : 'rad'} onChange={(v) => setDegrees(v === 'deg')} items={[{ value: 'deg', label: 'Degrees' }, { value: 'rad', label: 'Radians' }]} />
          </>}>
            <Segmented value={pane} onChange={setPane} items={[{ value: 'calc', label: 'Calculator' }, { value: 'graph', label: 'Graph' }]} />
          </PaneHead>
          {pane === 'graph' ? <div className="min-h-0 flex-1"><GraphPane engine={engine} degrees={degrees} version={version} start={graph} onState={setGraph} /></div> : <>
          <div className="shrink-0 border-b border-line bg-canvas px-4 py-3">
            <input ref={input} autoFocus value={expr} spellCheck={false} autoComplete="off" aria-label="Expression"
              onChange={(e) => { setExpr(e.target.value); setError(''); setRecall(-1); }} onKeyDown={onKeyDown}
              placeholder="Type an expression, for example 2 * sin(30) + sqrt(16)"
              className="w-full bg-transparent font-mono text-xl text-fg placeholder:text-sm placeholder:text-fg-subtle focus:outline-none" />
            <div className="mt-1 flex h-7 items-center justify-between gap-3">
              {error ? <span className="truncate text-xs text-danger" title={error}>{error}</span>
                : <span className="text-2xs text-fg-subtle">Enter to calculate. Up and down arrows recall earlier entries.</span>}
              {!error && preview && (
                <button type="button" onClick={() => copyText(preview)} title="Click to copy" className="max-w-[60%] shrink-0 truncate font-mono text-lg text-fg-muted hover:text-accent">= {preview}</button>
              )}
            </div>
          </div>
          <div className="min-h-0 flex-1 p-3">
            <div className="mx-auto grid h-full max-h-[560px] max-w-[720px] grid-cols-6 gap-1.5" style={{ gridTemplateRows: 'repeat(8, minmax(28px, 1fr))' }}>
              {KEYS.map((k) => (
                <button key={k.label} type="button" title={k.tip} onClick={() => press(k)} onMouseDown={(e) => e.preventDefault()}
                  style={k.span ? { gridColumn: `span ${k.span}` } : undefined}
                  className={cn('select-none rounded-lg border border-line font-mono transition-colors active:scale-[0.97]', TONES[k.tone ?? 'num'])}>{k.label}</button>
              ))}
            </div>
          </div>
          </>}
        </div>
      </Panel>
      <Handle />
      <Panel defaultSize={38} minSize={22}>
        <div className="flex h-full min-h-0 flex-col">
          <PaneHead title="" right={side === 'history' ? <>
            <IconButton label="Copy all" icon="Copy" disabled={!history.length} onClick={() => copyText(historyText())} />
            <IconButton label="Download history" icon="Download" disabled={!history.length} onClick={() => downloadText(historyText(), 'calculator-history.txt')} />
            <IconButton label="Clear history" icon="Trash2" disabled={!history.length} onClick={() => setHistory([])} />
          </> : side === 'examples' ? null : <IconButton label="Remove all variables" icon="Trash2" disabled={!vars.length} onClick={() => { engine.clear(); persistVars(); bump((n) => n + 1); }} />}>
            <Segmented value={side} onChange={setSide} items={[{ value: 'history', label: `History${history.length ? ` (${history.length})` : ''}` }, { value: 'vars', label: `Variables${vars.length ? ` (${vars.length})` : ''}` }, { value: 'examples', label: 'Examples' }]} />
          </PaneHead>
          <div className="min-h-0 flex-1 overflow-auto scroll-thin">
            {side === 'history' ? (history.length ? <>
              {history.map((h) => (
                <div key={h.id} className="group border-b border-line px-3 py-2 hover:bg-raised/60">
                  <button type="button" title="Use this expression again" onClick={() => { setExpr(h.expr); setError(''); input.current?.focus(); }}
                    className="block w-full truncate text-left font-mono text-xs text-fg-muted hover:text-fg">{h.expr}</button>
                  <div className="flex items-center gap-2">
                    <button type="button" title="Insert this result" onClick={() => insert(h.result)} className="min-w-0 flex-1 truncate text-left font-mono text-[15px] font-medium text-fg hover:text-accent">= {h.result}</button>
                    <IconButton label="Copy result" icon="Copy" size={13} className="opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={() => copyText(h.result)} />
                  </div>
                </div>
              ))}
              <div ref={listEnd} />
            </> : <Empty icon="History" title="No calculations yet" hint="Results are kept here. Click one to reuse it." />)
              : side === 'examples' ? EXAMPLES.map((g) => (
                <div key={g.group} className="border-b border-line px-3 py-2">
                  <div className="eyebrow mb-1">{g.group}</div>
                  {g.items.map(([ex, what]) => (
                    <button key={ex} type="button" title="Put this in the entry line" onClick={() => { setPane('calc'); setExpr(ex); setError(''); requestAnimationFrame(() => input.current?.focus()); }}
                      className="flex w-full items-baseline gap-2 rounded px-1 py-0.5 text-left hover:bg-raised/60">
                      <span className="shrink-0 font-mono text-xs text-fg">{ex}</span><span className="min-w-0 flex-1 truncate text-right text-2xs text-fg-subtle">{what}</span>
                    </button>
                  ))}
                </div>
              ))
              : (vars.length ? vars.map((v) => (
                <div key={v.name} className="group flex items-center gap-2 border-b border-line px-3 py-2 hover:bg-raised/60">
                  <button type="button" title="Insert this name" onClick={() => insert(v.name)} className="shrink-0 font-mono text-xs font-medium text-accent hover:underline">{v.name}</button>
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-fg" title={v.value}>{v.value}</span>
                  <IconButton label="Copy value" icon="Copy" size={13} className="opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={() => copyText(v.value)} />
                  <IconButton label={`Remove ${v.name}`} icon="X" size={13} className="opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={() => { engine.remove(v.name); persistVars(); bump((n) => n + 1); }} />
                </div>
              )) : <Empty icon="Variable" title="No variables" hint={<>Store a value with <span className="font-mono">rate = 0.07</span>, or a function with <span className="font-mono">f(x) = x^2 + 1</span>. <span className="font-mono">ans</span> is always the last result.</>} />)}
          </div>
          <div className="shrink-0 border-t border-line px-3 py-2 text-2xs leading-4 text-fg-subtle">
            Complex numbers (<span className="font-mono">2 + 3i</span>), matrices (<span className="font-mono">[1, 2; 3, 4]</span>) and units (<span className="font-mono">5 cm to inch</span>) work in any expression. Variables and functions defined here can be used in the graph.
          </div>
        </div>
      </Panel>
    </PanelGroup>
  );
}
