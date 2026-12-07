import { describe, expect, it } from 'vitest';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { allTools } from './registry';
import { CATEGORIES, type HelpDoc, type Mode, type Tool } from './types';
import { describeDefault, describeInput, describeKind } from '~/workbench/Help';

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

function modeMd(tool: Tool, mode: Mode, single: boolean): string[] {
  const out: string[] = [];
  if (!single) out.push(`### ${mode.name}`, '');
  out.push(`Search name: \`${mode.id}\` · ${mode.runsOn === 'backend' ? 'runs on the backend' : 'runs on the device'} · ${(mode.live ?? mode.runsOn !== 'backend') ? 'updates as you type' : 'press Run'}`, '');
  if (mode.description && !mode.help?.summary) out.push(mode.description, '');
  out.push(...helpMd(mode.help));
  if (mode.inputs?.length) out.push('Input:', '', ...mode.inputs.map((i) => `- ${describeInput(i)}`), '');
  if (mode.options?.length) {
    out.push('| Option | What it does | Default |', '|---|---|---|');
    for (const o of mode.options) out.push(`| ${cell(o.label)} | ${cell(`${o.help ? `${o.help} ` : ''}${describeKind(o)}`)} | ${cell(describeDefault(o))} |`);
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

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

describe('tool documentation', () => {
  const tools = allTools().filter((t) => t.category !== 'my-tools' || t.id === 'tool-builder');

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
      const n = list.reduce((k, t) => k + Math.max(1, (t.modes?.length ?? 0) + (t.aliases?.length ?? 0)), 0);
      screens += list.length; total += n;
      index.push(`| [${c.name}](${c.id}.md) | ${list.length} | ${n} |`);
      files.set(`${c.id}.md`, [`# ${c.name}`, '', `${list.length} screens, ${n} tools. [Back to the index](README.md)`, '',
        ...list.map((t) => `- [${t.name}](#${slug(t.name)})`), '', ...list.flatMap(toolMd)].join('\n'));
    }
    index.push('', `${screens} screens, ${total} tools in total.`, '');
    files.set('README.md', index.join('\n'));
    expect(files.size).toBeGreaterThan(5);

    if (process.env.WRITE_DOCS === '1') {
      const dir = join(process.cwd(), '..', 'docs', 'tools');
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      for (const [name, text] of files) writeFileSync(join(dir, name), text);
    }
  });
});
