import { defineTool, type KvRow } from '~/core/types';
import UAParser from 'ua-parser-js';
import { text } from '~/tools/_shared/files';
import { htmlToPdf, type HtmlPdfOptions } from '~/tools/_shared/pdf-export';
import { NeedsAppError, withoutPage } from '~/platform/page';

export interface UaInfo {
  browser: string; browserVersion: string; engine: string; engineVersion: string; os: string; osVersion: string;
  device: 'Desktop' | 'Phone' | 'Tablet' | 'Bot' | 'TV' | 'Console' | 'Wearable' | 'Embedded' | 'Unknown';
  /** Device maker, when the string names one. */
  vendor: string; model: string; bot: string;
  /** Friendly CPU family, for example "x86 64-bit". */
  architecture: string;
  /** CPU architecture token as ua-parser-js reports it, for example "amd64". */
  cpu: string;
  /** True when the string carries the frozen values Chromium sends since User-Agent reduction. */
  reduced: boolean;
}

const WINDOWS: Record<string, string> = { '10': '10 or 11', 'NT 6.3': '8.1', 'NT 6.2': '8' };
const BROWSERS: Record<string, string> = { IE: 'Internet Explorer', IEMobile: 'Internet Explorer Mobile', 'Mobile Safari': 'Safari', 'Mobile Chrome': 'Chrome', 'Mobile Firefox': 'Firefox', 'Chrome WebView': 'Android WebView', 'Chrome Headless': 'Chrome (headless)', 'Samsung Browser': 'Samsung Internet', Yandex: 'Yandex Browser', UCBrowser: 'UC Browser' };
const LINUX = new Set(['Ubuntu', 'Fedora', 'Debian', 'Arch', 'CentOS', 'Mint', 'SUSE', 'RedHat', 'Gentoo', 'Slackware', 'Manjaro', 'Kubuntu', 'Xubuntu', 'elementary OS', 'Raspbian', 'Zenwalk', 'Linpus', 'Mageia', 'Mandriva', 'PCLinuxOS']);
const DEVICES: Record<string, UaInfo['device']> = { mobile: 'Phone', tablet: 'Tablet', smarttv: 'TV', console: 'Console', wearable: 'Wearable', embedded: 'Embedded' };
const CPUS: Record<string, string> = { amd64: 'x86 64-bit', ia32: 'x86 32-bit', ia64: 'Itanium 64-bit', arm64: 'ARM 64-bit', arm: 'ARM 32-bit', armhf: 'ARM 32-bit (hard float)', ppc: 'PowerPC', sparc: 'SPARC', mips: 'MIPS', '68k': 'Motorola 68k', avr: 'AVR', irix: 'MIPS (IRIX)', irix64: 'MIPS 64-bit (IRIX)' };
const BOTS = /(Googlebot(?:-\w+)?|Google-InspectionTool|GoogleOther|Storebot-Google|AdsBot-Google(?:-Mobile)?|Mediapartners-Google|bingbot|BingPreview|DuckDuckBot|DuckAssistBot|Baiduspider|YandexBot|Applebot(?:-Extended)?|facebookexternalhit|meta-externalagent|Twitterbot|LinkedInBot|Slackbot(?:-LinkExpanding)?|Discordbot|WhatsApp|TelegramBot|GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Claude-User|Claude-SearchBot|anthropic-ai|PerplexityBot|Perplexity-User|CCBot|Amazonbot|AhrefsBot|SemrushBot|MJ12bot|DotBot|PetalBot|Bytespider|SeznamBot|Sogou|ia_archiver|archive\.org_bot|UptimeRobot|Pingdom|Lighthouse|PhantomJS|HeadlessChrome)[\/ ]?([\d.]+)?/i;
const TOOLS = /^(curl|Wget|HTTPie|PostmanRuntime|insomnia|python-requests|python-httpx|python-urllib|aiohttp|Go-http-client|okhttp|axios|node-fetch|node|undici|Deno|Bun|Java|Apache-HttpClient|libwww-perl|Scrapy|k6|Dart|Ruby|Faraday|GuzzleHttp|reqwest|hyper|Bruno|xh|Playwright|Cypress)[\/ ]?([\d.]+)?/i;

/**
 * Read a User-Agent string with ua-parser-js (browser, engine, OS, device and CPU), then add what
 * that library leaves out: crawlers and command-line clients, and friendlier names.
 */
