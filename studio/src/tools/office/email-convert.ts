import { defineTool, type ToolAlias } from '~/core/types';

const pair = (id: string, name: string, mode: string, opt: Record<string, string>, keywords: string[] = []): ToolAlias => ({ id, name, mode, opt, nameOnly: true, keywords: [name.toLowerCase(), ...keywords] });

export default defineTool({
  id: 'email-convert', name: 'Email Converter', category: 'office', icon: 'Mails',
  description: 'Save emails (.eml and Outlook .msg) as PDF or HTML with their attachments in a ZIP, and open MBOX mailboxes: list, search, read and export messages as EML files, one PDF or CSV.',
  keywords: ['eml', 'msg', 'outlook', 'email to pdf', 'mbox', 'mailbox', 'gmail takeout', 'thunderbird', 'apple mail', 'archive email', 'attachments'],
  aliases: [
    pair('eml-to-pdf', 'EML to PDF', 'email-to-pdf', { to: 'pdf' }, ['save email as pdf', 'print email']),
    pair('msg-to-pdf', 'MSG to PDF', 'email-to-pdf', { to: 'pdf' }, ['outlook msg to pdf', 'outlook email to pdf']),
    pair('eml-to-html', 'EML to HTML', 'email-to-pdf', { to: 'html' }, []),
    pair('msg-to-html', 'MSG to HTML', 'email-to-pdf', { to: 'html' }, ['open msg file']),
    pair('mbox-viewer', 'MBOX viewer', 'mbox-viewer', {}, ['open mbox', 'read mbox', 'gmail takeout mbox']),
    pair('mbox-to-csv', 'MBOX to CSV', 'mbox-viewer', { export: 'csv' }, ['mailbox to spreadsheet']),
    pair('mbox-to-eml', 'MBOX to EML', 'mbox-viewer', { export: 'eml' }, ['split mbox']),
    pair('mbox-to-pdf', 'MBOX to PDF', 'mbox-viewer', { export: 'pdf' }, ['print mailbox']),
  ],
  modes: [
    { id: 'email-to-pdf', name: 'Email to PDF or HTML', live: false, usesBackendWhenAvailable: true,
      description: 'Save an .eml or Outlook .msg message as a PDF or a web page with its header, body and pictures, and its attachments in a ZIP.',
      keywords: ['eml to pdf', 'msg to pdf', 'outlook to pdf', 'email to pdf', 'save email', 'email archive', 'legal hold', 'attachments zip'],
      bulk: { input: 'files', output: 'files', target: 'file' },
      inputs: [{ id: 'file', kind: 'file', accept: '.eml,.msg,.mht,message/rfc822,application/vnd.ms-outlook', label: 'Email (.eml or .msg)' }],
      options: [
        { id: 'to', label: 'Save as', kind: 'select', default: 'pdf', choices: [{ value: 'pdf', label: 'PDF' }, { value: 'html', label: 'HTML web page' }] },
        { id: 'headers', label: 'Show From, To, Date and Subject', kind: 'toggle', default: true },
        { id: 'attachments', label: 'Attachments as a ZIP', kind: 'toggle', default: true },
      ],
      help: {
        summary: 'Keeps an email in a form anyone can open: a PDF or a single web page with the sender, recipients, date and subject at the top, the message as it was written, and the pictures in it. Attached files are saved beside it in a ZIP.',
        notes: [
          'Both the standard .eml (MIME) format and Outlook\'s .msg are read, including Outlook messages written in rich text (RTF).',
          'Scripts never run and nothing is loaded from the internet: pictures that the message links to on the web are left out, and pictures attached to the message are shown.',
          'The PDF is printed by the Devvy engine\'s browser when the desktop app is running (real, selectable text) and drawn as page pictures otherwise. The HTML web page is always made on this device.',
          'To inspect headers, authentication results and the delivery path, use Email Tools.',
        ],
      },
      run: async (ctx) => (await import('./_emailConvert')).runEmailToDoc(ctx) },

    { id: 'mbox-viewer', name: 'MBOX viewer', live: false, usesBackendWhenAvailable: true,
      description: 'Open an MBOX mailbox (Gmail Takeout, Thunderbird, Apple Mail): list and search its messages, read one, and export them as EML files, one PDF or CSV.',
      keywords: ['mbox', 'mbox viewer', 'open mbox', 'gmail takeout', 'thunderbird export', 'mailbox', 'mbox to eml', 'mbox to pdf', 'mbox to csv', 'search email archive'],
      inputs: [{ id: 'file', kind: 'file', accept: '.mbox,.mbx,.mbs,application/mbox', label: 'Mailbox (.mbox)', hint: 'Files without an extension (Thunderbird keeps them like that) can be renamed to .mbox.' }],
      options: [
        { id: 'search', label: 'Search', kind: 'text', default: '', placeholder: 'Words in the sender, recipients, subject, text or attachment names' },
        { id: 'sort', label: 'Order', kind: 'select', default: 'file', choices: [{ value: 'file', label: 'As in the file' }, { value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' }] },
        { id: 'open', label: 'Open message number', kind: 'number', default: 0, min: 0, help: 'The number in the # column. 0 shows only the list.' },
        { id: 'export', label: 'Export', kind: 'select', default: 'none', choices: [{ value: 'none', label: 'Nothing' }, { value: 'eml', label: 'EML files in a ZIP' }, { value: 'pdf', label: 'One PDF' }, { value: 'csv', label: 'CSV with the text' }] },
        { id: 'scope', label: 'Export which', kind: 'select', default: 'list', choices: [{ value: 'list', label: 'Every message in the list (after Search)' }, { value: 'open', label: 'Only the open message' }], showIf: (o) => o.export !== 'none' },
      ],
      help: {
        summary: 'Reads a whole mailbox exported from Gmail (Google Takeout), Thunderbird, Apple Mail or a mail server. The list shows every message; Search narrows it; Open message number shows one with its attachments; Export saves the list.',
        steps: ['Add the .mbox file and press Run to see the list.', 'Type words in Search to narrow it, and a number in Open message number to read one.', 'Choose an Export and press Run again to save the messages.'],
        notes: [
          'The mailbox is read on this device; only a PDF export goes to the Devvy engine\'s browser, when the desktop app runs. Very large mailboxes (several gigabytes) may not fit in the browser\'s memory; split them first or use the desktop app.',
          'Messages are split at the "From " lines MBOX uses between messages, and ">From " lines inside a message are restored.',
          'One PDF holds up to 200 messages, each starting on a new page; search first to pick them. It is printed by the Devvy engine\'s browser when the desktop app runs.',
          'The CSV has a row per message with the date, sender, recipients, subject, number of attachments and the text.',
        ],
      },
      run: async (ctx) => (await import('./_emailConvert')).runMboxViewer(ctx) },
  ],
});
