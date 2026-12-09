/**
 * Everything the owner is expected to change before launch lives in this file.
 * Search for PLACEHOLDER to find each value that still needs a real one.
 */

const env = (import.meta.env ?? {}) as Record<string, string | undefined>;
const trim = (u: string) => u.replace(/\/+$/, '');

/** PLACEHOLDER: the licence server (backend/licensing): email updates, the contact form and checkout. */
const API = 'https://api.thedevvy.com/api/licensing';

export const SITE = {
  name: 'Devvy Studio',
  /** PLACEHOLDER: the apex domain the site is served from (VITE_SITE_URL at build time overrides it). */
  url: trim(env.VITE_SITE_URL || 'https://thedevvy.com'),
  /** PLACEHOLDER: the hosted app (the studio build with VITE_HOSTED=1) on the app. subdomain (VITE_APP_URL overrides it). */
  appUrl: trim(env.VITE_APP_URL || 'https://app.thedevvy.com'),
  github: 'https://github.com/dineshrvl/devvy',
  /** The community Discord: questions, ideas, help from other users. */
  discord: 'https://discord.gg/N4AWwxfkE',
  /** PLACEHOLDER: support / sales address. */
  email: 'admin@thedevvy.com',
  /** Free email updates about new tools (backend/licensing/updates.py). */
  updatesApi: `${API}/updates/subscribe`,
  /** The contact form (backend/licensing/contact.py). */
  contactApi: `${API}/contact`,
  /** "Request a tool" (backend/licensing/tool_requests.py). */
  requestsApi: `${API}/requests`,
};

/** Third-party scripts the site loads, by host. */
export const THIRD_PARTY = {
  /** Razorpay's Payment Button (Pricing and Sponsor). */
  razorpayButton: 'https://checkout.razorpay.com/v1/payment-button.js',
};

const RELEASES = 'https://github.com/dineshrvl/devvy/releases/latest';
/** Files of the newest release, by stable name (deploy/build/desktop.sh names them). */
const LATEST = `${RELEASES}/download`;

/**
 * Download links. PLACEHOLDER: every file link points at the latest GitHub release page until
 * the release assets exist. Replace each with the direct asset URL, for example
 * https://github.com/dineshrvl/devvy/releases/latest/download/Devvy-Studio_x64-setup.exe
 */
export const DOWNLOADS = {
  releasesPage: RELEASES,
  version: 'v2.0.0', // PLACEHOLDER: current release
  desktop: [
    { os: 'windows', label: 'Windows', detail: '64-bit installer (.exe), Windows 10 and 11', href: `${LATEST}/Devvy-Studio_x64-setup.exe`, size: '' },
    { os: 'linux-deb', label: 'Linux (Debian/Ubuntu)', detail: '64-bit package (.deb)', href: `${LATEST}/Devvy-Studio_amd64.deb`, size: '' },
    // No macOS build yet: listed so Mac visitors know, never as a download.
    { os: 'mac-arm', label: 'macOS', detail: 'Coming soon. On a Mac, use the web app or the VS Code extension meanwhile.', href: '', size: '', soon: true },
  ] as { os: string; label: string; detail: string; href: string; size: string; soon?: boolean }[],
  extension: {
    vsix: `${LATEST}/devvy.vsix`,
    /** Whether the extension is live on the VS Code Marketplace; until then the site offers the .vsix. */
    listed: true,
    /** Whether it is live on Open VSX too (Cursor, Windsurf, VSCodium); until then those get the .vsix. */
    openVsxListed: true,
    /** PLACEHOLDER: Marketplace listing once published (publisher.extension id). */
    marketplace: 'https://marketplace.visualstudio.com/items?itemName=Devvy.devvy',
    /** PLACEHOLDER: Open VSX listing once published. */
    openVsx: 'https://open-vsx.org/extension/Devvy/devvy',
  },
};

/** Sponsor Devvy: a Razorpay Payment Button (docs/payments.md). Its id is also RZP_COFFEE_PAGE_ID on the licence server. */
export const SPONSOR = {
  razorpayButtonId: 'pl_U90bGan0lYkxY0',
  githubSponsors: 'https://github.com/sponsors/dineshrvl',
};

