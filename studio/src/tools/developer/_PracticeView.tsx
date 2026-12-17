import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { Badge, Button, Empty, Icon, IconButton, Segmented, Select, TextInput } from '~/components/ui';
import { useNarrow } from '~/components/panels';
import { cn, copyText, formatBytes } from '~/lib/util';
import { DIFFICULTIES, SECTIONS, leetcodeUrl, sectionOf, starter, type Difficulty, type Problem, type Test } from './_practiceTypes';
import { allProblems } from './_practiceLoad';
import { closePython, runSolution, type Lang, type RunReport } from './_practiceRun';

const CodeEditor = lazy(() => import('~/workbench/CodeEditor'));
type Mode = 'practice' | 'learn' | 'interview';
const KEY = 'devvy.practice.v1';
interface Saved { done: Record<string, { at: number; lang: Lang; secs?: number }>; tried: Record<string, number>; code: Record<string, Partial<Record<Lang, string>>>; lang: Lang; mode: Mode; last?: string }
const load = (): Saved => {
  try { const s = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return { done: {}, tried: {}, code: {}, lang: 'python', mode: 'practice', ...s }; }
  catch { return { done: {}, tried: {}, code: {}, lang: 'python', mode: 'practice' }; }
};
const persist = (s: Saved) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage unavailable */ } };
const MINUTES: Record<Difficulty, number> = { Easy: 15, Medium: 30, Hard: 45 };
const tone = (d: Difficulty) => (d === 'Easy' ? 'text-ok' : d === 'Medium' ? 'text-warn' : 'text-danger');
const show = (v: unknown) => JSON.stringify(v);
const LANGS: { value: Lang; label: string }[] = [{ value: 'python', label: 'Python' }, { value: 'javascript', label: 'JavaScript' }];

function useMarkdown(md: string) {
  const [html, setHtml] = useState('');
  useEffect(() => { let live = true; import('../text/_md').then(({ mdToHtml }) => mdToHtml(md)).then((h) => { if (live) setHtml(h); }, () => {}); return () => { live = false; }; }, [md]);
  return html;
}
function Md({ text, className }: { text: string; className?: string }) {
  const html = useMarkdown(text);
  return html ? <div className={cn('dv-prose text-[13px]', className)} dangerouslySetInnerHTML={{ __html: html }} /> : <div className="text-[13px] whitespace-pre-wrap">{text}</div>;
}

function inputText(p: Problem, t: Test) {
  if (p.design) return (t.ops ?? []).map((op, i) => `${op}(${(t.in[i] as unknown[]).map(show).join(', ')})`).join('\n');
  return p.params.map((x, i) => `${x.name} = ${show(t.in[i])}`).join(', ');
}
function Example({ p, t, n }: { p: Problem; t: Test; n: number }) {
  return (
    <div className="rounded-md border border-line bg-panel px-3 py-2 font-mono text-[12px] leading-5">
      <div className="mb-0.5 font-sans text-2xs font-semibold uppercase tracking-wide text-fg-subtle">Example {n}</div>
      <div className="whitespace-pre-wrap break-words"><span className="text-fg-subtle">Input: </span>{inputText(p, t)}</div>
      <div className="break-words"><span className="text-fg-subtle">Output: </span>{show(t.out)}</div>
    </div>
  );
}

