/** Which runtimes this computer has, for a manifest's "runtimes" (python>=3.10, java>=17, ...). Never installs anything. */
import { spawnSync } from 'node:child_process';
import { parseRequirement, satisfies } from './manifest.mjs';

const WIN = process.platform === 'win32';
const PROBES = {
  python: [WIN ? ['python', '--version'] : ['python3', '--version'], ['python', '--version']],
  node: [['node', '--version']],
  java: [['java', '-version']],
  go: [['go', 'version']],
  dotnet: [['dotnet', '--version']],
  deno: [['deno', '--version']],
  bun: [['bun', '--version']],
  ruby: [['ruby', '--version']],
  php: [['php', '--version']],
  docker: [['docker', '--version']],
  podman: [['podman', '--version']],
  git: [['git', '--version']],
};
const HINTS = {
  python: 'Install Python from python.org (or your package manager).', node: 'Install Node.js from nodejs.org.',
  java: 'Install a JDK, for example from adoptium.net.', go: 'Install Go from go.dev.', dotnet: 'Install the .NET SDK from dot.net.',
  docker: 'Install Docker Desktop or Docker Engine and start it.', podman: 'Install Podman from podman.io.',
};

/** The version in a program's --version text: java's "17.0.2" in quotes first, then go1.22.1, then the first dotted number. */
export function versionFrom(text) {
  const t = String(text);
  return t.match(/version "(\d+(?:\.\d+)*)/)?.[1] ?? t.match(/go(\d+\.\d+(?:\.\d+)?)/)?.[1] ?? t.match(/(\d+\.\d+(?:\.\d+)?)/)?.[1] ?? t.match(/\b(\d+)\b/)?.[1] ?? '';
}

const cache = new Map();
export function probe(name) {
  if (cache.has(name)) return cache.get(name);
  let found = null;
  for (const [cmd, ...args] of PROBES[name] ?? []) {
    const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 15000, shell: WIN });
    if (r.status === 0 || (r.stdout || r.stderr)) {
      const v = versionFrom(`${r.stdout}\n${r.stderr}`);
      if (!r.error && v) { found = { command: cmd, version: v }; break; }
    }
  }
  cache.set(name, found);
  return found;
}

/** Check each requirement: { requirement, name, ok, found, message }. */
export function checkRuntimes(reqs = []) {
  return reqs.map((text) => {
    const req = parseRequirement(text);
    if (!req) return { requirement: text, name: text, ok: false, found: null, message: `${text} is not a known requirement.` };
    const got = probe(req.name);
    if (!got) return { requirement: text, name: req.name, ok: false, found: null, message: `${req.name} is not installed (needs ${text}). ${HINTS[req.name] ?? ''}`.trim() };
    const ok = satisfies(got.version, req);
    return { requirement: text, name: req.name, ok, found: got.version, message: ok ? `${req.name} ${got.version}` : `${req.name} ${got.version} is installed, but the tool needs ${text}.` };
  });
}
