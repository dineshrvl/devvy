import { defineConfig } from 'vite';
import path from 'node:path';

// The `devvy` command-line runner (src/cli) for Node: one CommonJS file with every dependency inlined
// (the QuickJS sandbox's WebAssembly too), written to ../cli/dist/devvy.cjs, the npm package's bin.
// See docs/guide/cli.md.
export default defineConfig({
  publicDir: false,
  resolve: { alias: { '~': path.resolve(import.meta.dirname, 'src'), '@': path.resolve(import.meta.dirname, 'src/legacy') } },
  define: { 'import.meta.env.DEV': 'false' },
  ssr: { noExternal: true, target: 'node' },
  build: {
    ssr: 'src/cli/index.ts',
    outDir: process.env.CLI_OUT ?? path.resolve(import.meta.dirname, '../cli/dist'),
    emptyOutDir: true,
    target: 'node18',
    minify: true,
    sourcemap: false,
    rollupOptions: { output: { format: 'cjs', entryFileNames: 'devvy.cjs', banner: '#!/usr/bin/env node', inlineDynamicImports: true } },
  },
});
