import { defineTool } from '~/core/types';
import { FILTER_HELP } from '~/tools/_shared/rowFilters';
import { COMPRESS_PRESETS } from './_pages';
import { PATTERNS } from './_redact';

export const pdf = { id: 'file', kind: 'file' as const, accept: '.pdf,application/pdf', label: 'PDF' };

export const PRESETS = COMPRESS_PRESETS;

export default defineTool({
  id: 'pdf-security', name: 'PDF Security and Size', category: 'pdf', icon: 'FileLock2',
  description: 'Password protect (one file or a batch, each with its own password), unlock and restrict PDFs, sign them with a certificate and check signatures, search and redact text, strip metadata and make files smaller, down to a size you choose.',
  keywords: ['pdf', 'password', 'encrypt', 'decrypt', 'permissions', 'compress', 'privacy', 'signature', 'certificate', 'redact'],
  modes: [
    { id: 'pdf-protect', name: 'Protect', description: 'Require a password to open a PDF (AES-256).', keywords: ['encrypt', 'password', 'lock'], runsOn: 'backend',
      inputs: [pdf],
      options: [
        { id: 'user', label: 'Password to open', kind: 'text', placeholder: 'Required' },
        { id: 'owner', label: 'Owner password', kind: 'text', placeholder: 'Optional', help: 'A second password that also allows changing the protection. Defaults to the password above.' },
      ],
      help: {
        summary: 'Encrypts a PDF with AES-256 so that it cannot be opened without the password.',
        steps: [
          'Add the PDF and type the password people will need to open it.',
          'Optionally set a different owner password. It also opens the file and allows the protection to be changed later.',
          'Press Run and download the file ending in -protected.',
        ],
        notes: [
          'A forgotten password cannot be recovered. Keep a note of it, or keep the unprotected original.',
          'A PDF that is already protected is refused; use Change password instead.',
          'Very old PDF readers do not support AES-256 and cannot open the result.',
          'The PDF and the passwords you type are sent to your Devvy backend, which does the work. There is no on-device version: if the backend is not running, the tool stops with "Backend not connected".',
        ],
      },
      run: async (ctx) => (await import('./_securityRun')).runPdfProtect(ctx) },

    { id: 'pdf-unlock', name: 'Unlock', description: 'Remove the password and restrictions from a PDF you can open.', keywords: ['decrypt', 'remove password'], runsOn: 'backend',
      inputs: [pdf],
      options: [{ id: 'password', label: 'Current password', kind: 'text', placeholder: 'Leave empty if the PDF opens without one', help: 'PDFs that open freely but block printing or copying need no password here.' }],
      help: {
        summary: 'Removes the password and any limits on printing, copying or editing, giving an ordinary PDF. You must be able to open the file: this does not find out unknown passwords.',
        steps: [
          'Add the PDF.',
          'Type the current password if one is needed to open it. Leave the box empty for a PDF that opens freely but blocks printing or copying.',
          'Press Run and download the file ending in -unlocked.',
        ],
        notes: [
          'Unlock only documents you have the right to use without restrictions.',
          'The PDF and the passwords you type are sent to your Devvy backend, which does the work. There is no on-device version: if the backend is not running, the tool stops with "Backend not connected".',
        ],
      },
      run: async (ctx) => (await import('./_securityRun')).runPdfUnlock(ctx) },

    { id: 'pdf-restrict', name: 'Restrict', description: 'Let anyone open the PDF but limit printing, copying and editing.', keywords: ['permissions', 'no print', 'no copy'], runsOn: 'backend',
      inputs: [pdf],
      options: [
        { id: 'owner', label: 'Owner password', kind: 'text', placeholder: 'Required', help: 'Needed later to lift the restrictions.' },
        { id: 'print', label: 'Allow printing', kind: 'toggle', default: true },
        { id: 'copy', label: 'Allow copying text and images', kind: 'toggle', default: false },
        { id: 'modify', label: 'Allow editing the content', kind: 'toggle', default: false },
        { id: 'annotate', label: 'Allow comments and annotations', kind: 'toggle', default: false },
        { id: 'forms', label: 'Allow filling in forms', kind: 'toggle', default: true },
        { id: 'assemble', label: 'Allow inserting, deleting and rotating pages', kind: 'toggle', default: false },
        { id: 'user', label: 'Password to open', kind: 'text', placeholder: 'Optional', help: 'Leave empty so anyone can open the PDF.' },
        { id: 'password', label: 'Current password', kind: 'text', placeholder: 'Only if the PDF is already protected' },
      ],
      help: {
        summary: 'Lets anyone open the PDF but switches off chosen actions such as printing, copying text or editing. The owner password is needed to lift the limits later.',
        steps: [
          'Add the PDF and type an owner password.',
          'Turn on the actions you want to allow and turn off the rest.',
          'Optionally add a password to open, and give the current password if the PDF is already protected.',
          'Press Run and download the file ending in -restricted.',
        ],
        notes: [
          'Restrictions are honoured by well-behaved PDF readers but are not strong protection. Anyone who can open the file can still retype or photograph it, and some software ignores the limits.',
          'Screen readers keep access to the text even when copying is turned off.',
          'If you set a password to open, it must differ from the owner password.',
          'The file is encrypted with AES-256.',
          'A forgotten password cannot be recovered. Keep a note of it, or keep the unprotected original.',
          'The PDF and the passwords you type are sent to your Devvy backend, which does the work. There is no on-device version: if the backend is not running, the tool stops with "Backend not connected".',
        ],
      },
      run: async (ctx) => (await import('./_securityRun')).runPdfRestrict(ctx) },

    { id: 'pdf-change-password', name: 'Change password', description: 'Replace the password of a protected PDF.', runsOn: 'backend',
      inputs: [pdf],
      options: [
        { id: 'old', label: 'Current password', kind: 'text' },
        { id: 'next', label: 'New password', kind: 'text', placeholder: 'Required' },
        { id: 'owner', label: 'New owner password', kind: 'text', placeholder: 'Optional', help: 'Defaults to the new password.' },
      ],
      help: {
        summary: 'Replaces the password of a protected PDF with a new one.',
        notes: [
          'You need the current password.',
          'Limits on printing, copying or editing in the old file are not carried over: anyone with the new password can use the file fully. Run Restrict afterwards if you need them.',
          'A forgotten password cannot be recovered. Keep a note of it, or keep the unprotected original.',
          'The PDF and the passwords you type are sent to your Devvy backend, which does the work. There is no on-device version: if the backend is not running, the tool stops with "Backend not connected".',
        ],
      },
      run: async (ctx) => (await import('./_securityRun')).runPdfChangePassword(ctx) },

    { id: 'pdf-sign-certificate', name: 'Sign with certificate', runsOn: 'backend', keywords: ['digital signature', 'p12', 'pfx', 'pkcs12', 'pades', 'certificate', 'timestamp', 'sign pdf'],
      description: 'Add a certificate signature (PAdES) to a PDF with a .p12 or .pfx certificate. It proves the file has not changed since it was signed.',
      inputs: [pdf, { id: 'cert', kind: 'file', accept: '.p12,.pfx,application/x-pkcs12', label: 'Certificate (.p12 or .pfx)' }],
      options: [
        { id: 'password', label: 'Certificate password', kind: 'text', placeholder: 'The password of the .p12 or .pfx file', help: 'Sent to your Devvy backend with the certificate for this one signing. Neither is stored or written to any log.' },
        { id: 'name', label: 'Name to show', kind: 'text', placeholder: 'Optional. Defaults to the name in the certificate' },
        { id: 'reason', label: 'Reason', kind: 'text', placeholder: 'Optional, for example Approved' },
        { id: 'location', label: 'Location', kind: 'text', placeholder: 'Optional, for example Pune' },
        { id: 'tsa', label: 'Timestamp server', kind: 'text', placeholder: 'Optional, https://...', help: 'The address of an RFC 3161 timestamp server, often given by whoever issued your certificate. With one, the signature also proves when it was made, from the server\'s clock instead of this computer\'s. The server receives a fingerprint of the signature, not the document.' },
        { id: 'visible', label: 'Show a signature box on a page', kind: 'toggle', default: false, help: 'Without it the signature is invisible on the pages and shows only in the reader\'s signature panel. To place the box by dragging, use Certificate in PDF Studio.' },
        { id: 'page', label: 'Page', kind: 'number', default: 1, min: 1, showIf: (o) => !!o.visible },
        { id: 'x', label: 'From the left edge', kind: 'number', default: 20, min: 0, unit: 'mm', showIf: (o) => !!o.visible },
        { id: 'y', label: 'From the top edge', kind: 'number', default: 20, min: 0, unit: 'mm', showIf: (o) => !!o.visible },
        { id: 'w', label: 'Width', kind: 'number', default: 70, min: 8, unit: 'mm', showIf: (o) => !!o.visible },
        { id: 'h', label: 'Height', kind: 'number', default: 25, min: 4, unit: 'mm', showIf: (o) => !!o.visible },
        { id: 'pdfPassword', label: 'PDF password', kind: 'text', placeholder: 'Only if the PDF is protected' },
      ],
      help: {
        summary: 'Signs a PDF with a digital certificate. Unlike a drawn signature, this is a cryptographic seal: any PDF reader can check that the file has not been changed since signing and see which certificate signed it. The signature follows the PAdES standard used for electronic signatures in the EU and elsewhere.',
        steps: [
          'Add the PDF and your certificate file (.p12 or .pfx, also called PKCS#12), and type the certificate\'s password.',
          'Optionally add a name, reason and location, and the address of a timestamp server.',
          'For a signature that shows on a page, turn on the signature box and give its page, position and size. To place it by dragging, open the PDF in PDF Studio and choose Certificate.',
          'Press Run and download the file ending in -signed. Check it with Verify signatures.',
        ],
        notes: [
          'The PDF, the certificate file and its password are sent to your Devvy backend, which signs the file with pyHanko. They are held in memory for that one request, are not written to disk, kept or logged. There is no on-device version: without the backend the tool stops with "Backend not connected".',
          'Whether other people\'s readers show the signer as trusted depends on the certificate. One issued by a recognised certificate authority is trusted; a self-signed or test certificate shows as "validity unknown" or "not verified", because anyone can make one. The Result tab says which kind yours is.',
          'No certificate? Create a test certificate makes a self-signed one for trying this out. It is not trusted by others.',
          'The signature is added to the end of the file without rewriting it, so signatures already on the PDF stay valid. Sign last: editing the file afterwards, other than adding more signatures or filling form fields, makes the signature show as invalid.',
          'Without a timestamp server the level is PAdES B-B and the time comes from the backend\'s own clock. With one it is PAdES B-T. Long-term validation data (B-LT, B-LTA) is not added.',
          'On a page that is stored rotated, the signature box is placed where you ask but its text follows the page\'s own direction.',
        ],
      },
      run: async (ctx) => (await import('./_securityRun')).runPdfSignCertificate(ctx) },

    { id: 'pdf-verify-signatures', name: 'Verify signatures', runsOn: 'backend', keywords: ['check signature', 'validate', 'digital signature', 'signed pdf', 'certificate', 'tampered', 'integrity'],
      description: 'Check the certificate signatures in a PDF: who signed, when, whether the document was changed afterwards, and whether the signer is trusted.',
      inputs: [pdf, { id: 'roots', kind: 'file', accept: '.pem,.crt,.cer,.der', multiple: true, label: 'Trusted root certificates (optional)', hint: 'PEM or DER files of certificate authorities you trust' }],
      options: [
        { id: 'system', label: 'Also trust this computer\'s certificate store', kind: 'toggle', default: true, help: 'The certificate authorities trusted by the operating system where the Devvy backend runs. Turn off to trust only the root certificates you add here.' },
        { id: 'password', label: 'PDF password', kind: 'text', placeholder: 'Only if the PDF is protected' },
      ],
      help: {
        summary: 'Reads every certificate signature in a PDF and reports, for each one, who signed it, when, whether the document was changed after signing, and whether the signer\'s identity can be trusted.',
        steps: [
          'Add the signed PDF and press Run.',
          'Read the Summary tab first, then the tab for each signature.',
          'To check a signer that your computer does not already trust, add the root certificate of their certificate authority and run again.',
        ],
        notes: [
          'Integrity and trust are separate. Integrity: the signed content has not been altered. Trust: the certificate chains to a root you trust, so the name in it means something. A signature can be intact and still untrusted.',
          'Trust is not established without a trusted root. A self-signed or test certificate always shows "Trust is not established": it proves the file is unchanged since signing, but not who signed it, because anyone can make such a certificate.',
          'Changes after signing are reported in three grades: none; changes that signing allows (filling form fields, adding further signatures or timestamps); and changes that it does not allow, which are shown as a problem. If the signed bytes themselves were altered the signature is reported as broken.',
          'The signing time is proof only when it comes from a timestamp server. Otherwise it is whatever the signer\'s computer clock said.',
          'Revocation is not checked: the check works offline and does not ask the issuer whether a certificate has been withdrawn since.',
          'A drawn or typed signature placed as a picture is not a certificate signature and is not listed here.',
          'The PDF is sent to your Devvy backend, which checks it with pyHanko. There is no on-device version.',
        ],
      },
      run: async (ctx) => (await import('./_securityRun')).runPdfVerifySignatures(ctx) },

    { id: 'pdf-test-certificate', name: 'Create a test certificate', runsOn: 'backend', keywords: ['self-signed', 'p12', 'pfx', 'pkcs12', 'make certificate', 'try signing'],
      description: 'Make a self-signed certificate (.p12) for trying out certificate signing. It is not trusted by other people.',
      options: [
        { id: 'name', label: 'Name in the certificate', kind: 'text', default: 'Test Signer' },
        { id: 'password', label: 'Password for the certificate file', kind: 'text', placeholder: 'At least 4 characters', help: 'You will need it each time you sign with this certificate.' },
        { id: 'days', label: 'Valid for', kind: 'number', default: 365, min: 1, max: 3650, unit: 'days' },
      ],
      help: {
        summary: 'Makes a self-signed certificate and private key in one password-protected .p12 file, so you can try Sign with certificate without buying a certificate.',
        steps: ['Type a name and a password.', 'Press Run and download test-certificate.p12.', 'Use the file and the password in Sign with certificate, or with Certificate in PDF Studio.'],
        notes: [
          'Not trusted by others. Anyone can make a certificate like this with any name in it, so a PDF reader will show signatures made with it as "validity unknown" or "signer not verified". It still proves that the file has not changed since it was signed.',
          'For signatures that other people\'s software accepts, get a certificate from a recognised certificate authority or your organisation.',
          'The certificate is made on your Devvy backend (RSA 2048-bit, SHA-256) and returned as a file. Nothing is kept there: if you lose the file or its password, make a new one.',
        ],
      },
      run: async (ctx) => (await import('./_securityRun')).runPdfTestCertificate(ctx) },

    { id: 'pdf-search-redact', name: 'Search and redact', usesBackendWhenAvailable: true, keywords: ['find and redact', 'remove text', 'black out', 'emails', 'phone numbers', 'card numbers', 'pattern', 'regex', 'true redaction', 'sanitize'],
      description: 'Find every occurrence of words, phrases or patterns such as email addresses, phone numbers and card numbers, review the list, then remove them from the PDF. '
        + 'The Devvy backend takes the text out of the file and keeps the rest of the page as real text; this device alone turns each affected page into a picture.',
      inputs: [pdf],
      options: [
        { id: 'terms', label: 'Words or phrases, one per line', kind: 'text', multiline: true, placeholder: 'Jane Doe\nProject Falcon' },
        { id: 'email', label: 'Email addresses', kind: 'toggle', default: false },
        { id: 'phone', label: 'Phone numbers', kind: 'toggle', default: false, help: PATTERNS.phone.hint + '. Other long numbers written with spaces or dashes can match too, so review the list.' },
        { id: 'card', label: 'Card numbers', kind: 'toggle', default: false, help: PATTERNS.card.hint + '.' },
        { id: 'ssn', label: 'US social security numbers', kind: 'toggle', default: false },
        { id: 'iban', label: 'IBAN account numbers', kind: 'toggle', default: false },
        { id: 'date', label: 'Dates written in digits', kind: 'toggle', default: false, help: PATTERNS.date.hint + '.' },
        { id: 'regex', label: 'Pattern (regular expression)', kind: 'text', placeholder: 'INV-\\d{6}', help: 'For anything with a fixed shape, such as invoice or case numbers.' },
        { id: 'case', label: 'Match capitals exactly', kind: 'toggle', default: false },
        { id: 'whole', label: 'Whole words only', kind: 'toggle', default: false, help: 'So that "art" does not match inside "party".' },
        { id: 'pages', label: 'Pages', kind: 'text', placeholder: 'All pages', help: 'Leave empty for every page, or list pages such as 1-3, 7, 10-.' },
        { id: 'apply', label: 'Apply the redactions', kind: 'toggle', default: false, help: 'Off: only list what was found, so that you can review it. On: make the redacted PDF.' },
        { id: 'engine', label: 'Method', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Remove text (backend), else picture' }, { value: 'backend', label: 'Remove text: Devvy backend only' }, { value: 'device', label: 'Page becomes a picture: this device' }],
          help: 'Remove text takes the covered letters out of the file and leaves the rest of the page selectable. Page becomes a picture replaces each affected page with an image of itself, which also removes the content but loses the selectable text of that page.' },
        { id: 'strip', label: 'Also remove metadata (title, author, XMP)', kind: 'toggle', default: false },
        { id: 'layers', label: 'Also remove hidden layers', kind: 'toggle', default: false, help: 'Deletes the content of layers that are switched off, which a reader could switch back on. Needs the Devvy backend.' },
      ],
      help: {
        summary: 'Finds text throughout a PDF and removes it for good. First it lists every match so that you can review them; when you turn on Apply, each match is covered with a black box and the text underneath is removed from the file itself, not just hidden.',
        steps: [
          'Add the PDF. Type the words or phrases to remove, one per line, and turn on any ready-made patterns.',
          'Read the Matches tab: page, what was found and where. Adjust the search until the list is what you want removed.',
          'Turn on Apply the redactions and download the file ending in -redacted.',
          'Open the result and search it for the words, to see for yourself that they are gone.',
        ],
        notes: [
          'With the Devvy backend (pikepdf and qpdf): the PDF is uploaded to it. Under each box the letters are deleted from the page content, pictures are cropped so the covered part is painted over, vector shapes wholly inside are deleted, and links, comments and form fields are removed. The rest of the page stays real text that can be selected and searched. After editing, the page is read back as a text extractor would read it; if any covered letter is still found, the page is not trusted and is turned into a picture instead.',
          'A page the backend cannot edit safely is replaced with a 200 DPI picture of itself with the boxes painted in, and the Result tab names the page and the reason. This happens for text in legacy Asian or vertical encodings, fonts without size information, pictures stored as stencils or in formats that cannot be rewritten (such as JBIG2 or JPEG 2000 with unusual colour), and damaged page content.',
          'Without the backend: Best available falls back to this device, which cannot edit page content. Every page with a match is replaced with a picture, so its covered content is gone but so is its selectable text. The search on this device estimates where a match sits from the width of its line, so the boxes are made slightly larger.',
          'When any page is replaced with a picture the file is rebuilt, and bookmarks, fillable form fields and attachments are not kept. When the backend edits every page, they are kept.',
          'What the search can miss: text inside pictures and scans (run OCR first, or draw boxes by hand in PDF Studio), text that the PDF stores in an order different from how it reads, and words broken by a hyphen at a line end. Phrases are matched across a line break. Always review the list.',
          'Card numbers are listed only when their check digit is valid, which filters out most other long numbers. Phone numbers are 7 to 15 digits with common separators and will also match other numbers of that shape.',
          'Not searched: bookmarks, attachments, form field names and the file name. Remove metadata clears the title, author and XMP block. A certificate signature on the file stops being valid once the file is changed.',
          'To choose areas by eye, or to drop individual matches before applying, use Redact in PDF Studio: Mark matches there makes each match a box you can delete.',
        ],
      },
      run: async (ctx) => (await import('./_securityRun')).runPdfSearchRedact(ctx) },

    { id: 'pdf-remove-metadata', name: 'Remove metadata', description: 'Strip the title, author, software names, dates and hidden XMP data.', keywords: ['privacy', 'clean', 'strip', 'exif', 'xmp'],
      inputs: [pdf],
      options: [{ id: 'deep', label: 'Also remove editing-app private data and page thumbnails', kind: 'toggle', default: true, help: 'Design and office apps can store their own working data and small page previews in a PDF. Neither is needed to view or print it.' }],
      help: {
        summary: 'Removes the information a PDF carries about itself: title, author, the software that made it, creation and change dates, and XMP metadata (a hidden block of descriptive data). Use it before sharing a file publicly.',
        notes: [
          'The Removed tab lists what was found and taken out.',
          'This does not touch what is on the pages. Names in the text, comments, attachments and data inside embedded photos all stay. To remove visible content, use Search and redact, or Redact in PDF Studio.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_securityRun')).runPdfRemoveMetadata(ctx) },

    { id: 'pdf-compress', name: 'Compress', usesBackendWhenAvailable: true, keywords: ['reduce size', 'shrink', 'optimize', 'smaller', 'downsample', 'screen', 'ebook', 'print', 'linearize', 'fast web view', 'pdf/a', 'pdfa', 'archive'],
      description: 'Make a PDF smaller: pictures are downsampled to the chosen resolution and re-encoded, page content is repacked and unused data removed. '
        + 'The Devvy backend handles every image type and removes duplicates; this device handles JPEG and plain lossless images.',
      inputs: [pdf],
      options: [
        { id: 'preset', label: 'Quality', kind: 'select', default: 'ebook', choices: [...Object.entries(PRESETS).map(([value, p]) => ({ value, label: p.label })), { value: 'custom', label: 'Custom' }],
          help: 'The resolution is what a picture keeps at the size it is shown on the page. Pictures already below it are not enlarged.' },
        { id: 'dpi', label: 'Picture resolution', kind: 'number', default: 120, min: 36, max: 600, step: 10, unit: 'DPI', showIf: (o) => o.preset === 'custom' },
        { id: 'quality', label: 'JPEG quality', kind: 'range', default: 65, min: 10, max: 95, unit: '%', help: 'Lower gives a smaller file with more visible blur and blockiness in pictures.', showIf: (o) => o.preset === 'custom' },
        { id: 'grayscale', label: 'Convert pictures to grayscale', kind: 'toggle', default: false, help: 'Removes colour from the pictures for a further saving. Coloured text and drawings are not changed.' },
        { id: 'strip', label: 'Remove metadata (title, author, XMP, thumbnails)', kind: 'toggle', default: false },
        { id: 'linearize', label: 'Fast web view (linearise)', kind: 'toggle', default: false, help: 'Arranges the file so a browser can show the first page before the whole file has downloaded. Useful for PDFs served from a website. Done on the Devvy backend only; it adds a little to the size.' },
        { id: 'engine', label: 'Compress with', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Best available' }, { value: 'backend', label: 'Devvy backend' }, { value: 'device', label: 'This device only' }],
          help: 'Best available uses the backend when it is running and this device otherwise. The file never leaves your machine unless your backend is hosted elsewhere.' },
        { id: 'lossless', label: 'Also convert lossless pictures to JPEG', kind: 'toggle', default: true, help: 'Big savings for scans and photos. Turn off to keep screenshots and line art pixel-exact.', showIf: (o) => o.engine === 'device' },
        { id: 'rebuild', label: 'Drop unused data (also drops bookmarks and form fields)', kind: 'toggle', default: false, showIf: (o) => o.engine === 'device' },
      ],
      help: {
        summary: 'Makes a PDF smaller, mostly by reducing its pictures: each one is scaled down to the chosen resolution for the size it is shown at, and saved again as JPEG. Use it to get a file under an email or upload limit.',
        steps: [
          'Pick a quality: Screen for the smallest file, Ebook for a balance, Print to keep pictures sharp on paper.',
          'Leave Compress with on Best available, or choose where the work is done.',
          'Compare Before and After in the Result tab, then download the file ending in -compressed.',
        ],
        notes: [
          'DPI (dots per inch) here is how many picture pixels are kept per inch of page. Pictures already below the target are left alone.',
          'This is lossy: picture detail that is removed cannot be brought back, so keep the original. Text and line drawings stay sharp at every setting.',
          'On the backend: every image type is handled, including pictures with transparency; page content is repacked; duplicate and unused data is removed. Then qpdf packs the file: objects go into compressed object streams, Flate data is squeezed at the highest level, and fonts and pictures that no page uses are dropped. The PDF is uploaded to the backend. The Result tab names the engines that produced the file you got, for example "Devvy backend (pypdf, Pillow and qpdf)".',
          'Fast web view (linearise) reorders the file so that the first page can be shown while the rest is still downloading. It needs the backend and makes the file slightly larger; turn it on for PDFs that are opened from a website.',
          'Ghostscript is not part of Devvy (its licence, AGPL, does not allow it to be shipped with this app). If you have installed it yourself where the backend runs, a plain preset also tries it and the smaller result is returned.',
          'PDF/A conversion is not offered. PDF/A is the archival form of PDF: fonts embedded, colours tied to a colour profile, no encryption or scripts. Converting an existing file to it reliably means re-rendering fonts and colours, which needs Ghostscript or a commercial engine, and Devvy includes neither. A file that is already PDF/A keeps its PDF/A marker through compression only when its pictures are left untouched.',
          'On this device: only ordinary JPEG pictures and plainly stored lossless pictures are re-encoded. One-bit scans, CMYK JPEGs, colour-keyed and very small pictures are left as they are, and duplicates are not merged, so the saving is usually smaller. Each picture is decoded and re-encoded in the browser, which can be slow on large scans. Bookmarks and form fields are kept unless you turn on Drop unused data.',
          'When the backend is offline: Best available switches to this device without asking, and the Result tab shows "Compressed with: This device". Choosing Devvy backend stops with "Backend not connected". The two device-only options can be changed only while This device only is selected; in the automatic fallback their current values apply (by default lossless pictures are converted and unused data is kept).',
          'If the result would not be smaller, no file is made and the result says the PDF is already compact.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_securityRun')).runPdfCompress(ctx) },

    { id: 'pdf-compress-target', name: 'Compress to a size', usesBackendWhenAvailable: true, live: false,
      description: 'Make a PDF smaller than a size you choose, such as under 1 MB or 200 KB for an upload portal: stronger settings are tried until the file fits, keeping the best quality that does.',
      keywords: ['compress pdf to 1mb', 'compress pdf to 100kb', 'compress pdf to 200kb', 'compress pdf to 2mb', 'compress pdf under', 'reduce pdf size to', 'target size', 'portal upload', 'kb', 'mb'],
      inputs: [pdf],
      options: [
        { id: 'target', label: 'Make it smaller than', kind: 'number', default: 1, min: 0.01, step: 0.1 },
        { id: 'unit', label: 'Unit', kind: 'select', default: 'mb', choices: [{ value: 'mb', label: 'MB' }, { value: 'kb', label: 'KB' }] },
        { id: 'grayscale', label: 'Allow grayscale pictures if needed', kind: 'toggle', default: false, help: 'When colour pictures at the lowest quality are still too big, try them in grayscale too.' },
        { id: 'strip', label: 'Remove metadata (title, author, XMP, thumbnails)', kind: 'toggle', default: true },
        { id: 'engine', label: 'Compress with', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Best available' }, { value: 'backend', label: 'Devvy backend' }, { value: 'device', label: 'This device only' }],
          help: 'Best available uses the backend when it is running and this device otherwise.' },
      ],
      help: {
        summary: 'Shrinks a PDF to fit under a size limit, such as the 1 MB, 500 KB or 200 KB that government, exam, visa and job portals ask for. It tries picture settings from gentle to strong and gives you the best-looking file that fits.',
        steps: ['Add the PDF.', 'Enter the limit, such as 1 MB or 200 KB.', 'Press Run. The Result tab shows the size reached, the setting used and how many tries it took. Download the file ending in -under-1MB (or your limit).'],
        notes: [
          'It reuses Compress: each try scales pictures down to a resolution (150 DPI down to 40 DPI) and saves them as JPEG at a lower quality. A binary search over the steps finds the gentlest one that fits in a few tries.',
          'Only pictures can be squeezed this way. A PDF that is mostly text, fonts or vector drawings may not get much smaller; if the limit cannot be reached you still get the smallest file found, with a note. Split by size in PDF Organise can then cut it into parts under the limit.',
          'MB and KB are counted as portals and Windows count them: 1 KB is 1,024 bytes and 1 MB is 1,024 KB.',
          'On the Devvy backend every picture type is handled; on this device only JPEG and plain lossless pictures are re-encoded, so the backend usually gets further. The Result tab names the engine.',
          'Password-protected PDFs must be unlocked first.',
        ],
      },
      run: async (ctx) => (await import('./_securityRun')).runPdfCompressTarget(ctx) },

    { id: 'pdf-protect-bulk', name: 'Protect each file from a list', runsOn: 'backend',
      description: 'Password-protect many PDFs at once, each with its own password made from a row of a CSV or Excel list, such as the employee PAN or date of birth (AES-256).',
      keywords: ['password protect multiple pdf', 'bulk pdf password', 'different password for each pdf', 'payslip password', 'pan password', 'date of birth password', 'ddmmyyyy', 'batch encrypt pdf', 'aes-256', 'form 16 password'],
      inputs: [
        { id: 'files', kind: 'file', accept: '.pdf,application/pdf', multiple: true, label: 'PDFs', hint: 'For example the files from Split by text' },
        { id: 'list', kind: 'file', accept: '.csv,.tsv,.txt,.xlsx,.xlsm,.xls,.ods,.json', label: 'List (CSV, Excel or JSON)', hint: 'One row per file, with the values the passwords are made from' },
        { id: 'src', kind: 'code', language: 'csv', label: 'Or paste the list as CSV', sample: 'file,employee_id,name,pan,dob\n1001.pdf,1001,Asha Rao,ABCPR1234K,1990-03-12\n1002.pdf,1002,Vikram Shah,BCDPS2345L,14/07/1988' },
      ],
      options: [
        { id: 'by', label: 'Match files to rows', kind: 'select', default: 'name', choices: [{ value: 'name', label: 'By a column holding the file name or ID' }, { value: 'order', label: 'In order (first file, first row)' }] },
        { id: 'column', label: 'Column with the file name or ID', kind: 'text', default: '', placeholder: 'file  (empty: found for you)', showIf: (o) => o.by !== 'order',
          help: 'A value may be the whole file name (1001.pdf or 1001) or a word in it: 1001 finds payslip-1001-march.pdf.' },
        { id: 'password', label: 'Password', kind: 'text', default: '', placeholder: '{pan|upper}', help: `Columns in curly braces, with filters: {dob|date:DDMMYYYY}, {name|upper|first:4}{dob|date:DDMM}. ${FILTER_HELP}` },
        { id: 'owner', label: 'Owner password', kind: 'text', secret: true, placeholder: 'Optional, the same for every file', help: 'A second password that also opens the files and allows the protection to be changed. Each file\'s own password is used when empty. Not saved with the tab.' },
        { id: 'show', label: 'Show the passwords in the report', kind: 'toggle', default: false, help: 'Off: each password is shown as its first and last character, so you can check it was made without it being on screen.' },
      ],
      help: {
        summary: 'Locks a batch of PDFs, such as payslips or Form 16 certificates, so that each one opens only with its own password, made from that person\'s row in a list: their PAN, date of birth, employee ID or a mix. Encryption is AES-256.',
        steps: [
          'Add the PDFs and the list (CSV, Excel or JSON), or paste the list. Press Sample to see one.',
          'Choose how files are matched to rows: by a column holding the file name or an ID that appears in it, or simply in order.',
          'Write the password pattern, such as {pan|upper} or {dob|date:DDMMYYYY}, or {name|upper|first:4}{dob|date:DDMM} for the common "first four letters of the name and day and month of birth".',
          'Press Run. Check the Report tab, then download all files as a ZIP. Each file keeps its name.',
        ],
        example: { input: 'File 1001.pdf, row: file=1001.pdf, dob=1990-03-12. Password: {dob|date:DDMMYYYY}', output: '1001.pdf, which opens with 12031990' },
        notes: [
          'Dates are read from 1990-03-12, 12/03/1990, 12-03-1990, 12.03.1990, 12 Mar 1990 and Excel dates. Dates with slashes or dashes are read day first; a date such as 03/25/1990, which cannot be day first, is read month first.',
          'A file that matches no row, or more than one, is not protected and is listed in the Report with the reason. A row that makes an empty password is refused.',
          'Files that are already password protected are refused; unlock them first.',
          'pdf-lib, which does the other PDF work on this device, cannot encrypt. The PDFs, the list values used and the passwords are sent to your Devvy backend, which encrypts each file with pypdf (AES-256) and keeps nothing. If the backend is not running, the tool stops with "Backend not connected".',
          'Very old PDF readers do not support AES-256. A forgotten password cannot be recovered, so keep the list.',
        ],
      },
      run: async (ctx) => (await import('./_securityRun')).runPdfProtectBulk(ctx) },
  ],
});
