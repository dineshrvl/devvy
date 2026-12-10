/**
 * Résumé / CV and cover letter: the data, an example, plain text for job sites, and the PDF (real,
 * selectable text that applicant tracking systems can read, drawn with jsPDF and the bundled Noto Sans).
 * The preview in _ResumeView.tsx follows the same layout rules in HTML.
 */
import { useNotoSans } from '~/tools/_shared/pdf-export';

export type ResumeTemplate = 'classic' | 'modern' | 'sidebar' | 'compact';
export const TEMPLATES: { id: ResumeTemplate; name: string; blurb: string }[] = [
  { id: 'classic', name: 'Classic', blurb: 'Centred name, ruled sections. Safe for any job.' },
  { id: 'modern', name: 'Modern', blurb: 'Your colour on the name and headings.' },
  { id: 'sidebar', name: 'Sidebar', blurb: 'Contacts and skills in a side column.' },
  { id: 'compact', name: 'Compact', blurb: 'Smaller type to fit one page.' },
];

export interface Job { id: string; role: string; org: string; place: string; start: string; end: string; bullets: string }
export interface School { id: string; degree: string; school: string; place: string; start: string; end: string; detail: string }
export interface Project { id: string; name: string; link: string; detail: string }

export interface Resume {
  name: string; headline: string; email: string; phone: string; location: string;
  /** One per line: LinkedIn, portfolio, GitHub… */
  links: string;
  summary: string;
  experience: Job[];
  education: School[];
  projects: Project[];
  /** Comma or line separated. */
  skills: string;
  /** One per line. */
  certifications: string;
  languages: string;
  /** One per line. */
  achievements: string;
  template: ResumeTemplate;
  accent: string;
  paper: 'A4' | 'Letter';
}

export interface Letter { recipient: string; company: string; address: string; role: string; date: string; greeting: string; body: string; closing: string }

const rid = () => Math.random().toString(36).slice(2, 9);
export const newJob = (): Job => ({ id: rid(), role: '', org: '', place: '', start: '', end: '', bullets: '' });
export const newSchool = (): School => ({ id: rid(), degree: '', school: '', place: '', start: '', end: '', detail: '' });
export const newProject = (): Project => ({ id: rid(), name: '', link: '', detail: '' });

export const emptyResume = (): Resume => ({
  name: '', headline: '', email: '', phone: '', location: '', links: '', summary: '',
  experience: [newJob()], education: [newSchool()], projects: [],
  skills: '', certifications: '', languages: '', achievements: '',
  template: 'classic', accent: '#0e7490', paper: 'A4',
});

export const sampleResume = (): Resume => ({
  name: 'Priya Sharma', headline: 'Marketing graduate | Social media and content',
  email: 'priya.sharma@example.com', phone: '+91 98765 43210', location: 'Pune, India',
  links: 'linkedin.com/in/priya-example\npriya-portfolio.example.com',
  summary: 'Marketing graduate with two internships in social media and content. Grew a college club\'s Instagram from 800 to 6,000 followers in a year and ran campaigns for three local businesses. Looking for a junior marketing role.',
  experience: [
    { id: rid(), role: 'Social Media Intern', org: 'Brightleaf Foods', place: 'Pune', start: 'Jun 2025', end: 'Dec 2025',
      bullets: 'Planned and posted 60 reels; average reach up 3x\nWrote captions and stories for a festival campaign with 120k views\nReported weekly results to the marketing lead' },
    { id: rid(), role: 'Content Intern', org: 'StudyNest', place: 'Remote', start: 'Jan 2025', end: 'May 2025',
      bullets: 'Wrote 25 blog posts on exam preparation\nMade carousel posts that doubled saves' },
  ],
  education: [{ id: rid(), degree: 'BBA, Marketing', school: 'City College of Commerce', place: 'Pune', start: '2022', end: '2025', detail: 'CGPA 8.4 / 10. Head of the Marketing Club.' }],
  projects: [{ id: rid(), name: 'Local cafe launch', link: '', detail: 'Planned a two-week launch on Instagram and WhatsApp for a new cafe; 400 visits in the first week.' }],
  skills: 'Content writing, Instagram and Reels, Canva, Google Analytics, Excel, Public speaking',
  certifications: 'Google Digital Marketing Fundamentals (2024)',
  languages: 'English, Hindi, Marathi',
  achievements: 'Winner, inter-college ad-making contest 2024',
  template: 'classic', accent: '#0e7490', paper: 'A4',
});

