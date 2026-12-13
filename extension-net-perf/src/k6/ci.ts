/**
 * CI parity: the same tests and scenario run by plain k6 in CI, producing files the Perf Hub imports
 * (Import run results), so CI runs show up in the history next to local ones.
 *   <out>/<test-slug>.js          the script for the scenario (or a wrapper around the test script)
 *   <out>/run-perf.sh             runs each script: results/<testId>__<scenario>.summary.json (+ .ndjson.gz, .exit)
 *   workflow snippets             GitHub Actions and GitLab CI, k6 pinned and checked by sha256
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { TREND_STATS } from './generate';
import { K6_ASSETS, K6_RELEASE_BASE, K6_VERSION } from './k6bin';
import { Aggregator, statusOf, type RunRecord } from './results';
import { runVars, scenarioOptions, slug, type Collection } from './collections';
import { wrapperScript } from './runner';
import { newId } from './collections';

export const resultName = (testId: string, scenario: string) => `${testId}__${slug(scenario)}`;

export interface CiExport { files: Record<string, string>; github: string; gitlab: string }

/** The files for running `scenario` of every test in `c` (or the listed tests) in CI, relative to `outRel` (from the repository root). */
export function ciExport(c: Collection, scenario: string, environment: string | undefined, readScript: (file: string) => string, outDir: string, perfRoot: string, outRel: string, testIds?: string[]): CiExport {
  const files: Record<string, string> = {};
  const lines = ['#!/usr/bin/env bash', `# Runs the "${c.name}" collection with the "${scenario}" scenario. Made by Devvy Perf.`, '# Results go to results/: import that folder in the Perf Hub (Import run results).', 'set -uo pipefail', 'cd "$(dirname "$0")"', 'mkdir -p results', 'K6=${K6:-k6}', 'status=0', `printf '{"collection":"%s","scenario":"%s","environment":"%s","commit":"%s","at":"%s"}\\n' ${JSON.stringify(c.id)} ${JSON.stringify(scenario)} ${JSON.stringify(environment ?? '')} "\${GITHUB_SHA:-\${CI_COMMIT_SHA:-}}" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > results/meta.json`];
  for (const t of c.tests) {
    if (testIds && !testIds.includes(t.id)) continue;
    const sc = t.scenarios.find((s) => s.name === scenario);
    const abs = path.resolve(perfRoot, t.file);
    let script: string;
    try { script = readScript(t.file); } catch { continue; }
    // A wrapper that imports the test from its real place and overrides the scenario's options.
    const content = wrapperScript(rel(outDir, abs), sc && (sc.load || sc.thresholds?.length) ? scenarioOptions(sc) : {}, script);
    const name = `${slug(t.name)}-${t.id}.js`;
    files[name] = content;
    const vars = runVars(c, environment, sc);
    const e = Object.entries(vars).map(([k, v]) => `-e ${shq(`${k}=${v}`)}`).join(' ');
    const r = `results/${resultName(t.id, scenario)}`;
    lines.push(`echo "==> ${t.name.replace(/["$`\\]/g, '')}"`, `"$K6" run --no-usage-report --quiet --summary-trend-stats ${shq(TREND_STATS.join(','))} --summary-export ${r}.summary.json --out json=${r}.ndjson.gz ${e} ${shq(name)}; code=$?`, `echo "$code" > ${r}.exit`, '[ "$code" -eq 0 ] || status=1');
  }
  lines.push('exit $status');
  files['run-perf.sh'] = lines.join('\n') + '\n';
  const secretNames = [...new Set(c.environments.flatMap((x) => x.secrets))];
  return { files, github: githubWorkflow(outRel, secretNames), gitlab: gitlabJob(outRel, secretNames) };
}

const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
const rel = (from: string, to: string) => { const r = path.relative(from, to).split(path.sep).join('/'); return r.startsWith('.') ? r : `./${r}`; };

