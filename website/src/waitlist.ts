/**
 * "Get Devvy for your team": every form marked data-waitlist="<where>" posts to the licence server's
 * contact form with topic "teams-waitlist" (backend/licensing/contact.py), only when it is submitted.
 * Like updates.ts: plain DOM, no React, nothing outside itself (it is copied into static pages with
 * toString()). The React pages call installWaitlist() (main.tsx).
 */
export function installWaitlist(api: string): void {
  if ((window as unknown as { __devvyWaitlist?: boolean }).__devvyWaitlist) return;
  (window as unknown as { __devvyWaitlist?: boolean }).__devvyWaitlist = true;
  const opened = Date.now();
  document.addEventListener('submit', async (e) => {
    const form = e.target;
    if (!(form instanceof HTMLFormElement) || form.dataset.waitlist === undefined) return;
    e.preventDefault();
    const val = (n: string) => ((form.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement | null)?.value || '').trim();
    const note = form.querySelector<HTMLElement>('[data-waitlist-note]');
    const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    const say = (text: string, ok: boolean) => { if (note) { note.textContent = text; note.style.color = ok ? '' : '#f87171'; } };
    if (button) button.disabled = true;
    try {
      const r = await fetch(api, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: form.dataset.topic || 'teams-waitlist', email: val('email'), company: val('company'), size: val('size'), team: val('team'), industry: val('industry'),
          platform: val('platform'), message: val('message'),
          source: 'website', website: val('website'), elapsed_ms: Date.now() - opened,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(typeof d.detail === 'string' ? d.detail : 'Please check the fields and try again.');
      form.querySelectorAll('input, select, button, label').forEach((x) => { (x as HTMLElement).style.display = 'none'; });
      say(form.dataset.topic === 'mobile-pilot' ? "You're on the pilot list. We'll email you when the first iPhone and Android builds are ready to try." : "You're on the list. We'll email you about Devvy for your team.", true);
      (window as unknown as { devvyTrack?: (n: string, p?: Record<string, string>) => void }).devvyTrack?.('waitlist', { source: form.dataset.waitlist || '' });
    } catch (err) {
      say(err instanceof Error && err.message !== 'Failed to fetch' ? err.message : 'That did not go through. Please try again later.', false);
      if (button) button.disabled = false;
    }
  });
}

export const waitlistScript = (api: string) => `<script>(${installWaitlist.toString()})(${JSON.stringify(api)});</script>`;
