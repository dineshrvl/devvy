import { useEffect, useMemo, useRef, useState } from 'react';
import { Panel, PanelGroup } from '~/components/panels';
import type { ToolViewProps } from '~/core/types';
import { Badge, Button, Empty, FitTabs, Icon, IconButton, Select, Switch, TextInput, Tip } from '~/components/ui';
import { cn, copyText, downloadText, toCsv } from '~/lib/util';
import { Handle, PaneHead } from '~/workbench/Workbench';
import { screenStart, useScreenState } from '~/state/screenState';
import { fitText, seedOver } from '~/state/screenSeed';
import { FLAGS, LIBRARY, escapeRegex, extract, groupLabels, regexJob, segments, type LibraryEntry, type RegexJobInput, type RegexJobResult } from './_regex';
import { findingsFor, type Engine } from './_regexFlavour';
import { FLAVOURS, FLAVOUR_NOTES, QUICK_REFERENCE, explain, exportCode, flavourIssues, summarizePattern, translatePattern, type Flavour, type TestCase } from './_regexTools';

type Tab = 'matches' | 'explain' | 'tests' | 'extract' | 'replace' | 'split' | 'escape' | 'code' | 'reference' | 'library';
const TABS: { value: Tab; label: string }[] = [
  { value: 'matches', label: 'Matches' }, { value: 'explain', label: 'Explain' }, { value: 'tests', label: 'Tests' }, { value: 'extract', label: 'Extract' },
  { value: 'replace', label: 'Replace' }, { value: 'split', label: 'Split' }, { value: 'escape', label: 'Escape' }, { value: 'code', label: 'Code' },
  { value: 'reference', label: 'Reference' }, { value: 'library', label: 'Library' },
];
const ENTRY_TAB: Record<string, Tab> = { 'regex-tester': 'matches', 'regex-explainer': 'explain', 'regex-code-generator': 'code', 'regex-cheat-sheet': 'reference', 'regex-match-extractor': 'extract', 'regex-splitter': 'split', 'regex-escape': 'escape', 'regex-library': 'library' };
const STORE = 'devvy:regex:state';
const EMPTY: RegexJobResult = { matches: [], truncated: false, groupCount: 0, groupNames: [], replaced: '', parts: [] };
const TIMEOUT_MS = 2000;
const SHOWN = 500;

interface Saved { pattern: string; flags: string; text: string; replacement: string; escapeSrc: string; cases: TestCase[]; fullCases: boolean; lang: Flavour }
const DEFAULT_CASES: TestCase[] = [
  { text: 'ada@example.com', expect: 'match' }, { text: 'support+billing@mail.example.co.uk', expect: 'match' },
  { text: 'ada@localhost', expect: 'none' }, { text: 'not an address', expect: 'none' },
];
const EXT: Record<Flavour, string> = { javascript: 'js', python: 'py', go: 'go', java: 'java', pcre: 'php', dotnet: 'cs' };
const LEVEL: Record<string, { label: string; tone: string; icon: string }> = {
  error: { label: 'Will not work', tone: 'text-danger', icon: 'OctagonX' }, differs: { label: 'Behaves differently', tone: 'text-warn', icon: 'TriangleAlert' }, info: { label: 'Small difference', tone: 'text-fg-subtle', icon: 'Info' },
};
const KIND_TONE: Record<string, string> = { literal: 'text-fg', class: 'text-info', escape: 'text-info', anchor: 'text-warn', group: 'text-accent', quantified: 'text-info', alt: 'text-warn', other: 'text-accent', error: 'text-danger' };
const isCases = (v: unknown) => Array.isArray(v) && v.every((c) => c && typeof c.text === 'string' && (c.expect === 'match' || c.expect === 'none'));
/** A tab opened from a saved item (or a copy of a tab) starts from it; otherwise from what was last used on this device. */
function load(tabId: string): Saved & { tab?: Tab } {
  const first = LIBRARY[0];
  const base: Saved = { pattern: first.pattern, flags: first.flags, text: first.sample, replacement: '<$&>', escapeSrc: 'https://example.com/a+b?q=[1]', cases: DEFAULT_CASES, fullCases: false, lang: 'javascript' };
  const checks = { cases: isCases, lang: (v: unknown) => FLAVOURS.some((f) => f.id === v) };
  const start = screenStart(tabId);
  if (start) {
    const tab = start.tab;
    return { ...seedOver(base, start, checks), tab: TABS.some((t) => t.value === tab) ? tab as Tab : undefined };
  }
  try { return seedOver(base, JSON.parse(localStorage.getItem(STORE) ?? '{}'), checks); } catch { return base; }
}

