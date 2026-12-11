import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Button, Icon, IconButton, Segmented } from '~/components/ui';
import { cn, copyText, download } from '~/lib/util';
import { useNarrow } from '~/components/panels';
import { askConfirm } from '~/components/ask';
import { useScreenState } from '~/state/screenState';
import { isRec, oneOf, pickOpts, useScreenStart } from '~/tools/_shared/screenSave';
import {
  TEMPLATES, contactLine, dates, draftLetter, emptyLetter, emptyResume, fileBase, letterPdf, lines, metrics, newJob, newProject, newSchool,
  resumePdf, resumeText, sampleResume, splitList, type Letter, type Resume,
} from './_resume';

const KEY = 'devvy:resume-builder';
const field = 'w-full rounded-lg border border-line-strong bg-raised px-3 py-2 text-base text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none sm:text-[13px]';

function load(): { resume: Resume; letter: Letter } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v?.resume) return { resume: { ...emptyResume(), ...v.resume }, letter: { ...emptyLetter(), ...v.letter } };
  } catch { /* nothing saved */ }
  return { resume: emptyResume(), letter: emptyLetter() };
}

/** A résumé and letter from a saved item, which may come from an older version. */
function savedDocs(v: Record<string, unknown>): { resume: Resume; letter: Letter } {
  const r = pickOpts(emptyResume(), v.resume);
  const list = <T extends object>(x: unknown, make: () => T): T[] => (Array.isArray(x) ? x.filter(isRec).slice(0, 100).map((o) => pickOpts(make(), o)) : []);
  return { resume: { ...r, experience: list(r.experience, newJob), education: list(r.education, newSchool), projects: list(r.projects, newProject) }, letter: pickOpts(emptyLetter(), v.letter) };
}

export default function ResumeView({ entry, tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  const [{ resume, letter }, setAll] = useState(() => (s0 && isRec(s0.resume) ? savedDocs(s0) : load()));
  const [doc, setDoc] = useState<'resume' | 'letter'>(() => oneOf(s0?.doc, ['resume', 'letter'] as const, entry === 'cover-letter' ? 'letter' : 'resume'));
  useScreenState(tabId, { doc, resume, letter });
  const first = useRef(true);
  useEffect(() => { if (first.current && s0) { first.current = false; return; } first.current = false; if (entry === 'cover-letter') setDoc('letter'); else if (entry === 'resume-builder' || entry === 'cv-maker') setDoc('resume'); }, [entry]); // eslint-disable-line react-hooks/exhaustive-deps
  const narrow = useNarrow();
  const [pane, setPane] = useState<'edit' | 'preview'>('edit');
  const [busy, setBusy] = useState(false);
  // Kept on this device only, a moment after each change.
  useEffect(() => { const t = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify({ resume, letter })); } catch { /* full */ } }, 300); return () => clearTimeout(t); }, [resume, letter]);
  const setR = (p: Partial<Resume>) => setAll((s) => ({ ...s, resume: { ...s.resume, ...p } }));
  const setL = (p: Partial<Letter>) => setAll((s) => ({ ...s, letter: { ...s.letter, ...p } }));

  const exportPdf = async () => {
    setBusy(true);
    try {
      const blob = doc === 'resume' ? await resumePdf(resume) : await letterPdf(resume, letter);
      download(blob, `${fileBase(resume, doc === 'resume' ? 'Resume' : 'Cover-Letter')}.pdf`);
    } catch (e) { toast.error(`Could not make the PDF: ${(e as Error).message}`); }
    finally { setBusy(false); }
  };
  const copy = () => copyText(doc === 'resume' ? resumeText(resume) : [letter.greeting, letter.body, letter.closing, resume.name].filter((x) => x.trim()).join('\n\n'), 'Copied as text');
  const example = async () => { if (!resume.name.trim() || await askConfirm('Replace what you have typed with the example?')) setAll((s) => ({ ...s, resume: sampleResume(), letter: { ...s.letter, company: 'Sunrise Retail', role: 'Junior Marketing Executive', body: draftLetter(sampleResume(), { ...s.letter, company: 'Sunrise Retail', role: 'Junior Marketing Executive' }) } })); };
  const clear = async () => { if (await askConfirm(doc === 'resume' ? 'Clear the résumé?' : 'Clear the cover letter?')) setAll((s) => (doc === 'resume' ? { ...s, resume: { ...emptyResume(), template: s.resume.template, accent: s.resume.accent } } : { ...s, letter: emptyLetter() })); };

  const editor = doc === 'resume' ? <ResumeForm r={resume} set={setR} /> : <LetterForm r={resume} l={letter} set={setL} />;
  const preview = <Preview>{doc === 'resume' ? <ResumePage r={resume} /> : <LetterPage r={resume} l={letter} />}</Preview>;
  return (
    <div className="flex h-full min-h-0 flex-col bg-canvas" data-testid="resume-builder">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-2">
        <Segmented value={doc} onChange={setDoc} aria-label="Document" items={[{ value: 'resume', label: 'Résumé / CV' }, { value: 'letter', label: 'Cover letter' }]} />
        {narrow && <Segmented value={pane} onChange={setPane} aria-label="Edit or preview" items={[{ value: 'edit', label: 'Edit' }, { value: 'preview', label: 'Preview' }]} />}
        <div className="ml-auto flex items-center gap-1">
          <IconButton label="Fill with an example" icon="FlaskConical" onClick={example} />
          <IconButton label="Copy as plain text" icon="Copy" onClick={copy} />
          <IconButton label="Clear" icon="Eraser" onClick={clear} />
          <Button variant="primary" onClick={() => void exportPdf()} disabled={busy}><Icon name={busy ? 'LoaderCircle' : 'FileDown'} size={14} className={busy ? 'animate-spin' : ''} />PDF</Button>
        </div>
      </div>
      {narrow ? (
        <div className="min-h-0 flex-1 overflow-y-auto">{pane === 'edit' ? editor : preview}</div>
      ) : (
        <div className="flex min-h-0 flex-1">
          <div className="w-[420px] shrink-0 overflow-y-auto border-r border-line bg-panel scroll-thin">{editor}</div>
          <div className="min-w-0 flex-1 overflow-y-auto scroll-thin">{preview}</div>
        </div>
      )}
    </div>
  );
}

