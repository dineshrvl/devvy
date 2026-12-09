import { defineTool, type KvRow, type OptionSpec } from '~/core/types';
import { contrastRatio } from '~/tools/_shared/contrast';
import { RMQR_SIZES, choicesFor } from './_bwip';
import { gs1CheckDigit } from './_barcode';
import { CODE_TYPES, LABEL_TEMPLATES, SAMPLE_LABELS } from './_labelTemplates';

export { gs1CheckDigit };

/** What kind of content a scanned code holds. */
export function describeQr(text: string): KvRow[] {
  const rows: KvRow[] = [];
  const type = (v: string) => rows.push({ label: 'Kind of content', value: v });
  if (/^WIFI:/i.test(text)) {
    type('Wi-Fi network');
    const get = (k: string) => (text.match(new RegExp(`(?:^WIFI:|;)${k}:((?:\\\\.|[^;\\\\])*)`, 'i'))?.[1] ?? '').replace(/\\(.)/g, '$1');
    rows.push({ label: 'Network name', value: get('S') }, { label: 'Security', value: get('T') || 'None' });
    if (get('P')) rows.push({ label: 'Password', value: get('P') });
  } else if (/^BEGIN:VCARD/i.test(text)) {
    type('Contact card (vCard)');
    for (const [k, label] of [['FN', 'Name'], ['ORG', 'Organisation'], ['TEL', 'Phone'], ['EMAIL', 'Email'], ['URL', 'Website']]) {
      const m = text.match(new RegExp(`^${k}(?:;[^:]*)?:(.*)$`, 'im'));
      if (m?.[1].trim()) rows.push({ label, value: m[1].trim().replace(/\\([,;])/g, '$1') });
    }
  } else if (/^https?:\/\//i.test(text)) {
    type('Web address');
    try { rows.push({ label: 'Site', value: new URL(text).hostname }); } catch { /* not a full URL */ }
  } else if (/^mailto:/i.test(text)) type('Email address');
  else if (/^tel:/i.test(text)) type('Phone number');
  else if (/^(sms|smsto):/i.test(text)) type('Text message');
  else if (/^geo:/i.test(text)) type('Map location');
  else if (/^upi:\/\/pay/i.test(text)) {
    type('UPI payment request');
    try {
      const q = new URLSearchParams(text.slice(text.indexOf('?') + 1));
      if (q.get('pa')) rows.push({ label: 'Pay to', value: q.get('pa')! });
      if (q.get('pn')) rows.push({ label: 'Name', value: q.get('pn')! });
      if (q.get('am')) rows.push({ label: 'Amount', value: `${q.get('am')} ${q.get('cu') ?? 'INR'}` });
    } catch { /* leave as is */ }
  }
  else if (/^BEGIN:VEVENT/im.test(text)) type('Calendar event');
  else if (/^otpauth:/i.test(text)) type('Authenticator secret (keep this private)');
  else type(/^\d+$/.test(text) ? 'Number' : 'Plain text');
  return rows;
}

export const qrOptions: OptionSpec[] = [
  { id: 'size', label: 'Size', kind: 'number', default: 512, min: 64, max: 4096, step: 16, unit: 'px', help: 'Width and height of the PNG. The SVG and PDF stay sharp at any size.' },
  { id: 'ecc', label: 'Error correction', kind: 'select', default: 'M', help: 'Higher levels survive more damage or a logo on top, but make a denser code. With a logo the level is raised to High.',
    choices: [{ value: 'L', label: 'Low (7 %)' }, { value: 'M', label: 'Medium (15 %)' }, { value: 'Q', label: 'Quartile (25 %)' }, { value: 'H', label: 'High (30 %)' }] },
  { id: 'margin', label: 'Quiet zone', kind: 'number', default: 4, min: 0, max: 20, step: 1, unit: 'modules', help: 'The blank border around the code. A module is one small square of the code. Scanners need this border; keep 4 unless space is very tight.' },
  { id: 'dots', label: 'Dot style', kind: 'select', default: 'square', choices: [{ value: 'square', label: 'Squares' }, { value: 'rounded', label: 'Rounded, joined' }, { value: 'dots', label: 'Dots' }, { value: 'gapped', label: 'Small squares' }] },
  { id: 'frame', label: 'Corner frame', kind: 'select', default: 'square', help: 'The outline of the three large corner markers that scanners use to find the code.', choices: [{ value: 'square', label: 'Square' }, { value: 'rounded', label: 'Rounded' }, { value: 'circle', label: 'Circle' }] },
  { id: 'eye', label: 'Corner centre', kind: 'select', default: 'square', help: 'The solid shape in the middle of each corner marker.', choices: [{ value: 'square', label: 'Square' }, { value: 'rounded', label: 'Rounded' }, { value: 'dot', label: 'Dot' }] },
  { id: 'fg', label: 'Code colour', kind: 'color', default: '#000000' },
  { id: 'gradient', label: 'Gradient', kind: 'select', default: 'none', choices: [{ value: 'none', label: 'None' }, { value: 'linear', label: 'Linear' }, { value: 'radial', label: 'Radial' }] },
  { id: 'fg2', label: 'Gradient end colour', kind: 'color', default: '#1d4ed8', showIf: (o) => o.gradient && o.gradient !== 'none' },
  { id: 'angle', label: 'Gradient angle', kind: 'range', default: 45, min: 0, max: 360, step: 5, unit: '°', showIf: (o) => o.gradient === 'linear' },
  { id: 'eyeOwn', label: 'Separate colour for the corners', kind: 'toggle' },
  { id: 'eyeColor', label: 'Corner colour', kind: 'color', default: '#000000', showIf: (o) => !!o.eyeOwn },
  { id: 'bg', label: 'Background', kind: 'color', default: '#ffffff' },
  { id: 'clear', label: 'Transparent background', kind: 'toggle' },
  { id: 'logoSize', label: 'Logo size', kind: 'range', default: 22, min: 10, max: 30, step: 1, unit: '%', help: 'Share of the code’s width. Applies when a logo picture is added. Above 25 % many scanners struggle.' },
  { id: 'logoClear', label: 'Clear the dots behind the logo', kind: 'toggle', default: true },
];
export const logoInput = [{ id: 'logo', kind: 'file' as const, label: 'Logo for the centre (optional)', accept: 'image/*', hint: 'Optional. A square PNG or SVG with a plain background works best.' }];

