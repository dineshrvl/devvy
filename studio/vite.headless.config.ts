import { defineConfig, type Plugin } from 'vite';
import path from 'node:path';
import { editionPlugin } from './scripts/edition.mjs';
import { lineDefine, linePlugin } from './scripts/line.mjs';

// The registry and runner bundled for Node: one CommonJS file, every dependency inlined, no React screens.
// Used by the VS Code extension; see src/headless/index.ts.
/** Custom screens are React views the headless runner never shows: replace their lazy imports with nothing. */
const dropViews = (): Plugin => ({
  name: 'devvy-drop-views',
  enforce: 'pre',
  transform(code, id) {
    if (!/[\\/]src[\\/]tools[\\/]/.test(id) || !code.includes('view:')) return null;
    const out = code.replace(/view:\s*\(\)\s*=>\s*import\((['"])[^'"]+\1\)/g, 'view: () => Promise.resolve({ default: () => null })');
    return out === code ? null : { code: out, map: null };
  },
});

/**
 * css-tree and csso read JSON files (their version, CSS syntax data) with createRequire at run time,
 * which a bundle no longer has beside it. Turn those reads into static imports.
 */
const staticJsonRequires = (): Plugin => ({
  name: 'devvy-static-json',
  enforce: 'pre',
  transform(code, id) {
    if (!/node_modules[\\/](css-tree|csso)[\\/]/.test(id) || !code.includes('createRequire')) return null;
    const imports: string[] = [];
    const out = code.replace(/\brequire\((['"])([^'"]+\.json)\1\)/g, (_m, _q, spec) => {
      const name = `__json${imports.length}`;
      imports.push(`import ${name} from ${JSON.stringify(spec)};`);
      return name;
    });
    return imports.length ? { code: imports.join('\n') + '\n' + out, map: null } : null;
  },
});

export default defineConfig({
  plugins: [linePlugin(), dropViews(), staticJsonRequires(), editionPlugin(), process.env.HEADLESS_SIZES ? {
    name: 'sizes', generateBundle(_o, b) {
      const pk: Record<string, number> = {};
      for (const c of Object.values(b)) if (c.type === 'chunk') for (const [id, m] of Object.entries(c.modules)) {
        const k = id.includes('node_modules') ? id.split('node_modules/').pop()!.split('/').slice(0, id.split('node_modules/').pop()!.startsWith('@') ? 2 : 1).join('/') : id.replace(/.*\/src\//, 'src/').split('/').slice(0, 3).join('/');
        pk[k] = (pk[k] ?? 0) + m.renderedLength;
      }
      console.log(Object.entries(pk).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, v]) => `${(v / 1e6).toFixed(2)}MB ${k}`).join('\n'));
    },
  } as Plugin : null],
  publicDir: false,
  resolve: { alias: { '~': path.resolve(__dirname, 'src'), '@': path.resolve(__dirname, 'src/legacy') } },
  esbuild: { loader: 'tsx', include: /src\/.*\.[jt]sx?$/, exclude: [] },
  define: {
    ...lineDefine(),
    'process.env.REACT_APP_BACKEND_URL': JSON.stringify(process.env.VITE_BACKEND_URL ?? 'http://127.0.0.1:8001'),
    'import.meta.env.DEV': 'false',
  },
  ssr: { noExternal: true, target: 'node' },
  build: {
    ssr: 'src/headless/index.ts',
    outDir: process.env.HEADLESS_OUT ?? 'dist-headless',
    emptyOutDir: true,
    target: 'node18',
    minify: true,
    sourcemap: false,
    rollupOptions: { output: { format: 'cjs', entryFileNames: 'devvy-core.cjs', chunkFileNames: 'chunks/[name]-[hash].cjs' } },
  },
});