export const emptyLetter = (): Letter => ({
  recipient: 'Hiring Manager', company: '', address: '', role: '',
  date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
  greeting: 'Dear Hiring Manager,',
  body: '',
  closing: 'Yours sincerely,',
});

/** A first draft from the résumé and the role: three short paragraphs to edit (no AI, nothing sent). */
export function draftLetter(r: Resume, l: Letter): string {
  const role = l.role.trim() || 'the role';
  const company = l.company.trim() || 'your company';
  const lastJob = r.experience.find((j) => j.role.trim() || j.org.trim());
  const skills = splitList(r.skills).slice(0, 3);
  const p1 = `I am writing to apply for ${role} at ${company}. ${r.headline.trim() ? `As a ${r.headline.split('|')[0].trim().toLowerCase()}, ` : ''}I would bring care, energy and a record of getting results.`;
  const p2 = lastJob
    ? `Most recently I worked as ${lastJob.role.trim() || 'a team member'}${lastJob.org.trim() ? ` at ${lastJob.org.trim()}` : ''}${firstBullet(lastJob) ? `, where I ${lowerFirst(firstBullet(lastJob))}` : ''}.${skills.length ? ` My strengths include ${joinWords(skills)}.` : ''}`
    : skills.length ? `My strengths include ${joinWords(skills)}.` : 'Tell them about your most relevant experience here.';
  const p3 = `I would welcome the chance to talk about how I can help ${company}. Thank you for your time and consideration.`;
  return [p1, p2, p3].join('\n\n');
}
const firstBullet = (j: Job) => j.bullets.split('\n').map((b) => b.trim().replace(/^[-•*]\s*/, '')).find(Boolean)?.replace(/\.$/, '') ?? '';
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const joinWords = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

export const splitList = (s: string): string[] => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
export const lines = (s: string): string[] => s.split('\n').map((x) => x.trim().replace(/^[-•*]\s*/, '')).filter(Boolean);
export const dates = (a: string, b: string) => [a.trim(), b.trim()].filter(Boolean).join(' – ');
export const contactLine = (r: Resume): string[] => [r.email, r.phone, r.location, ...lines(r.links)].map((x) => x.trim()).filter(Boolean);

/** The résumé as plain text, for job sites that ask you to paste it. */
export function resumeText(r: Resume): string {
  const out: string[] = [];
  const h = (t: string) => { out.push('', t.toUpperCase()); };
  out.push(r.name.trim());
  if (r.headline.trim()) out.push(r.headline.trim());
  const c = contactLine(r);
  if (c.length) out.push(c.join(' | '));
  if (r.summary.trim()) { h('Summary'); out.push(r.summary.trim()); }
  const jobs = r.experience.filter((j) => j.role.trim() || j.org.trim());
  if (jobs.length) {
    h('Experience');
    for (const j of jobs) {
      out.push([j.role, j.org].map((x) => x.trim()).filter(Boolean).join(', ') + (dates(j.start, j.end) ? ` (${dates(j.start, j.end)})` : ''));
      for (const b of lines(j.bullets)) out.push(`- ${b}`);
    }
  }
  const eds = r.education.filter((e) => e.degree.trim() || e.school.trim());
  if (eds.length) {
    h('Education');
    for (const e of eds) {
      out.push([e.degree, e.school].map((x) => x.trim()).filter(Boolean).join(', ') + (dates(e.start, e.end) ? ` (${dates(e.start, e.end)})` : ''));
      if (e.detail.trim()) out.push(e.detail.trim());
    }
  }
  const pr = r.projects.filter((p) => p.name.trim());
  if (pr.length) { h('Projects'); for (const p of pr) { out.push(p.name.trim() + (p.link.trim() ? ` (${p.link.trim()})` : '')); if (p.detail.trim()) out.push(p.detail.trim()); } }
  if (splitList(r.skills).length) { h('Skills'); out.push(splitList(r.skills).join(', ')); }
  if (lines(r.certifications).length) { h('Certifications'); out.push(...lines(r.certifications)); }
  if (lines(r.achievements).length) { h('Achievements'); out.push(...lines(r.achievements)); }
  if (splitList(r.languages).length) { h('Languages'); out.push(splitList(r.languages).join(', ')); }
  return out.join('\n').trim() + '\n';
}