export { contrastRatio };

// ---- QR content --------------------------------------------------------------------------------

export const QR_TYPES = [
  { value: 'text', label: 'Link or text' }, { value: 'url', label: 'Web address' }, { value: 'email', label: 'Email' }, { value: 'sms', label: 'Text message (SMS)' },
  { value: 'phone', label: 'Phone call' }, { value: 'geo', label: 'Map location' }, { value: 'event', label: 'Calendar event' }, { value: 'upi', label: 'UPI payment' },
];
export const when = (t: string) => (o: Record<string, any>) => (o.type ?? 'text') === t;
export const contentOptions: OptionSpec[] = [
  { id: 'type', label: 'Content', kind: 'select', default: 'text', choices: QR_TYPES, help: 'Wi-Fi and contact cards have their own modes on this screen.' },
  { id: 'content', label: 'Link or text', kind: 'text', multiline: true, default: 'https://example.com', showIf: when('text') },
  { id: 'url', label: 'Web address', kind: 'text', default: 'example.com/menu', help: 'https:// is added when you leave it off.', showIf: when('url') },
  { id: 'emailTo', label: 'Send to', kind: 'text', default: 'hello@example.com', showIf: when('email') },
  { id: 'emailSubject', label: 'Subject', kind: 'text', default: 'Hello', showIf: when('email') },
  { id: 'emailBody', label: 'Message', kind: 'text', multiline: true, showIf: when('email') },
  { id: 'smsTo', label: 'Phone number', kind: 'text', default: '+1 555 010 0199', showIf: when('sms') },
  { id: 'smsBody', label: 'Message', kind: 'text', multiline: true, default: 'Hello', showIf: when('sms') },
  { id: 'tel', label: 'Phone number', kind: 'text', default: '+1 555 010 0199', help: 'Include the country code so the code works abroad.', showIf: when('phone') },
  { id: 'lat', label: 'Latitude', kind: 'text', default: '48.8584', showIf: when('geo') },
  { id: 'lng', label: 'Longitude', kind: 'text', default: '2.2945', showIf: when('geo') },
  { id: 'place', label: 'Place name', kind: 'text', showIf: when('geo') },
  { id: 'evTitle', label: 'Event title', kind: 'text', default: 'Team offsite', showIf: when('event') },
  { id: 'evStart', label: 'Starts', kind: 'date', withTime: true, default: '2027-01-15T09:00', showIf: when('event') },
  { id: 'evEnd', label: 'Ends', kind: 'date', withTime: true, default: '2027-01-15T17:00', help: 'One hour after the start when left empty.', showIf: when('event') },
  { id: 'evAllDay', label: 'All day', kind: 'toggle', showIf: when('event') },
  { id: 'evPlace', label: 'Location', kind: 'text', showIf: when('event') },
  { id: 'evNotes', label: 'Notes', kind: 'text', multiline: true, showIf: when('event') },
  { id: 'upiId', label: 'UPI ID', kind: 'text', default: 'shop@okhdfcbank', showIf: when('upi') },
  { id: 'upiName', label: 'Payee name', kind: 'text', default: 'Example Store', showIf: when('upi') },
  { id: 'upiAmount', label: 'Amount', kind: 'text', default: '', placeholder: 'Empty lets the payer type it', help: 'In rupees. Leave empty for an open amount.', showIf: when('upi') },
  { id: 'upiNote', label: 'Note', kind: 'text', showIf: when('upi') },
  { id: 'upiRef', label: 'Reference', kind: 'text', help: 'An order or invoice number, sent as the transaction reference.', showIf: when('upi') },
];

// ---- Barcodes ----------------------------------------------------------------------------------

export const C39_RULE = 'capital letters, digits, spaces and - . $ / + % only.';
export const FORMATS: Record<string, { label: string; rule: string; test?: (s: string) => boolean }> = {
  CODE128: { label: 'Code 128', rule: 'Code 128 takes letters, digits and common punctuation (ASCII only).', test: (s) => /^[\x00-\x7f]+$/.test(s) },
  CODE39: { label: 'Code 39', rule: `Code 39 takes ${C39_RULE}`, test: (s) => /^[0-9A-Z\-. $/+%]+$/.test(s) },
  CODE93: { label: 'Code 93', rule: `Code 93 takes ${C39_RULE}`, test: (s) => /^[0-9A-Z\-. $/+%]+$/.test(s) },
  ITF: { label: 'ITF (interleaved 2 of 5)', rule: 'ITF takes an even number of digits.', test: (s) => /^(\d\d)+$/.test(s) },
  ITF14: { label: 'ITF-14', rule: 'ITF-14 takes 13 digits (the check digit is added) or 14 digits with a correct check digit.', test: (s) => /^\d{13}$/.test(s) || (/^\d{14}$/.test(s) && gs1CheckDigit(s.slice(0, 13)) === Number(s[13])) },
  MSI: { label: 'MSI (no check digit)', rule: 'MSI takes digits only.', test: (s) => /^\d+$/.test(s) },
  MSI10: { label: 'MSI with Mod 10 check', rule: 'MSI takes digits only.', test: (s) => /^\d+$/.test(s) },
  MSI11: { label: 'MSI with Mod 11 check', rule: 'MSI takes digits only.', test: (s) => /^\d+$/.test(s) },
  MSI1010: { label: 'MSI with two Mod 10 checks', rule: 'MSI takes digits only.', test: (s) => /^\d+$/.test(s) },
  MSI1110: { label: 'MSI with Mod 11 and Mod 10 checks', rule: 'MSI takes digits only.', test: (s) => /^\d+$/.test(s) },
  codabar: { label: 'Codabar', rule: 'Codabar takes digits and - $ : / . +, optionally wrapped in a start and stop letter A to D.', test: (s) => /^[A-D]?[0-9\-$:/.+]+[A-D]?$/.test(s) },
  pharmacode: { label: 'Pharmacode', rule: 'Pharmacode takes a whole number from 3 to 131070.', test: (s) => /^\d+$/.test(s) && Number(s) >= 3 && Number(s) <= 131070 },
  EAN13: { label: 'EAN-13', rule: '' }, EAN8: { label: 'EAN-8', rule: '' }, UPC: { label: 'UPC-A', rule: '' }, UPCE: { label: 'UPC-E', rule: '' },
};