export function parseUserAgent(ua: string): UaInfo {
  const s = ua.trim();
  const out: UaInfo = { browser: 'Unknown', browserVersion: '', engine: 'Unknown', engineVersion: '', os: 'Unknown', osVersion: '', device: 'Unknown', vendor: '', model: '', bot: '', architecture: '', cpu: '', reduced: false };
  if (!s) return out;
  const r = new UAParser(s).getResult();

  const bot = s.match(BOTS) ?? s.match(TOOLS) ?? s.match(/([\w-]*(?:bot|crawler|spider|scraper|fetcher|monitor)[\w-]*)[\/ ]?([\d.]+)?/i);
  if (bot) { out.bot = bot[1]; out.device = 'Bot'; }

  if (r.browser.name) { out.browser = BROWSERS[r.browser.name] ?? r.browser.name; out.browserVersion = r.browser.version ?? ''; }
  else if (bot) { out.browser = bot[1]; out.browserVersion = bot[2] ?? ''; }
  if (r.engine.name) { out.engine = r.engine.name; out.engineVersion = r.engine.version ?? ''; }

  const os = r.os.name ?? '', osv = r.os.version ?? '';
  if (os === 'Mac OS') { out.os = 'macOS'; out.osVersion = osv; }
  else if (os === 'iOS') { out.os = r.device.model === 'iPad' ? 'iPadOS' : 'iOS'; out.osVersion = osv; }
  else if (os === 'Windows') { out.os = 'Windows'; out.osVersion = WINDOWS[osv] ?? osv; }
  else if (os === 'Chromium OS' || os === 'Chrome OS') { out.os = 'ChromeOS'; out.osVersion = osv; }
  else if (LINUX.has(os)) { out.os = `${os} (Linux)`; out.osVersion = osv; }
  else if (os) { out.os = os; out.osVersion = osv === 'x86_64' || osv === 'i686' || osv === 'aarch64' ? '' : osv; }

  out.cpu = r.cpu.architecture ?? (/\b(?:arm64|aarch64)\b/i.test(s) ? 'arm64' : '');
  out.architecture = CPUS[out.cpu] ?? out.cpu;

  out.reduced = /Android 10; K\)/.test(s) || (/Chrome\/\d+\.0\.0\.0/.test(s) && !/Edg|OPR/.test(s));
  out.vendor = r.device.vendor ?? '';
  const model = r.device.model ?? '';
  out.model = model === 'K' || model === 'Macintosh' ? '' : model;
  if (!bot) {
    if (r.device.type) out.device = DEVICES[r.device.type] ?? 'Unknown';
    else if (/Android/.test(s) && !/Mobile/.test(s)) out.device = 'Tablet';
    else if (out.os !== 'Unknown') out.device = 'Desktop';
  }
  return out;
}

// ---------- User-Agent Client Hints ----------

/** The values `navigator.userAgentData.getHighEntropyValues` can return. */
export interface ClientHints {
  brands?: { brand: string; version: string }[]; fullVersionList?: { brand: string; version: string }[];
  mobile?: boolean; platform?: string; platformVersion?: string; architecture?: string; bitness?: string; model?: string;
  uaFullVersion?: string; wow64?: boolean; formFactors?: string[]; formFactor?: string[];
}

const realBrands = (list?: { brand: string; version: string }[]) => (list ?? []).filter((b) => !/not.?a.?brand|not[^a-z]*a[^a-z]*brand/i.test(b.brand));

/** The operating system release behind a Client Hints platform version. Windows reports 13+ for Windows 11. */
export function platformRelease(platform = '', version = ''): string {
  const major = parseInt(version, 10);
  if (!version || !isFinite(major)) return '';
  if (platform === 'Windows') return major >= 13 ? '11' : major >= 1 ? '10' : version === '0.3.0' ? '8.1' : version === '0.2.0' ? '8' : version === '0.1.0' ? '7' : '';
  return version.replace(/(\.0)+$/, '') || version;
}

/** Client Hints as label/value rows. Unlike the User-Agent string these are not frozen or reduced. */
export function describeHints(h: ClientHints): KvRow[] {
  const full = realBrands(h.fullVersionList), brands = realBrands(h.brands);
  const named = full.length ? full : brands;
  // The most specific brand is the product; "Chromium" is the engine underneath.
  const product = named.find((b) => b.brand !== 'Chromium') ?? named[0];
  const chromium = named.find((b) => b.brand === 'Chromium');
  const release = platformRelease(h.platform, h.platformVersion);
  const arch = h.architecture ? `${h.architecture}${h.bitness ? `, ${h.bitness}-bit` : ''}` : '';
  const forms = h.formFactors ?? h.formFactor ?? [];
  const rows: KvRow[] = [];
  if (product) rows.push({ label: 'Browser', value: `${product.brand} ${product.version}`.trim(), hint: 'Sec-CH-UA-Full-Version-List' });
  if (chromium && chromium !== product) rows.push({ label: 'Based on', value: `Chromium ${chromium.version}` });
  if (h.platform) rows.push({ label: 'Operating system', value: `${h.platform} ${release}`.trim(), hint: h.platformVersion ? `Platform version ${h.platformVersion} (Sec-CH-UA-Platform-Version)` : 'Sec-CH-UA-Platform' });
  if (arch) rows.push({ label: 'CPU', value: arch, hint: 'Sec-CH-UA-Arch and Sec-CH-UA-Bitness' });
  if (h.wow64) rows.push({ label: 'WoW64', value: 'Yes', hint: '32-bit browser on 64-bit Windows' });
  if (h.mobile !== undefined) rows.push({ label: 'Mobile', value: h.mobile ? 'Yes' : 'No', hint: 'Sec-CH-UA-Mobile' });
  if (forms.length) rows.push({ label: 'Form factor', value: forms.join(', '), hint: 'Sec-CH-UA-Form-Factors' });
  if (h.model) rows.push({ label: 'Model', value: h.model, hint: 'Sec-CH-UA-Model' });
  if (named.length) rows.push({ label: 'Brands', value: named.map((b) => `${b.brand} ${b.version}`).join(', ') });
  return rows;
}

/** Ask this browser for its Client Hints. Null where the API does not exist (Firefox, Safari, insecure pages). */
export async function readClientHints(): Promise<ClientHints | null> {
  const data = (globalThis.navigator as any)?.userAgentData;
  if (!data) return null;
  const low: ClientHints = { brands: data.brands, mobile: data.mobile, platform: data.platform };
  try {
    const high = await data.getHighEntropyValues(['architecture', 'bitness', 'model', 'platformVersion', 'uaFullVersion', 'fullVersionList', 'wow64', 'formFactors']);
    return { ...low, ...high };
  } catch { return low; }
}

