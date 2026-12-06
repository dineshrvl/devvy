/** Desktop notifications for the clocks, with a tab-title flash as the fallback when they are not allowed. */

export type NotifyState = 'granted' | 'denied' | 'default' | 'unsupported';
export function notifyState(): NotifyState {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission as NotifyState;
}
/** Ask for permission. Must be called from a click. Resolves to the resulting state and never throws. */
export async function askNotify(): Promise<NotifyState> {
  if (typeof Notification === 'undefined') return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission as NotifyState;
  try { return (await Notification.requestPermission()) as NotifyState; } catch { return notifyState(); }
}
/** Plain words for why notifications are not on, or '' when they are. */
export function notifyHelp(state: NotifyState): string {
  if (state === 'denied') return 'Notifications are blocked for this app. Allow them in the browser or system settings, then switch this on again. Until then the tab title flashes and the sound plays.';
  if (state === 'unsupported') return 'This device does not offer notifications here. The tab title flashes and the sound plays instead.';
  return '';
}

let stopFlash: (() => void) | null = null;
/** Alternate the tab title with a message until the tab is looked at again (or for one minute). */
export function flashTitle(message: string): void {
  if (typeof document === 'undefined') return;
  stopFlash?.();
  const original = document.title;
  let on = false, n = 0;
  const id = setInterval(() => { on = !on; document.title = on ? message : original; if (++n > 120) stop(); }, 1000);
  const onSeen = () => { if (!document.hidden) stop(); };
  function stop() { clearInterval(id); document.title = original; document.removeEventListener('visibilitychange', onSeen); window.removeEventListener('focus', onSeen); stopFlash = null; }
  stopFlash = stop;
  document.title = message; on = true;
  document.addEventListener('visibilitychange', onSeen);
  window.addEventListener('focus', onSeen);
  if (!document.hidden && document.hasFocus()) setTimeout(() => { if (stopFlash === stop) stop(); }, 4000);
}

/**
 * Tell the user something finished. Shows a system notification when allowed and wanted; always flashes the
 * title when the tab is not in view. Returns true when a system notification was shown.
 */
export function announce(title: string, body: string, wantNotification: boolean, tag = 'devvy-clocks'): boolean {
  let shown = false;
  if (wantNotification && notifyState() === 'granted') {
    try {
      const n = new Notification(title, { body, tag });
      n.onclick = () => { try { window.focus(); } catch { /* not allowed */ } n.close(); };
      shown = true;
    } catch { /* some platforms only allow notifications from a service worker */ }
  }
  if (typeof document !== 'undefined' && (document.hidden || !document.hasFocus())) flashTitle(`${title}`);
  return shown;
}

/**
 * Wake the page at a given moment even when its tab is in the background, where ordinary timers are slowed
 * to once a second or once a minute. A worker's timer is not slowed the same way. Falls back to a plain timeout.
 * Returns a cancel function.
 */
export function wakeAt(when: number, fn: () => void): () => void {
  const delay = Math.max(0, when - Date.now());
  let done = false;
  const fire = () => { if (!done) { done = true; cleanup(); fn(); } };
  const fallback = setTimeout(fire, delay + 30);
  let worker: Worker | null = null, url = '';
  try {
    url = URL.createObjectURL(new Blob(['onmessage = (e) => setTimeout(() => postMessage(0), e.data);'], { type: 'text/javascript' }));
    worker = new Worker(url);
    worker.onmessage = fire;
    worker.onerror = () => { /* blocked by policy: the fallback timeout still runs */ };
    worker.postMessage(delay);
  } catch { worker = null; }
  function cleanup() { clearTimeout(fallback); try { worker?.terminate(); } catch { /* already gone */ } if (url) { try { URL.revokeObjectURL(url); } catch { /* ignore */ } } }
  return () => { done = true; cleanup(); };
}
