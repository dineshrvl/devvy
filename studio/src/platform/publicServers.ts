/**
 * Every public address Devvy links to or calls, by purpose, in one place.
 *
 * Devvy is built in two lines from the same code:
 *
 * - `commercial` (the default): the desktop app, the website and the web app. It uses the Devvy
 *   website, web app and licence server.
 * - `oss`: the open-source VS Code extensions. It uses this repository on GitHub (Releases for the
 *   engine, Pages for tool packs and schemas, Issues for requests) and nothing else. An address that
 *   has no open-source counterpart is the empty string, which means: no link is shown and no request
 *   is made.
 *
 * The line is chosen when the app is built (VITE_LINE=oss; scripts/line.mjs defines __DEVVY_LINE__),
 * so the other line's addresses are not in the built files at all (extension/scripts/oss-check.mjs
 * checks that). No other file in studio/src or extension/src may name a Devvy server:
 * publicServers.test.ts fails if one does.
 *
 * Used by the extension's own code too (extension/src/publicServers.ts), so this file imports nothing.
 */
declare const __DEVVY_LINE__: string | undefined;

export type Line = 'commercial' | 'oss';

/** One line's addresses. '' = not part of this line: show no link and make no request. */
export interface PublicServers {
  line: Line;
  /** The line's home page, without a trailing slash: what "Share Devvy" links to. */
  home: string;
  /** How the home page is named in a sentence. */
  homeName: string;
  /** The Devvy website. */
  site: string;
  /** The web app: result links (…/open#d=…) open there. */
  webApp: string;
  /** How the web app is named in a sentence. */
  webAppName: string;
  /** A tool's own page, when the line has one for each tool: `${toolPages}/<id>/`. */
  toolPages: string;
  /** A team's page: `${teamPages}/<id>/`. */
  teamPages: string;
  /** The licence server's form and licence routes (request a tool, email updates, contact). */
  licenceApi: string;
  /** How the server the forms go to is named in a sentence. */
  formsName: string;
  /** Shareable mock APIs: the server that runs them, and how it is named in a sentence. */
  mockApi: string;
  mockApiName: string;
  /** The opt-in usage counter. */
  usage: string;
  /** The signed public tool packs. */
  packsIndex: string;
  /** The signed public marketplace list. */
  marketplaceIndex: string;
  /** The desktop app's release feed. */
  releasesFeed: string;
  /** The engine's release list (platform, address, sha256, size) the extension downloads from. */
  engineManifest: string;
  /** "Get the desktop app". */
  download: string;
  downloadPage: string;
  /** Ways to contribute. */
  contribute: string;
  /** The Enterprise contact page. */
  enterprise: string;
  /** Where a tool request goes when it is not sent from a form: a page that takes it prefilled. */
  requestPage: string;
  /** Support by email. */
  supportEmail: string;
  /** The published JSON Schemas of the tool and plugin file formats: `${schemas}/devvy-tool-v1.json`. */
  schemas: string;
  /** Hosts of this line a share link may open (platform/share.ts). */
  shareHosts: readonly string[];
  /** Hosts of this line the app's pages call directly from a VS Code webview (extension/src/html.ts). */
  directHosts: readonly string[];
}

/** This repository on GitHub, and its Pages site: the open-source line's home. */
export const REPO_URL = 'https://github.com/dineshrvl/devvy';
export const PAGES_URL = 'https://dineshrvl.github.io/devvy';
/** A new GitHub issue (bug reports in both lines; tool requests in the open-source line). */
export const NEW_ISSUE_URL = `${REPO_URL}/issues/new`;

/** Overrides a commercial build may set (staging, a private deployment): VITE_SITE_URL, VITE_LICENSE_API_URL, VITE_MOCK_API_URL. */
export interface BuildOverrides { site?: string; licenceApi?: string; mockApi?: string }

const trim = (s: string) => s.replace(/\/+$/, '');