/** PLACEHOLDER: Enterprise contact. Set bookingUrl to a calendar link to offer "Book a call". */
export const ENTERPRISE = {
  email: SITE.email,
  bookingUrl: '',
};

/** PLACEHOLDER: where "Request a tool" submissions go (a prefilled email), and the public roadmap. */
export const REQUESTS = {
  email: SITE.email,
  roadmap: `${SITE.github}/discussions/categories/ideas`,
};

export const enterpriseMailto = (subject = 'Devvy Studio Enterprise') =>
  `mailto:${ENTERPRISE.email}?subject=${encodeURIComponent(subject)}`;

export const LICENSING = {
  agpl: `${SITE.github}/blob/main/LICENSE`,
  commercial: `${SITE.github}/blob/main/LICENSE-COMMERCIAL.md`,
  overview: `${SITE.github}/blob/main/LICENSING.md`,
  notices: `${SITE.github}/blob/main/THIRD_PARTY_NOTICES.md`,
  cla: `${SITE.github}/blob/main/CLA.md`,
};

export interface Plan {
  id: 'free' | 'pro' | 'enterprise';
  name: string;
  /** Shown large. PLACEHOLDER values contain a dash ('$—') and render as "set at launch". */
  price: string;
  cadence: string;
  blurb: string;
  /** Who this licence is for, and what the licence is. Shown on the card and in the comparison. */
  audience: string;
  licence: string;
  /** Short highlights on the card; the full detail is in COMPARISON. */
  features: string[];
  cta: { label: string; href: string };
  highlight?: boolean;
  /** Pro only: the one-time option shown in the monthly / one-time toggle. `was` is shown struck
   * through, `offer` as a badge (the early-bird price). */
  oneTime?: { href: string; label: string; price: string; was?: string; offer?: string; cadence: string; detail: string };
}

/** Checkout (docs/payments.md). The licence server issues the key after Razorpay confirms payment. */
export const CHECKOUT = {
  /** Pro monthly: the licence server creates a Razorpay subscription and redirects to it.
   * Set to 'https://api.thedevvy.com/api/licensing/subscribe' once license.env is filled in. */
  proMonthly: `${API}/subscribe`,
  /** The Razorpay Payment Page URL for the Founder licence (only used if there is no button id). */
  founder: '',
  /** The Razorpay Payment Button for Pro purchases (the one-time Founder licence). Its id is RZP_FOUNDER_PAGE_ID on the licence server. */
  founderButtonId: 'pl_U90ut6fXpF80Ra',
};
/** Until a checkout link is set, its button asks to be told when Pro is on sale. */
export const checkoutOr = (href: string, what: string) =>
  href || `mailto:${SITE.email}?subject=${encodeURIComponent(`Tell me when ${what} is available`)}`;

/**
 * Pricing: Free, Pro and Enterprise, as approved in docs/plans.md. One-time Pro: $299, early-bird
 * $99 for a limited time. PLACEHOLDER: the checkout links. Prices shown as '$—' render as "set at launch".
 */