function Timer({ until, onEnd }: { until: number; onEnd: () => void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const left = Math.max(0, Math.round((until - now) / 1000));
  useEffect(() => { if (left === 0) onEnd(); }, [left, onEnd]);
  return <span className={cn('font-mono text-xs tabular-nums', left < 120 ? 'text-danger' : 'text-fg-muted')}><Icon name="Timer" size={12} className="mr-1 inline" />{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>;
}

function Results({ report, p, submit, onDownload }: { report: RunReport; p: Problem; submit: boolean; onDownload: () => void }) {
  const passed = report.cases.filter((c) => c.pass).length;
  // The web app, the first time Python is used: ask before downloading it.
  if (report.offer) {
    const o = report.offer;
    return (
      <div className="rounded-lg border border-accent/40 bg-accent/5 p-3 text-xs" role="region" aria-label="Download needed" data-testid="practice-download">
        <div className="mb-1 flex items-center gap-2 text-[13px] font-medium"><Icon name="Download" size={14} className="text-accent" />Download {o.title} once (about {formatBytes(o.bytes)})</div>
        {o.unavailable ? <p className="m-0 text-danger">{o.unavailable}</p> : <p className="m-0 text-fg-muted">{o.detail} JavaScript needs no download.</p>}
        {!o.unavailable && <div className="mt-2"><Button onClick={onDownload}><Icon name="Download" size={13} />Download and run</Button></div>}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {report.error && <pre className="m-0 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border border-danger/30 bg-danger/5 px-3 py-2 font-mono text-[12px] text-danger scroll-thin">{report.error}</pre>}
      {!!report.cases.length && !report.error && (
        <div className={cn('flex items-center gap-2 text-sm font-semibold', passed === report.cases.length ? 'text-ok' : 'text-danger')}>
          <Icon name={passed === report.cases.length ? 'CircleCheck' : 'CircleX'} size={16} />
          {passed === report.cases.length ? (submit ? 'Accepted: every test passes' : 'The examples pass') : `${passed} of ${report.cases.length} tests pass`}
          <span className="font-normal text-2xs text-fg-subtle">{report.ms} ms in all</span>
        </div>
      )}
      <div className="space-y-1.5">
        {report.cases.map((c, i) => (
          <details key={i} open={!c.pass && report.cases.findIndex((x) => !x.pass) === i} className={cn('rounded-md border px-2 py-1 text-[12px]', c.pass ? 'border-line' : 'border-danger/40 bg-danger/5')}>
            <summary className="flex cursor-pointer items-center gap-2">
              <Icon name={c.pass ? 'Check' : 'X'} size={12} className={c.pass ? 'text-ok' : 'text-danger'} />
              <span className="font-medium">Test {i + 1}</span>
              <span className="min-w-0 flex-1 truncate font-mono text-fg-subtle">{inputText(p, c.test).split('\n')[0]}</span>
              {c.ms != null && <span className="text-2xs text-fg-subtle">{c.ms} ms</span>}
            </summary>
            <div className="mt-1 space-y-0.5 pb-1 font-mono">
              <div className="whitespace-pre-wrap break-words"><span className="text-fg-subtle">Input: </span>{inputText(p, c.test)}</div>
              <div className="break-words"><span className="text-fg-subtle">Expected: </span>{show(c.test.out)}</div>
              {c.error ? <div className="whitespace-pre-wrap break-words text-danger"><span className="text-fg-subtle">Error: </span>{c.error}</div>
                : <div className={cn('break-words', !c.pass && 'text-danger')}><span className="text-fg-subtle">Yours: </span>{show(c.got)}</div>}
            </div>
          </details>
        ))}
      </div>
      {!!report.printed && <div><div className="eyebrow pb-1">Printed</div><pre className="m-0 max-h-40 overflow-auto whitespace-pre-wrap rounded-md border border-line bg-panel px-3 py-2 font-mono text-[12px] scroll-thin">{report.printed}</pre></div>}
      {report.note && <div className="text-2xs text-fg-subtle">{report.note}</div>}
    </div>
  );
}

export default function PracticeView(_: ToolViewProps) {
  const { problems, errors } = useMemo(allProblems, []);
  const narrow = useNarrow();
  const [saved, setSaved] = useState<Saved>(load);
  const update = (f: (s: Saved) => Saved) => setSaved((s) => { const n = f(s); persist(n); return n; });
  const [slug, setSlug] = useState(() => (problems.some((p) => p.slug === saved.last) ? saved.last! : problems[0]?.slug ?? ''));
  const p = problems.find((x) => x.slug === slug) ?? problems[0];
  const [q, setQ] = useState('');
  const [diff, setDiff] = useState('');
  const [pattern, setPattern] = useState('');
  const [status, setStatus] = useState('');
  const mode = saved.mode, lang = saved.lang;
  const [tab, setTab] = useState<'problem' | 'hints' | 'solution'>('problem');
  const [hintsShown, setHintsShown] = useState(0);
  const [solLang, setSolLang] = useState<Lang>(lang);
  const [report, setReport] = useState<{ r: RunReport; submit: boolean } | null>(null);
  const [busy, setBusy] = useState<'' | 'run' | 'submit'>('');
  const [interview, setInterview] = useState<{ until: number; start: number; over?: 'solved' | 'time' | 'gave-up' } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const abort = useRef<AbortController | null>(null);
  // The Python session belongs to this screen: let it go when the screen closes.
  useEffect(() => () => { abort.current?.abort(); closePython(); }, []);

  // Reset per problem.
  useEffect(() => { if (!p) return; update((s) => ({ ...s, last: p.slug })); setTab('problem'); setHintsShown(0); setReport(null); setInterview(mode === 'interview' ? { start: Date.now(), until: Date.now() + MINUTES[p.difficulty] * 60_000 } : null); }, [p?.slug]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!p) return; setInterview(mode === 'interview' ? { start: Date.now(), until: Date.now() + MINUTES[p.difficulty] * 60_000 } : null); if (mode === 'learn') setHintsShown(p.hints.length); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const patterns = useMemo(() => [...new Set(problems.map((x) => x.pattern))].sort(), [problems]);
  const sections = useMemo(() => [...SECTIONS.map(([n]) => n), 'More'].filter((n) => problems.some((x) => sectionOf(x) === n)), [problems]);
  const visible = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return problems.filter((x) => (!diff || x.difficulty === diff) && (!pattern || (pattern.startsWith('s:') ? sectionOf(x) === pattern.slice(2) : x.pattern === pattern))
      && (!status || (status === 'solved' ? saved.done[x.slug] : status === 'tried' ? !saved.done[x.slug] && saved.tried[x.slug] : !saved.done[x.slug] && !saved.tried[x.slug]))
      && words.every((w) => `${x.num} ${x.title} ${x.topics.join(' ')} ${x.pattern}`.toLowerCase().includes(w)));
  }, [problems, q, diff, pattern, status, saved.done, saved.tried]);
  if (!p) return <Empty icon="Code" title="No practice problems" hint={errors.join('\n')} />;

  const code = saved.code[p.slug]?.[lang] ?? starter(p, lang);
  const setCode = (v: string) => update((s) => ({ ...s, code: { ...s.code, [p.slug]: { ...s.code[p.slug], [lang]: v } } }));
  const locked = mode === 'interview' && !interview?.over;
  const solved = Object.keys(saved.done).length;
  const byDiff = DIFFICULTIES.map((d) => [d, problems.filter((x) => x.difficulty === d).length, problems.filter((x) => x.difficulty === d && saved.done[x.slug]).length] as const);

  async function go(submit: boolean, download = false) {
    abort.current?.abort(); const ac = new AbortController(); abort.current = ac;
    setBusy(submit ? 'submit' : 'run'); setProgress(null);
    const tests = submit ? p.tests : p.tests.filter((t) => t.show);
    const r = await runSolution(p, lang, code, tests, { signal: ac.signal, download, onProgress: (done, total) => { if (abort.current === ac) setProgress({ done, total }); } });
    if (abort.current !== ac) return;
    setBusy(''); setProgress(null); setReport({ r, submit });
    if (r.offer) return; // nothing ran yet: not an attempt
    const ok = !r.error && r.cases.length > 0 && r.cases.every((c) => c.pass);
    update((s) => ({ ...s, tried: { ...s.tried, [p.slug]: (s.tried[p.slug] ?? 0) + 1 } }));
    if (submit && ok) {
      const secs = interview ? Math.round((Date.now() - interview.start) / 1000) : undefined;
      update((s) => ({ ...s, done: { ...s.done, [p.slug]: { at: Date.now(), lang, secs } } }));
      if (interview && !interview.over) setInterview({ ...interview, over: 'solved' });
    }
  }
  const move = (d: number) => { const list = visible.length ? visible : problems; const i = list.findIndex((x) => x.slug === p.slug); setSlug(list[(i + d + list.length) % list.length].slug); };
  const random = () => { const pool = (visible.length ? visible : problems).filter((x) => !saved.done[x.slug] && x.slug !== p.slug); const list = pool.length ? pool : problems; setSlug(list[Math.floor(Math.random() * list.length)].slug); };

  const list = (
    <nav aria-label="Problems" className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 scroll-thin">
      {(q || diff || pattern || status ? [['Results', visible] as const] : sections.map((g) => [g, visible.filter((x) => sectionOf(x) === g).sort((a, b) => DIFFICULTIES.indexOf(a.difficulty) - DIFFICULTIES.indexOf(b.difficulty) || a.num - b.num)] as const)).map(([g, items]) => !!items.length && (
        <div key={g} className="mt-3">
          <div className="eyebrow px-2 pb-1">{g} <span className="text-fg-subtle">· {items.length}</span></div>
          {items.map((x) => (
            <button key={x.slug} type="button" onClick={() => setSlug(x.slug)} aria-current={x.slug === p.slug ? 'page' : undefined}
              className={cn('flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors', x.slug === p.slug ? 'bg-accent/10 text-accent' : 'text-fg-muted hover:bg-hover hover:text-fg')}>
              <Icon name={saved.done[x.slug] ? 'CircleCheck' : saved.tried[x.slug] ? 'CircleDot' : 'Circle'} size={12} className={cn('shrink-0', saved.done[x.slug] ? 'text-ok' : saved.tried[x.slug] ? 'text-warn' : 'opacity-30')} />
              <span className="w-8 shrink-0 text-right font-mono text-2xs text-fg-subtle">{x.num}</span>
              <span className="min-w-0 flex-1 truncate">{x.title}</span>
              <span className={cn('shrink-0 text-2xs', tone(x.difficulty))}>{x.difficulty[0]}</span>
            </button>
          ))}
        </div>
      ))}
      {!visible.length && <div className="p-3 text-xs text-fg-subtle">No problem matches.</div>}
    </nav>
  );
  const filters = (
    <div className="space-y-1.5 p-2 pb-0">
      <div className="relative">
        <Icon name="Search" size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-fg-subtle" />
        <TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search problems, topics" aria-label="Search problems" className="pl-7" />
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <Select value={diff} onChange={setDiff} aria-label="Difficulty" choices={[{ value: '', label: 'Any level' }, ...DIFFICULTIES.map((d) => ({ value: d, label: d }))]} />
        <Select value={status} onChange={setStatus} aria-label="Status" choices={[{ value: '', label: 'Any status' }, { value: 'todo', label: 'Not started' }, { value: 'tried', label: 'Attempted' }, { value: 'solved', label: 'Solved' }]} />
      </div>
      <Select value={pattern} onChange={setPattern} aria-label="Topic or pattern" choices={[{ value: '', label: 'Every topic' }, ...sections.map((x) => ({ value: `s:${x}`, label: x })), ...patterns.map((x) => ({ value: x, label: `  Pattern: ${x}` }))]} />
      <div className="flex items-center gap-2 px-1 pt-1 text-2xs text-fg-subtle">
        <span className="font-semibold text-fg">{solved}/{problems.length} solved</span>
        {byDiff.map(([d, n, k]) => <span key={d} className={tone(d)}>{d[0]} {k}/{n}</span>)}
      </div>
      <div className="h-1 overflow-hidden rounded bg-raised"><div className="h-full bg-ok" style={{ width: `${(solved / problems.length) * 100}%` }} /></div>
    </div>
  );

  const solution = (
    <div className="space-y-3">
      <Md text={p.approach} />
      {p.complexity && <div className="rounded-md border border-line bg-panel px-3 py-2 text-xs"><b>Complexity:</b> <Md text={p.complexity} className="inline [&>p]:inline" /></div>}
      <div className="flex items-center gap-2">
        <Segmented value={solLang} onChange={setSolLang} items={LANGS} aria-label="Solution language" />
        <span className="flex-1" />
        <Button variant="ghost" onClick={() => void copyText(p.solutions[solLang])}><Icon name="Copy" size={12} />Copy</Button>
        {mode !== 'learn' && <Button variant="ghost" onClick={() => { update((s) => ({ ...s, lang: solLang, code: { ...s.code, [p.slug]: { ...s.code[p.slug], [solLang]: p.solutions[solLang] } } })); }}><Icon name="FileInput" size={12} />Put in editor</Button>}
      </div>
      <div className="h-72 overflow-hidden rounded-md border border-line"><Suspense fallback={null}><CodeEditor value={p.solutions[solLang]} language={solLang} readOnly /></Suspense></div>
    </div>
  );
  const problemPane = (
    <div className="min-h-0 flex-1 overflow-y-auto p-4 scroll-thin">
      <div className="space-y-3">
        <Md text={p.statement} />
        {p.tests.filter((t) => t.show).map((t, i) => <Example key={i} p={p} t={t} n={i + 1} />)}
        {!!p.constraints.length && <div><div className="eyebrow pb-1">Constraints</div><ul className="m-0 list-disc space-y-0.5 pl-5 text-[12.5px]">{p.constraints.map((c, i) => <li key={i}><Md text={c} className="inline [&>p]:inline" /></li>)}</ul></div>}
        {mode === 'learn' && <><div className="eyebrow pt-2">Hints</div><ol className="m-0 list-decimal space-y-1 pl-5 text-[13px]">{p.hints.map((h, i) => <li key={i}><Md text={h} className="inline [&>p]:inline" /></li>)}</ol><div className="eyebrow pt-2">Walkthrough</div>{solution}</>}
      </div>
    </div>
  );
  const hintsPane = (
    <div className="min-h-0 flex-1 overflow-y-auto p-4 scroll-thin">
      {locked ? <Empty icon="Lock" title="Hints are hidden in an interview" hint="Solve it, give up or let the timer run out to see them." /> : (
        <div className="space-y-2">
          {p.hints.slice(0, hintsShown).map((h, i) => <div key={i} className="rounded-md border border-line bg-panel px-3 py-2"><div className="eyebrow pb-0.5">Hint {i + 1}</div><Md text={h} /></div>)}
          {hintsShown < p.hints.length ? <Button onClick={() => setHintsShown(hintsShown + 1)}><Icon name="Lightbulb" size={12} />Show hint {hintsShown + 1} of {p.hints.length}</Button> : <div className="text-xs text-fg-subtle">That is every hint. The Solution tab has the full walkthrough.</div>}
        </div>
      )}
    </div>
  );
  const solutionPane = (
    <div className="min-h-0 flex-1 overflow-y-auto p-4 scroll-thin">
      {locked ? <Empty icon="Lock" title="The solution is hidden in an interview" hint="Solve it, give up or let the timer run out to see it." /> : solution}
    </div>
  );

  const editor = (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-1.5">
        <Segmented value={lang} onChange={(v) => update((s) => ({ ...s, lang: v }))} items={LANGS} aria-label="Language" />
        <span className="flex-1" />
        <IconButton label="Reset to the starter code" icon="RotateCcw" onClick={() => setCode(starter(p, lang))} />
        <Button variant="soft" disabled={!!busy} onClick={() => void go(false)} title="Run the examples (Ctrl+')"><Icon name={busy === 'run' ? 'Loader2' : 'Play'} size={12} className={busy === 'run' ? 'animate-spin' : ''} />Run</Button>
        <Button variant="primary" disabled={!!busy} onClick={() => void go(true)} title="Run every test (Ctrl+Enter)"><Icon name={busy === 'submit' ? 'Loader2' : 'Send'} size={12} className={busy === 'submit' ? 'animate-spin' : ''} />Submit</Button>
      </div>
      <div className="min-h-[200px] flex-1" onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void go(true); } else if ((e.ctrlKey || e.metaKey) && e.key === "'") { e.preventDefault(); void go(false); } }}>
        <Suspense fallback={<div className="p-3 text-xs text-fg-subtle">Loading the editor…</div>}><CodeEditor value={code} onChange={setCode} language={lang} /></Suspense>
      </div>
      <div className="max-h-[45%] min-h-[64px] overflow-y-auto border-t border-line p-3 scroll-thin">
        {busy ? <div className="flex items-center gap-2 text-xs text-fg-subtle"><Icon name="Loader2" size={12} className="animate-spin" />{progress && progress.total ? `Downloading Python: ${formatBytes(progress.done)} of ${formatBytes(progress.total)}…` : 'Running…'}</div>
          : report ? <Results report={report.r} p={p} submit={report.submit} onDownload={() => void go(report.submit, true)} />
          : <div className="text-xs text-fg-subtle">Run tries the examples; Submit runs every test. {lang === 'python' ? 'Python runs on the Devvy engine in the desktop app, and in this browser in the web app.' : 'JavaScript runs inside Devvy.'} Your code is kept per problem.</div>}
      </div>
    </section>
  );

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      {narrow ? (
        <div className="flex shrink-0 gap-2 border-b border-line p-2">
          <Select value={p.slug} onChange={setSlug} aria-label="Problem" className="flex-1" choices={problems.map((x) => ({ value: x.slug, label: `${x.num}. ${x.title} (${x.difficulty})` }))} />
        </div>
      ) : (
        <aside className="flex w-64 shrink-0 flex-col border-r border-line bg-panel">{filters}{list}</aside>
      )}
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-2">
          <h2 className="m-0 text-sm font-semibold"><span className="text-fg-subtle">{p.num}.</span> {p.title}</h2>
          <span className={cn('text-xs font-medium', tone(p.difficulty))}>{p.difficulty}</span>
          {saved.done[p.slug] && <Badge tone="accent"><Icon name="CircleCheck" size={11} />Solved{saved.done[p.slug].secs ? ` in ${Math.ceil(saved.done[p.slug].secs! / 60)} min` : ''}</Badge>}
          <div className="flex flex-wrap gap-1">{p.topics.map((t) => <Badge key={t}>{t}</Badge>)}</div>
          <span className="flex-1" />
          {interview && !interview.over && <><Timer until={interview.until} onEnd={() => setInterview((iv) => (iv && !iv.over ? { ...iv, over: 'time' } : iv))} /><Button variant="ghost" onClick={() => setInterview({ ...interview, over: 'gave-up' })}>Give up</Button></>}
          {interview?.over && <span className="text-xs text-fg-subtle">{interview.over === 'solved' ? 'Solved in time.' : interview.over === 'time' ? 'Time is up: hints and solution are open.' : 'Hints and solution are open.'}</span>}
          <Segmented value={mode} onChange={(v) => update((s) => ({ ...s, mode: v }))} aria-label="Mode" items={[{ value: 'practice', label: 'Practice' }, { value: 'learn', label: 'Learn' }, { value: 'interview', label: 'Interview' }]} />
          <IconButton label="Previous" icon="ChevronLeft" onClick={() => move(-1)} />
          <IconButton label="Next" icon="ChevronRight" onClick={() => move(1)} />
          <IconButton label="A random unsolved problem" icon="Shuffle" onClick={random} />
          <a href={leetcodeUrl(p)} target="_blank" rel="noopener noreferrer" className="text-xs text-accent hover:underline">On LeetCode</a>
        </header>
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <section className="flex min-h-0 min-w-0 flex-col border-line lg:w-[46%] lg:border-r">
            {mode !== 'learn' && (
              <div className="border-b border-line px-3 py-1.5">
                <Segmented value={tab} onChange={setTab} aria-label="Problem, hints or solution" items={[{ value: 'problem', label: 'Problem' }, { value: 'hints', label: `Hints (${p.hints.length})` }, { value: 'solution', label: 'Solution' }]} />
              </div>
            )}
            {mode === 'learn' || tab === 'problem' ? problemPane : tab === 'hints' ? hintsPane : solutionPane}
          </section>
          {editor}
        </div>
      </main>
    </div>
  );
}
