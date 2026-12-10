import { defineTool, type ToolAlias } from '~/core/types';

const SHEET = '.csv,.tsv,.txt,.xlsx,.xls,.xlsm,.ods,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/vnd.oasis.opendocument.spreadsheet';
const pair = (id: string, name: string, mode: string, opt: Record<string, string>, keywords: string[] = []): ToolAlias => ({ id, name, mode, opt, nameOnly: true, keywords: [name.toLowerCase(), ...keywords] });

const CONTACTS_CSV = 'Name,Company,Job title,Email,Mobile,Work phone,Street,City,Postal code,Country,Birthday,Notes\n"Ada Lovelace",Analytical Engines,Engineer,ada@example.com,+44 7700 900123,+44 20 7946 0001,"12 St James\'s Square",London,SW1Y 4JH,United Kingdom,1815-12-10,"Met at the conference; likes tea"\nGrace Hopper,Navy Labs,Rear Admiral,grace@example.com,+1 202 555 0101,,,Arlington,,USA,1906-12-09,\n';
const VCARD = 'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Ada Lovelace\r\nN:Lovelace;Ada;;;\r\nORG:Analytical Engines\r\nTITLE:Engineer\r\nEMAIL;TYPE=INTERNET,WORK:ada@example.com\r\nTEL;TYPE=CELL:+44 7700 900123\r\nADR;TYPE=WORK:;;12 St James\'s Square;London;;SW1Y 4JH;United Kingdom\r\nBDAY:1815-12-10\r\nNOTE:Met at the conference\\; likes tea\r\nEND:VCARD\r\n';
const EVENTS_CSV = 'Title,Start,End,Location,Repeat,Repeat until,Reminder,Description\nTeam stand-up,2026-01-05 09:30,2026-01-05 09:45,Room 4,weekdays,2026-03-31,10,Daily check-in\nQuarterly review,2026-01-20 14:00,2026-01-20 16:00,Board room,every 3 months,,1 day,Bring the numbers\nCompany holiday,2026-04-03,,,,,,Office closed\n';
const ICS = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Example//EN\r\nBEGIN:VEVENT\r\nUID:standup@example.com\r\nDTSTART;TZID=Europe/London:20260105T093000\r\nDTEND;TZID=Europe/London:20260105T094500\r\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;COUNT=6\r\nSUMMARY:Team stand-up\r\nLOCATION:Room 4\r\nBEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT10M\r\nEND:VALARM\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:holiday@example.com\r\nDTSTART;VALUE=DATE:20260403\r\nDTEND;VALUE=DATE:20260404\r\nSUMMARY:Company holiday\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';

const TZ_HELP = 'An IANA name such as Europe/London, America/New_York or Asia/Tokyo (Windows names like "Pacific Standard Time" also work). Empty: this device\'s zone.';

