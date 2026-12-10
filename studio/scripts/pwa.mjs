// The installable web app (PWA) of the mobile edition (docs/guide/mobile.md). Only a mobile build
// (VITE_SURFACE=mobile, `npm run build:mobile`) uses this plugin; the desktop and web builds are unchanged.
//
// It adds to the build:
//   manifest.webmanifest   name, icons, standalone display, and a share_target so other apps can share
//                          files into Devvy ("Open with" / share sheet);
//   icons/*.png            from studio/pwa/ (generated from public/favicon.svg);
//   sw.js                  the service worker: keeps the start-up files at install, then every file the
//                          app fetches (cache first, the file names carry a content hash), and takes
//                          shared files (POST ./share-target) into a cache the app reads on start;
//   offline-manifest.json  every file of the build, for More > "Keep all tools offline".
// index.html gets the manifest link, theme colour, apple-touch-icon and viewport-fit=cover (safe areas).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ICONS = ['icon-192.png', 'icon-512.png', 'maskable-512.png', 'apple-touch-icon.png'];
const THEME = '#0F1B1F';

export function manifest() {
  return {
    name: 'Devvy',
    short_name: 'Devvy',
    description: 'PDF, documents, images, invoices, CVs and more: private tools that run on your phone.',
    id: './',
    start_url: './',
    scope: './',
    display: 'standalone',
    orientation: 'portrait',
    background_color: THEME,
    theme_color: THEME,
    categories: ['productivity', 'business', 'education', 'utilities'],
    icons: [
      { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    share_target: {
      action: './share-target',
      method: 'POST',
      enctype: 'multipart/form-data',
      params: { title: 'title', text: 'text', files: [{ name: 'files', accept: ['application/pdf', 'image/*', 'text/*', '.docx', '.xlsx', '.pptx', '.csv', 'audio/*', 'video/*'] }] },
    },
  };
}

/** The service worker. `version` changes with every build, so a new build replaces the start-up cache. */
export function serviceWorker(version, startup) {
  return `// Devvy service worker (built by scripts/pwa.mjs). Files stay on this device.
const SHELL = 'devvy-shell-${version}';
const ASSETS = 'devvy-assets';
const SHARE = 'devvy-share';
const STARTUP = ${JSON.stringify(startup)};

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(STARTUP.map((u) => new URL(u, self.registration.scope).toString()))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('devvy-shell-') && k !== SHELL) await caches.delete(k);
    // Drop kept files that the new build no longer has.
    try {
      const list = await fetch(new URL('offline-manifest.json', self.registration.scope), { cache: 'no-store' }).then((r) => r.json());
      const keep = new Set(list.map((u) => new URL(u, self.registration.scope).toString()));
      const c = await caches.open(ASSETS);
      for (const req of await c.keys()) if (!keep.has(req.url)) await c.delete(req);
    } catch { /* offline: keep what is there */ }
    await self.clients.claim();
  })());
});

async function takeShare(request) {
  const form = await request.formData();
  const c = await caches.open(SHARE);
  let i = 0;
  for (const f of form.getAll('files')) {
    if (!(f instanceof File)) continue;
    await c.put(new Request('/share/' + Date.now() + '-' + (i++)), new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream', 'x-devvy-name': encodeURIComponent(f.name || 'shared-file') } }));
  }
  const text = [form.get('title'), form.get('text'), form.get('url')].filter((v) => typeof v === 'string' && v).join('\\n');
  if (text) await c.put(new Request('/share/' + Date.now() + '-text'), new Response(text, { headers: { 'content-type': 'text/plain', 'x-devvy-name': 'shared-text.txt' } }));
  return Response.redirect(new URL('./?share-target=1', self.registration.scope).toString(), 303);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method === 'POST' && url.pathname.endsWith('/share-target')) { e.respondWith(takeShare(req)); return; }
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    // Network first for the page, so a new version shows when online; the kept copy when offline.
    e.respondWith(fetch(req).catch(async () => (await caches.match(new URL('./', self.registration.scope).toString())) || (await caches.match(new URL('index.html', self.registration.scope).toString())) || Response.error()));
    return;
  }
  if (url.pathname.endsWith('/sw.js') || url.pathname.endsWith('/offline-manifest.json')) return;
  e.respondWith((async () => {
    const hit = await caches.match(req);
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok && res.type === 'basic') { const c = await caches.open(ASSETS); c.put(req, res.clone()); }
    return res;
  })());
});
`;
}

function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? listFiles(p, base) : [path.relative(base, p).split(path.sep).join('/')];
  });
}

/** Vite plugin; a no-op unless VITE_SURFACE=mobile. */
export function pwaPlugin(env = process.env) {
  const on = env.VITE_SURFACE === 'mobile';
  let outDir = 'dist';
  let root = process.cwd();
  return {
    name: 'devvy-mobile-pwa',
    apply: 'build',
    configResolved(c) { outDir = path.resolve(c.root, c.build.outDir); root = c.root; },
    transformIndexHtml(html) {
      if (!on) return html;
      return html
        .replace('content="width=device-width, initial-scale=1.0"', 'content="width=device-width, initial-scale=1.0, viewport-fit=cover"')
        .replace('<title>Devvy Studio</title>', '<title>Devvy</title>')
        .replace('</head>', `    <link rel="manifest" href="./manifest.webmanifest" />\n    <meta name="theme-color" content="${THEME}" />\n    <meta name="mobile-web-app-capable" content="yes" />\n    <meta name="apple-mobile-web-app-capable" content="yes" />\n    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />\n    <link rel="apple-touch-icon" href="./icons/apple-touch-icon.png" />\n  </head>`);
    },
    generateBundle() {
      if (!on) return;
      this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: JSON.stringify(manifest(), null, 2) });
      for (const f of ICONS) this.emitFile({ type: 'asset', fileName: `icons/${f}`, source: fs.readFileSync(path.join(root, 'pwa', f)) });
    },
    closeBundle() {
      if (!on || !fs.existsSync(path.join(outDir, 'index.html'))) return;
      const html = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
      const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter((h) => !/^(https?:|data:)/.test(h)).map((h) => h.replace(/^\.?\//, ''));
      const startup = [...new Set(['./', 'index.html', ...refs])];
      const all = listFiles(outDir).filter((f) => f !== 'sw.js' && f !== 'offline-manifest.json' && !f.endsWith('.map'));
      const version = crypto.createHash('sha256').update(all.join('\n')).update(html).digest('hex').slice(0, 12);
      fs.writeFileSync(path.join(outDir, 'offline-manifest.json'), JSON.stringify(all));
      fs.writeFileSync(path.join(outDir, 'sw.js'), serviceWorker(version, startup));
    },
  };
}
