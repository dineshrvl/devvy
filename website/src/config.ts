/**
 * Everything the owner is expected to change before launch lives in this file.
 * Search for PLACEHOLDER to find each value that still needs a real one.
 */

const env = (import.meta.env ?? {}) as Record<string, string | undefined>;
const trim = (u: string) => u.replace(/\/+$/, '');

export const SITE = {
  name: 'Devvy Studio',
  /** PLACEHOLDER: the apex domain the site is served from (VITE_SITE_URL at build time overrides it). */
  url: trim(env.VITE_SITE_URL || 'https://thedevvy.com'),
  /** PLACEHOLDER: the hosted app (the studio build with VITE_HOSTED=1) on the app. subdomain (VITE_APP_URL overrides it). */
  appUrl: trim(env.VITE_APP_URL || 'https://app.thedevvy.com'),
  github: 'https://github.com/dineshrvl/devvy',
  /** PLACEHOLDER: support / sales address. */
  email: 'hello@thedevvy.com',
};

const RELEASES = 'https://github.com/dineshrvl/devvy/releases/latest';

/**
 * Download links. PLACEHOLDER: every file link points at the latest GitHub release page until
 * the release assets exist. Replace each with the direct asset URL, for example
 * https://github.com/dineshrvl/devvy/releases/latest/download/Devvy-Studio_x64-setup.exe
 */
export const DOWNLOADS = {
  releasesPage: RELEASES,
  version: 'v2.0.0', // PLACEHOLDER: current release
  desktop: [
    { os: 'windows', label: 'Windows', detail: '64-bit installer (.exe)', href: RELEASES, size: '' },
    { os: 'mac-arm', label: 'macOS (Apple Silicon)', detail: 'M1 and later (.dmg)', href: RELEASES, size: '' },
    { os: 'mac-intel', label: 'macOS (Intel)', detail: 'Intel Macs (.dmg)', href: RELEASES, size: '' },
    { os: 'linux-appimage', label: 'Linux (AppImage)', detail: 'Any distribution (.AppImage)', href: RELEASES, size: '' },
    { os: 'linux-deb', label: 'Linux (Debian/Ubuntu)', detail: '64-bit package (.deb)', href: RELEASES, size: '' },
  ],
  extension: {
    vsix: RELEASES, // PLACEHOLDER: direct .vsix asset URL
    /** PLACEHOLDER: Marketplace listing once published (publisher.extension id). */
    marketplace: 'https://marketplace.visualstudio.com/items?itemName=devvy.devvy',
    /** PLACEHOLDER: Open VSX listing once published. */
    openVsx: 'https://open-vsx.org/extension/devvy/devvy',
  },
};

/** PLACEHOLDER: sponsorship pages. */
export const SPONSOR = {
  githubSponsors: 'https://github.com/sponsors/dineshrvl',
  openCollective: 'https://opencollective.com/devvy',
};

export const LICENSING = {
  agpl: `${SITE.github}/blob/main/LICENSE`,
  commercial: `${SITE.github}/blob/main/LICENSE-COMMERCIAL.md`,
  overview: `${SITE.github}/blob/main/LICENSING.md`,
  notices: `${SITE.github}/blob/main/THIRD_PARTY_NOTICES.md`,
  cla: `${SITE.github}/blob/main/CLA.md`,
};

export interface Plan {
  id: string;
  name: string;
  /** Shown large. PLACEHOLDER values are marked with a dash until the owner sets them. */
  price: string;
  cadence: string;
  blurb: string;
  features: string[];
  cta: { label: string; href: string };
  highlight?: boolean;
  note?: string;
}

/**
 * Pricing. PLACEHOLDER: the Pro and Team prices, the renewal price, the free account allowance
 * and the checkout links are not decided yet. Prices shown as '$—' render as "set at launch".
 */
export const PRICING = {
  currency: 'USD',
  /** PLACEHOLDER: backend tool runs included with a free account each month. */
  freeAccountMonthlyRuns: 100,
  plans: [
    {
      id: 'free', name: 'Free', price: '$0', cadence: 'forever, no signup',
      blurb: 'Every tool that runs in your browser, as much as you like.',
      features: ['825+ in-browser tools, unlimited', 'Nothing uploaded: files stay on your device', 'Tabs, search, variables, saved state', 'Works offline once loaded'],
      cta: { label: 'Open the app', href: SITE.appUrl },
    },
    {
      id: 'account', name: 'Free account', price: '$0', cadence: 'sign in with email or Google',
      blurb: 'Adds the tools that need a server, with a monthly allowance.',
      features: ['Everything in Free', 'Server tools: OCR, video frames, PDF signing, cloud files', 'Monthly allowance of server runs', 'Saved workflows and cloud sync'],
      cta: { label: 'Create a free account', href: `${SITE.appUrl}/?signup=1` },
    },
    {
      id: 'pro', name: 'Pro licence', price: '$—', cadence: 'one-time payment',
      blurb: 'Every tool, on your own machine, with no allowance and no account.',
      features: ['Every Pro feature unlocked in the desktop app and editor extension', 'All tools offline, including the heavy ones', 'No account and no monthly allowance', '1 year of updates and support included', 'Keep the version you bought, forever'],
      cta: { label: 'Buy Pro', href: '#download' }, // PLACEHOLDER: checkout link
      highlight: true,
      note: 'Renewal: $— / year, optional', // PLACEHOLDER: renewal price
    },
    {
      id: 'team', name: 'Team & Business', price: '$—', cadence: 'per seat, volume pricing',
      blurb: 'Pro for a whole team, with a commercial licence.',
      features: ['Everything in Pro, per seat', 'Commercial licence (no AGPL obligations)', 'Central licence management', 'Priority support and invoicing'],
      cta: { label: 'Talk to us', href: `mailto:${SITE.email}?subject=Devvy%20Studio%20for%20teams` },
    },
  ] as Plan[],
};

export const isPlaceholderPrice = (p: string) => p.includes('—');
