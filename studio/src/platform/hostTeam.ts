/**
 * Inside VS Code: "My team" and "My industry" are also the editor's devvy.myTeam and devvy.myIndustry
 * settings, which pin the same section in the sidebar's Tools view (extension/src/myTeam.ts). The two
 * stay in step both ways:
 * - At start the page sends its values (`initial`). The extension answers with the values to keep:
 *   its settings when they were ever set, else the page's (which it then saves as the settings).
 * - A change made here is sent; the extension saves it as the settings.
 * - A settings change (the setting, Devvy: Choose My Team…, another tab) arrives as a `myTeam` message.
 */
import { cleanIndustry, cleanTeam } from '~/core/audiences';
import { sharedApplying, useStore } from '~/state/store';

export interface TeamTransport { request<T>(method: string, params: Record<string, unknown>): Promise<T> }
export interface TeamValues { team: string | null; industry: string | null }

let sent = '';
const key = (v: TeamValues) => `${v.team ?? ''}|${v.industry ?? ''}`;

/** Take the extension's values (its answer at start, or a settings change). Never sent back. */
export function applyTeam(v: { team?: unknown; industry?: unknown } | null | undefined): void {
  if (!v || typeof v !== 'object') return;
  const next = { myTeam: cleanTeam(v.team), myIndustry: cleanIndustry(v.industry) };
  sent = key({ team: next.myTeam, industry: next.myIndustry });
  const s = useStore.getState();
  if (s.myTeam === next.myTeam && s.myIndustry === next.myIndustry) return;
  // A team set from the editor also answers the first-run card.
  useStore.setState({ ...next, ...(next.myTeam ? { teamAsked: true } : {}) });
}

let started = false;
export function startTeamSync(t: TeamTransport): void {
  if (started) return;
  started = true;
  const now = (): TeamValues => { const s = useStore.getState(); return { team: s.myTeam, industry: s.myIndustry }; };
  const mine = now();
  sent = key(mine);
  void t.request<TeamValues>('myTeam', { ...mine, initial: true }).then(applyTeam, () => undefined);
  useStore.subscribe((s, prev) => {
    if (s.myTeam === prev.myTeam && s.myIndustry === prev.myIndustry) return;
    // Taken from another tab's saved state: that tab already told the extension.
    if (sharedApplying.depth > 0) return;
    const v = now();
    if (key(v) === sent) return;
    sent = key(v);
    void t.request('myTeam', { ...v }).catch(() => undefined);
  });
}

/** Tests: start again. */
export function resetTeamSyncForTests(): void { started = false; sent = ''; }