/** Runs the regex off the main thread so a runaway pattern cannot freeze the app. Falls back to running inline. */
function useRegex(input: RegexJobInput): { result: RegexJobResult; busy: boolean } {
  const [result, setResult] = useState<RegexJobResult>(EMPTY);
  const [busy, setBusy] = useState(false);
  const worker = useRef<Worker | null>(null);
  const inline = useRef(false);
  const seq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => () => { worker.current?.terminate(); clearTimeout(timer.current); }, []);

  useEffect(() => {
    const id = ++seq.current;
    const debounce = setTimeout(() => {
      const runInline = () => { setResult(regexJob(input)); setBusy(false); };
      if (inline.current || typeof Worker === 'undefined') return runInline();
      try {
        if (!worker.current) {
          const src = `const job = ${regexJob.toString()};\nonmessage = (e) => postMessage({ id: e.data.id, result: job(e.data.input) });`;
          const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
          worker.current = new Worker(url);
          setTimeout(() => URL.revokeObjectURL(url), 10_000);
        }
        const w = worker.current;
        w.onmessage = (e: MessageEvent<{ id: number; result: RegexJobResult }>) => {
          if (e.data.id !== seq.current) return;
          clearTimeout(timer.current);
          setResult(e.data.result);
          setBusy(false);
        };
        w.onerror = () => { inline.current = true; worker.current?.terminate(); worker.current = null; clearTimeout(timer.current); if (id === seq.current) runInline(); };
        clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          worker.current?.terminate();
          worker.current = null;
          if (id !== seq.current) return;
          setBusy(false);
          setResult({ ...EMPTY, replaced: input.text, error: 'This pattern took more than 2 seconds on this text and was stopped. Nested repeats such as (a+)+ can take a very long time when the text almost matches.' });
        }, TIMEOUT_MS);
        setBusy(true);
        w.postMessage({ id, input });
      } catch {
        inline.current = true;
        runInline();
      }
    }, 120);
    return () => clearTimeout(debounce);
  }, [input.pattern, input.flags, input.text, input.replacement, input.fullCases, (input.cases ?? []).join('\u0000')]); // eslint-disable-line react-hooks/exhaustive-deps

  return { result, busy };
}

const MARK = ['bg-accent/25 shadow-[inset_0_-1px_0_rgb(var(--accent)/0.9)]', 'bg-info/25 shadow-[inset_0_-1px_0_rgb(var(--info)/0.9)]'];
const typo = 'whitespace-pre-wrap break-words font-mono text-[12.5px] leading-[19px] p-3 [tab-size:4]';

/** A textarea with a highlighted copy of the text behind it. Both sit in one grid cell so they always line up and scroll together. */
function HighlightedText({ value, onChange, matches }: { value: string; onChange: (v: string) => void; matches: RegexJobResult['matches'] }) {
  const segs = useMemo(() => segments(value, matches), [value, matches]);
  return (
    <div className="h-full overflow-auto scroll-thin bg-canvas/40">
      <div className="grid min-h-full">
        <pre aria-hidden className={cn(typo, 'pointer-events-none col-start-1 row-start-1 m-0 text-transparent')}>
          {segs.map((s, i) => (s.match < 0 ? <span key={i}>{s.text}</span> : <mark key={i} className={cn('rounded-[2px] text-transparent', MARK[s.match % 2])}>{s.text}</mark>))}
          {'\n'}
        </pre>
        <textarea value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} placeholder="Type or paste the text to test against"
          className={cn(typo, 'col-start-1 row-start-1 m-0 block w-full resize-none self-stretch overflow-hidden border-0 bg-transparent text-fg caret-accent outline-none placeholder:text-fg-subtle')} />
      </div>
    </div>
  );
}

function CopyBar({ children, text, filename, count }: { children?: React.ReactNode; text: string; filename?: string; count?: string }) {
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
      <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-fg-muted">{children}</div>
      {count && <span className="whitespace-nowrap text-2xs text-fg-subtle">{count}</span>}
      <IconButton label="Copy" icon="Copy" disabled={!text} onClick={() => copyText(text)} />
      {filename && <IconButton label="Download" icon="Download" disabled={!text} onClick={() => downloadText(text, filename)} />}
    </div>
  );
}
const ReadOnly = ({ value, placeholder }: { value: string; placeholder?: string }) => (
  <textarea readOnly value={value} placeholder={placeholder} spellCheck={false}
    className={cn(typo, 'min-h-0 w-full flex-1 resize-none border-0 bg-transparent text-fg outline-none scroll-thin placeholder:text-fg-subtle')} />
);
const show = (s: string) => s.replace(/\n/g, '↵').replace(/\t/g, '→');

