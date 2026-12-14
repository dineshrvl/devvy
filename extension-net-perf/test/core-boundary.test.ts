/** The core (and the page protocol) never use the editor API, so a desktop shell or the CLI can host them. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.(ts|js)$/.test(f) ? [p] : []; });
const SRC = join(__dirname, '..', 'src');

describe('core boundary', () => {
  it('nothing under src/core or src/ui imports vscode', () => {
    const list = [...files(join(SRC, 'core')), ...files(join(SRC, 'ui'))];
    expect(list.length).toBeGreaterThan(30);
    for (const f of list) expect(readFileSync(f, 'utf8'), f).not.toMatch(/from\s+['"]vscode['"]|require\(['"]vscode['"]\)/);
  });
  it('the CLI uses the core only', () => {
    const cli = readFileSync(join(SRC, 'cli.ts'), 'utf8');
    for (const m of cli.matchAll(/from '(\.[^']+)'/g)) expect(m[1]).toMatch(/^\.\/core\//);
  });
  it('the Test Plan page talks to its host through the typed protocol only (no Node, no network)', () => {
    const page = readFileSync(join(SRC, 'webview', 'plan.ts'), 'utf8');
    expect(page).not.toMatch(/from 'node:|fetch\(|XMLHttpRequest|WebSocket\(/);
    expect(page).toMatch(/from '\.\.\/ui\/planProtocol'/);
  });
  it('heavy modules load on first use: SSH, JMX and the runners are dynamic imports in the host', () => {
    const host = readFileSync(join(SRC, 'core', 'app', 'planHost.ts'), 'utf8');
    expect(host).not.toMatch(/^import (?!type).* from '\.\.\/(dist\/(ssh|distRun|nodeOps|remote)|plan\/(jmx|k6gen)|run\/(planRun|prepare|proc|recover|planReport))/m);
    expect(host).toContain("import('./heavy')");
    const heavy = readFileSync(join(SRC, 'core', 'app', 'heavy.ts'), 'utf8');
    for (const m of ['../distributed/ssh', '../distributed/distRun', '../plan/jmx', '../plan/k6gen', '../run/planRun']) expect(heavy).toContain(`from '${m}'`);
    const ext = readFileSync(join(SRC, 'extension.ts'), 'utf8') + readFileSync(join(SRC, 'planPanel.ts'), 'utf8');
    expect(ext).not.toMatch(/from '\.\/core\/(dist|plan\/jmx|plan\/k6gen)/);
  });
});
