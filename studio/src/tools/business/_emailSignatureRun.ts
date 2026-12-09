// Run functions of email-signature.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type Output, type RunContext } from '~/core/types';

const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
/** Only http(s), mailto and tel links; anything else is dropped so a pasted signature cannot carry a script link. */
export function safeUrl(u: string, kind: 'web' | 'mail' | 'tel' = 'web'): string {
  const s = String(u ?? '').trim();
  if (!s) return '';
  if (kind === 'mail') return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(s) ? `mailto:${s}` : '';
  if (kind === 'tel') { const d = s.replace(/[^\d+]/g, ''); return d.length >= 5 ? `tel:${d}` : ''; }
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`;
  return /^https?:\/\/[^\s<>"]+$/i.test(withScheme) ? withScheme : '';
}
const colour = (c: unknown, fallback: string) => (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(String(c ?? '')) ? String(c) : fallback);

export interface SignatureInput {
  name: string; title?: string; company?: string; phone?: string; mobile?: string; email?: string; website?: string; address?: string;
  logo?: string; logoWidth?: number; links?: string; booking?: string; bookingLabel?: string; accent?: string; font?: string; style?: 'classic' | 'stacked' | 'minimal'; disclaimer?: string;
}

/** "LinkedIn: https://..." lines into label and URL pairs. */
export function parseLinks(src: string): { label: string; url: string }[] {
  return String(src ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = l.match(/^(?!https?:)([^:|]+?)\s*[:|]\s*(\S+)$/i) ?? l.match(/^(\S+)\s+(\S+)$/);
    const url = safeUrl(m ? m[2] : l);
    const label = m ? m[1].trim() : url.replace(/^https?:\/\/(www\.)?/, '').split('/')[0];
    return { label, url };
  }).filter((x) => x.url);
}

/**
 * Table-based HTML with inline styles only: the subset Gmail, Outlook (Word renderer) and Apple Mail all keep.
 * No CSS classes, no <style>, no web fonts, no background images; images have width and height attributes.
 */
export function signatureHtml(i: SignatureInput): string {
  const accent = colour(i.accent, '#2563eb');
  const font = i.font || 'Arial, Helvetica, sans-serif';
  const text = `font-family:${font};font-size:13px;line-height:18px;color:#333333;`;
  const link = `color:${accent};text-decoration:none;`;
  const logo = safeUrl(i.logo ?? '');
  const w = Math.max(32, Math.min(240, Math.round(i.logoWidth ?? 96)));
  const contact: string[] = [];
  const tel = (label: string, v?: string) => { const u = safeUrl(v ?? '', 'tel'); if (u) contact.push(`<span style="color:#777777;">${label}</span>&nbsp;<a href="${esc(u)}" style="${link}">${esc(v!)}</a>`); };
  tel('T', i.phone); tel('M', i.mobile);
  const mail = safeUrl(i.email ?? '', 'mail');
  if (mail) contact.push(`<a href="${esc(mail)}" style="${link}">${esc(i.email!)}</a>`);
  const site = safeUrl(i.website ?? '');
  if (site) contact.push(`<a href="${esc(site)}" style="${link}">${esc(site.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a>`);
  const links = parseLinks(i.links ?? '').map((l) => `<a href="${esc(l.url)}" style="${link}">${esc(l.label)}</a>`);
  const booking = safeUrl(i.booking ?? '');
  const nameLine = `<span style="font-size:15px;line-height:20px;font-weight:bold;color:#111111;">${esc(i.name)}</span>`;
  const role = [i.title, i.company].filter(Boolean).map((x) => esc(x!)).join(' | ');
  const lines = [
    nameLine,
    role ? `<span style="color:#555555;">${role}</span>` : '',
    contact.length ? contact.join('&nbsp;&nbsp;|&nbsp;&nbsp;') : '',
    i.address ? `<span style="color:#777777;">${esc(i.address)}</span>` : '',
    links.length ? links.join('&nbsp;&nbsp;·&nbsp;&nbsp;') : '',
    booking ? `<a href="${esc(booking)}" style="display:inline-block;margin-top:4px;padding:5px 10px;background-color:${accent};color:#ffffff;text-decoration:none;border-radius:3px;font-weight:bold;">${esc(i.bookingLabel || 'Book a meeting')}</a>` : '',
  ].filter(Boolean);
  const body = lines.map((l) => `<tr><td style="${text}padding:0 0 2px 0;">${l}</td></tr>`).join('');
  const img = logo ? `<img src="${esc(logo)}" width="${w}" alt="${esc(i.company || i.name)}" style="display:block;border:0;outline:none;width:${w}px;max-width:${w}px;height:auto;">` : '';
  const disclaimer = i.disclaimer ? `<tr><td colspan="3" style="font-family:${font};font-size:10px;line-height:14px;color:#999999;padding-top:10px;">${esc(i.disclaimer)}</td></tr>` : '';
  const table = (inner: string) => `<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="border-collapse:collapse;">${inner}</table>`;
  const style = i.style ?? 'classic';
  if (style === 'stacked' || !img) {
    const top = img && style === 'stacked' ? `<tr><td style="padding:0 0 8px 0;">${img}</td></tr>` : '';
    const rule = style === 'minimal' ? '' : `<tr><td style="padding:0 0 6px 0;"><table cellpadding="0" cellspacing="0" border="0" role="presentation"><tr><td width="40" height="3" style="background-color:${accent};font-size:0;line-height:0;">&nbsp;</td></tr></table></td></tr>`;
    return table(`${top}${rule}${body}${disclaimer.replace('colspan="3" ', '')}`);
  }
  if (style === 'minimal') return table(`${body}${disclaimer.replace('colspan="3" ', '')}`);
  return table(`<tr><td valign="top" style="padding:0 14px 0 0;">${img}</td><td width="3" style="background-color:${accent};font-size:0;line-height:0;">&nbsp;</td><td valign="top" style="padding:0 0 0 14px;">${table(body)}</td></tr>${disclaimer}`);
}