const NO_HINTS: KvRow[] = [{ label: 'Client Hints', value: 'Not available in this browser', hint: 'navigator.userAgentData exists in Chromium browsers on secure pages. Firefox and Safari do not send Client Hints.' }];

const yes = (v: unknown) => (v ? 'Yes' : 'No');
const has = (name: string, scope: any = globalThis) => { try { return name in scope; } catch { return false; } };

/** A snapshot of this browser and device. Every value is read locally. */
export function browserInfo(): { title: string; rows: KvRow[] }[] {
  const nav = navigator as any, ua = parseUserAgent(nav.userAgent ?? '');
  const scr = typeof screen !== 'undefined' ? screen : ({} as Screen);
  const dpr = globalThis.devicePixelRatio ?? 1;
  const mq = (q: string) => { try { return globalThis.matchMedia?.(q).matches ?? false; } catch { return false; } };
  let gl = '', glVendor = '';
  try {
    const c = document.createElement('canvas').getContext('webgl') as WebGLRenderingContext | null;
    const ext = c?.getExtension('WEBGL_debug_renderer_info');
    if (c) { gl = String(ext ? c.getParameter(ext.UNMASKED_RENDERER_WEBGL) : c.getParameter(c.RENDERER)); glVendor = String(ext ? c.getParameter(ext.UNMASKED_VENDOR_WEBGL) : c.getParameter(c.VENDOR)); }
  } catch { /* no WebGL */ }
  const conn = nav.connection;
  const tz = Intl.DateTimeFormat().resolvedOptions();
  const offset = -new Date().getTimezoneOffset();
  return [
    { title: 'Browser', rows: [
      { label: 'Browser', value: `${ua.browser} ${ua.browserVersion}`.trim() }, { label: 'Engine', value: `${ua.engine} ${ua.engineVersion}`.trim() },
      { label: 'Operating system', value: `${ua.os} ${ua.osVersion}`.trim(), hint: ua.reduced || ua.os === 'macOS' || ua.os === 'Windows' ? 'From the User-Agent string, which browsers freeze. The Client Hints tab has the real version where available.' : undefined }, { label: 'Device type', value: ua.device },
      { label: 'User agent', value: nav.userAgent ?? '' }, { label: 'Platform', value: nav.userAgentData?.platform ?? nav.platform ?? '' },
      { label: 'Language', value: nav.language ?? '' }, { label: 'Preferred languages', value: (nav.languages ?? []).join(', ') },
      { label: 'Cookies enabled', value: yes(nav.cookieEnabled) }, { label: 'Do Not Track', value: nav.doNotTrack === '1' ? 'On' : 'Off or not set' },
      { label: 'Online', value: yes(nav.onLine) }, { label: 'Running in', value: has('__TAURI_INTERNALS__') ? 'Devvy desktop app' : mq('(display-mode: standalone)') ? 'Installed web app' : 'Browser tab' },
    ] },
    { title: 'Screen', rows: [
      { label: 'Screen size', value: `${scr.width} x ${scr.height} px`, hint: 'CSS pixels' }, { label: 'Physical resolution', value: `${Math.round(scr.width * dpr)} x ${Math.round(scr.height * dpr)} px` },
      { label: 'Available area', value: `${scr.availWidth} x ${scr.availHeight} px`, hint: 'Without system bars' },
      { label: 'Window viewport', value: `${globalThis.innerWidth} x ${globalThis.innerHeight} px` }, { label: 'Pixel ratio', value: String(Number(dpr.toFixed(2))) },
      { label: 'Colour depth', value: `${scr.colorDepth} bit` }, { label: 'Orientation', value: scr.orientation?.type ?? (scr.width >= scr.height ? 'landscape' : 'portrait') },
      { label: 'Colour gamut', value: mq('(color-gamut: rec2020)') ? 'Rec. 2020' : mq('(color-gamut: p3)') ? 'Display P3' : 'sRGB' }, { label: 'HDR', value: yes(mq('(dynamic-range: high)')) },
      { label: 'Colour scheme', value: mq('(prefers-color-scheme: dark)') ? 'Dark' : 'Light' }, { label: 'Reduced motion', value: yes(mq('(prefers-reduced-motion: reduce)')) },
      { label: 'Pointer', value: mq('(pointer: coarse)') ? 'Touch (coarse)' : mq('(pointer: fine)') ? 'Mouse or trackpad (fine)' : 'None' }, { label: 'Touch points', value: String(nav.maxTouchPoints ?? 0) },
    ] },
    { title: 'Hardware', rows: [
      { label: 'Logical CPU cores', value: String(nav.hardwareConcurrency ?? 'Not reported') }, { label: 'Memory', value: nav.deviceMemory ? `${nav.deviceMemory} GB or more` : 'Not reported', hint: 'Browsers round this down and cap it at 8' },
      { label: 'Graphics', value: gl || 'Not available' }, { label: 'Graphics vendor', value: glVendor || 'Not available' },
      { label: 'Connection', value: conn ? `${conn.effectiveType ?? ''}${conn.downlink ? `, about ${conn.downlink} Mbit/s` : ''}${conn.rtt ? `, ${conn.rtt} ms round trip` : ''}` : 'Not reported' }, { label: 'Data saver', value: conn ? yes(conn.saveData) : 'Not reported' },
      { label: 'Time zone', value: tz.timeZone }, { label: 'UTC offset', value: `UTC${offset >= 0 ? '+' : '-'}${String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0')}:${String(Math.abs(offset) % 60).padStart(2, '0')}` },
      { label: 'Locale', value: tz.locale }, { label: 'Number format', value: (1234567.891).toLocaleString() }, { label: 'Date format', value: new Date(2025, 11, 31, 14, 5).toLocaleString() },
    ] },
  ];
}

