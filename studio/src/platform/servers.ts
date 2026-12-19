/**
 * The public addresses this build of the app uses: the line's (platform/publicServers.ts), with the
 * overrides a commercial build may set for staging or a private deployment (VITE_SITE_URL,
 * VITE_LICENSE_API_URL, VITE_MOCK_API_URL). The open-source line ignores them.
 */
import { publicServers } from './publicServers';

const env = (import.meta.env ?? {}) as Record<string, string | undefined>;

export const SERVERS = publicServers({ site: env.VITE_SITE_URL, licenceApi: env.VITE_LICENSE_API_URL, mockApi: env.VITE_MOCK_API_URL });
export { LINE, OSS, NEW_ISSUE_URL, PAGES_URL, REPO_URL, toolRequestIssueUrl } from './publicServers';
