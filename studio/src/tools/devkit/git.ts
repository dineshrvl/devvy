import { defineTool } from '~/core/types';
import { GITIGNORE } from './_gitignore';

/** Combine rule sets by key or alias. Later duplicates are dropped unless `keepDuplicates`. */
export function gitignore(names: string[], o: { extra?: string; keepDuplicates?: boolean } = {}): string {
  const unknown: string[] = [], picked: typeof GITIGNORE = [];
  for (const raw of names) {
    const n = raw.trim().toLowerCase();
    if (!n) continue;
    const t = GITIGNORE.find((g) => g.key === n || g.name.toLowerCase() === n || g.also.includes(n));
    if (!t) unknown.push(raw.trim()); else if (!picked.includes(t)) picked.push(t);
  }
  if (unknown.length) throw new Error(`No template called ${unknown.map((u) => `"${u}"`).join(', ')}. Available: ${GITIGNORE.map((g) => g.key).join(', ')}.`);
  const seen = new Set<string>(), blocks: string[] = [];
  const block = (title: string, rules: string) => {
    const lines = rules.split('\n').map((l) => l.trimEnd()).filter((l) => {
      if (!l || l.startsWith('#') || o.keepDuplicates) return !!l;
      if (seen.has(l)) return false;
      seen.add(l); return true;
    });
    if (lines.some((l) => !l.startsWith('#'))) blocks.push(`# ${title}\n${lines.join('\n')}`);
  };
  for (const t of picked) block(t.name, t.rules);
  if (o.extra?.trim()) block('Project', o.extra.trim());
  return blocks.join('\n\n') + (blocks.length ? '\n' : '');
}

export default defineTool({
  id: 'git-helpers', name: '.gitignore Generator', category: 'developer', icon: 'GitBranch',
  description: 'Build a .gitignore file from ready-made rule sets for your languages, frameworks, editors and operating systems.',
  keywords: ['git', 'gitignore', 'ignore file'],
  modes: [
    { id: 'gitignore-generator', name: '.gitignore',
      help: {
        summary: 'Builds a .gitignore file, the list that tells Git which files not to track (dependencies, build output, editor settings, secrets), by combining ready-made rule sets for your languages, tools and operating system.',
        steps: [
          'Type the template names separated by commas, for example "node, macos, vscode". The Templates option lists every name available.',
          'Add any project-specific patterns under "Your own rules".',
          'Download the result and save it as .gitignore in the root folder of the repository.',
        ],
        notes: [
          'The templates are built in and cover common cases. They are not the full github/gitignore collection, and nothing is downloaded.',
          'An unknown template name stops with an error that lists the valid names.',
          'A rule that appears in several templates is written once unless you choose to keep repeats.',
          'Adding a file to .gitignore does not remove it from Git if it was already committed. Run git rm --cached on it first.',
        ],
      },
      description: 'Combine rule sets for languages, frameworks, editors and operating systems.', keywords: ['gitignore', 'ignore file', 'node gitignore', 'python gitignore'],
      options: [
        { id: 'stacks', label: 'Templates (comma separated)', kind: 'text', default: 'node, macos, vscode', help: `Available: ${GITIGNORE.map((g) => g.key).join(', ')}.` },
        { id: 'extra', label: 'Your own rules', kind: 'text', multiline: true, placeholder: 'One pattern per line' },
        { id: 'keepDuplicates', label: 'Keep rules repeated across templates', kind: 'toggle' },
      ],
      run: ({ opt }) => {
        const out = gitignore(String(opt.stacks ?? '').split(/[,\n]+/), { extra: opt.extra, keepDuplicates: !!opt.keepDuplicates });
        if (!out) throw new Error(`Name at least one template. Available: ${GITIGNORE.map((g) => g.key).join(', ')}.`);
        return { kind: 'code', value: out, filename: '.gitignore' };
      } },
  ],
});