export const FEATURES: [string, string, () => boolean][] = [
  ['Storage', 'Local storage', () => has('localStorage')], ['Storage', 'IndexedDB', () => has('indexedDB')], ['Storage', 'Cache API', () => has('caches')], ['Storage', 'File System Access', () => has('showOpenFilePicker')], ['Storage', 'Origin private file system', () => !!(navigator as any).storage?.getDirectory],
  ['Workers', 'Web Workers', () => has('Worker')], ['Workers', 'Service Worker', () => has('serviceWorker', navigator)], ['Workers', 'Shared Worker', () => has('SharedWorker')], ['Workers', 'SharedArrayBuffer', () => has('SharedArrayBuffer')],
  ['Graphics', 'WebGL', () => { try { return !!document.createElement('canvas').getContext('webgl'); } catch { return false; } }], ['Graphics', 'WebGL 2', () => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } }],
  ['Graphics', 'WebGPU', () => has('gpu', navigator)], ['Graphics', 'OffscreenCanvas', () => has('OffscreenCanvas')], ['Graphics', 'WebCodecs', () => has('VideoEncoder')], ['Graphics', 'WebXR', () => has('xr', navigator)],
  ['Code', 'WebAssembly', () => has('WebAssembly')], ['Code', 'Web Crypto', () => !!globalThis.crypto?.subtle], ['Code', 'BigInt', () => typeof BigInt === 'function'], ['Code', 'Compression Streams', () => has('CompressionStream')], ['Code', 'structuredClone', () => typeof structuredClone === 'function'],
  ['Network', 'Fetch', () => has('fetch')], ['Network', 'WebSocket', () => has('WebSocket')], ['Network', 'WebRTC', () => has('RTCPeerConnection')], ['Network', 'WebTransport', () => has('WebTransport')], ['Network', 'Server-sent events', () => has('EventSource')], ['Network', 'Beacon', () => has('sendBeacon', navigator)],
  ['Device', 'Clipboard (async)', () => !!navigator.clipboard], ['Device', 'Geolocation', () => has('geolocation', navigator)], ['Device', 'Notifications', () => has('Notification')], ['Device', 'Camera and microphone', () => !!navigator.mediaDevices?.getUserMedia],
  ['Device', 'Screen capture', () => !!navigator.mediaDevices?.getDisplayMedia], ['Device', 'Web Share', () => has('share', navigator)], ['Device', 'Web Bluetooth', () => has('bluetooth', navigator)], ['Device', 'Web USB', () => has('usb', navigator)], ['Device', 'Web Serial', () => has('serial', navigator)],
  ['Device', 'Web MIDI', () => has('requestMIDIAccess', navigator)], ['Device', 'Gamepad', () => has('getGamepads', navigator)], ['Device', 'Vibration', () => has('vibrate', navigator)], ['Device', 'Screen Wake Lock', () => has('wakeLock', navigator)],
  ['Sign-in', 'Passkeys (WebAuthn)', () => has('PublicKeyCredential')], ['Sign-in', 'Credential Management', () => has('credentials', navigator)], ['Sign-in', 'Payment Request', () => has('PaymentRequest')],
  ['Media', 'Web Audio', () => has('AudioContext') || has('webkitAudioContext')], ['Media', 'Speech synthesis', () => has('speechSynthesis')], ['Media', 'Speech recognition', () => has('SpeechRecognition') || has('webkitSpeechRecognition')], ['Media', 'Picture-in-Picture', () => typeof document !== 'undefined' && 'pictureInPictureEnabled' in document], ['Media', 'Media Session', () => has('mediaSession', navigator)],
  ['Page', 'View Transitions', () => typeof document !== 'undefined' && 'startViewTransition' in document], ['Page', 'Popover', () => typeof HTMLElement !== 'undefined' && 'popover' in HTMLElement.prototype], ['Page', 'Intersection Observer', () => has('IntersectionObserver')], ['Page', 'Resize Observer', () => has('ResizeObserver')],
  ['Page', 'CSS :has()', () => { try { return CSS.supports('selector(:has(a))'); } catch { return false; } }], ['Page', 'CSS container queries', () => { try { return CSS.supports('container-type: inline-size'); } catch { return false; } }], ['Page', 'CSS nesting', () => { try { return CSS.supports('selector(&)'); } catch { return false; } }],
  ['Page', 'CSS oklch()', () => { try { return CSS.supports('color: oklch(50% 0.1 200)'); } catch { return false; } }], ['Page', 'CSS subgrid', () => { try { return CSS.supports('grid-template-columns: subgrid'); } catch { return false; } }],
];