export default function RegexView({ entry, tabId }: ToolViewProps) {
  const initial = useMemo(() => load(tabId), [tabId]);
  const [pattern, setPattern] = useState(initial.pattern);
  const [flags, setFlags] = useState(initial.flags);
  const [text, setText] = useState(initial.text);
  const [replacement, setReplacement] = useState(initial.replacement);
  const [escapeSrc, setEscapeSrc] = useState(initial.escapeSrc);
  const [tab, setTab] = useState<Tab>(initial.tab ?? ENTRY_TAB[entry ?? ''] ?? 'matches');
  const [group, setGroup] = useState('0');
  const [unique, setUnique] = useState(false);
  const [joiner, setJoiner] = useState('\n');
  const [query, setQuery] = useState('');
  const [cases, setCases] = useState<TestCase[]>(Array.isArray(initial.cases) ? initial.cases : DEFAULT_CASES);
  const [fullCases, setFullCases] = useState(!!initial.fullCases);
  const [lang, setLang] = useState<Flavour>(FLAVOURS.some((f) => f.id === initial.lang) ? initial.lang : 'javascript');
  const [newCase, setNewCase] = useState('');

  // The tab chosen at mount already follows the entry (or the saved state); later entries switch it.
  const lastEntry = useRef(entry);
  useEffect(() => { if (entry === lastEntry.current) return; lastEntry.current = entry; if (entry && ENTRY_TAB[entry]) setTab(ENTRY_TAB[entry]); }, [entry]);
  useScreenState(tabId, { pattern, flags, text: fitText(text), replacement, escapeSrc, cases: cases.slice(0, 200), fullCases, lang, tab });
  useEffect(() => {
    const t = setTimeout(() => { try { localStorage.setItem(STORE, JSON.stringify({ pattern, flags, text: text.length > 200_000 ? '' : text, replacement, escapeSrc, cases: cases.slice(0, 200), fullCases, lang })); } catch { /* storage full or blocked */ } }, 400);
    return () => clearTimeout(t);
  }, [pattern, flags, text, replacement, escapeSrc, cases, fullCases, lang]);

  const caseTexts = useMemo(() => cases.map((c) => c.text), [cases]);
  const { result, busy } = useRegex({ pattern, flags, text, replacement, cases: caseTexts, fullCases });
  const { matches } = result;
  // u and v cannot be used together, so turning one on turns the other off.
  const toggleFlag = (f: string) => setFlags((cur) => (cur.includes(f) ? cur.replace(f, '') : FLAGS.map((x) => x.flag).filter((x) => (cur.includes(x) || x === f) && !((f === 'u' && x === 'v') || (f === 'v' && x === 'u'))).join('')));
  const linesAsCases = (source: string, p: string, fl: string): TestCase[] => {
    let re: RegExp | null = null;
    try { re = new RegExp(fullCases ? `^(?:${p})$` : p, fl.replace(fullCases ? /[gym]/g : /[gy]/g, '')); } catch { /* invalid pattern: expect no match */ }
    return [...new Set(source.split('\n').map((l) => l.trim()).filter(Boolean))].slice(0, 50).map((l) => ({ text: l, expect: re?.test(l) ? 'match' : 'none' }));
  };
  const use = (e: LibraryEntry) => { setPattern(e.pattern); setFlags(e.flags); setText(e.sample); setCases(linesAsCases(e.sample, e.pattern, e.flags)); setTab('matches'); };
  const explained = useMemo(() => explain(pattern, flags), [pattern, flags]);
  const sentence = useMemo(() => summarizePattern(pattern, flags), [pattern, flags]);
  const issues = useMemo(() => flavourIssues(pattern, flags, lang), [pattern, flags, lang]);
  const findings = useMemo(() => (lang === 'javascript' ? [] : findingsFor(pattern, flags, lang as Engine)), [pattern, flags, lang]);
  const code = useMemo(() => exportCode(lang, pattern, flags, replacement), [lang, pattern, flags, replacement]);
  const hits = result.caseHits && result.caseHits.length === cases.length ? result.caseHits : null;
  const passed = hits ? cases.filter((c, i) => hits[i] === (c.expect === 'match')).length : 0;
  const addCase = (expect: TestCase['expect']) => { if (!newCase) return; setCases((cur) => [...cur, { text: newCase, expect }]); setNewCase(''); };

  const groupChoices = useMemo(() => [
    { value: '0', label: 'Whole match' },
    ...Array.from({ length: result.groupCount }, (_, i) => ({ value: String(i + 1), label: `Group ${i + 1}` })),
    ...result.groupNames.map((n) => ({ value: n, label: `Group "${n}"` })),
  ], [result.groupCount, result.groupNames]);
  const groupValue = groupChoices.some((c) => c.value === group) ? group : '0';
  const extracted = useMemo(() => extract(matches, groupValue, unique), [matches, groupValue, unique]);
  const escaped = useMemo(() => escapeRegex(escapeSrc), [escapeSrc]);
  const library = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? LIBRARY.filter((e) => `${e.name} ${e.group} ${e.note}`.toLowerCase().includes(q)) : LIBRARY;
  }, [query]);

  const labels = useMemo(() => groupLabels(pattern), [pattern]);
  const columns = ['#', 'Match', 'Start', 'End', ...Array.from({ length: result.groupCount }, (_, i) => (labels[i] ? `${i + 1}: ${labels[i]}` : `Group ${i + 1}`))];
  const rows = (list = matches) => list.map((m, i) => [i + 1, m.text, m.index, m.end, ...Array.from({ length: result.groupCount }, (_, g) => m.groups[g] ?? '')]);
  const status = !pattern ? 'Enter a pattern' : result.error ? 'Pattern error' : `${matches.length.toLocaleString('en-US')}${result.truncated ? '+' : ''} ${matches.length === 1 ? 'match' : 'matches'}`;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b border-line bg-panel px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className={cn('flex h-8 min-w-[260px] flex-1 items-center rounded-md border bg-raised font-mono text-[13px] transition-colors focus-within:border-accent/60',
            result.error ? 'border-danger/60' : 'border-line')}>
            <span className="select-none pl-2.5 text-fg-subtle">/</span>
            <input value={pattern} onChange={(e) => setPattern(e.target.value)} spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label="Regular expression"
              placeholder="pattern" className="h-full min-w-0 flex-1 bg-transparent px-1 text-fg outline-none placeholder:text-fg-subtle" />
            <span className="select-none pr-2.5 text-fg-subtle">/{flags}</span>
          </div>
          <div className="flex items-center gap-0.5 rounded-md border border-line bg-raised p-0.5">
            {FLAGS.map((f) => (
              <Tip key={f.flag} label={`${f.name}: ${f.help}`}>
                <button type="button" aria-pressed={flags.includes(f.flag)} aria-label={`Flag ${f.flag}, ${f.name}`} onClick={() => toggleFlag(f.flag)}
                  className={cn('h-6 w-6 rounded-[5px] font-mono text-xs transition-colors', flags.includes(f.flag) ? 'bg-accent/15 font-semibold text-accent ring-1 ring-accent/30' : 'text-fg-muted hover:text-fg')}>
                  {f.flag}
                </button>
              </Tip>
            ))}
          </div>
          <IconButton label="Copy as /pattern/flags" icon="Copy" disabled={!pattern} onClick={() => copyText(`/${pattern.replace(/\//g, '\\/')}/${flags}`)} />
          <Badge tone={result.error ? 'warn' : matches.length ? 'accent' : 'muted'}>{busy ? 'Working' : status}</Badge>
        </div>
        {result.error && <div className="mt-1.5 flex items-start gap-1.5 text-xs text-danger"><Icon name="OctagonX" size={13} className="mt-px shrink-0" /><span className="break-words font-mono">{result.error}</span></div>}
      </div>

      <div className="min-h-0 flex-1">
        <PanelGroup direction="horizontal" autoSaveId="devvy-regex">
          <Panel defaultSize={50} minSize={20}>
            <div className="flex h-full min-h-0 flex-col">
              <PaneHead title="Test text" right={<>
                <IconButton label="Paste from clipboard" icon="ClipboardPaste" onClick={async () => { try { setText(await navigator.clipboard.readText()); } catch { /* denied */ } }} />
                <IconButton label="Clear text" icon="Eraser" disabled={!text} onClick={() => setText('')} />
              </>}>
                <span className="font-mono text-2xs text-fg-subtle">{text.length.toLocaleString('en-US')} chars</span>
              </PaneHead>
              <div className="min-h-0 flex-1"><HighlightedText value={text} onChange={setText} matches={matches} /></div>
            </div>
          </Panel>
          <Handle />
          <Panel defaultSize={50} minSize={24}>
            <div className="flex h-full min-h-0 flex-col">
              <div className="flex h-8 shrink-0 items-center border-b border-line bg-panel px-2">
                <FitTabs className="flex-1" value={tab} onChange={setTab} items={TABS} tabsClassName="border-0 bg-transparent" />
              </div>

              {tab === 'matches' && (
                <div className="flex min-h-0 flex-1 flex-col">
                  <CopyBar text={matches.length ? toCsv(columns, rows()) : ''} filename="matches.csv" count={result.truncated ? `First ${matches.length.toLocaleString('en-US')} shown` : undefined}>
                    {flags.includes('g') || flags.includes('y') ? 'Every match with its capture groups' : <>Only the first match is found. Turn on the <b className="font-mono">g</b> flag for all of them.</>}
                  </CopyBar>
                  {matches.length ? (
                    <div className="min-h-0 flex-1 overflow-auto scroll-thin">
                      <table className="w-full border-separate border-spacing-0 text-xs">
                        <thead><tr>{columns.map((c) => <th key={c} className="sticky top-0 z-10 whitespace-nowrap border-b border-line bg-raised px-3 py-1.5 text-left text-2xs font-medium uppercase tracking-wider text-fg-muted">{c}</th>)}</tr></thead>
                        <tbody>
                          {matches.slice(0, SHOWN).map((m, i) => (
                            <tr key={i} className="group hover:bg-raised/60">
                              <td className="border-b border-line px-3 py-1.5 text-right font-mono tabular-nums text-fg-subtle">{i + 1}</td>
                              <td className="max-w-[320px] border-b border-line px-3 py-1.5 font-mono">
                                <button type="button" title="Click to copy" onClick={() => copyText(m.text)} className={cn('max-w-full truncate rounded-[3px] px-1 text-left align-bottom text-fg', MARK[i % 2])}>{m.text === '' ? <span className="text-fg-subtle">(empty)</span> : show(m.text)}</button>
                              </td>
                              <td className="border-b border-line px-3 py-1.5 text-right font-mono tabular-nums text-fg-muted">{m.index}</td>
                              <td className="border-b border-line px-3 py-1.5 text-right font-mono tabular-nums text-fg-muted">{m.end}</td>
                              {Array.from({ length: result.groupCount }, (_, g) => (
                                <td key={g} className="max-w-[240px] truncate border-b border-line px-3 py-1.5 font-mono text-fg" title={m.groups[g] ?? ''}>
                                  {m.groups[g] === null || m.groups[g] === undefined ? <span className="text-fg-subtle">not matched</span> : show(m.groups[g]!)}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {matches.length > SHOWN && <div className="p-3 text-center text-2xs text-fg-subtle">Showing the first {SHOWN} of {matches.length.toLocaleString('en-US')} matches. Download the CSV for all of them.</div>}
                    </div>
                  ) : <Empty icon="SearchX" title={!pattern ? 'Enter a pattern above' : result.error ? 'The pattern has an error' : 'No matches'} hint={!pattern ? 'Or pick a ready-made one from the Library tab.' : result.error ? undefined : 'The pattern is valid but nothing in the test text matches it.'} />}
                </div>
              )}

              {tab === 'explain' && (
                <div className="flex min-h-0 flex-1 flex-col">
                  <CopyBar text={explained.items.map((x) => `${'  '.repeat(x.depth)}${x.src}  ${x.text}`).join('\n')} filename="regex-explained.txt">What each part of the pattern means, in order</CopyBar>
                  {pattern ? (
                    <div className="min-h-0 flex-1 overflow-auto scroll-thin">
                      {sentence && <div className="border-b border-line px-3 py-2 text-xs leading-relaxed text-fg-muted" data-testid="regex-sentence">{sentence}</div>}
                      {(explained.error || result.error) && <div className="border-b border-line px-3 py-2 text-xs text-danger">{explained.error ?? result.error}</div>}
                      <ul className="py-1" data-testid="regex-explain">
                        {explained.items.map((x, i) => (
                          <li key={i} className="flex items-baseline gap-3 px-3 py-1 hover:bg-raised/60" style={{ paddingLeft: 12 + x.depth * 18 }}>
                            <code className={cn('max-w-[45%] shrink-0 break-all rounded bg-canvas/60 px-1.5 py-px font-mono text-xs', KIND_TONE[x.kind])}>{x.src}</code>
                            <span className="min-w-0 text-xs text-fg-muted">{x.text}</span>
                          </li>
                        ))}
                      </ul>
                      <div className="border-t border-line px-3 py-2 text-2xs text-fg-subtle">
                        {explained.groups} capturing {explained.groups === 1 ? 'group' : 'groups'}{explained.names.length ? ` (named: ${explained.names.join(', ')})` : ''}.
                        {' '}Flags: {flags ? FLAGS.filter((f) => flags.includes(f.flag)).map((f) => `${f.flag} ${f.name}`).join(', ') : 'none'}.
                      </div>
                    </div>
                  ) : <Empty icon="BookOpen" title="Enter a pattern to have it explained" />}
                </div>
              )}

              {tab === 'tests' && (
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3 text-xs text-fg-muted">
                    <Badge tone={!cases.length || !hits ? 'muted' : passed === cases.length ? 'accent' : 'warn'}>{hits ? `${passed} of ${cases.length} pass` : `${cases.length} tests`}</Badge>
                    <label className="flex items-center gap-1.5 whitespace-nowrap" title="When on, a test text counts as matching only if the pattern covers all of it."><Switch checked={fullCases} onChange={setFullCases} />Whole text must match</label>
                    <div className="ml-auto flex items-center gap-0.5">
                      <Button variant="ghost" onClick={() => setCases(linesAsCases(text, pattern, flags))} disabled={!text}>From test text</Button>
                      <IconButton label="Copy tests as JSON" icon="Copy" disabled={!cases.length} onClick={() => copyText(JSON.stringify({ pattern, flags, wholeText: fullCases, cases }, null, 2))} />
                      <IconButton label="Remove all tests" icon="Eraser" disabled={!cases.length} onClick={() => setCases([])} />
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 border-b border-line px-3 py-2">
                    <TextInput value={newCase} onChange={(e) => setNewCase(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addCase('match'); }} placeholder="Text for a new test, then choose what should happen" aria-label="New test text" className="font-mono" />
                    <Button onClick={() => addCase('match')} disabled={!newCase}>Should match</Button>
                    <Button onClick={() => addCase('none')} disabled={!newCase}>Should not match</Button>
                  </div>
                  {cases.length ? (
                    <ul className="min-h-0 flex-1 overflow-auto scroll-thin" data-testid="regex-tests">
                      {cases.map((c, i) => {
                        const ok = hits ? hits[i] === (c.expect === 'match') : null;
                        return (
                          <li key={i} className="flex items-center gap-2 border-b border-line px-3 py-1.5">
                            <Icon name={ok === null ? 'Minus' : ok ? 'CircleCheck' : 'CircleX'} size={14} className={cn('shrink-0', ok === null ? 'text-fg-subtle' : ok ? 'text-ok' : 'text-danger')} />
                            <span className="min-w-0 flex-1 truncate font-mono text-xs text-fg" title={c.text}>{show(c.text)}</span>
                            <span className={cn('whitespace-nowrap text-2xs', ok === false ? 'text-danger' : 'text-fg-subtle')}>{ok === false ? (hits![i] ? 'matched, but should not' : 'did not match') : ok ? 'pass' : ''}</span>
                            <button type="button" onClick={() => setCases((cur) => cur.map((x, k) => (k === i ? { ...x, expect: x.expect === 'match' ? 'none' : 'match' } : x)))} title="Click to switch the expectation"
                              className="whitespace-nowrap rounded border border-line bg-raised px-1.5 py-px text-2xs text-fg-muted hover:text-fg">{c.expect === 'match' ? 'should match' : 'should not match'}</button>
                            <button type="button" aria-label={`Remove test ${i + 1}`} onClick={() => setCases((cur) => cur.filter((_, k) => k !== i))} className="rounded p-1 text-fg-subtle hover:bg-hover hover:text-fg"><Icon name="X" size={12} /></button>
                          </li>
                        );
                      })}
                    </ul>
                  ) : <Empty icon="ListChecks" title="No tests yet" hint="Add texts that should and should not match. They are re-checked every time the pattern changes." />}
                </div>
              )}

              {tab === 'code' && (
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-2">
                    <FitTabs className="flex-1" value={lang} onChange={setLang} items={FLAVOURS.map((f) => ({ value: f.id, label: f.name }))} tabsClassName="border-0 bg-transparent" />
                    <IconButton label="Copy code" icon="Copy" disabled={!pattern} onClick={() => copyText(code)} />
                    <IconButton label="Download code" icon="Download" disabled={!pattern} onClick={() => downloadText(code, `regex.${EXT[lang]}`)} />
                  </div>
                  {pattern ? (
                    <div className="min-h-0 flex-1 overflow-auto scroll-thin">
                      <div className="space-y-1.5 border-b border-line px-3 py-2 text-xs text-fg-muted">
                        <div>{FLAVOURS.find((f) => f.id === lang)!.engine}</div>
                        {lang !== 'javascript' && (
                          <div className="flex items-center gap-2"><span className="shrink-0 text-fg-subtle">Pattern in this flavour</span><code className="min-w-0 flex-1 truncate rounded bg-canvas/60 px-1.5 py-px font-mono text-fg">{translatePattern(pattern, lang)}</code><IconButton label="Copy translated pattern" icon="Copy" onClick={() => copyText(translatePattern(pattern, lang))} /></div>
                        )}
                        {lang === 'javascript'
                          ? (issues.length ? issues.map((x) => <div key={x} className="flex items-start gap-1.5 text-warn"><Icon name="TriangleAlert" size={13} className="mt-px shrink-0" /><span>{x}</span></div>)
                            : <div className="flex items-center gap-1.5 text-ok"><Icon name="Check" size={13} />Nothing in this pattern is known to behave differently in this flavour.</div>)
                          : findings.length ? (
                            <div data-testid="flavour-findings" className="space-y-1">
                              <div className="text-2xs text-fg-subtle">Construct by construct: {findings.filter((x) => x.level === 'error').length} will not work, {findings.filter((x) => x.level === 'differs').length} behave differently, {findings.filter((x) => x.level === 'info').length} small differences.</div>
                              {findings.map((x) => (
                                <div key={`${x.src}:${x.note}`} data-level={x.level} className="flex items-start gap-2 rounded border border-line bg-canvas/40 px-2 py-1">
                                  <Icon name={LEVEL[x.level].icon} size={13} className={cn('mt-0.5 shrink-0', LEVEL[x.level].tone)} />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-baseline gap-x-2"><code className="font-mono text-fg">{x.src}</code><span className="text-fg-muted">{x.construct}</span>
                                      <span className={cn('text-2xs', LEVEL[x.level].tone)}>{LEVEL[x.level].label}</span>
                                      {x.positions[0] >= 0 && <span className="text-2xs text-fg-subtle">at {x.positions.length > 4 ? `${x.positions.slice(0, 4).map((n) => n + 1).join(', ')} and ${x.positions.length - 4} more` : x.positions.map((n) => n + 1).join(', ')}</span>}</div>
                                    <div className="text-fg-muted">{x.note}</div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : <div className="flex items-center gap-1.5 text-ok"><Icon name="Check" size={13} />No construct in this pattern is known to be missing or to behave differently in this flavour.</div>}
                        {lang !== 'javascript' && <div className="text-2xs text-fg-subtle">The matches on this screen come from the JavaScript engine; the pattern is not run in {FLAVOURS.find((f) => f.id === lang)!.name}. The list above comes from the documented differences between the engines, construct by construct. Run the exported code to confirm the result.</div>}
                      </div>
                      <pre className={cn(typo, 'm-0 text-fg')} data-testid="regex-code">{code}</pre>
                    </div>
                  ) : <Empty icon="Code" title="Enter a pattern to export it as code" />}
                </div>
              )}

              {tab === 'reference' && (
                <div className="min-h-0 flex-1 space-y-4 overflow-auto p-3 scroll-thin">
                  {QUICK_REFERENCE.map((g) => (
                    <div key={g.group}>
                      <div className="eyebrow mb-1">{g.group}</div>
                      <div className="overflow-hidden rounded-lg border border-line">
                        {g.entries.map((e) => (
                          <button key={e.token} type="button" title="Click to copy" onClick={() => copyText(e.token)} className="flex w-full items-baseline gap-3 border-b border-line px-2.5 py-1 text-left last:border-b-0 hover:bg-raised/60">
                            <code className="w-32 shrink-0 break-all font-mono text-xs text-accent">{e.token}</code>
                            <span className="text-xs text-fg-muted">{e.text}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                  <div>
                    <div className="eyebrow mb-1">Differences between flavours</div>
                    <div className="space-y-2">
                      {FLAVOURS.map((f) => (
                        <div key={f.id} className="rounded-lg border border-line bg-raised/40 p-2.5">
                          <div className="text-[13px] font-medium text-fg">{f.name}</div>
                          <div className="text-2xs text-fg-subtle">{f.engine}</div>
                          <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-xs text-fg-muted">{FLAVOUR_NOTES[f.id].map((n) => <li key={n}>{n}</li>)}</ul>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {tab === 'extract' && (
                <div className="flex min-h-0 flex-1 flex-col">
                  <CopyBar text={extracted.join(joiner)} filename="extracted.txt" count={`${extracted.length.toLocaleString('en-US')} ${extracted.length === 1 ? 'item' : 'items'}`}>
                    <Select value={groupValue} onChange={setGroup} choices={groupChoices} className="w-36" />
                    <Select value={joiner} onChange={setJoiner} className="w-32" choices={[{ value: '\n', label: 'One per line' }, { value: ', ', label: 'Comma separated' }, { value: '\t', label: 'Tab separated' }, { value: ' ', label: 'Space separated' }]} />
                    <label className="flex items-center gap-1.5 whitespace-nowrap"><Switch checked={unique} onChange={setUnique} />Unique</label>
                  </CopyBar>
                  <ReadOnly value={extracted.join(joiner)} placeholder={flags.includes('g') ? 'Matches will be listed here' : 'Turn on the g flag to list every match'} />
                </div>
              )}

              {tab === 'replace' && (
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="shrink-0 space-y-1 border-b border-line px-3 py-2">
                    <label htmlFor="regex-replacement" className="eyebrow">Replace with</label>
                    <TextInput id="regex-replacement" value={replacement} onChange={(e) => setReplacement(e.target.value)} placeholder="Leave empty to delete the matches" className="font-mono" />
                    <div className="text-2xs text-fg-subtle"><span className="font-mono">$1</span> group 1, <span className="font-mono">$&lt;name&gt;</span> named group, <span className="font-mono">$&amp;</span> the whole match, <span className="font-mono">$$</span> a dollar sign</div>
                  </div>
                  <CopyBar text={result.error ? '' : result.replaced} filename="replaced.txt" count={`${matches.length.toLocaleString('en-US')} replaced`}>Result</CopyBar>
                  <ReadOnly value={result.error ? '' : result.replaced} />
                </div>
              )}

              {tab === 'split' && (
                <div className="flex min-h-0 flex-1 flex-col">
                  <CopyBar text={result.parts.join('\n')} filename="split.txt" count={`${result.parts.length.toLocaleString('en-US')} ${result.parts.length === 1 ? 'piece' : 'pieces'}`}>
                    The text is cut at every match. Captured groups are kept as their own pieces.
                  </CopyBar>
                  {pattern && !result.error ? (
                    <ol className="min-h-0 flex-1 overflow-auto scroll-thin">
                      {result.parts.slice(0, SHOWN).map((p, i) => (
                        <li key={i} className="group flex items-start gap-3 border-b border-line px-3 py-1.5 hover:bg-raised/60">
                          <span className="w-8 shrink-0 pt-px text-right font-mono text-2xs tabular-nums text-fg-subtle">{i + 1}</span>
                          <span className="min-w-0 flex-1 whitespace-pre-wrap break-all font-mono text-xs text-fg">{p === '' ? <span className="text-fg-subtle">(empty)</span> : p}</span>
                          <button type="button" aria-label={`Copy piece ${i + 1}`} onClick={() => copyText(p)} className="rounded p-1 text-fg-subtle opacity-0 hover:bg-hover hover:text-fg focus:opacity-100 group-hover:opacity-100"><Icon name="Copy" size={12} /></button>
                        </li>
                      ))}
                      {result.parts.length > SHOWN && <li className="p-3 text-center text-2xs text-fg-subtle">Showing the first {SHOWN} pieces. Copy or download for all of them.</li>}
                    </ol>
                  ) : <Empty icon="Scissors" title="Enter a pattern to split on" hint={<>For example <span className="font-mono">\s*,\s*</span> splits a comma-separated list.</>} />}
                </div>
              )}

              {tab === 'escape' && (
                <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3 scroll-thin">
                  <div className="space-y-1">
                    <label htmlFor="regex-escape" className="eyebrow">Text to match literally</label>
                    <textarea id="regex-escape" value={escapeSrc} onChange={(e) => setEscapeSrc(e.target.value)} spellCheck={false} rows={3}
                      className="w-full resize-y rounded-md border border-line bg-raised p-2 font-mono text-xs text-fg outline-none placeholder:text-fg-subtle focus:border-accent/60" placeholder="Paste text that contains . * ? ( ) [ ] and so on" />
                  </div>
                  {[
                    { label: 'Escaped pattern', value: escaped },
                    { label: 'As a JavaScript string', value: JSON.stringify(escaped) },
                    { label: 'As a regex literal', value: `/${escaped}/` },
                  ].map((r) => (
                    <div key={r.label} className="overflow-hidden rounded-lg border border-line">
                      <div className="flex h-8 items-center justify-between border-b border-line bg-raised/60 pl-3 pr-1"><span className="eyebrow">{r.label}</span><IconButton label={`Copy ${r.label.toLowerCase()}`} icon="Copy" disabled={!escapeSrc} onClick={() => copyText(r.value)} /></div>
                      <div className="whitespace-pre-wrap break-all p-3 font-mono text-xs text-fg">{escapeSrc ? r.value : <span className="text-fg-subtle">Nothing to escape yet</span>}</div>
                    </div>
                  ))}
                  <Button disabled={!escapeSrc} onClick={() => { setPattern(escaped); setTab('matches'); }}><Icon name="ArrowUpToLine" size={13} />Use as the pattern</Button>
                </div>
              )}

              {tab === 'library' && (
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="shrink-0 border-b border-line px-3 py-2"><TextInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search patterns: email, date, uuid" aria-label="Search the pattern library" /></div>
                  <div className="min-h-0 flex-1 space-y-2 overflow-auto p-3 scroll-thin">
                    {library.map((e) => (
                      <div key={e.name} className="rounded-lg border border-line bg-raised/40 p-2.5">
                        <div className="flex items-center gap-2">
                          <span className="text-[13px] font-medium text-fg">{e.name}</span>
                          <Badge>{e.group}</Badge>
                          <div className="ml-auto flex items-center gap-0.5">
                            <IconButton label="Copy pattern" icon="Copy" onClick={() => copyText(e.pattern)} />
                            <Button variant="primary" onClick={() => use(e)}>Use</Button>
                          </div>
                        </div>
                        <div className="mt-1.5 break-all rounded-md bg-canvas/60 px-2 py-1.5 font-mono text-xs text-fg">/{e.pattern}/<span className="text-accent">{e.flags}</span></div>
                        <div className="mt-1.5 text-xs text-fg-muted">{e.note}</div>
                      </div>
                    ))}
                    {!library.length && <Empty icon="SearchX" title="No pattern matches that search" />}
                  </div>
                </div>
              )}
            </div>
          </Panel>
        </PanelGroup>
      </div>
    </div>
  );
}
