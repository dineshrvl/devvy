import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { PYODIDE, buildManifest, closure, runtimeBytes, wantsRuntime } from '../../../scripts/runtimes.mjs';
import { PYODIDE_VERSION, WebRuntime, type Manifest } from './_pyRuntime';
import kernel from '../../../../backend/studio/dataframe_kernel.py?raw';

const lock = { packages: {
  numpy: { file_name: 'numpy.whl', depends: [] },
  six: { file_name: 'six.whl', depends: [] },
  'python-dateutil': { file_name: 'dateutil.whl', depends: ['six'] },
  pandas: { file_name: 'pandas.whl', depends: ['numpy', 'python-dateutil'] },
  duckdb: { file_name: 'duckdb.whl', depends: [] },
  pyarrow: { file_name: 'pyarrow.whl', depends: ['numpy', 'pandas'] },
} };

describe('the vendored Python runtime', () => {
  it('is pinned once', () => {
    expect(PYODIDE.version).toBe(PYODIDE_VERSION);
    expect(PYODIDE.integrity).toMatch(/^sha512-/);
  });

  it('lists every package a group needs, dependencies first', () => {
    expect(closure(lock, ['pandas'])).toEqual(['numpy', 'six', 'python-dateutil', 'pandas']);
    expect(closure(lock, ['pyarrow'])).toEqual(['numpy', 'six', 'python-dateutil', 'pandas', 'pyarrow']);
    expect(() => closure(lock, ['nope'])).toThrow(/no package nope/);
  });

  it('writes a manifest with sizes for the prompt', () => {
    const sizes = Object.fromEntries([...PYODIDE.core, ...Object.values(lock.packages).map((p) => p.file_name)].map((f, i) => [f, (i + 1) * 100]));
    const m = buildManifest(lock, sizes) as Manifest;
    expect(m.version).toBe(PYODIDE.version);
    expect(m.core.map((f) => f.name)).toEqual(PYODIDE.core);
    expect(m.groups.duckdb.files).toEqual([{ name: 'duckdb.whl', size: sizes['duckdb.whl'] }]);
    expect(runtimeBytes(m, ['duckdb'])).toBe(m.core.reduce((n, f) => n + f.size, 0) + sizes['duckdb.whl']);
  });

  it('goes only into the hosted web build', () => {
    expect(wantsRuntime({})).toBe(false); // desktop, VS Code, plain builds
    expect(wantsRuntime({ VITE_HOSTED: '1' })).toBe(true);
    expect(wantsRuntime({ VITE_PY_RUNTIME: '1' })).toBe(true);
    expect(wantsRuntime({ VITE_HOSTED: '1', VITE_PY_RUNTIME: '0' })).toBe(false);
    expect(wantsRuntime({ VITE_HOSTED: '1', VITE_SURFACE: 'mobile' })).toBe(false);
  });

  it('runs the same kernel as the engine', () => {
    const file = path.resolve(__dirname, '../../../../backend/studio/dataframe_kernel.py');
    expect(kernel).toBe(fs.readFileSync(file, 'utf8'));
    expect(kernel).toContain('def handle_json');
  });
});

describe('the browser runtime prompt', () => {
  afterEach(() => localStorage.clear());
  const manifest: Manifest = { version: PYODIDE_VERSION, core: [{ name: 'pyodide.asm.wasm', size: 10_000_000 }],
    groups: { pandas: { packages: ['pandas'], files: [{ name: 'pandas.whl', size: 8_000_000 }, { name: 'numpy.whl', size: 3_000_000 }] },
      pyarrow: { packages: ['pyarrow'], files: [{ name: 'numpy.whl', size: 3_000_000 }, { name: 'pyarrow.whl', size: 9_000_000 }] },
      duckdb: { packages: ['duckdb'], files: [{ name: 'duckdb.whl', size: 9_000_000 }] } } };

  it('offers the interpreter and the groups, counting shared files once', async () => {
    const rt = new WebRuntime(manifest);
    expect(await rt.missing(['pandas'])).toMatchObject({ runtime: 'web', bytes: 21_000_000 });
    expect((await rt.missing(['pyarrow']))!.bytes).toBe(30_000_000); // pyarrow brings pandas
    localStorage.setItem(`devvy:pyodide:${PYODIDE_VERSION}:pandas`, '1');
    localStorage.setItem(`devvy:pyodide:${PYODIDE_VERSION}:core`, '1');
    expect(await rt.missing(['pandas'])).toBeNull();
    expect((await rt.missing(['duckdb']))!.bytes).toBe(9_000_000);
  });

  it('offers Python alone when no package is needed, and only until it has been downloaded', async () => {
    const rt = new WebRuntime(manifest);
    expect(await rt.missing([])).toMatchObject({ runtime: 'web', title: 'Python', bytes: 10_000_000 });
    localStorage.setItem(`devvy:pyodide:${PYODIDE_VERSION}:core`, '1');
    expect(await rt.missing([])).toBeNull();
  });
});
