/**
 * The sectors Devvy serves (sectors.json, from studio/src/core/sectors.ts by scripts/tools.mjs) and where
 * each has its page. A sector has exactly one page, /sectors/<id>/: the team or industry of the same id
 * (studio/src/core/audiences.ts) has no page of its own, its old address redirects (SECTOR_REDIRECTS).
 * Teams and industries without a sector keep theirs. Small and free of page code: the home page uses it too.
 */
import data from './sectors.json';

export interface Sector { id: string; name: string; description: string; icon: string; kind: 'team' | 'industry' }
/** The site's own line where the app's would promise more than the free tools and plugins do today. */
const LINES: Record<string, string> = {
  healthcare: 'Patient paperwork, scanned records and interface messages, kept on your own computer.',
  education: 'Certificates, grades, worksheets and class material.',
};
export const SECTORS = (data as unknown as { sectors: Sector[] }).sectors.map((s) => ({ ...s, description: LINES[s.id] ?? s.description }));
export const SECTORS_PATH = '/sectors/';
export const sectorPath = (s: Pick<Sector, 'id'>) => `/sectors/${s.id}/`;
export const sectorOf = (a: { kind: string; id: string }) => SECTORS.find((s) => s.kind === a.kind && s.id === a.id);

/** A team's or industry's own address, whether or not a sector page has taken it over. */
const ownPath = (a: { kind: string; id: string }) => `/${a.kind === 'team' ? 'teams' : 'industries'}/${a.id}/`;
/** Where a team or industry is shown: its sector page if it has one, else /teams/<id>/ or /industries/<id>/. */
export const audiencePath = (a: { kind: string; id: string }) => { const s = sectorOf(a); return s ? sectorPath(s) : ownPath(a); };

/** The old addresses of the pages the sector pages replaced (deploy/staging/Caddyfile has the same). */
export const SECTOR_REDIRECTS: { from: string; to: string }[] = [
  { from: '/industries/', to: SECTORS_PATH },
  ...SECTORS.map((s) => ({ from: ownPath(s), to: sectorPath(s) })),
];
