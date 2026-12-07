/**
 * "New tools by email": every form marked data-updates="<where>" posts the address to the licence
 * server, which emails a confirmation link (backend/licensing/updates.py). Free, no account, no card.
 * One implementation for every page, like try.ts: the React pages call installUpdates() (main.tsx)
 * and the static tool pages get it as an inline script. Plain DOM, no React, no dependencies: it
 * must not refer to anything outside itself, because it is copied into pages with toString().
 */
export function installUpdates(api: string): void {
  if ((window as unknown as { __devvyUpdates?: boolean }).__devvyUpdates) return;
  (window as unknown as { __devvyUpdates?: boolean }).__devvyUpdates = true;
  const opened = Date.now();
  document.addEventListener('submit', async (e) => {
    const form = e.target;
    if (!(form instanceof HTMLFormElement) || form.dataset.updates === undefined) return;
    e.preventDefault();
    const email = (form.elements.namedItem('email') as HTMLInputElement | null)?.value.trim() || '';
    const trap = (form.elements.namedItem('website') as HTMLInputElement | null)?.value || '';
    const note = form.querySelector<HTMLElement>('[data-updates-note]');
    const button = form.querySelector<HTMLButtonElement>('button');
    const say = (text: string, ok: boolean) => {
      if (note) { note.textContent = text; note.style.color = ok ? '' : '#f87171'; }
    };
    if (button) button.disabled = true;
    try {
      const r = await fetch(api, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, source: form.dataset.updates || '', website: trap, elapsed_ms: Date.now() - opened }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(typeof d.detail === 'string' ? d.detail : 'Please check the address and try again.');
      form.querySelectorAll('input, button').forEach((x) => { (x as HTMLElement).style.display = 'none'; });
      say(d.confirm_by_email === false
        ? 'Thanks! We will email you a link to confirm.'
        : 'Thanks! Check your inbox and click the link to confirm.', true);
      (window as unknown as { devvyTrack?: (n: string, p?: Record<string, string>) => void }).devvyTrack?.('updates', { source: form.dataset.updates || '' });
    } catch (err) {
      say(err instanceof Error && err.message !== 'Failed to fetch' ? err.message : 'That did not go through. Please try again later.', false);
      if (button) button.disabled = false;
    }
  });
}

export const updatesScript = (api: string) => `<script>(${installUpdates.toString()})(${JSON.stringify(api)});</script>`;
