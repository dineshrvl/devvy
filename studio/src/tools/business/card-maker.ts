import { defineTool } from '~/core/types';
import { CARD_SIZES, MENU_SAMPLE } from './_cards';

export default defineTool({
  id: 'card-maker', name: 'Visiting Cards and Menus', category: 'business', icon: 'Contact',
  description: 'Make a visiting card with a QR code that saves your contact, ready to print on an A4 sheet, and a menu card or price list for a shop, cafe or salon, as a picture to share and a PDF to print.',
  keywords: ['visiting card', 'business card', 'menu card', 'price list', 'rate card', 'restaurant menu', 'cafe menu', 'salon price list', 'print cards'],
  modes: [
    { id: 'visiting-card', name: 'Visiting card',
      description: 'A business card with your details and a QR code, as a picture and as an A4 sheet of cards to print and cut.',
      keywords: ['business card maker', 'visiting card maker', 'contact card', 'card with qr code'],
      options: [
        { id: 'name', label: 'Name', kind: 'text', default: 'Ravi Kumar' },
        { id: 'title', label: 'Job title', kind: 'text', default: 'Owner' },
        { id: 'company', label: 'Business name', kind: 'text', default: 'Kumar Electricals' },
        { id: 'phone', label: 'Phone', kind: 'text', default: '+91 98765 43210' },
        { id: 'email', label: 'Email', kind: 'text', default: 'ravi@example.com' },
        { id: 'website', label: 'Website', kind: 'text', default: 'kumarelectricals.example.com' },
        { id: 'address', label: 'Address', kind: 'text', default: 'Shop 12, MG Road, Pune' },
        { id: 'template', label: 'Design', kind: 'select', default: 'clean', choices: [
          { value: 'clean', label: 'Clean' }, { value: 'band', label: 'Colour band' }, { value: 'centered', label: 'Centred' }, { value: 'dark', label: 'Dark' }] },
        { id: 'accent', label: 'Colour', kind: 'color', default: '#0e7490' },
        { id: 'qr', label: 'QR code', kind: 'select', default: 'vcard', choices: [{ value: 'vcard', label: 'Save my contact' }, { value: 'website', label: 'Open my website' }, { value: 'none', label: 'No QR code' }] },
        { id: 'size', label: 'Card size', kind: 'select', default: 'us', choices: Object.entries(CARD_SIZES).map(([value, s]) => ({ value, label: s.label })) },
        { id: 'back', label: 'Back side', kind: 'toggle', default: false, help: 'Your business name on your colour, on page 2 of the print sheet.' },
        { id: 'tagline', label: 'Tagline on the back', kind: 'text', default: '', showIf: (o) => !!o.back },
      ],
      help: {
        summary: 'Makes a visiting card at print resolution (300 dpi) with an optional QR code: scanning it saves your contact on the other person\'s phone, or opens your website.',
        steps: ['Type your details.', 'Pick a design, a colour and the card size used where you live.', 'Share the Front picture on WhatsApp, or download the print sheet: an A4 PDF of cards with thin cut lines.'],
        notes: ['For double-sided cards, turn on Back side: page 2 of the sheet has the backs mirrored so they line up when printed on both sides.', 'Made on this device; nothing is uploaded.'],
      },
      run: async (ctx) => (await import('./_cardsRun')).runVisitingCard(ctx) },
    { id: 'menu-card', name: 'Menu card or price list',
      description: 'Type the items and prices; get a menu or price list as a picture to share and a PDF to print.',
      keywords: ['menu maker', 'restaurant menu', 'price list maker', 'rate list', 'salon price list', 'cafe menu'],
      inputs: [{ id: 'menu', kind: 'code', label: 'Items', language: 'plaintext', sample: MENU_SAMPLE, placeholder: '# Section\nItem name | price | note' }],
      options: [
        { id: 'title', label: 'Title', kind: 'text', default: 'Chai & Bites' },
        { id: 'subtitle', label: 'Subtitle', kind: 'text', default: 'Fresh every day' },
        { id: 'currency', label: 'Currency symbol', kind: 'text', default: '₹' },
        { id: 'template', label: 'Design', kind: 'select', default: 'classic', choices: [{ value: 'classic', label: 'Classic' }, { value: 'modern', label: 'Modern' }, { value: 'chalk', label: 'Chalkboard' }] },
        { id: 'accent', label: 'Colour', kind: 'color', default: '#b45309' },
        { id: 'columns', label: 'Columns', kind: 'select', default: '1', choices: [{ value: '1', label: 'One' }, { value: '2', label: 'Two' }] },
        { id: 'paper', label: 'Paper', kind: 'select', default: 'a4', choices: [{ value: 'a4', label: 'A4' }, { value: 'a5', label: 'A5' }, { value: 'letter', label: 'Letter' }] },
        { id: 'footer', label: 'Footer', kind: 'text', default: 'Prices include GST · Call 98765 43210 to order' },
      ],
      help: {
        summary: 'Turns a simple list into a printable menu card or price list with section headings, dotted leaders and prices lined up.',
        steps: ['Write one item per line as "Name | price | note" (the note is optional). Start a section with "# Starters".', 'Set the title, currency and design.', 'Share the picture, or print the PDF.'],
        notes: ['A price that is only a number gets the currency symbol; anything else ("Market price") is shown as typed.', 'Long menus continue on more pages; Two columns fits more on a page.'],
      },
      run: async (ctx) => (await import('./_cardsRun')).runMenuCard(ctx) },
  ],
});