export const INSTALL_STEPS = [
  ['Gmail (web)', 'Copy the signature (Copy button on the Preview tab). In Gmail open Settings (the gear), See all settings, General. Under Signature choose Create new, name it, click in the box and paste (Ctrl+V or Cmd+V). Pick it under Signature defaults, then Save Changes at the bottom of the page.'],
  ['Outlook (new Outlook and Outlook on the web)', 'Copy the signature. Open Settings, Account, Signatures. Choose New signature, name it and paste into the editor. Set it as the default for new messages and replies, then Save.'],
  ['Outlook (classic, Windows)', 'Copy the signature. Open File, Options, Mail, Signatures. Choose New, name it, paste into the Edit signature box and click OK. Choose it for new messages and replies.'],
  ['Apple Mail (Mac)', 'Copy the signature. Open Mail, Settings, Signatures. Choose the account, click + and name the signature. Untick "Always match my default message font", click in the right-hand pane, select the placeholder text and paste.'],
  ['iPhone and iPad Mail', 'Paste into Settings, Apps, Mail, Signature. iOS keeps links and simple formatting but may drop the logo; if it adds odd formatting, shake the phone and choose Undo Change Attributes.'],
];

export function runEmailSignatureGenerator({ opt }: RunContext): Output | Promise<Output> {
  const name = String(opt.name ?? '').trim();
  if (!name) throw new Idle('Enter your name');
  const html = signatureHtml({ ...opt, name, logoWidth: Number(opt.logoWidth) || 96 } as SignatureInput);
  const preview = `<!doctype html><html><body style="margin:0;padding:24px;background:#ffffff;">${html}</body></html>`;
  return { kind: 'multi', parts: [
    { title: 'Preview', output: { kind: 'html', html: preview, source: html, filename: 'email-signature.html', richCopy: true } },
    { title: 'HTML', output: { kind: 'code', language: 'html', value: html, filename: 'email-signature.html' } },
    { title: 'Install steps', output: { kind: 'kv', rows: INSTALL_STEPS.map(([label, value]) => ({ label, value })) } },
  ] };
}
