import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
// A company edition (VITE_EDITION=<id>, editions/<id>/): defines __EDITION__; null for the public app.
import { editionPlugin } from './scripts/edition.mjs';
// The mobile edition's installable web app (VITE_SURFACE=mobile only; docs/guide/mobile.md).
import { pwaPlugin } from './scripts/pwa.mjs';
// Python for the web app's data tools (Pyodide, pandas, DuckDB): copied into dist/runtimes/ by the
// hosted web build only and fetched by the page on first use; never in the JS bundle, the desktop app
// or the VS Code extension (scripts/runtimes.mjs).
import { runtimesPlugin } from './scripts/runtimes.mjs';
// The line this build is: commercial (the default) or the open-source extensions (VITE_LINE=oss; src/platform/publicServers.ts).
import { lineDefine, linePlugin } from './scripts/line.mjs';

/**
 * main.tsx waits for saved data (and, in VS Code, secret values) before it imports the app itself
 * (app-main). Fetch the app's code during that wait instead of after it: modulepreload links in
 * index.html for app-main and the chunks it imports, and a preload for its stylesheet. The browser
 * downloads and compiles them without running them; the import then finds them ready.
 */
function preloadApp(): Plugin {
  let base = '/';
  return {
    name: 'devvy-preload-app',
    apply: 'build',
    configResolved(c) { base = c.base === '' || c.base === './' ? './' : c.base; },
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const bundle = ctx.bundle;
        if (!bundle) return;
        const chunks = Object.values(bundle).filter((c) => c.type === 'chunk');
        const app = chunks.find((c) => c.facadeModuleId?.endsWith('/src/app-main.tsx'));
        const entry = chunks.find((c) => c.isEntry && c.dynamicImports.includes(app?.fileName ?? ''));
        if (!app || !entry) return;
        const byName = new Map(chunks.map((c) => [c.fileName, c]));
        const closure = (start: string, into: Set<string>) => {
          if (into.has(start)) return into;
          into.add(start);
          for (const i of byName.get(start)?.imports ?? []) closure(i, into);
          return into;
        };
        const already = closure(entry.fileName, new Set());
        const js = [...closure(app.fileName, new Set())].filter((f) => !already.has(f));
        const css = [...js].flatMap((f) => [...(byName.get(f)?.viteMetadata?.importedCss ?? [])]);
        return [
          ...js.map((f) => ({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: `${base}${f}` }, injectTo: 'head' as const })),
          ...css.map((f) => ({ tag: 'link', attrs: { rel: 'preload', as: 'style', crossorigin: true, href: `${base}${f}` }, injectTo: 'head' as const })),
        ];
      },
    },
  };
}

// `~/` is the new studio code. `@/` is the carried-over devvy code in src/legacy,
// which keeps the import paths it was written with.
export default defineConfig({
  plugins: [linePlugin(), react({ include: /\.(jsx|tsx|js|ts)$/ }), preloadApp(), editionPlugin(), pwaPlugin(), runtimesPlugin()],
  resolve: {
    alias: {
      '~': path.resolve(__dirname, 'src'),
      '@': path.resolve(__dirname, 'src/legacy'),
    },
  },
  esbuild: { loader: 'tsx', include: /src\/.*\.[jt]sx?$/, exclude: [] },
  optimizeDeps: { esbuildOptions: { loader: { '.js': 'jsx' } } },
  define: {
    ...lineDefine(),
    __APP_VERSION__: JSON.stringify(JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version),
    'process.env.REACT_APP_BACKEND_URL': JSON.stringify(process.env.VITE_BACKEND_URL ?? 'http://127.0.0.1:8001'),
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'development'),
  },
  server: { port: 5175, strictPort: true },
  build: { sourcemap: false, target: 'es2022', chunkSizeWarningLimit: 4000 },
  worker: { format: 'es' },
  test: { environment: 'jsdom', setupFiles: ['src/test-setup.ts'], include: ['src/**/*.test.ts', 'src/**/*.test.tsx'] },
});
