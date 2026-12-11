import { Fragment, lazy, Suspense, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { seedOver } from '~/state/screenSeed';
import { Badge, Button, Empty, Icon, IconButton, Select, TextInput } from '~/components/ui';
import { SandboxFrame } from '~/components/SandboxFrame';
import { useNarrow } from '~/components/panels';
import { cn, copyText } from '~/lib/util';
import { monaco } from '~/workbench/monaco';
import { useMonacoTheme, useStore } from '~/state/store';
import { findEntry } from '~/core/registry';
import { CHEAT_GROUPS, CHEAT_RELATED, CHEATSHEETS, cheatMeta, sheetForEntry, type RunKind } from './_cheatsheetMeta';
import { runOf, type CheatEntry, type CheatSheet } from './_cheatsheetTypes';
import { loadAllSheets, loadSheet, searchSheets, type Hit } from './_cheatsheetLoad';
import { ENGINE_KINDS, LIVE_KINDS, RUN_LABEL, parseRegexLiteral, regexMatches, runExample, type RunOutput } from './_cheatsheetRun';
import { mimeLookup, type MimeRow } from './_mime';

const CodeEditor = lazy(() => import('~/workbench/CodeEditor'));
const KEY = 'devvy.cheatsheets.sheet';


const knownLang = (lang: string) => (monaco.languages.getLanguages().some((l) => l.id === lang) ? lang : 'plaintext');

function Highlighted({ code, lang }: { code: string; lang: string }) {
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    monaco.editor.colorize(code, knownLang(lang), { tabSize: 4 }).then((h) => { if (live) setHtml(h); }, () => {});
    return () => { live = false; };
  }, [code, lang]);
  const cls = 'm-0 overflow-x-auto whitespace-pre rounded-md border border-line bg-panel px-3 py-2 font-mono text-[12px] leading-[19px] text-fg scroll-thin';
  return html === null ? <pre className={cls}>{code}</pre> : <pre className={cls} dangerouslySetInnerHTML={{ __html: html }} />;
}

function Output({ out, busy }: { out: RunOutput | null; busy: boolean }) {
  if (busy) return <div className="flex items-center gap-2 px-1 py-2 text-xs text-fg-subtle"><Icon name="Loader2" size={12} className="animate-spin" />Running…</div>;
  if (!out) return null;
  return (
    <div className="space-y-2">
      {out.html !== undefined && <SandboxFrame html={out.html} sandbox="allow-scripts allow-modals" title="Preview" className="h-56 w-full rounded-md border border-line bg-white" />}
      {out.tables?.map((t, i) => (
        <div key={i} className="max-h-64 overflow-auto rounded-md border border-line scroll-thin">
          <table className="w-full border-collapse font-mono text-[11.5px]">
            <thead className="sticky top-0 bg-raised"><tr>{t.columns.map((c, j) => <th key={j} className="border-b border-line px-2 py-1 text-left font-semibold text-fg-muted">{c}</th>)}</tr></thead>
            <tbody>{t.rows.map((r, j) => <tr key={j} className="odd:bg-panel">{r.map((v, k) => <td key={k} className={cn('px-2 py-0.5', v === 'NULL' && 'text-fg-subtle')}>{v}</td>)}</tr>)}</tbody>
          </table>
          {!t.rows.length && <div className="px-2 py-1 text-xs text-fg-subtle">No rows</div>}
        </div>
      ))}
      {!!out.text && <pre className="m-0 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md border border-line bg-panel px-3 py-2 font-mono text-[12px] text-fg scroll-thin">{out.text}</pre>}
      {!!out.error && <pre className="m-0 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border border-danger/30 bg-danger/5 px-3 py-2 font-mono text-[12px] text-danger scroll-thin">{out.error}</pre>}
      {out.note && <div className="text-2xs text-fg-subtle">{out.note}</div>}
    </div>
  );
}