// ---------- form ----------

function Section({ title, children, open = false, count }: { title: string; children: ReactNode; open?: boolean; count?: number }) {
  return (
    <details open={open} className="group border-b border-line">
      <summary className="flex min-h-[48px] cursor-pointer list-none items-center gap-2 px-4 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden">
        <Icon name="ChevronRight" size={16} className="text-fg-subtle transition-transform group-open:rotate-90" />{title}
        {!!count && <span className="rounded-full bg-raised px-2 text-xs font-normal text-fg-muted">{count}</span>}
      </summary>
      <div className="space-y-3 px-4 pb-4">{children}</div>
    </details>
  );
}
function F({ label, value, onChange, placeholder, multi, rows = 3, type = 'text' }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; multi?: boolean; rows?: number; type?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-fg-muted">{label}</span>
      {multi ? <textarea className={cn(field, 'resize-y leading-6')} rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
        : <input className={field} type={type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />}
    </label>
  );
}
function Two({ children }: { children: ReactNode }) { return <div className="grid grid-cols-2 gap-2">{children}</div>; }

function ListEditor<T extends { id: string }>({ items, set, make, render, noun }: { items: T[]; set: (v: T[]) => void; make: () => T; render: (it: T, up: (p: Partial<T>) => void) => ReactNode; noun: string }) {
  const up = (i: number, p: Partial<T>) => set(items.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= items.length) return; const a = [...items]; [a[i], a[j]] = [a[j], a[i]]; set(a); };
  return (
    <div className="space-y-3">
      {items.map((it, i) => (
        <div key={it.id} className="space-y-2 rounded-xl border border-line bg-canvas/50 p-3">
          {render(it, (p) => up(i, p))}
          <div className="flex justify-end gap-1">
            <IconButton label="Move up" icon="ArrowUp" disabled={i === 0} onClick={() => move(i, -1)} />
            <IconButton label="Move down" icon="ArrowDown" disabled={i === items.length - 1} onClick={() => move(i, 1)} />
            <IconButton label={`Remove this ${noun}`} icon="Trash" onClick={() => set(items.filter((_, j) => j !== i))} />
          </div>
        </div>
      ))}
      <Button onClick={() => set([...items, make()])}><Icon name="Plus" size={14} />Add {noun}</Button>
    </div>
  );
}