export const PRICING = {
  currency: 'USD',
  plans: [
    {
      id: 'free', name: 'Free', price: '$0', cadence: 'unlimited, free for life',
      blurb: 'Every tool, unlimited use, no account. Built and offered with love.',
      audience: 'Everyone: individuals, freelancers, students, open-source projects and teams. Use at work is fine.',
      licence: 'GNU AGPL v3, open source. Commercial use included.',
      features: ['Every tool, unlimited, the heavy ones included', 'SheetVue, PDF Studio, API client, Workflows', 'Desktop app, VS Code extension and web app', 'New tools free for everyone, no reinstall', 'Share links and small encrypted links (coming soon)', 'No account; commercial use included'],
      cta: { label: 'Open the app', href: SITE.appUrl },
    },
    {
      id: 'pro', name: 'Pro', price: '$5', cadence: 'per month',
      blurb: 'For power users who want new tools first, support first, and automation, and want to back Devvy.',
      audience: 'Power users: developers, freelancers and analysts who process whole folders, run things on a schedule or work across machines. You or your employer can buy it, one licence per person.',
      licence: 'Pro licence for one named person, on up to 3 of their devices. Commercial use included.',
      features: ['Everything in Free', 'Early access to new tools, weeks before Free', 'Prioritised support and tool requests', 'AI steps in workflows, with your own AI key or a local model', 'Batch, watch folders and schedules (coming soon)', 'Tool builder: your own scripts, HTTP service tools and web apps', 'Tool access by role, with an admin lock', 'Sync, AI tool authoring, split view (coming soon)', 'Publish to your own GitHub, Netlify, Vercel, Cloudflare, S3 or server; larger, longer encrypted links (coming soon)', 'iPhone and Android apps (coming soon)', 'Supporter badge in the app'],
      cta: { label: CHECKOUT.proMonthly ? 'Get Pro' : 'Get notified', href: checkoutOr(CHECKOUT.proMonthly, 'Devvy Pro') },
      highlight: true,
      oneTime: { href: checkoutOr(CHECKOUT.founder, 'the Devvy Founder licence'), label: CHECKOUT.founder ? 'Get the Founder licence' : 'Get notified', price: '$99', was: '$299', offer: 'Founder licence, early bird', cadence: 'one-time payment', detail: 'Pay once and back Devvy early: every Pro feature that ships in your year of updates, and the version you have keeps working forever.' },
    },
    {
      id: 'enterprise', name: 'Enterprise', price: 'Custom', cadence: 'yearly quote by company size, no per-seat fees',
      blurb: 'Devvy as your company’s tool platform, with custom tools built for your organisation.',
      audience: 'Companies that need central control, SSO, private custom tools for their teams, or Devvy under their own brand.',
      licence: 'Commercial licence for your whole organisation. No per-seat licences: one yearly price for your company size band, so adding people costs nothing extra. No AGPL obligations; white-labelling allowed.',
      features: ['Everything in Pro', 'Custom tools shipped privately to your company', 'Tool access policies signed with your company key, that users cannot change', 'White-labelling, team workspaces, org tool library', 'SSO, SCIM, audit log, MCP server with policies', 'Self-hosting, managed installs, support with SLA', 'Devvy Cloud, opt-in: hosted mock APIs, forms and team spaces (coming soon)'],
      cta: { label: 'Talk to us', href: '/contact/?topic=enterprise' },
    },
  ] as Plan[],
};

