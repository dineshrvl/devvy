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

try {
  await runTests({
    version: process.env.VSCODE_VERSION ?? 'stable',
    extensionDevelopmentPath: ext,
    extensionTestsPath: path.join(ext, 'test', 'vscode', 'suite.cjs'),
    launchArgs: [fixtures, '--disable-extensions', '--disable-gpu', ...(asRoot ? ['--no-sandbox'] : []), `--user-data-dir=${path.join(work, 'user')}`],
    extensionTestsEnv: { DEVVY_DATA_DIR: path.join(work, 'devvy-data'), DEVVY_FIXTURES: fixtures, DEVVY_REPORT: path.join(ext, 'test-results.json'), DEVVY_ONLY: process.env.DEVVY_ONLY ?? '' },
  });
  console.log('VS Code tests passed');
} catch (e) {
  console.error('VS Code tests failed', e);
  process.exit(1);
}