function RegexTester({ pattern, text }: { pattern: string; text: string }) {
  const res = useMemo(() => {
    try { const re = parseRegexLiteral(pattern); return { re, matches: regexMatches(re, text) }; } catch (e) { return { error: (e as Error).message }; }
  }, [pattern, text]);
  if ('error' in res) return <pre className="m-0 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 font-mono text-[12px] text-danger">{res.error}</pre>;
  const parts: React.ReactNode[] = [];
  let at = 0;
  res.matches.forEach((m, i) => {
    if (m.index < at) return;
    parts.push(text.slice(at, m.index));
    parts.push(<mark key={i} className="rounded-sm bg-accent/25 text-fg">{m.text || '​'}</mark>);
    at = m.index + m.text.length;
  });
  parts.push(text.slice(at));
  return (
    <div className="space-y-2">
      <pre className="m-0 whitespace-pre-wrap break-words rounded-md border border-line bg-panel px-3 py-2 font-mono text-[12px] text-fg">{parts}</pre>
      <div className="text-2xs text-fg-subtle">{res.matches.length} match{res.matches.length === 1 ? '' : 'es'}{res.matches.some((m) => m.groups.length) ? ': ' + res.matches.slice(0, 8).map((m) => `[${m.groups.join(', ')}]`).join(' ') : ''}</div>
    </div>
  );
}