export const fileBase = (r: Resume, what: string) => `${(r.name.trim() || 'My').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}-${what}`;

type Rgb = [number, number, number];
const hexRgb = (hex: string): Rgb => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0x0e7490;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const tint = (c: Rgb, k: number): Rgb => c.map((v) => Math.round(v + (255 - v) * k)) as Rgb;

/** Sizes per template (points). */
export function metrics(t: ResumeTemplate) {
  const compact = t === 'compact';
  return { name: compact ? 20 : 24, head: compact ? 9.5 : 10.5, body: compact ? 9 : 10, small: compact ? 8 : 8.8, gap: compact ? 8 : 12, line: compact ? 1.25 : 1.32, margin: compact ? 36 : 46 };
}

/** The résumé as a PDF. */
export async function resumePdf(r: Resume): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: r.paper === 'Letter' ? 'letter' : 'a4', compress: true });
  let fam = 'helvetica';
  try { await useNotoSans(doc); fam = 'NotoSans'; } catch { /* built-in font */ }
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const m = metrics(r.template);
  const ACC = hexRgb(r.accent), INK: Rgb = [17, 24, 39], BODY: Rgb = [55, 65, 81], MUTED: Rgb = [107, 114, 128];
  const accentOn = r.template !== 'classic';
  const font = (size: number, bold = false, color: Rgb = BODY, italic = false) => {
    doc.setFont(fam, bold ? 'bold' : italic && fam === 'NotoSans' ? 'italic' : 'normal'); doc.setFontSize(size); doc.setTextColor(...color);
  };
  const sidebar = r.template === 'sidebar';
  const sideW = sidebar ? W * 0.31 : 0;
  // Main column.
  const X0 = sidebar ? sideW + 22 : m.margin, X1 = W - m.margin, MW = X1 - X0;
  const bottom = H - m.margin;
  let y = m.margin;
  let page = 1;
  const paintSide = () => { if (sidebar) { doc.setFillColor(...tint(ACC, 0.88)); doc.rect(0, 0, sideW, H, 'F'); } };
  paintSide();
  const need = (h: number) => { if (y + h > bottom) { doc.addPage(); page++; paintSide(); y = m.margin; } };
  const lh = (size: number) => size * m.line;
  const para = (text: string, x: number, width: number, size = m.body, color: Rgb = BODY, bold = false) => {
    font(size, bold, color);
    for (const ln of doc.splitTextToSize(text, width) as string[]) { need(lh(size)); doc.text(ln, x, y + size * 0.8); y += lh(size); }
  };
  const heading = (t: string) => {
    need(m.head * 2.6);
    y += m.gap * 0.6;
    font(m.head, true, accentOn ? ACC : INK);
    doc.text(t.toUpperCase(), X0, y + m.head * 0.8, { charSpace: 0.6 });
    y += m.head * 1.25;
    doc.setDrawColor(...(accentOn ? ACC : INK)); doc.setLineWidth(r.template === 'classic' ? 0.7 : 0.5);
    doc.line(X0, y, accentOn ? X0 + Math.min(60, MW) : X1, y);
    y += m.gap * 0.55;
  };
  const entry = (title: string, sub: string, when: string) => {
    need(lh(m.body) * 2.2);
    font(m.body, true, INK);
    const whenW = when ? (font(m.small, false, MUTED), doc.getTextWidth(when) + 8) : 0;
    font(m.body, true, INK);
    const tl = doc.splitTextToSize(title, MW - whenW) as string[];
    doc.text(tl[0] ?? '', X0, y + m.body * 0.8);
    if (when) { font(m.small, false, MUTED); doc.text(when, X1, y + m.body * 0.8, { align: 'right' }); }
    y += lh(m.body);
    for (const extra of tl.slice(1)) { font(m.body, true, INK); need(lh(m.body)); doc.text(extra, X0, y + m.body * 0.8); y += lh(m.body); }
    if (sub) { font(m.small, false, MUTED, true); need(lh(m.small)); doc.text(doc.splitTextToSize(sub, MW)[0] ?? '', X0, y + m.small * 0.8); y += lh(m.small); }
  };
  const bullets = (items: string[]) => {
    for (const b of items) {
      font(m.body);
      const ls = doc.splitTextToSize(b, MW - 12) as string[];
      ls.forEach((ln, i) => { need(lh(m.body)); if (i === 0) { doc.setFillColor(...(accentOn ? ACC : BODY)); doc.circle(X0 + 3, y + m.body * 0.5, 1.3, 'F'); } font(m.body); doc.text(ln, X0 + 12, y + m.body * 0.8); y += lh(m.body); });
    }
  };

  // Header.
  const contacts = contactLine(r);
  if (r.template === 'classic' || r.template === 'compact') {
    font(m.name, true, INK); doc.text(r.name.trim() || 'Your Name', W / 2, y + m.name * 0.8, { align: 'center' }); y += m.name * 1.2;
    if (r.headline.trim()) { font(m.body + 1, false, BODY); doc.text(doc.splitTextToSize(r.headline.trim(), MW)[0], W / 2, y + m.body, { align: 'center' }); y += lh(m.body + 1); }
    if (contacts.length) { font(m.small, false, MUTED); for (const ln of doc.splitTextToSize(contacts.join('  ·  '), MW) as string[]) { doc.text(ln, W / 2, y + m.small, { align: 'center' }); y += lh(m.small); } }
    y += 2;
  } else {
    font(m.name, true, sidebar ? INK : ACC); doc.text(doc.splitTextToSize(r.name.trim() || 'Your Name', MW)[0], X0, y + m.name * 0.8); y += m.name * 1.15;
    if (r.headline.trim()) para(r.headline.trim(), X0, MW, m.body + 1, BODY);
    if (!sidebar && contacts.length) para(contacts.join('  ·  '), X0, MW, m.small, MUTED);
  }

  if (r.summary.trim()) { heading(sidebar ? 'Profile' : 'Summary'); para(r.summary.trim(), X0, MW); }
  const jobs = r.experience.filter((j) => j.role.trim() || j.org.trim());
  if (jobs.length) {
    heading('Experience');
    jobs.forEach((j, i) => { if (i) y += m.gap * 0.5; entry(j.role.trim() || j.org.trim(), j.role.trim() ? [j.org, j.place].map((x) => x.trim()).filter(Boolean).join(', ') : j.place.trim(), dates(j.start, j.end)); bullets(lines(j.bullets)); });
  }
  const eds = r.education.filter((e) => e.degree.trim() || e.school.trim());
  if (eds.length) {
    heading('Education');
    eds.forEach((e, i) => { if (i) y += m.gap * 0.5; entry(e.degree.trim() || e.school.trim(), e.degree.trim() ? [e.school, e.place].map((x) => x.trim()).filter(Boolean).join(', ') : e.place.trim(), dates(e.start, e.end)); if (e.detail.trim()) para(e.detail.trim(), X0, MW); });
  }
  const pr = r.projects.filter((p) => p.name.trim());
  if (pr.length) {
    heading('Projects');
    pr.forEach((p, i) => { if (i) y += m.gap * 0.5; entry(p.name.trim(), p.link.trim(), ''); if (p.detail.trim()) para(p.detail.trim(), X0, MW); });
  }
  const side: [string, string[]][] = [
    ['Skills', splitList(r.skills)], ['Certifications', lines(r.certifications)], ['Achievements', lines(r.achievements)], ['Languages', splitList(r.languages)],
  ];
  if (!sidebar) {
    for (const [t, items] of side) {
      if (!items.length) continue;
      heading(t);
      if (t === 'Skills' || t === 'Languages') para(items.join('  ·  '), X0, MW); else bullets(items);
    }
  } else {
    // The side column: its own cursor, from the first page on.
    const SX = 20, SW = sideW - 34;
    let sy = m.margin, sp = 1;
    doc.setPage(1);
    const sneed = (h: number) => { if (sy + h > bottom) { sp++; if (sp > page) { doc.addPage(); page++; paintSide(); } doc.setPage(sp); sy = m.margin; } };
    const sh = (t: string) => { sneed(m.head * 3); sy += m.gap * 0.4; font(m.head, true, ACC); doc.text(t.toUpperCase(), SX, sy + m.head * 0.8, { charSpace: 0.6 }); sy += m.head * 1.6; };
    const st = (t: string, size = m.small) => { font(size, false, BODY); for (const ln of doc.splitTextToSize(t, SW) as string[]) { sneed(lh(size)); doc.text(ln, SX, sy + size * 0.8); sy += lh(size); } };
    if (contacts.length) { sh('Contact'); contacts.forEach((c) => st(c)); }
    for (const [t, items] of side) { if (!items.length) continue; sh(t); items.forEach((it) => st(it)); }
  }
  return doc.output('blob');
}

