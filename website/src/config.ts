/**
 * Everything the owner is expected to change before launch lives in this file.
 * Search for PLACEHOLDER to find each value that still needs a real one.
 */

const env = (import.meta.env ?? {}) as Record<string, string | undefined>;
const trim = (u: string) => u.replace(/\/+$/, '');

/** PLACEHOLDER: the licence server (backend/licensing): email updates, the contact form and tool requests. */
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
  id: 'free' | 'enterprise';
  name: string;
  /** Shown large. PLACEHOLDER values contain a dash ('$—') and render as "set at launch". */
  price: string;
  cadence: string;
  blurb: string;
  /** Who this is for, and what the licence is. Shown in the comparison. */
  audience: string;
  licence: string;
  /** Short highlights on the card; the full detail is in COMPARISON. */
  features: string[];
  cta: { label: string; href: string };
  highlight?: boolean;
}

/** "Talk to us": the existing Enterprise contact page. */
export const ENTERPRISE_CONTACT = '/enterprise/#talk';

/** The one line that sums up "Request a tool", used across the site. */
export const REQUEST_PITCH = "Need a tool we don't have? Ask, and we build it free.";

/**
 * Pricing, as approved in docs/plans.md: Devvy is always free. Enterprise is the only paid offering,
 * with no public price: "Talk to us".
 */
export const PRICING = {
  currency: 'USD',
  plans: [
    {
      id: 'free', name: 'Free', price: '$0', cadence: 'Always free',
      blurb: 'Everything, for everyone: every tool, automation, the tool builder and the MCP server. No sign-up.',
      audience: 'Everyone: individuals, freelancers, students, open-source projects and teams. Use at work is fine.',
      licence: 'GNU AGPL v3, open source. Commercial use included.',
      features: [
        'Every tool, unlimited, the heavy ones included',
        'SheetVue, PDF Studio, API client, Workflows',
        'Batch and automation: whole folders, watch folders, schedules',
        'Tool builder: your own scripts, HTTP service tools and web apps',
        'MCP server: Claude and other AI assistants run your tools',
        'Split view, pinned tabs and tab sets, sync across your devices',
        'Tool access by role, with an admin lock',
        'New tools for everyone as soon as they ship',
        'Request a tool: we build it free',
        'Desktop app, VS Code, JetBrains and web app; no sign-up',
      ],
      cta: { label: 'Open the app', href: SITE.appUrl },
      highlight: true,
    },
    {
      id: 'enterprise', name: 'Enterprise', price: 'Custom', cadence: 'Talk to us for a quote',
      blurb: 'Devvy as your company’s tool platform, with AI features and custom tools built for your organisation.',
      audience: 'Companies that need AI features, central control, SSO, private custom tools for their teams, or Devvy under their own brand.',
      licence: 'Commercial licence for your whole organisation. No AGPL obligations; white-labelling allowed.',
      features: [
        'Everything in Free',
        'AI tool authoring',
        'AI steps in workflows',
        'Custom tool development for your company',
        'Private tool distribution to your people',
        'Team workspaces',
        'SSO and SCIM',
        'Audit log, roles and signed policies',
        'White-label: your name, logo and domain',
        'Priority support',
      ],
      cta: { label: 'Talk to us', href: ENTERPRISE_CONTACT },
    },
  ] as Plan[],
};

