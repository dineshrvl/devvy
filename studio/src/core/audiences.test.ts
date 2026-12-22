import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { icons } from 'lucide-react';
import { allEntries, allTools, findEntry, getTool, isListed, modeListed, searchEntries, type Entry } from './registry';
import { CATEGORIES } from './types';
import { FUNCTIONS } from './functions';
import { TEMPLATES } from '~/workflows/templates';
import {
  AUDIENCES, AUDIENCE_TABLES, ENGINEERING_GROUPS, INDUSTRIES, ROLE_REDIRECTS, TEAMS,
  audiencesOf, engineeringGroupsOf, inAudience, industriesOf, plannedJobs, realJobs, searchAudiences, teamsOf,
} from './audiences';

const ids = new Set(AUDIENCES.map((a) => a.id));
/** The screen a job's tool or mode id opens. */
const screenOf = (id: string) => findEntry(id)?.tool.id;

describe('teams and industries', () => {
  it('has the teams and industries of the plan, each fully described', () => {
    expect(TEAMS.map((t) => t.name)).toEqual(['Engineering', 'Product & Design', 'Marketing & Content', 'Sales', 'Customer Support', 'HR & People',
      'Finance & Accounting', 'Operations & Supply chain', 'Legal & Compliance', 'IT & Admin', 'Data & Analytics', 'Everyone']);
    expect(INDUSTRIES.map((t) => t.name)).toEqual(['Software & SaaS', 'Healthcare', 'Manufacturing', 'Retail & E-commerce', 'Logistics', 'Banking & Finance',
      'Education', 'Media & Creators', 'Real estate', 'Legal services', 'Government & Non-profit']);
    expect(ids.size).toBe(AUDIENCES.length);
    for (const a of AUDIENCES) {
      expect(a.id, a.id).toMatch(/^[a-z][a-z-]*$/);
      expect(a.icon && a.pain && a.audience, a.id).toBeTruthy();
      expect(icons[a.icon as keyof typeof icons], `${a.id}: lucide icon ${a.icon}`).toBeTruthy();
      expect(a.pain.length, a.id).toBeLessThan(170);
      expect(a.jobs.length, a.id).toBeGreaterThanOrEqual(4);
      expect(a.jobs.length, a.id).toBeLessThanOrEqual(8);
      for (const t of a.terms) expect(t, a.id).toBe(t.toLowerCase());
    }
  });

  it('jobs name real tools or modes and real workflow templates; planned jobs say what is missing', () => {
    const templates = new Set(TEMPLATES.map((t) => t.id));
    for (const a of AUDIENCES) for (const j of a.jobs) {
      if (j.planned) {
        expect(j.tools, `${a.id}: ${j.outcome}`).toEqual([]);
        expect(j.note, `${a.id}: ${j.outcome}`).toBeTruthy();
        continue;
      }
      expect(j.tools.length, `${a.id}: ${j.outcome}`).toBeGreaterThan(0);
      for (const id of j.tools) {
        const e = findEntry(id);
        expect(e, `${a.id}: ${id} is not a tool or mode`).toBeTruthy();
        expect(e!.alias, `${a.id}: ${id} is an alias; name the screen or mode`).toBeFalsy();
      }
      if (j.workflow) expect(templates.has(j.workflow), `${a.id}: workflow ${j.workflow}`).toBe(true);
    }
  });

  it('every team and industry has at least 5 real tools in its jobs, and more in its list', () => {
    for (const a of AUDIENCES) {
      const fromJobs = new Set(realJobs(a).flatMap((j) => j.tools.map(screenOf)));
      expect(fromJobs.size, `${a.id}: screens in its jobs`).toBeGreaterThanOrEqual(5);
      const members = allTools().filter((t) => inAudience(t, a.id));
      expect(members.length, a.id).toBeGreaterThanOrEqual(5);
      expect(members.length, `${a.id} is everything`).toBeLessThan(allTools().length);
      for (const s of fromJobs) expect(inAudience(getTool(s!)!, a.id), `${a.id}: ${s}`).toBe(true);
    }
  });

  it('the gap list is not empty, and only planned jobs are in it', () => {
    const gaps = AUDIENCES.flatMap((a) => plannedJobs(a));
    expect(gaps.length).toBeGreaterThan(10);
    for (const g of gaps) expect(g.planned).toBe(true);
  });

  it('override tables name real screens, categories and audiences', () => {
    const { TEAM_BY_CATEGORY, INDUSTRY_BY_CATEGORY, EXTRA, ONLY } = AUDIENCE_TABLES;
    for (const c of CATEGORIES) { expect(TEAM_BY_CATEGORY[c.id], c.id).toBeTruthy(); expect(INDUSTRY_BY_CATEGORY[c.id], c.id).toBeTruthy(); }
    expect([...Object.keys(EXTRA), ...Object.keys(ONLY)].filter((id) => !getTool(id)), 'ids that are not screens').toEqual([]);
    for (const list of [...Object.values(EXTRA), ...Object.values(ONLY), ...Object.values(TEAM_BY_CATEGORY), ...Object.values(INDUSTRY_BY_CATEGORY)]) {
      for (const a of list) expect(ids.has(a), a).toBe(true);
    }
  });

  it('engineering is the developer functions, as sub-groups', () => {
    const eng = TEAMS.find((t) => t.id === 'engineering')!;
    expect(eng.groups).toEqual(['backend', 'frontend', 'devops', 'network', 'qa', 'data', 'security']);
    for (const g of ENGINEERING_GROUPS) expect(FUNCTIONS.some((f) => f.id === g)).toBe(true);
    for (const t of allTools()) expect(teamsOf(t).includes('engineering'), t.id).toBe(engineeringGroupsOf(t).length > 0);
    expect(teamsOf(getTool('json-tools')!)).toContain('engineering');
  });

  it('does not touch categories: every tool still has its own, and a tool can be in many audiences', () => {
    const cats = new Set(CATEGORIES.map((c) => c.id));
    for (const t of allTools()) expect(cats.has(t.category), t.id).toBe(true);
    expect(audiencesOf(getTool('pdf-security')!).length).toBeGreaterThan(3);
    expect(industriesOf(getTool('codes')!)).toEqual(expect.arrayContaining(['retail-ecommerce', 'logistics']));
  });
});