function ResumeForm({ r, set }: { r: Resume; set: (p: Partial<Resume>) => void }) {
  return (
    <div>
      <Section title="Design" open>
        <div className="grid grid-cols-2 gap-2">
          {TEMPLATES.map((t) => (
            <button key={t.id} type="button" onClick={() => set({ template: t.id })} aria-pressed={r.template === t.id}
              className={cn('rounded-xl border p-2.5 text-left', r.template === t.id ? 'border-accent bg-accent/10' : 'border-line bg-raised')}>
              <div className="text-sm font-medium text-fg">{t.name}</div><div className="text-xs text-fg-subtle">{t.blurb}</div>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-fg-muted">Colour <input type="color" value={r.accent} onChange={(e) => set({ accent: e.target.value })} className="h-9 w-12 rounded-md border border-line bg-raised p-0.5" /></label>
          <Segmented value={r.paper} onChange={(v) => set({ paper: v })} aria-label="Paper" items={[{ value: 'A4', label: 'A4' }, { value: 'Letter', label: 'US Letter' }]} />
        </div>
      </Section>
      <Section title="About you" open>
        <F label="Full name" value={r.name} onChange={(v) => set({ name: v })} placeholder="Priya Sharma" />
        <F label="Headline" value={r.headline} onChange={(v) => set({ headline: v })} placeholder="Marketing graduate | Social media" />
        <Two><F label="Email" type="email" value={r.email} onChange={(v) => set({ email: v })} /><F label="Phone" type="tel" value={r.phone} onChange={(v) => set({ phone: v })} /></Two>
        <F label="City, country" value={r.location} onChange={(v) => set({ location: v })} />
        <F label="Links (one per line)" multi rows={2} value={r.links} onChange={(v) => set({ links: v })} placeholder="linkedin.com/in/you" />
      </Section>
      <Section title="Summary"><F label="Two or three sentences about you" multi rows={4} value={r.summary} onChange={(v) => set({ summary: v })} /></Section>
      <Section title="Experience" count={r.experience.length}>
        <ListEditor items={r.experience} set={(v) => set({ experience: v })} make={newJob} noun="job" render={(j, up) => <>
          <F label="Job title" value={j.role} onChange={(v) => up({ role: v })} />
          <Two><F label="Company" value={j.org} onChange={(v) => up({ org: v })} /><F label="City" value={j.place} onChange={(v) => up({ place: v })} /></Two>
          <Two><F label="From" value={j.start} onChange={(v) => up({ start: v })} placeholder="Jun 2025" /><F label="To" value={j.end} onChange={(v) => up({ end: v })} placeholder="Present" /></Two>
          <F label="What you did (one point per line)" multi rows={4} value={j.bullets} onChange={(v) => up({ bullets: v })} placeholder="Grew sales by 20%…" />
        </>} />
      </Section>
      <Section title="Education" count={r.education.length}>
        <ListEditor items={r.education} set={(v) => set({ education: v })} make={newSchool} noun="course" render={(e, up) => <>
          <F label="Degree or course" value={e.degree} onChange={(v) => up({ degree: v })} />
          <Two><F label="School or college" value={e.school} onChange={(v) => up({ school: v })} /><F label="City" value={e.place} onChange={(v) => up({ place: v })} /></Two>
          <Two><F label="From" value={e.start} onChange={(v) => up({ start: v })} /><F label="To" value={e.end} onChange={(v) => up({ end: v })} /></Two>
          <F label="Grades, honours" value={e.detail} onChange={(v) => up({ detail: v })} />
        </>} />
      </Section>
      <Section title="Projects" count={r.projects.length}>
        <ListEditor items={r.projects} set={(v) => set({ projects: v })} make={newProject} noun="project" render={(p, up) => <>
          <Two><F label="Name" value={p.name} onChange={(v) => up({ name: v })} /><F label="Link" value={p.link} onChange={(v) => up({ link: v })} /></Two>
          <F label="What it was" multi rows={2} value={p.detail} onChange={(v) => up({ detail: v })} />
        </>} />
      </Section>
      <Section title="Skills, certificates, languages">
        <F label="Skills (commas)" multi rows={2} value={r.skills} onChange={(v) => set({ skills: v })} placeholder="Excel, Canva, Public speaking" />
        <F label="Certifications (one per line)" multi rows={2} value={r.certifications} onChange={(v) => set({ certifications: v })} />
        <F label="Achievements (one per line)" multi rows={2} value={r.achievements} onChange={(v) => set({ achievements: v })} />
        <F label="Languages (commas)" value={r.languages} onChange={(v) => set({ languages: v })} />
      </Section>
      <p className="px-4 py-3 text-xs text-fg-subtle"><Icon name="ShieldCheck" size={12} className="mr-1 inline" />Saved on this device only. Nothing is uploaded.</p>
    </div>
  );
}

function LetterForm({ r, l, set }: { r: Resume; l: Letter; set: (p: Partial<Letter>) => void }) {
  return (
    <div>
      <Section title="The job" open>
        <Two><F label="Role" value={l.role} onChange={(v) => set({ role: v })} placeholder="Junior Designer" /><F label="Company" value={l.company} onChange={(v) => set({ company: v })} /></Two>
        <F label="To" value={l.recipient} onChange={(v) => set({ recipient: v })} />
        <F label="Company address (optional)" multi rows={2} value={l.address} onChange={(v) => set({ address: v })} />
        <F label="Date" value={l.date} onChange={(v) => set({ date: v })} />
      </Section>
      <Section title="Letter" open>
        <F label="Greeting" value={l.greeting} onChange={(v) => set({ greeting: v })} />
        <F label="Body (blank line between paragraphs)" multi rows={10} value={l.body} onChange={(v) => set({ body: v })} />
        <Button onClick={async () => { if (!l.body.trim() || await askConfirm('Replace the body with a fresh draft?')) set({ body: draftLetter(r, l) }); }}><Icon name="WandSparkles" size={14} />Draft from my résumé</Button>
        <F label="Closing" value={l.closing} onChange={(v) => set({ closing: v })} />
        <p className="text-xs text-fg-subtle">The name and contact details come from the résumé. The draft is a fill-in template made on this device; no AI, nothing sent.</p>
      </Section>
    </div>
  );
}

// ---------- preview (HTML, following the PDF's layout) ----------

const PAGE_W = 794; // A4 at 96 dpi
function Preview({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setScale(Math.min(1, (el.clientWidth - 24) / PAGE_W)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="flex justify-center p-3" data-testid="resume-preview">
      <div style={{ width: PAGE_W * scale }}>
        <div style={{ width: PAGE_W, transform: `scale(${scale})`, transformOrigin: 'top left' }} className="min-h-[1123px] bg-white text-[#374151] shadow-lg">{children}</div>
      </div>
    </div>
  );
}

const pt = (n: number) => `${(n * 96) / 72}px`;

function ResumePage({ r }: { r: Resume }) {
  const m = metrics(r.template);
  const acc = r.template !== 'classic';
  const sidebar = r.template === 'sidebar';
  const centred = r.template === 'classic' || r.template === 'compact';
  const contacts = contactLine(r);
  const H = ({ t }: { t: string }) => (
    <div style={{ marginTop: pt(m.gap * 0.6), marginBottom: pt(m.gap * 0.55) }}>
      <div style={{ fontSize: pt(m.head), color: acc ? r.accent : '#111827', letterSpacing: '0.06em', fontWeight: 700 }}>{t.toUpperCase()}</div>
      <div style={{ height: 1, background: acc ? r.accent : '#111827', width: acc ? 80 : '100%', marginTop: 3 }} />
    </div>
  );
  const Entry = ({ title, sub, when }: { title: string; sub: string; when: string }) => (
    <div style={{ marginTop: pt(m.gap * 0.4) }}>
      <div className="flex justify-between gap-3"><b style={{ color: '#111827', fontSize: pt(m.body) }}>{title}</b><span style={{ fontSize: pt(m.small), color: '#6b7280', whiteSpace: 'nowrap' }}>{when}</span></div>
      {sub && <div style={{ fontSize: pt(m.small), color: '#6b7280', fontStyle: 'italic' }}>{sub}</div>}
    </div>
  );
  const Bul = ({ items }: { items: string[] }) => <ul style={{ fontSize: pt(m.body), paddingLeft: 16, listStyle: 'disc' }}>{items.map((b, i) => <li key={i} style={{ lineHeight: m.line }}>{b}</li>)}</ul>;
  const jobs = r.experience.filter((j) => j.role.trim() || j.org.trim());
  const eds = r.education.filter((e) => e.degree.trim() || e.school.trim());
  const pr = r.projects.filter((p) => p.name.trim());
  const side: [string, string[]][] = [['Skills', splitList(r.skills)], ['Certifications', lines(r.certifications)], ['Achievements', lines(r.achievements)], ['Languages', splitList(r.languages)]];
  const main = (
    <div style={{ fontSize: pt(m.body), lineHeight: m.line }}>
      {r.summary.trim() && <><H t={sidebar ? 'Profile' : 'Summary'} /><p>{r.summary}</p></>}
      {jobs.length > 0 && <><H t="Experience" />{jobs.map((j) => <div key={j.id}><Entry title={j.role.trim() || j.org} sub={j.role.trim() ? [j.org, j.place].filter((x) => x.trim()).join(', ') : j.place} when={dates(j.start, j.end)} /><Bul items={lines(j.bullets)} /></div>)}</>}
      {eds.length > 0 && <><H t="Education" />{eds.map((e) => <div key={e.id}><Entry title={e.degree.trim() || e.school} sub={e.degree.trim() ? [e.school, e.place].filter((x) => x.trim()).join(', ') : e.place} when={dates(e.start, e.end)} />{e.detail.trim() && <p>{e.detail}</p>}</div>)}</>}
      {pr.length > 0 && <><H t="Projects" />{pr.map((p) => <div key={p.id}><Entry title={p.name} sub={p.link} when="" />{p.detail.trim() && <p>{p.detail}</p>}</div>)}</>}
      {!sidebar && side.map(([t, items]) => items.length > 0 && <div key={t}><H t={t} />{t === 'Skills' || t === 'Languages' ? <p>{items.join('  ·  ')}</p> : <Bul items={items} />}</div>)}
    </div>
  );
  const head = (
    <div style={{ textAlign: centred ? 'center' : 'left' }}>
      <div style={{ fontSize: pt(m.name), fontWeight: 700, color: centred || sidebar ? '#111827' : r.accent, lineHeight: 1.2 }}>{r.name.trim() || 'Your Name'}</div>
      {r.headline.trim() && <div style={{ fontSize: pt(m.body + 1) }}>{r.headline}</div>}
      {!sidebar && contacts.length > 0 && <div style={{ fontSize: pt(m.small), color: '#6b7280', marginTop: 2 }}>{contacts.join('  ·  ')}</div>}
    </div>
  );
  if (sidebar) {
    return (
      <div className="flex min-h-[1123px]">
        <div style={{ width: '31%', background: `color-mix(in srgb, ${r.accent} 12%, white)`, padding: `${pt(m.margin)} 20px` }}>
          {contacts.length > 0 && <SideBlock t="Contact" items={contacts} r={r} m={m} />}
          {side.map(([t, items]) => items.length > 0 && <SideBlock key={t} t={t} items={items} r={r} m={m} />)}
        </div>
        <div style={{ flex: 1, padding: `${pt(m.margin)} ${pt(m.margin)} ${pt(m.margin)} 22px` }}>{head}{main}</div>
      </div>
    );
  }
  return <div style={{ padding: pt(m.margin) }}>{head}{main}</div>;
}
function SideBlock({ t, items, r, m }: { t: string; items: string[]; r: Resume; m: ReturnType<typeof metrics> }) {
  return (
    <div style={{ marginBottom: pt(m.gap) }}>
      <div style={{ fontSize: pt(m.head), color: r.accent, fontWeight: 700, letterSpacing: '0.06em', marginBottom: 4 }}>{t.toUpperCase()}</div>
      {items.map((x, i) => <div key={i} style={{ fontSize: pt(m.small), lineHeight: m.line, overflowWrap: 'anywhere' }}>{x}</div>)}
    </div>
  );
}

function LetterPage({ r, l }: { r: Resume; l: Letter }) {
  const acc = r.template !== 'classic';
  const paras = useMemo(() => l.body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean), [l.body]);
  return (
    <div style={{ padding: pt(64), fontSize: pt(10.5), lineHeight: 1.45 }}>
      <div style={{ fontSize: pt(20), fontWeight: 700, color: acc ? r.accent : '#111827' }}>{r.name.trim() || 'Your Name'}</div>
      <div style={{ fontSize: pt(9), color: '#6b7280' }}>{contactLine(r).join('  ·  ')}</div>
      <div style={{ height: 1, background: acc ? r.accent : '#111827', margin: '6px 0 22px' }} />
      {l.date && <p style={{ marginBottom: 12 }}>{l.date}</p>}
      {[l.recipient, l.company, ...l.address.split('\n')].filter((x) => x.trim()).map((x, i) => <div key={i}>{x}</div>)}
      <div style={{ height: 14 }} />
      {l.role.trim() && <p style={{ fontWeight: 700, color: '#111827', marginBottom: 10 }}>Re: {l.role}</p>}
      {l.greeting && <p style={{ marginBottom: 10 }}>{l.greeting}</p>}
      {paras.length ? paras.map((p, i) => <p key={i} style={{ marginBottom: 11 }}>{p}</p>) : <p style={{ color: '#9ca3af' }}>Write your letter, or press “Draft from my résumé”.</p>}
      {l.closing && <p style={{ marginTop: 6, marginBottom: 30 }}>{l.closing}</p>}
      <b style={{ color: '#111827' }}>{r.name.trim() || 'Your Name'}</b>
    </div>
  );
}