export const barOptions: OptionSpec[] = [
  { id: 'bar', label: 'Bar width', kind: 'number', default: 2, min: 1, max: 8, step: 1, unit: 'px', help: 'Width of the narrowest bar in the PNG. The whole barcode gets wider as this goes up.' },
  { id: 'height', label: 'Bar height', kind: 'number', default: 100, min: 20, max: 600, step: 5, unit: 'px' },
  { id: 'margin', label: 'Margin', kind: 'number', default: 10, min: 0, max: 100, step: 1, unit: 'px', help: 'Blank space around the bars. Scanners need some on the left and right.' },
  { id: 'text', label: 'Show the digits below', kind: 'toggle', default: true },
  { id: 'fg', label: 'Bar colour', kind: 'color', default: '#000000' },
  { id: 'bg', label: 'Background', kind: 'color', default: '#ffffff' },
];

export const symbolLook: OptionSpec[] = [
  { id: 'scale', label: 'Module size', kind: 'number', default: 3, min: 1, max: 20, step: 1, unit: 'px', help: 'Width of the narrowest bar or of one dot in the PNG. The SVG and PDF scale to any size.' },
  { id: 'margin', label: 'Margin', kind: 'number', default: 4, min: 0, max: 60, step: 1, unit: 'px', help: 'Blank space around the symbol, multiplied by the module size. Scanners need a clear border.' },
  { id: 'rotate', label: 'Rotation', kind: 'select', default: 'N', choices: [{ value: 'N', label: 'None' }, { value: 'R', label: '90° clockwise' }, { value: 'I', label: '180°' }, { value: 'L', label: '90° anticlockwise' }] },
  { id: 'fg', label: 'Code colour', kind: 'color', default: '#000000' },
  { id: 'bg', label: 'Background', kind: 'color', default: '#ffffff' },
  { id: 'clear', label: 'Transparent background', kind: 'toggle' },
];
export const isType = (...ids: string[]) => (o: Record<string, any>) => ids.includes(String(o.type));
export const LINEAR_GS1 = ['gs1-128', 'sscc18', 'databaromni', 'databartruncated', 'databarlimited', 'databarexpanded'];