/** An example opened for editing and running. */
function TryPanel({ sheet, entry, kind, onClose }: { sheet: CheatSheet; entry: CheatEntry; kind: RunKind; onClose: () => void }) {
  const lang = entry.lang ?? sheet.lang;
  const [code, setCode] = useState(entry.code);
  const [input, setInput] = useState(entry.input ?? (kind === 'jq' ? sheet.setup ?? '' : ''));
  const [out, setOut] = useState<RunOutput | null>(null);
  const [busy, setBusy] = useState(false);
  const backendUp = useStore((s) => s.backendUp);
  const ctrl = useRef<AbortController | null>(null);
  const live = LIVE_KINDS.has(kind);
  const dCode = useDeferredValue(code);
  const dInput = useDeferredValue(input);

  const run = async (c = code, i = input) => {
    ctrl.current?.abort();
    const ac = new AbortController(); ctrl.current = ac;
    setBusy(!live);
    try {
      const r = await runExample({ kind, code: c, input: i || undefined, setup: kind === 'jq' ? undefined : sheet.setup, signal: ac.signal });
      if (!ac.signal.aborted) setOut(r);
    } catch (e) { if (!ac.signal.aborted) setOut({ error: (e as Error).message }); }
    finally { if (ctrl.current === ac) setBusy(false); }
  };
  useEffect(() => { if (live && kind !== 'regex') void run(dCode, dInput); }, [dCode, dInput]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => ctrl.current?.abort(), []);

  const lines = Math.min(Math.max(code.split('\n').length, 3), 18);
  const inputLang = kind === 'jq' ? 'json' : kind === 'css' ? 'html' : 'plaintext';
  return (
    <div className="mt-2 space-y-2 rounded-lg border border-accent/30 bg-accent/[0.03] p-2">
      {kind === 'regex'
        ? <TextInput aria-label="Pattern" value={code} onChange={(e) => setCode(e.target.value)} className="font-mono" />
        : <div className="overflow-hidden rounded-md border border-line" style={{ height: lines * 19 + 22 }}>
            <Suspense fallback={<div className="h-full bg-panel" />}><CodeEditor value={code} onChange={setCode} language={knownLang(lang)} wrap={false} /></Suspense>
          </div>}
      {(kind === 'regex' || kind === 'jq' || kind === 'css') && (
        <div>
          <div className="eyebrow mb-1">{kind === 'regex' ? 'Test text' : kind === 'jq' ? 'Input JSON' : 'HTML'}</div>
          {kind === 'regex'
            ? <textarea aria-label="Test text" value={input} onChange={(e) => setInput(e.target.value)} rows={Math.min(Math.max(input.split('\n').length, 2), 8)}
                className="w-full resize-y rounded-md border border-line bg-raised px-2 py-1 font-mono text-[12px] text-fg focus:border-accent/60 focus:outline-none" spellCheck={false} />
            : <div className="overflow-hidden rounded-md border border-line" style={{ height: Math.min(Math.max(input.split('\n').length, 3), 12) * 19 + 22 }}>
                <Suspense fallback={<div className="h-full bg-panel" />}><CodeEditor value={input} onChange={setInput} language={inputLang} wrap={false} /></Suspense>
              </div>}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {!live && <Button variant="primary" onClick={() => void run()} disabled={busy}><Icon name="Play" size={12} />{RUN_LABEL[kind]}</Button>}
        {busy && <Button onClick={() => { ctrl.current?.abort(); setBusy(false); }}>Stop</Button>}
        <Button onClick={() => { setCode(entry.code); setInput(entry.input ?? (kind === 'jq' ? sheet.setup ?? '' : '')); setOut(null); }}>Reset</Button>
        <Button onClick={() => copyText(code)}><Icon name="Copy" size={12} />Copy</Button>
        {ENGINE_KINDS.has(kind) && backendUp === false && <Badge tone="warn">Needs the Devvy engine</Badge>}
        <span className="flex-1" />
        <IconButton label="Close" icon="X" onClick={onClose} />
      </div>
      {kind === 'regex' ? <RegexTester pattern={code} text={input} /> : <Output out={out} busy={busy} />}
    </div>
  );
}

function EntryCard({ sheet, entry, open, onOpen, sheetLabel }: { sheet: CheatSheet; entry: CheatEntry; open: boolean; onOpen: (v: boolean) => void; sheetLabel?: string }) {
  const kind = runOf(sheet, entry);
  return (
    <div className="group py-2.5">
      <div className="mb-1 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium text-fg">{entry.title}{sheetLabel && <span className="ml-2 text-2xs font-normal text-fg-subtle">{sheetLabel}</span>}</div>
          {entry.note && <div className="mt-0.5 text-xs text-fg-muted">{entry.note}</div>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {kind && !open && <Button size="sm" variant="soft" onClick={() => onOpen(true)} title={ENGINE_KINDS.has(kind) ? 'Runs on the Devvy engine with the compiler installed on this computer' : undefined}><Icon name={kind === 'regex' ? 'TextSearch' : LIVE_KINDS.has(kind) ? 'Eye' : 'Play'} size={12} />{RUN_LABEL[kind]}</Button>}
          <IconButton label="Copy" icon="Copy" onClick={() => copyText(entry.code)} />
        </div>
      </div>
      {!open && <Highlighted code={entry.code} lang={entry.lang ?? sheet.lang} />}
      {!open && entry.input && <div className="mt-1"><Highlighted code={entry.input} lang={kind === 'css' ? 'html' : kind === 'jq' ? 'json' : 'plaintext'} /></div>}
      {open && kind && <TryPanel sheet={sheet} entry={entry} kind={kind} onClose={() => onOpen(false)} />}
    </div>
  );
}

function MimeLookup() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<MimeRow[]>([]);
  const dq = useDeferredValue(q);
  useEffect(() => { let live = true; if (dq.trim()) mimeLookup(dq).then((r) => { if (live) setRows(r.slice(0, 50)); }); else setRows([]); return () => { live = false; }; }, [dq]);
  return (
    <div className="mb-4 rounded-lg border border-line bg-raised/40 p-3">
      <div className="eyebrow mb-1.5">Look up a type</div>
      <TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="png, report.pdf, image/, application/vnd" aria-label="Extension, file name or type" />
      {!!rows.length && (
        <table className="mt-2 w-full font-mono text-[11.5px]">
          <tbody>{rows.map((r) => (
            <tr key={r.type} className="border-b border-line/60">
              <td className="py-0.5 pr-3"><button type="button" className="hover:text-accent" onClick={() => copyText(r.type)} title="Copy">{r.type}</button></td>
              <td className="py-0.5 pr-3 text-fg-muted">{r.extensions.map((e) => `.${e}`).join(' ')}</td>
              <td className="py-0.5 text-fg-subtle">{r.compressible ? 'compressible' : ''}</td>
            </tr>))}</tbody>
        </table>
      )}
      {dq.trim() && !rows.length && <div className="mt-2 text-xs text-fg-subtle">No media type matches “{dq}”.</div>}
    </div>
  );
}

function SheetBody({ sheet, openKey, setOpenKey }: { sheet: CheatSheet; openKey: string | null; setOpenKey: (k: string | null) => void }) {
  const meta = cheatMeta(sheet.id)!;
  const related = CHEAT_RELATED[sheet.id];
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { top.current?.scrollIntoView({ block: 'start' }); }, [sheet.id]);
  return (
    <div className="mx-auto max-w-4xl px-4 pb-10">
      <div ref={top} className="pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold text-fg">{meta.name}</h2>
          {meta.runs && <Badge tone="accent">{meta.runs}</Badge>}
          {!meta.runs && <Badge>Copy only</Badge>}
          <span className="flex-1" />
          {related && <Button variant="ghost" onClick={() => useStore.getState().openEntry(related.id)}><Icon name="ExternalLink" size={12} />Open {findEntry(related.id)?.name ?? related.name}</Button>}
        </div>
        {sheet.intro && <p className="mt-1.5 max-w-3xl text-xs text-fg-muted">{sheet.intro}</p>}
        {!!sheet.docs.length && <div className="mt-1.5 flex flex-wrap gap-x-3 text-xs">{sheet.docs.map((d) => <a key={d.url} href={d.url} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">{d.label}</a>)}</div>}
        <nav className="mt-3 flex flex-wrap gap-1" aria-label="Sections">
          {sheet.sections.map((s, i) => <button key={i} type="button" onClick={() => document.getElementById(`cs-${sheet.id}-${i}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })}
            className="rounded-md border border-line px-2 py-0.5 text-2xs text-fg-muted hover:border-line-strong hover:text-fg">{s.title}</button>)}
        </nav>
      </div>
      {sheet.id === 'mime' && <div className="mt-4"><MimeLookup /></div>}
      {sheet.setup && sheet.run !== 'html' && (
        <details className="mt-4 rounded-lg border border-line bg-raised/30 px-3 py-2">
          <summary className="cursor-pointer text-xs font-medium text-fg-muted">Sample data the examples use</summary>
          <div className="mt-2"><Highlighted code={sheet.setup} lang={sheet.run === 'jq' ? 'json' : sheet.lang} /></div>
        </details>
      )}
      {sheet.sections.map((s, i) => (
        <section key={i} id={`cs-${sheet.id}-${i}`} className="mt-5 scroll-mt-2">
          <h3 className="border-b border-line pb-1 text-[13px] font-semibold uppercase tracking-wide text-fg-muted">{s.title}</h3>
          <div className="divide-y divide-line/60">
            {s.entries.map((e, j) => { const k = `${sheet.id}/${i}/${j}`; return <EntryCard key={k} sheet={sheet} entry={e} open={openKey === k} onOpen={(v) => setOpenKey(v ? k : null)} />; })}
          </div>
        </section>
      ))}
    </div>
  );
}

function Results({ query, sheets, openKey, setOpenKey, onSheet }: { query: string; sheets: CheatSheet[] | null; openKey: string | null; setOpenKey: (k: string | null) => void; onSheet: (id: string) => void }) {
  const hits = useMemo(() => (sheets ? searchSheets(sheets, query) : []), [sheets, query]);
  const nameHits = useMemo(() => { const q = query.toLowerCase(); return CHEATSHEETS.filter((m) => m.name.toLowerCase().includes(q) || m.keywords.some((k) => k.includes(q))); }, [query]);
  if (!sheets) return <div className="flex items-center gap-2 p-4 text-xs text-fg-subtle"><Icon name="Loader2" size={12} className="animate-spin" />Loading every sheet…</div>;
  const bySheet = new Map<string, Hit[]>();
  for (const h of hits) bySheet.set(h.sheet, [...(bySheet.get(h.sheet) ?? []), h]);
  return (
    <div className="mx-auto max-w-4xl px-4 pb-10 pt-3">
      {!!nameHits.length && <div className="mb-2 flex flex-wrap gap-1">{nameHits.map((m) => <Button key={m.id} onClick={() => onSheet(m.id)}><Icon name="BookOpen" size={12} />{m.name}</Button>)}</div>}
      <div className="text-xs text-fg-subtle">{hits.length ? `${hits.length}${hits.length >= 120 ? '+' : ''} examples for “${query}”` : ''}</div>
      {!hits.length && !nameHits.length && <Empty icon="SearchX" title={`Nothing matches “${query}”`} hint="Try a command (rebase, grep), a topic (cors, pagination) or a technology (docker, pandas)." />}
      {[...bySheet].map(([id, hs]) => {
        const sheet = sheets.find((s) => s.id === id)!;
        return (
          <Fragment key={id}>
            <button type="button" onClick={() => onSheet(id)} className="mt-4 flex items-center gap-1.5 text-[13px] font-semibold text-fg hover:text-accent">{cheatMeta(id)?.name}<Icon name="ChevronRight" size={12} /></button>
            <div className="divide-y divide-line/60">
              {hs.map((h, j) => { const k = `q/${id}/${h.section}/${j}`; return <EntryCard key={k} sheet={sheet} entry={h.entry} open={openKey === k} onOpen={(v) => setOpenKey(v ? k : null)} sheetLabel={h.section} />; })}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}

export default function CheatsheetsView({ entry, tabId }: ToolViewProps) {
  const [seed] = useState(() => seedOver({ id: '', query: '' }, screenStart(tabId)));
  const theme = useMonacoTheme();
  useEffect(() => { monaco.editor.setTheme(theme); }, [theme]);
  const narrow = useNarrow();
  const [id, setId] = useState<string>(() => (cheatMeta(seed.id) ? seed.id : undefined) ?? sheetForEntry(entry) ?? (() => { try { const s = localStorage.getItem(KEY); return s && cheatMeta(s) ? s : 'git'; } catch { return 'git'; } })());
  // The sheet chosen at mount already follows the entry (or the saved state); later entries switch it.
  const lastEntry = useRef(entry);
  useEffect(() => { if (entry === lastEntry.current) return; lastEntry.current = entry; const s = sheetForEntry(entry); if (s) { setId(s); setQuery(''); } }, [entry]);
  useEffect(() => { try { localStorage.setItem(KEY, id); } catch { /* storage unavailable */ } }, [id]);
  const [query, setQuery] = useState(seed.query);
  useScreenState(tabId, { id, query });
  const dq = useDeferredValue(query.trim());
  const [sheet, setSheet] = useState<CheatSheet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState<CheatSheet[] | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => { let live = true; setError(null); loadSheet(id).then((s) => { if (live) setSheet(s); }, (e) => { if (live) setError((e as Error).message); }); setOpenKey(null); return () => { live = false; }; }, [id]);
  useEffect(() => { if (dq && !all) loadAllSheets().then(setAll, (e) => setError((e as Error).message)); }, [dq, all]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && document.activeElement?.closest('[data-cheatsheets]')) { e.preventDefault(); searchRef.current?.focus(); } };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, []);
  const pick = (s: string) => { setId(s); setQuery(''); };

  const list = (
    <nav aria-label="Cheat sheets" className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 scroll-thin">
      {CHEAT_GROUPS.map((g) => (
        <div key={g} className="mt-3">
          <div className="eyebrow px-2 pb-1">{g}</div>
          {CHEATSHEETS.filter((m) => m.group === g).map((m) => (
            <button key={m.id} type="button" onClick={() => pick(m.id)} aria-current={m.id === id && !dq ? 'page' : undefined}
              className={cn('flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors', m.id === id && !dq ? 'bg-accent/10 text-accent' : 'text-fg-muted hover:bg-hover hover:text-fg')}>
              <span className="min-w-0 flex-1 truncate">{m.name}</span>
              {m.runs && <Icon name="Play" size={10} className="shrink-0 opacity-50" aria-label="Runnable" />}
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
  const search = (
    <div className="relative">
      <Icon name="Search" size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-fg-subtle" />
      <TextInput ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setQuery(''); }}
        placeholder="Search all cheat sheets" aria-label="Search all cheat sheets" className="pl-7" />
    </div>
  );

  return (
    <div data-cheatsheets className="flex h-full min-h-0 flex-col md:flex-row">
      {narrow ? (
        <div className="flex shrink-0 gap-2 border-b border-line p-2">
          <div className="flex-1">{search}</div>
          <Select value={id} onChange={pick} aria-label="Cheat sheet" choices={CHEATSHEETS.map((m) => ({ value: m.id, label: `${m.group}: ${m.name}` }))} className="w-44" />
        </div>
      ) : (
        <aside className="flex w-56 shrink-0 flex-col border-r border-line bg-panel">
          <div className="p-2 pb-0">{search}</div>
          {list}
        </aside>
      )}
      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto scroll-thin">
        {error ? <Empty icon="TriangleAlert" title="This sheet could not be loaded" hint={error} />
          : dq ? <Results query={dq} sheets={all} openKey={openKey} setOpenKey={setOpenKey} onSheet={pick} />
          : sheet && sheet.id === id ? <SheetBody sheet={sheet} openKey={openKey} setOpenKey={setOpenKey} />
          : <div className="flex items-center gap-2 p-4 text-xs text-fg-subtle"><Icon name="Loader2" size={12} className="animate-spin" />Loading…</div>}
      </main>
    </div>
  );
}
