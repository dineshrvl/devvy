import { defineTool } from '~/core/types';

const RELEASES = ['major', 'minor', 'patch', 'premajor', 'preminor', 'prepatch', 'prerelease'] as const;
const lib = async () => (await import('semver')).default;

export async function parseVersion(input: string, loose = false) {
  const semver = await lib();
  const raw = input.trim();
  if (!raw) throw new Error('Enter a version such as 1.4.2-beta.1+build.5.');
  const v = semver.parse(raw, { loose });
  const coerced = semver.coerce(raw, { includePrerelease: true });
  return { raw, v, coerced };
}

export async function bumps(version: string, preid = 'beta') {
  const semver = await lib();
  return RELEASES.map((r) => [r, semver.inc(version, r, preid) ?? ''] as [string, string]);
}

/** Compare two versions: -1, 0 or 1 plus the kind of difference. */
export async function compareVersions(a: string, b: string) {
  const semver = await lib();
  const va = semver.valid(a.trim()) ?? semver.valid(semver.coerce(a)), vb = semver.valid(b.trim()) ?? semver.valid(semver.coerce(b));
  if (!va) throw new Error(`"${a.trim()}" is not a version.`);
  if (!vb) throw new Error(`"${b.trim()}" is not a version.`);
  return { a: va, b: vb, order: semver.compare(va, vb), diff: semver.diff(va, vb) };
}

export async function rangeInfo(range: string, versions: string[]) {
  const semver = await lib();
  const normal = semver.validRange(range);
  if (normal === null) throw new Error(`"${range}" is not a valid range. Examples: ^1.2.3, ~1.2, >=1.0.0 <2.0.0, 1.x, 1.2.3 - 2.0.0.`);
  const valid = versions.map((v) => v.trim()).filter(Boolean).map((v) => ({ raw: v, clean: semver.valid(v) ?? semver.valid(semver.coerce(v)) }));
  const ok = valid.filter((v) => v.clean).map((v) => v.clean!);
  return { normal, min: semver.minVersion(range)?.version ?? '', rows: valid.map((v) => ({ ...v, satisfies: v.clean ? semver.satisfies(v.clean, range, { includePrerelease: false }) : false })),
    maxSatisfying: semver.maxSatisfying(ok, range), minSatisfying: semver.minSatisfying(ok, range) };
}