/** Heights (in canvas pixels) at which to cut a tall rendering into pages. */
export function pageSlices(totalHeight: number, pageHeight: number): { y: number; h: number }[] {
  const out: { y: number; h: number }[] = [];
  if (pageHeight <= 0) return out;
  for (let y = 0; y < totalHeight - 0.5; y += pageHeight) out.push({ y, h: Math.min(pageHeight, totalHeight - y) });
  return out.length ? out : [{ y: 0, h: 0 }];
}
const PAGES: Record<string, [number, number]> = { a4: [210, 297], letter: [215.9, 279.4], legal: [215.9, 355.6], tabloid: [279.4, 431.8], a3: [297, 420], a5: [148, 210] };
const ENGINE_SIZES: Record<string, NonNullable<HtmlPdfOptions['pageSize']>> = { a4: 'A4', letter: 'Letter', legal: 'Legal', tabloid: 'Tabloid', a3: 'A3', a5: 'A5' };

/** Make relative links resolve by adding a <base> element, unless the document already has one. */
export function withBase(html: string, base: string): string {
  const url = base.trim();
  if (!url || /<base\b/i.test(html)) return html;
  if (!/^https?:\/\//i.test(url)) throw new Error('The base URL must start with http:// or https://');
  const tag = `<base href="${url.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">`;
  if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, (m) => `${m}${tag}`);
  if (/<html\b[^>]*>/i.test(html)) return html.replace(/<html\b[^>]*>/i, (m) => `${m}<head>${tag}</head>`);
  return `${tag}${html}`;
}

const cssString = (v: string) => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ').replace(/</g, '\\3c ')}"`;
/** CSS page-margin boxes for page numbers and a running header. Printed by the browser engine in the page margins. */
export function marginBoxCss(numbers: string, header: string): string {
  const font = 'font: 9pt system-ui, sans-serif; color: #555;';
  const count = numbers === 'words' ? '"Page " counter(page) " of " counter(pages)' : 'counter(page) " / " counter(pages)';
  const rules: string[] = [];
  if (numbers === 'center' || numbers === 'words') rules.push(`@bottom-center { content: ${count}; ${font} }`);
  else if (numbers === 'right') rules.push(`@bottom-right { content: ${count}; ${font} }`);
  if (header.trim()) rules.push(`@top-center { content: ${cssString(header.trim())}; ${font} }`);
  return rules.length ? `<style>@page { ${rules.join(' ')} }</style>` : '';
}

async function pdfPageCount(blob: Blob): Promise<number> {
  try { const { PDFDocument } = await import('pdf-lib'); return (await PDFDocument.load(await blob.arrayBuffer(), { updateMetadata: false })).getPageCount(); }
  catch { return 0; }
}
const HTML_SAMPLE = `<!doctype html>
<html>
<head>
<style>
  body { font-family: Georgia, serif; color: #1f2937; line-height: 1.6; }
  h1 { color: #1d4ed8; border-bottom: 2px solid #1d4ed8; padding-bottom: 6px; }
  table { border-collapse: collapse; width: 100%; margin-top: 12px; }
  th, td { border: 1px solid #d1d5db; padding: 8px 10px; text-align: left; }
  th { background: #eff6ff; }
  .total { font-weight: bold; text-align: right; }
</style>
</head>
<body>
  <h1>Invoice 2025-0042</h1>
  <p>Billed to <strong>Example Ltd</strong>, 12 Sample Street, Springfield.</p>
  <table>
    <tr><th>Item</th><th>Hours</th><th>Rate</th><th>Amount</th></tr>
    <tr><td>Design review</td><td>6</td><td>$120</td><td>$720</td></tr>
    <tr><td>Implementation</td><td>18</td><td>$140</td><td>$2,520</td></tr>
    <tr><td colspan="3" class="total">Total</td><td class="total">$3,240</td></tr>
  </table>
  <p>Payment is due within 30 days. Thank you.</p>
</body>
</html>`;

