import { describe, expect, it, vi } from 'vitest';
import type { AudienceInfo, CategoryInfo, EntryInfo, FunctionInfo, NavStudioInfo } from '../../src/core';

// A minimal `vscode` for the Tools view: tree items, theme icons and an event emitter.
vi.mock('vscode', () => {
  class TreeItem { id?: string; description?: string; iconPath?: unknown; contextValue?: string; tooltip?: unknown; command?: unknown; constructor(public label: string, public collapsibleState: number) {} }
  class ThemeIcon { static Folder = { id: 'folder' }; constructor(public id: string) {} }
  class EventEmitter<T> { private fns: ((v: T) => void)[] = []; event = (fn: (v: T) => void) => { this.fns.push(fn); return { dispose() {} }; }; fire(v: T) { this.fns.forEach((f) => f(v)); } }
  class MarkdownString { constructor(public value: string) {} }
  return { TreeItem, ThemeIcon, EventEmitter, MarkdownString, TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 } };
});
vi.mock('../../src/toolPanel', () => ({ treeIcon: (_c: unknown, icon: string, hue: number) => (icon ? { icon, hue } : undefined) }));

const CATS: CategoryInfo[] = [
  { id: 'developer', name: 'Developer', icon: 'Code2', hue: 160 },
  { id: 'data', name: 'Data', icon: 'Braces', hue: 200 },
  { id: 'pdf', name: 'PDF', icon: 'FileText', hue: 5 },
  { id: 'business', name: 'Business', icon: 'Briefcase', hue: 240 },
];
const e = (slug: string, name: string, category: string, tool = slug): EntryInfo => ({ slug, name, tool, toolName: name, category, description: `${name}.`, icon: 'Box', hue: 1 });
const ENTRIES: EntryInfo[] = [
  e('json-tools', 'JSON Formatter', 'data'), e('json-formatter', 'Format JSON', 'data', 'json-tools'),
  e('csv-tools', 'CSV Tools', 'data'), e('base64', 'Base64', 'developer'), e('regex-studio', 'Regex', 'developer'),
  e('pdf-organise', 'PDF Organise', 'pdf'), e('pdf-merge', 'Merge PDFs', 'pdf', 'pdf-organise'), e('mail-merge', 'Mail Merge', 'business'),
  e('devvy-connections', 'Connections', 'developer'),
];
const AUDIENCES: AudienceInfo[] = [
  { kind: 'team', id: 'engineering', name: 'Engineering', icon: 'CodeXml', tools: ['json-tools', 'base64', 'regex-studio', 'csv-tools'],
    groups: [{ id: 'backend', name: 'Backend & APIs', tools: ['json-tools', 'base64'] }, { id: 'qa', name: 'QA & testing', tools: ['regex-studio'] }] },
  { kind: 'team', id: 'hr', name: 'HR & People', icon: 'Users', tools: ['mail-merge', 'pdf-organise'], starter: ['mail-merge', 'pdf-merge', 'devvy-connections', 'nope'] },
  { kind: 'team', id: 'sales', name: 'Sales', icon: 'Handshake', tools: [] },
  { kind: 'industry', id: 'healthcare', name: 'Healthcare', icon: 'HeartPulse', tools: ['pdf-organise'], starter: ['pdf-merge', 'json-tools'] },
];

const core = { entries: () => ENTRIES, textModes: () => [{ tool: 'base64' }], categories: () => CATS, audiences: () => AUDIENCES as AudienceInfo[] | undefined,
  functions: (): FunctionInfo[] => [] };
vi.mock('../../src/core', () => ({ loadCore: () => core }));

import { ToolsTree, type Node } from '../../src/tree';
import { cleanGroupBy, functionGroups, groupCodicon, groupTools, studiosIn, topGroups } from '../../src/toolGroups';
import { PINNED_MAX, cleanMyTeam, pinnedSlugs, resolveMyTeam } from '../../src/myTeam';

function context(state: Record<string, unknown> = {}) {
  return { globalState: { get: (k: string, d?: unknown) => (k in state ? state[k] : d), update: async (k: string, v: unknown) => { state[k] = v; } }, extensionUri: {} } as any;
}
/** What the view shows: every row's id, label, description, icon and context, depth first, all folders expanded. */
function render(tree: ToolsTree, node?: Node, depth = 0): string[] {
  return tree.getChildren(node).flatMap((n) => {
    const it = tree.getTreeItem(n) as any;
    const line = `${'  '.repeat(depth)}${it.id} | ${it.label} | ${it.description ?? ''} | ${JSON.stringify(it.iconPath)} | ${it.contextValue}`;
    return [line, ...render(tree, n, depth + 1)];
  });
}