/** The cover letter as a PDF, with the same header as the résumé. */
export async function letterPdf(r: Resume, l: Letter): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: r.paper === 'Letter' ? 'letter' : 'a4', compress: true });
  let fam = 'helvetica';
  try { await useNotoSans(doc); fam = 'NotoSans'; } catch { /* built-in font */ }
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const M = 64, MW = W - 2 * M;
  const ACC = hexRgb(r.accent), INK: Rgb = [17, 24, 39], BODY: Rgb = [55, 65, 81], MUTED: Rgb = [107, 114, 128];
  const font = (s: number, b = false, c: Rgb = BODY) => { doc.setFont(fam, b ? 'bold' : 'normal'); doc.setFontSize(s); doc.setTextColor(...c); };
  let y = M;
  const put = (t: string, size = 10.5, color: Rgb = BODY, bold = false, after = 0) => {
    font(size, bold, color);
    for (const ln of doc.splitTextToSize(t, MW) as string[]) { if (y + size * 1.45 > H - M) { doc.addPage(); y = M; } doc.text(ln, M, y + size * 0.8); y += size * 1.45; }
    y += after;
  };
  put(r.name.trim() || 'Your Name', 20, r.template === 'classic' ? INK : ACC, true, 2);
  const c = contactLine(r);
  if (c.length) put(c.join('  ·  '), 9, MUTED, false, 4);
  doc.setDrawColor(...(r.template === 'classic' ? INK : ACC)); doc.setLineWidth(0.6); doc.line(M, y, W - M, y); y += 22;
  if (l.date.trim()) put(l.date.trim(), 10.5, BODY, false, 10);
  for (const ln of [l.recipient, l.company, ...l.address.split('\n')]) if (ln.trim()) put(ln.trim());
  y += 12;
  if (l.role.trim()) { put(`Re: ${l.role.trim()}`, 10.5, INK, true, 8); }
  if (l.greeting.trim()) put(l.greeting.trim(), 10.5, BODY, false, 8);
  for (const p of l.body.split(/\n\s*\n/)) if (p.trim()) put(p.trim().replace(/\s*\n\s*/g, ' '), 10.5, BODY, false, 9);
  y += 4;
  if (l.closing.trim()) put(l.closing.trim(), 10.5, BODY, false, 26);
  put(r.name.trim() || 'Your Name', 10.5, INK, true);
  return doc.output('blob');
}