describe('old role pages', () => {
  it('every function has a redirect to a team page (and an Engineering sub-group anchor)', () => {
    expect(Object.keys(ROLE_REDIRECTS).sort()).toEqual(FUNCTIONS.map((f) => f.id).sort());
    for (const [fn, to] of Object.entries(ROLE_REDIRECTS)) {
      const m = /^\/teams\/([a-z-]+)\/(?:#([a-z-]+))?$/.exec(to);
      expect(m, `${fn}: ${to}`).toBeTruthy();
      expect(TEAMS.some((t) => t.id === m![1]), to).toBe(true);
      if (m![2]) expect(ENGINEERING_GROUPS).toContain(m![2]);
    }
  });
  it('the staging server redirects each one too', () => {
    const caddy = readFileSync(resolve(__dirname, '../../../deploy/staging/Caddyfile'), 'utf8');
    for (const [fn, to] of Object.entries(ROLE_REDIRECTS)) {
      // A team page that became a sector page redirects as well: then the old address goes straight to the final page.
      const moved = caddy.split('\n').map((l) => l.trim().split(/\s+/)).find((w) => w[0] === 'redir' && w[1] === to)?.[2];
      expect(caddy, fn).toContain(`redir /tools/for/${fn}/ ${moved ?? to} permanent`);
    }
  });
});

/** The search as it was before teams and industries: the ranking every existing query must keep. */
function legacySearch(query: string, limit = 50): Entry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const words = q.split(/\s+/);
  const scored: { e: Entry; s: number }[] = [];
  for (const e of allEntries()) {
    if (!isListed(e.tool) || (e.mode && !modeListed(e.mode))) continue;
    if (!words.every((w) => e.haystack.includes(w))) continue;
    const name = e.name.toLowerCase();
    let s = 0;
    if (name === q) s += 100;
    else if (name.startsWith(q)) s += 60;
    else if (name.includes(q)) s += 40;
    if (!e.alias && e.slug.replace(/-/g, ' ').includes(q)) s += 15;
    if (!e.mode && e.slug === e.tool.id) s += 5;
    scored.push({ e, s: s - name.length / 100 });
  }
  scored.sort((a, b) => b.s - a.s || Number(!!a.e.alias) - Number(!!b.e.alias));
  const seen = new Set<string>();
  const out: Entry[] = [];
  for (const { e } of scored) {
    if (e.mode) { out.push(e); continue; }
    if (seen.has(e.tool.id)) continue;
    seen.add(e.tool.id);
    out.push(e);
  }
  return out.slice(0, limit);
}