/** The tree as it was built before teams and industries (category folders only), for comparison. */
function legacyRender(favs: string[], recent: string[]): string[] {
  const tools = ENTRIES.filter((x) => x.slug === x.tool && x.tool !== 'devvy-connections');
  const out: string[] = [];
  const row = (x: EntryInfo, parent: string, depth: number) => {
    const fav = favs.includes(x.tool) || favs.includes(x.slug);
    const ctx = `devvyTool${x.tool === 'base64' ? ' text' : ''}${fav ? ' fav' : ''}`;
    const desc = parent === 'favorites' || parent === 'recent' ? CATS.find((c) => c.id === x.category)!.name : '';
    out.push(`${'  '.repeat(depth)}${parent}/${x.slug} | ${x.name} | ${desc} | ${JSON.stringify({ icon: x.icon, hue: x.hue })} | ${ctx}`);
  };
  if (favs.length) { out.push('section:favorites | Favorites |  | {"id":"star-full"} | devvySection favorites'); favs.forEach((f) => row(ENTRIES.find((x) => x.slug === f)!, 'favorites', 1)); }
  if (recent.length) { out.push('section:recent | Recent |  | {"id":"history"} | devvySection recent'); recent.forEach((f) => row(ENTRIES.find((x) => x.slug === f)!, 'recent', 1)); }
  for (const c of CATS) {
    const list = tools.filter((t) => t.category === c.id).sort((a, b) => a.name.localeCompare(b.name));
    if (!list.length) continue;
    out.push(`category:${c.id} | ${c.name} | ${list.length} | ${JSON.stringify({ icon: c.icon, hue: c.hue })} | devvyCategory`);
    list.forEach((x) => row(x, c.id, 1));
  }
  return out;
}

describe('Tools view grouping', () => {
  it('by default groups by category exactly as before', () => {
    const tree = new ToolsTree(context({ 'devvy.favoriteTools': ['base64'], 'devvy.recentlyOpenedTools': ['mail-merge'] }));
    expect(tree.groupBy).toBe('category');
    const shown = render(tree);
    expect(shown).toEqual(legacyRender(['base64'], ['mail-merge']));
    expect(shown.filter((l) => !l.startsWith(' ')).map((l) => l.split(' | ')[0])).toEqual(['section:favorites', 'section:recent', 'category:developer', 'category:data', 'category:pdf', 'category:business']);
  });

  it('an unknown or missing setting is the default', () => {
    expect(cleanGroupBy(undefined)).toBe('category');
    expect(cleanGroupBy('nope')).toBe('category');
    expect(cleanGroupBy('team')).toBe('team');
    const tree = new ToolsTree(context());
    tree.setGroupBy('nonsense');
    expect(render(tree)).toEqual(legacyRender([], []));
  });

  it('groups by team, with Engineering’s sub-groups, and leaves out empty teams', () => {
    const tree = new ToolsTree(context());
    let fired = 0;
    tree.onDidChangeTreeData(() => fired++);
    tree.setGroupBy('team');
    expect(fired).toBe(1);
    const shown = render(tree);
    expect(shown.filter((l) => !l.startsWith(' ')).map((l) => l.split(' | ').slice(0, 3).join(' | '))).toEqual(['team:engineering | Engineering | 4', 'team:hr | HR & People | 2']);
    expect(shown).toContain('  team:engineering/backend | Backend & APIs | 2 | {"id":"code"} | devvyGroup');
    expect(shown.some((l) => l.startsWith('    team:engineering/backend/json-tools | JSON Formatter'))).toBe(true);
    // csv-tools is in Engineering but in none of the sub-groups shown: it stays at the team's own level.
    expect(shown.some((l) => l.startsWith('  team:engineering/csv-tools | CSV Tools'))).toBe(true);
    expect(shown.some((l) => l.includes('Sales'))).toBe(false);
  });

  it('groups by industry', () => {
    const tree = new ToolsTree(context());
    tree.setGroupBy('industry');
    expect(render(tree)).toEqual([
      'industry:healthcare | Healthcare | 1 | {"id":"heart"} | devvyGroup',
      '  industry:healthcare/pdf-organise | PDF Organise |  | {"icon":"Box","hue":1} | devvyTool',
    ]);
  });

  it('falls back to categories with an older core that has no teams', () => {
    const saved = core.audiences;
    core.audiences = () => undefined;
    try {
      expect(topGroups('team', ENTRIES.filter((x) => x.slug === x.tool), CATS, undefined).map((g) => g.key)).toEqual(['category:developer', 'category:data', 'category:pdf', 'category:business']);
    } finally { core.audiences = saved; }
  });

  it('lists each folder’s tools by name, one row per screen', () => {
    const g = topGroups('team', ENTRIES.filter((x) => x.slug === x.tool), CATS, AUDIENCES).find((x) => x.key === 'team:hr')!;
    expect(groupTools(g, ENTRIES.filter((x) => x.slug === x.tool)).map((x) => x.slug)).toEqual(['mail-merge', 'pdf-organise']);
    expect(groupCodicon('team:engineering/backend')).toBe('code');
    expect(groupCodicon('team:unknown')).toBe('folder');
  });
});

