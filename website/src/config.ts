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
  /** Razorpay's Payment Button (the Sponsor section of /contribute/). */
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

/**
 * The VS Code extensions: the open-source edition of Devvy, each with its own Marketplace and Open VSX
 * page and its source folder in the repository. Every VS Code / Open VSX link on the site points here.
 */
export const OPEN_SOURCE_EXTENSIONS = [
  {
    id: 'Devvy.devvy',
    name: 'Devvy Studio for VS Code',
    short: 'Devvy Studio',
    body: 'The API client and the tools in your editor: run them on your selection, and open spreadsheets, PDFs, Word and PowerPoint files in Devvy’s viewers.',
    marketplace: DOWNLOADS.extension.marketplace,
    openVsx: DOWNLOADS.extension.openVsx,
    source: `${SITE.github}/tree/main/extension`,
  },
  {
    id: 'Devvy.devvy-net-perf',
    name: 'Dmeter: load testing for APIs',
    short: 'Dmeter',
    body: 'JMeter-style load tests on k6 for HTTP, gRPC, SOAP, WebSocket and Temporal, run across your own machines over SSH.',
    marketplace: 'https://marketplace.visualstudio.com/items?itemName=Devvy.devvy-net-perf',
    openVsx: 'https://open-vsx.org/extension/Devvy/devvy-net-perf',
    source: `${SITE.github}/tree/main/extension-net-perf`,
  },
];
/** The licence the extensions are published under, as shown next to their links. */
export const EXTENSION_LICENSE = 'Open source (AGPL-3.0)';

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

/** "Talk to us": the existing Enterprise contact page. */
export const ENTERPRISE_CONTACT = '/enterprise/#talk';

/** The one line that sums up "Request a tool", used across the site. */
export const REQUEST_PITCH = "Need a tool we don't have? Ask, and we build it free.";

/** What is free, for everyone (docs/plans.md): everything. Shown on the home page. */
export const FREE_FEATURES = [
  'Every tool, unlimited, the heavy ones included',
  'SheetVue, PDF Studio, API client, Workflows',
  'Batch and automation: whole folders, watch folders, schedules',
  'Tool builder: your own scripts, HTTP service tools and web apps',
  'MCP server: Claude and other AI assistants run your tools',
  'Split view, pinned tabs and tab sets, sync across your devices',
  'Request a tool: we build it free',
  'Desktop app, VS Code, JetBrains and web app; no sign-up',
];

/** Enterprise, on request: the only paid offering, with no public price. */
export const ENTERPRISE_FEATURES = [
  'AI tool authoring',
  'AI steps in workflows',
  'Custom tools built for your company',
  'Private tool distribution to your people',
  'Team workspaces',
  'SSO, SCIM and audit log',
  'White-label: your name, logo and domain',
  'Priority support',
];

/** Ways to contribute (the /contribute/ page). */
const GH = SITE.github;
export const CONTRIBUTE = {
  issues: `${GH}/issues`,
  newIssue: `${GH}/issues/new/choose`,
  goodFirstIssues: `${GH}/issues?q=${encodeURIComponent('is:issue is:open label:"good first issue"')}`,
  contributing: `${GH}/blob/main/CONTRIBUTING.md`,
  process: `${GH}/blob/main/docs/contributing-process.md`,
  toolGuide: `${GH}/blob/main/studio/TOOL_GUIDE.md`,
  customTools: `${GH}/blob/main/docs/guide/custom-tools.md`,
  onboardTool: `${GH}/blob/main/docs/guide/onboard-a-tool.md`,
  toolPacks: `${GH}/blob/main/docs/tool-packs.md`,
  guides: `${GH}/tree/main/docs/guide`,
  toolDocs: `${GH}/tree/main/docs/tools`,
  ideas: `${GH}/discussions/categories/ideas`,
  rate: `${DOWNLOADS.extension.marketplace}&ssr=false#review-details`,
  shareX: `https://x.com/intent/post?text=${encodeURIComponent('Devvy Studio: hundreds of free, open-source tools for every team, in the browser, on the desktop and in VS Code.')}&url=${encodeURIComponent(SITE.url + '/')}`,
  shareLinkedIn: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(SITE.url + '/')}`,
};

/** What a sponsor gets: a thank-you that unlocks no features, because nothing is locked. */
export const COFFEE_PERKS = [
  'A Supporter badge: on the Supporters wall, in the app’s About page and next to your name on GitHub issues',
  'A mention in the release notes',
  'Our thanks: sponsors are why Devvy is free',
];

/** PLACEHOLDER: supporter names for the Supporters wall. Empty shows "Be the first". */
export const SUPPORTERS: string[] = [];