export default defineTool({
  id: 'contacts-calendar', name: 'Contacts & Calendar', category: 'office', icon: 'Contact',
  description: 'Turn spreadsheets of contacts into vCards (.vcf) and back, in the layouts Google Contacts and Outlook import; make a calendar (.ics) from a sheet of events; and list an .ics calendar as a CSV, Excel or PDF agenda.',
  keywords: ['vcard', 'vcf', 'contacts', 'address book', 'ics', 'ical', 'icalendar', 'calendar', 'events', 'google contacts', 'outlook contacts', 'csv to vcf', 'excel to ics'],
  aliases: [
    pair('csv-to-vcf', 'CSV to vCard', 'csv-to-vcf', {}, ['csv to vcf', 'contacts to vcf', 'spreadsheet to contacts']),
    pair('excel-to-vcf', 'Excel to vCard', 'csv-to-vcf', {}, ['xlsx to vcf', 'excel contacts to phone']),
    pair('vcf-to-csv', 'vCard to CSV', 'vcf-to-csv', { format: 'csv' }, ['vcf to csv', 'export contacts']),
    pair('vcf-to-excel', 'vCard to Excel', 'vcf-to-csv', { format: 'xlsx' }, ['vcf to xlsx']),
    pair('vcf-to-google-csv', 'vCard to Google Contacts CSV', 'vcf-to-csv', { layout: 'google' }, ['iphone contacts to google']),
    pair('vcf-to-outlook-csv', 'vCard to Outlook CSV', 'vcf-to-csv', { layout: 'outlook' }, ['contacts to outlook']),
    pair('excel-to-ics', 'Excel to calendar (.ics)', 'excel-to-ics', {}, ['xlsx to ics', 'spreadsheet to calendar', 'schedule to calendar']),
    pair('csv-to-ics', 'CSV to calendar (.ics)', 'excel-to-ics', {}, ['csv to ical', 'import events']),
    pair('ics-to-csv', 'ICS to CSV', 'ics-to-csv', { format: 'csv' }, ['ical to csv', 'export calendar']),
    pair('ics-to-excel', 'ICS to Excel', 'ics-to-csv', { format: 'xlsx' }, ['calendar to excel', 'ics to xlsx']),
    pair('ics-to-pdf', 'ICS to PDF agenda', 'ics-to-csv', { format: 'pdf' }, ['print calendar', 'calendar to pdf']),
  ],
  modes: [
    { id: 'csv-to-vcf', name: 'Sheet to vCard', live: false,
      description: 'Make vCards (.vcf) from a CSV or Excel list of contacts, with photos, ready for phones, Google Contacts, Outlook and Apple Contacts.',
      keywords: ['csv to vcf', 'excel to vcf', 'xlsx to vcard', 'import contacts to phone', 'bulk contacts', 'google contacts csv', 'outlook csv'],
      bulk: { input: 'files', output: 'files', target: 'file' },
      inputs: [
        { id: 'file', kind: 'file', accept: SHEET, label: 'Contacts sheet (CSV or Excel)', hint: 'The first row names the columns. Google and Outlook CSV exports are read as they are.' },
        { id: 'src', kind: 'code', language: 'csv', label: 'Or paste CSV', sample: CONTACTS_CSV },
        { id: 'photos', kind: 'file', accept: 'image/jpeg,image/png,image/gif,image/webp', multiple: true, label: 'Photos (optional)', hint: 'Matched to a Photo column by file name, for example ada.jpg.' },
      ],
      options: [
        { id: 'version', label: 'vCard version', kind: 'select', default: '3.0', choices: [{ value: '3.0', label: '3.0 (works everywhere)' }, { value: '4.0', label: '4.0 (newest)' }] },
        { id: 'split', label: 'One file per contact (ZIP)', kind: 'toggle', default: false, help: 'Off: one .vcf with every contact, which phones and Google Contacts import at once.' },
        { id: 'mapping', label: 'Column mapping', kind: 'text', multiline: true, default: '', placeholder: 'Cell = mobile\nEmployer = org',
          help: 'Only needed for column names that are not recognised (see the Columns tab). One per line: column = field. Fields: fn, given, family, middle, prefix, suffix, nickname, org, department, title, email, email-work, email-home, phone, mobile, phone-work, phone-home, fax, street, city, region, postal, country, street-work, city-work, region-work, postal-work, country-work, url, bday, note, categories, photo, skip.' },
      ],
      help: {
        summary: 'Turns a spreadsheet of contacts into a vCard file that phones and address books import in one go. Columns are recognised by their usual names, including the exports of Google Contacts and Outlook.',
        steps: ['Add the CSV or Excel file (the first sheet is used), or paste CSV.', 'Check the Columns tab: it shows how each column was read. Fix any with Column mapping.', 'Press Run and download the .vcf. On a phone, open it to import; in Google Contacts use Import.'],
        example: { input: 'Name,Email,Mobile\nAda Lovelace,ada@example.com,+44 7700 900123', output: 'BEGIN:VCARD\nVERSION:3.0\nFN:Ada Lovelace\nN:;Ada Lovelace;;;\nEMAIL;TYPE=INTERNET:ada@example.com\nTEL;TYPE=CELL:+44 7700 900123\nEND:VCARD' },
        notes: [
          'Commas, semicolons and line breaks in values are escaped, and long lines are folded at 75 bytes, as the vCard standard requires, so names and notes with punctuation import intact.',
          'Several emails or phone numbers in one cell can be separated with ";" or Google\'s ":::".',
          'Photos: a Photo column may hold the file name of a picture added under Photos, a data: URL, or a web address (linked, not downloaded). Pictures are embedded as they are; keep them small (under about 200 KB) for phones.',
          'Birthdays are read from ISO dates, Excel dates, and d/m/y or m/d/y with a four-digit year.',
          'Everything runs on this device.',
        ],
      },
      run: async (ctx) => (await import('./_contactsRun')).runSheetToVcf(ctx) },

    { id: 'vcf-to-csv', name: 'vCard to sheet', live: false,
      description: 'List the contacts in vCard (.vcf) files as CSV or Excel, in a simple layout or the ones Google Contacts and Outlook import, with photos as files.',
      keywords: ['vcf to csv', 'vcf to excel', 'vcard to csv', 'export iphone contacts', 'contacts to spreadsheet', 'vcf to google csv', 'vcf to outlook'],
      bulk: { input: 'files', output: 'files', target: 'file' },
      inputs: [{ id: 'file', kind: 'file', accept: '.vcf,.vcard,text/vcard,text/x-vcard', multiple: true, label: 'vCard files (.vcf)' }, { id: 'src', kind: 'code', language: 'plaintext', label: 'Or paste vCards', sample: VCARD }],
      options: [
        { id: 'layout', label: 'Columns', kind: 'select', default: 'simple', choices: [{ value: 'simple', label: 'Simple (any spreadsheet)' }, { value: 'google', label: 'Google Contacts CSV' }, { value: 'outlook', label: 'Outlook CSV' }] },
        { id: 'format', label: 'File', kind: 'select', default: 'csv', choices: [{ value: 'csv', label: 'CSV' }, { value: 'xlsx', label: 'Excel (.xlsx)' }] },
        { id: 'photos', label: 'Photos as a ZIP', kind: 'toggle', default: true, help: 'Saves embedded photos as picture files, named in the Photo column (simple layout).' },
      ],
      help: {
        summary: 'Opens vCard files from iPhone, Android, Google, Outlook or any address book as a spreadsheet. Choose Google Contacts or Outlook columns to move contacts between them.',
        notes: ['vCard 2.1, 3.0 and 4.0 are read, including quoted-printable names from older phones and Apple\'s custom labels.', 'Several .vcf files are combined into one sheet.', 'Everything runs on this device.'],
      },
      run: async (ctx) => (await import('./_contactsRun')).runVcfToSheet(ctx) },

    { id: 'excel-to-ics', name: 'Sheet to calendar (.ics)', live: false,
      description: 'Make an .ics calendar from a CSV or Excel list of events, with repeats, reminders and time zones, for Google Calendar, Outlook and Apple Calendar.',
      keywords: ['excel to ics', 'csv to ics', 'spreadsheet to calendar', 'schedule to ical', 'bulk events', 'rota', 'timetable', 'recurring events'],
      bulk: { input: 'files', output: 'files', target: 'file' },
      inputs: [{ id: 'file', kind: 'file', accept: SHEET, label: 'Events sheet (CSV or Excel)', hint: 'Columns such as Title, Start, End, Location, Repeat, Reminder, Time zone.' }, { id: 'src', kind: 'code', language: 'csv', label: 'Or paste CSV', sample: EVENTS_CSV }],
      options: [
        { id: 'tz', label: 'Time zone', kind: 'text', default: '', placeholder: 'This device\'s time zone', help: TZ_HELP },
        { id: 'duration', label: 'Length when no end is given', kind: 'number', default: 60, min: 1, max: 10080, unit: 'min' },
        { id: 'reminder', label: 'Reminder when the sheet has none', kind: 'select', default: 'none', choices: [{ value: 'none', label: 'None' }, { value: '0', label: 'At the start' }, { value: '5', label: '5 minutes before' }, { value: '10', label: '10 minutes before' }, { value: '15', label: '15 minutes before' }, { value: '30', label: '30 minutes before' }, { value: '60', label: '1 hour before' }, { value: '1440', label: '1 day before' }] },
        { id: 'dates', label: 'Dates like 03/04/2026 are', kind: 'select', default: 'mdy', choices: [{ value: 'mdy', label: 'Month first (US)' }, { value: 'dmy', label: 'Day first (UK, Europe)' }], help: 'Only matters for dates written with slashes where both numbers are 12 or less. ISO dates (2026-04-03) and Excel dates are always clear.' },
        { id: 'name', label: 'Calendar name', kind: 'text', default: '', placeholder: 'The file name' },
      ],
      help: {
        summary: 'Turns a spreadsheet of events (a rota, a class timetable, a list of deadlines) into one calendar file that imports every event at once.',
        steps: ['Add the sheet or paste CSV. The first row names the columns; Title and Start (or Date) are enough.', 'Set the time zone the times are written in.', 'Press Run and import the .ics into your calendar.'],
        example: { input: 'Title,Start,Repeat,Reminder\nStand-up,2026-01-05 09:30,weekdays,10', output: 'A 09:30 event every weekday with a reminder 10 minutes before' },
        notes: [
          'Columns read: Title, Start (date, or date and time), Start time, End, End time, Duration (minutes, "1h30"), All day (yes/no), Location, Description, Repeat, Repeat until, Repeat count, Reminder ("15", "1 hour", "2 days"), Time zone, Attendees (emails), URL, Category. A start without a time makes an all-day event.',
          'Repeat understands daily, weekly, every 2 weeks, fortnightly, weekdays, weekly on Mon and Thu, monthly, every 3 months, yearly, or any RRULE such as FREQ=MONTHLY;BYDAY=-1FR (the last Friday).',
          'Times keep their clock time in their zone through daylight-saving changes: the file carries the zone\'s rules (VTIMEZONE) from this browser\'s time-zone data.',
          'Each event gets a UID made from its title, start and place, so importing a corrected sheet again updates events in most calendars instead of duplicating them.',
          'Rows that cannot be read are listed in Skipped rows with the reason; the rest are still written.',
        ],
      },
      run: async (ctx) => (await import('./_contactsRun')).runSheetToIcs(ctx) },

    { id: 'ics-to-csv', name: 'Calendar (.ics) to agenda', live: false,
      description: 'List the events of .ics calendars, with repeating events expanded, as CSV, Excel or a printable PDF agenda.',
      keywords: ['ics to csv', 'ics to excel', 'ical to csv', 'calendar to spreadsheet', 'print calendar', 'export google calendar', 'agenda pdf'],
      bulk: { input: 'files', output: 'files', target: 'file' },
      inputs: [{ id: 'file', kind: 'file', accept: '.ics,.ical,.ifb,.icalendar,text/calendar', multiple: true, label: 'Calendar files (.ics)' }, { id: 'src', kind: 'code', language: 'plaintext', label: 'Or paste a calendar', sample: ICS }],
      options: [
        { id: 'format', label: 'File', kind: 'select', default: 'csv', choices: [{ value: 'csv', label: 'CSV' }, { value: 'xlsx', label: 'Excel (.xlsx)' }, { value: 'pdf', label: 'PDF agenda' }] },
        { id: 'tz', label: 'Show times in', kind: 'text', default: '', placeholder: 'This device\'s time zone', help: TZ_HELP },
        { id: 'from', label: 'From', kind: 'text', default: '', placeholder: 'YYYY-MM-DD (optional)' },
        { id: 'to', label: 'To', kind: 'text', default: '', placeholder: 'YYYY-MM-DD (optional)', help: 'Repeating events without an end are listed up to this date; empty means a year after the last one-off event.' },
      ],
      help: {
        summary: 'Opens a calendar export (Google Calendar, Outlook, Apple Calendar, a booking system) as a list you can sort, filter, total or print.',
        notes: [
          'Repeating events are expanded into one row per occurrence, with skipped dates (EXDATE), extra dates (RDATE) and moved occurrences taken into account. Daily, weekly, monthly and yearly rules are supported, with BYDAY (such as the second Tuesday), BYMONTHDAY, BYMONTH and BYSETPOS.',
          'Time zones are read by IANA name, by Windows name (Outlook), or from the file\'s own definition; times are shown in the zone you choose. A zone this browser does not know uses its standard offset, and Notes says so.',
          'The PDF agenda has a heading per day. It is printed by the Devvy engine\'s browser when the desktop app runs, and drawn as page pictures otherwise.',
          'Everything runs on this device.',
        ],
      },
      run: async (ctx) => (await import('./_contactsRun')).runIcsToSheet(ctx) },
  ],
});
