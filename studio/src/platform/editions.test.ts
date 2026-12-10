/**
 * Company editions (platform/edition.ts, scripts/edition.mjs): every edition in editions/ is valid
 * and fits the catalogue; an edition regroups, hides and adds tools and applies its look; and
 * without an edition the app is exactly the public one.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The sandbox needs a browser's iframe and Worker; here the code runs directly, with the same arguments.
vi.mock('~/usertools/sandbox', () => ({
  runUserCode: vi.fn(async (code: string, d: { input: string; options: Record<string, unknown>; vars: Record<string, string> }) => {
    const fn = new (Object.getPrototypeOf(async () => undefined).constructor)('input', 'options', 'vars', 'console', code);
    const value = await fn(d.input, d.options, d.vars, console);
    return { ok: true, text: String(value), json: false, logs: [] };
  }),
}));
import { listEditions, loadEdition } from '../../scripts/edition.mjs';
import { allTools, findEntry, getTool, listedTools, searchEntries, setEditionCatalogue } from '~/core/registry';
import { CATEGORIES } from '~/core/types';
import { runMode } from '~/core/runner';
import { api } from '~/platform/api';
import {
  applyEdition, categoryInfo, categoryLabel, editionCatalog, editionUpdateUrl, licensingOff, categoryList, edition, groupList, hidesDevvy, paletteVars, productName, setEditionForTests,
  shows, supportLink, themeCss, type EditionPayload,
} from './edition';
import { editionTools, installEditionTools } from './editionTools';
import { breadcrumb, cleanFunction, functionProblems, functionTree, functionsOf, hasFunctions, resolveFunctions, viaFor } from './editionFunctions';
import { can, needsPro, planOf, useLicence } from './license';

const load = (id: string): EditionPayload => {
  const { payload, errors } = loadEdition(id);
  expect(errors).toEqual([]);
  return payload as EditionPayload;
};
const builtInIds = () => new Set(allTools().map((t) => t.id));

afterEach(() => { setEditionForTests(null); setEditionCatalogue(); });

describe('without an edition (the public app)', () => {
  it('is not an edition, and everything reads as before', () => {
    expect(edition()).toBeNull();
    expect(productName()).toBe('Devvy Studio');
    expect(hidesDevvy()).toBe(false);
    for (const t of ['toolBuilder', 'ai', 'mcp', 'workflows', 'toolPacks', 'toolAccess', 'collections', 'requestTool'] as const) expect(shows(t)).toBe(true);
    expect(supportLink('x')).toBeUndefined();
    expect(groupList()).toEqual([]);
  });

  it('keeps the categories, their order and names unchanged', () => {
    expect(categoryList()).toBe(CATEGORIES);
    expect(categoryList().map((c) => `${c.id}:${c.name}`)).toMatchInlineSnapshot(`
      [
        "developer:Developer",
        "data:Data",
        "text:Text",
        "api:API",
        "devops:DevOps",
        "office:Sheets & Office",
        "security:Security",
        "images:Images",
        "pdf:PDF",
        "media:Audio & Video",
        "files:Files",
        "design:Design",
        "utilities:Utilities",
        "business:Business",
        "social:Social",
        "workflows:Workflows",
        "my-tools:My Tools",
      ]
    `);
    expect(categoryLabel('office')).toBe('Sheets & Office');
  });

  it('leaves the catalogue alone: installing no edition changes nothing', () => {
    const before = allTools().map((t) => t.id);
    installEditionTools(null);
    expect(allTools().map((t) => t.id)).toEqual(before);
    expect(editionTools(null)).toEqual([]);
    const style = document.getElementById('edition-theme');
    applyEdition();
    expect(document.getElementById('edition-theme')).toBe(style);
  });
});

describe('every edition in editions/', () => {
  const ids: string[] = listEditions();
  it('has the template', () => { expect(ids).toContain('example'); });

  it.each(ids)('%s is valid and fits the catalogue', (id) => {
    const p = load(id);
    const builtIn = builtInIds();
    for (const t of p.tools) expect(builtIn.has(t.id), `edition tool "${t.id}" uses the id of a public tool: give it a new id and hide the public one`).toBe(false);
    for (const h of p.config.hiddenTools ?? []) expect(builtIn.has(h), `hiddenTools: "${h}" is not a public tool id`).toBe(true);
    const tools = editionTools(p);
    expect(tools.map((t) => t.id)).toEqual(p.tools.map((t) => t.id));
    setEditionForTests(p); installEditionTools(p);
    for (const pin of p.config.pinnedTools ?? []) expect(findEntry(pin), `pinnedTools: "${pin}" is not a tool`).toBeTruthy();
    // A byline shows "by <logo> <org>": it needs the org's name.
    if (p.config.logoAs === 'byline') expect(p.config.org, 'logoAs "byline" needs "org"').toBeTruthy();
    // Business functions: every mapped tool exists, and no function is empty.
    expect(functionProblems()).toEqual([]);
  });
});

describe('schema and folder checks', () => {
  const tmp = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'editions-'));
    fs.cpSync(path.resolve(__dirname, '../../../editions/example'), path.join(dir, 'example'), { recursive: true });
    return dir;
  };
  const edit = (dir: string, fn: (c: any) => void) => {
    const f = path.join(dir, 'example', 'edition.json');
    const c = JSON.parse(fs.readFileSync(f, 'utf8')); fn(c); fs.writeFileSync(f, JSON.stringify(c));
  };

  it('accepts the template and inlines script.js', () => {
    const p = load('example');
    const tidy = JSON.parse(p.tools.find((t) => t.id === 'tidy-lines')!.json);
    expect(tidy.script.code).toContain('options.dedupe');
    expect(p.logo).toMatch(/^data:image\/svg\+xml;base64,/);
  });

  it('rejects a bad edition.json with a line per problem', () => {
    const dir = tmp();
    edit(dir, (c) => {
      c.id = 'other'; c.colour = 'red'; c.theme.light.accent = 'orange';
      c.groups[1].categories.push('developer'); c.groups.push({ id: 'x', name: 'X', categories: ['nope'] });
      c.tools.missing = { category: 'text' }; c.supportUrl = 'http://insecure'; c.licensing = 'no';
    });
    const { errors } = loadEdition('example', dir);
    const all = errors.join('\n');
    expect(all).toMatch(/must NOT have additional properties \(colour\)/);
    expect(all).toMatch(/theme\/light\/accent: must match pattern/);
    expect(all).toMatch(/supportUrl: must match pattern/);
    expect(all).toMatch(/licensing: must be boolean/);
    expect(all).toMatch(/groups\.x: no category "nope"/);
    expect(all).toMatch(/id is "other" but the folder is "example"/);
    expect(all).toMatch(/category "developer" is in both "engineering" and "office"/);
    expect(all).toMatch(/tools\.missing: there is no tools\/missing\/ folder/);
  });

  it('rejects a tool that is not a valid devvy-tool, a missing logo and a bad folder name', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'example', 'tools', 'tidy-lines', 'devvy-tool.json'), JSON.stringify({ format: 'devvy-tool', version: 1, kind: 'http', name: 'x' }));
    fs.mkdirSync(path.join(dir, 'example', 'tools', 'Bad_Name'));
    fs.rmSync(path.join(dir, 'example', 'logo.svg'));
    const all = loadEdition('example', dir).errors.join('\n');
    expect(all).toMatch(/tools\/tidy-lines\/devvy-tool.json\/: must have required property 'http'/);
    expect(all).toMatch(/Bad_Name: the folder name is the tool id/);
    expect(all).toMatch(/logo: logo.svg not found/);
  });

  it('takes an icon set and a font as one file per weight, inlined into the build', () => {
    const dir = tmp();
    fs.mkdirSync(path.join(dir, 'example', 'fonts'));
    for (const w of ['400', '600']) fs.writeFileSync(path.join(dir, 'example', 'fonts', `brand-${w}.woff2`), `woff2-${w}`);
    edit(dir, (c) => { c.icons = 'tabler'; c.theme.font = 'Brand, sans-serif'; c.theme.fontFile = { 400: 'fonts/brand-400.woff2', 600: 'fonts/brand-600.woff2' }; });
    const { payload, errors } = loadEdition('example', dir);
    expect(errors).toEqual([]);
    expect(payload!.config.icons).toBe('tabler');
    const ff = payload!.fontFile as Record<string, string>;
    expect(Object.keys(ff)).toEqual(['400', '600']);
    expect(ff['600']).toBe(`data:font/woff2;base64,${Buffer.from('woff2-600').toString('base64')}`);

    edit(dir, (c) => { c.icons = 'emoji'; c.theme.fontFile = { bold: 'fonts/brand-400.woff2', 700: 'fonts/missing.woff2' }; });
    const all = loadEdition('example', dir).errors.join('\n');
    expect(all).toMatch(/icons: must be equal to one of the allowed values/);
    expect(all).toMatch(/fontFile/);
  });

  it('checks its own categories, moved tools and placeholders', () => {
    const dir = tmp();
    edit(dir, (c) => {
      c.categories = [{ id: 'networking', name: 'Networking' }, { id: 'developer', name: 'Dup' }];
      c.groups.push({ id: 'net', name: 'Networking', categories: ['networking'] });
      c.toolCategories = { 'rf-link': 'networking', 'json-tools': 'nowhere' };
      c.catalogUrl = 'https://tools.example.internal'; c.catalogKey = 'TODO-key'; c.updatePubkey = 'TODO';
    });
    const { errors, warnings } = loadEdition('example', dir);
    expect(errors.join('\n')).toMatch(/categories: "developer" is a built-in category/);
    expect(errors.join('\n')).toMatch(/toolCategories\.json-tools: no category "nowhere"/);
    expect(errors.join('\n')).not.toMatch(/groups\.net/);
    expect(warnings).toEqual(expect.arrayContaining(['catalogUrl: https://tools.example.internal', 'catalogKey: TODO-key', 'updatePubkey: TODO']));
  });

  it('checks the business functions (schema v1.1)', () => {
    const dir = tmp();
    edit(dir, (c) => {
      c.functions.push(
        { id: 'engineering', name: 'Dup', categories: [{ id: 'text' }] },
        { id: 'ops', name: 'Ops', categories: [{ id: 'nowhere' }, { id: 'pdf' }, { id: 'pdf', tools: [] }, { id: 'text', tools: ['fancy-text'] }], pinned: ['fancy-text'] },
        { id: 'more', name: 'More', categories: [{ id: 'text' }] },
        { id: 'bare', name: 'Bare', categories: [] },
        { id: 'Bad Id', name: 'X', categories: [{ id: 'text', extra: 1 }] },
      );
    });
    const all = loadEdition('example', dir).errors.join('\n');
    expect(all).toMatch(/functions: two functions have the id "engineering"/);
    expect(all).toMatch(/functions\.ops: no category "nowhere"/);
    expect(all).toMatch(/functions\.ops: category "pdf" is listed twice/);
    expect(all).toMatch(/functions\.ops\.pdf: tools is empty/);
    expect(all).toMatch(/functions\.ops\.text: "fancy-text" is in hiddenTools/);
    expect(all).toMatch(/functions\.ops\.pinned: "fancy-text" is in hiddenTools/);
    expect(all).toMatch(/functions\.more: "more" is kept/);
    expect(all).toMatch(/functions\.bare: has no categories/);
    expect(all).toMatch(/functions\/\d+\/categories: must NOT have fewer than 1 items/);
    expect(all).toMatch(/functions\/\d+\/id: must match pattern/);
    expect(all).toMatch(/must NOT have additional properties \(extra\)/);
  });

  it('takes an edition with functions and no groups, and one from before functions; not one with neither', () => {
    const dir = tmp();
    edit(dir, (c) => { delete c.groups; });
    expect(loadEdition('example', dir).errors).toEqual([]);
    edit(dir, (c) => { c.groups = [{ id: 'eng', name: 'Engineering', categories: ['developer'] }]; delete c.functions; });
    expect(loadEdition('example', dir).errors).toEqual([]);
    edit(dir, (c) => { delete c.groups; });
    expect(loadEdition('example', dir).errors.join('\n')).toMatch(/must have required property 'groups'/);
    edit(dir, (c) => { c.functions = []; });
    expect(loadEdition('example', dir).errors.join('\n')).toMatch(/functions: give at least one function|must NOT have fewer than 1 items/);
  });

  it('takes the JetBrains plugin\'s icons as SVG files in the edition folder', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'example', 'tw.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13"/>');
    edit(dir, (c) => { c.jetbrains.toolWindowIcon = 'tw.svg'; c.jetbrains.toolWindowIconDark = 'tw.svg'; });
    expect(loadEdition('example', dir).errors).toEqual([]);
    edit(dir, (c) => { c.jetbrains.toolWindowIcon = 'logo.png'; c.jetbrains.toolWindowIconDark = 'missing.svg'; });
    fs.writeFileSync(path.join(dir, 'example', 'logo.png'), 'png');
    const all = loadEdition('example', dir).errors.join('\n');
    expect(all).toMatch(/jetbrains.toolWindowIcon: logo.png must be .svg/);
    expect(all).toMatch(/jetbrains.toolWindowIconDark: missing.svg not found/);
    edit(dir, (c) => { delete c.jetbrains.toolWindowIcon; c.jetbrains.toolWindowIconDark = 'tw.svg'; });
    expect(loadEdition('example', dir).errors.join('\n')).toMatch(/give jetbrains.toolWindowIcon too/);
  });

  it('refuses files outside the edition folder', () => {
    const dir = tmp();
    edit(dir, (c) => { c.logo = '../escape.svg'; });
    expect(loadEdition('example', dir).errors.join('\n')).toMatch(/logo/);
  });
});

describe('with an edition', () => {
  const use = () => { const p = load('example'); setEditionForTests(p); installEditionTools(p); return p; };

  it('names the product, hides public marketing and follows its toggles', () => {
    use();
    expect(productName()).toBe('Toolbox');
    expect(hidesDevvy()).toBe(true);
    expect(shows('toolPacks')).toBe(false);
    expect(shows('workflows')).toBe(true);
    expect(supportLink('csv to parquet')).toBe('https://intranet.example.com/toolbox/help?tool=csv+to+parquet');
  });

  it('groups the categories, renames them and keeps every category reachable', () => {
    use();
    const list = categoryList();
    expect(list.map((c) => c.id).sort()).toEqual(CATEGORIES.map((c) => c.id).sort());
    expect(list[0]).toMatchObject({ id: 'developer', group: { id: 'engineering', name: 'Engineering' } });
    expect(list.find((c) => c.id === 'office')).toMatchObject({ name: 'Spreadsheets', group: { name: 'Office Utils' } });
    expect(groupList().map((g) => g.name)).toEqual(['Engineering', 'Office Utils', 'Everyday use']);
    expect(categoryLabel('images')).toBe('Everyday use');
  });

  it('puts categories in no group under More', () => {
    const p = load('example');
    setEditionForTests({ ...p, config: { ...p.config, groups: [{ id: 'eng', name: 'Engineering', categories: ['developer'] }] } });
    const list = categoryList();
    expect(list[0].group?.name).toBe('Engineering');
    expect(list.slice(1).every((c) => c.group?.id === 'more')).toBe(true);
    expect(list).toHaveLength(CATEGORIES.length);
  });

  it('removes hidden tools from the catalogue, lists and search, and adds its own', () => {
    expect(getTool('fancy-text')).toBeTruthy();
    use();
    expect(getTool('fancy-text')).toBeUndefined();
    expect(listedTools().some((t) => t.id === 'fancy-text')).toBe(false);
    expect(searchEntries('fancy text').some((e) => e.tool.id === 'fancy-text')).toBe(false);
    const tidy = getTool('tidy-lines')!;
    expect(tidy).toMatchObject({ name: 'Tidy Lines', category: 'text', icon: 'ListChecks' });
    expect(searchEntries('tidy lines')[0].tool.id).toBe('tidy-lines');
    expect(getTool('status-check')).toMatchObject({ category: 'devops' });
    setEditionCatalogue();
    expect(getTool('fancy-text')).toBeTruthy();
    expect(getTool('tidy-lines')).toBeUndefined();
  });

  it('adds categories of its own and moves public tools into them', () => {
    const p = load('example');
    const config = { ...p.config, categories: [{ id: 'networking', name: 'Networking', icon: 'Network' }],
      groups: [{ id: 'net', name: 'Networking', categories: ['networking' as never] }, ...(p.config.groups ?? [])], toolCategories: { 'rf-link': 'networking' } };
    const ed = { ...p, config };
    setEditionForTests(ed); installEditionTools(ed);
    expect(getTool('rf-link')?.category).toBe('networking');
    expect(categoryList()[0]).toMatchObject({ id: 'networking', name: 'Networking', icon: 'Network', group: { id: 'net' } });
    expect(categoryInfo('networking')).toMatchObject({ name: 'Networking' });
    expect(categoryLabel('networking' as never)).toBe('Networking');
    expect(groupList()[0].categories.map((c) => c.id)).toEqual(['networking']);
    setEditionCatalogue();
    expect(getTool('rf-link')?.category).toBe('devops');
  });

  it('names its catalog and update server, and the public app has neither', () => {
    expect(editionCatalog()).toBeNull();
    expect(editionUpdateUrl()).toBeUndefined();
    const p = load('example');
    setEditionForTests({ ...p, config: { ...p.config, catalogUrl: 'https://tools.example.com', catalogKey: 'k:x', updateUrl: 'https://tools.example.com/releases/desktop/latest.json' } });
    expect(editionCatalog()).toEqual({ url: 'https://tools.example.com', key: 'k:x', name: 'Toolbox tools' });
    expect(editionUpdateUrl()).toBe('https://tools.example.com/releases/desktop/latest.json');
  });

  it('runs its script tools through the sandbox like any custom tool', async () => {
    use();
    const tool = getTool('tidy-lines')!;
    const r = await runMode(tool.modes![0], { input: { src: ' b \n a\n\nb ' }, files: {}, opt: { sort: true, dedupe: true } }, [], api, new AbortController().signal);
    expect(JSON.stringify(r)).toContain('a\\nb');
  });
});

describe('look and feel', () => {
  it('turns a palette into the app\'s colour variables', () => {
    const v = paletteVars({ accent: '#c2410c', panel: '#ffffff', fg: '#000000' });
    expect(v['--accent']).toBe('194 65 12');
    expect(v['--primary']).toBe('17 88% 40%');
    expect(v['--accent-primary']).toBe('#c2410c');
    expect(v['--background']).toBe('0 0% 100%');
  });

  it('overrides the default Light and Dark themes only, with font, radius and density', () => {
    const css = themeCss({ light: { accent: '#c2410c' }, dark: { accent: '#fb923c' }, font: '"Segoe UI", Arial', radius: 12, density: 'comfortable' });
    expect(css).toContain(':root:not(.dark):not([data-theme]) {\n  --accent: 194 65 12;');
    expect(css).toContain(':root.dark:not([data-theme]) {\n  --accent: 251 146 60;');
    expect(css).toContain('--radius: 0.75rem;');
    expect(css).toContain('html { font-size: 17px; }');
    expect(css).toContain('body, .font-sans { font-family: "Segoe UI", Arial; }');
  });

  it('registers a bundled font: one variable file, or one face per weight', () => {
    const t = { light: {}, dark: {}, font: 'Brand, sans-serif' };
    expect(themeCss(t, 'data:font/woff2;base64,AA')).toContain('@font-face { font-family: "Brand"; src: url(data:font/woff2;base64,AA) format("woff2"); font-weight: 100 900;');
    const css = themeCss(t, { 400: 'data:a', 700: 'data:b' });
    expect(css.match(/@font-face/g)).toHaveLength(2);
    expect(css).toContain('src: url(data:a) format("woff2"); font-weight: 400;');
    expect(css).toContain('src: url(data:b) format("woff2"); font-weight: 700;');
    expect(themeCss({ light: {}, dark: {} }, { 400: 'data:a' })).not.toContain('@font-face');
  });

  it('applies the edition to the page: stylesheet, title, favicon', () => {
    const p = load('example');
    setEditionForTests(p);
    applyEdition();
    const style = document.getElementById('edition-theme')!;
    expect(style.textContent).toContain('--accent: 47 111 79;');
    expect(document.title).toBe('Toolbox');
    expect(document.querySelector('link[rel~="icon"]')!.getAttribute('href')).toBe(p.favicon);
    expect(document.documentElement.dataset.edition).toBe('example');
    // The light accent really reaches the page's computed variables.
    document.documentElement.classList.remove('dark');
    expect(getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()).toBe('47 111 79');
    style.remove(); delete document.documentElement.dataset.edition;
  });
});

describe('licensing', () => {
  const free = { plan: 'community', pro: false, features: [], activated: false, reason: '', device: { id: '', name: '' }, build: { version: '', released: '' },
    policy: { version: 7, categories: ['pdf'], tools: [], modes: [], all_backend_modes: false } } as any;
  const pdfTool = { id: 'x', name: 'X', description: '', category: 'pdf' } as any;

  it('follows the licence in the public app and in an edition with licensing (the default)', () => {
    expect(licensingOff()).toBe(false);
    expect(can(null, 'mcp')).toBe(false);
    setEditionForTests(load('example'));
    expect(load('example').config.licensing).toBe(true);
    expect(licensingOff()).toBe(false);
    expect(planOf(free)).toBe('community');
    expect(can(free, 'tool-builder')).toBe(false);
    expect(needsPro(free.policy, pdfTool)).toBe(true);
  });

  it('is Enterprise with every feature, and never asks anyone, in an edition with "licensing": false', async () => {
    const p = load('example');
    setEditionForTests({ ...p, config: { ...p.config, licensing: false } });
    expect(licensingOff()).toBe(true);
    expect(planOf(null)).toBe('enterprise');
    expect(planOf(free)).toBe('enterprise');
    for (const f of ['tool-builder', 'tool-access', 'mcp', 'workflow-ai', 'a-feature-added-later']) expect(can(free, f)).toBe(true);
    expect(needsPro(free.policy, pdfTool)).toBe(false);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await useLicence.getState().load();
    await useLicence.getState().activate('DVY-AAAAA-AAAAA-AAAAA-AAAAA-AAAAA');
    await useLicence.getState().refresh();
    await useLicence.getState().deactivate();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(useLicence.getState().status).toMatchObject({ plan: 'enterprise', pro: true, enterprise: true, reason: '' });
    fetchSpy.mockRestore();
    useLicence.setState({ status: null });
  });

});

describe('business functions (two-level grouping)', () => {
  const use = (patch: (c: EditionPayload['config']) => EditionPayload['config'] = (c) => c) => {
    const p = load('example');
    const ed = { ...p, config: patch(p.config) };
    setEditionForTests(ed); installEditionTools(ed);
    return ed;
  };

  it('is off in the public app and in an edition without functions', () => {
    expect(hasFunctions()).toBe(false);
    expect(functionTree()).toEqual([]);
    expect(functionsOf('network-calc')).toEqual([]);
    expect(breadcrumb('network-calc')).toBeUndefined();
    use(({ functions: _, ...c }) => c);
    expect(hasFunctions()).toBe(false);
    expect(functionTree()).toEqual([]);
  });

  it('maps one tool definition into several functions', () => {
    use();
    const tree = functionTree();
    expect(tree.map((f) => f.name)).toEqual(['Engineering', 'Networking', 'Product & Design', 'People & HR', 'Finance & Ops', 'Everyday use']);
    const eng = tree.find((f) => f.id === 'engineering')!;
    const net = tree.find((f) => f.id === 'networking')!;
    const inEng = eng.categories.find((c) => c.id === 'developer')!.tools.find((t) => t.id === 'network-calc');
    const inNet = net.categories.find((c) => c.id === 'developer')!.tools;
    expect(inNet.map((t) => t.id)).toEqual(['network-calc']);
    // The same object: a mapping, not a copy.
    expect(inEng).toBe(getTool('network-calc'));
    expect(inNet[0]).toBe(getTool('network-calc'));
    expect(functionsOf('network-calc').map((f) => f.id)).toEqual(['engineering', 'networking']);
    // An explicit subset keeps its order; the edition's own tool can be mapped too.
    expect(net.categories[0].tools.map((t) => t.id)).toEqual(['network-diagnostics', 'network-simulators', 'link-calculators', 'rf-link', 'network-test-results', 'status-check']);
    // The same category under two functions: all of it in one, a subset in the other.
    expect(tree.find((f) => f.id === 'people')!.categories.find((c) => c.id === 'office')!.tools).toHaveLength(3);
    expect(tree.find((f) => f.id === 'finance-ops')!.categories.find((c) => c.id === 'office')!).toMatchObject({ name: 'Spreadsheets' });
    expect(tree.find((f) => f.id === 'finance-ops')!.categories.find((c) => c.id === 'office')!.tools.length).toBe(allTools().filter((t) => t.category === 'office').length);
    expect(eng.pinned).toEqual(['json-formatter', 'status-check']);
    // Every tool is somewhere in this edition, so there is no "More".
    expect(tree.some((f) => f.more)).toBe(false);
  });

  it('lists tools in no function under More, so none is unreachable', () => {
    use((c) => ({ ...c, functions: [{ id: 'net', name: 'Networking', categories: [{ id: 'devops', tools: ['rf-link'] }] }] }));
    const tree = functionTree();
    expect(tree.map((f) => f.id)).toEqual(['net', 'more']);
    const more = tree[1];
    const listed = new Set(more.categories.flatMap((c) => c.tools.map((t) => t.id)));
    expect(listed.has('rf-link')).toBe(false);
    expect(listed.size).toBe(allTools().length - 1);
    expect(functionsOf('json-tools')).toEqual([]);
    expect(breadcrumb('json-tools')).toMatchObject({ fn: { id: 'more' }, cat: { id: 'data', name: 'Data' } });
  });

  it('follows tool access: functions resolve over the tools given, empty ones are left out', () => {
    use();
    const only = allTools().filter((t) => t.id === 'payroll');
    const r = resolveFunctions(only);
    expect(r.map((f) => f.id)).toEqual(['people', 'finance-ops']);
    expect(r[0].pinned).toEqual(['payroll']);
  });

  it('gives breadcrumbs for the function a tool was opened from', () => {
    use();
    expect(breadcrumb('network-calc', 'networking')).toMatchObject({ fn: { name: 'Networking' }, cat: { name: 'Developer' } });
    expect(breadcrumb('network-calc', null, 'networking')).toMatchObject({ fn: { id: 'networking' } });
    // Not in the function it names: its first function instead.
    expect(breadcrumb('network-calc', 'people')).toMatchObject({ fn: { id: 'engineering' }, cat: { id: 'developer' } });
    expect(viaFor('payroll', 'finance-ops')).toBe('finance-ops');
    expect(viaFor('payroll', 'engineering')).toBe('people');
    // Pinned only: its own category under that function.
    expect(breadcrumb('status-check', 'engineering')).toMatchObject({ fn: { id: 'engineering' }, cat: { id: 'devops' } });
    expect(cleanFunction('networking')).toBe('networking');
    expect(cleanFunction('gone')).toBe('');
  });

  it('finds tools by the name of their function, and search still covers every tool', () => {
    use();
    const ids = searchEntries('networking', 200).map((e) => e.tool.id);
    expect(ids).toEqual(expect.arrayContaining(['rf-link', 'network-calc', 'status-check']));
    expect(searchEntries('people hr', 50).some((e) => e.tool.id === 'payroll')).toBe(true);
    expect(searchEntries('tidy lines')[0].tool.id).toBe('tidy-lines');
  });

  it('reports mapped tools that do not exist and functions with no tool', () => {
    use();
    expect(functionProblems([
      { id: 'a', name: 'A', categories: [{ id: 'text', tools: ['no-such-tool'] }], pinned: ['nope'] },
      { id: 'b', name: 'B', categories: [{ id: 'ghost' }] },
    ])).toEqual([
      'functions.a.text: "no-such-tool" is not a tool',
      'functions.a.pinned: "nope" is not a tool',
      'functions.a: no tool is in it (its categories are empty)',
      'functions.b: no tool is in it (its categories are empty)',
    ]);
  });
});