type Cell = boolean | string;
/** The full comparison, row for row from docs/plans.md. Values: [Free, Pro, Enterprise]. */
export const COMPARISON: { group: string; rows: { label: string; v: [Cell, Cell, Cell] }[] }[] = [
  {
    group: 'Licence', rows: [
      { label: 'Who it is for', v: ['Everyone, including at work', 'Power users who automate and use several devices; one person, bought by you or your employer', 'Companies that need central control or custom tools'] },
      { label: 'Licence', v: ['GNU AGPL v3 (open source)', 'Pro licence, one named person, up to 3 devices', 'Commercial licence for your organisation, priced by company size, not per seat'] },
      { label: 'Commercial use', v: [true, true, true] },
      { label: 'Change the code and run it for others (for example inside your company)', v: ['Yes, if you publish your changes (AGPL)', 'Yes, if you publish your changes (AGPL)', 'Yes, changes can stay private'] },
      { label: 'White-labelling: your name, logo and colours, your domain, your installers', v: [false, false, true] },
    ],
  },
  {
    group: 'Toolkit (unlimited in every plan)', rows: [
      { label: 'Every browser tool: text, JSON, data, code, PDF and images', v: [true, true, true] },
      { label: 'Heavy tools on your own machine: video and audio, OCR, Office to PDF, background removal, PDF compression', v: [true, true, true] },
      { label: 'SheetVue, API client, gRPC, DevOps, data compare and every other screen', v: [true, true, true] },
      { label: 'Office and Google Sheets linked to local files (desktop)', v: [true, true, true] },
      { label: 'Works offline: tools run on your computer and your files and data never leave it (desktop app and VS Code)', v: [true, true, true] },
      { label: 'Anonymous daily usage counts (the only optional network use, besides update checks)', v: ['Off unless you turn them on', 'Off unless you turn them on', 'Off unless you turn them on'] },
      { label: 'New tools in the app, no reinstall', v: ['A few weeks after Pro', 'Early access', 'Early access'] },
      { label: 'Tabs, favourites, recent, command palette', v: [true, true, true] },
      { label: 'Collections, variables, Workflows', v: [true, true, true] },
      { label: 'Tool builder: your own scripts, HTTP service tools and web apps (tools you made keep working on Free)', v: [false, true, true] },
      { label: 'Tool access by role, with an admin lock', v: [false, true, 'Signed company policies'] },
      { label: 'AI steps in workflows, with your own AI key or a local model', v: [false, true, true] },
    ],
  },
  {
    group: 'Automation and comfort', rows: [
      { label: 'Batch and automation: whole folders, watch folders, schedules (coming soon)', v: [false, true, true] },
      { label: 'AI tool authoring with your own AI key (coming soon)', v: [false, true, 'With review'] },
      { label: 'Sync across your devices through your own Drive, OneDrive or Dropbox (coming soon)', v: [false, true, 'Via the company server'] },
      { label: 'Split view, pinned tabs, saved tab sets (coming soon)', v: [false, true, true] },
      { label: 'Early builds, vote on the roadmap', v: [false, true, true] },
    ],
  },
  {
    group: 'Share, publish and mobile (coming soon)', rows: [
      { label: 'Share links: the data travels inside the link, nothing is stored (coming soon)', v: [true, true, true] },
      { label: 'End-to-end encrypted links: encrypted on your device, we store only data we cannot read, deleted when the link expires (coming soon)', v: ['Small files, up to 7 days', 'Larger files, up to 30 days', 'Larger files, or your own share server'] },
      { label: 'Build docs sites, mock API sites, dashboards and forms, saved as a folder or zip (coming soon)', v: [true, true, true] },
      { label: 'Publish to your own GitHub Pages, Netlify, Vercel, Cloudflare Pages, S3 or server, with one-click republish and a Publish workflow step (coming soon)', v: [false, true, true] },
      { label: 'iPhone and Android apps (coming soon; the web app opens in a phone’s browser today)', v: [false, true, true] },
      { label: 'Devvy Cloud, separate and opt-in: always-on mock APIs, forms that collect responses, scheduled workflows, team spaces, region choice, SSO (coming soon)', v: [false, false, true] },
      { label: 'Admin controls: who may share and publish, and where (coming soon)', v: [false, 'On this device', true] },
    ],
  },
  {
    group: 'Requests', rows: [
      { label: 'Request a tool', v: ['Public roadmap, votes; sponsors move one request to the front', 'Prioritised, custom tools included', 'Custom tools built for you'] },
      { label: 'Custom tools shipped privately to your company only', v: [false, false, true] },
    ],
  },
  {
    group: 'Company', rows: [
      { label: 'The AI in your editor can use Devvy’s tools (MCP, on your computer)', v: [true, true, true] },
      { label: 'Shared MCP server for your company, with policies', v: [false, false, true] },
      { label: 'Team workspaces: shared collections, variables, workflows', v: [false, false, true] },
      { label: 'Org tool library: publish to everyone, versions, staged rollout', v: [false, false, true] },
      { label: 'Governance: approvals, duplicate detection, approved libraries, owners, expiry', v: [false, false, true] },
      { label: 'SSO, SCIM, roles, audit log, policies', v: [false, false, true] },
      { label: 'Managed desktop installs, central processing, self-hosting', v: [false, false, true] },
    ],
  },
  {
    group: 'Support', rows: [
      { label: 'Support', v: ['Community (GitHub); sponsors get a priority reply', 'Prioritised, by email', 'Contracted, SLA'] },
    ],
  },
];

/** What a sponsor gets: a one-time thank-you that unlocks no features. Priority is per sponsorship
 * (one request or bug each); ongoing priority for everything stays a Pro benefit. */
export const COFFEE_PERKS = [
  'A Supporter badge: on the Supporters wall, in the app’s About page and next to your name on GitHub issues',
  'One tool request or bug report moved to the front of the queue',
  'A priority reply on that request',
  'A mention in the release notes',
]

/** PLACEHOLDER: supporter names for the Supporters wall. Empty shows "Be the first". */
export const SUPPORTERS: string[] = [];

export const isPlaceholderPrice = (p: string) => p.includes('—');
