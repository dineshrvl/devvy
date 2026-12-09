/**
 * "My team" and "My industry" (devvy.myTeam, devvy.myIndustry; studio/src/core/audiences.ts): a pinned
 * "For <team>" section at the top of the Tools view with the team's starter set, the same as the app's
 * left pane. The app in the Studio tab and in tool tabs keeps the same two values and stays in step
 * through the host bridge (studio/src/platform/hostTeam.ts):
 * - A page sends its values when it starts (`initial`). If the settings were ever set (even cleared
 *   on purpose), they win and go back in the answer; otherwise the page's values win and are saved
 *   as the settings, so a team picked in the app before this existed reaches the sidebar.
 * - A page sends every change made in it: it is saved as the settings.
 * - A settings change goes to every page as a `myTeam` message.
 *
 * Kept free of the `vscode` module so it can be tested on its own.
 */
import type { AudienceInfo, EntryInfo } from './core';

export interface MyTeam { team: string | null; industry: string | null }
/** The most the pinned section lists (studio/src/core/audiences.ts PINNED_MAX). */
export const PINNED_MAX = 12;

const isId = (v: unknown): v is string => typeof v === 'string' && /^[a-z][a-z-]{0,40}$/.test(v);
/** A team or industry id, or null. Checked against the core's list when there is one. */
export function cleanAudience(v: unknown, kind: 'team' | 'industry', audiences?: AudienceInfo[]): string | null {
  if (!isId(v)) return null;
  if (audiences?.length) return audiences.some((a) => a.kind === kind && a.id === v) ? v : null;
  return v;
}
export function cleanMyTeam(v: { team?: unknown; industry?: unknown } | undefined, audiences?: AudienceInfo[]): MyTeam {
  return { team: cleanAudience(v?.team, 'team', audiences), industry: cleanAudience(v?.industry, 'industry', audiences) };
}
export const sameTeam = (a: MyTeam, b: MyTeam) => a.team === b.team && a.industry === b.industry;

/**
 * Which values to keep when a page sends its own. `setting` is what the settings hold, `explicit`
 * whether either was ever set by the user (VS Code's inspect().globalValue).
 */
export function resolveMyTeam(setting: MyTeam, explicit: boolean, incoming: MyTeam, initial: boolean): MyTeam {
  if (!initial) return incoming;
  if (explicit) return setting;
  return incoming.team || incoming.industry ? incoming : setting;
}

/**
 * The pinned rows: the team's starter set, then its industry's tools it does not have yet, up to
 * PINNED_MAX, each a slug the tree can show (an older core without starter sets pins nothing).
 */
export function pinnedSlugs(my: MyTeam, audiences: AudienceInfo[] | undefined, shown: (slug: string) => boolean): string[] {
  const find = (id: string | null, kind: 'team' | 'industry') => (id ? audiences?.find((a) => a.kind === kind && a.id === id) : undefined);
  const out: string[] = [];
  for (const id of [...(find(my.team, 'team')?.starter ?? []), ...(find(my.industry, 'industry')?.starter ?? [])]) {
    if (out.length >= PINNED_MAX) break;
    if (!out.includes(id) && shown(id)) out.push(id);
  }
  return out;
}

/** "For Marketing & Content" (and the industry, as the row's description). Empty when neither is set. */
export function pinnedTitle(my: MyTeam, audiences: AudienceInfo[] | undefined): { label: string; description?: string; icon?: string } {
  const name = (id: string | null) => (id ? audiences?.find((a) => a.id === id)?.name ?? id : undefined);
  const t = name(my.team), i = name(my.industry);
  if (t) return { label: `For ${t}`, description: i, icon: my.team! };
  if (i) return { label: `For ${i}`, icon: my.industry! };
  return { label: '' };
}

/** The entry a pinned slug opens: the screen or mode itself. */
export const pinnedEntry = (all: EntryInfo[], slug: string) => all.find((e) => e.slug === slug);