describe('My team pinned section', () => {
  it('with no team set the tree is exactly as before', () => {
    const tree = new ToolsTree(context({ 'devvy.favoriteTools': ['base64'] }));
    tree.setMyTeam({ team: null, industry: null });
    expect(render(tree)).toEqual(legacyRender(['base64'], []));
  });

  it('pins the team’s starter set first, then its industry’s, above favourites and the groups', () => {
    const tree = new ToolsTree(context({ 'devvy.favoriteTools': ['base64'] }));
    let fired = 0;
    tree.onDidChangeTreeData(() => fired++);
    tree.setMyTeam({ team: 'hr', industry: 'healthcare' });
    expect(fired).toBe(1);
    tree.setMyTeam({ team: 'hr', industry: 'healthcare' });
    expect(fired).toBe(1);
    const shown = render(tree);
    // Settings pages (devvy-connections) and unknown slugs are left out; a mode is listed as itself, once.
    expect(shown.slice(0, 5)).toEqual([
      'section:mine | For HR & People | Healthcare | {"id":"organization"} | devvySection mine',
      '  mine/mail-merge | Mail Merge | Business | {"icon":"Box","hue":1} | devvyTool',
      '  mine/pdf-merge | Merge PDFs | PDF | {"icon":"Box","hue":1} | devvyTool',
      '  mine/json-tools | JSON Formatter | Data | {"icon":"Box","hue":1} | devvyTool',
      'section:favorites | Favorites |  | {"id":"star-full"} | devvySection favorites',
    ]);
    // Everything below is what it was without a team.
    expect(shown.slice(4)).toEqual(legacyRender(['base64'], []));
  });

  it('an industry alone pins its tools; tools the role turns off are left out', () => {
    const tree = new ToolsTree(context({ 'devvy.toolAccess': { role: { id: 'r', name: 'R', mode: 'block', categories: [], tools: ['json-tools'] } } }));
    tree.setMyTeam({ team: null, industry: 'healthcare' });
    const shown = render(tree);
    expect(shown.slice(0, 3)).toEqual([
      'section:mine | For Healthcare |  | {"id":"heart"} | devvySection mine',
      '  mine/pdf-merge | Merge PDFs | PDF | {"icon":"Box","hue":1} | devvyTool',
      'category:developer | Developer | 2 | {"icon":"Code2","hue":160} | devvyCategory',
    ]);
  });

  it('pins nothing with an older core that has no starter sets', () => {
    expect(pinnedSlugs({ team: 'engineering', industry: null }, AUDIENCES, () => true)).toEqual([]);
    const many = Array.from({ length: 20 }, (_, i) => `t${i}`);
    expect(pinnedSlugs({ team: 'x', industry: null }, [{ kind: 'team', id: 'x', name: 'X', icon: '', tools: [], starter: many }], () => true)).toHaveLength(PINNED_MAX);
  });

  it('checks setting values against the core’s teams and industries', () => {
    expect(cleanMyTeam({ team: 'hr', industry: 'healthcare' }, AUDIENCES)).toEqual({ team: 'hr', industry: 'healthcare' });
    expect(cleanMyTeam({ team: 'healthcare', industry: 'hr' }, AUDIENCES)).toEqual({ team: null, industry: null });
    expect(cleanMyTeam({ team: '', industry: 3 }, AUDIENCES)).toEqual({ team: null, industry: null });
    expect(cleanMyTeam({ team: 'Bad Id!' })).toEqual({ team: null, industry: null });
  });
});

