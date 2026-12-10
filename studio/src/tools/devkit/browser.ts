import { defineTool, type KvRow } from '~/core/types';
import UAParser from 'ua-parser-js';
import { text } from '~/tools/_shared/files';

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

export default defineTool({
  id: 'browser-tools', name: 'User-Agent Parser', category: 'developer', icon: 'Globe',
  description: 'Read User-Agent strings and this browser\'s Client Hints: browser, engine, operating system, device, CPU and crawlers.',
  keywords: ['browser', 'user agent', 'client hints', 'ua parser', 'bot', 'crawler', 'device detection'],
  modes: [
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
  ],
});
