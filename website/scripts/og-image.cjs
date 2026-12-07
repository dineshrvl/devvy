#!/usr/bin/env node
/**
 * Renders website/public/og.png, the 1200x630 social card used by og:image and twitter:image.
 * Not part of the build: run it by hand when the card should change (needs Playwright with Chromium).
 *   node scripts/og-image.cjs
 */
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const logo = readFileSync(path.join(root, 'public/favicon.svg'), 'utf8');
const { total } = JSON.parse(readFileSync(path.join(root, 'src/data/tools.json'), 'utf8'));
const font = (pkg, file) => readFileSync(path.join(root, 'node_modules/@fontsource-variable', pkg, 'files', file)).toString('base64');
const fonts = `@font-face { font-family: Inter; font-weight: 100 900; src: url(data:font/woff2;base64,${font('inter', 'inter-latin-wght-normal.woff2')}) format('woff2'); }
  @font-face { font-family: 'JetBrains Mono'; font-weight: 100 800; src: url(data:font/woff2;base64,${font('jetbrains-mono', 'jetbrains-mono-latin-wght-normal.woff2')}) format('woff2'); }`;
const tools = ['JSON formatter', 'Regex tester', 'Merge PDF', 'Spreadsheets', 'Compress images', 'API client', 'JWT decoder', 'Workflows'];

const html = `<!doctype html><html><head><style>
  ${fonts}
  * { box-sizing: border-box; margin: 0; }
  body { width: 1200px; height: 630px; font-family: Inter, 'Segoe UI', system-ui, sans-serif; color: #e8eaee;
    background: radial-gradient(ellipse 80% 70% at 15% 0%, rgba(16,185,129,.22), transparent 60%), #0a0b0d; overflow: hidden; position: relative; }
  .grid { position: absolute; inset: 0; background-image: linear-gradient(rgba(48,52,60,.45) 1px, transparent 1px), linear-gradient(90deg, rgba(48,52,60,.45) 1px, transparent 1px);
    background-size: 44px 44px; mask-image: radial-gradient(ellipse 90% 80% at 30% 10%, black 20%, transparent 75%); }
  .wrap { position: relative; padding: 72px 80px; height: 100%; display: flex; flex-direction: column; }
  .brand { display: flex; align-items: center; gap: 20px; }
  .brand svg { width: 76px; height: 76px; }
  .name { font-size: 44px; font-weight: 700; letter-spacing: -0.02em; }
  h1 { margin-top: 44px; font-size: 60px; line-height: 1.08; font-weight: 700; letter-spacing: -0.03em; max-width: 1000px; }
  h1 span { color: #10b981; }
  .sub { margin-top: 20px; font-size: 27px; line-height: 1.4; color: #a0a6b2; }
  .chips { margin-top: auto; display: flex; flex-wrap: wrap; gap: 12px; }
  .chip { font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 22px; padding: 10px 18px; border-radius: 10px; border: 1px solid #30343c; background: #16181c; color: #e8eaee; }
  .url { position: absolute; right: 80px; top: 92px; font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 24px; color: #10b981; }
</style></head><body><div class="grid"></div><div class="wrap">
  <div class="brand">${logo}<div class="name">Devvy Studio</div></div>
  <div class="url">thedevvy.com</div>
  <h1>${total} free tools for developers<br><span>and documents</span></h1>
  <div class="sub">Open source and private: your files stay on your device.<br>In the browser, on Windows, macOS and Linux, and in VS Code.</div>
  <div class="chips">${tools.map((t) => `<div class="chip">${t}</div>`).join('')}</div>
</div></body></html>`;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(root, 'public/og.png') });
  await browser.close();
  console.log('wrote public/og.png');
})();