/** Scripts, event handlers and remote frames are removed before anything is rendered. */
export async function sanitizeHtml(html: string): Promise<string> {
  // The sanitiser needs a page; without one (scheduled runs) say so instead of failing oddly.
  if (withoutPage()) throw new NeedsAppError('Making HTML safe needs a web page.');
  const DOMPurify = (await import('dompurify')).default;
  return DOMPurify.sanitize(html, { WHOLE_DOCUMENT: true, ADD_TAGS: ['style', 'link'], ADD_ATTR: ['target'], FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form'], FORCE_BODY: false });
}

export default defineTool({
  id: 'browser-tools', name: 'Browser Tools', category: 'developer', icon: 'Globe',
  description: 'What this browser supports, User-Agent and Client Hints parsing, and HTML to PDF with a real browser engine.',
  keywords: ['browser', 'user agent', 'client hints', 'screen', 'pdf'],
  modes: [
    { id: 'browser-info', name: 'This browser',
      help: {
        summary: 'Reports what this browser and device are: browser and version, operating system, screen and window size, language, time zone and which web features are supported. Use it to check your own setup or to send exact details with a bug report.',
        steps: [
          'Open the tabs to read each group of details.',
          'In Features, choose a group or turn on "Only show what is missing" to see what this browser cannot do.',
          'Download the feature table as CSV to attach to a report.',
        ],
        notes: [
          'Browsers deliberately report less than they used to, so some values are frozen or rounded: macOS always shows as 10.15.7 in the User-Agent, and Windows 11 looks like Windows 10. The Client Hints tab gives the real versions on Chrome and Edge. Firefox and Safari do not provide Client Hints.',
          'A feature marked Yes means the browser offers it. It may still need permission or a secure (https) page to work.',
          'The values are a snapshot. Run again after resizing the window or moving it to another screen.',
        ],
      },
      description: 'Read from this device only. Nothing is sent anywhere.', keywords: ['what is my browser', 'screen resolution', 'feature detection', 'device info', 'viewport size'],
      options: [{ id: 'group', label: 'Feature group', kind: 'select', default: 'all', choices: [{ value: 'all', label: 'All' }, ...[...new Set(FEATURES.map((f) => f[0]))].map((v) => ({ value: v, label: v }))] },
        { id: 'missing', label: 'Only show what is missing', kind: 'toggle', help: 'Lists only the features this browser does not support.' }],
      run: async ({ opt }) => {
        const feats = FEATURES.filter((f) => opt.group === 'all' || f[0] === opt.group).map(([g, n, test]) => { let ok = false; try { ok = !!test(); } catch { /* treat as missing */ } return [g, n, ok ? 'Yes' : 'No']; }).filter((r) => !opt.missing || r[2] === 'No');
        const all = FEATURES.map((f) => { try { return !!f[2](); } catch { return false; } });
        const hints = await readClientHints();
        return { kind: 'multi', parts: [
          ...browserInfo().map((s) => ({ title: s.title, output: { kind: 'kv' as const, rows: s.rows } })),
          { title: 'Client Hints', output: { kind: 'kv' as const, rows: hints ? describeHints(hints) : NO_HINTS } },
          { title: `Features (${all.filter(Boolean).length}/${all.length})`, output: { kind: 'table', filename: 'browser-features.csv', columns: ['Group', 'Feature', 'Supported'], rows: feats } },
        ] };
      } },
    { id: 'user-agent', name: 'User-Agent parser',
      help: {
        summary: 'A User-Agent is the line of text a browser or program sends to every website to say what it is. This reads one and tells you the browser, operating system, device type and whether it is a bot. Use it to make sense of entries in server logs or analytics.',
        steps: [
          'Paste one User-Agent string, or several with one per line. A leading "User-Agent:" is ignored.',
          'One string gives a detail view. Several give a table, plus a detail tab for each of the first six.',
          'Leave the input empty to read this browser\'s own User-Agent.',
        ],
        notes: [
          'A User-Agent is whatever the sender chooses to send. It is easy to fake, so do not use it for security decisions.',
          'Modern browsers send reduced information: Chrome reports only its major version, Chrome on Android always says "Android 10; K", and Windows 11 cannot be told from Windows 10. The hints beside the rows say when this applies.',
          'Client Hints can only be read for this browser, not for pasted strings.',
        ],
      },
      keywords: ['ua parser', 'user agent string', 'detect browser', 'bot detection', 'client hints', 'sec-ch-ua', 'ua-parser-js'],
      description: 'Parsed with ua-parser-js: browser, engine, operating system, device and CPU, plus crawlers and command-line clients. For this browser it also reads User-Agent Client Hints, which carry the real versions that the string no longer does.',
      inputs: [{ id: 'src', kind: 'code', label: 'User-Agent strings (one per line)', placeholder: 'Paste a User-Agent string, or press Sample',
        sample: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1\nMozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0\nMozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }],
      options: [{ id: 'mine', label: "Use this browser's User-Agent", kind: 'toggle', help: 'Also used whenever the input is empty. Adds a Client Hints tab.' }],
      run: async (ctx) => {
        const own = !!ctx.opt.mine || !(ctx.input.src ?? '').trim();
        const src = own ? navigator.userAgent : text(ctx);
        const list = src.split('\n').map((l) => l.trim().replace(/^User-Agent:\s*/i, '')).filter(Boolean);
        const ver = (n: string, v: string) => `${n} ${v}`.trim();
        const one = (ua: string): KvRow[] => {
          const u = parseUserAgent(ua);
          return [
            { label: 'Browser', value: ver(u.browser, u.browserVersion), hint: u.reduced ? 'Chromium now reports only the major version here; the rest is zeros.' : undefined },
            { label: 'Engine', value: ver(u.engine, u.engineVersion) },
            { label: 'Operating system', value: ver(u.os, u.osVersion), hint: u.os === 'macOS' && u.osVersion.startsWith('10.15') ? 'Browsers freeze this at 10.15.7; the real version is usually newer' : u.os === 'Windows' && u.osVersion === '10 or 11' ? 'Windows 11 sends the same string as Windows 10' : u.os === 'Android' && u.reduced ? 'Chrome on Android always says "Android 10; K"' : undefined },
            { label: 'Device type', value: u.device },
            { label: 'Device', value: [u.vendor, u.model].filter(Boolean).join(' ') || 'Not stated' },
            { label: 'CPU', value: u.architecture || 'Not stated', hint: u.cpu && u.cpu !== u.architecture ? u.cpu : undefined },
            { label: 'Bot or tool', value: u.bot || 'No' }, { label: 'User agent', value: ua },
          ];
        };
        const hints = own ? await readClientHints() : null;
        const hintPart = own ? [{ title: 'Client Hints', output: { kind: 'kv' as const, rows: hints ? describeHints(hints) : NO_HINTS } }] : [];
        if (list.length === 1) return own ? { kind: 'multi', parts: [{ title: 'User-Agent string', output: { kind: 'kv', hero: true, rows: one(list[0]) } }, ...hintPart] } : { kind: 'kv', hero: true, rows: one(list[0]) };
        return { kind: 'multi', parts: [
          { title: 'Table', output: { kind: 'table', filename: 'user-agents.csv', columns: ['Browser', 'Version', 'Engine', 'Engine version', 'OS', 'OS version', 'Device', 'Vendor', 'Model', 'CPU', 'Bot', 'User agent'],
            rows: list.map((ua) => { const u = parseUserAgent(ua); return [u.browser, u.browserVersion, u.engine, u.engineVersion, u.os, u.osVersion, u.device, u.vendor, u.model, u.cpu, u.bot, ua]; }) } },
          ...list.slice(0, 6).map((ua, i) => ({ title: `#${i + 1}`, output: { kind: 'kv' as const, rows: one(ua) } })),
          ...hintPart,
        ] };
      } },
    { id: 'html-to-pdf', name: 'HTML to PDF', usesBackendWhenAvailable: true,
      help: {
        summary: 'Turns an HTML document into a PDF file. With the Devvy backend running, a real browser engine prints it, giving the same result as "Save as PDF" in Chrome. Without the backend, the page is drawn on this device and each PDF page is a picture.',
        steps: [
          'Paste the HTML or choose an HTML file.',
          'Set the page size, orientation and margins, or let the document\'s own @page CSS decide.',
          'If the HTML refers to images, fonts or stylesheets by relative paths, set Base URL to the address they should be loaded from.',
          'Press Run and download the PDF. The Details tab says which engine made it.',
        ],
        notes: [
          'When the backend is available, the HTML is sent to your Devvy backend to be printed. It goes nowhere else. Without the backend nothing leaves this device.',
          'On-device rendering produces images of the page: text cannot be selected or searched, links do not work, pages are cut at fixed heights (which can split a line of text), and the file is larger.',
          'Page numbers, header text, @page rules and scripts need the browser engine. The Details tab lists any that were not applied.',
          'On-device rendering removes scripts and refuses very long documents at high sharpness. Choose Draft or split the HTML.',
          'Images and fonts on other sites must be reachable from wherever the rendering happens, and on-device they must also allow cross-origin use, or they are left out.',
        ],
      },
      live: false,
      description: 'With the Devvy backend running, the page is printed by a real browser engine: selectable text, web fonts, CSS print rules and page breaks, like "Save as PDF" in Chrome. Without it, the HTML is drawn on this device and each page is an image, so text cannot be selected.',
      keywords: ['html pdf', 'web page to pdf', 'print html', 'save as pdf', 'page numbers'],
      inputs: [
        { id: 'src', kind: 'code', language: 'html', label: 'HTML', sample: HTML_SAMPLE },
        { id: 'file', kind: 'file', label: 'Or an HTML file', accept: '.html,.htm,.xhtml,text/html', hint: 'Used instead of the text above when chosen.' },
      ],
      options: [
        { id: 'page', label: 'Page size', kind: 'select', default: 'a4', choices: [{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'US Letter' }, { value: 'legal', label: 'US Legal' }, { value: 'tabloid', label: 'Tabloid' }, { value: 'a3', label: 'A3' }, { value: 'a5', label: 'A5' }], showIf: (o) => !o.cssPage },
        { id: 'landscape', label: 'Landscape', kind: 'toggle', showIf: (o) => !o.cssPage },
        { id: 'margin', label: 'Margins', kind: 'number', default: 15, min: 0, max: 50, unit: 'mm', showIf: (o) => !o.cssPage },
        { id: 'cssPage', label: "Use the document's own @page rules", kind: 'toggle', help: 'Page size and margins come from the CSS in the document. Browser engine only.' },
        { id: 'scripts', label: 'Run scripts', kind: 'toggle', help: 'Lets JavaScript in the document run before printing, for charts and pages that build themselves. Browser engine only; on-device rendering always removes scripts.' },
        { id: 'numbers', label: 'Page numbers', kind: 'select', default: 'none', help: 'Printed in the bottom margin, so margins must be at least 8 mm. Browser engine only.',
          choices: [{ value: 'none', label: 'None' }, { value: 'center', label: 'Bottom centre: 1 / 3' }, { value: 'right', label: 'Bottom right: 1 / 3' }, { value: 'words', label: 'Bottom centre: Page 1 of 3' }] },
        { id: 'header', label: 'Header text', kind: 'text', placeholder: 'Printed at the top of every page', help: 'Browser engine only.' },
        { id: 'base', label: 'Base URL', kind: 'text', placeholder: 'https://example.com/', help: 'Where relative links to images, fonts and stylesheets should be loaded from.' },
        { id: 'quality', label: 'Sharpness (on-device only)', kind: 'select', default: '2', help: 'Higher is crisper but makes a larger file and takes longer. Has no effect with the browser engine.', choices: [{ value: '1', label: 'Draft' }, { value: '2', label: 'Normal' }, { value: '3', label: 'High' }] },
        { id: 'filename', label: 'File name', kind: 'text', default: 'document.pdf' },
      ],
      run: async (ctx) => {
        const { opt } = ctx;
        const file = ctx.files.file?.[0];
        const raw = withBase(file ? await file.text() : text(ctx), String(opt.base ?? ''));
        const margin = Math.max(0, Math.min(50, Number(opt.margin) || 0));
        const name = String(opt.filename || (file ? file.name.replace(/\.x?html?$/i, '') : 'document')).replace(/\.pdf$/i, '') + '.pdf';
        const size = PAGES[opt.page] ? String(opt.page) : 'a4';

        let blob: Blob | null = null, engineError = '';
        try {
          blob = await htmlToPdf(ctx.api, `${raw}${marginBoxCss(opt.numbers, String(opt.header ?? ''))}`,
            { pageSize: ENGINE_SIZES[size], landscape: !!opt.landscape, marginMm: margin, javascript: !!opt.scripts, useCssPage: !!opt.cssPage }, ctx.signal);
        } catch (e) { if ((e as Error)?.name === 'AbortError') throw e; engineError = (e as Error).message; }
        if (blob) {
          return { kind: 'multi', parts: [
            { title: 'PDF', output: { kind: 'files', files: [{ blob, filename: name }] } },
            { title: 'Details', output: { kind: 'kv', rows: [
              { label: 'Engine', value: 'Browser engine', hint: 'Text can be selected and searched. Fonts, print CSS and page breaks are honoured.' },
              { label: 'Pages', value: String(await pdfPageCount(blob) || 'Unknown') },
              { label: 'Size', value: `${(blob.size / 1024).toFixed(1)} KB` },
              { label: 'Scripts', value: opt.scripts ? 'Allowed to run' : 'Not run' },
            ] } },
          ] };
        }

        // On-device fallback: draw the page to a canvas and place slices of it on PDF pages.
        const clean = await sanitizeHtml(raw);
        let [pw, ph] = PAGES[size];
        if (opt.landscape) [pw, ph] = [ph, pw];
        const cw = pw - 2 * margin, chh = ph - 2 * margin;
        if (cw <= 10 || chh <= 10) throw new Error('The margins leave no room on the page.');
        const pxPerMm = 96 / 25.4, widthPx = Math.round(cw * pxPerMm);
        const frame = document.createElement('iframe');
        frame.setAttribute('sandbox', 'allow-same-origin');
        frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${widthPx}px;height:10px;border:0;visibility:hidden`;
        document.body.appendChild(frame);
        try {
          await new Promise<void>((res) => { frame.onload = () => res(); frame.srcdoc = clean; setTimeout(res, 3000); });
          const doc = frame.contentDocument;
          if (!doc?.body) throw new Error('The HTML could not be rendered.');
          const fix = doc.createElement('style'); fix.textContent = 'html,body{margin:0!important;background:#fff}body{padding:0!important}'; doc.head.appendChild(fix);
          await Promise.all(Array.from(doc.images).map((im) => (im.complete ? null : new Promise((r) => { im.onload = im.onerror = r; setTimeout(r, 4000); }))));
          try { await (doc as any).fonts?.ready; } catch { /* ignore */ }
          const height = Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight, 1);
          frame.style.height = `${height}px`;
          const scale = Number(opt.quality) || 2;
          if (widthPx * scale * height * scale > 200_000_000) throw new Error('The document is too long to render at this sharpness. Choose Draft, or split the HTML.');
          const html2canvas = (await import('html2canvas')).default;
          const canvas = await html2canvas(doc.documentElement, { scale, backgroundColor: '#ffffff', useCORS: true, logging: false, width: widthPx, height, windowWidth: widthPx, windowHeight: height });
          const { jsPDF } = await import('jspdf');
          const pdf = new jsPDF({ unit: 'mm', format: [pw, ph], orientation: pw > ph ? 'landscape' : 'portrait', compress: true });
          const pagePx = Math.floor(chh * pxPerMm * scale);
          const slices = pageSlices(canvas.height, pagePx);
          slices.forEach((s, i) => {
            if (i) pdf.addPage([pw, ph], pw > ph ? 'landscape' : 'portrait');
            const part = document.createElement('canvas'); part.width = canvas.width; part.height = Math.max(1, Math.round(s.h));
            const g = part.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, part.width, part.height); g.drawImage(canvas, 0, -s.y);
            pdf.addImage(part.toDataURL('image/jpeg', 0.92), 'JPEG', margin, margin, cw, (part.height / canvas.width) * cw, undefined, 'FAST');
          });
          const printDoc = `${clean}<style>@page{size:${pw}mm ${ph}mm;margin:${margin}mm}</style>`;
          const ignored = [opt.scripts && 'scripts', opt.cssPage && '@page rules', opt.numbers !== 'none' && opt.numbers && 'page numbers', opt.header && 'header text'].filter(Boolean);
          return { kind: 'multi', parts: [
            { title: `PDF (${slices.length} page${slices.length === 1 ? '' : 's'})`, output: { kind: 'files', files: [{ blob: pdf.output('blob'), filename: name }] } },
            { title: 'Details', output: { kind: 'kv', rows: [
              { label: 'Engine', value: 'On-device rendering', hint: 'Each page is an image, so text cannot be selected or searched, and pages are cut at fixed heights.' },
              { label: 'Why', value: engineError ? `The browser engine failed: ${engineError}` : 'The Devvy backend or its browser engine is not available.', hint: 'Start the backend and run again for a PDF with real text.' },
              ...(ignored.length ? [{ label: 'Not applied', value: ignored.join(', '), hint: 'These need the browser engine.' }] : []),
              { label: 'Pages', value: String(slices.length) },
            ] } },
            { title: 'Cleaned HTML', output: { kind: 'html', html: clean, source: printDoc, filename: name.replace(/\.pdf$/, '.html') } },
          ] };
        } finally { frame.remove(); }
      } },
  ],
});