function commercial(o: BuildOverrides): PublicServers {
  const fixedSite = 'https://thedevvy.com';
  const site = trim(o.site ?? fixedSite);
  const api = 'https://api.thedevvy.com';
  return {
    line: 'commercial',
    home: fixedSite, homeName: 'thedevvy.com',
    site,
    webApp: 'https://app.thedevvy.com', webAppName: 'app.thedevvy.com',
    toolPages: `${fixedSite}/tools`, teamPages: `${fixedSite}/teams`,
    licenceApi: `${trim(o.licenceApi ?? api)}/api/licensing`, formsName: 'thedevvy.com',
    mockApi: trim(o.mockApi ?? api), mockApiName: 'api.thedevvy.com',
    usage: 'https://app.thedevvy.com/api/usage',
    packsIndex: `${site}/packs/index.json`,
    marketplaceIndex: `${site}/marketplace/index.json`,
    releasesFeed: `${site}/releases/latest.json`,
    engineManifest: `${fixedSite}/releases/engine.json`,
    download: `${site}/#download`, downloadPage: `${fixedSite}/download/`,
    contribute: `${site}/contribute/`,
    enterprise: `${site}/enterprise/`,
    requestPage: `${site}/`,
    supportEmail: 'admin@thedevvy.com',
    schemas: `${fixedSite}/schemas`,
    shareHosts: ['thedevvy.com', 'app.thedevvy.com'],
    directHosts: [api, fixedSite],
  };
}

function oss(): PublicServers {
  return {
    line: 'oss',
    home: PAGES_URL, homeName: 'GitHub',
    site: '',
    webApp: '', webAppName: '',
    toolPages: '', teamPages: '',
    licenceApi: '', formsName: 'GitHub',
    mockApi: '', mockApiName: '',
    usage: '',
    packsIndex: `${PAGES_URL}/packs/index.json`,
    marketplaceIndex: '',
    releasesFeed: '',
    engineManifest: `${REPO_URL}/releases/latest/download/engine.json`,
    download: '', downloadPage: '',
    contribute: `${REPO_URL}/blob/main/CONTRIBUTING.md`,
    enterprise: '',
    requestPage: NEW_ISSUE_URL,
    supportEmail: '',
    schemas: `${PAGES_URL}/schemas`,
    shareHosts: ['dineshrvl.github.io'],
    directHosts: [PAGES_URL.replace(/^(https:\/\/[^/]+).*$/, '$1')],
  };
}

/** The line this build is. Tests may set `globalThis.__DEVVY_LINE__` before the module is loaded. */
export const LINE: Line = typeof __DEVVY_LINE__ !== 'undefined' && __DEVVY_LINE__ === 'oss' ? 'oss' : 'commercial';
/** True in the open-source line. */
export const OSS: boolean = LINE === 'oss';

/** The line's addresses, with a commercial build's overrides. */
export const publicServers = (overrides: BuildOverrides = {}): PublicServers =>
  (typeof __DEVVY_LINE__ !== 'undefined' && __DEVVY_LINE__ === 'oss' ? oss() : commercial(overrides));

/** The line's addresses as built: what code outside the app's own pages uses (the extension, tests). */
export const SERVERS: PublicServers = publicServers();

/** A prefilled GitHub issue asking for a tool: the open-source line's "Request a tool". Nothing is sent until the person submits it on GitHub. */
export function toolRequestIssueUrl(tool: string, detail = '', from = ''): string {
  const body = [
    '**The tool you would like**', '', tool.trim(), '',
    '**What it should take and give**', '', detail.trim().slice(0, 1500), '',
    ...(from ? ['---', from] : []),
  ].join('\n');
  const q = new URLSearchParams({ template: 'tool_request.md', labels: 'tool request', title: `Tool request: ${tool.trim().slice(0, 120)}`, body });
  return `${NEW_ISSUE_URL}?${q.toString()}`;
}
