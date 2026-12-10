import { defineConfig } from 'vite';
import headless from './vite.headless.config';

// The workflow runner (src/runner): one ES module file, runner.mjs, with every dependency inlined so
// it runs with `node runner.mjs` and no node_modules. Same plugins as the headless core (no React
// screens, static JSON for css-tree). Used by scheduled workflows, the remote runner image and
// exported GitHub Actions or crontab jobs (docs/workflows-scheduling.md).
// Set here, not as `NODE_ENV=production vite build` in package.json: that form fails on Windows (cmd).
process.env.NODE_ENV = 'production';
const base = headless as Record<string, any>;

export default defineConfig({
  ...base,
  build: {
    ...base.build,
    ssr: 'src/runner/index.ts',
    outDir: process.env.RUNNER_OUT ?? 'dist-runner',
    emptyOutDir: true,
    target: 'node20',
    rollupOptions: {
      output: {
        format: 'es',
        entryFileNames: 'runner.mjs',
        inlineDynamicImports: true,
        // CommonJS dependencies still reach for require, __dirname and __filename.
        banner: [
          "import { createRequire as __devvyCreateRequire } from 'node:module';",
          "import { fileURLToPath as __devvyFileURLToPath } from 'node:url';",
          "import { dirname as __devvyDirname } from 'node:path';",
          'const require = __devvyCreateRequire(import.meta.url);',
          'const __filename = __devvyFileURLToPath(import.meta.url);',
          'const __dirname = __devvyDirname(__filename);',
        ].join('\n'),
      },
    },
  },
});
