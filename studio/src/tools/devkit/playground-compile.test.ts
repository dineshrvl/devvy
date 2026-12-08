import { beforeEach, describe, expect, it, vi } from 'vitest';

// A stand-in for the code editor: its TypeScript service is "not registered" for the first few asks, as on a fresh start.
const state = vi.hoisted(() => ({ refusals: 0, asks: 0 }));
vi.mock('~/workbench/monaco', () => {
  const worker = async () => ({
    getEmitOutput: async () => ({ outputFiles: [{ name: 'run.js', text: 'console.log(1);' }] }),
    getSyntacticDiagnostics: async () => [],
  });
  const ts = {
    JsxEmit: { React: 2 },
    typescriptDefaults: { getCompilerOptions: () => ({}), setCompilerOptions: () => {}, addExtraLib: () => {} },
    getTypeScriptWorker: () => {
      state.asks++;
      // Monaco rejects with a bare string here, not an Error.
      return state.asks <= state.refusals ? Promise.reject('TypeScript not registered!') : Promise.resolve(worker);
    },
  };
  return {
    monaco: {
      typescript: ts,
      Uri: { parse: (s: string) => ({ toString: () => s }) },
      editor: { createModel: () => ({ getPositionAt: () => ({ lineNumber: 1, column: 1 }), dispose: () => {} }) },
    },
  };
});

import { compileTypeScript } from './_playground';

describe('compiling on a fresh start', () => {
  beforeEach(() => { state.asks = 0; });

  it('waits for the editor to set up TypeScript instead of failing the first run', async () => {
    state.refusals = 3;
    const out = await compileTypeScript('const a = <b />;', 'jsx');
    expect(out).toEqual({ js: 'console.log(1);', errors: [] });
    expect(state.asks).toBe(4);
  });

  it('gives a readable message when TypeScript never becomes available', async () => {
    state.refusals = Infinity;
    vi.useFakeTimers();
    try {
      const done = compileTypeScript('let x: number = 1;', 'ts').then(() => '', (e: Error) => e.message);
      await vi.advanceTimersByTimeAsync(11000);
      expect(await done).toBe('TypeScript not registered!');
    } finally { vi.useRealTimers(); }
  });
});