export default defineTool({
  id: 'semver-tools', name: 'Semantic Versions', category: 'developer', icon: 'Tags',
  description: 'Parse versions, compare them, test ranges and work out the next version.',
  keywords: ['semver', 'version', 'npm range', 'caret', 'tilde'],
  modes: [
    { id: 'semver-parser', name: 'Parse',
      help: {
        summary: 'Semantic versioning (semver) is the MAJOR.MINOR.PATCH numbering used by most software packages, where each part says how big a change is. This checks that a version is valid, splits it into its parts and shows what the next version would be for each kind of release.',
        example: { input: 'v2.4.1-beta.3+build.118', output: 'Version: 2.4.1-beta.3\nMajor: 2\nMinor: 4\nPatch: 1\nPre-release: beta.3\nBuild metadata: build.118\nNext major: 3.0.0\nNext prerelease: 2.4.1-beta.4', note: 'Some of the rows.' },
        notes: [
          'Major goes up for breaking changes, minor for new features, patch for fixes.',
          'A pre-release suffix such as -beta.3 marks a version as earlier than the same version without it: 2.4.1-beta.3 comes before 2.4.1.',
          'Build metadata (after +) is informational and ignored when versions are compared.',
          'A leading "v" is accepted and dropped. If the text is not a valid version, the closest valid one is suggested.',
          'Rules follow the npm semver library, the same one npm and Node.js use.',
        ],
      },
      keywords: ['version parts', 'prerelease', 'build metadata', 'validate version'],
      options: [
        { id: 'version', label: 'Version', kind: 'text', default: 'v2.4.1-beta.3+build.118' },
        { id: 'loose', label: 'Loose parsing', kind: 'toggle', help: 'Accept forms such as =1.2.3 and 1.2.3beta.' },
      ],
      run: async ({ opt }) => {
        const { raw, v, coerced } = await parseVersion(String(opt.version ?? ''), !!opt.loose);
        if (!v) {
          return { kind: 'kv', hero: true, rows: [
            { label: 'Result', value: 'Not a valid semantic version', hint: 'A version is MAJOR.MINOR.PATCH with an optional -prerelease and +build.' },
            { label: 'Input', value: raw },
            ...(coerced ? [{ label: 'Closest valid version', value: coerced.version, hint: 'Found by reading the first numbers in the text' }] : []),
          ] };
        }
        const b = await bumps(v.version, typeof v.prerelease[0] === 'string' ? v.prerelease[0] : 'beta');
        return { kind: 'kv', hero: true, rows: [
          { label: 'Version', value: v.version, hint: v.prerelease.length ? 'Pre-release: sorts before the same version without a suffix' : 'Stable release' },
          { label: 'Major', value: String(v.major), hint: 'Breaking changes' }, { label: 'Minor', value: String(v.minor), hint: 'New features' }, { label: 'Patch', value: String(v.patch), hint: 'Fixes' },
          { label: 'Pre-release', value: v.prerelease.join('.') || '(none)' }, { label: 'Build metadata', value: v.build.join('.') || '(none)', hint: 'Ignored when versions are compared' },
          ...b.map(([r, n]) => ({ label: `Next ${r}`, value: n })),
          { label: 'Compatible range (caret)', value: `^${v.version}` }, { label: 'Patch range (tilde)', value: `~${v.version}` },
        ] };
      } },
    { id: 'semver-calculator', name: 'Compare and ranges',
      help: {
        summary: 'Compares two versions to say which is newer, and tests a list of versions against a range such as ^1.4.0 to see which ones it allows. Use it to understand what a dependency range in package.json will accept.',
        steps: [
          'Enter two versions to compare. The Compare tab says which is newer and what kind of difference it is.',
          'Enter a range and a list of versions. The Range tab says yes or no for each, and Range details spells out what the range means.',
          'Next versions shows the result of each kind of release from both versions, and Sorted lists all the versions newest first.',
        ],
        example: { input: 'A 1.4.2, B 1.10.0, range ^1.4.0', output: '1.4.2 is older than 1.10.0\nDifference: minor\n^1.4.0 means >=1.4.0 <2.0.0-0' },
        notes: [
          'Versions compare by number, not as text: 1.10.0 is newer than 1.4.2.',
          'Caret (^1.4.0) allows changes that do not alter the first non-zero number, so anything from 1.4.0 up to but not including 2.0.0. Tilde (~1.4.0) allows only patch updates: 1.4.x.',
          'Pre-release versions such as 2.0.0-rc.1 do not satisfy a range unless the range itself names a pre-release of the same version. This is npm\'s rule.',
          'Text that is not a strict version is read loosely where possible ("v1.2" becomes 1.2.0). The "Read as" column shows how.',
          'Range syntax is npm\'s. Other ecosystems (Python, Ruby, Cargo) write ranges differently.',
        ],
      },
      keywords: ['version compare', 'satisfies', 'range', 'bump version', 'increment'],
      options: [
        { id: 'a', label: 'Version A', kind: 'text', default: '1.4.2' }, { id: 'b', label: 'Version B', kind: 'text', default: '1.10.0' },
        { id: 'range', label: 'Range', kind: 'text', default: '^1.4.0', help: 'npm style: ^1.2.3, ~1.2, >=1 <2, 1.x, 1.2.3 - 2.0.0, a || b.' },
        { id: 'list', label: 'Versions to test (one per line)', kind: 'text', multiline: true, default: '1.3.9\n1.4.0\n1.4.2\n1.10.0\n2.0.0-rc.1\n2.0.0' },
        { id: 'preid', label: 'Pre-release name', kind: 'text', default: 'beta', help: 'The label used for pre-release versions in the Next versions tab, as in 2.0.0-beta.0.' },
      ],
      run: async ({ opt }) => {
        const c = await compareVersions(String(opt.a ?? ''), String(opt.b ?? ''));
        const list = [c.a, c.b, ...String(opt.list ?? '').split(/[\n,]+/)];
        const r = await rangeInfo(String(opt.range ?? '').trim() || '*', list);
        const semver = await lib();
        const sorted = semver.rsort([...new Set(r.rows.filter((x) => x.clean).map((x) => x.clean!))]);
        return { kind: 'multi', parts: [
          { title: 'Compare', output: { kind: 'kv', hero: true, rows: [
            { label: 'Result', value: c.order === 0 ? `${c.a} equals ${c.b}` : c.order < 0 ? `${c.a} is older than ${c.b}` : `${c.a} is newer than ${c.b}`, hint: c.order === 0 ? 'Build metadata is ignored' : `Operator: ${c.a} ${c.order < 0 ? '<' : '>'} ${c.b}` },
            { label: 'Difference', value: c.diff ?? 'none' },
            { label: 'Newest of all', value: sorted[0] ?? '' }, { label: 'Oldest of all', value: sorted[sorted.length - 1] ?? '' },
          ] } },
          { title: 'Range', output: { kind: 'table', filename: 'range.csv', columns: ['Version', 'Read as', `In ${opt.range || '*'}`],
            rows: r.rows.map((x) => [x.raw, x.clean ?? 'not a version', x.satisfies ? 'yes' : 'no']) } },
          { title: 'Range details', output: { kind: 'kv', rows: [
            { label: 'Range', value: String(opt.range || '*') }, { label: 'Means', value: r.normal || '(any version)' },
            { label: 'Lowest possible version', value: r.min }, { label: 'Highest match in the list', value: r.maxSatisfying ?? 'none' }, { label: 'Lowest match in the list', value: r.minSatisfying ?? 'none' },
          ] } },
          { title: 'Next versions', output: { kind: 'table', filename: 'bumps.csv', columns: ['Release', `From ${c.a}`, `From ${c.b}`],
            rows: await (async () => { const x = await bumps(c.a, opt.preid || 'beta'), y = await bumps(c.b, opt.preid || 'beta'); return x.map(([n, v], i) => [n, v, y[i][1]]); })() } },
          { title: 'Sorted', output: { kind: 'code', value: sorted.join('\n') } },
        ] };
      } },
  ],
});
