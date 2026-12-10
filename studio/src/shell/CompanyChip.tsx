/**
 * The status bar's "where tools run" chip for the company server (platform/companyServer.ts), and the
 * first-sign-in question about keeping this device's data there. Nothing shows without a company server.
 */
import { useEffect } from 'react';
import { Icon } from '~/components/ui';
import { askConfirm } from '~/components/ask';
import { useStore } from '~/state/store';
import { answerUpload, companyUrl, onCompanyWeb, useCompany } from '~/platform/companyServer';

export function CompanyChip() {
  const { status, user, where, askUpload } = useCompany();
  useEffect(() => {
    if (!askUpload) return;
    void askConfirm({
      title: 'Keep your data on the company server?',
      body: 'Your favourites, recent tools, collections and settings on this device are sent to your account on the company server, and kept in step on every device you sign in on. Cancel keeps them on this device only; you can change this in Settings › Where tools run.',
      confirmLabel: 'Keep my data there',
    }).then((ok) => answerUpload(ok));
  }, [askUpload]);
  if (status === 'off' || !companyUrl()) return null;
  const company = onCompanyWeb() || where === 'company';
  const host = (() => { try { return new URL(companyUrl()).host; } catch { return companyUrl(); } })();
  const who = status === 'signed-in' && user ? (user.email || user.name) : status === 'offline' ? 'not reachable' : status === 'checking' ? 'checking' : 'not signed in';
  return (
    <button type="button" data-testid="company-chip" onClick={() => useStore.getState().set({ settingsOpen: true })}
      title={`Tools run ${company ? `on the company server (${host})` : 'on this computer'}. Company server: ${who}.`}
      className={`flex shrink-0 items-center gap-1 rounded px-1 hover:bg-hover hover:text-fg ${status === 'signed-in' ? '' : 'text-warn'}`}>
      <Icon name={company ? 'Building2' : 'Laptop'} size={11} />
      {company ? 'Company server' : 'This computer'}
      <span className="text-fg-subtle">· {who}</span>
    </button>
  );
}