export default defineTool({
  id: 'codes', name: 'QR and Barcodes', category: 'utilities', icon: 'QrCode',
  description: 'Make styled QR codes for links, Wi-Fi, contacts, email, SMS, calls, locations, calendar events and UPI payments, retail and stock barcodes with their check digits, and print-ready label sheets of codes from a list, as PNG, SVG and PDF. Everything is made on this device.',
  keywords: ['qr', 'barcode', 'code', 'logo qr', 'upi qr', 'labels', 'barcode generator free', 'gs1 barcode', 'ean 13 generator'],
  modes: [
    { id: 'qr-generator', name: 'QR code',
      help: {
        summary: 'Makes a QR code, the square barcode that phone cameras read. It can hold a web link, plain text, a ready-to-send email or text message, a phone number, a map location, a calendar event or a UPI payment request, and you can style it and put a logo in the centre.',
        steps: [
          'Choose the kind of content and fill in its fields.',
          'Optional: set the size, colours and dot style, and add a logo picture.',
          'Open Details and check that Test read says Passed.',
          'Download the PNG for screens, or the SVG or PDF for print.',
        ],
        notes: [
          'The content is stored in the code itself. It does not pass through any server, never expires and cannot be tracked, but it also cannot be changed after printing.',
          'The more text a code holds, the smaller its squares become. Keep links short for codes that will be printed small.',
          'Adding a logo raises error correction to High so the covered part can be recovered, which makes the code denser. Keep the logo at 25 % or less.',
          'Styled dots, pale colours, gradients and logos all make a code harder to read. Check the Test read row under Details, and scan a printed sample with a phone before printing in bulk.',
          'Web address adds https:// if you leave it off. Event times are read in this device\'s time zone. UPI payment codes are for Indian payment apps, with the amount in rupees.',
          'With a gradient, the PDF holds a picture of the code instead of vector shapes.',
        ],
      },
      description: 'A QR code for a link, text, email, text message, phone call, map location, calendar event or UPI payment, with dot and corner styles, gradient colours and an optional logo, as PNG, SVG and PDF. The finished picture is read back to confirm it scans.',
      keywords: ['qr code maker', 'link to qr', 'url qr', 'logo', 'gradient', 'email qr', 'sms qr', 'phone qr', 'location qr', 'geo', 'event qr', 'calendar', 'upi', 'payment qr', 'bhim'],
      inputs: logoInput, options: [...contentOptions, ...qrOptions],
      run: async (ctx) => (await import('./_codesRun')).runQrGenerator(ctx) },

    { id: 'wifi-qr', name: 'Wi-Fi QR code',
      help: {
        summary: 'Makes a QR code that connects a phone to a Wi-Fi network when scanned, so guests do not have to type the password. Print it for a home, office, cafe or rental.',
        steps: [
          'Enter the network name exactly as it appears, including capitals and spaces.',
          'Enter the password and choose the security type. Most networks use WPA.',
          'Download the code and test it with a phone before printing.',
        ],
        example: { input: 'Network name Guest Network, password welcome-2026, security WPA', output: 'WIFI:T:WPA;S:Guest Network;P:welcome-2026;;', note: 'This is the text stored in the code, shown under Encoded text.' },
        notes: [
          'The password is stored in the code as readable text. Anyone who scans or photographs it can read it, so use it for a guest network and not one you need to keep private.',
          'A WPA password has 8 to 63 characters. Choose None for an open network with no password.',
          'Most phone cameras offer to join the network when they see the code. Some older phones need a QR reader app.',
          'Styled dots, pale colours, gradients and logos all make a code harder to read. Check the Test read row under Details, and scan a printed sample with a phone before printing in bulk.',
        ],
      },
      description: 'A QR code that lets a phone join a Wi-Fi network without typing the password. Made on this device only.', keywords: ['wifi', 'wireless password', 'guest network'],
      inputs: logoInput,
      options: [{ id: 'ssid', label: 'Network name (SSID)', kind: 'text', default: 'Guest Network' }, { id: 'password', label: 'Password', kind: 'text', default: 'welcome-2026' },
        { id: 'security', label: 'Security', kind: 'select', default: 'WPA', choices: [{ value: 'WPA', label: 'WPA / WPA2 / WPA3' }, { value: 'WEP', label: 'WEP' }, { value: 'nopass', label: 'None' }] },
        { id: 'hidden', label: 'Hidden network', kind: 'toggle', help: 'Turn on only if the router does not broadcast its name.' }, ...qrOptions],
      run: async (ctx) => (await import('./_codesRun')).runWifiQr(ctx) },

    { id: 'vcard-qr', name: 'Contact QR code',
      help: {
        summary: 'Makes a QR code that adds a person or business to a phone\'s contacts when scanned. The details are stored as a vCard, the standard contact card format (.vcf file). Use it on business cards, badges and email signatures.',
        steps: [
          'Fill in the details you want to share. A name or an organisation is required.',
          'Download the code, or open "vCard file" to save the same contact as contact.vcf for sending by email.',
        ],
        notes: [
          'Every field you fill in makes the code denser. For a small print such as a business card, keep to name, phone, email and website.',
          'The contact is stored in the code itself, so it cannot be updated after printing.',
          'A photo cannot be included. The address is saved as a work address.',
          'Styled dots, pale colours, gradients and logos all make a code harder to read. Check the Test read row under Details, and scan a printed sample with a phone before printing in bulk.',
        ],
      },
      description: 'A QR code that adds a contact to a phone’s address book, with the vCard file as well.', keywords: ['vcard', 'business card', 'contact card', 'vcf'],
      inputs: logoInput,
      options: [{ id: 'first', label: 'First name', kind: 'text', default: 'Alex' }, { id: 'last', label: 'Last name', kind: 'text', default: 'Morgan' },
        { id: 'org', label: 'Organisation', kind: 'text', default: 'Example Ltd' }, { id: 'title', label: 'Job title', kind: 'text', default: 'Product Designer' },
        { id: 'mobile', label: 'Mobile', kind: 'text', default: '+1 555 010 0199' }, { id: 'phone', label: 'Work phone', kind: 'text' },
        { id: 'email', label: 'Email', kind: 'text', default: 'alex@example.com' }, { id: 'url', label: 'Website', kind: 'text', default: 'https://example.com' },
        { id: 'street', label: 'Street', kind: 'text' }, { id: 'city', label: 'City', kind: 'text' }, { id: 'region', label: 'State or region', kind: 'text' }, { id: 'postcode', label: 'Postcode', kind: 'text' }, { id: 'country', label: 'Country', kind: 'text' },
        { id: 'note', label: 'Note', kind: 'text' }, ...qrOptions],
      run: async (ctx) => (await import('./_codesRun')).runVcardQr(ctx) },

    { id: 'barcode-generator', name: 'Barcode',
      help: {
        summary: 'Draws a one-dimensional barcode, the row of bars read by laser and camera scanners, in the format you choose. Use Code 128 for general labels with letters and digits, ITF-14 for shipping cartons, and EAN or UPC for retail products.',
        steps: [
          'Enter the value and choose the format. Your scanner or the system you are labelling for decides which one.',
          'Read Details to see the check digit that was added or verified.',
          'Download the SVG or PDF for print, or the PNG for screens.',
        ],
        example: { input: 'Value 590123412345, format EAN-13', output: 'Encoded value 5901234123457\nCheck digit 7 (worked out and added for you)' },
        notes: [
          'A check digit is an extra character worked out from the others, so a scanner can detect a misread. It is added when you leave it off and verified when you include it.',
          'Each format takes only certain characters. Code 128: any plain keyboard character, no accented letters. Code 39 and Code 93: capitals, digits, space and - . $ / + %. ITF: an even number of digits. MSI: digits. Codabar: digits and - $ : / . +. Pharmacode: a number from 3 to 131070.',
          'Codabar gets the start and stop letter A added when you do not give one.',
          'This draws the bars only. Product numbers for use in shops have to be issued by GS1, the organisation that allocates them.',
          'Print from the SVG or PDF so the bars stay sharp, and do not crop the blank margin at the sides.',
        ],
      },
      description: 'Barcodes in Code 128, Code 39, Code 93, ITF and ITF-14, MSI, Codabar, Pharmacode, EAN, UPC-A and UPC-E, as PNG, SVG and vector PDF. Check digits are added, or verified when you include them.',
      keywords: ['code 128', 'code 39', 'code 93', 'itf-14', 'codabar', 'msi', 'pharmacode', 'upc-e', 'label', 'check digit', 'mod 43', 'mod 10'],
      options: [{ id: 'value', label: 'Value', kind: 'text', default: 'DEVVY-2026-0042' },
        { id: 'format', label: 'Format', kind: 'select', default: 'CODE128', choices: Object.entries(FORMATS).map(([value, f]) => ({ value, label: f.label })) },
        { id: 'mod43', label: 'Add a Mod 43 check character', kind: 'toggle', help: 'Optional in Code 39. Some industries (health care, defence, automotive labels) require it.', showIf: (o) => o.format === 'CODE39' },
        { id: 'hasCheck', label: 'The value already ends with its check', kind: 'toggle', help: 'Verify the check instead of adding one.', showIf: (o) => (o.format === 'CODE39' && !!o.mod43) || /^MSI1/.test(String(o.format)) },
        ...barOptions],
      run: async (ctx) => (await import('./_codesRun')).runBarcodeGenerator(ctx) },

    { id: 'barcode-2d', name: '2D barcode',
      help: {
        summary: 'Draws a two-dimensional barcode: Data Matrix, PDF417, Aztec, MaxiCode, Micro QR, rMQR, Han Xin, DotCode and the stacked codes Code 16K and Codablock F. These hold far more than a row of bars and are what part marking, boarding passes, ID cards, tickets and parcel labels use.',
        steps: [
          'Choose the type your scanner or the receiving system asks for, and enter the value.',
          'Set the options that appear for that type, such as the Data Matrix shape, PDF417 columns and error correction, or the MaxiCode mode.',
          'Download the SVG or PDF for print, or the PNG for screens.',
        ],
        example: { input: 'Type Data Matrix, value DEVVY-2026-0042', output: 'A 16 x 16 module square Data Matrix symbol as PNG, SVG and PDF' },
        notes: [
          'Data Matrix: small square or rectangular symbols for parts and electronics. "Rectangle, extended sizes" uses the newer DMRE sizes, which older scanners may not read.',
          'PDF417: a wide stacked symbol used on boarding passes, driving licences and shipping labels. More columns make it wider and shorter. Error correction 0 to 8: each level doubles the repair data. Compact PDF417 drops the right-hand columns to save width; use it only where the label is clean.',
          'Aztec: needs no blank border, so it suits tickets and phone screens. Compact holds up to about 90 characters. A rune is a tiny symbol holding a number from 0 to 255.',
          'MaxiCode: the hexagon code on UPS parcels. Modes 2 (numeric postcode, up to 9 digits) and 3 (letters and digits, up to 6) carry the postcode, 3-digit ISO country number and 3-digit service class in a protected part; mode 4 is free text; mode 5 is free text with stronger error correction; mode 6 programs a scanner. MaxiCode has one fixed size, about 28 x 27 mm, and must be printed at that size.',
          'Micro QR holds very little (35 digits at most) and has one corner marker. rMQR is a strip-shaped QR code for narrow spaces; pick a size large enough for the value.',
          'The QR code mode on this screen is the place for ordinary QR codes: it adds content types, colours and a logo.',
          'A value that does not fit or uses characters the type cannot hold is refused with the reason.',
          'Check a printed sample with the scanner you will use. The Barcode scanner screen in this app reads Data Matrix, PDF417, Aztec, MaxiCode, Micro QR and rMQR, but not DotCode, Han Xin, Code 16K or Codablock F.',
        ],
      },
      description: 'Data Matrix, PDF417, MicroPDF417, Aztec, MaxiCode, Micro QR, rMQR, Han Xin, DotCode, Code 16K and Codablock F as PNG, SVG and vector PDF, each with its own options.',
      keywords: ['data matrix', 'datamatrix', 'pdf417', 'aztec', 'maxicode', 'micro qr', 'rmqr', 'han xin', 'dotcode', 'code 16k', 'codablock', '2d barcode', 'matrix code', 'boarding pass'],
      options: [
        { id: 'type', label: 'Type', kind: 'select', default: 'datamatrix', choices: choicesFor('2d') },
        { id: 'value', label: 'Value', kind: 'text', multiline: true, default: 'DEVVY-2026-0042' },
        { id: 'dmShape', label: 'Shape', kind: 'select', default: 'square', choices: [{ value: 'square', label: 'Square' }, { value: 'rectangle', label: 'Rectangle' }, { value: 'dmre', label: 'Rectangle, extended sizes (DMRE)' }], showIf: isType('datamatrix') },
        { id: 'columns', label: 'Columns', kind: 'number', default: 0, min: 0, max: 30, step: 1, help: 'Data columns across. 0 chooses automatically. PDF417 takes 1 to 30, MicroPDF417 1 to 4.', showIf: isType('pdf417', 'micropdf417') },
        { id: 'pdfEc', label: 'Error correction', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Automatic (by amount of data)' }, ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: String(n), label: `Level ${n} (${2 ** (n + 1)} repair codewords)` }))], showIf: isType('pdf417') },
        { id: 'rowHeight', label: 'Row height', kind: 'number', default: 3, min: 2, max: 10, step: 1, unit: 'modules', help: 'Height of each row as a multiple of the module width. 3 is the usual minimum for reliable reading.', showIf: isType('pdf417') },
        { id: 'compact', label: 'Compact PDF417 (truncated)', kind: 'toggle', showIf: isType('pdf417') },
        { id: 'aztec', label: 'Format', kind: 'select', default: 'full', choices: [{ value: 'full', label: 'Automatic (compact when it fits)' }, { value: 'compact', label: 'Compact only' }, { value: 'rune', label: 'Rune (a number 0 to 255)' }], showIf: isType('azteccode') },
        { id: 'aztecEc', label: 'Error correction', kind: 'range', default: 23, min: 5, max: 95, step: 1, unit: '%', help: 'Share of the symbol given to repair data. 23 % is the standard recommendation.', showIf: (o) => o.type === 'azteccode' && o.aztec !== 'rune' },
        { id: 'maxiMode', label: 'Mode', kind: 'select', default: '4', choices: [{ value: '4', label: '4: free text' }, { value: '5', label: '5: free text, stronger error correction' }, { value: '2', label: '2: carrier label, numeric postcode' }, { value: '3', label: '3: carrier label, letters-and-digits postcode' }, { value: '6', label: '6: scanner programming' }], showIf: isType('maxicode') },
        { id: 'maxiPost', label: 'Postcode', kind: 'text', default: '152382802', help: 'Mode 2: up to 9 digits. Mode 3: up to 6 letters and digits.', showIf: (o) => o.type === 'maxicode' && (o.maxiMode === '2' || o.maxiMode === '3') },
        { id: 'maxiCountry', label: 'Country (ISO 3166 number)', kind: 'text', default: '840', help: 'Three digits: 840 is the United States, 826 the United Kingdom, 276 Germany, 356 India.', showIf: (o) => o.type === 'maxicode' && (o.maxiMode === '2' || o.maxiMode === '3') },
        { id: 'maxiService', label: 'Service class', kind: 'text', default: '001', help: 'Three digits set by the carrier.', showIf: (o) => o.type === 'maxicode' && (o.maxiMode === '2' || o.maxiMode === '3') },
        { id: 'qrEc', label: 'Error correction', kind: 'select', default: 'M', choices: [{ value: 'L', label: 'Low (7 %)' }, { value: 'M', label: 'Medium (15 %)' }, { value: 'Q', label: 'Quartile (25 %)' }, { value: 'H', label: 'High (30 %)' }], help: 'Micro QR offers fewer levels at its smallest sizes; a level that does not fit is refused.', showIf: isType('qrcode', 'microqrcode') },
        { id: 'rmqr', label: 'Size (rows x columns)', kind: 'select', default: 'R13x77', choices: RMQR_SIZES.map((v) => ({ value: v, label: v.slice(1).replace('x', ' x ') })), showIf: isType('rectangularmicroqrcode') },
        ...symbolLook],
      run: async ({ opt }) => (await import('./_codesRun')).symbolOutput(String(opt.type), opt.value, opt) },

    { id: 'gs1-barcode', name: 'GS1 barcode',
      help: {
        summary: 'Draws the barcodes of the GS1 system, which carry labelled data rather than one number: GS1-128 for cartons and pallets, GS1 DataBar for fresh food and coupons, GS1 Data Matrix for medicines and medical devices, and GS1 QR. Each piece of data is introduced by an application identifier (AI), a 2 to 4 digit code that says what follows, such as (01) product number, (10) batch, (17) expiry date.',
        steps: [
          'Choose the symbol your trading partner or regulation asks for.',
          'Type the data as application identifiers in brackets, each followed by its value: (01)09521234543213(17)271231(10)ABC123.',
          'Read Details: each identifier is named and its value shown readably (dates as year-month-day, weights with their decimal point).',
          'Download the SVG or PDF for print.',
        ],
        example: { input: '(01)09521234543213(17)271231(10)ABC123', output: '(01) GTIN (product number): 09521234543213\n(17) Expiry date: 2027-12-31\n(10) Batch or lot: ABC123' },
        notes: [
          'The data is checked against the GS1 rules before drawing: unknown identifiers, wrong lengths, a wrong GTIN or SSCC check digit, an impossible date and identifiers that may not appear together are refused with the reason.',
          'Dates are YYMMDD. A day of 00 means the end of the month. Identifiers such as (3103) carry the number of decimal places in their last digit: (3103)000123 is 0.123 kg.',
          'The brackets are not encoded. Variable-length values are closed with the FNC1 separator automatically where the next identifier needs it.',
          'GS1 DataBar Omnidirectional, Truncated, Stacked and Limited hold a GTIN only, written as (01) and 14 digits. Limited needs a GTIN that starts with 0 or 1. Expanded and Expanded Stacked take other identifiers too; "Segments per row" sets how wide the stacked form is.',
          'SSCC-18 takes (00) and 17 digits and adds the check digit, or 18 digits and verifies it.',
          'Details names about 100 common identifiers. One that is valid but not in that list is still drawn and marked as not in the built-in list.',
          'Product and company numbers must be issued by GS1. This tool draws the symbol; it does not allocate numbers.',
        ],
      },
      description: 'GS1-128, SSCC-18, the GS1 DataBar family, GS1 Data Matrix, GS1 QR and GS1 DotCode from application identifiers such as (01)…(17)…(10)…, checked against the GS1 rules.',
      keywords: ['gs1-128', 'ean-128', 'ucc-128', 'application identifier', 'ai', 'gtin', 'sscc', 'databar', 'rss-14', 'gs1 datamatrix', 'gs1 qr', 'batch', 'expiry', 'udi', 'fnc1'],
      options: [
        { id: 'type', label: 'Symbol', kind: 'select', default: 'gs1-128', choices: choicesFor('gs1') },
        { id: 'value', label: 'GS1 data', kind: 'text', multiline: true, default: '(01)09521234543213(17)271231(10)ABC123', help: 'Application identifiers in brackets, each followed by its value.' },
        { id: 'height', label: 'Bar height', kind: 'number', default: 100, min: 20, max: 1200, step: 5, unit: 'px', help: 'Height of the bars in the PNG. On a printed GS1-128 carton label the bars are normally 32 mm tall.', showIf: (o) => LINEAR_GS1.includes(String(o.type)) },
        { id: 'text', label: 'Show the data below the bars', kind: 'toggle', default: true, showIf: (o) => LINEAR_GS1.includes(String(o.type)) },
        { id: 'segments', label: 'Segments per row', kind: 'number', default: 4, min: 2, max: 22, step: 2, help: 'An even number. Fewer segments make a narrower, taller symbol.', showIf: isType('databarexpandedstacked') },
        { id: 'qrEc', label: 'Error correction', kind: 'select', default: 'M', choices: [{ value: 'L', label: 'Low (7 %)' }, { value: 'M', label: 'Medium (15 %)' }, { value: 'Q', label: 'Quartile (25 %)' }, { value: 'H', label: 'High (30 %)' }], showIf: isType('gs1qrcode') },
        ...symbolLook],
      run: async (ctx) => (await import('./_codesRun')).runGs1Barcode(ctx) },

    { id: 'postal-barcode', name: 'Postal barcode',
      help: {
        summary: 'Draws the barcodes that postal services print on envelopes and parcels to sort mail by machine: USPS Intelligent Mail, POSTNET and PLANET, Royal Mail 4-State and Mailmark, PostNL KIX, Australia Post, Japan Post, and Deutsche Post Identcode and Leitcode.',
        steps: [
          'Choose the postal code type and enter the value in the form shown under the Value box for that type.',
          'Download the SVG or PDF and place it on the mail piece at the size the postal service specifies.',
        ],
        example: { input: 'Type USPS POSTNET, value 012345678', output: 'A POSTNET symbol for ZIP+4 01234-5678 with its check digit added' },
        notes: [
          'USPS Intelligent Mail: 20 digits (2-digit barcode identifier whose second digit is 0 to 4, 3-digit service type, 6 or 9-digit mailer ID, then the serial number), followed by the ZIP code as 0, 5, 9 or 11 digits.',
          'POSTNET takes a 5, 9 or 11-digit ZIP code; PLANET takes 11 or 13 digits. Both get their check digit added. USPS replaced them with Intelligent Mail in 2013; use them only for systems that still ask for them.',
          'Royal Mail 4-State (RM4SCC): the postcode without its space followed by the two-character delivery point, in capitals. KIX is the Dutch form of the same code without a check character.',
          'Australia Post: a 2-digit format code (11 standard, 59 customer barcode 2, 62 customer barcode 3, 45 reply paid), the 8-digit delivery point identifier, then customer text for formats 59 and 62.',
          'Identcode takes 11 digits and Leitcode 13; the check digit is added. With 12 or 14 digits it is used as given.',
          'These symbols have exact printed sizes and positions set by each postal service. The drawing is to the standard proportions; check the service’s specification before a mailing.',
          'The Barcode scanner screen in this app does not read 4-state postal codes.',
        ],
      },
      description: 'USPS Intelligent Mail, POSTNET and PLANET, Royal Mail 4-State and Mailmark, PostNL KIX, Australia Post, Japan Post, Deutsche Post Identcode and Leitcode.',
      keywords: ['intelligent mail', 'imb', 'onecode', 'postnet', 'planet', 'rm4scc', 'royal mail', 'mailmark', 'kix', 'australia post', 'japan post', 'identcode', 'leitcode', 'usps', 'zip', '4-state'],
      options: [
        { id: 'type', label: 'Type', kind: 'select', default: 'onecode', choices: choicesFor('postal') },
        { id: 'value', label: 'Value', kind: 'text', default: '0123456709498765432101234567891', help: 'Intelligent Mail: 20 digits then the ZIP code. POSTNET: 5, 9 or 11 digits. Royal Mail and KIX: capitals and digits without spaces. Identcode: 11 digits. Leitcode: 13 digits.' },
        { id: 'mailmark', label: 'Mailmark size', kind: 'select', default: '9', choices: [{ value: '7', label: 'Type 7 (24 x 24 modules)' }, { value: '9', label: 'Type 9 (32 x 32 modules)' }, { value: '29', label: 'Type 29 (16 x 48 modules)' }], showIf: isType('mailmark') },
        { id: 'text', label: 'Show the value below', kind: 'toggle', default: false, showIf: (o) => o.type !== 'mailmark' },
        { id: 'height', label: 'Bar height', kind: 'number', default: 100, min: 20, max: 1200, step: 5, unit: 'px', showIf: isType('identcode', 'leitcode') },
        ...symbolLook],
      run: async ({ opt }) => (await import('./_codesRun')).symbolOutput(String(opt.type), String(opt.value ?? '').trim(), opt) },

    { id: 'barcode-labels', name: 'Label sheet from a list', live: false,
      description: 'Barcodes or QR codes with text, one label per row of a CSV or Excel list, laid out on Avery and A4 label sheets, thermal roll sizes or your own grid, as a print-ready PDF.',
      keywords: ['bulk barcode generator', 'bulk qr code generator', 'barcode labels', 'print barcode labels from excel', 'avery 5160 template', 'avery l7160', 'label sheet', 'address labels from excel', 'mailing labels', 'asset tag qr code generator', 'asset tags', 'thermal label', '50x25', '4x6 label', 'sticker sheet', 'csv to barcode', 'excel to qr'],
      help: {
        summary: 'Turns a list into a sheet of labels to print: each row becomes a label with a barcode or QR code and a few lines of text, placed exactly on an Avery or A4 label sheet, a thermal roll label or a grid you measure yourself. Use it for stock and shelf labels, asset tags, QR stickers and address labels.',
        steps: [
          'Add a CSV, Excel or JSON file, or paste CSV with a header row. Press Sample to see one.',
          'Choose the label sheet. Thermal sizes make one label per page, for label printers such as Zebra, TSC or Brother.',
          'Choose the code type and say what goes in it, such as {sku} or https://example.com/asset/{id}. Leave it empty to use the first column.',
          'Write the text lines, one per line, such as {name} and Price {price}. Leave it empty to print the other columns.',
          'Press Run and download the PDF. Print it at 100 % (Actual size), never Fit to page, so the labels line up.',
        ],
        example: { input: 'sku,name\nSKU-10001,Blue mug\nSKU-10002,Green mug', output: 'A PDF with two labels on the first L7160 sheet: a QR code holding SKU-10001 next to the text "Blue mug", and the same for SKU-10002.' },
        notes: [
          'Placeholders name a column in curly braces: {name}. Capitals, spaces and punctuation in column names are ignored, so {employee id} finds "Employee_ID". {n} is the row number. Filters change a value: {name|upper}, {code|first:6}, {date|date:DD-MM-YYYY}.',
          'Copies prints each row several times. Copies from a column takes the count from that column instead, for example a quantity.',
          'Labels already used on the first sheet: the number of positions to leave blank at the top left, so a partly used sheet can go back in the printer. Positions are counted along each row.',
          'Codes are drawn as vector shapes, so they stay sharp on any printer. Linear barcodes stretch to the label width; keep them wide enough for your scanner (about 0.25 mm per bar or more). A value a code cannot hold, such as letters in an EAN-13, is listed under Problems and that label is left without a code.',
          'Text shrinks to fit the label, down to 4 pt. Characters the built-in fonts do not have print as question marks.',
          'Check the first sheet on plain paper held against a label sheet before printing a whole batch. Printers differ by a millimetre or so; the custom grid lets you adjust the margins.',
          'Everything is made on this device; the list is not uploaded.',
        ],
      },
      inputs: [
        { id: 'data', kind: 'file', accept: '.csv,.tsv,.txt,.xlsx,.xlsm,.xls,.ods,.json', label: 'List (CSV, Excel or JSON)', hint: 'One label per row. The first row names the columns.' },
        { id: 'src', kind: 'code', language: 'csv', label: 'Or paste CSV', sample: SAMPLE_LABELS, placeholder: 'sku,name\nSKU-1,Blue mug' },
      ],
      options: [
        { id: 'template', label: 'Label sheet', kind: 'select', default: 'avery-l7160', choices: [...LABEL_TEMPLATES.map((t) => ({ value: t.id, label: t.label })), { value: 'custom', label: 'Custom grid (measure your sheet)' }] },
        { id: 'page', label: 'Page size', kind: 'select', default: 'a4', choices: [{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'US Letter' }, { value: 'a5', label: 'A5' }, { value: 'legal', label: 'US Legal' }, { value: 'custom', label: 'Custom' }], showIf: (o) => o.template === 'custom' },
        { id: 'pageW', label: 'Page width', kind: 'number', default: 210, min: 10, unit: 'mm', showIf: (o) => o.template === 'custom' && o.page === 'custom' },
        { id: 'pageH', label: 'Page height', kind: 'number', default: 297, min: 10, unit: 'mm', showIf: (o) => o.template === 'custom' && o.page === 'custom' },
        { id: 'cols', label: 'Labels across', kind: 'number', default: 3, min: 1, max: 20, step: 1, showIf: (o) => o.template === 'custom' },
        { id: 'rows', label: 'Labels down', kind: 'number', default: 8, min: 1, max: 40, step: 1, showIf: (o) => o.template === 'custom' },
        { id: 'w', label: 'Label width', kind: 'number', default: 70, min: 5, step: 0.1, unit: 'mm', showIf: (o) => o.template === 'custom' },
        { id: 'h', label: 'Label height', kind: 'number', default: 37, min: 5, step: 0.1, unit: 'mm', showIf: (o) => o.template === 'custom' },
        { id: 'top', label: 'Top margin', kind: 'number', default: 0.5, min: 0, step: 0.1, unit: 'mm', showIf: (o) => o.template === 'custom' },
        { id: 'left', label: 'Left margin', kind: 'number', default: 0, min: 0, step: 0.1, unit: 'mm', showIf: (o) => o.template === 'custom' },
        { id: 'gapX', label: 'Gap between columns', kind: 'number', default: 0, min: 0, step: 0.1, unit: 'mm', showIf: (o) => o.template === 'custom' },
        { id: 'gapY', label: 'Gap between rows', kind: 'number', default: 0, min: 0, step: 0.1, unit: 'mm', showIf: (o) => o.template === 'custom' },
        { id: 'type', label: 'Code', kind: 'select', default: 'qrcode', choices: CODE_TYPES.map(({ value, label }) => ({ value, label })) },
        { id: 'code', label: 'Code value', kind: 'text', default: '', placeholder: '{sku}  (empty: the first column)', help: 'Columns in curly braces. Text around them is kept, for example https://example.com/asset/{id}.', showIf: (o) => o.type !== 'none' },
        { id: 'text', label: 'Text lines', kind: 'text', multiline: true, default: '', placeholder: '{name}\nPrice {price}', help: 'One line per line. Empty: the other columns, up to three.' },
        { id: 'humanText', label: 'Print the value under the bars', kind: 'toggle', default: true, showIf: (o) => !['qrcode', 'datamatrix', 'none'].includes(o.type) },
        { id: 'layout', label: 'Code position', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Automatic' }, { value: 'side', label: 'Code on the left, text on the right' }, { value: 'stack', label: 'Code on top, text below' }], showIf: (o) => o.type !== 'none' },
        { id: 'fontSize', label: 'Text size', kind: 'number', default: 10, min: 4, max: 72, step: 0.5, unit: 'pt', help: 'The largest size; longer text is made smaller to fit.' },
        { id: 'align', label: 'Text alignment', kind: 'select', default: 'center', choices: [{ value: 'center', label: 'Centred' }, { value: 'left', label: 'Left' }] },
        { id: 'bold', label: 'Bold text', kind: 'toggle', default: false },
        { id: 'copies', label: 'Copies of each row', kind: 'number', default: 1, min: 1, max: 1000, step: 1 },
        { id: 'copiesColumn', label: 'Copies from a column', kind: 'text', default: '', placeholder: 'qty  (optional)', help: 'The name of a column holding how many labels each row needs. Overrides Copies.' },
        { id: 'skip', label: 'Labels already used on the first sheet', kind: 'number', default: 0, min: 0, step: 1 },
        { id: 'pad', label: 'Inner margin', kind: 'number', default: 2, min: 0, max: 20, step: 0.5, unit: 'mm', help: 'Blank space kept inside each label edge.' },
        { id: 'outline', label: 'Draw label outlines', kind: 'toggle', default: false, help: 'Thin grey borders: useful on a test print on plain paper, and as cut lines.' },
      ],
      run: async (ctx) => (await import('./_codesRun')).runBarcodeLabels(ctx) },

    { id: 'ean-barcode', name: 'EAN barcode',
      help: {
        summary: 'Draws an EAN barcode, the product code on retail goods in most of the world (also called GTIN). EAN-13 has 13 digits; EAN-8 is a short 8-digit form for small packs. Books use it too, as ISBN.',
        steps: [
          'Type the digits. Leave the last (check) digit off to have it worked out, or include it to have it checked.',
          'Read Details for the check digit, then download the SVG or PDF for print.',
        ],
        example: { input: '590123412345', output: 'Encoded value 5901234123457\nCheck digit 7 (worked out and added for you)' },
        notes: [
          'The check digit is worked out by weighting the digits 3 and 1 in turn from the right, adding them up, and taking what is needed to reach the next multiple of 10.',
          'If the last digit of a full code is wrong you get an error naming the digit it should be, which usually points to a typing mistake.',
          'The length decides the type: 7 or 8 digits make EAN-8, 12 or 13 make EAN-13. Spaces and hyphens are ignored.',
          'Details also says when a number is an ISBN (starts 978 or 979), an ISSN (977) or an in-store code (starts with 2).',
          'To sell in shops, the number has to be issued to you by GS1. This tool only draws it.',
        ],
      },
      description: 'EAN-13 and EAN-8 retail barcodes. The check digit is added if you leave it off and verified if you include it.', keywords: ['ean-13', 'ean-8', 'gtin', 'isbn barcode', 'check digit'],
      options: [{ id: 'value', label: 'Digits', kind: 'text', default: '590123412345', help: '12 or 13 digits for EAN-13, 7 or 8 for EAN-8.' }, ...barOptions],
      run: async (ctx) => (await import('./_codesRun')).runEanBarcode(ctx) },

    { id: 'upc-barcode', name: 'UPC barcode',
      help: {
        summary: 'Draws a UPC barcode, the 12-digit product code used on retail goods in the United States and Canada (UPC-A), or its compressed 8-digit form for small packs (UPC-E).',
        steps: [
          'Type the digits. For UPC-A, enter 11 digits to have the check digit added, or all 12 to have it checked.',
          'For the short form, set Symbol to UPC-E. You can enter the UPC-E digits, or a full UPC-A number to have it shortened.',
        ],
        example: { input: '03600029145', output: 'Encoded value 036000291452\nCheck digit 2 (worked out and added for you)' },
        notes: [
          'UPC-E is not a different number. It is the same UPC-A number with a run of zeros squeezed out, so only numbers with zeros in the right places have one. Details shows the full UPC-A number it stands for.',
          'UPC-E takes 6 digits, 7 (a leading 0 or 1, then 6 digits) or 8 with the check digit.',
          'A UPC-A number is the same as an EAN-13 with a 0 in front. Details shows that form.',
          'To sell in shops, the number has to be issued to you by GS1. This tool only draws it.',
        ],
      },
      description: 'UPC-A barcodes as used on products in North America, or the short UPC-E form, with the check digit added or verified.', keywords: ['upc-a', 'upc-e', 'gtin-12', 'product code', 'check digit'],
      options: [{ id: 'value', label: 'Digits', kind: 'text', default: '03600029145', help: 'UPC-A: 11 digits, or 12 with the check digit. UPC-E: 6, 7 or 8 digits.' },
        { id: 'kind', label: 'Symbol', kind: 'select', default: 'A', choices: [{ value: 'A', label: 'UPC-A' }, { value: 'E', label: 'UPC-E (short form)' }] }, ...barOptions],
      run: async (ctx) => (await import('./_codesRun')).runUpcBarcode(ctx) },
  ],
});
