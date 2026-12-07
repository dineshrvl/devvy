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
    { os: 'mac-arm', label: 'macOS (Apple Silicon)', detail: 'M1 and later (.dmg)', href: RELEASES, size: '' },
    { os: 'mac-intel', label: 'macOS (Intel)', detail: 'Intel Macs (.dmg)', href: RELEASES, size: '' },
    { os: 'linux-deb', label: 'Linux (Debian/Ubuntu)', detail: '64-bit package (.deb)', href: `${LATEST}/Devvy-Studio_amd64.deb`, size: '' },
  ],
  extension: {
    vsix: `${LATEST}/devvy.vsix`,
    /** PLACEHOLDER: Marketplace listing once published (publisher.extension id). */
    marketplace: 'https://marketplace.visualstudio.com/items?itemName=devvy.devvy',
    /** PLACEHOLDER: Open VSX listing once published. */
    openVsx: 'https://open-vsx.org/extension/devvy/devvy',
  },
};

/** PLACEHOLDER: support pages. Buy me a coffee is a thank-you and unlocks no features. */
export const SPONSOR = {
  /** PLACEHOLDER: the Buy me a coffee page name is not decided yet. */
  buyMeACoffee: 'https://buymeacoffee.com/devvy',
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
  id: 'free' | 'enterprise';
  name: string;
  price: string;
  cadence: string;
  blurb: string;
  /** Who this licence is for, and what the licence is. Shown on the card and in the comparison. */
  audience: string;
  licence: string;
  features: string[];
  cta: { label: string; href: string };
  highlight?: boolean;
}

/**
 * Plans, as decided in docs/plans.md: everything for individuals is free ("built and offered with
 * love"); companies that need Enterprise-grade features or custom tools talk to us. Support is
 * through Buy me a coffee.
 */
export const PRICING = {
  currency: 'USD',
  plans: [
    {
      id: 'free', name: 'Free', price: '$0', cadence: 'forever, every tool',
      blurb: 'Every tool and every feature, for everyone. Built and offered with love.',
      audience: 'Anyone: individuals, freelancers, students, open-source projects and teams. Use at work is fine.',
      licence: 'GNU AGPL v3, open source. Commercial use included.',
      features: [
        'Every tool: text, JSON, data, code, PDF, images, media, OCR, Office',
        'Heavy tools on your own machine: video and audio, OCR, Office to PDF, background removal, PDF compression',
        'SheetVue, API client, gRPC, DevOps, data compare and every other screen',
        'Office and Google Sheets linked to local files (desktop)',
        'New tools as soon as they ship, no reinstall',
        'Tabs, favourites, recent, command palette',
        'Collections, variables, Workflows and the tool builder',
        'Batch and watch folders, AI tool authoring with your own key, device sync, split view (coming soon)',
        'Desktop app, VS Code extension and web app',
      ],
      cta: { label: 'Open the app', href: SITE.appUrl },
      highlight: true,
    },
    {
      id: 'enterprise', name: 'Enterprise', price: 'Custom', cadence: 'yearly quote by company size, no per-seat fees',
      blurb: 'Devvy as your company’s tool platform, with custom tools built for your organisation.',
      audience: 'Companies that need central control, SSO, private custom tools, or Devvy under their own brand.',
      licence: 'Commercial licence for your whole organisation. No per-seat licences: one yearly price for your company size band, so adding people costs nothing extra. No AGPL obligations; white-labelling allowed.',
      features: ['Everything in Free', 'Custom tools built for your workflows and shipped privately to your company', 'White-labelling: your name, logo and colours, your domain, your installers', 'Team workspaces: shared collections, variables, workflows', 'Org tool library with governance and review', 'MCP server for Claude and other assistants, with policies', 'SSO, SCIM, roles, audit log, policies', 'Managed desktop installs, self-hosting, contracted support with SLA'],
      cta: { label: 'Talk to us', href: enterpriseMailto('Devvy Studio Enterprise quote') },
    },
  ] as Plan[],
};

type Cell = boolean | string;
/** The full comparison. Values: [Free, Enterprise]. */
export const COMPARISON: { group: string; rows: { label: string; v: [Cell, Cell] }[] }[] = [
  {
    group: 'Licence', rows: [
      { label: 'Who it is for', v: ['Anyone, including at work', 'Companies and teams'] },
      { label: 'Licence', v: ['GNU AGPL v3 (open source)', 'Commercial licence for your organisation, priced by company size, not per seat'] },
      { label: 'Commercial use', v: [true, true] },
      { label: 'Change the code and run it for others (for example inside your company)', v: ['Yes, if you publish your changes (AGPL)', 'Yes, changes can stay private'] },
      { label: 'White-labelling: your name, logo and colours, your domain, your installers', v: [false, true] },
    ],
  },
  {
    group: 'Toolkit', rows: [
      { label: 'Every tool: browser tools, plus heavy tools on your own machine (media, OCR, Office to PDF, background removal, PDF compression)', v: [true, true] },
      { label: 'SheetVue, API client, gRPC, DevOps, data compare and every other screen', v: [true, true] },
      { label: 'Office and Google Sheets linked to local files (desktop)', v: [true, true] },
      { label: 'Tabs, favourites, recent, command palette', v: [true, true] },
      { label: 'Collections, variables, Workflows, tool builder', v: [true, true] },
      { label: 'New tools as soon as they ship, no reinstall', v: [true, true] },
      { label: 'Batch and watch folders, AI tool authoring, device sync, split view (coming soon)', v: [true, true] },
    ],
  },
  {
    group: 'Requests', rows: [
      { label: 'Request a tool', v: ['Public roadmap, votes; a coffee moves one request to the front', 'Custom tools built for you'] },
      { label: 'Custom tools shipped privately to your company only', v: [false, true] },
    ],
  },
  {
    group: 'Company', rows: [
      { label: 'MCP server for Claude and other assistants, with policies', v: [false, true] },
      { label: 'Team workspaces: shared collections, variables, workflows', v: [false, true] },
      { label: 'Org tool library: publish to everyone, versions, staged rollout', v: [false, true] },
      { label: 'Governance: approvals, duplicate detection, approved libraries, owners, expiry', v: [false, true] },
      { label: 'SSO, SCIM, roles, audit log, policies', v: [false, true] },
      { label: 'Managed desktop installs, central processing, self-hosting', v: [false, true] },
    ],
  },
  {
    group: 'Support', rows: [
      { label: 'Support', v: ['Community (GitHub); coffee supporters get a priority reply', 'Contracted, SLA'] },
    ],
  },
];

/** What a Buy me a coffee supporter gets: a one-time thank-you. Everything is already free, so a
 * coffee buys recognition and one prioritised request or bug report per coffee. */
export const COFFEE_PERKS = [
  'A Supporter badge: on the Supporters wall, in the app’s About page and next to your name on GitHub issues',
  'Each coffee moves one tool request or bug report to the front of the queue',
  'A priority reply on that request',
  'A mention in the release notes',
]

/** PLACEHOLDER: supporter names for the Supporters wall. Empty shows "Be the first". */
export const SUPPORTERS: string[] = [];

