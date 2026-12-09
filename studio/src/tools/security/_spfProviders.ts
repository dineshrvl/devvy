/** Senders offered by the SPF builder's options; kept apart from _mailauth.ts so the options load without it. */

/** Well-known senders and the include they publish. */
export const SPF_PROVIDERS: { label: string; include: string }[] = [
  { label: 'Google Workspace', include: '_spf.google.com' },
  { label: 'Microsoft 365', include: 'spf.protection.outlook.com' },
  { label: 'Amazon SES', include: 'amazonses.com' },
  { label: 'Mailchimp (Mandrill)', include: 'servers.mcsv.net' },
  { label: 'SendGrid', include: 'sendgrid.net' },
  { label: 'Mailgun', include: 'mailgun.org' },
  { label: 'Zoho Mail', include: 'zoho.com' },
];
