/// <reference types="vite/client" />

/** The app's version from package.json, set at build time. */
declare const __APP_VERSION__: string;

/** A company edition's icon set (scripts/edition.mjs), or null for lucide only. */
declare module 'virtual:edition-icons' {
  const lookup: import('./platform/iconSet').IconLookup | null;
  export default lookup;
}
