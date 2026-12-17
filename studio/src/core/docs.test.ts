import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { allEntries, allTools } from './registry';
import { CATEGORIES, type HelpDoc, type Mode, type OptionSpec, type Tool } from './types';
import { describeDefault, describeInput, describeKind } from '~/workbench/Help';
import { localityOf, type Locality } from './locality';

/** Where a mode runs, in the reference (the desktop app's view: core/locality.ts; the web app's help says more). */
const WHERE: Record<Locality, string> = {
  device: 'runs on the device', 'device-or-engine': 'runs on the device, or on the Devvy engine when it is running', engine: 'runs on the Devvy engine',
  'device-or-server': 'runs on the device, or on the Devvy engine', server: 'runs on the Devvy engine', 'desktop-only': 'desktop app and VS Code only',
};

/**
 * The tool reference in docs/tools is generated from the same definitions the app's help
 * panel reads, so the two cannot drift. Regenerate with:  npm run docs
 */
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n+/g, ' ');

function helpMd(doc?: HelpDoc): string[] {
  if (!doc) return [];
  const out: string[] = [];
  if (doc.summary) out.push(doc.summary, '');
  if (doc.steps?.length) out.push(...doc.steps.map((s, i) => `${i + 1}. ${s}`), '');
  if (doc.example && (doc.example.input || doc.example.output)) {
    out.push('Example:', '', '```');
    if (doc.example.input) out.push(`in:  ${doc.example.input}`);
    if (doc.example.output) out.push(`out: ${doc.example.output}`);
    out.push('```', '');
    if (doc.example.note) out.push(doc.example.note, '');
  }
  if (doc.notes?.length) out.push(...doc.notes.map((n) => `- ${n}`), '');
  return out;
}

/** A date default worked out when the app loads (today, now) is written as such, so the reference does not change by the minute. */
function docDefault(o: OptionSpec): string {
  if (o.kind === 'date' && typeof o.default === 'string' && o.default && Math.abs(Date.parse(o.default) - Date.now()) < 36 * 3600_000) return o.withTime ? 'now' : 'today';
  if (o.kind === 'date' && o.docDefault) return o.docDefault;
  return describeDefault(o);
}

function modeMd(tool: Tool, mode: Mode, single: boolean): string[] {
  const out: string[] = [];
  if (!single) out.push(`### ${mode.name}`, '');
  out.push(`Search name: \`${mode.id}\` · ${WHERE[localityOf(tool, mode, { hosted: false, paired: false })]} · ${(mode.live ?? mode.runsOn !== 'backend') ? 'updates as you type' : 'press Run'}`, '');
  if (mode.description && !mode.help?.summary) out.push(mode.description, '');
  out.push(...helpMd(mode.help));
  if (mode.inputs?.length) out.push('Input:', '', ...mode.inputs.map((i) => `- ${describeInput(i)}`), '');
  if (mode.options?.length) {
    out.push('| Option | What it does | Default |', '|---|---|---|');
    for (const o of mode.options) out.push(`| ${cell(o.label)} | ${cell(`${o.help ? `${o.help} ` : ''}${describeKind(o)}`)} | ${cell(docDefault(o))} |`);
    out.push('');
  }
  return out;
}

export function toolMd(tool: Tool): string[] {
  const out = [`## ${tool.name}`, '', tool.description, ''];
  const tags = [tool.needsBackend ? 'needs the backend' : ''].filter(Boolean);
  if (tags.length) out.push(`_${tags.join(' · ')}_`, '');
  out.push(...helpMd(tool.help));
  const modes = tool.modes ?? [];
  for (const m of modes) out.push(...modeMd(tool, m, modes.length === 1));
  if (tool.aliases?.length) out.push(`Also found by searching for: ${tool.aliases.map((a) => `${a.name} (\`${a.id}\`)`).join(', ')}.`, '');
  return out;
}

/** The anchor GitHub gives a heading: lower case, punctuation dropped, each space a hyphen ("Encode & Decode" is #encode--decode). */
const slug = (s: string) => s.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');

describe('tool documentation', () => {
  const tools = allTools().filter((t) => t.category !== 'my-tools' || t.id === 'tool-builder' || t.id === 'marketplace');

  it('every screen and every mode says what it does', () => {
    const missing: string[] = [];
    for (const t of tools) {
      if (!t.description?.trim()) missing.push(t.id);
      for (const m of t.modes ?? []) if (!m.name?.trim()) missing.push(`${t.id}/${m.id}`);
    }
    expect(missing).toEqual([]);
  });

  it('writes docs/tools when asked (WRITE_DOCS=1)', () => {
    const files = new Map<string, string>();
    const index = ['# Devvy Studio tool reference', '',
      'Generated from the tool definitions by `npm run docs` in `studio/`. Do not edit by hand.',
      'The same text appears in the app behind each tool\'s info icon (or press F1).', '',
      'New to Devvy Studio? Start with the [user guide](../guide/README.md): install, first steps, worked examples and troubleshooting.', '',
      '| Category | Screens | Tools |', '|---|---|---|'];
    let screens = 0, total = 0;
    for (const c of CATEGORIES) {
      const list = tools.filter((t) => t.category === c.id).sort((a, b) => a.name.localeCompare(b.name));
      if (!list.length) continue;
      // Tools are counted as the website and search count them: every screen, mode and alternative name search finds.
      const n = allEntries().filter((e) => list.includes(e.tool)).length;
      screens += list.length; total += n;
      index.push(`| [${c.name}](${c.id}.md) | ${list.length} | ${n} |`);
      files.set(`${c.id}.md`, [`# ${c.name}`, '', `${list.length} screens, ${n} tools. [Back to the index](README.md)`, '',
        ...list.map((t) => `- [${t.name}](#${slug(t.name)})`), '', ...list.flatMap(toolMd)].join('\n'));
    }
    index.push('', `${screens} screens, ${total} tools in total.`, '');
    files.set('README.md', index.join('\n'));
    // Every screen, tool (mode) and alternative name by id, for whatever links to tools by id: the
    // skills catalogue (skills/skills.mjs) checks the tools a skill names against this list.
    files.set('ids.json', `${JSON.stringify({
      note: 'Generated by studio/src/core/docs.test.ts (npm run docs): every screen, its tools (modes) and other names, by id.',
      tools: allTools().map((t) => ({
        id: t.id, name: t.name, category: t.category,
        ...(t.modes?.length ? { modes: t.modes.map((m) => ({ id: m.id, name: m.name })) } : {}),
        ...(t.aliases?.length ? { aliases: t.aliases.map((a) => ({ id: a.id, name: a.name })) } : {}),
      })),
    }, null, 1)}\n`);
    expect(files.size).toBeGreaterThan(5);

    const dir = join(process.cwd(), '..', 'docs', 'tools');
    if (process.env.WRITE_DOCS === '1') {
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      for (const [name, text] of files) writeFileSync(join(dir, name), text);
    } else if (existsSync(dir)) {
      // The committed reference must be what the definitions generate: a changed tool needs `npm run docs`.
      const stale = [...files].filter(([name, text]) => !existsSync(join(dir, name)) || readFileSync(join(dir, name), 'utf8') !== text).map(([name]) => name);
      const extra = readdirSync(dir).filter((name) => name.endsWith('.md') && !files.has(name));
      expect({ stale, extra }, 'docs/tools is out of date: run `npm run docs` in studio/').toEqual({ stale: [], extra: [] });
    }
  });
});