const slugs = (l: Entry[]) => l.map((e) => e.slug);

describe('search through teams and industries', () => {
  const QUERIES = ['json', 'pdf', 'merge pdf', 'base64', 'csv', 'regex', 'image', 'resize', 'qr', 'password', 'uuid', 'word count', 'cron', 'timestamp',
    'compress', 'jwt', 'excel', 'sql', 'diff', 'colour', 'video', 'invoice', 'loan', 'barcode', 'hash', 'markdown', 'redact', 'api', 'docker', 'unit'];

  it('keeps the top results of existing queries exactly as they were', () => {
    // A query with fewer than 10 results may gain more after them (tools of a matching job), never before them.
    for (const q of QUERIES) {
      const before = slugs(legacySearch(q, 10));
      expect(slugs(searchEntries(q, 10)).slice(0, before.length), q).toEqual(before);
    }
  });

  it('keeps every direct name match in its place', () => {
    for (const q of QUERIES) {
      const before = legacySearch(q, 500).filter((e) => e.name.toLowerCase().includes(q) || (!e.alias && e.slug.replace(/-/g, ' ').includes(q)));
      expect(slugs(searchEntries(q, 500).slice(0, before.length)), q).toEqual(slugs(before));
    }
  });

  it('finds tools by team and industry names: hr, hospital, factory', () => {
    expect(searchAudiences('hr').audiences.map((a) => a.id)).toEqual(['hr']);
    expect(searchAudiences('hospital').audiences.map((a) => a.id)).toEqual(['healthcare']);
    expect(searchAudiences('factory').audiences.map((a) => a.id)).toEqual(['manufacturing']);
    expect(searchAudiences('law firm').audiences.map((a) => a.id)).toContain('legal-services');
    const hr = slugs(searchEntries('hr', 60));
    expect(hr).toEqual(expect.arrayContaining(['mail-merge', 'pdf-form-filler']));
    const hospital = slugs(searchEntries('hospital', 60));
    expect(hospital).toEqual(expect.arrayContaining(['pdf-security', 'pdf-ocr-tools', 'file-encryption']));
    expect(slugs(searchEntries('factory', 60))).toEqual(expect.arrayContaining(['codes', 'qr-reader']));
  });

  it('ranks team matches below direct name matches', () => {
    // "mail merge" is a direct name match and stays first; HR's other tools follow it.
    const r = slugs(searchEntries('merge', 200));
    const legacy = slugs(legacySearch('merge', 200));
    expect(r.slice(0, 10)).toEqual(legacy.slice(0, 10));
  });

  it('matches whole words: "hr" does not find HR through other words, a job outcome finds its tools', () => {
    expect(searchAudiences('thr').audiences).toEqual([]);
    expect(searchAudiences('payslips').jobTools).toEqual([]);   // planned: no tools yet
    expect(searchAudiences('offer letters').jobTools).toContain('mail-merge');
  });
});