type Cell = boolean | string;
/** The full comparison, row for row from docs/plans.md. Values: [Free, Enterprise]. */
export const COMPARISON: { group: string; rows: { label: string; v: [Cell, Cell] }[] }[] = [
  {
    group: 'Licence', rows: [
      { label: 'Who it is for', v: ['Everyone, including at work', 'Companies that need AI features, central control or custom tools'] },
      { label: 'Licence', v: ['GNU AGPL v3 (open source)', 'Commercial licence for your organisation'] },
      { label: 'Commercial use', v: [true, true] },
      { label: 'Change the code and run it for others (for example inside your company)', v: ['Yes, if you publish your changes (AGPL)', 'Yes, changes can stay private'] },
      { label: 'White-labelling: your name, logo and colours, your domain, your installers', v: [false, true] },
    ],
  },
  {
    group: 'Toolkit (unlimited, always free)', rows: [
      { label: 'Every browser tool: text, JSON, data, code, PDF and images', v: [true, true] },
      { label: 'Heavy tools on your own machine: video and audio, OCR, Office to PDF, background removal, PDF compression', v: [true, true] },
      { label: 'SheetVue, API client, gRPC, DevOps, data compare and every other screen', v: [true, true] },
      { label: 'Office and Google Sheets linked to local files (desktop)', v: [true, true] },
      { label: 'Works offline: tools run on your computer and your files and data never leave it (desktop app and VS Code)', v: [true, true] },
      { label: 'Anonymous daily usage counts (the only optional network use, besides update checks)', v: ['Off unless you turn them on', 'Off unless you turn them on'] },
      { label: 'New tools in the app as soon as they ship, no reinstall', v: [true, true] },
      { label: 'Tabs, favourites, recent, command palette', v: [true, true] },
      { label: 'Collections, variables, Workflows', v: [true, true] },
      { label: 'Tool builder: your own scripts, HTTP service tools and web apps', v: [true, true] },
      { label: 'Tool access by role, with an admin lock', v: [true, 'Plus signed company policies'] },
      { label: 'MCP server: the AI in your editor runs Devvy’s tools', v: [true, 'Plus a shared server with policies'] },
    ],
  },
  {
    group: 'Automation and comfort', rows: [
      { label: 'Batch and automation: whole folders, watch folders, schedules', v: [true, true] },
      { label: 'Sync across your devices through your own Drive, OneDrive or Dropbox', v: [true, 'Also via the company server'] },
      { label: 'Split view, pinned tabs, saved tab sets', v: [true, true] },
    ],
  },
  {
    group: 'AI', rows: [
      { label: 'AI tool authoring: describe a tool and AI builds it', v: [false, true] },
      { label: 'AI steps in workflows, with your own AI key or a local model', v: [false, true] },
    ],
  },
  {
    group: 'Share, publish and mobile (coming soon)', rows: [
      { label: 'Share links: the data travels inside the link, nothing is stored (coming soon)', v: [true, true] },
      { label: 'End-to-end encrypted links: encrypted on your device, we store only data we cannot read, deleted when the link expires (coming soon)', v: [true, 'Or your own share server'] },
      { label: 'Build docs sites, mock API sites, dashboards and forms, saved as a folder or zip (coming soon)', v: [true, true] },
      { label: 'Publish to your own GitHub Pages, Netlify, Vercel, Cloudflare Pages, S3 or server (coming soon)', v: [true, true] },
      { label: 'Phone: the web app installs on any phone; iPhone and Android apps (coming soon)', v: [true, true] },
      { label: 'Devvy Cloud, separate and opt-in: always-on mock APIs, forms, team spaces, region choice, SSO (coming soon)', v: [false, true] },
      { label: 'Admin controls: who may share and publish, and where (coming soon)', v: ['On this device', true] },
    ],
  },
  {
    group: 'Requests', rows: [
      { label: 'Request a tool: we build it free', v: ['One queue, public roadmap and votes', 'Also custom tools built for you'] },
      { label: 'Custom tools shipped privately to your company only', v: [false, true] },
    ],
  },
  {
    group: 'Company', rows: [
      { label: 'Team workspaces: shared collections, variables, workflows', v: [false, true] },
      { label: 'Org tool library: publish to everyone, versions, staged rollout', v: [false, true] },
      { label: 'Governance: approvals, duplicate detection, approved libraries, owners, expiry', v: [false, true] },
      { label: 'SSO, SCIM, roles, audit log, policies', v: [false, true] },
      { label: 'Managed desktop installs, central processing, self-hosting', v: [false, true] },
    ],
  },
  {
    group: 'Support', rows: [
      { label: 'Support', v: ['Community (GitHub, Discord)', 'Priority support, contracted SLA'] },
    ],
  },
];

/** What a sponsor gets: a thank-you that unlocks no features, because nothing is locked. */
export const COFFEE_PERKS = [
  'A Supporter badge: on the Supporters wall, in the app’s About page and next to your name on GitHub issues',
  'A mention in the release notes',
  'Our thanks: sponsors are why Devvy is free',
];

/** PLACEHOLDER: supporter names for the Supporters wall. Empty shows "Be the first". */
export const SUPPORTERS: string[] = [];

export const isPlaceholderPrice = (p: string) => p.includes('—');
