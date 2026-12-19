// The line this build is (src/platform/publicServers.ts): `commercial` (the desktop app, the website
// and the web app; the default) or `oss` (the open-source VS Code extensions), chosen with VITE_LINE.
// Each Vite config spreads lineDefine() into `define`, so the other line's addresses are dropped
// from the built files. Tests leave it undefined (commercial) and set globalThis.__DEVVY_LINE__
// themselves when they test the open-source line.

/** @returns {'commercial' | 'oss'} */
export function buildLine(env = process.env) {
  const v = String(env.VITE_LINE ?? '').trim().toLowerCase();
  if (v && v !== 'oss' && v !== 'commercial') throw new Error(`VITE_LINE must be "commercial" or "oss", not "${env.VITE_LINE}"`);
  return v === 'oss' ? 'oss' : 'commercial';
}

export function lineDefine(env = process.env) {
  return env.VITEST ? {} : { __DEVVY_LINE__: JSON.stringify(buildLine(env)) };
}

/**
 * The file formats' modules that are shared, byte for byte, with the command-line tools
 * (tools/devvy-tool/lib/manifest.mjs, marketplace/lib/plugin.mjs) cannot import the app's address
 * module, so the open-source build rewrites the one address they carry: where the JSON Schemas are published.
 */
const SHARED_FORMAT_MODULES = /[\\/]src[\\/](usertools[\\/]pkg[\\/]manifest|marketplace[\\/]plugin)\.mjs$/;
const COMMERCIAL_SCHEMAS = 'https://thedevvy.com/schemas/';
export const OSS_SCHEMAS = 'https://dineshrvl.github.io/devvy/schemas/';

/** @returns {import('vite').Plugin} */
export function linePlugin(env = process.env) {
  const oss = !env.VITEST && buildLine(env) === 'oss';
  return {
    name: 'devvy-line',
    enforce: 'pre',
    transform(code, id) {
      if (!oss || !SHARED_FORMAT_MODULES.test(id.split('?')[0]) || !code.includes(COMMERCIAL_SCHEMAS)) return null;
      return { code: code.split(COMMERCIAL_SCHEMAS).join(OSS_SCHEMAS), map: null };
    },
  };
}
