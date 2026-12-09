// Runs the extension in a real VS Code (downloaded on first run into .vscode-test/) and the
// suite in test/vscode/suite.cjs. On Linux without a display, run it under xvfb-run.
// Build first: npm run build.
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { runTests } from '@vscode/test-electron';
import { writeFixtures } from '../test/vscode/fixtures.mjs';

const ext = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-vscode-'));
const fixtures = path.join(work, 'files');
await writeFixtures(fixtures, path.resolve(ext, '..', 'studio'));

const settingsDir = path.join(work, 'user', 'User');
fs.mkdirSync(settingsDir, { recursive: true });
fs.writeFileSync(path.join(settingsDir, 'settings.json'), JSON.stringify({ 'devvy.selectionResult': 'replace', 'workbench.startupEditor': 'none' }));

// Chromium refuses to start as root without --no-sandbox (CI containers run as root).
const asRoot = typeof process.getuid === 'function' && process.getuid() === 0;

const launch = (suite, user, env) => runTests({
  version: process.env.VSCODE_VERSION ?? 'stable',
  extensionDevelopmentPath: ext,
  extensionTestsPath: path.join(ext, 'test', 'vscode', suite),
  launchArgs: [fixtures, '--disable-extensions', '--disable-gpu', ...(asRoot ? ['--no-sandbox'] : []), `--user-data-dir=${path.join(work, user)}`],
  extensionTestsEnv: { DEVVY_FIXTURES: fixtures, DEVVY_REPORT: path.join(ext, 'test-results.json'), DEVVY_ONLY: process.env.DEVVY_ONLY ?? '', ...env },
});
const only = process.env.DEVVY_ONLY ? new RegExp(process.env.DEVVY_ONLY) : null;

try {
  if (!only || !only.test('state')) await launch('suite.cjs', 'user', { DEVVY_DATA_DIR: path.join(work, 'devvy-data') });
  // What the user keeps: made in one profile, still there after a restart, then exported and imported
  // into a clean profile with an empty data folder (test/vscode/state.cjs).
  if (!only || only.test('state')) {
    const exported = path.join(work, 'devvy-export.json');
    for (const [phase, user, data] of [['seed', 'state-user', 'state-data'], ['restart', 'state-user', 'state-data'], ['imported', 'clean-user', 'clean-data']]) {
      fs.mkdirSync(path.join(work, user, 'User'), { recursive: true });
      const settingsFile = path.join(work, user, 'User', 'settings.json');
      if (!fs.existsSync(settingsFile)) fs.copyFileSync(path.join(settingsDir, 'settings.json'), settingsFile);
      console.log(`State, ${phase}:`);
      await launch('state.cjs', user, { DEVVY_DATA_DIR: path.join(work, data), DEVVY_PHASE: phase, DEVVY_EXPORT: exported });
    }
  }
  console.log('VS Code tests passed');
} catch (e) {
  console.error('VS Code tests failed', e);
  process.exit(1);
}
