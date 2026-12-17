import { defineTool } from '~/core/types';

export default defineTool({
  id: 'mail-catcher', name: 'Mail Catcher', category: 'api', icon: 'MailSearch', usesBackendWhenAvailable: true,
  description: 'An SMTP server on this computer that catches every message instead of delivering it, so the mail a product sends can be read while you test it. Point it at 127.0.0.1:1025: every sender, every recipient and any login is accepted, TLS is offered but never required, nothing is ever forwarded, and no message leaves this computer. Each message opens with the links and codes in it, the HTML and text parts, the headers and the attachments, and can be downloaded as an .eml.',
  keywords: ['mail', 'email', 'smtp', 'mail catcher', 'mailcatcher', 'mailhog', 'mailpit', 'maildev', 'smtp server', 'fake smtp', 'test email', 'transactional email', 'signup email', 'verification code', 'password reset', 'otp', 'magic link', 'inbox', 'eml'],
  view: () => import('./_MailCatcherView'),
  savesState: true,
  help: {
    summary: 'A local mail server that accepts everything and sends nothing on. Set the product you are testing to send through 127.0.0.1 port 1025, and its signup, password reset and invoice mail arrives here instead of in someone\'s inbox. Each message shows the links and codes it contains, so a flow can be followed in seconds.',
    steps: [
      'Press Start. The listener binds 127.0.0.1 only; change the port first if something else already has 1025.',
      'Set the product under test to SMTP_HOST=127.0.0.1, SMTP_PORT=1025. No TLS and no authentication are needed; the copy button next to the settings line copies those lines.',
      'If the product cannot send without TLS — one configured for Amazon SES or another provider usually cannot — leave its settings as they are and turn certificate checking off at that end. STARTTLS is offered here with a certificate this computer made for itself, which nothing can verify.',
      'Make it send: sign up, ask for a password reset, create an invoice.',
      'The message appears in the list. Open it: Links and codes gives you the address to open and the code to type, each one clickable or copyable.',
      'The other tabs show the HTML part as the recipient would see it, the plain text, every header and the attachments. Download .eml saves the message as it arrived.',
      '"Check the headers" opens the message\'s headers in Email Tools, which reads the Received chain and the SPF, DKIM and DMARC results.',
      'Press Stop when you are done. What was caught stays until you delete it.',
    ],
    notes: [
      'Nothing is ever relayed. There is no outbound mail code in the engine at all: a message that arrives is written to this computer and goes no further, which is also why the catcher is never served when the engine runs in public or hosted mode.',
      'Everything is accepted on purpose: any sender, any recipient (no account has to exist anywhere), and any user name and password if the product insists on authenticating — the credentials are thrown away unread, never checked, stored or logged. The listener answers on 127.0.0.1.',
      'TLS: STARTTLS is offered but never required, so a plain client works unchanged and a client that requires TLS still gets an answer instead of a dead connection. The certificate is made once on this computer and kept in the app data folder; it is self-signed, so the sending end must not verify it.',
      'The inbox keeps the last 200 messages or 50 MB, whichever comes first, oldest dropped. A single message larger than 10 MB is refused by the server rather than stored, and the sender is told so.',
      'The HTML part is shown with scripts removed and nothing loaded from the network, so remote images and tracking pixels stay blank. Pictures attached to the message itself are shown.',
      'Codes are the digits or capitals standing on their own in the subject or body: a four-character one counts only where the words around it are about a code, so phone numbers and years in a footer are left out.',
      'Messages are kept in the app data folder, readable only by you, and stay there when the listener stops. Clear inbox deletes them all.',
      'It needs the engine, so the desktop app or the VS Code extension has to be running. The web app cannot listen for SMTP.',
    ],
  },
});
