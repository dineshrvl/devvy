import { defineTool } from '~/core/types';

export default defineTool({
  id: 'email-signature', name: 'Email Signature Generator', category: 'business', icon: 'Signature',
  description: 'Make an HTML email signature with logo, contact details, social links and a booking button that keeps its layout in Gmail, Outlook and Apple Mail. Copy it as rich text and paste it in.',
  keywords: ['email signature', 'signature generator', 'html signature'],
  modes: [
    { id: 'email-signature-generator', name: 'Email signature',
      description: 'Table-based HTML signature for Gmail, Outlook and Apple Mail, copied as rich text, with install steps.',
      keywords: ['email signature generator', 'outlook signature', 'gmail signature template', 'apple mail signature', 'html email signature', 'signature with logo', 'booking link signature'],
      help: {
        summary: 'Fills a signature layout with your name, role, contact details, logo, links and an optional booking button. The HTML uses tables and inline styles only, which is what Gmail, Outlook and Apple Mail all display the same way.',
        steps: [
          'Fill in the fields. Leave any you do not need empty.',
          'For a logo, give the address of an image that is already online (your website or a public file link). Email programs cannot use an image on your computer.',
          'Choose a style and an accent colour, then press Copy on the Preview tab and paste into your email program (see the Install steps tab).',
        ],
        notes: [
          'Links are limited to web addresses, email addresses and phone numbers; anything else is left out.',
          'Outlook ignores rounded corners, so the booking button is square there. Web fonts are not used because Outlook replaces them.',
          'Some email programs block images until the reader allows them; the name and details still show as text.',
          'Use the HTML tab to paste the code into tools that take HTML (HubSpot, Zendesk, Google Workspace admin signatures).',
        ],
      },
      options: [
        { id: 'name', label: 'Name', kind: 'text', default: 'Asha Rao' },
        { id: 'title', label: 'Job title', kind: 'text', default: 'Head of Sales' },
        { id: 'company', label: 'Company', kind: 'text', default: 'Example Ltd' },
        { id: 'phone', label: 'Phone', kind: 'text', default: '+44 20 7946 0000' },
        { id: 'mobile', label: 'Mobile', kind: 'text', default: '' },
        { id: 'email', label: 'Email', kind: 'text', default: 'asha@example.com' },
        { id: 'website', label: 'Website', kind: 'text', default: 'example.com' },
        { id: 'address', label: 'Address', kind: 'text', default: '' },
        { id: 'logo', label: 'Logo or photo URL', kind: 'text', default: '', placeholder: 'https://example.com/logo.png', help: 'An image that is already online. PNG or JPG, about twice the shown width for sharp screens.' },
        { id: 'logoWidth', label: 'Logo width', kind: 'number', default: 96, min: 32, max: 240, unit: 'px' },
        { id: 'links', label: 'Links', kind: 'text', multiline: true, default: 'LinkedIn: https://www.linkedin.com/company/example', placeholder: 'LinkedIn: https://...\nX: https://...', help: 'One per line: a label, a colon and the address.' },
        { id: 'booking', label: 'Booking link', kind: 'text', default: '', placeholder: 'https://cal.com/you', help: 'Adds a "Book a meeting" button.' },
        { id: 'bookingLabel', label: 'Button text', kind: 'text', default: 'Book a meeting', showIf: (o) => !!String(o.booking ?? '').trim() },
        { id: 'style', label: 'Style', kind: 'select', default: 'classic', choices: [{ value: 'classic', label: 'Logo left, coloured divider' }, { value: 'stacked', label: 'Logo on top' }, { value: 'minimal', label: 'Text only' }] },
        { id: 'accent', label: 'Accent colour', kind: 'color', default: '#2563eb' },
        { id: 'font', label: 'Font', kind: 'select', default: 'Arial, Helvetica, sans-serif', choices: [
          { value: 'Arial, Helvetica, sans-serif', label: 'Arial' }, { value: 'Verdana, Geneva, sans-serif', label: 'Verdana' }, { value: "'Trebuchet MS', Helvetica, sans-serif", label: 'Trebuchet MS' },
          { value: 'Georgia, Times, serif', label: 'Georgia' }, { value: 'Tahoma, Geneva, sans-serif', label: 'Tahoma' }] },
        { id: 'disclaimer', label: 'Disclaimer (optional)', kind: 'text', multiline: true, default: '' },
      ],
      run: async (ctx) => (await import('./_emailSignatureRun')).runEmailSignatureGenerator(ctx) },
  ],
});