describe('My team sync with the app', () => {
  const none = { team: null, industry: null };
  const hr = { team: 'hr', industry: null };
  const mkt = { team: 'marketing', industry: 'healthcare' };
  it('a change made in a page is kept', () => {
    expect(resolveMyTeam(hr, true, mkt, false)).toEqual(mkt);
    expect(resolveMyTeam(hr, true, none, false)).toEqual(none);
  });
  it('at start, settings that were ever set win, even cleared', () => {
    expect(resolveMyTeam(hr, true, mkt, true)).toEqual(hr);
    expect(resolveMyTeam(none, true, mkt, true)).toEqual(none);
  });
  it('at start, with settings never set, the page’s values are taken', () => {
    expect(resolveMyTeam(none, false, mkt, true)).toEqual(mkt);
    expect(resolveMyTeam(none, false, none, true)).toEqual(none);
  });
});

describe('business functions of a company edition (Function ▸ Category ▸ Tool)', () => {
  const FNS: FunctionInfo[] = [
    { id: 'engineering', name: 'Engineering', icon: 'Code2', categories: [
      { id: 'developer', name: 'Developer', icon: 'Code2', hue: 160, tools: ['base64', 'regex-studio'] },
      { id: 'data', name: 'Data', icon: 'Braces', hue: 200, tools: ['csv-tools', 'json-tools'] }] },
    { id: 'people', name: 'People & HR', icon: 'Users', categories: [
      { id: 'data', name: 'Data', icon: 'Braces', hue: 200, tools: ['csv-tools'] },
      { id: 'business', name: 'Business', icon: 'Briefcase', hue: 240, tools: ['mail-merge'] },
      { id: 'pdf', name: 'PDF', icon: 'FileText', hue: 5, tools: ['nothing-here'] }] },
    { id: 'more', name: 'More', icon: 'Ellipsis', more: true, categories: [{ id: 'pdf', name: 'PDF', icon: 'FileText', hue: 5, tools: ['pdf-organise'] }] },
  ];
  const withFunctions = (fn: () => void) => { core.functions = () => FNS; try { fn(); } finally { core.functions = () => []; } };

  it('builds two levels, one tool keyed under each function, empty categories left out', () => {
    const tools = ENTRIES.filter((x) => x.slug === x.tool);
    const g = functionGroups(FNS, tools);
    expect(g.map((x) => `${x.key} ${x.count}`)).toEqual(['function:engineering 4', 'function:people 2', 'function:more 1']);
    expect(g[1].groups!.map((x) => x.key)).toEqual(['function:people/data', 'function:people/business']);
    expect(g[0].groups![1]).toMatchObject({ name: 'Data', icon: 'Braces', hue: 200, lucide: true, tools: ['csv-tools', 'json-tools'] });
    expect(functionGroups(FNS, tools.filter((x) => x.tool === 'pdf-organise')).map((x) => x.key)).toEqual(['function:more']);
    expect(groupCodicon('function:people')).toBe('briefcase');
    expect(groupCodicon('function:more')).toBe('ellipsis');
  });

  it('shows functions first by default; the same tool appears under two functions with unique row ids', () => withFunctions(() => {
    const tree = new ToolsTree(context());
    const shown = render(tree);
    expect(shown.filter((l) => !l.startsWith(' ')).map((l) => l.split(' | ')[0])).toEqual(['function:engineering', 'function:people', 'function:more']);
    const csv = shown.filter((l) => l.includes('| CSV Tools |')).map((l) => l.trim().split(' | ')[0]);
    expect(csv).toEqual(['function:engineering/data/csv-tools', 'function:people/data/csv-tools']);
    const ids = shown.map((l) => l.trim().split(' | ')[0]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(shown).toContain('  function:people/data | Data | 1 | {"icon":"Braces","hue":200} | devvyGroup');
    expect(shown).toContain('function:engineering | Engineering | 4 | {"id":"briefcase"} | devvyGroup');
  }));

  it('still groups by team or industry when asked, and by category without functions', () => withFunctions(() => {
    const tree = new ToolsTree(context());
    tree.setGroupBy('team');
    expect(render(tree).filter((l) => !l.startsWith(' ')).map((l) => l.split(' | ')[0])).toEqual(['team:engineering', 'team:hr']);
  }));
});

describe('Tools view: studios (Category ▸ Studio ▸ Section)', () => {
  const NAV: NavStudioInfo[] = [
    { id: 'json', name: 'JSON Studio', icon: 'Braces', description: 'JSON.', categories: ['data'], tools: ['json-tools'],
      sections: [{ id: 'format', name: 'Format', items: [{ slug: 'json-tools', name: 'JSON Formatter', tool: 'json-tools' }] },
        { id: 'convert', name: 'Convert', items: [{ slug: 'csv-tools', name: 'CSV Tools', tool: 'csv-tools' }, { slug: 'json-formatter', name: 'Format JSON', tool: 'json-tools' }] }] },
    { id: 'csv', name: 'CSV Studio', icon: 'Sheet', description: 'CSV.', categories: ['data'], tools: ['csv-tools'],
      sections: [{ id: 'tools', name: 'Tools', items: [{ slug: 'csv-tools', name: 'CSV Tools', tool: 'csv-tools' }] }] },
    { id: 'encode', name: 'Encode', icon: 'Binary', description: 'Enc.', categories: ['developer'], tools: ['base64', 'regex-studio'],
      sections: [{ id: 'b64', name: 'Base64', items: [{ slug: 'base64', name: 'Base64', tool: 'base64' }] }, { id: 'regex', name: 'Regex', items: [{ slug: 'regex-studio', name: 'Regex', tool: 'regex-studio' }] }] },
    { id: 'pdf', name: 'PDF Studio', icon: 'FileText', description: 'PDF.', categories: ['pdf'], tools: ['pdf-organise'],
      sections: [{ id: 'organise', name: 'Organise', items: [{ slug: 'pdf-organise', name: 'PDF Organise', tool: 'pdf-organise' }] }] },
  ];
  const withNav = (fn: () => void) => { (core as { nav?: () => NavStudioInfo[] }).nav = () => NAV; try { fn(); } finally { delete (core as { nav?: unknown }).nav; } };

  it('groups a folder into studios, keeping only the sections whose screens are shown', () => {
    const shown = new Set(['json-tools', 'csv-tools', 'base64']);
    const r = studiosIn(['json-tools', 'csv-tools', 'mine'], NAV, shown, 'data');
    expect(r.studios.map((s) => s.id)).toEqual(['csv', 'json']);
    expect(r.loose).toEqual(['mine']);
    // Hidden screens never appear; a studio left with one item shows as it.
    const enc = studiosIn(['base64'], NAV, shown).studios[0];
    expect(enc.sections.map((s) => s.id)).toEqual(['b64']);
    expect(enc.single).toBe('base64');
    expect(studiosIn(['csv-tools'], NAV, new Set(['csv-tools'])).studios[0].single).toBe('csv-tools');
  });

  it('lists studios under categories, sections under studios and items under a section of several', () => withNav(() => {
    const tree = new ToolsTree(context());
    const shown = render(tree);
    const ids = shown.map((l) => l.trim().split(' | ')[0]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(shown).toContain('category:data | Data | 2 | {"icon":"Braces","hue":200} | devvyCategory');
    expect(shown).toContain('  data/studio:json | JSON Studio | 2 | {"icon":"Braces","hue":200} | devvyStudio');
    expect(shown.some((l) => l.startsWith('    data/studio:json/convert | Convert | 2 '))).toBe(true);
    expect(shown.some((l) => l.startsWith('      data/studio:json/convert/json-formatter | Format JSON '))).toBe(true);
    // A studio of one screen shows as that screen; a screen no studio owns stays a screen row.
    expect(shown.some((l) => l.startsWith('  pdf/pdf-organise | PDF Organise'))).toBe(true);
    expect(shown.some((l) => l.startsWith('  business/mail-merge | Mail Merge'))).toBe(true);
    const sec = tree.getChildren({ kind: 'studio', studio: NAV[0], parent: 'data' })[0];
    expect((tree.getTreeItem(sec) as { command?: { arguments: string[] } }).command?.arguments).toEqual(['json-tools']);
  }));

  it('groups a team by the studios owning its screens', () => withNav(() => {
    const tree = new ToolsTree(context());
    tree.setGroupBy('team');
    const shown = render(tree);
    expect(shown.some((l) => l.includes('/studio:encode | Encode'))).toBe(true);
  }));
});
