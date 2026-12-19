// The public addresses the extension's own code uses, by purpose. They are the app's
// (studio/src/platform/publicServers.ts): one module decides them for both, and the line is chosen
// when the extension is built (scripts/build.mjs defines __DEVVY_LINE__).
//
// - `oss`, the published extension: this repository on GitHub and nothing else. An address that
//   is '' has no open-source counterpart: no link is shown and no request is made.
// - `commercial`: a company edition's extension (VITE_EDITION), and the unit tests' default.
//
// No other file in extension/src may name a Devvy server (studio/src/platform/publicServers.test.ts).
export {
  LINE, NEW_ISSUE_URL, OSS, PAGES_URL, REPO_URL, SERVERS, toolRequestIssueUrl, type Line, type PublicServers,
} from '../../studio/src/platform/publicServers';
