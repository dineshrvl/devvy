# Sheets & Office

23 screens, 216 tools. [Back to the index](README.md)

- [Certificate Generator](#certificate-generator)
- [Cloud Files](#cloud-files)
- [Contacts & Calendar](#contacts--calendar)
- [Ebook Converter](#ebook-converter)
- [Email Converter](#email-converter)
- [EPUB Reader](#epub-reader)
- [Excel Convert](#excel-convert)
- [Excel Tools](#excel-tools)
- [Excel Viewer](#excel-viewer)
- [Google Sheets](#google-sheets)
- [Mail Merge](#mail-merge)
- [Office File Inspector](#office-file-inspector)
- [Office to PDF (batch)](#office-to-pdf-batch)
- [PDF to Excel](#pdf-to-excel)
- [PowerPoint Convert](#powerpoint-convert)
- [PowerPoint Tools](#powerpoint-tools)
- [PowerPoint Viewer](#powerpoint-viewer)
- [Résumé and CV Builder](#résumé-and-cv-builder)
- [SheetVue](#sheetvue)
- [Slide Organiser](#slide-organiser)
- [Word Convert](#word-convert)
- [Word Tools](#word-tools)
- [Word Viewer](#word-viewer)

## Certificate Generator

Put names and other details from a CSV or Excel list onto your own certificate design (a picture or PDF): drag the text into place, then get one PDF per person and one PDF with all of them, in a ZIP.

Makes a certificate for every person on a list from one design. The design is a picture (PNG or JPEG) or a PDF, such as one exported from Canva, PowerPoint or Word without the names. You place each text by dragging it on the preview, and each piece of text can take values from the list: {name}, {course}, {date}.

1. Open the background: your certificate design, without the names. Press Sample to see a working example.
2. Open the list (CSV, Excel or JSON) with a header row. A text for the name column is added for you.
3. Drag each text to where it belongs. Set its font, size, colour and alignment on the left; Add text for more lines, such as the course or the date. Click a column to put it into the selected text.
4. Step through the rows with the arrows to check long names.
5. Choose how files are named, such as Certificate {name}, then make the ZIP (one PDF each plus one with all) or a single PDF with every certificate.

Example:

```
in:  Background: a landscape certificate. List: name,course / Asha Rao,Fire Safety. Texts: {name} centred on the line, for completing {course} below it.
out: Certificate Asha Rao.pdf and the others, plus all-certificates.pdf, in one ZIP.
```

- The position of a text is its anchor: the left end, the middle or the right end of the line, depending on the alignment. Centred text stays centred however long the name is.
- Longest line sets how wide a text may get. A longer name is made smaller to fit instead of running off the design.
- A picture background is printed on an A4-wide page with the picture's own proportions. A PDF background keeps the size of its first page, and its vector artwork stays sharp.
- The fonts are the standard PDF fonts (Helvetica, Times and Courier). Names in scripts they lack, such as Polish or Cyrillic letters, use Noto Sans instead; scripts Noto Sans does not cover print as question marks.
- Placeholders work as in the other list tools: capitals and spaces in column names are ignored, {n} is the row number, and filters such as {name|upper} or {date|date:DD MMM YYYY} change a value.
- Saving the tab to a collection keeps the layout, the list (up to 2,000 rows) and a background up to 1.5 MB.
- For letters and documents written in Word, use Mail Merge instead. Everything here is made on this device.

Also found by searching for: Bulk certificates from a list (`bulk-certificates`).

## Cloud Files

Browse Google Drive, OneDrive, SharePoint and Dropbox accounts you have connected: upload, download (Google Docs, Sheets and Slides as Office or PDF files), rename, delete to the bin, make folders and copy share links.

_needs the backend_

A file manager for the cloud accounts you connect to Devvy Studio. Use it to move files between this computer and Google Drive, OneDrive, SharePoint or Dropbox, and to rename, delete and share them. Other document tools use the same connections for "Open from cloud" and "Save to cloud".

1. Press Connections and connect an account. Your browser opens the provider's own sign-in page; approve the request there and return to the app.
2. Pick the account on the left and open folders by double-clicking. Search looks through the whole account. Paste a link to a file to jump straight to it.
3. For a Google account, press "Pick from Google Drive" to choose which existing files the app may open. It can only see files you picked this way or that it created.
4. Select a file and use the buttons above the list: Download, Rename, Copy link, Public link, Delete. Upload and New folder act on the folder you are in.
5. For a Google Doc, Sheet or Slides file, choose the format next to Download (for example .docx, .xlsx, .pptx or .pdf).

- This screen needs the Devvy backend, which talks to the providers. The app never sees your password: you sign in on the provider's page and the sign-in is kept in this device's keychain.
- If a provider shows "Not set up", it has no OAuth client ID yet. Connections shows exactly which setting is missing and how to register your own app with the provider.
- Google uses per-file access by default (the drive.file permission), so the list for a Google account shows only files picked with the app or created by it. Wider access can be turned on with your own client ID.
- Delete moves the file to the provider's bin (Dropbox: deleted files), where it can be restored. Nothing is removed permanently from here.
- "Copy link" copies the file's normal web address and does not change who can see it. "Public link" makes a link that anyone who has it can view, and asks first. On Dropbox, public links need the wider access option.
- Uploading a file whose name is already taken never replaces the existing file: the provider stores it under a numbered name.
- Google limits converted downloads (Docs, Sheets, Slides as Office or PDF files) to 10 MB.
- SharePoint sites appear for a Microsoft account only when the SharePoint option is turned on in Connections, which usually needs an administrator's approval.

Also found by searching for: Google Drive files (`google-drive-files`), OneDrive and SharePoint files (`onedrive-files`), Dropbox files (`dropbox-files`), Cloud connections (`cloud-connections`).

## Contacts & Calendar

Turn spreadsheets of contacts into vCards (.vcf) and back, in the layouts Google Contacts and Outlook import; make a calendar (.ics) from a sheet of events; and list an .ics calendar as a CSV, Excel or PDF agenda.

### Sheet to vCard

Search name: `csv-to-vcf` · runs on the device · press Run

Turns a spreadsheet of contacts into a vCard file that phones and address books import in one go. Columns are recognised by their usual names, including the exports of Google Contacts and Outlook.

1. Add the CSV or Excel file (the first sheet is used), or paste CSV.
2. Check the Columns tab: it shows how each column was read. Fix any with Column mapping.
3. Press Run and download the .vcf. On a phone, open it to import; in Google Contacts use Import.

Example:

```
in:  Name,Email,Mobile
Ada Lovelace,ada@example.com,+44 7700 900123
out: BEGIN:VCARD
VERSION:3.0
FN:Ada Lovelace
N:;Ada Lovelace;;;
EMAIL;TYPE=INTERNET:ada@example.com
TEL;TYPE=CELL:+44 7700 900123
END:VCARD
```

- Commas, semicolons and line breaks in values are escaped, and long lines are folded at 75 bytes, as the vCard standard requires, so names and notes with punctuation import intact.
- Several emails or phone numbers in one cell can be separated with ";" or Google's ":::".
- Photos: a Photo column may hold the file name of a picture added under Photos, a data: URL, or a web address (linked, not downloaded). Pictures are embedded as they are; keep them small (under about 200 KB) for phones.
- Birthdays are read from ISO dates, Excel dates, and d/m/y or m/d/y with a four-digit year.
- Everything runs on this device.

Input:

- Contacts sheet (CSV or Excel): one file (.csv, .tsv, .txt, .xlsx, .xls, .xlsm, .ods, text/csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.ms-excel, application/vnd.oasis.opendocument.spreadsheet). Drop, browse or paste.
- Or paste CSV: text (csv). Type, paste, drop a file or open one.
- Photos (optional): one or more files (image/jpeg, image/png, image/gif, image/webp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| vCard version | One of: 3.0 (works everywhere), 4.0 (newest) | 3.0 (works everywhere) |
| One file per contact (ZIP) | Off: one .vcf with every contact, which phones and Google Contacts import at once. On or off | Off |
| Column mapping | Only needed for column names that are not recognised (see the Columns tab). One per line: column = field. Fields: fn, given, family, middle, prefix, suffix, nickname, org, department, title, email, email-work, email-home, phone, mobile, phone-work, phone-home, fax, street, city, region, postal, country, street-work, city-work, region-work, postal-work, country-work, url, bday, note, categories, photo, skip. Text. Accepts {{variables}}. |  |

### vCard to sheet

Search name: `vcf-to-csv` · runs on the device · press Run

Opens vCard files from iPhone, Android, Google, Outlook or any address book as a spreadsheet. Choose Google Contacts or Outlook columns to move contacts between them.

- vCard 2.1, 3.0 and 4.0 are read, including quoted-printable names from older phones and Apple's custom labels.
- Several .vcf files are combined into one sheet.
- Everything runs on this device.

Input:

- vCard files (.vcf): one or more files (.vcf, .vcard, text/vcard, text/x-vcard). Drop, browse or paste.
- Or paste vCards: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Columns | One of: Simple (any spreadsheet), Google Contacts CSV, Outlook CSV | Simple (any spreadsheet) |
| File | One of: CSV, Excel (.xlsx) | CSV |
| Photos as a ZIP | Saves embedded photos as picture files, named in the Photo column (simple layout). On or off | On |

### Sheet to calendar (.ics)

Search name: `excel-to-ics` · runs on the device · press Run

Turns a spreadsheet of events (a rota, a class timetable, a list of deadlines) into one calendar file that imports every event at once.

1. Add the sheet or paste CSV. The first row names the columns; Title and Start (or Date) are enough.
2. Set the time zone the times are written in.
3. Press Run and import the .ics into your calendar.

Example:

```
in:  Title,Start,Repeat,Reminder
Stand-up,2026-01-05 09:30,weekdays,10
out: A 09:30 event every weekday with a reminder 10 minutes before
```

- Columns read: Title, Start (date, or date and time), Start time, End, End time, Duration (minutes, "1h30"), All day (yes/no), Location, Description, Repeat, Repeat until, Repeat count, Reminder ("15", "1 hour", "2 days"), Time zone, Attendees (emails), URL, Category. A start without a time makes an all-day event.
- Repeat understands daily, weekly, every 2 weeks, fortnightly, weekdays, weekly on Mon and Thu, monthly, every 3 months, yearly, or any RRULE such as FREQ=MONTHLY;BYDAY=-1FR (the last Friday).
- Times keep their clock time in their zone through daylight-saving changes: the file carries the zone's rules (VTIMEZONE) from this browser's time-zone data.
- Each event gets a UID made from its title, start and place, so importing a corrected sheet again updates events in most calendars instead of duplicating them.
- Rows that cannot be read are listed in Skipped rows with the reason; the rest are still written.

Input:

- Events sheet (CSV or Excel): one file (.csv, .tsv, .txt, .xlsx, .xls, .xlsm, .ods, text/csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.ms-excel, application/vnd.oasis.opendocument.spreadsheet). Drop, browse or paste.
- Or paste CSV: text (csv). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Time zone | An IANA name such as Europe/London, America/New_York or Asia/Tokyo (Windows names like "Pacific Standard Time" also work). Empty: this device's zone. Text. Accepts {{variables}}. |  |
| Length when no end is given | Number, from 1 to 10080 (min) | 60 min |
| Reminder when the sheet has none | One of: None, At the start, 5 minutes before, 10 minutes before, 15 minutes before, 30 minutes before, 1 hour before, 1 day before | None |
| Dates like 03/04/2026 are | Only matters for dates written with slashes where both numbers are 12 or less. ISO dates (2026-04-03) and Excel dates are always clear. One of: Month first (US), Day first (UK, Europe) | Month first (US) |
| Calendar name | Text. Accepts {{variables}}. |  |

### Calendar (.ics) to agenda

Search name: `ics-to-csv` · runs on the device · press Run

Opens a calendar export (Google Calendar, Outlook, Apple Calendar, a booking system) as a list you can sort, filter, total or print.

- Repeating events are expanded into one row per occurrence, with skipped dates (EXDATE), extra dates (RDATE) and moved occurrences taken into account. Daily, weekly, monthly and yearly rules are supported, with BYDAY (such as the second Tuesday), BYMONTHDAY, BYMONTH and BYSETPOS.
- Time zones are read by IANA name, by Windows name (Outlook), or from the file's own definition; times are shown in the zone you choose. A zone this browser does not know uses its standard offset, and Notes says so.
- The PDF agenda has a heading per day. It is printed by the Devvy engine's browser when the desktop app runs, and drawn as page pictures otherwise.
- Everything runs on this device.

Input:

- Calendar files (.ics): one or more files (.ics, .ical, .ifb, .icalendar, text/calendar). Drop, browse or paste.
- Or paste a calendar: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| File | One of: CSV, Excel (.xlsx), PDF agenda | CSV |
| Show times in | An IANA name such as Europe/London, America/New_York or Asia/Tokyo (Windows names like "Pacific Standard Time" also work). Empty: this device's zone. Text. Accepts {{variables}}. |  |
| From | Text. Accepts {{variables}}. |  |
| To | Repeating events without an end are listed up to this date; empty means a year after the last one-off event. Text. Accepts {{variables}}. |  |

Also found by searching for: CSV to vCard (`csv-to-vcf`), Excel to vCard (`excel-to-vcf`), vCard to CSV (`vcf-to-csv`), vCard to Excel (`vcf-to-excel`), vCard to Google Contacts CSV (`vcf-to-google-csv`), vCard to Outlook CSV (`vcf-to-outlook-csv`), Excel to calendar (.ics) (`excel-to-ics`), CSV to calendar (.ics) (`csv-to-ics`), ICS to CSV (`ics-to-csv`), ICS to Excel (`ics-to-excel`), ICS to PDF agenda (`ics-to-pdf`).

## Ebook Converter

Make EPUB books from PDF, Word, Markdown, HTML or text; turn EPUB into PDF, text, Markdown or HTML; convert Kindle MOBI and AZW3 books to EPUB; change a book's title, author and cover.

### EPUB to PDF

Search name: `epub-to-pdf` · runs on the device, or on the Devvy engine when it is running · press Run

Turns an EPUB into a PDF for printing or for reading where EPUB does not open. Every chapter starts on a new page after a title page with the book's title and author.

1. Drop an .epub file, or several to convert one after another.
2. Choose the page size and text size.
3. Run, then download the PDF.

Example:

```
in:  novel.epub (24 chapters, 3 pictures)
out: novel.pdf: title page, then each chapter from a new page, pictures in place
```

- With the Devvy engine running, its browser prints the book, keeping tables, pictures and page breaks closely. Without it, the PDF is drawn on this device with real, selectable text; the book's own fonts and colours are not kept.
- Books with DRM (copy protection, as sold by most e-book shops) are refused with a message saying so. Nothing here removes DRM.

Input:

- EPUB book: one file (.epub, application/epub+zip). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Page size | Used when the PDF is made on this device. The Devvy engine prints A5, the usual size of a paperback. One of: A5 (book), A4, US Letter | A5 (book) |
| Text size | Number, from 8 to 18 (pt) | 11 pt |

### EPUB to text, Markdown or HTML

Search name: `epub-to-text` · runs on the device · press Run

Takes the text out of an EPUB in reading order. Plain text suits word counts and search; Markdown keeps headings, lists, emphasis and links; HTML is the whole book as one page with pictures inside it.

1. Drop an .epub file.
2. Choose the format.
3. Run, then copy or download the result.

Example:

```
in:  guide.epub
out: # Guide

## Chapter 1

Text of the first chapter...
```

- The book's own styling is left out: what is kept is the structure (headings, paragraphs, lists, tables, links).
- Links between chapters point inside the HTML page. Links to websites are kept.
- Books with DRM (copy protection, as sold by most e-book shops) are refused with a message saying so. Nothing here removes DRM.

Input:

- EPUB book: one file (.epub, application/epub+zip). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Format | One of: Plain text, Markdown, HTML (one page) | Plain text |
| Pictures | On: pictures are listed as files to save in an images folder beside the Markdown, which links to them. On or off | On |
| Contents at the top | On or off | On |

### Make an EPUB

Search name: `make-epub` · runs on the device · press Run

Makes a reflowable EPUB 3 book that opens in Apple Books, Kobo, Google Play Books, Kindle (through Send to Kindle) and any other reader. Chapters come from the headings of a document, or one per file when several are given.

1. Drop the files, or write Markdown in the editor (the sample is a short book).
2. Fill in the title and author, and add a cover picture if you have one.
3. Choose where chapters start, then Run and download the .epub.

Example:

```
in:  # Chapter 1
Text...
# Chapter 2
More text...
out: book.epub with a contents page listing Chapter 1 and Chapter 2
```

- Word documents keep headings, emphasis, lists, tables, links and pictures. Markdown and HTML keep the same; pictures linked by web address are left out, pictures embedded as data are kept.
- PDF has no chapters or paragraphs, only text placed on pages, so they are rebuilt: lines are joined into paragraphs and larger type becomes headings. Pictures, columns and page layout are not kept, and a scanned PDF needs PDF OCR first.
- The book has an EPUB 2 contents file too, so older readers show the contents.

Input:

- Files: one or more files (.pdf, .docx, .docm, .md, .markdown, .html, .htm, .xhtml, .txt, application/pdf, text/markdown, text/html, text/plain). Drop, browse or paste.
- Cover picture (optional): one file (image/jpeg, image/png, image/gif). Drop, browse or paste.
- Or write Markdown: text (markdown). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Title | Text. Accepts {{variables}}. |  |
| Author | Text. Accepts {{variables}}. |  |
| Language | A language tag. Readers use it to choose hyphenation and the voice for reading aloud. Text. Accepts {{variables}}. | en |
| Publisher | Text. Accepts {{variables}}. |  |
| Description | Text. Accepts {{variables}}. |  |
| Chapters | Where a new chapter starts. "At the top headings" uses heading 1, or heading 2 when the document has no heading 1. Text before the first heading becomes an opening chapter. One of: At the top headings, At each heading 1, At each heading 1 and 2, One chapter per file | At the top headings |

### Kindle (MOBI, AZW3) to EPUB

Search name: `mobi-to-epub` · runs on the device · press Run

Converts a Kindle book file to EPUB so it opens in other readers. The text, chapters, pictures, cover, title and author are carried over.

1. Drop the .mobi or .azw3 file.
2. Run, then download the .epub.

Example:

```
in:  story.mobi
out: story.epub
```

- Books bought from the Kindle store are protected by DRM and are refused with a message saying so; nothing here removes DRM. Personal documents, free books and books from DRM-free shops convert.
- Chapters are found from the page breaks the book marks. KF8 (AZW3) books keep their text and pictures but not their styling; KFX and Topaz books are not supported.

Input:

- Kindle book: one file (.mobi, .azw, .azw3, .prc, application/x-mobipocket-ebook). Drop, browse or paste.

### EPUB title, author and cover

Search name: `epub-metadata` · runs on the device · press Run

Fixes the details a reader or library shows for a book: title, author, language, publisher, date, subjects and description, and puts in a new cover picture. The chapters are not touched.

1. Drop an .epub file.
2. Fill in only the fields to change; empty fields are left as they are.
3. Add a cover picture to replace or add the cover.
4. Run: the Details tab shows each value before and after. Download the new .epub.

Example:

```
in:  Author: Jane Austen
out: Author: (none) → Jane Austen
```

- Some readers keep their own copy of the details: remove the book from the library and add it again to see the change.
- Books with DRM (copy protection, as sold by most e-book shops) are refused with a message saying so. Nothing here removes DRM.

Input:

- EPUB book: one file (.epub, application/epub+zip). Drop, browse or paste.
- New cover (optional): one file (image/jpeg, image/png, image/gif). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Title | Text. Accepts {{variables}}. |  |
| Author | Text. Accepts {{variables}}. |  |
| Language | Text. Accepts {{variables}}. |  |
| Publisher | Text. Accepts {{variables}}. |  |
| Date | Text. Accepts {{variables}}. |  |
| Subjects | Text. Accepts {{variables}}. |  |
| Description | Text. Accepts {{variables}}. |  |

Also found by searching for: PDF to EPUB (`pdf-to-epub`), Word to EPUB (`word-to-epub`), DOCX to EPUB (`docx-to-epub`), Markdown to EPUB (`markdown-to-epub`), HTML to EPUB (`html-to-epub`), Text to EPUB (`txt-to-epub`), EPUB to text (`epub-to-txt`), EPUB to Markdown (`epub-to-markdown`), EPUB to HTML (`epub-to-html`), AZW3 to EPUB (`azw3-to-epub`), Kindle book to EPUB (`kindle-to-epub`), Change an EPUB cover (`epub-cover-editor`), Edit EPUB title and author (`edit-epub-metadata`).

## Email Converter

Save emails (.eml and Outlook .msg) as PDF or HTML with their attachments in a ZIP, and open MBOX mailboxes: list, search, read and export messages as EML files, one PDF or CSV.

### Email to PDF or HTML

Search name: `email-to-pdf` · runs on the device, or on the Devvy engine when it is running · press Run

Keeps an email in a form anyone can open: a PDF or a single web page with the sender, recipients, date and subject at the top, the message as it was written, and the pictures in it. Attached files are saved beside it in a ZIP.

- Both the standard .eml (MIME) format and Outlook's .msg are read, including Outlook messages written in rich text (RTF).
- Scripts never run and nothing is loaded from the internet: pictures that the message links to on the web are left out, and pictures attached to the message are shown.
- The PDF is printed by the Devvy engine's browser when the desktop app is running (real, selectable text) and drawn as page pictures otherwise. The HTML web page is always made on this device.
- To inspect headers, authentication results and the delivery path, use Email Tools.

Input:

- Email (.eml or .msg): one file (.eml, .msg, .mht, message/rfc822, application/vnd.ms-outlook). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Save as | One of: PDF, HTML web page | PDF |
| Show From, To, Date and Subject | On or off | On |
| Attachments as a ZIP | On or off | On |

### MBOX viewer

Search name: `mbox-viewer` · runs on the device, or on the Devvy engine when it is running · press Run

Reads a whole mailbox exported from Gmail (Google Takeout), Thunderbird, Apple Mail or a mail server. The list shows every message; Search narrows it; Open message number shows one with its attachments; Export saves the list.

1. Add the .mbox file and press Run to see the list.
2. Type words in Search to narrow it, and a number in Open message number to read one.
3. Choose an Export and press Run again to save the messages.

- The mailbox is read on this device; only a PDF export goes to the Devvy engine's browser, when the desktop app runs. Very large mailboxes (several gigabytes) may not fit in the browser's memory; split them first or use the desktop app.
- Messages are split at the "From " lines MBOX uses between messages, and ">From " lines inside a message are restored.
- One PDF holds up to 200 messages, each starting on a new page; search first to pick them. It is printed by the Devvy engine's browser when the desktop app runs.
- The CSV has a row per message with the date, sender, recipients, subject, number of attachments and the text.

Input:

- Mailbox (.mbox): one file (.mbox, .mbx, .mbs, application/mbox). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Search | Text. Accepts {{variables}}. |  |
| Order | One of: As in the file, Newest first, Oldest first | As in the file |
| Open message number | The number in the # column. 0 shows only the list. Number, from 0 | 0 |
| Export | One of: Nothing, EML files in a ZIP, One PDF, CSV with the text | Nothing |
| Export which | One of: Every message in the list (after Search), Only the open message | Every message in the list (after Search) |

Also found by searching for: EML to PDF (`eml-to-pdf`), MSG to PDF (`msg-to-pdf`), EML to HTML (`eml-to-html`), MSG to HTML (`msg-to-html`), MBOX viewer (`mbox-viewer`), MBOX to CSV (`mbox-to-csv`), MBOX to EML (`mbox-to-eml`), MBOX to PDF (`mbox-to-pdf`).

## EPUB Reader

Read EPUB, MOBI and AZW3 books on this device: contents, chapter to chapter, text size, serif or sans, and light, sepia or dark pages.

Opens an e-book for reading in the browser, without installing a reader app. Nothing is uploaded: the book is read on this device.

1. Choose Open or drop an .epub, .mobi or .azw3 file on the screen.
2. Use the contents on the left to jump to a chapter, or the arrows to go to the previous or next one. The counter shows the chapter and how far through the book you are.
3. Change the text size with the A buttons, and choose serif or sans, a narrow or wide line, and light, sepia or dark pages. These settings are remembered on this device.

Example:

```
in:  novel.epub
out: The book in one scrolling page, with its contents beside it
```

- The book's own fonts, colours and layout are replaced by the reading style chosen here, so every book reads the same way. Pictures and tables are kept.
- Scripts in a book never run. Links to websites open in a new tab.
- Kindle books are converted to EPUB in memory first (see Ebook Converter). Books with DRM cannot be opened.

Also found by searching for: Ebook reader (`ebook-reader`), MOBI and AZW3 reader (`mobi-reader`).

## Excel Convert

Convert Excel workbooks to CSV, TSV, JSON, HTML, Markdown, SQL, XML and PDF, build .xlsx files from CSV, TSV, JSON, HTML tables, Markdown tables and Word tables, and change between Excel, XLS, OpenDocument (.ods) and Apple Numbers.

### Excel to CSV

Search name: `xlsx-to-csv` · runs on the device · updates as you type

Turns each sheet of a workbook into a CSV file (comma-separated text), the format almost every database, script and import screen accepts.

1. Choose the workbook.
2. Pick First sheet, All sheets, or one sheet by its name or number.
3. With one sheet the CSV is shown and can be copied or downloaded. With All sheets you get one file per sheet, named after the sheet, and a button that zips them.

Example:

```
in:  A sheet with Name | Joined | Score and Ada | 31-Mar-24 | 91.50
out: Name,Joined,Score
Ada,2024-03-31,91.5
```

With Cell values set to As displayed the same row is Ada,31-Mar-24,91.50.

- Reads .xlsx, .xlsm, .xlsb, .xls, .ods, .csv and .tsv. Formulas are exported as their last calculated result. Hidden sheets are included when All sheets is chosen.
- Values are quoted only when they contain the separator, a quote or a line break. Empty rows at the bottom and empty columns at the right are left out.
- CSV holds values only: formulas, formatting, merged cells and column widths are not carried over.

Input:

- Spreadsheet (.xlsx, .xls, .ods, .csv): one file (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv, .tab, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Sheets | One of: First sheet, All sheets, One sheet by name or number | First sheet |
| Sheet name or number | The name on the sheet tab, or its position counting from 1. Text. Accepts {{variables}}. |  |
| Cell values | Stored values gives numbers at full precision and dates as 2024-03-31. As displayed gives the text Excel shows, for example 1,234.50 or 31-Mar-24. One of: Stored values (full precision, ISO dates), As displayed in the sheet | Stored values (full precision, ISO dates) |
| Separator | Excel in many European locales expects semicolons. One of: Comma, Semicolon, Pipe | Comma |
| Add a UTF-8 mark so Excel shows accents correctly | Adds the byte order mark at the start of each downloaded file. Excel on Windows needs it to read non-English characters in a CSV; most other programs do not. On or off | Off |
| Quote every value | On or off | Off |
| Neutralise text that starts with = + - @ | Puts an apostrophe before such text so a spreadsheet program does not run it as a formula when the CSV is opened. Turn on for files that contain text typed by other people. On or off | Off |

### Excel to TSV

Search name: `xlsx-to-tsv` · runs on the device · updates as you type

Turns each sheet into tab-separated text (TSV). Paste it straight into another spreadsheet or use it where values contain many commas.

- Reads .xlsx, .xlsm, .xlsb, .xls, .ods, .csv and .tsv. Formulas are exported as their last calculated result. Hidden sheets are included when All sheets is chosen.
- A value that itself contains a tab or a line break is quoted, as in CSV.

Input:

- Spreadsheet (.xlsx, .xls, .ods, .csv): one file (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv, .tab, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Sheets | One of: First sheet, All sheets, One sheet by name or number | First sheet |
| Sheet name or number | The name on the sheet tab, or its position counting from 1. Text. Accepts {{variables}}. |  |
| Cell values | Stored values gives numbers at full precision and dates as 2024-03-31. As displayed gives the text Excel shows, for example 1,234.50 or 31-Mar-24. One of: Stored values (full precision, ISO dates), As displayed in the sheet | Stored values (full precision, ISO dates) |

### Excel to JSON

Search name: `xlsx-to-json` · runs on the device · updates as you type

Turns a sheet into JSON. With objects, the first row gives the key names and every later row becomes one object.

Example:

```
in:  Name | Score | Passed
Ada | 91.5 | TRUE
out: [
  {
    "Name": "Ada",
    "Score": 91.5,
    "Passed": true
  }
]
```

- Reads .xlsx, .xlsm, .xlsb, .xls, .ods, .csv and .tsv. Formulas are exported as their last calculated result. Hidden sheets are included when All sheets is chosen.
- With All sheets the result is one object with a key per sheet name.
- Repeated column names get a number (Name, Name 2) and unnamed columns become Column 3 and so on. Completely empty rows are skipped in object form.
- Dates are written as text in ISO form (2024-03-31, or 2024-03-31T14:30:00 when the cell has a time).

Input:

- Spreadsheet (.xlsx, .xls, .ods, .csv): one file (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv, .tab, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Sheets | One of: First sheet, All sheets, One sheet by name or number | First sheet |
| Sheet name or number | The name on the sheet tab, or its position counting from 1. Text. Accepts {{variables}}. |  |
| Each row as | One of: An object keyed by column name, An array of values | An object keyed by column name |
| First row holds column names | On or off | On |
| Value types | One of: Numbers, booleans and ISO dates, Everything as the text shown in the sheet | Numbers, booleans and ISO dates |
| Empty cells | One of: null, Leave the key out, Empty text "" | null |
| Indent | One of: 2 spaces, 4 spaces, Compact, one line | 2 spaces |

### Excel to HTML table

Search name: `xlsx-to-html` · runs on the device · updates as you type

Turns sheets into HTML tables you can paste into a web page, an email or a CMS. The preview shows how it looks; Copy gives the markup.

- Reads .xlsx, .xlsm, .xlsb, .xls, .ods, .csv and .tsv. Formulas are exported as their last calculated result. Hidden sheets are included when All sheets is chosen.
- The table carries cell text only. Number cells get class="n" so they can be right-aligned. Cell colours, fonts and merged cells are not reproduced; for a faithful look use Excel to PDF.

Input:

- Spreadsheet (.xlsx, .xls, .ods, .csv): one file (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv, .tab, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Sheets | One of: First sheet, All sheets, One sheet by name or number | First sheet |
| Sheet name or number | The name on the sheet tab, or its position counting from 1. Text. Accepts {{variables}}. |  |
| Cell values | Stored values gives numbers at full precision and dates as 2024-03-31. As displayed gives the text Excel shows, for example 1,234.50 or 31-Mar-24. One of: Stored values (full precision, ISO dates), As displayed in the sheet | Stored values (full precision, ISO dates) |
| First row holds column names | On or off | On |
| Output | One of: A complete page with simple styling, Only the <table> markup | A complete page with simple styling |

### Excel to Markdown table

Search name: `xlsx-to-markdown` · runs on the device · updates as you type

Turns a sheet into a Markdown table. Columns are padded so the source is readable, and columns that hold only numbers are right-aligned.

Example:

```
in:  Item | Qty
Pen | 12
out: | Item | Qty |
| ---- | --: |
| Pen  |  12 |
```

- Reads .xlsx, .xlsm, .xlsb, .xls, .ods, .csv and .tsv. Formulas are exported as their last calculated result. Hidden sheets are included when All sheets is chosen.
- A | inside a cell is escaped and a line break becomes <br>. With All sheets each table gets a heading with the sheet name.

Input:

- Spreadsheet (.xlsx, .xls, .ods, .csv): one file (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv, .tab, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Sheets | One of: First sheet, All sheets, One sheet by name or number | First sheet |
| Sheet name or number | The name on the sheet tab, or its position counting from 1. Text. Accepts {{variables}}. |  |
| Cell values | Stored values gives numbers at full precision and dates as 2024-03-31. As displayed gives the text Excel shows, for example 1,234.50 or 31-Mar-24. One of: Stored values (full precision, ISO dates), As displayed in the sheet | As displayed in the sheet |
| First row holds column names | On or off | On |

### Excel to SQL

Search name: `xlsx-to-sql` · runs on the device · updates as you type

Writes the SQL that recreates a sheet as a database table: a CREATE TABLE statement with a type worked out for each column, then INSERT statements for the rows. The first row must hold the column names.

Example:

```
in:  Name | Joined | Score
Ada | 2024-03-31 | 91.5
out: CREATE TABLE "sheet1" (
  "name" TEXT NOT NULL,
  "joined" DATE NOT NULL,
  "score" NUMERIC NOT NULL
);

INSERT INTO "sheet1" ("name", "joined", "score") VALUES ('Ada', '2024-03-31', 91.5);
```

- Reads .xlsx, .xlsm, .xlsb, .xls, .ods, .csv and .tsv. Formulas are exported as their last calculated result. Hidden sheets are included when All sheets is chosen.
- Types: a column of whole numbers is INTEGER (BIGINT past 2,147,483,647), other numbers are NUMERIC or DECIMAL, TRUE/FALSE is BOOLEAN (BIT or 0/1 where the database has no boolean), date cells are DATE or TIMESTAMP, anything mixed is text. A column with no empty cells is NOT NULL.
- Quotes in text are doubled, and backslashes too for MySQL. Identifiers are quoted in the style of the chosen database. Review the script before running it against real data.

Input:

- Spreadsheet (.xlsx, .xls, .ods, .csv): one file (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv, .tab, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Sheets | One of: First sheet, All sheets, One sheet by name or number | First sheet |
| Sheet name or number | The name on the sheet tab, or its position counting from 1. Text. Accepts {{variables}}. |  |
| Database | One of: PostgreSQL, MySQL / MariaDB, SQLite, SQL Server, Oracle | PostgreSQL |
| Table name | Left empty, each table is named after its sheet. Names are lower-cased and spaces become underscores. Text. Accepts {{variables}}. |  |
| Include CREATE TABLE | On or off | On |
| Include DROP TABLE first | On or off | Off |
| Rows per INSERT | Several rows per statement load much faster. Oracle always gets one row per statement. Number, from 1 to 1000 | 500 |

### Excel to XML

Search name: `xlsx-to-xml` · runs on the device · updates as you type

Turns a sheet into a simple XML document: a root element holding one element per row.

Example:

```
in:  Name | Score
Ada | 91.5
out: <?xml version="1.0" encoding="UTF-8"?>
<rows>
  <row>
    <Name>Ada</Name>
    <Score>91.5</Score>
  </row>
</rows>
```

- Reads .xlsx, .xlsm, .xlsb, .xls, .ods, .csv and .tsv. Formulas are exported as their last calculated result. Hidden sheets are included when All sheets is chosen.
- Column names are made into valid element names: characters XML does not allow become underscores and a name that starts with a digit gets a leading underscore. With All sheets, each sheet becomes its own file.
- This is plain data XML, not the Excel 2003 "XML Spreadsheet" format.

Input:

- Spreadsheet (.xlsx, .xls, .ods, .csv): one file (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv, .tab, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Sheets | One of: First sheet, All sheets, One sheet by name or number | First sheet |
| Sheet name or number | The name on the sheet tab, or its position counting from 1. Text. Accepts {{variables}}. |  |
| Cell values | Stored values gives numbers at full precision and dates as 2024-03-31. As displayed gives the text Excel shows, for example 1,234.50 or 31-Mar-24. One of: Stored values (full precision, ISO dates), As displayed in the sheet | Stored values (full precision, ISO dates) |
| First row holds column names | On or off | On |
| Root element | Text. Accepts {{variables}}. | rows |
| Row element | Text. Accepts {{variables}}. | row |
| Values as attributes instead of child elements | On or off | Off |

### Excel to PDF

Search name: `xlsx-to-pdf` · runs on the device, or on the Devvy engine when it is running · press Run

Makes a PDF of the chosen sheets. Each sheet starts on a new page as a table of the values as they are displayed, and the Summary tab says which method was used.

- With the Devvy backend running, its browser engine prints the tables: merged cells are joined, long text wraps, every script is drawn and the text can be selected. Without it the PDF is drawn on this device as a plain grid: long values are cut to the column width and characters outside Latin, Greek and Cyrillic may show as "?".
- This is a table print, not a copy of Excel's own print layout: cell colours, fonts, borders, charts, pictures, print areas and page breaks set in Excel are not reproduced. For that, print to PDF from Excel or from SheetVue.
- Hidden rows and columns are left out. Very wide sheets are printed in a smaller type size; past about 20 columns consider landscape A3.

Input:

- Spreadsheet (.xlsx, .xls, .ods, .csv): one file (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv, .tab, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Sheets | One of: First sheet, All sheets, One sheet by name or number | All sheets |
| Sheet name or number | The name on the sheet tab, or its position counting from 1. Text. Accepts {{variables}}. |  |
| Paper | One of: A4, A3, A5, Letter, Legal, Tabloid | A4 |
| Orientation | One of: Automatic (landscape for wide sheets), Portrait, Landscape | Automatic (landscape for wide sheets) |
| Repeat the first row on every page | On or off | On |
| Convert with | Best available sends the sheet content to the Devvy backend on this computer when it is running, for a better result. This device only never sends anything. One of: Best available, This device only | Best available |

### CSV or TSV to Excel

Search name: `csv-to-xlsx` · runs on the device · updates as you type

Turns CSV or TSV text into a real Excel workbook. Unlike opening a CSV in Excel directly, nothing is guessed silently: codes with leading zeros stay intact and you choose how ambiguous dates are read.

1. Choose one or more files, or paste the text.
2. Check the Summary tab: it shows how many cells became numbers, dates or booleans.
3. Download the workbook from the Workbook tab.

Example:

```
in:  id,joined,score
007,2024-03-31,91.5
out: A workbook where 007 is text, 2024-03-31 is a date cell and 91.5 is a number.
```

- Files are read as UTF-8. The separator is detected from the first lines unless you set it. Quoted values may contain separators and line breaks.
- Each file becomes a sheet named after the file. Sheet names are cut to Excel's limit of 31 characters.
- An .xlsx sheet holds at most 1,048,576 rows and 16,384 columns.

Input:

- CSV or TSV files: one or more files (.csv, .tsv, .tab, .txt, text/csv, text/plain). Drop, browse or paste.
- or paste the text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Separator | One of: Detect, Comma, Semicolon, Tab, Pipe | Detect |
| First row holds column names | On or off | On |
| Detect numbers, dates and TRUE/FALSE | On: 1234.5, 1,234.50, 12%, 2024-03-31 and TRUE become real numbers, dates and booleans. Values with leading zeros (007) and numbers longer than 15 digits always stay text so they are not damaged. Off: every cell is text. On or off | On |
| Dates written as 31/03/2024 | ISO dates (2024-03-31) are always recognised. Slash and dot dates are ambiguous, so say which order the file uses or leave them as text. One of: Leave as text, Read as day/month/year, Read as month/day/year | Leave as text |
| Bold, shaded header row | On or off | On |
| Freeze the header row | On or off | On |
| Add filter buttons to the header | On or off | On |
| Fit column widths to the content | On or off | On |

### JSON to Excel

Search name: `json-to-xlsx` · runs on the device · updates as you type

Turns JSON into a workbook. An array of objects becomes one sheet with a column per key; an object holding several arrays becomes one sheet per key.

Example:

```
in:  [{"name":"Ada","address":{"city":"London"},"tags":["a","b"]}]
out: Columns: name | address.city | tags, with the row Ada | London | a, b
```

- Columns appear in the order their keys are first seen. Nested objects are flattened to dotted column names; arrays of plain values are joined with commas and arrays of objects are kept as JSON text in the cell.
- An array of arrays is written as it is, row by row.

Input:

- JSON file: one file (.json, application/json). Drop, browse or paste.
- or paste JSON: text (json). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Bold, shaded header row | On or off | On |
| Freeze the header row | On or off | On |
| Add filter buttons to the header | On or off | On |
| Fit column widths to the content | On or off | On |
| Turn ISO date text into date cells | JSON has no date type. On: text such as "2024-03-31" or "2024-03-31T14:30:00" becomes a date cell. JSON numbers and booleans always keep their type; other text stays text. On or off | On |

### HTML table to Excel

Search name: `html-table-to-xlsx` · runs on the device · updates as you type

Pulls the tables out of HTML and writes them to a workbook, one sheet per table. Use it for a saved web page or for table markup copied from a page's source.

- A cell that spans several columns or rows keeps its text in the first cell and leaves the others empty. Tags inside a cell are dropped and <br> becomes a line break. Nested tables are each read as their own sheet.
- A sheet is named after the table's caption or id when it has one, otherwise Table 1, Table 2 and so on.
- The HTML is parsed, never run: scripts in it do nothing and nothing is fetched from the web.

Input:

- HTML file: one file (.html, .htm, text/html). Drop, browse or paste.
- or paste HTML: text (html). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| First row holds column names | On or off | On |
| Detect numbers, dates and TRUE/FALSE | On: 1234.5, 1,234.50, 12%, 2024-03-31 and TRUE become real numbers, dates and booleans. Values with leading zeros (007) and numbers longer than 15 digits always stay text so they are not damaged. Off: every cell is text. On or off | On |
| Dates written as 31/03/2024 | ISO dates (2024-03-31) are always recognised. Slash and dot dates are ambiguous, so say which order the file uses or leave them as text. One of: Leave as text, Read as day/month/year, Read as month/day/year | Leave as text |
| Bold, shaded header row | On or off | On |
| Freeze the header row | On or off | On |
| Add filter buttons to the header | On or off | On |
| Fit column widths to the content | On or off | On |

### Excel, XLS, ODS and Numbers formats

Search name: `spreadsheet-convert` · runs on the device, or on the Devvy engine when it is running · press Run

Saves a workbook in another spreadsheet format: OpenDocument for LibreOffice, Excel 97-2003 for old software, .xlsx from .xls, .ods or Apple Numbers, or CSV.

- On this device (SheetJS): values, formulas, sheet names and number formats are carried over; cell colours, borders, column widths, charts, pictures, comments and macros are not.
- With the Devvy desktop app running and LibreOffice installed, Best available converts with LibreOffice, which keeps the formatting, merged cells and charts. CSV and TSV input is always read on this device.
- Apple Numbers files are read on this device for recent versions; when one cannot be read, LibreOffice on the engine usually can.
- CSV gives one file per sheet chosen under Sheets, encoded as UTF-8 with a byte-order mark so Excel opens accents correctly.

Input:

- Spreadsheet (.xlsx, .xls, .ods, .numbers, .csv): one file (.xlsx, .xlsm, .xlsb, .xls, .ods, .fods, .numbers, .csv, .tsv, application/vnd.oasis.opendocument.spreadsheet, application/vnd.ms-excel). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| To | One of: Excel (.xlsx), OpenDocument (.ods), Excel 97-2003 (.xls), CSV | Excel (.xlsx) |
| Sheets | One of: First sheet, All sheets, One sheet by name or number | First sheet |
| Sheet name or number | The name on the sheet tab, or its position counting from 1. Text. Accepts {{variables}}. |  |
| Convert with | Best available uses LibreOffice on the Devvy engine when it is installed, which keeps formatting and charts, and this device otherwise. This device only never sends the file anywhere. One of: Best available, This device only, LibreOffice on the Devvy engine | Best available |

### Word tables to Excel

Search name: `docx-tables-to-xlsx` · runs on the device · press Run

Copies the tables out of a Word document into a workbook, one sheet per table, so the figures can be sorted, filtered and added up.

- Cells merged across or down stay merged in the sheet. A cell with several paragraphs keeps them as lines in one cell. A table inside a table cell gets its own sheet.
- A sheet is named after the caption above its table when that starts with "Table", otherwise Table 1, Table 2 and so on.
- Everything runs on this device. For tables in a PDF use PDF to Excel; for a picture of a table use Image to Excel in Image to Text.

Input:

- Word document (.docx): one file (.docx, .docm, application/vnd.openxmlformats-officedocument.wordprocessingml.document). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| First row holds column names | On or off | On |
| Detect numbers, dates and TRUE/FALSE | On: 1234.5, 1,234.50, 12%, 2024-03-31 and TRUE become real numbers, dates and booleans. Values with leading zeros (007) and numbers longer than 15 digits always stay text so they are not damaged. Off: every cell is text. On or off | On |
| Dates written as 31/03/2024 | ISO dates (2024-03-31) are always recognised. Slash and dot dates are ambiguous, so say which order the file uses or leave them as text. One of: Leave as text, Read as day/month/year, Read as month/day/year | Leave as text |
| Bold, shaded header row | On or off | On |
| Freeze the header row | On or off | On |
| Add filter buttons to the header | On or off | On |
| Fit column widths to the content | On or off | On |

### Markdown table to Excel

Search name: `markdown-table-to-xlsx` · runs on the device · updates as you type

Finds the pipe tables in Markdown text and writes each one to its own sheet.

- A table needs a header line followed by a line of dashes, as in GitHub Markdown. Bold, italic, code and link marks are removed from the cell text; \| is read as a literal |.
- A sheet is named after the nearest heading above its table, otherwise Table 1, Table 2 and so on.

Input:

- Markdown file: one file (.md, .markdown, .txt, text/markdown, text/plain). Drop, browse or paste.
- or paste Markdown: text (markdown). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Detect numbers, dates and TRUE/FALSE | On: 1234.5, 1,234.50, 12%, 2024-03-31 and TRUE become real numbers, dates and booleans. Values with leading zeros (007) and numbers longer than 15 digits always stay text so they are not damaged. Off: every cell is text. On or off | On |
| Dates written as 31/03/2024 | ISO dates (2024-03-31) are always recognised. Slash and dot dates are ambiguous, so say which order the file uses or leave them as text. One of: Leave as text, Read as day/month/year, Read as month/day/year | Leave as text |
| Bold, shaded header row | On or off | On |
| Freeze the header row | On or off | On |
| Add filter buttons to the header | On or off | On |
| Fit column widths to the content | On or off | On |

Also found by searching for: ODS to Excel (`ods-to-xlsx`), Excel to ODS (`xlsx-to-ods`), XLS to XLSX (`xls-to-xlsx`), XLSX to XLS (`xlsx-to-xls`), Numbers to Excel (`numbers-to-xlsx`), Numbers to CSV (`numbers-to-csv`), ODS to CSV (`ods-to-csv`), CSV to ODS (`csv-to-ods`), ODS to PDF (`ods-to-pdf`), Word table to Excel (`word-table-to-excel`), Word to Excel (`docx-to-xlsx`).

## Excel Tools

Merge, split, combine and compare workbooks, remove duplicates, clean data, pivot and unpivot, find and replace, audit formulas and links, turn formulas into values, remove protection and metadata.

### Merge workbooks

Search name: `xlsx-merge` · runs on the device · updates as you type

Joins several spreadsheets. Sheets side by side copies every sheet into one workbook. Rows appended stacks the rows of all files into a single table, which is what you want for monthly exports that share the same columns.

1. Add the files (.xlsx, .xls, .ods, .csv or .tsv, mixed freely).
2. Choose how to merge. For Rows appended, leave the header option on when the files have a header row.
3. Download the merged workbook. The Summary tab lists what came from each file.

Example:

```
in:  jan.csv with Name,Total and feb.csv with Total,Name,Region
out: One sheet with Source file | Name | Total | Region; January rows have an empty Region.
```

- Header matching ignores upper and lower case and spaces around the name. Empty rows are skipped.
- With sheets side by side, a sheet name already in use gets the file name in front, cut to Excel's 31 characters.
- The result is a new workbook built from the cell values: numbers, dates, text, number formats and column widths are kept, and formulas in sheets that are not changed are kept. Cell colours, fonts, borders, charts, pictures and conditional formatting are not carried over. To change a workbook and keep all of that, edit it in SheetVue.

Input:

- Spreadsheets to merge: one or more files (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv, .tab, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Merge as | One of: Sheets side by side in one workbook, Rows appended into one sheet | Sheets side by side in one workbook |
| Take from each file | One of: Every sheet, Only the first sheet | Every sheet |
| First row holds column names | On: columns are matched by their header text, so files with columns in a different order, or with extra columns, line up correctly. Off: columns are matched by position. On or off | On |
| Add a column naming the source file | On or off | On |

### Split a sheet

Search name: `xlsx-split` · runs on the device · updates as you type

Breaks a large sheet into parts: one part for each distinct value of a column (one file per region, per customer, per month), or parts of a fixed number of rows. It can also save every sheet of a workbook as its own file.

1. Choose the file and, if it is not the first sheet, name the sheet.
2. For a split by column, type the column's header text or letter.
3. Run. Each part repeats the header row. Use the zip button to download all parts at once.

- Parts are named after the column value; characters that are not allowed in file names are replaced. Rows with an empty value go to a part called (blank).
- A split by column into sheets is limited by Excel's 31-character sheet names; values that are longer are cut and numbered.
- The result is a new workbook built from the cell values: numbers, dates, text, number formats and column widths are kept, and formulas in sheets that are not changed are kept. Cell colours, fonts, borders, charts, pictures and conditional formatting are not carried over. To change a workbook and keep all of that, edit it in SheetVue.

Input:

- Spreadsheet (.xlsx, .xls, .ods, .csv): one file (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv, .tab, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Sheet | The name on the sheet tab, or its position counting from 1. Leave empty for the first sheet. Text. Accepts {{variables}}. |  |
| First row holds column names | On or off | On |
| Split by | One of: Each distinct value in a column, A fixed number of rows, Each sheet of the workbook into its own file | Each distinct value in a column |
| Column | Give a column by its header text, its letter (A, B, AA) or its number counting from 1. Text. Accepts {{variables}}. |  |
| Rows per part | Number, from 1 | 1000 |
| Write parts as | One of: Separate .xlsx files, Sheets of one workbook, Separate .csv files | Separate .xlsx files |

### Combine sheets into one

Search name: `xlsx-combine-sheets` · runs on the device · updates as you type

Turns a workbook with one sheet per month, region or person into a single table, with a column that says which sheet each row came from.

- Columns are matched by header text, ignoring case. A column that exists in only some sheets is left empty for the others.
- The result is a new workbook built from the cell values: numbers, dates, text, number formats and column widths are kept, and formulas in sheets that are not changed are kept. Cell colours, fonts, borders, charts, pictures and conditional formatting are not carried over. To change a workbook and keep all of that, edit it in SheetVue.

Input:

- Spreadsheet (.xlsx, .xls, .ods, .csv): one file (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv, .tab, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| First row holds column names | On: columns are matched by header text across sheets. Off: by position. On or off | On |
| Add a column with the sheet name | On or off | On |
| Include hidden sheets | On or off | Off |

### Compare two workbooks

Search name: `xlsx-compare` · runs on the device · updates as you type

Shows what differs between two versions of a workbook. Sheets are paired by name. You get a count per sheet, a table of every differing cell with its old and new value, and a copy of the newer workbook with the differences coloured.

1. Choose the original file and the changed file.
2. If rows may have been inserted, deleted or sorted, enter the column that identifies a row (for example ID) in Match rows by column.
3. Read the Differences tab, or download the highlighted workbook: yellow is changed, green is added, red is removed (the old value is written back into the cell so you can see it).

- Numbers are equal when they match to nine significant digits, so tiny floating-point noise is not reported. Text is compared exactly, including case and spaces.
- Formatting changes (colours, fonts, widths) are not compared, only cell content.
- With a key column, rows that exist only in the original are listed at the bottom of the highlighted sheet in red. Rows with a repeated key are matched once, in order.
- A sheet that exists in only one file is reported in the summary and not compared cell by cell.
- The highlighted workbook carries values only, not the original formatting.

Input:

- Original (before): one file (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv, .tab, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv). Drop, browse or paste.
- Changed (after): one file (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv, .tab, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Match rows by column | Leave empty to compare cell by cell in place (A1 with A1). Enter a column that identifies each row, such as an ID, and rows are matched by that value instead, so inserted, deleted or re-sorted rows are reported as such rather than as hundreds of changed cells. Give a column by its header text, its letter (A, B, AA) or its number counting from 1. Text. Accepts {{variables}}. |  |
| Compare | One of: Values, Formulas where a cell has one, values elsewhere | Values |

### Remove duplicate rows

Search name: `xlsx-remove-duplicates` · runs on the device · updates as you type

Removes repeated rows from a sheet, like Excel's Remove Duplicates, and also lists which rows were removed so you can check them.

Example:

```
in:  Email column with a@x.com, A@x.com, b@x.com and Ignore case on
out: Rows 2 and 4 kept; row 3 removed.
```

- Row numbers in the Removed rows tab are the row numbers of the original sheet.
- The result is a new workbook built from the cell values: numbers, dates, text, number formats and column widths are kept, and formulas in sheets that are not changed are kept. Cell colours, fonts, borders, charts, pictures and conditional formatting are not carried over. To change a workbook and keep all of that, edit it in SheetVue.

Input:

- Spreadsheet (.xlsx, .xls, .ods, .csv): one file (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv, .tab, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Sheet | The name on the sheet tab, or its position counting from 1. Leave empty for the first sheet. Text. Accepts {{variables}}. |  |
| First row holds column names | On or off | On |
| Compare only these columns | A comma-separated list, for example Email, Phone. Two rows are duplicates when they match in every listed column. Give a column by its header text, its letter (A, B, AA) or its number counting from 1. Text. Accepts {{variables}}. |  |
| Ignore upper and lower case | On or off | Off |
| Ignore spaces around values | On or off | On |
| Keep | One of: The first of each set, The last of each set | The first of each set |

### Clean data

Search name: `xlsx-clean` · runs on the device · updates as you type

Fixes the usual problems in exported or hand-typed data in one pass, and reports how many cells each fix touched.

Example:

```
in:  "  Ada  Lovelace " | "1,234.50" | "2024-03-31" (all text)
out: "Ada Lovelace" | 1234.5 (number) | 31 March 2024 (date)
```

- The header row is never converted to numbers or dates.
- Cells that already hold real numbers or dates are not touched. Formulas are kept.
- The result is a new workbook built from the cell values: numbers, dates, text, number formats and column widths are kept, and formulas in sheets that are not changed are kept. Cell colours, fonts, borders, charts, pictures and conditional formatting are not carried over. To change a workbook and keep all of that, edit it in SheetVue.

Input:

- Spreadsheet (.xlsx, .xls, .ods, .csv): one file (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv, .tab, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Sheets | One of: All sheets, One sheet | All sheets |
| Sheet | The name on the sheet tab, or its position counting from 1. Leave empty for the first sheet. Text. Accepts {{variables}}. |  |
| First row holds column names | On or off | On |
| Trim spaces and collapse repeated spaces | On or off | On |
| Remove invisible characters | Zero-width spaces, soft hyphens and control characters are removed, and non-breaking spaces become ordinary spaces. These often arrive with data copied from web pages and stop lookups from matching. On or off | On |
| Turn numbers stored as text into numbers | Text such as 1234.5, 1,234.50 or 12% becomes a number. Text with leading zeros (007) or more than 15 digits is left alone so codes and card numbers are not damaged. On or off | On |
| Turn date text into dates | Converted dates are shown as yyyy-mm-dd so every date in the column looks the same. One of: No, Only 2024-03-31 style, Also 31/03/2024 (day first), Also 03/31/2024 (month first) | Only 2024-03-31 style |
| Remove empty rows | On or off | On |
| Remove empty columns | On or off | On |

### Unpivot (wide to long)

Search name: `xlsx-unpivot` · runs on the device · updates as you type

Reshapes a cross-tab into a list: each value cell becomes its own row with the column heading beside it. Databases, pivot tables and charts want data in this long form.

Example:

```
in:  Product | Jan | Feb
Pen | 10 | 12
out: Product | Attribute | Value
Pen | Jan | 10
Pen | Feb | 12
```

- The first row must hold the column names.
- The result is a new workbook built from the cell values: numbers, dates, text, number formats and column widths are kept, and formulas in sheets that are not changed are kept. Cell colours, fonts, borders, charts, pictures and conditional formatting are not carried over. To change a workbook and keep all of that, edit it in SheetVue.

Input:

- Spreadsheet (.xlsx, .xls, .ods, .csv): one file (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv, .tab, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Sheet | The name on the sheet tab, or its position counting from 1. Leave empty for the first sheet. Text. Accepts {{variables}}. |  |
| Columns to keep as they are | The columns that identify a row. Every other column is turned into rows. Comma-separated. Give a column by its header text, its letter (A, B, AA) or its number counting from 1. Text. Accepts {{variables}}. | 1 |
| Name for the new name column | Text. Accepts {{variables}}. | Attribute |
| Name for the new value column | Text. Accepts {{variables}}. | Value |
| Skip empty cells | On or off | On |

### Pivot (summarise)

Search name: `xlsx-pivot` · runs on the device · updates as you type

Builds a summary table from a list: group the rows by one or more fields, optionally spread a second field across the columns, and total a value field. The result is plain values, so it can be sent on or loaded anywhere.

1. Choose the file. The first row must hold the column names.
2. Enter the row fields and the value field. Add a column field for a cross-tab.
3. Pick how to summarise and run.

Example:

```
in:  Region | Month | Amount
North | Jan | 10
North | Feb | 5
South | Jan | 7
out: Region | Jan | Feb | Total
North | 10 | 5 | 15
South | 7 |  | 7
Total | 17 | 5 | 22
```

- Sum, average, smallest and largest use number cells only; text in the value field is ignored by them.
- Rows and columns appear in the order their values are first seen. Sort the source first for a different order.
- This writes static values. For a pivot table that updates when the data changes, use the pivot table in SheetVue or Excel.

Input:

- Spreadsheet (.xlsx, .xls, .ods, .csv): one file (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv, .tab, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Sheet | The name on the sheet tab, or its position counting from 1. Leave empty for the first sheet. Text. Accepts {{variables}}. |  |
| Row fields | One row is made for each distinct combination of these columns. Comma-separated. Give a column by its header text, its letter (A, B, AA) or its number counting from 1. Text. Accepts {{variables}}. |  |
| Column field (optional) | Each distinct value of this column becomes a column of the result. Text. Accepts {{variables}}. |  |
| Value field | Text. Accepts {{variables}}. |  |
| Summarise by | One of: Sum, Count of non-empty cells, Average, Smallest, Largest, Count of distinct values, First value (reshape without summarising) | Sum |
| Add totals | On or off | On |

### Transpose

Search name: `xlsx-transpose` · runs on the device · updates as you type

Turns rows into columns and columns into rows, so the first row becomes the first column.

- Formulas are replaced by their values, because their cell references would point to the wrong cells after the swap. Merged cells are unmerged.
- A sheet may have at most 16,384 columns, so a sheet with more rows than that cannot be transposed.
- The result is a new workbook built from the cell values: numbers, dates, text, number formats and column widths are kept, and formulas in sheets that are not changed are kept. Cell colours, fonts, borders, charts, pictures and conditional formatting are not carried over. To change a workbook and keep all of that, edit it in SheetVue.

Input:

- Spreadsheet (.xlsx, .xls, .ods, .csv): one file (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv, .tab, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Sheet | The name on the sheet tab, or its position counting from 1. Leave empty for the first sheet. Text. Accepts {{variables}}. |  |

### Find and replace across sheets

Search name: `xlsx-find-replace` · runs on the device · updates as you type

Replaces text in all sheets of a workbook in one go and tells you how many cells changed. Formatting, charts and everything else in the file are left untouched.

1. Choose the workbook and type what to find and what to put in its place.
2. Run, then check the Changes tab, which shows the first 50 values before and after.
3. Download the workbook.

Example:

```
in:  Find: Ltd\.?$   Replace: Limited   (Regular expression on)
out: "Acme Ltd." becomes "Acme Limited"
```

- Text cells are searched in every sheet, including hidden ones. Numbers and dates are not text and are not changed; nor are sheet names, comments, headers and footers or text in charts and shapes.
- Cells that share the same text are stored once in an .xlsx, so the count is of distinct texts changed, which can be lower than the number of cells you see change.
- Inside a cell with mixed formatting (part bold, say), a match within one formatted part keeps the formatting. A match that spans parts takes the formatting of the part where it starts.
- The change is made inside the original file, so everything else (styles, charts, pictures, formulas, macros) stays exactly as it was. Only .xlsx and .xlsm files are accepted; save an .xls or .ods file as .xlsx first.

Input:

- Excel workbook (.xlsx, .xlsm): one file (.xlsx, .xlsm, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Find | Text. Accepts {{variables}}. |  |
| Replace with | Text. Accepts {{variables}}. |  |
| Regular expression | Treat Find as a JavaScript regular expression. In Replace with, $1 and $2 insert captured groups. On or off | Off |
| Match case | On or off | Off |
| Match the whole cell only | On or off | Off |
| Also inside formulas | Replaces within formula text too, for example to point formulas at a renamed sheet. Stored results are not recalculated here; Excel recalculates when the file is opened. On or off | Off |

### List formulas, names, links and hidden parts

Search name: `xlsx-audit` · runs on the device · updates as you type

Lays out what is inside a workbook besides the visible values: all formulas, the defined names, links to other files or the web, sheets that are hidden, and the data-validation rules. Use it before sharing a file or when taking over someone else's workbook.

- Hidden sheets come in two kinds. "hidden" can be shown again from the sheet tab menu in Excel. "veryHidden" does not appear in that menu at all and can only be shown from the VBA editor or a tool such as this one.
- External links are relationships to things outside the file: other workbooks used in formulas, hyperlinks, linked pictures and data connections. They can reveal file paths and server names.
- The formula list shows at most 10,000 formulas; the Summary tab gives the full count. Nothing in the file is changed.

Input:

- Excel workbook (.xlsx, .xlsm): one file (.xlsx, .xlsm, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet). Drop, browse or paste.

### Convert formulas to values

Search name: `xlsx-formulas-to-values` · runs on the device · updates as you type

Makes a copy of the workbook in which each formula cell holds the number or text it last showed. Use it to send results without the workings, to break links to other workbooks, or to stop values changing.

- The values are the results stored in the file when it was last saved in Excel. This tool does not recalculate. A file written by a program that does not store results has formula cells with no value; those become empty and are counted in the summary.
- Defined names, data validation and conditional-formatting rules that contain formulas are left in place.
- The change is made inside the original file, so everything else (styles, charts, pictures, formulas, macros) stays exactly as it was. Only .xlsx and .xlsm files are accepted; save an .xls or .ods file as .xlsx first.

Input:

- Excel workbook (.xlsx, .xlsm): one file (.xlsx, .xlsm, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Only this sheet | The exact name on the sheet tab. Leave empty to convert every sheet. Text. Accepts {{variables}}. |  |

### Remove sheet protection

Search name: `xlsx-unprotect` · runs on the device · updates as you type

Removes editing restrictions from a workbook: "Protect Sheet" (locked cells), "Protect Workbook" (locked structure, so sheets cannot be added, renamed or unhidden), ranges that need a password to edit, and the "read-only recommended" prompt. Use it on your own files when the protection password is lost.

- This removes editing restrictions, not a file-open password. Sheet protection does not encrypt anything: the file can already be opened and read by anyone, and the restriction is only a flag inside it, which is why it can be removed without the password. A workbook that asks for a password before it opens is encrypted and is a different matter: use Remove file-open password, which needs the password.
- Only use this on workbooks you own or are allowed to change.
- The change is made inside the original file, so everything else (styles, charts, pictures, formulas, macros) stays exactly as it was. Only .xlsx and .xlsm files are accepted; save an .xls or .ods file as .xlsx first.

Input:

- Excel workbook (.xlsx, .xlsm): one file (.xlsx, .xlsm, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet). Drop, browse or paste.

### Remove file-open password

Search name: `office-remove-open-password` · runs on the Devvy engine · press Run

Takes a workbook, document or presentation that asks for a password when opened and saves a copy that opens without one. You must know the password: the file is truly encrypted and cannot be opened without it.

1. Choose the file and type its password.
2. Run. The decrypted copy is checked to be a valid Office file before it is returned.

- This runs on the Devvy backend, which must be running. The file and the password are sent to it; nothing is kept after the response.
- Supported: the standard encryption of Office 2010 and later ("agile" encryption, AES) and of Office 2007 ("standard" encryption, AES-128). The older binary formats (.xls, .doc, .ppt) are not supported.
- Setting a file-open password is not available. openpyxl, python-docx and python-pptx cannot write encrypted files, and Devvy does not ship an encryptor it cannot verify against Office itself. To add a password, use File > Info > Protect > Encrypt with Password in Excel, Word or PowerPoint, or File > Save As with "Save with password" in LibreOffice.
- A password that only restricts editing (sheet protection) is a different thing: use Remove sheet protection.

Input:

- Password-protected file (.xlsx, .docx, .pptx): one file (.docx, .docm, .xlsx, .xlsm, .pptx, .pptm). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Password | The password that opens the file. It is sent with the file to the Devvy backend on this computer and is not stored. Text. Accepts {{variables}}. |  |

### Workbook properties and metadata removal

Search name: `xlsx-properties` · runs on the device · updates as you type

Shows who created and last saved a workbook, with which program and when. Remove personal metadata saves a copy without those details, like Excel's Document Inspector.

- Removed: author, last modified by, title, subject, keywords, comments, category, company, manager, custom properties, the saved file path, and the author names on cell comments (replaced by "Author"). Created and modified dates are kept.
- Not removed: the content itself. Names typed into cells, hidden sheets, defined names and links to other files stay; check them with "List formulas, names, links and hidden parts".
- The change is made inside the original file, so everything else (styles, charts, pictures, formulas, macros) stays exactly as it was. Only .xlsx and .xlsm files are accepted; save an .xls or .ods file as .xlsx first.

Input:

- Excel workbook (.xlsx, .xlsm): one file (.xlsx, .xlsm, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Action | One of: Show properties, Remove personal metadata | Show properties |

## Excel Viewer

Open .xlsx, .xls, .ods and .csv files quickly and read-only: sheet tabs, formatted values, frozen header, column filters and sort, search, and a cell inspector for value, formula and format.

Opens a spreadsheet for reading on a computer without Excel, and faster than a full editor for large files. It shows every sheet as a tab with values formatted as the file specifies, lets you filter, sort and search, and shows what is really stored in any cell. Nothing in the file is changed and it never leaves this device. To edit the file, use SheetVue.

1. Choose Open, or drop a file on the screen. It reads .xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv and .txt (XLSX viewer, XLS and ODS viewer).
2. Switch sheets with the tabs at the bottom. Hidden sheets are listed too, marked "(hidden)".
3. Header row keeps the first row fixed at the top as column names. Turn it off for sheets that have no header.
4. To sort, click a column letter: once for ascending, again for descending, a third time to return to file order. To filter, press the filter button and type in the box under a column; rows are kept when that cell contains the text. Several filters combine.
5. Search finds text in the cells of the current sheet, including inside formulas. Enter goes to the next match and Shift+Enter to the previous one.
6. Inspect a cell: click it. The strip above the grid shows what the cell displays, the value actually stored, its type, its formula if it has one, and its number format. Arrow keys move the selection and Ctrl/Cmd+C copies the cell.
7. Open in SheetVue to edit switches to the spreadsheet editor, where you open the same file to change and save it.

- Dates are stored in spreadsheets as numbers (days since 1900). The inspector shows that number beside the date so you can tell a real date from text that looks like one.
- Formulas show their last saved result, in italics; the viewer does not recalculate. A workbook saved by a program that does not store results shows those cells empty.
- Sorting and filtering change only what you see. Numbers sort before text, and empty cells always go last.
- Cell colours, fonts, borders, merged-cell layout, charts and pictures are not drawn: this is a fast data view. The status bar says how many merged ranges the sheet has. For the full look, open the file in SheetVue.
- Rows are drawn as you scroll, so sheets with hundreds of thousands of rows stay responsive. At most the first 200 columns of a sheet are shown; the status bar says when a sheet has more.
- A workbook protected with a file-open password cannot be read. Remove the password first with Excel Tools, Remove file-open password.
- CSV files are read as UTF-8 with the separator detected. Values with leading zeros and numbers longer than 15 digits are kept as text.

Also found by searching for: XLSX viewer (`xlsx-viewer`), XLS and ODS viewer (`xls-viewer`), Inspect a cell (value, formula, format) (`excel-cell-inspector`).

## Google Sheets

Read a Google Sheet through the Sheets API, preview it, download it as XLSX or CSV, send a local XLSX or CSV into it or into a new sheet, and keep a local file in sync with it, with a cell-by-cell merge when both sides changed.

_needs the backend_

Works with Google Sheets directly, not only as exported files. Open a sheet to see its cells, formulas and basic formatting; download it; send a spreadsheet file into it; or link a file on this computer to it and sync the two. Use it to pull data out of Google Sheets, to publish a local workbook as a Google Sheet, or to work on a sheet in a desktop spreadsheet app and send the changes back.

1. Connect a Google account in Connections (once).
2. Press "Choose a sheet" and use "Pick from Google Drive" to select the sheet, or paste its link if you already picked or created it with this app.
3. Google Sheets to Excel or CSV: press XLSX to download the whole spreadsheet as Google converts it, or "CSV of this sheet" for the tab you are looking at.
4. Excel or CSV to Google Sheets: press "Send a file into this sheet". An .xlsx file makes the whole spreadsheet match the file; a .csv or .tsv file replaces the contents of the tab you are looking at. "New Google Sheet from a file" creates a new spreadsheet instead.
5. Sync: in the desktop app choose a format and press "Save a linked copy". Edit the file in any spreadsheet app, then press Sync to send your changes and fetch other people's. Set an interval to sync automatically.

- Sync is not live co-editing. Changes other people make in Google Sheets appear in your file at the next sync, and yours appear for them then.
- When only one side changed, Sync sends or fetches. When both changed, edits to different cells are merged automatically. Cells changed on both sides are listed so you can choose "mine" or "cloud" for each, or keep one version whole, or take the cloud version and keep yours as a separate copy. Nothing is overwritten before you choose.
- Only the cells that differ are written to Google, so charts, data validation, conditional formatting, comments and protected ranges in the Google Sheet are left alone.
- What is carried between a file and a Google Sheet: values, formulas, number formats, bold, italic, underline, strikethrough, text and fill colours, alignment, wrapping, merged cells, frozen rows and columns, and column widths. Charts, images, pivot tables, filters and macros in an .xlsx file are not sent, and a linked .xlsx file is rewritten from the Google Sheet when cloud changes are fetched.
- A .csv file holds text only. When it is sent, each changed cell is entered as if typed, so Google decides whether "12.5" is a number or "2026-03-01" a date; the sheet's existing formats are kept. A linked .csv follows one tab of the spreadsheet.
- Formulas are sent as written. A function that exists in Excel but not in Google Sheets shows an error there.
- By default the app can open only sheets you picked with the Google file picker or that it created (Google's per-file permission). The picker needs a Google API key in the app's setup; without it, create sheets from files here and they stay available.
- A send or sync checks that the sheet has not changed since it was read. Google offers no way to make that check and the write in one step, so an edit made by someone else in the same second can be overtaken; the next sync detects it and merges.
- Very large sheets are read in one request and may be slow. Google limits converted XLSX downloads to 10 MB.
- Keeping a file on disk in sync needs the desktop app. In a web browser use the download and send buttons.

Also found by searching for: Google Sheets to Excel or CSV (`google-sheets-to-excel`), Excel or CSV to Google Sheets (`excel-to-google-sheets`), Sync a file with a Google Sheet (`google-sheets-sync`).

## Mail Merge

Fill a Word template with rows from a CSV, Excel or JSON file: one letter, certificate, invoice or label sheet per record, as DOCX or PDF.

Makes many personalised Word documents from one template and a list. The template is an ordinary .docx with placeholders in curly braces, such as {first_name}; the list is a CSV, Excel or JSON file with one row per document. Formatting in the template is kept exactly: a placeholder takes the formatting of the text it replaces.

1. Write the template in Word. Type a placeholder wherever a value should go: Dear {first_name} {last_name}. Save it as .docx.
2. Open the template and the data file (or drop both on the screen). Press Sample to see a working pair first.
3. Check Fields: each placeholder is matched to the column with the same name, ignoring capitals, spaces and punctuation. Pick another column where the names differ.
4. Step through the records in the preview with the arrows.
5. Choose the output: one DOCX per record in a zip, one DOCX with every record starting on a new page, one PDF per record in a zip, or one PDF.

Example:

```
in:  Template: Dear {first_name}, your balance is {balance | number:2}.   Data row: first_name=Ada, balance=1250.5
out: Dear Ada, your balance is 1,250.50.
```

- Conditions: {#vip}shown when vip has a value{/vip} and {^vip}shown when it does not{/vip}. In a text column, an empty cell, no, n, false, 0 and off count as "no". Comparisons work too: {#balance > 500}...{/}, {#country == "UK"}...{/}, with ==, !=, >, <, >= and <=. {/} closes the section opened last.
- Loops: set "One document per" to a column such as the order number. Rows that share a value then make one document, and {#rows}{item} x {qty}{/rows} repeats for each row; {$index} is the position in the loop and {count} the number of rows. Put {#rows} and {/rows} in their own paragraphs, or in the first and last cell of a table row, to repeat whole paragraphs or table rows. With JSON data any array in a record can be looped the same way, and {user.city} reads nested values.
- Filters change a value: {name | upper}, {name | lower}, {name | title}, {note | trim}, {nick | default:"customer"}, {amount | number:2} (thousands separators and fixed decimals).
- Line breaks inside a value become line breaks in the document. Values are inserted as plain text; pictures cannot be inserted from data.
- Excel values are used as they are displayed in the sheet (dates and currency as formatted). CSV and JSON values are used as written; format numbers with the number filter.
- Placeholders work in the body, tables, headers, footers, footnotes and text boxes. Word may split a placeholder into several formatting runs when it is edited; that is handled. If the template has a mistake, such as a brace that is never closed, the message names it.
- This is not Word's own mail merge format: MERGEFIELD codes inserted from Word's Mailings tab are not filled. Replace them with {placeholders}.
- One DOCX joins the filled documents as sections, so each record keeps its page layout and can restart page numbering at 1. Footnotes in the template are not supported in this mode: use one file per record.
- PDF output converts each filled document the same way as Word to PDF in Word Convert: with the Devvy backend running the text is selectable; without it pages are images. Filling the template always happens on this device; the documents are sent to the backend only for PDF output.
- Also found as "Fill a Word template" and "Bulk document generator": both are this screen. For a single document, use a data file with one row.

Also found by searching for: Fill a Word template (`docx-template-fill`), Bulk document generator (`bulk-document-generator`).

## Office File Inspector

Look inside any .docx, .xlsx or .pptx: its parts and what takes the space, document properties, fonts used, embedded files, macros and links to outside the file.

Search name: `office-file-inspector` · runs on the device · updates as you type

A modern Office file is a zip package of many small parts. This shows what the package holds, without opening it in Office: useful to check a file from someone else before opening it, to find out why a file is large, or to see what a file reveals about its author.

1. Choose a .docx, .xlsx or .pptx file (macro-enabled .docm, .xlsm and .pptm and templates work too).
2. Read the Summary tab first. The Macros row says clearly whether the file contains code that can run.
3. Use Size by content to see what takes the space, and Parts for every file inside the package, largest first.

- Macros: a file with a VBA project, Excel 4.0 macro sheets, ActiveX controls or a DDE field can run code on the computer that opens it. Only enable macros in files from people you trust. A file with no macros can still contain links that load content from the internet; see the External links tab.
- Fonts are the font names the content asks for. A font that is not marked embedded must be installed on the computer that opens the file, otherwise a substitute is used and the layout can shift.
- External links are things the file points to outside itself: hyperlinks, linked pictures, other workbooks, templates and data connections. They can reveal file paths, user names and server names.
- Sizes are before compression; the Summary gives the compressed total, which is close to the file size on disk.
- Nothing is changed and nothing is run: the file is only read, on this device. Password-protected (encrypted) files and the older .doc, .xls and .ppt formats cannot be inspected.
- To remove what you find, use Word Tools, Excel Tools or PowerPoint Tools (remove metadata, remove comments, compress images).

Input:

- Word, Excel or PowerPoint file: one file (.docx, .docm, .xlsx, .xlsm, .pptx, .pptm, .dotx, .dotm, .xltx, .xltm, .potx, .potm, .ppsx, .ppsm). Drop, browse or paste.

## Office to PDF (batch)

Convert many Word, Excel and PowerPoint files to PDF in one go, with progress per file and one zip to download.

Converts a whole set of Office files to PDF without doing them one by one. Mix Word (.docx), Excel (.xlsx, .xls, .ods, .csv) and PowerPoint (.pptx) files freely: each becomes its own PDF with the same name (Batch Word to PDF, Batch Excel to PDF, Batch PowerPoint to PDF).

1. Press Add files, or drop files on the screen. Add more at any time.
2. Press Convert. Files are converted one after another; the bar and the counter show progress and each row shows its own state. Stop ends the run after the current file.
3. Download a single PDF from its row, or all of them as one zip. Files that failed show the reason; press Convert again to retry only those.

- Each row says how its PDF was made, because the method decides the quality. With the Devvy backend running: LibreOffice is used when it is installed there (closest to the original layout); otherwise the file is rendered on this device and printed by the backend's browser engine (text can be selected). Without the backend: Word and PowerPoint files become PDFs of page images (the look is kept, the text cannot be selected) and spreadsheets become a plain grid.
- Word and PowerPoint layout is reproduced by a renderer, not by Office itself, so page breaks can fall in different places than in Word and unusual effects may be missing. Check important documents. Excel files are printed as tables of their values, one sheet after another, not with Excel's own print layout.
- When the backend is running, file content is sent to it on this computer for conversion. Without it everything stays in the app.
- Older .doc, .ppt and .rtf files are skipped: save them as .docx or .pptx first. Password-protected files fail with a message; remove the password first (Excel Tools, Remove file-open password).
- Two files with the same name but different types (report.docx and report.xlsx) are saved as report-docx.pdf and report-xlsx.pdf. For single files with more options, use Word Convert, Excel Convert or PowerPoint Convert.

Also found by searching for: Batch Word to PDF (`batch-docx-to-pdf`), Batch Excel to PDF (`batch-xlsx-to-pdf`), Batch PowerPoint to PDF (`batch-pptx-to-pdf`).

## PDF to Excel

Pull tables out of a PDF into .xlsx or CSV. Columns are detected from the text positions and can be adjusted with draggable guides on the page.

Turns the tables in a PDF into a spreadsheet. A PDF does not store tables, only pieces of text at positions on the page, so this tool rebuilds rows from text on the same line and columns from the bands of white space between them. You can see and correct the column boundaries on a picture of the page before exporting to XLSX or CSV (PDF to XLSX, PDF to CSV, Extract tables from a PDF).

1. Choose Open, or drop a PDF on the screen. The left side shows the page with a line (a guide) at each detected column boundary; the right side shows the resulting table.
2. If a column is split wrongly, fix the guides: click the page to add one, drag one to move it, double-click it (or select it and press Delete) to remove it. The arrow keys nudge a selected guide by one point, or ten with Shift. Reset to detected goes back to the automatic guides.
3. When every page has the same layout, set the guides on one page and turn on "Use on every page".
4. Choose the pages to export (for example 2-5, 8; empty means all), whether each page gets its own sheet or all pages go on one sheet, then press Export XLSX or Export CSV.

- This is an approximation by nature. It works well on statements, price lists and reports with clear columns. Tables with merged cells, cells that wrap over several lines, or columns separated only by ruled lines with tight text may need the guides adjusted. "Join wrapped lines" adds a line whose first column is empty to the row above it.
- "Table rows only" leaves out lines that fill a single column, such as titles, page headers and paragraphs. Turn it off to keep every line of the page.
- With "Detect numbers and dates" on, text such as 1,234.50, 12% and 2024-03-31 becomes real numbers and dates in the workbook. Codes with leading zeros stay text. Amounts written with a currency sign, in brackets for negatives, or with a comma as the decimal mark stay text; convert them with Excel Tools, Clean data, or in the sheet.
- A scanned PDF is a picture and has no text to read. Run it through OCR first (PDF tools, OCR), then open the result here. Rotated text is ignored.
- CSV export writes one file per page in a zip, or a single file when all pages are combined. With all pages on one sheet, the first column holds the page number.
- Everything happens on this device. For other conversions from PDF, see Word Convert (PDF to Word) and PowerPoint Convert (PDF to PowerPoint) in this category.

Also found by searching for: PDF to XLSX (`pdf-to-xlsx`), Extract tables from a PDF (`pdf-table-extractor`), PDF to CSV (`pdf-to-csv`).

## PowerPoint Convert

Convert PowerPoint decks to images, PDF, video, GIF, text, Markdown and speaker notes, and build decks from Markdown, outlines, pictures and PDFs. Also converts older .ppt, OpenDocument (.odp) and Keynote presentations.

### PowerPoint to images

Search name: `pptx-to-images` · runs on the device · press Run

Draws each slide of a .pptx file and saves it as a picture, for use in documents, web pages or messages. The result list has a button to download all pictures as one zip file.

1. Add the .pptx file.
2. Choose PNG or JPG and the width in pixels.
3. Press Run. Download single pictures or all of them as a zip.

- Slides are drawn on this device by a renderer that follows the PowerPoint file format closely but is not PowerPoint. Text, pictures, shapes, tables and most charts are drawn; animations, transitions, 3D effects, some gradients and SmartArt effects are not, and a font that is not installed on this device is replaced with a similar one.
- For a result that matches PowerPoint exactly, export from PowerPoint itself, or use PowerPoint to PDF here with LibreOffice installed on the backend and then PDF to images in the PDF category.
- Only .pptx files are read. Save older .ppt files as .pptx first.

Input:

- Presentation (.pptx): one file (.pptx, .pptm, application/vnd.openxmlformats-officedocument.presentationml.presentation). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Format | One of: PNG (sharp text, larger files), JPG (smaller files) | PNG (sharp text, larger files) |
| Width | The height follows from the slide shape: 1920 gives 1920 x 1080 for a 16:9 deck. Number, from 320 to 7680 (px) | 1920 px |
| JPG quality | Slider from 40 to 100 % | 90 % |
| Slides | Leave empty for every slide, or list them: 1-3, 7, 10- (10 to the end), odd, even, last. Text. Accepts {{variables}}. |  |

### PowerPoint to PDF

Search name: `pptx-to-pdf-office` · runs on the device, or on the Devvy engine when it is running · press Run

Converts a PowerPoint presentation to PDF, one slide per page at the slide size of the deck.

1. Add the presentation and press Run with Convert with left on Best available.
2. Read "Converted with" in the Notes tab to see which method produced the PDF.

- LibreOffice on the backend (tried first when it is installed there): closest to PowerPoint, with selectable text. It is the only method that reads older .ppt and OpenDocument .odp files. The file is uploaded to the backend.
- Browser engine on the backend: the slides are drawn on this device from their shapes, text, pictures, tables and charts, then printed to PDF by the backend. Text is selectable.
- This device only: the same drawing, saved as one picture per slide. Text cannot be selected and the file is larger.
- In both on-device drawings, animations and transitions are dropped, SmartArt and effects may look different, and fonts missing on this machine are substituted.
- When a method is missing, the message or the Notes tab says which of three situations applies. Backend offline: Best available falls back to page images made on this device for .pptx files, and choosing Browser engine or LibreOffice stops with a message asking you to start the backend. Backend running without LibreOffice: Best available uses the browser engine. Backend running without a browser engine (Chrome or Chromium): Best available uses LibreOffice if it is there and page images made on this device otherwise. "Why this method" in the Notes tab gives the reason. .ppt and .odp files cannot be converted without LibreOffice on the backend; the message says whether the backend is offline or LibreOffice is missing.
- Animations and transitions do not exist in a PDF; each slide appears in its final state. Hidden slides are included.

Input:

- Presentation (.pptx): one file (.pptx, .ppt, .odp, application/vnd.openxmlformats-officedocument.presentationml.presentation). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Convert with | Best available tries LibreOffice when it is installed, then the browser engine (real text, all scripts), then page images made on this device. Slides are drawn from the file's shapes, text, pictures, tables and charts; animations, SmartArt effects and fonts missing on this machine may look different. One of: Best available, Browser engine (needs the Devvy backend), This device only, LibreOffice on the Devvy backend, if installed | Best available |

### PowerPoint to video or GIF

Search name: `pptx-to-video` · runs on the device, or on the Devvy engine when it is running · press Run

Makes a video or GIF of the slides, for posting where a deck cannot go. Each slide is drawn on this device and shown for its time; the "advance after" times set in PowerPoint's Transitions tab are used when they are there.

1. Add the .pptx.
2. Pick MP4 or GIF and how long each slide stays.
3. Press Run, then play or download the result.

- MP4 is encoded on this device with the browser's H.264 encoder (current Chrome, Edge, Safari and Firefox). When the browser has none, the drawn slides go to ffmpeg on the Devvy engine (the desktop app). GIF is always made on this device.
- Animations, transitions, audio and embedded videos are not included: each slide appears in its final state.
- Slides are drawn the same way as PowerPoint to images, so unusual fonts and effects can differ a little from PowerPoint.
- For .ppt, .odp or Keynote files, convert to .pptx first with "Other presentations".

Input:

- Presentation (.pptx): one file (.pptx, .pptm, .ppsx, application/vnd.openxmlformats-officedocument.presentationml.presentation). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Format | One of: MP4 video (H.264), Animated GIF | MP4 video (H.264) |
| Slide times | One of: From the deck ("advance after"), else the time below, The same for every slide, A list of times | From the deck ("advance after"), else the time below |
| Seconds per slide | Number, from 0.2 to 600 (s) | 5 s |
| Times | Seconds for each slide in order, separated by commas. Slides after the end of the list use the last time. Text. Accepts {{variables}}. |  |
| Width | The height follows from the slide shape. GIFs are best at 800 px or less. Number, from 160 to 3840 (px) | 1280 px |
| Frames per second | Number, from 1 to 60 | 30 |
| Loop forever | On or off | On |
| Include hidden slides | On or off | Off |
| Encode with | One of: This device, else the Devvy engine, This device only, ffmpeg on the Devvy engine | This device, else the Devvy engine |

### Other presentations (PPT, ODP, Keynote)

Search name: `presentation-convert` · runs on the device, or on the Devvy engine when it is running · press Run

Converts between presentation formats: PowerPoint 97-2003 (.ppt), LibreOffice and Google Slides exports (.odp), Keynote (.key) and PowerPoint (.pptx).

- Changing the format of a presentation needs LibreOffice on the Devvy engine (the desktop app). Without it nothing is converted and the result says what is missing.
- Without LibreOffice, .pptx files can still become PDF or pictures on this device, and a Keynote file gives the preview saved inside it (often only the first slide).
- LibreOffice keeps text, pictures, tables, shapes and notes closely. Some animations, SmartArt and Keynote effects change.

Input:

- Presentation (.ppt, .odp, .key or .pptx): one file (.ppt, .pps, .pot, .pptx, .pptm, .ppsx, .odp, .fodp, .otp, .key, application/vnd.ms-powerpoint, application/vnd.oasis.opendocument.presentation). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| To | One of: PowerPoint (.pptx), OpenDocument (.odp), PowerPoint 97-2003 (.ppt), PDF, PNG pictures, JPEG pictures | PowerPoint (.pptx) |

### PowerPoint to text outline

Search name: `pptx-to-text` · runs on the device · updates as you type

Reads the text of a .pptx deck and writes it as a plain outline: one line per slide title, with the slide's text indented below it. Use it to review, translate or reuse the wording of a deck.

Example:

```
in:  A deck with the slide "Plan" holding the bullets "Build" and, one level in, "Test"
out: 1. Plan
  - Build
    - Test
```

- Text is read from the file itself, so the result is exact; nothing is recognised from pictures. Text inside pictures, charts and SmartArt diagrams is not included.
- A slide without a title placeholder is listed by its first short line, or as "Slide N".
- The outline can be turned back into a deck with "Outline to PowerPoint"; lines that begin with "Notes:" become speaker notes there.

Input:

- Presentation (.pptx): one file (.pptx, .pptm, application/vnd.openxmlformats-officedocument.presentationml.presentation). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Number the slides | On or off | On |
| Include speaker notes | On or off | Off |
| Include table text | On or off | On |
| Include hidden slides | On or off | On |

### PowerPoint to Markdown

Search name: `pptx-to-markdown` · runs on the device · updates as you type

Turns the content of a .pptx deck into Markdown, a plain-text format with simple marks for headings and lists. Each slide becomes a heading followed by its text, bullets as nested lists and tables as Markdown tables.

1. Add the .pptx file.
2. Copy or download the Markdown.
3. If the deck has pictures, download them from the Pictures tab into a folder named "media" next to the .md file so the picture links work.

- Layout, colours, fonts and the position of things on a slide are not part of Markdown and are left out. Charts and SmartArt are skipped.
- Bold and italic inside a paragraph are not carried over; the text itself is exact.
- The result can be turned back into a deck with "Markdown to PowerPoint" when slide titles use heading level 1 or 2.

Input:

- Presentation (.pptx): one file (.pptx, .pptm, application/vnd.openxmlformats-officedocument.presentationml.presentation). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Heading level for slide titles | One of: # (level 1), ## (level 2), ### (level 3) | ## (level 2) |
| Include speaker notes | Notes are written as a paragraph starting with "Notes:", which "Markdown to PowerPoint" reads back as speaker notes. On or off | On |
| Include pictures | Adds a picture reference under each slide and offers the picture files in a second tab. Keep them in a folder named "media" beside the Markdown file. On or off | On |
| Include hidden slides | On or off | On |

### Speaker notes to document

Search name: `pptx-to-notes` · runs on the device · updates as you type

Collects the speaker notes (the text a presenter sees below each slide) into one document, slide by slide, to print as a script or hand to a reviewer.

- Each entry is headed "Slide N: title". The notes text is exact; bold, italic and other formatting inside the notes are not carried over.
- A deck without any notes gives a message instead of an empty document, unless "List slides without notes" is on.

Input:

- Presentation (.pptx): one file (.pptx, .pptm, application/vnd.openxmlformats-officedocument.presentationml.presentation). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Format | One of: Word document (.docx), Markdown, Plain text | Word document (.docx) |
| List slides without notes | On or off | Off |

### Images to PowerPoint

Search name: `images-to-pptx` · runs on the device · updates as you type

Builds a new .pptx deck from pictures, one per slide: a photo album, scanned pages or screenshots ready to present.

1. Add the pictures. Reorder them in the list, or turn on "Sort by file name".
2. Choose the slide size and whether a picture is fitted inside the slide or fills it.
3. Download the .pptx file.

- PNG, JPEG and GIF pictures are stored unchanged, at full quality. WebP and BMP pictures are converted to PNG first, because PowerPoint does not read them in every version.
- An animated GIF stays animated in PowerPoint's slide show.

Input:

- Pictures: one or more files (image/png, image/jpeg, image/webp, image/gif, .png, .jpg, .jpeg, .webp, .gif, image/bmp, .bmp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Slide size | One of: Widescreen 16:9, Standard 4:3, Same shape as the first picture | Widescreen 16:9 |
| Placement | Fill crops evenly from both sides of the longer direction. The full picture stays in the file, so the crop can be adjusted in PowerPoint. One of: Fit: whole picture visible, Fill: cover the slide, crop the overflow | Fit: whole picture visible |
| Background | Colour | #000000 |
| Sort by file name | Orders the pictures by name with numbers compared as numbers (2 before 10). On or off | Off |

### PDF to PowerPoint

Search name: `pdf-to-pptx` · runs on the device · press Run

Turns a PDF into a .pptx deck for presenting. Every page is drawn as a picture that fills one slide, so the slide looks exactly like the page. The text of the page is added as speaker notes so it stays searchable and can be copied.

1. Add the PDF.
2. Choose the resolution: 150 DPI suits a projector, 220 or more a large screen.
3. Press Run and download the .pptx file.

- The slides are pictures. Text and shapes on them cannot be edited in PowerPoint; only the speaker notes are editable text. No tool can rebuild editable PowerPoint shapes from a PDF reliably, and this one does not try.
- A scanned PDF has no text, so its notes are empty. Run OCR on it first in the PDF category.
- With "Same as the first PDF page", pages of another shape are fitted inside the slide on a white background.
- Everything happens on this device.

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Picture resolution | DPI is dots per inch: how many pixels are drawn for each inch of the page. One of: 96 DPI (small file), 150 DPI (screen), 220 DPI (sharp on large screens), 300 DPI (print) | 150 DPI (screen) |
| Picture format | One of: JPG (smaller file), PNG (sharpest text) | JPG (smaller file) |
| Slide size | One of: Same as the first PDF page, Widescreen 16:9, Standard 4:3 | Same as the first PDF page |
| Page text as speaker notes | On or off | On |
| Pages | Leave empty for every page, or list them: 1-3, 7, 10-. Text. Accepts {{variables}}. |  |
| PDF password | Only needed for a PDF that asks for a password when opened. Text. Accepts {{variables}}. |  |

### Markdown to PowerPoint

Search name: `markdown-to-pptx` · runs on the device · updates as you type

Builds a .pptx deck from Markdown text. Each heading starts a slide and becomes its title; the content below it is laid out on the slide: paragraphs, nested bullet and numbered lists, tables, code blocks and pictures.

1. Write or paste the Markdown. Start every slide with a heading ("## Title"), or separate slides with a line of three dashes.
2. For speaker notes, begin a paragraph with "Notes:". Everything from there to the next slide goes to the notes.
3. For pictures, write ![description](photo.png) and add photo.png to the pictures box. A data: address in the text also works.
4. Choose a theme and slide size and download the .pptx file.

Example:

```
in:  ## Plan

- Build
- Test

Notes: keep it short
out: One slide titled "Plan" with two bullets and the speaker note "keep it short"
```

- The first slide becomes a centred title slide when it only has a heading and a short line of text.
- Content is stacked from top to bottom. When a slide holds more than fits, the text is made smaller and the Summary tab lists that slide as crowded: split it into two slides for a better result. Content is never moved to an extra slide automatically.
- Bold, italic, strikethrough, inline code and links are kept. Code blocks use a fixed-width font without syntax colours. Table cells hold plain text.
- Slide titles are real title placeholders, so PowerPoint's outline view and screen readers find them. The themes are built in: background, colours and fonts, not a PowerPoint template file.
- PNG, JPEG and GIF pictures are supported. A picture that cannot be found is replaced by a note on the slide and listed in the Summary tab.

Input:

- Markdown: text (markdown). Type, paste, drop a file or open one.
- Pictures used in the text (optional): one or more files (image/png, image/jpeg, image/webp, image/gif, .png, .jpg, .jpeg, .webp, .gif, .md, .markdown, .txt). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Theme | One of: Clean (white, blue accent), Dark (charcoal, cyan accent), Slate (light grey, teal accent), Warm (cream, orange accent, serif titles), Ocean (deep blue, amber accent), Mono (black on white) | Clean (white, blue accent) |
| Slide size | One of: Widescreen 16:9, Standard 4:3 | Widescreen 16:9 |
| New slide at | Deeper headings stay on the slide as bold lines. A horizontal rule (---) always starts a new slide. One of: Level 1 headings (#), Level 1 and 2 headings (# and ##), Level 1 to 3 headings | Level 1 and 2 headings (# and ##) |
| Slide numbers | On or off | On |
| Speaker notes marker | A line that starts with this text becomes speaker notes instead of slide content. Text. Accepts {{variables}}. | Notes: |
| Download pictures from web addresses | When on, pictures written as http(s) links are downloaded from those sites. Off by default so nothing is requested from the internet. On or off | Off |

### Outline to PowerPoint

Search name: `outline-to-pptx` · runs on the device · updates as you type

Builds a .pptx deck from a plain outline. A line that is not indented is a slide title. Indented lines below it are that slide's bullets, one level deeper for each tab or each two spaces.

Example:

```
in:  Plan
  Build
    Test
out: One slide titled "Plan" with the bullet "Build" and, one level in, "Test"
```

- A leading "-", "*" or "1." on a line is dropped, so an outline pasted from a document works as it is.
- An indented line that starts with "Notes:" is added to that slide's speaker notes.
- For tables, code or pictures use "Markdown to PowerPoint".

Input:

- Outline: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Theme | One of: Clean (white, blue accent), Dark (charcoal, cyan accent), Slate (light grey, teal accent), Warm (cream, orange accent, serif titles), Ocean (deep blue, amber accent), Mono (black on white) | Clean (white, blue accent) |
| Slide size | One of: Widescreen 16:9, Standard 4:3 | Widescreen 16:9 |
| Slide numbers | On or off | On |
| Speaker notes marker | A line that starts with this text becomes speaker notes instead of slide content. Text. Accepts {{variables}}. | Notes: |

Also found by searching for: PowerPoint to MP4 (`pptx-to-mp4`), PowerPoint to GIF (`pptx-to-gif`), PPT to PPTX (`ppt-to-pptx`), PPT to PDF (`ppt-to-pdf`), ODP to PowerPoint (`odp-to-pptx`), ODP to PDF (`odp-to-pdf`), ODP to PNG (`odp-to-png`), PowerPoint to ODP (`pptx-to-odp`), Keynote to PowerPoint (`keynote-to-pptx`).

## PowerPoint Tools

Merge and split decks, find and replace text, add slide numbers, footers, watermarks and logos, change slide size, extract media, remove notes and metadata, compress pictures.

### Merge presentations

Search name: `pptx-merge` · runs on the device · updates as you type

Joins two or more .pptx decks into one file, in the order they are listed. Slides from every deck keep their own design (layouts, masters, theme, fonts and pictures), the same as "Keep source formatting" when pasting slides in PowerPoint.

1. Add the decks and put them in order.
2. Download the merged .pptx file.

- The merged deck uses the slide size of the first file. Slides from a deck of another size are not rescaled and may sit off-centre: bring the decks to one size first with "Change slide size". The Summary tab warns when sizes differ.
- Speaker notes, pictures, charts, video and audio are carried over. Review comments from the added decks, sections and custom shows are not.
- Each added deck brings its own slide master, so a merge of decks made from one template lists that template several times under View > Slide Master. This does not change how slides look.
- Done on this device; nothing is uploaded.

Input:

- Presentations (.pptx): one or more files (.pptx, .pptm, application/vnd.openxmlformats-officedocument.presentationml.presentation). Drop, browse or paste.

### Split a presentation

Search name: `pptx-split` · runs on the device · updates as you type

Cuts a .pptx deck into several smaller decks. Each part is a complete presentation with the original design; pictures, notes and slide masters that no slide in that part uses are left out to keep it small.

- To pull out one group of slides, choose "By ranges" and enter a single line such as 4-9.
- Sections and custom shows are not kept in the parts. Speaker notes are.
- Done on this device.

Input:

- Presentation (.pptx): one file (.pptx, .pptm, application/vnd.openxmlformats-officedocument.presentationml.presentation). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Split | One of: One file per slide, Every N slides, By ranges | One file per slide |
| Slides per file | Number, from 1 | 5 |
| Ranges | One file per line (or separated by semicolons). A line can list several slides: 1-3, 7. "9-" means slide 9 to the end. Text. Accepts {{variables}}. |  |

### Extract images and media

Search name: `pptx-extract-media` · runs on the device · updates as you type

Takes the pictures, videos and sound files out of a .pptx deck at their original quality. They are the files stored in the deck, not screenshots of slides.

- A picture used on several slides is stored once and listed once.
- Cropping done in PowerPoint is not applied: the file holds the whole picture. Vector pictures come out as .emf, .wmf or .svg.
- To save whole slides as pictures use "PowerPoint to images".

Input:

- Presentation (.pptx): one file (.pptx, .pptm, application/vnd.openxmlformats-officedocument.presentationml.presentation). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Include embedded files | Also saves embedded documents, such as the Excel workbook behind a chart. On or off | Off |

### Extract text

Search name: `pptx-extract-text` · runs on the device · updates as you type

Lists all the text of a .pptx deck in a table with one row per title, paragraph, table row and speaker note, for proofreading, translation or word counts. The table can be copied or exported as CSV.

- Text is read from the file, so it is exact. Text inside pictures, charts and SmartArt is not included.
- For a readable outline instead of a table, use "PowerPoint to text outline" in PowerPoint Convert.

Input:

- Presentation (.pptx): one file (.pptx, .pptm, application/vnd.openxmlformats-officedocument.presentationml.presentation). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Include speaker notes | On or off | On |

### Find and replace

Search name: `pptx-find-replace` · runs on the device · updates as you type

Replaces a word or phrase everywhere in a .pptx deck: titles, text boxes, shapes, tables and, if wanted, speaker notes. Use it to update a product name, a date or a client name in one pass.

1. Add the deck.
2. Type the text to find and what to put in its place. Leave the replacement empty to delete the text.
3. Check the Changes tab for the number of replacements per slide, then download the file.

Example:

```
in:  Find "Acme Ltd", replace with "Acme Group"
out: Every "Acme Ltd" on slides and in notes becomes "Acme Group" in the same font, size and colour
```

- Formatting is kept. PowerPoint stores a paragraph as runs of text with one format each; a match that spans runs (half bold, half plain) is found too, and the new text takes the format of the place where the match began.
- A match cannot span two paragraphs.
- Text inside pictures, charts and SmartArt, and text on the slide master and layouts (such as a fixed footer), is not changed.

Input:

- Presentation (.pptx): one file (.pptx, .pptm, application/vnd.openxmlformats-officedocument.presentationml.presentation). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Find | Text. Accepts {{variables}}. |  |
| Replace with | Text. Accepts {{variables}}. |  |
| Regular expression | Treat Find as a pattern, for example 20\d\d for any year from 2000 to 2099. In the replacement, $1 stands for the first bracketed group. On or off | Off |
| Match case | On or off | Off |
| Whole words only | On or off | Off |
| Also in speaker notes | On or off | On |

### Slide numbers, footer and date

Search name: `pptx-slide-numbers` · runs on the device · updates as you type

Puts a slide number, a footer line and a date along the bottom of every slide of a .pptx deck. To take them off again, run the mode with all three set to "Do not add" or left empty.

1. Add the deck.
2. Choose where the number goes, type a footer if wanted, and choose a date.
3. Download the file.

- The number is a live PowerPoint field: it stays correct when slides are later moved or deleted. {total} is written as a fixed number.
- These are text boxes added to each slide, named "Devvy Slide Number", "Devvy Footer" and "Devvy Date". They do not depend on the deck's template having footer placeholders, and they do not switch on PowerPoint's own Header & Footer setting. Running the mode again replaces the earlier boxes rather than adding a second set.
- A number, footer or date the deck already shows through its template is not removed and could overlap; turn that off in PowerPoint under Insert > Header & Footer.
- Two items set to the same position overlap. Give each its own position.

Input:

- Presentation (.pptx): one file (.pptx, .pptm, application/vnd.openxmlformats-officedocument.presentationml.presentation). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Slide number | One of: Left, Centre, Right, Do not add | Right |
| Number format | {n} is the slide number and {total} the number of slides. Examples: "{n} / {total}", "Slide {n}". Text. Accepts {{variables}}. | {n} |
| Footer text | Text. Accepts {{variables}}. |  |
| Footer position | One of: Left, Centre, Right | Centre |
| Date | One of: Do not add, Fixed text, Today, updated whenever the deck is opened | Do not add |
| Date text | Leave empty for today's date, written like 6 December 2026. Text. Accepts {{variables}}. |  |
| Date position | One of: Left, Centre, Right | Left |
| Not on the first slide | On or off | On |
| Text size | Number, from 6 to 48 (pt) | 12 pt |
| Colour | Colour | #808080 |

### Watermark or logo

Search name: `pptx-watermark` · runs on the device · updates as you type

Adds the same mark to every slide of a .pptx deck: a text watermark such as DRAFT or CONFIDENTIAL across the slide, or a logo picture in a corner.

1. Add the deck.
2. For text: type it and set size, colour, rotation and opacity. For a logo: choose "Logo picture" and add a PNG, JPEG or GIF file.
3. Choose the position and download the file.

- The mark is an ordinary shape on each slide named "Devvy Watermark" or "Devvy Logo". Anyone with the file can select and delete it in PowerPoint, so it marks a deck but does not protect it. For a mark that cannot be removed, convert the deck to PDF and watermark the PDF.
- Running the mode again replaces the earlier mark. A deck can carry one text watermark and one logo at the same time.
- The logo picture is stored once and shared by all slides, so the file grows by the size of that one picture.

Input:

- Presentation (.pptx): one file (.pptx, .pptm, application/vnd.openxmlformats-officedocument.presentationml.presentation). Drop, browse or paste.
- Logo picture (for a logo): one file (image/png, image/jpeg, image/gif, .png, .jpg, .jpeg, .gif). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Add | One of: Text watermark, Logo picture, Nothing: remove the ones added here before | Text watermark |
| Text | Text. Accepts {{variables}}. | DRAFT |
| Text size | Number, from 8 to 400 (pt) | 96 pt |
| Colour | Colour | #808080 |
| Rotation | Negative values tilt the text upwards to the right; 0 is level. Slider from -90 to 90 ° | -30 ° |
| Position | One of: Centre, Bottom right, Bottom centre, Bottom left, Top right, Top centre, Top left | Centre |
| Logo width | Slider from 2 to 100 % of slide | 12 % of slide |
| Opacity | How solid the watermark is. 100% hides what is under it; for a logo in a corner use 100%. Slider from 5 to 100 % | 25 % |
| Behind the slide content | Places it under the text and pictures of the slide. A picture that fills the slide will then cover it. On or off | Off |
| Not on the first slide | On or off | Off |

### Change slide size

Search name: `pptx-resize` · runs on the device · updates as you type

Changes the slide size of a .pptx deck, for example from the old 4:3 shape to widescreen 16:9, or to A4 for printing. Shapes, pictures, tables and text sizes on every slide, layout and master are scaled to suit.

- With "Scale to fit" and "Stretch", text sizes are scaled by the smaller of the two scale factors and rounded to half a point. Text that inherits its size from the theme defaults rather than the master may keep its size.
- Pictures used as a slide background stretch to the new shape in every mode, as they do in PowerPoint.
- Line widths, text box margins and effects such as shadows keep their sizes. Check dense slides after a large change.
- The summary shows the old and new size. Nothing is uploaded.

Input:

- Presentation (.pptx): one file (.pptx, .pptm, application/vnd.openxmlformats-officedocument.presentationml.presentation). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Size | One of: Widescreen 16:9 (13.33 x 7.5 in), Standard 4:3 (10 x 7.5 in), Widescreen 16:10 (10 x 6.25 in), A4 (297 x 210 mm), US Letter (11 x 8.5 in), Custom | Widescreen 16:9 (13.33 x 7.5 in) |
| Width | Number, from 2.54 to 142 (cm) | 33.87 cm |
| Height | Number, from 2.54 to 142 (cm) | 19.05 cm |
| Portrait (taller than wide) | On or off | Off |
| Content | "Scale to fit" is PowerPoint's "Ensure Fit": nothing is cut off or distorted, and bands of background appear on two sides when the shape changes. "Stretch" fills the slide but distorts pictures and circles. One of: Scale to fit, keep proportions (centred), Stretch to fill the new shape, Leave shapes where they are | Scale to fit, keep proportions (centred) |

### Remove speaker notes

Search name: `pptx-remove-notes` · runs on the device · updates as you type

Deletes the speaker notes of every slide in a .pptx deck, so a copy can be shared without the presenter's script or private remarks.

- The notes pages are removed from the file, not just emptied, so the text cannot be recovered from the result. Keep the original if the notes are still needed.
- Slides are not changed in any other way. To export the notes first, use "Speaker notes to document" in PowerPoint Convert.

Input:

- Presentation (.pptx): one file (.pptx, .pptm, application/vnd.openxmlformats-officedocument.presentationml.presentation). Drop, browse or paste.

### Remove metadata

Search name: `pptx-remove-metadata` · runs on the device · updates as you type

Clears the personal details stored inside a .pptx file before it is shared: author, last editor, company, manager, title, subject, keywords, description, category, editing time, the template name and custom properties, and optionally review comments and the preview thumbnail.

- What the slides show is not changed. Names typed on a slide or in speaker notes stay; use "Remove speaker notes" for the notes.
- The created and modified dates are kept, as PowerPoint's own Document Inspector keeps them.
- The Summary tab lists the fields that held a value.

Input:

- Presentation (.pptx): one file (.pptx, .pptm, application/vnd.openxmlformats-officedocument.presentationml.presentation). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Remove review comments | Deletes comments left by reviewers together with their names. On or off | On |
| Remove the preview thumbnail | A small picture of the first slide that file managers show. It can reveal a first slide that was later changed. On or off | On |

### Compress pictures

Search name: `pptx-compress-images` · runs on the device, or on the Devvy engine when it is running · press Run

Makes a .pptx file smaller by reducing its pictures, which are usually most of the file: pictures with more pixels than the slide can show are scaled down and photos are saved again at the chosen JPEG quality. Layout and text are not touched.

1. Add the deck and choose a target resolution: 150 DPI is right for screens and projectors.
2. Press Run. The Summary tab shows the size before and after.

- With the Devvy backend running, the file is sent to it and processed with python-pptx and Pillow: each picture is sized for the largest place it is shown at (allowing for cropping), opaque PNG photos can become JPEG, and a picture is only replaced when the new one is smaller. The backend is normally on this same computer.
- Without the backend, pictures are recompressed in the app: each is limited to the pixel size of a full slide at the chosen resolution, PNG pictures stay PNG and JPEG pictures keep their format. This saves less.
- This is lossy: detail removed from a picture cannot be brought back, so keep the original file. GIF, vector (EMF, WMF, SVG) and TIFF pictures, video and audio are left as they are.
- A deck whose size comes from video or embedded fonts will not shrink much.

Input:

- Presentation (.pptx): one file (.pptx, .pptm, application/vnd.openxmlformats-officedocument.presentationml.presentation). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Target resolution | DPI is dots per inch at the size the picture is shown on the slide. A picture with more pixels than this needs is scaled down. One of: 96 DPI (email), 150 DPI (screen and projector), 220 DPI (print and large screens), 330 DPI (high fidelity) | 150 DPI (screen and projector) |
| JPEG quality | Slider from 40 to 95 % | 80 % |
| Store photos saved as PNG as JPEG | Only for PNG pictures without transparency, and only when the JPEG is clearly smaller. Needs the backend. On or off | On |

## PowerPoint Viewer

Open a .pptx deck without PowerPoint: slide thumbnails, speaker notes, a full-screen slide show with presenter notes, and export to images or PDF.

Opens a PowerPoint deck (.pptx) for reading and presenting on a computer without PowerPoint. It shows every slide as a thumbnail, the selected slide large, and that slide's speaker notes; it can run a full-screen slide show and save the slides as pictures or a PDF. The file is not changed.

1. Choose Open, or drop a .pptx file on the screen.
2. Click a thumbnail, or use the arrow keys, Page Up, Page Down, Home and End, to move between slides. The notes button shows or hides the speaker notes under the slide; the copy button copies them.
3. To present (PPTX presenter): press Present, F5, or double-click the slide. In the slide show, the right arrow, space, Enter or a click go forward and the left arrow goes back. Press N for the presenter panel with the notes, the next slide, a timer and the time of day. B blanks the screen. Esc ends the show.
4. To export: PNG or JPG saves every slide as a 1920-pixel-wide picture in one zip file; the picture button in the notes pane saves only the current slide. PDF makes a one-slide-per-page PDF.

- Slides are drawn on this device by a renderer that follows the PowerPoint file format but is not PowerPoint itself. Text, pictures, shapes, tables and most charts appear; animations, transitions, video and audio playback, 3D effects and some gradient and SmartArt effects do not. A font that is not installed on this device is replaced by a similar one, which can move line breaks.
- Speaker notes, slide titles and the hidden-slide mark are read from the file itself and are exact. If a deck cannot be drawn, its titles and notes are still shown.
- The slide show shows each slide in its final state: build steps are not played one by one. Hidden slides are included. The presenter panel appears on the same screen as the slide; there is no separate audience window for a second display.
- PDF export uses the best engine reachable: LibreOffice on the Devvy backend if it is installed there, otherwise the drawn slides printed by the backend's browser engine (selectable text), otherwise page images made on this device. A message says which was used. Only this export sends the deck to the backend, which is normally on this same computer.
- Only .pptx and .pptm files open here. Save older .ppt files as .pptx first. Macros in a .pptm file are never run.
- To change slides use the Slide Organiser (reorder, duplicate, delete) and PowerPoint Tools (merge, split, find and replace, watermark and more).

Also found by searching for: PPTX viewer (`pptx-viewer`), Present a PowerPoint (slide show) (`pptx-presenter`), Read speaker notes (`pptx-notes-viewer`).

## Résumé and CV Builder

Write a résumé or CV and a matching cover letter from simple sections, pick a template and colour, see it as you type and save a PDF with real, selectable text. Everything stays on this device.

Builds a one- or two-page résumé (or CV) and a cover letter for job and internship applications. Fill in the sections, choose one of four templates and a colour, check the live preview and save a PDF. The PDF has real text, so job sites and applicant tracking systems can read it.

1. Press the flask button to see an example, or start typing in About you.
2. Add jobs, courses and projects. Write one point per line under each job: start with a verb and add a number where you can ("Grew followers from 800 to 6,000").
3. Open Design to pick Classic, Modern, Sidebar or Compact, a colour and the paper size.
4. On a phone, switch between Edit and Preview at the top.
5. Press PDF to save or share it. Copy gives plain text for sites that ask you to paste your résumé.
6. Switch to Cover letter, fill in the role and company, and press "Draft from my résumé" for a first draft to edit.

- Everything you type is kept on this device (in this browser or app) and comes back next time. Nothing is uploaded.
- The cover letter draft is a fill-in template made from your résumé on this device. It does not use AI and sends nothing anywhere.
- Sidebar puts contact details, skills, certifications and languages in a coloured side column. Some applicant tracking systems read two columns less well: use Classic or Compact when applying through large job portals.
- The PDF uses Noto Sans, which covers Latin, Greek and Cyrillic letters. Names in other scripts may need a different tool.

Also found by searching for: CV maker (`cv-maker`), Cover letter (`cover-letter`).

## SheetVue

Spreadsheet with Excel-compatible formulas, charts, pivot tables, filters, conditional formatting, data validation, named ranges and print. Opens and saves real .xlsx files (values, formulas, styles, merged cells, frozen panes, charts, pictures, comments, names, page set-up), reads .xls, .ods, CSV and TSV with delimiter detection and JSON, and exports XLSX, CSV, TSV, JSON and PDF. Works offline; several tabs can be open.

A spreadsheet that works on real files. Open an Excel workbook, a CSV or TSV file or a JSON file, edit it in a grid with formulas, formatting, charts, filters and pivot tables, print it or make a PDF, and save it back to the same file or export it in another format. Use it to view or fix a spreadsheet, to chart a table, to clean up a CSV, or to convert between Excel, CSV, JSON and PDF.

1. Open a file: choose Open, or drop a file on the grid. It reads .xlsx, .xlsm, .xls, .xlsb, .ods, .csv, .tsv, .tab, .txt and .json. New starts an empty workbook. If the current workbook has unsaved changes you are asked first, with a "Save first" choice.
2. Edit as in Excel. Type a value or a formula that starts with =, for example =SUM(A1:A10), =VLOOKUP(D2, A1:B20, 2, FALSE) or =A2*10%. Formatting, borders, merged cells, freeze panes, sort and filter, conditional formatting, data validation, text to columns, the format painter, sheet protection, comments, pictures and pivot tables are in the toolbar above the grid; sheets are added and renamed in the bar below it. Drag the small square at the corner of the selection to fill a series.
3. Chart: select the table (or one cell inside it) and choose Chart. Pick the type (column, bar, line, area, pie, doughnut, scatter, or columns with a line), stacking, titles, legend position and data labels; the preview shows the result. The chart sits over the grid: drag it to move it, drag its corner to resize it, double-click it to edit it. The buttons at its top right edit, duplicate, save it as PNG or SVG, or delete it. It redraws when its cells change.
4. Print: choose Print (Ctrl/Cmd+P) for paper size, orientation, margins, scaling (actual size, fit all columns on one page, fit the sheet on one page, or a percentage), a print area, rows to repeat at the top of each page, gridlines, row and column headings and manual page breaks. The right side previews every page. Export PDF writes the file; Print opens the system print dialog.
5. Data menu: Named ranges (give a range a name and use it in formulas, as in =SUM(Sales)), Remove duplicates, Find and replace in all sheets (Ctrl/Cmd+Shift+F), Custom number format, and Recalculate.
6. Save with the Save button or Ctrl/Cmd+S. A file opened as .xlsx, CSV, TSV or JSON is written back in that format, to the same file where the app can write to it. Save As (Ctrl/Cmd+Shift+S) writes a new file as Excel workbook, CSV, TSV or JSON. Export writes a copy without changing which file the tab is working on.
7. For a CSV or text file, check the note under the toolbar: it shows the rows, columns and the delimiter that was detected. If the columns are split wrongly, pick another delimiter (comma, semicolon, tab, pipe, space) at the top right. "Detect types" off keeps every field as text exactly as written.

- Formulas follow Excel's rules for operators, text, dates and errors: =A1*-1, =A1*10%, =DATE(2024,3,1)-DATE(2024,2,1), an empty argument as in =IF(A1>0,,5), names with a dot such as STDEV.S, and text compared without regard to case all work. Dates are serial numbers as in Excel, so they can be added and subtracted; a formula whose outermost function is DATE, TODAY, NOW, EDATE, EOMONTH or WORKDAY is shown as a date.
- Checked against Excel: 144 functions are tested against the results Microsoft documents, 298 cases in all, and every one matches. They are SUM, SUMIF(S), SUMPRODUCT, ROUND, ROUNDUP, ROUNDDOWN, INT, TRUNC, MOD, ABS, SQRT, POWER, CEILING, FLOOR, MROUND, PRODUCT, QUOTIENT, SIGN, EXP, LN, LOG, LOG10, PI, RAND, RANDBETWEEN, SUBTOTAL; AVERAGE, AVERAGEIF(S), COUNT, COUNTA, COUNTBLANK, COUNTIF(S), MAX, MIN, MAXIFS, MINIFS, MEDIAN, MODE, STDEV, STDEVP, STDEV.S, STDEV.P, VAR, LARGE, SMALL, RANK, PERCENTILE, QUARTILE, CORREL; IF, AND, OR, NOT, XOR, IFERROR, IFNA, IFS, SWITCH; VLOOKUP, HLOOKUP, INDEX, MATCH, XLOOKUP, XMATCH, LOOKUP, CHOOSE, OFFSET, INDIRECT, ROW, COLUMN, ROWS, COLUMNS, ADDRESS; CONCATENATE, CONCAT, TEXTJOIN, LEFT, RIGHT, MID, LEN, TRIM, UPPER, LOWER, PROPER, SUBSTITUTE, REPLACE, FIND, SEARCH, TEXT, VALUE, REPT, EXACT, CHAR, CODE, FIXED, DOLLAR, T, N; DATE, TODAY, NOW, YEAR, MONTH, DAY, HOUR, MINUTE, SECOND, TIME, TIMEVALUE, DATEVALUE, WEEKDAY, WEEKNUM, ISOWEEKNUM, EDATE, EOMONTH, DATEDIF, DAYS, DAYS360, NETWORKDAYS, NETWORKDAYS.INTL, WORKDAY, YEARFRAC; ISBLANK, ISNUMBER, ISTEXT, ISERROR, ISNA, ISERR, ISEVEN, ISODD, ISLOGICAL, NA; PMT, FV, PV, NPV, IRR, NPER, RATE, IPMT, PPMT.
- About 230 further functions (engineering, statistical distributions, database functions, matrix functions and others) come from the grid's own library and are not part of that check. LET, LAMBDA, dynamic-array functions such as FILTER and SORT as Excel 365 spills them, and Google-only functions such as QUERY and ARRAYFORMULA are not available; an unknown function shows #NAME?. Dates before 1 March 1900 are one day off from Excel, which counts a 29 February 1900 that never existed.
- Named ranges are workbook-wide and stand for one cell or one rectangular range. They are saved in .xlsx and read back. Names that stand for a constant or a formula are not supported and are left out when a file is opened.
- Charts: series are read from the columns of the range when it has more rows than columns, otherwise from its rows; a first row or column of text is taken as names and labels. All of this can be set by hand in the dialog. A scatter chart takes its X values from the first column. Colours follow the app theme on screen and are written in the light palette to files and prints. A chart belongs to its sheet and reads cells of that sheet only.
- What an .xlsx save keeps: values, formulas, number formats, fonts, fills, borders, alignment, column widths, row heights, hidden rows and columns, merged cells, frozen panes, sheet order, tab colours, hidden sheets, filter ranges, hyperlinks, data validation, conditional formatting (value rules, top and bottom, averages, duplicates, colour scales, data bars, icon sets, formula rules), cell comments, pictures, charts as real Excel charts of all eight types, named ranges and the page set-up. Macros, sheet protection, sparklines and the filter choices inside a filter are not written.
- Pivot tables are written to .xlsx as the values they show, with a note on cell A1 of the pivot sheet. A real pivot table that Excel can refresh needs a pivot cache, which SheetVue does not write.
- Opening an .xlsx reads all of the above back, including charts (column, bar, line, area, pie, doughnut, scatter and column-with-line; 3-D versions open as their flat kind), pictures, comments, names and page set-up. Radar, stock, surface and bubble charts and charts that read another sheet are left out, and a note says how many. Icon sets with triangles, stars or boxes are written as the nearest classic set (arrows, flags, quarters). A password-protected workbook cannot be opened: remove the password in Excel first.
- .xls, .xlsb, .ods and .xlsm files can be opened but not written back in their own format: Save writes a new .xlsx and leaves the original untouched. From .ods, fonts, fills, alignment and borders are read. From .xls, cell fill colours and comments are read; fonts, borders, alignment and frozen panes are not (the library that reads .xls does not provide them). Macros in .xlsm are dropped.
- CSV, TSV and JSON hold cell text or values only. Saving in those formats drops formulas, formatting, charts and layout, and CSV and TSV hold the active sheet only. A message says so when you save. Export > "JSON, whole workbook" is the exception: it is SheetVue's own format and keeps everything (formulas, formats, layout, charts, names); SheetVue opens it again as the same workbook, other programs see a JSON document.
- Opening a CSV: numbers, ISO dates (2024-03-31), percentages and TRUE/FALSE become typed cells. Values with leading zeros (007) and numbers longer than 15 digits stay text so they are not damaged. Text that starts with = is kept as text, not run as a formula. Saving writes the file back with the delimiter, line endings and byte order mark it came with; a UTF-16 file is written back as UTF-8.
- Typing dates and times: 2024-03-31, 3/31/2024 (month first), 31-Mar-2024, 14:30 and 2:30 PM become date or time cells. Other spellings stay text.
- Print and PDF: with the Devvy backend running, the PDF is made by its browser engine and matches the preview: styles, merged cells, scaling, repeated rows, page breaks and charts, with selectable text. Without the backend, Export PDF draws a plain grid of the cell text on the device (no styles, scaling or repeated rows), and Print uses the browser's own print dialog, where "Save as PDF" gives the full layout. Charts print on their own pages after the cells of their sheet, not at their place over the cells. With "All visible sheets", every sheet uses its own scaling, print area and breaks, on the paper chosen in the dialog.
- Sorting by several columns, filters by value or by condition, colour scales, data bars, icon sets and formula rules, dropdown lists, text to columns, the fill handle, the format painter and sheet protection are the grid's own tools in its toolbar. The bar under the grid shows the sum, average, minimum, maximum and count of the selection.
- Shortcuts as in Excel: Ctrl/Cmd+C, X, V, Z, Y, B, I, U, F and A, F2 to edit, Delete to clear, arrows with Ctrl or Shift to jump or extend, Tab and Enter to move. Added here: Ctrl/Cmd+P print, Ctrl/Cmd+; today's date, Ctrl/Cmd+Shift+; the time, Ctrl/Cmd+Shift+L filter on or off, Alt+= sum the numbers above, Ctrl/Cmd+Shift+F find in all sheets. Ctrl+D, Ctrl+R and F4 are not available.
- Large sheets: measured with a sheet of 100,000 rows by 6 columns, the file is read in about 2 seconds and written in about 1, the grid is built in 6 to 8 seconds, and typing into a cell takes about a third of a second, or about half a second when formulas over a whole column depend on it. The grid draws only the rows on screen. Each undo step of a sheet that size keeps a copy of it in memory. For a workbook over about 400,000 grid cells the draft is written after an 8 second pause instead of 1.
- Saving in place needs the desktop app or a browser with file access (Chrome, Edge). In other browsers the button reads Download and each save downloads a copy.
- Unsaved changes are kept as a draft on this device about a second after each edit and restored when the tab or the app is reopened; a banner offers to restore drafts left by closed tabs. A draft is a safety net, not a file: save to keep the work.
- Several SheetVue tabs can be open, each with its own workbook. Only workbooks up to 20,000 filled cells are stored with the tab when you save it to a collection; larger ones keep their file name only.
- In the dark theme the grid is shown through a dark filter. Turn "Dark grid" off to see cell colours as they print. Everything, charts included, works without an internet connection.

## Slide Organiser

Reorder, duplicate and delete the slides of a .pptx deck by dragging thumbnails, then save the result.

A slide sorter for PowerPoint decks (.pptx). It shows every slide as a thumbnail; drag them into a new order, duplicate or delete slides, and save the deck. Everything on the slides, including notes, animations, charts and media, is carried over unchanged.

1. Choose Open, or drop a .pptx file on the screen.
2. Select slides by clicking. Ctrl or Cmd adds single slides to the selection, Shift selects a run, Ctrl/Cmd+A selects all.
3. Reorder slides: drag the selection to its new place, or use the arrow buttons (Alt+Left and Alt+Right). The two-arrows button reverses the whole deck.
4. Duplicate slides: select them and press the duplicate button (Ctrl/Cmd+D). The copy appears right after the original and is marked "copy".
5. Delete slides: select them and press the bin button or the Delete key. The circular arrow undoes all changes since the file was opened or last saved.
6. Save writes back to the opened file in the desktop app and in Chrome or Edge when the file was opened with the Open button; elsewhere it reads Download and saves a copy. Save As always writes a new file.

- The deck is edited directly in the file format, so the result is exact; only the thumbnails are approximate (they are drawn on this device, not by PowerPoint). If thumbnails cannot be drawn, slide titles are shown and everything still works.
- A duplicated slide gets its own copy of the speaker notes. Pictures and media are shared with the original, so duplicates add very little to the file size.
- Deleting slides also removes pictures, media and notes that no remaining slide uses, so the file gets smaller. Links from other slides to a deleted slide are removed.
- Sections and custom slide shows are removed from the saved deck when slides are moved, added or deleted, because they would no longer match.
- A presentation must keep at least one slide. Nothing is uploaded.
- To split a deck into several files or join decks together, use PowerPoint Tools.

Also found by searching for: Reorder slides (`pptx-reorder-slides`), Delete slides (`pptx-delete-slides`), Duplicate slides (`pptx-duplicate-slides`).

## Word Convert

Convert Word documents to PDF, HTML, Markdown, text and page images, and make Word documents from Markdown, HTML, text and PDF. Also converts OpenDocument (.odt), RTF, older Word (.doc), WordPerfect and Pages files.

### Word to PDF

Search name: `word-to-pdf-office` · runs on the device, or on the Devvy engine when it is running · press Run

Converts a Word document (.docx) to PDF. The best method available is chosen for you, and the Notes tab says which one was used.

1. Add the .docx file and press Run with Convert with left on Best available.
2. Read "Converted with" in the Notes tab.
3. If you got page images and need selectable text, start the Devvy backend and run again, or set On this device, make to Selectable text.

- LibreOffice on the backend (tried first when it is installed there): the layout is closest to Word and text is selectable. The file is uploaded to the backend.
- Browser engine on the backend: the document is laid out on this device with its fonts, tables, pictures, headers and footers, then printed to PDF by the backend. Text is selectable and every script (for example Arabic, Hindi or Chinese) is kept. Page breaks can differ from Word, and fonts that are not installed are substituted.
- This device, page images: the same on-device layout, saved as one picture per page. Every script is kept, but text cannot be selected or searched, the file is larger, and long documents take a while.
- This device, selectable text: the text is laid out again with a built-in font on the page size and margin you set. Text is selectable and the file is small, but columns, headers, footers and the original fonts are not kept, and characters outside the built-in fonts are replaced with "?".
- When a method is missing, the message or the Notes tab says which of three situations applies. Backend offline: Best available still produces a PDF on this device, as page images or re-flowed text according to On this device, make; choosing Browser engine or LibreOffice stops with a message asking you to start the backend. Backend running without LibreOffice: Best available uses the browser engine; choosing LibreOffice stops and says it is not installed there. Backend running without a browser engine (Chrome or Chromium): Best available uses LibreOffice if it is there and this device otherwise; choosing Browser engine stops and says so. Whenever Best available did not use its first choice, "Why this method" in the Notes tab gives the reason.
- Only .docx files are accepted. Save an older .doc file as .docx first.
- Fonts that are not installed on this computer and not embedded in the document are replaced, which can move line and page breaks.
- Tracked changes are shown as accepted. Comments are not printed. Fields such as a table of contents show the values saved in the file; they are not recalculated.

Input:

- Word document (.docx): one file (.docx, application/vnd.openxmlformats-officedocument.wordprocessingml.document). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Convert with | Best available tries LibreOffice when it is installed, then the browser engine (real text, all scripts), then page images made on this device. One of: Best available, Browser engine (needs the Devvy backend), This device only, LibreOffice on the Devvy backend, if installed | Best available |
| On this device, make | Used only when neither LibreOffice nor the browser engine is available. One of: Page images that look like the document (any script), Selectable text, re-flowed (Latin scripts) | Page images that look like the document (any script) |
| Page size | One of: A3, A4, A5, A6, B5, Letter, Legal, Tabloid, Executive | A4 |
| Margin | Number, from 5 to 60 (mm) | 20 mm |
| Font | One of: Helvetica (sans serif), Times (serif) | Helvetica (sans serif) |

### Word to HTML

Search name: `docx-to-html` · runs on the device · updates as you type

Converts a Word document to HTML. Clean output maps Word styles to real HTML elements (Heading 1 to h1, lists to ul and ol, tables to table) and leaves presentation out.

- Clean HTML keeps: headings, paragraphs, bold, italic, underline, strikethrough, superscript and subscript, links, bullet and numbered lists with nesting, tables with merged cells, pictures, footnotes and endnotes. It drops: fonts, sizes, colours, alignment, columns, headers, footers, page breaks and text boxes.
- Paragraphs that use custom style names come out as plain paragraphs. The Notes tab lists every style that was not recognised.
- Looks like the page needs a browser and produces much larger HTML with generated class names.

Input:

- Word document (.docx): one file (.docx, .docm, application/vnd.openxmlformats-officedocument.wordprocessingml.document). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Output | Clean HTML keeps the structure and drops fonts, colours and page layout: best for pasting into a website or CMS. Looks like the page keeps the appearance with generated CSS classes: best for viewing, not for editing. One of: Clean HTML (headings, lists, tables), Looks like the page (inline styles) | Clean HTML (headings, lists, tables) |
| Pictures | Embedded pictures are stored inside the HTML file as data URLs, so the file works on its own but is larger. One of: Embed in the HTML, Leave out | Embed in the HTML |
| Complete page | On: a full HTML document with a small stylesheet. Off: only the content, ready to paste into an existing page. On or off | On |

### Word to Markdown

Search name: `docx-to-markdown` · runs on the device · updates as you type

Converts a Word document to GitHub-flavoured Markdown: # headings, - lists, numbered lists, pipe tables, links, bold, italic, strikethrough and pictures.

- Markdown has no fonts, colours, alignment, columns, headers or footers, so those are dropped. Merged table cells are written as separate cells. Line breaks inside a table cell become <br>.
- Footnotes are kept as numbered links to a list at the end.
- With Save as files, download the zip from the Files tab: it holds the .md file and the pictures at the paths the Markdown uses.

Input:

- Word document (.docx): one file (.docx, .docm, application/vnd.openxmlformats-officedocument.wordprocessingml.document). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Pictures | Save as files gives a zip with the Markdown file and an images folder it links to. Embedded data URLs keep everything in one file, but many Markdown viewers do not show them. One of: Save as files in an images folder, Embed as data URLs, Leave out | Save as files in an images folder |

### Word to plain text

Search name: `docx-to-text` · runs on the device · updates as you type

Extracts the text of a Word document as plain UTF-8 text. Each paragraph becomes one line; table rows become lines with a tab between cells, which paste straight into a spreadsheet.

- Text that was deleted with tracked changes is left out; inserted text is kept.
- Text inside text boxes and shapes is included where the paragraph that anchors the shape sits. Pictures, charts and equations have no text and are skipped.
- The Summary tab gives word and character counts.

Input:

- Word document (.docx): one file (.docx, .docm, application/vnd.openxmlformats-officedocument.wordprocessingml.document). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Include headers and footers | On or off | Off |
| Include footnotes and endnotes | On or off | On |
| Mark list items with a dash | List numbers and bullets are generated by Word and are not stored as text, so list items are marked with "- " and indented by level instead. On or off | On |
| Tables | One of: One line per row, cells separated by tabs, One line per cell | One line per row, cells separated by tabs |

### Word to images

Search name: `docx-to-images` · runs on the device, or on the Devvy engine when it is running · press Run

Turns each page of a Word document into a picture. The document is first converted to PDF (see Word to PDF for how) and each PDF page is then drawn at the resolution you choose.

- Page breaks are the ones the PDF step produced, which can differ slightly from Word when a font is missing on this computer.
- A page at 300 DPI is about 2480 by 3508 pixels for A4.
- Needs a browser to draw the pages; with the backend running the pages are sharper because text is drawn from the PDF rather than from a screenshot.

Input:

- Word document (.docx): one file (.docx, .docm, application/vnd.openxmlformats-officedocument.wordprocessingml.document). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Format | One of: PNG (sharp text), JPG (smaller) | PNG (sharp text) |
| Resolution | Dots per inch. 96 suits screens, 150 is a good default, 300 is print quality and makes large files. Number, from 50 to 400 (DPI) | 150 DPI |
| One zip file | On or off | Off |

### Markdown to Word

Search name: `markdown-to-docx` · runs on the device · updates as you type

Builds a Word document from Markdown. Headings use Word's Heading 1 to 6 styles (so the navigation pane and an automatic table of contents work), lists are real Word lists, tables are Word tables and code blocks are set in a monospaced, shaded style.

1. Type or paste Markdown, or choose a .md file (the file is used when both are given).
2. Set page size, margins and font.
3. Download the .docx from the File tab.

- Supported: headings, bold, italic, strikethrough, inline code, fenced and indented code blocks, block quotes, nested bullet and numbered lists, task lists (as box characters), tables with alignment ignored, links, horizontal rules, pictures and inline HTML.
- Pictures are embedded when they are data URLs or web addresses that this app is allowed to fetch. Pictures given as relative file paths cannot be read from here and are left out; the Summary tab lists them. WebP and SVG pictures are converted to PNG.
- YAML front matter at the top is not printed; its title becomes the document title property.
- Code is not syntax-coloured. Footnote syntax and maths are written as plain text.

Input:

- Markdown: text (markdown). Type, paste, drop a file or open one.
- Or a Markdown file: one file (.md, .markdown, .txt, text/markdown, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Page size | One of: A4, Letter, Legal, A3, A5 | A4 |
| Landscape | On or off | Off |
| Margins | Number, from 5 to 60 (mm) | 25 mm |
| Font | The body and heading font. Word substitutes another font on a computer that does not have this one. One of: Calibri, Arial, Times New Roman, Georgia, Cambria, Verdana, Courier New | Calibri |
| Text size | Body text size. Headings scale with it. Number, from 7 to 24 (pt) | 11 pt |

### HTML to Word

Search name: `html-to-docx` · runs on the device · updates as you type

Builds a Word document from HTML. Structure is converted to real Word structures; page design is not copied.

- Converted: h1 to h6, p, br, strong/b, em/i, u, s/del, sup, sub, mark, code, pre, blockquote, ul and ol with nesting, li, table with th, colspan and rowspan and cell background colours, a (web, mailto and tel links), img, hr, dl, figure and figcaption. Inline styles for bold, italic, underline, text colour and text alignment are read.
- Not converted: stylesheets and classes, fonts and sizes from CSS, floats, flex and grid layouts, forms, scripts, video and iframes. A page that depends on CSS for its layout comes out as a simple top-to-bottom document.
- An element styled with page-break-before or page-break-after: always starts a new page.
- Pictures must be data URLs or addresses this app can fetch. Others are left out and listed in the Summary tab.

Input:

- HTML: text (html). Type, paste, drop a file or open one.
- Or an HTML file: one file (.html, .htm, text/html). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Page size | One of: A4, Letter, Legal, A3, A5 | A4 |
| Landscape | On or off | Off |
| Margins | Number, from 5 to 60 (mm) | 25 mm |
| Font | The body and heading font. Word substitutes another font on a computer that does not have this one. One of: Calibri, Arial, Times New Roman, Georgia, Cambria, Verdana, Courier New | Calibri |
| Text size | Body text size. Headings scale with it. Number, from 7 to 24 (pt) | 11 pt |

### Text to Word

Search name: `text-to-docx` · runs on the device · updates as you type

Puts plain text into a Word document. Use it to turn notes, logs or exported text into a file that can be formatted and printed.

- The text is read as UTF-8. A file in another encoding may show wrong characters; convert it first with the Text tools.
- Headings are not guessed. Use Markdown to Word when the text has # headings.

Input:

- Text: text. Type, paste, drop a file or open one.
- Or a text file: one file (.txt, .text, .log, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| A new paragraph starts | After a blank line: lines that follow each other stay in one paragraph with line breaks. On every line: each line is its own paragraph. One of: After a blank line, On every line | After a blank line |
| Detect lists and links | Lines starting with -, * or a bullet become a bullet list; lines starting with 1. or a) become a numbered list; indentation gives nesting; web addresses become links. On or off | On |
| Keep exact spacing (monospaced) | For logs, code and text aligned with spaces: every space and line break is kept and the text is set in a monospaced font. On or off | Off |
| Page size | One of: A4, Letter, Legal, A3, A5 | A4 |
| Landscape | On or off | Off |
| Margins | Number, from 5 to 60 (mm) | 25 mm |
| Font | The body and heading font. Word substitutes another font on a computer that does not have this one. One of: Calibri, Arial, Times New Roman, Georgia, Cambria, Verdana, Courier New | Calibri |
| Text size | Body text size. Headings scale with it. Number, from 7 to 24 (pt) | 11 pt |

### ODT, RTF and older Word files

Search name: `document-convert` · runs on the device, or on the Devvy engine when it is running · press Run

Converts the other word-processor formats: OpenDocument text from LibreOffice and Google Docs (.odt), Rich Text (.rtf) from WordPad and TextEdit, older Word 97-2003 files (.doc), WordPerfect (.wpd), Works (.wps) and Apple Pages. Word files (.docx) can also be turned into ODT or RTF here.

1. Add the file.
2. Choose what it should become under To.
3. Press Run. The Notes tab says how it was converted; Content preview shows what was read.

- With "This device only" (nothing uploaded), ODT and RTF are read and written with headings, paragraphs, bold, italic, underline, strikethrough, colours, links, bulleted and numbered lists, tables (merged cells too), pictures and footnotes. Page size, margins, fonts, text boxes, headers and footers are not kept. PDF made this way is printed by the Devvy engine's browser when it runs, and drawn as page pictures otherwise.
- With the Devvy desktop app running and LibreOffice installed, Best available sends Word, PDF, ODT and RTF conversions to LibreOffice, which keeps the layout closely. HTML, Markdown and text are always made on this device from ODT, RTF and Word files.
- Older Word (.doc and .dot), WordPerfect (.wpd), Works (.wps) and Apple Pages (.pages) files can only be read by LibreOffice on the Devvy engine. Without it the result says what is missing; for a Pages file, PDF Convert can still give its preview PDF.
- RTF pictures in PNG and JPEG are kept; Windows metafile pictures are left out. Footnotes from ODT files are numbered and placed at the end.

Input:

- Document (.odt, .rtf, .doc, .docx, .wpd, .pages): one file (.odt, .fodt, .ott, .rtf, .doc, .dot, .docx, .docm, .wpd, .wps, .pages, application/vnd.oasis.opendocument.text, application/rtf, text/rtf, application/msword). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| To | One of: Word (.docx), PDF, OpenDocument text (.odt), Rich Text (.rtf), HTML, Markdown, Plain text | Word (.docx) |
| Convert with | Best available uses LibreOffice on the Devvy engine when it is installed, for Word, PDF, ODT and RTF results, and this device otherwise. This device only never sends the file anywhere. Older .doc, WordPerfect and Pages files can only be read by LibreOffice. One of: Best available, This device only, LibreOffice on the Devvy engine | Best available |

### Markdown, HTML or text to ODT or RTF

Search name: `to-odt-rtf` · runs on the device · updates as you type

Builds an .odt for LibreOffice, Google Docs and Word, or an .rtf for WordPad, TextEdit and any word processor, from Markdown, HTML or text. Headings, lists, tables, links, bold and italic become real document structure.

- Everything runs on this device.
- Pictures are kept when they are data URLs in the HTML or Markdown; pictures given as web addresses or file paths are left out.
- For a Word file use Markdown to Word, HTML to Word or Text to Word.

Input:

- Markdown, HTML or text: text (markdown). Type, paste, drop a file or open one.
- Or a file: one file (.md, .markdown, .html, .htm, .txt, text/markdown, text/html, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| To | One of: OpenDocument text (.odt), Rich Text (.rtf) | OpenDocument text (.odt) |
| Read as | Detect goes by the file extension, and by whether pasted text starts with an HTML tag. One of: Detect, Markdown, HTML, Plain text | Detect |

### PDF to Word

Search name: `pdf-to-docx` · runs on the device · press Run

Rebuilds a Word document from a PDF so the text can be edited. A PDF stores positioned characters, not paragraphs, so the structure is worked out from where the text sits: lines are joined into paragraphs, larger text becomes headings, bullet and number markers become lists, and text separated by aligned columns of white space becomes tables.

1. Add the PDF and press Run.
2. Open the Content preview tab to check what was recognised.
3. If normal text ended up in tables, turn Detect tables off and run again.
4. Download the .docx and tidy it in Word.

- This is an approximation. It works well on reports, letters, articles and simple tables. Complex layouts are simplified: text boxes, sidebars, forms, text wrapped around pictures, rotated text and multi-level table headers do not come back as they looked. Two-column pages are read left column first.
- Fonts and exact sizes are not copied: the result uses one font with Word heading styles, and keeps bold and italic. Colours, line spacing and exact positions are dropped.
- Heading levels come from font size relative to the body text: about 1.6 times or more is Heading 1, 1.3 times Heading 2, 1.12 times Heading 3. A short all-bold line is Heading 4.
- A scanned PDF has no text to rebuild. Run it through PDF OCR in the PDF category first; this tool tells you when it finds no text.
- Pictures are placed in reading order as separate paragraphs, not at their exact position. Vector drawings and charts drawn with lines are not pictures in the PDF and are left out.
- Everything runs on this device; the PDF is not uploaded.

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Detect tables | Rows of text separated by columns of white space become Word tables. Turn this off if ordinary text is being put into tables. On or off | On |
| Include pictures | On or off | On |
| Remove repeated headers, footers and page numbers | Lines that repeat at the top or bottom of at least half the pages are left out so they do not interrupt the text. Needs three pages or more. On or off | On |
| Start a new page for each PDF page | Off lets the text flow, which is easier to edit. On keeps each PDF page's content on its own page. On or off | Off |
| PDF password | Only needed for a PDF that asks for a password to open. Text. Accepts {{variables}}. |  |

Also found by searching for: ODT to Word (`odt-to-docx`), ODT to PDF (`odt-to-pdf`), ODT to HTML (`odt-to-html`), ODT to Markdown (`odt-to-markdown`), ODT to text (`odt-to-txt`), Word to ODT (`docx-to-odt`), RTF to Word (`rtf-to-docx`), RTF to PDF (`rtf-to-pdf`), RTF to text (`rtf-to-txt`), RTF to HTML (`rtf-to-html`), Word to RTF (`docx-to-rtf`), DOC to DOCX (`doc-to-docx`), DOC to PDF (`doc-to-pdf`), WordPerfect to Word (`wpd-to-docx`), Pages to Word (`pages-to-docx`), Markdown to ODT (`markdown-to-odt`), HTML to ODT (`html-to-odt`), Text to ODT (`txt-to-odt`), Markdown to RTF (`markdown-to-rtf`), HTML to RTF (`html-to-rtf`), Text to RTF (`txt-to-rtf`).

## Word Tools

Merge, split, compare and clean Word documents; find and replace; tracked changes and comments; watermarks, headers, footers and page setup.

### Merge documents

Search name: `docx-merge` · runs on the device, or on the Devvy engine when it is running · press Run

Joins Word documents end to end into one file. Text, styles, numbered and bulleted lists, tables, pictures, charts, footnotes, endnotes, headers and footers are carried across.

1. Add the documents in the order they should appear (drag to reorder).
2. Choose what goes between them and how to treat clashing styles.
3. Press Run and download the merged file.

- List numbering restarts in each document rather than continuing from the one before.
- Comments in the second and later documents are not carried over; the Summary tab says how many were dropped. Tracked changes are kept.
- The theme (theme colours and theme fonts), document settings and compatibility options come from the first document. Text in later documents that uses theme fonts or theme colours takes the first document's theme.
- A table of contents is not updated: open the result in Word, right-click the table and choose Update field.
- With the backend running the merge is done there with python-docx; the device path does the same job in the browser. Both produce the same structure.

Input:

- Word documents, in order: one or more files (.docx, .docm, application/vnd.openxmlformats-officedocument.wordprocessingml.document). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Between documents | The first choice puts a section break between documents, so a landscape document stays landscape and each keeps its own header and footer. The other two use the first document's page size, margins, header and footer for everything. One of: New page, each keeps its own page setup, headers and footers, Page break, first document's page setup throughout, Nothing: continue on the same page | New page, each keeps its own page setup, headers and footers |
| When two documents define the same style differently | Keep each document's look copies the differing style under a new name, for example "Heading 1 (2)", so every part looks as it did. Use the first document's style gives a uniform look and a shorter style list. One of: Keep each document's look, Use the first document's style | Keep each document's look |
| Merge on | One of: Backend when running, else this device, This device only | Backend when running, else this device |

### Split document

Search name: `docx-split` · runs on the device · press Run

Cuts one Word document into several. Each piece is a complete document with the original styles, numbering, headers and footers, and only the pictures it uses.

- Split at headings: a new file starts at every heading of the chosen level. Anything before the first heading becomes its own file. Files are named after the heading text.
- Word documents do not store where pages end; pages are worked out each time the document is opened. "Every page" relies on positions Word saved, which go stale if the text was edited by other software afterwards.
- Numbered lists restart in each piece if the numbering began in an earlier piece. Cross-references and a table of contents that point into other pieces stop working.
- Only the parts being changed are rewritten. Styles, fonts, pictures and layout stay exactly as they were.

Input:

- Word document (.docx): one file (.docx, .docm, application/vnd.openxmlformats-officedocument.wordprocessingml.document). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Split at | Page breaks the author inserted: manual page breaks, "page break before" paragraphs and next-page section breaks. Every page uses the page positions Word saved in the file the last time it was edited; a document made by other software may not have them. One of: Headings, Page breaks the author inserted, Section breaks, Every page, as last laid out by Word | Headings |
| Heading level | One of: Heading 1, Heading 1 and 2, Heading 1, 2 and 3 | Heading 1 |
| One zip file | On or off | Off |

### Find and replace

Search name: `docx-find-replace` · runs on the device · press Run

Finds text anywhere in a Word document and replaces it, without disturbing formatting. Use it to update a name, date or reference in the body, text boxes, tables, headers, footers and notes in one go.

1. Add the document and type what to find and what to put in its place.
2. Turn on "Only list matches" and press Run to check what will change.
3. Turn it off and run again, then download the document.

Example:

```
in:  Find: Acme Ltd   Replace with: Acme Group plc
out: Every "Acme Ltd" becomes "Acme Group plc", including one where "Acme" is bold and "Ltd" is not.
```

The replacement takes the formatting of the first character of the text it replaces.

- Word often splits a visible word across several formatting runs (after spell-checking or editing). This tool matches across runs, which simple replace scripts miss.
- A match cannot span two paragraphs, a tab or a manual line break.
- Text deleted with tracked changes is not searched. Replacements are made directly and are not recorded as tracked changes.
- Field results (page numbers, dates, table of contents entries) are regenerated by Word, so replacing them has no lasting effect.
- Only the parts being changed are rewritten. Styles, fonts, pictures and layout stay exactly as they were.

Input:

- Word document (.docx): one file (.docx, .docm, application/vnd.openxmlformats-officedocument.wordprocessingml.document). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Find | Text. Accepts {{variables}}. |  |
| Replace with | Leave empty to delete what is found. With Regular expression on, $1, $2 insert captured groups and $& the whole match. Text. Accepts {{variables}}. |  |
| Regular expression | Treat Find as a JavaScript regular expression, for example (\d{2})/(\d{2})/(\d{4}) with Replace with $3-$2-$1. On or off | Off |
| Match case | On or off | Off |
| Whole words only | On or off | Off |
| Also in headers and footers | On or off | On |
| Also in footnotes and endnotes | On or off | On |
| Only list matches, change nothing | On or off | Off |
| More replacements | Optional. One replacement per line, written as find => replace. They run after the one above, with the same settings. Text. Accepts {{variables}}. |  |

### Extract images

Search name: `docx-extract-images` · runs on the device · updates as you type

Pulls out the pictures stored inside a Word document as separate files. They are the original embedded files, not screenshots, so nothing is recompressed.

- A picture used several times is stored once and extracted once.
- Word may have cropped or resized a picture on the page; the extracted file is the full stored image.
- EMF and WMF files are Windows vector formats that most viewers cannot open. Charts and SmartArt are drawings, not pictures, and are not extracted.
- Pictures that are linked rather than embedded are not in the file and are listed in the table only.

Input:

- Word document (.docx): one file (.docx, .docm, application/vnd.openxmlformats-officedocument.wordprocessingml.document). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| One zip file | On or off | Off |

### List comments and tracked changes

Search name: `docx-comments-changes` · runs on the device · updates as you type

Lists the review marks in a Word document: each comment with the text it is attached to, and each tracked insertion, deletion, move and formatting change. Use it to review feedback in a spreadsheet or to check a document for leftover changes before sending it.

- Each table has a CSV download. Dates are as stored in the file, usually in UTC.
- Replies show the number of the comment they answer. Resolved comments are marked when the file records that (Word 2013 and later).
- A replaced word appears as two rows: a deletion and an insertion.
- The document is not changed.

Input:

- Word document (.docx): one file (.docx, .docm, application/vnd.openxmlformats-officedocument.wordprocessingml.document). Drop, browse or paste.

### Accept or reject all changes

Search name: `docx-accept-changes` · runs on the device · press Run

Resolves every tracked change at once, as Review > Accept All or Reject All does in Word. Accepting keeps insertions and removes deleted text for good; rejecting does the opposite and restores the earlier formatting.

- Covers insertions, deletions, moves, inserted and deleted paragraph breaks and table rows, and formatting changes to text, paragraphs, tables and sections, in the body, headers, footers, footnotes and endnotes.
- Change tracking is switched off in the result so further edits are not marked. Comments are left in place; use Remove comments for those.
- Inserted or deleted table cells (not whole rows) only have their mark removed; the cell stays. This is rare.
- This cannot be undone on the result. Keep the original file if you may need the change history.

Input:

- Word document (.docx): one file (.docx, .docm, application/vnd.openxmlformats-officedocument.wordprocessingml.document). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Action | One of: Accept all changes (keep the edited version), Reject all changes (go back to the original) | Accept all changes (keep the edited version) |

### Remove comments

Search name: `docx-remove-comments` · runs on the device · updates as you type

Deletes all comments, replies and their highlighted ranges from a Word document, leaving the text itself untouched.

- Tracked changes are not affected; use Accept or reject all changes for those.
- Comment authors' names go with the comments. To also clear the document's author and other properties use Remove personal metadata.
- Only the parts being changed are rewritten. Styles, fonts, pictures and layout stay exactly as they were.

Input:

- Word document (.docx): one file (.docx, .docm, application/vnd.openxmlformats-officedocument.wordprocessingml.document). Drop, browse or paste.

### Remove personal metadata

Search name: `docx-remove-metadata` · runs on the device · updates as you type

Removes hidden details that identify who wrote and edited a Word document, similar to Word's Document Inspector. Use it before publishing or sending a file.

- Cleared: author, last modified by, title, subject, keywords, comments field, category, revision number, company, manager, total editing time, last printed date, custom properties, the path of the attached template, the list of people, and the revision save ids (rsid) that tie edits to editing sessions.
- Not removed: the created and modified dates (Word expects them), hidden text, text in headers and footers, embedded files and pictures. Photos can carry their own metadata such as camera and location; that is not touched here.
- The Summary tab lists what was found.

Input:

- Word document (.docx): one file (.docx, .docm, application/vnd.openxmlformats-officedocument.wordprocessingml.document). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Replace reviewer names with "Author" | Names and dates on tracked changes and comments are replaced, the same as Word's "Remove personal information from file properties on save". On or off | On |
| Also delete comments | On or off | Off |
| Also accept all tracked changes | Deleted text stays in the file until changes are accepted, where anyone can read it. Turn this on before sending a document outside your organisation. On or off | Off |

### Compare two documents

Search name: `docx-compare` · runs on the device · press Run

Compares the text of two versions of a Word document and marks every insertion and deletion, word by word. Use it when a document came back edited without tracked changes.

1. Add the original and the revised file.
2. Read the Comparison tab: removed text is struck through in red, added text is green.
3. Download the redline as HTML, the list of changes as CSV, or the Word file whose differences are real tracked changes you can accept or reject in Word.

- This compares text, paragraph by paragraph. Changes to formatting, pictures, tables' structure and layout are not detected. Table cells are compared as paragraphs in reading order.
- The Word file with tracked changes contains the text only, in plain formatting. It is a review document, not a replacement for the revised file.
- Tracked changes already in either file are read as accepted.

Input:

- Original (.docx): one file (.docx, .docm, application/vnd.openxmlformats-officedocument.wordprocessingml.document). Drop, browse or paste.
- Revised (.docx): one file (.docx, .docm, application/vnd.openxmlformats-officedocument.wordprocessingml.document). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Ignore capital letters | On or off | Off |
| Ignore spacing differences | On or off | On |
| Show only changed paragraphs | On or off | Off |
| Include headers, footers and notes | On or off | Off |

### Add watermark

Search name: `docx-watermark` · runs on the device · press Run

Adds a watermark such as DRAFT or CONFIDENTIAL, or a faint logo, behind the text of every page. It is stored the way Word stores its own watermarks (Design > Watermark), so it can be changed or removed in Word afterwards.

1. Add the document.
2. Type the text, or add a picture to use that instead.
3. Adjust colour and opacity, press Run and download.

- A Word watermark lives in the page header. A header is created if the document has none. A section with its own headers gets the mark in each.
- The mark appears in Word, LibreOffice and in PDFs made from the file. Some simple viewers and previewers do not draw header shapes and will not show it.
- A watermark does not protect a document: anyone can remove it in Word. To make it hard to remove, convert to PDF and use the PDF watermark and protection tools in the PDF category.

Input:

- Word document (.docx): one file (.docx, .docm, application/vnd.openxmlformats-officedocument.wordprocessingml.document). Drop, browse or paste.
- Picture (only for a picture watermark): one file (image/png, image/jpeg, image/gif, .png, .jpg, .jpeg, .gif). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Text | Ignored when a picture is chosen. Text. Accepts {{variables}}. | DRAFT |
| Diagonal | On or off | On |
| Colour | Colour | #c0c0c0 |
| Opacity | Lower values are fainter. Word's own "semitransparent" setting is 50%. Slider from 5 to 100 % | 50 % |
| Font | Text. Accepts {{variables}}. | Calibri |
| Text height | 0 sizes the text to fill the page width. Number, from 0 to 400 (pt) | 0 pt |
| Picture width | Only for a picture watermark. Slider from 10 to 100 % of text area | 60 % of text area |
| Replace an existing watermark | On or off | On |

### Page numbers, header and footer

Search name: `docx-header-footer` · runs on the device · press Run

Adds page numbers and running text to the top or bottom of every page. Each of the header and footer has a left, centre and right position.

Example:

```
in:  Footer centre: Page {page} of {pages}
out: Page 1 of 12, Page 2 of 12, ...
```

The numbers are live Word fields: they stay correct when pages are added or removed.

- {page} and {pages} are stored as Word fields. Word and LibreOffice calculate them when the file is opened; the placeholder value in the file is 1 until then.
- {date}, {title} and {filename} are written as fixed text when you run the tool.
- The same header and footer is applied to every section, and to odd, even and first pages, so it shows whatever layout options the document uses.
- In "Keep and add a line below" mode a watermark and existing content stay. In Replace mode a watermark that lived in a replaced header is lost; add the watermark afterwards.

Input:

- Word document (.docx): one file (.docx, .docm, application/vnd.openxmlformats-officedocument.wordprocessingml.document). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Footer centre | Use {page} for the page number, {pages} for the total, {date} for today's date, {title} for the document title and {filename} for the file name. Text. Accepts {{variables}}. | Page {page} of {pages} |
| Footer left | Text. Accepts {{variables}}. |  |
| Footer right | Text. Accepts {{variables}}. |  |
| Header left | Text. Accepts {{variables}}. |  |
| Header centre | Text. Accepts {{variables}}. |  |
| Header right | Text. Accepts {{variables}}. |  |
| Existing header and footer | Replace applies to the header only if you gave header text, and to the footer only if you gave footer text. One of: Replace, Keep and add a line below | Replace |
| Leave the first page blank | For a cover page. The first page still counts as page 1. On or off | Off |
| Text size | Number, from 6 to 24 (pt) | 9 pt |
| Colour | Colour | #595959 |

### Page size, margins and orientation

Search name: `docx-page-setup` · runs on the device · press Run

Changes the paper size, orientation and margins for the whole document, for example to move a document between A4 and US Letter or to make it landscape.

- Applies to every section. Text re-flows when the file is next opened, so page breaks will move.
- Tables and pictures with a fixed width wider than the new text area will stick out past the margin; adjust those in Word. Tab stops and header or footer alignment set for the old width also stay as they were.
- A section that was landscape stays landscape when you change only the page size.

Input:

- Word document (.docx): one file (.docx, .docm, application/vnd.openxmlformats-officedocument.wordprocessingml.document). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Page size | One of: Keep, A4 (210 x 297 mm), US Letter (8.5 x 11 in), US Legal (8.5 x 14 in), A3 (297 x 420 mm), A5 (148 x 210 mm), B5 (176 x 250 mm), Custom | Keep |
| Width | Number, from 20 to 558 (mm) | 210 mm |
| Height | Number, from 20 to 558 (mm) | 297 mm |
| Orientation | One of: Keep, Portrait, Landscape | Keep |
| Margins | One of: Keep, Normal (25.4 mm), Narrow (12.7 mm), Moderate (25.4 mm top and bottom, 19 mm sides), Wide (25.4 mm top and bottom, 50.8 mm sides), Custom | Keep |
| Top | Number, from 0 to 100 (mm) | 25 mm |
| Bottom | Number, from 0 to 100 (mm) | 25 mm |
| Left | Number, from 0 to 100 (mm) | 25 mm |
| Right | Number, from 0 to 100 (mm) | 25 mm |

## Word Viewer

Open a DOCX and read it as pages: zoom, search, heading outline, properties, word and page counts, print and export to PDF.

A read-only viewer for Word documents (.docx). The document is drawn on this device with its fonts, colours, tables, pictures, headers, footers and footnotes, laid out as pages. Viewing, searching and printing happen on this device and the file is never changed. Export PDF also stays on this device unless you choose to make the PDF with the Devvy engine (see the notes).

1. Press Open or drop a .docx file on the screen.
2. Zoom with the buttons or pick Fit width. Find text with the search box (Ctrl/Cmd+F): Enter goes to the next match, Shift+Enter to the previous one.
3. Use the Outline tab to jump to a heading. The Properties tab has the word, character and page counts and the document properties; hover a value to copy it.
4. Print sends the pages to your printer. Export PDF saves a PDF, made on this device unless you choose the engine beside the button (see the note on quality).

- Page breaks are approximate. A Word file does not store where pages end: Word works that out from the fonts on each computer. The viewer breaks pages where the author put page or section breaks and where Word last recorded a page end, so a long section with neither is shown as one tall page. "Pages recorded by Word" in Properties is the count Word saved; "Pages shown" is what the viewer drew.
- Fonts that are not embedded in the document and not installed on this computer are replaced, which changes line breaks slightly.
- Not drawn: comments, tracked-change marks (text is shown with insertions in place), SmartArt, some text boxes and shapes, embedded charts from Excel, and fields are shown with the values saved in the file.
- Search matches text inside one paragraph, even when Word has split it into differently formatted pieces. It does not match across paragraphs.
- The outline lists paragraphs that use Word's Heading styles (or have an outline level). Text that is only made large and bold is not a heading.
- Word count follows Word's method (runs of letters and digits; each Chinese, Japanese or Korean character counts as one) for the body, tables and text boxes. Headers, footers and footnotes are not counted, as in Word's default.
- Export PDF: the choice beside the button says where the PDF is made. "PDF on this device" (the default) uploads nothing: the PDF is made of page images, so the look is kept but the text cannot be selected. "PDF with Devvy engine" sends the document to the Devvy engine on your computer, which gives selectable text and proper page breaks; if the engine is not running, the PDF is made on this device instead. On the web app without Devvy on your computer this choice reads "PDF with Devvy's server": the document is sent to Devvy's server, processed there and not kept.
- Only .docx and .docm are supported. Save an older .doc as .docx first. Password-protected files cannot be opened.
- To change a document use Word Tools (find and replace, watermark, page numbers, merge, split) or Word Convert.

Also found by searching for: DOCX viewer (`docx-viewer`), Word document word count (`docx-word-count`), Word document properties (`docx-properties`).