export function k6InstallSteps(indent: string): string {
  const a = K6_ASSETS['linux-x64'];
  return [`curl -fsSL -o /tmp/k6.tgz ${K6_RELEASE_BASE}${a.file}`, `echo "${a.sha256}  /tmp/k6.tgz" | sha256sum -c -`, `tar -xzf /tmp/k6.tgz -C /tmp`, `sudo install /tmp/k6-v${K6_VERSION}-linux-amd64/k6 /usr/local/bin/k6 || install /tmp/k6-v${K6_VERSION}-linux-amd64/k6 /usr/local/bin/k6`].map((l) => indent + l).join('\n');
}

export function githubWorkflow(outRel: string, secrets: string[]): string {
  return `# .github/workflows/perf.yml — made by Devvy Perf
name: Performance tests
on:
  workflow_dispatch:
  schedule:
    - cron: '17 3 * * *'
jobs:
  k6:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Install k6 ${K6_VERSION} (checked by sha256)
        run: |
${k6InstallSteps('          ')}
      - name: Run
        run: bash ${outRel}/run-perf.sh
${secrets.length ? `        env:\n${secrets.map((s) => `          ${s}: \${{ secrets.${s} }}`).join('\n')}\n` : ''}      - name: Keep the results (import them in the Perf Hub)
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: perf-results
          path: ${outRel}/results
`;
}

export function gitlabJob(outRel: string, secrets: string[]): string {
  return `# .gitlab-ci.yml job — made by Devvy Perf${secrets.length ? `\n# Set these CI/CD variables (masked): ${secrets.join(', ')}` : ''}
perf:
  image:
    name: grafana/k6:${K6_VERSION}
    entrypoint: ['']
  script:
    - sh -c 'apk add --no-cache bash >/dev/null 2>&1 || true'
    - bash ${outRel}/run-perf.sh
  artifacts:
    when: always
    paths:
      - ${outRel}/results
`;
}

/** Read a results folder (from run-perf.sh, or any --summary-export files) into run records. */
export function importResults(dir: string, collections: Collection[], k6Version?: string): RunRecord[] {
  let meta: { collection?: string; scenario?: string; environment?: string; commit?: string; at?: string } = {};
  try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')); } catch { /* plain summaries */ }
  const out: RunRecord[] = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.summary.json') || (x.endsWith('.json') && x !== 'meta.json' && !x.includes('.summary.')))) {
    const base = f.replace(/\.summary\.json$|\.json$/, '');
    let summary: unknown;
    try { summary = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { continue; }
    if (!summary || typeof summary !== 'object' || !('metrics' in (summary as object))) continue;
    const [testId, sc] = base.includes('__') ? base.split('__') : [undefined, undefined];
    const col = collections.find((c) => c.id === meta.collection) ?? collections.find((c) => c.tests.some((t) => t.id === testId));
    const test = col?.tests.find((t) => t.id === testId);
    const agg = new Aggregator();
    for (const nd of [`${base}.ndjson.gz`, `${base}.ndjson`]) {
      const p = path.join(dir, nd);
      if (!fs.existsSync(p)) continue;
      try { const buf = fs.readFileSync(p); agg.push((nd.endsWith('.gz') ? zlib.gunzipSync(buf) : buf).toString('utf8')); } catch { /* a cut-off file: the summary is enough */ }
      break;
    }
    const parts = agg.finish(summary);
    let exit: number | null = null;
    try { exit = Number(fs.readFileSync(path.join(dir, `${base}.exit`), 'utf8').trim()); } catch { /* unknown: from the thresholds */ }
    const scenario = test?.scenarios.find((s) => slug(s.name) === sc)?.name ?? meta.scenario ?? sc;
    const stat = exit === null ? (parts.thresholds.some((t) => t.ok === false) ? 'failed' : 'passed') : statusOf(exit, false, parts.thresholds);
    out.push({
      id: newId(), at: meta.at ?? fs.statSync(path.join(dir, f)).mtime.toISOString(), name: test?.name ?? base, testId: test?.id ?? testId, collectionId: col?.id, scenario, environment: meta.environment || undefined,
      source: meta.collection ? 'ci' : 'import', status: stat, exitCode: exit, tags: meta.commit ? [`commit:${meta.commit.slice(0, 12)}`] : [], notes: '', k6Version, ...parts,
      durationSec: parts.durationSec || 0,
    });
  }
  return out;
}
