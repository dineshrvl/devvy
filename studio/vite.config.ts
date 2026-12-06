import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// `~/` is the new studio code. `@/` is the carried-over devvy code in src/legacy,
// which keeps the import paths it was written with.
export default defineConfig({
  plugins: [react({ include: /\.(jsx|tsx|js|ts)$/ })],
  resolve: {
    alias: {
      '~': path.resolve(__dirname, 'src'),
      '@': path.resolve(__dirname, 'src/legacy'),
    },
  },
  esbuild: { loader: 'tsx', include: /src\/.*\.[jt]sx?$/, exclude: [] },
  optimizeDeps: { esbuildOptions: { loader: { '.js': 'jsx' } } },
  define: {
    __APP_VERSION__: JSON.stringify(JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version),
    'process.env.REACT_APP_BACKEND_URL': JSON.stringify(process.env.VITE_BACKEND_URL ?? 'http://127.0.0.1:8001'),
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'development'),
  },
  server: { port: 5175, strictPort: true },
  build: { sourcemap: false, target: 'es2022', chunkSizeWarningLimit: 4000 },
  worker: { format: 'es' },
  test: { environment: 'jsdom', setupFiles: ['src/test-setup.ts'], include: ['src/**/*.test.ts', 'src/**/*.test.tsx'] },
});
