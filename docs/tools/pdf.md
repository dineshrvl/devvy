# PDF

7 screens, 60 tools. [Back to the index](README.md)

- [PDF Convert](#pdf-convert)
- [PDF Inspect](#pdf-inspect)
- [PDF OCR](#pdf-ocr)
- [PDF Organise](#pdf-organise)
- [PDF Page Layout](#pdf-page-layout)
- [PDF Security and Size](#pdf-security-and-size)
- [PDF Studio](#pdf-studio)

## PDF Convert

Turn PDF pages into images or HTML, and turn images, Word and PowerPoint files into PDF.

### PDF to images

Search name: `pdf-to-images` · runs on the device · updates as you type

Renders each page as a picture in the format you choose. Use it to put pages into slides, documents or messages, or anywhere a PDF cannot go.

- DPI (dots per inch) sets the size in pixels: an A4 page is about 1240 x 1754 pixels at 150 DPI and 2480 x 3508 at 300.
- PNG is lossless and keeps text edges crisp, with larger files. JPEG and WebP are lossy and smaller; WebP is not accepted everywhere.
- Transparent background (PNG only) leaves the parts of the page that nothing is drawn on clear instead of white.
- A page may not exceed about 80 million pixels. Lower the DPI if you get an error saying the page is too large to render.
- Each picture is named after the PDF with the page number added, for example report-page-03.

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Format | One of: PNG, JPEG, WebP | PNG |
| Resolution | 72 DPI is actual size on screen. 150 suits sharing, 300 suits print. Number, from 18 to 1200 (DPI) | 150 DPI |
| Quality | Lower gives smaller files with more visible smudging around text and edges. Slider from 10 to 100 % | 90 % |
| Transparent background | Leaves the parts of the page that nothing is drawn on clear instead of white. On or off | Off |
| Pages | Leave empty for every page, or list pages such as 1-3, 7, 10-. Text. Accepts {{variables}}. |  |

### PDF to PNG

Search name: `pdf-to-png` · runs on the device · updates as you type

Renders each page as a PNG picture. PNG is lossless, so text and line art stay crisp; choose it for screenshots of documents, diagrams and anything you will edit further.

- DPI (dots per inch) sets the size in pixels: an A4 page is about 1240 x 1754 pixels at 150 DPI and 2480 x 3508 at 300.
- PNG files of scanned or photo-heavy pages are large. Use PDF to JPG for those.
- Transparent background leaves the parts of the page that nothing is drawn on clear instead of white.
- A page may not exceed about 80 million pixels. Lower the DPI if you get an error saying the page is too large to render.
- Each picture is named after the PDF with the page number added, for example report-page-03.

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Resolution | 72 DPI is actual size on screen. 150 suits sharing, 300 suits print. Number, from 18 to 1200 (DPI) | 150 DPI |
| Transparent background | Leaves the parts of the page that nothing is drawn on clear instead of white. On or off | Off |
| Pages | Leave empty for every page, or list pages such as 1-3, 7, 10-. Text. Accepts {{variables}}. |  |

### PDF to JPG

Search name: `pdf-to-jpg` · runs on the device · updates as you type

Renders each page as a JPEG picture. JPEG files are small and open everywhere; choose it for scans, photos and sharing.

- DPI (dots per inch) sets the size in pixels: an A4 page is about 1240 x 1754 pixels at 150 DPI and 2480 x 3508 at 300.
- JPEG is lossy: at low quality, small text shows smudges around the letters. It has no transparency, so pages always get a white background.
- A page may not exceed about 80 million pixels. Lower the DPI if you get an error saying the page is too large to render.
- Each picture is named after the PDF with the page number added, for example report-page-03.

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Resolution | 72 DPI is actual size on screen. 150 suits sharing, 300 suits print. Number, from 18 to 1200 (DPI) | 150 DPI |
| Quality | Lower gives smaller files with more visible smudging around text and edges. Slider from 10 to 100 % | 90 % |
| Pages | Leave empty for every page, or list pages such as 1-3, 7, 10-. Text. Accepts {{variables}}. |  |

### PDF to WebP

Search name: `pdf-to-webp` · runs on the device · updates as you type

Renders each page as a WebP picture. WebP gives smaller files than JPEG at similar quality and suits web pages.

- DPI (dots per inch) sets the size in pixels: an A4 page is about 1240 x 1754 pixels at 150 DPI and 2480 x 3508 at 300.
- WebP opens in every current browser but is not accepted by some older apps and upload forms. Use PDF to JPG or PDF to PNG for those.
- Pages always get a white background.
- A page may not exceed about 80 million pixels. Lower the DPI if you get an error saying the page is too large to render.
- Each picture is named after the PDF with the page number added, for example report-page-03.

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Resolution | 72 DPI is actual size on screen. 150 suits sharing, 300 suits print. Number, from 18 to 1200 (DPI) | 150 DPI |
| Quality | Lower gives smaller files with more visible smudging around text and edges. Slider from 10 to 100 % | 90 % |
| Pages | Leave empty for every page, or list pages such as 1-3, 7, 10-. Text. Accepts {{variables}}. |  |

### Images to PDF

Search name: `images-to-pdf` · runs on the device · updates as you type

Combines pictures into one PDF with one picture per page. Use it to turn photos of a document, or a set of scans, into a single file.

1. Add the pictures. They become pages in the order listed, or sorted by file name if you choose that.
2. Pick a page size, or Same as each image to make every page fit its picture exactly.
3. Choose how the picture sits on the page and how much margin to leave.

- JPEG and PNG files are placed in the PDF unchanged, so there is no quality loss. Other formats the browser can open, such as WebP or GIF, are converted to PNG first.
- Actual size treats a picture as 96 pixels per inch and never enlarges it. A picture too big for the page is scaled down to fit.
- With Same as each image, the margin is added around the picture, which makes the page larger.
- A file the browser cannot open as an image stops the run with an error that names it.
- The PDF is named after the first picture.

Input:

- Images: one or more files (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Page size | Same as each image makes every page the size of its picture, counted at 96 pixels per inch, plus the margin. One of: Same as each image, A3, A4, A5, A6, B5, Letter, Legal, Tabloid, Executive | A4 |
| Orientation | One of: Match each image, Portrait, Landscape | Match each image |
| Image placement | One of: Fit inside the page, Fill the page (edges may be cut), Actual size, centred, Stretch to the page | Fit inside the page |
| Margin | White space between the picture and the edge of the page. Use 0 for a picture that reaches the edges. Number, from 0 to 100 (mm) | 10 mm |
| Order | One of: As added, By file name | As added |

### PDF to HTML

Search name: `pdf-to-html` · runs on the device · updates as you type

Turns a PDF into a single web page (an HTML file) with its pictures embedded. Three layouts trade exact appearance against text that is easy to read and edit.

1. Choose a layout. Page layout places real text and pictures where they sit. Exact look shows a picture of each page with invisible, selectable text over it. Article gives headings and paragraphs in reading order.
2. Check the result in the Preview tab and download it from there or from the File tab.

- Page layout does not keep drawn lines, table borders, shading or backgrounds, and uses common web fonts, not the fonts of the PDF.
- Article guesses headings from the text size and joins lines into paragraphs. Pages with several columns and tables can come out in the wrong order, and rotated text is left out.
- Scanned PDFs have no text to convert. Make them searchable with PDF OCR first.
- Pictures larger than 1800 pixels on a side are scaled down. In Exact look each page picture is a JPEG at about 108 DPI.
- Everything is inside the one file, so it can be large. Every download (the Preview, HTML and File tabs) gives the complete file with all picture data. Above roughly 1.5 MB the HTML tab does not show the source, because it is mostly picture data; it says so and points to the File tab.

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Layout | Page layout keeps real text and the pictures but not drawn lines and shading. Exact look keeps everything visible. Article is best for reading on a phone or editing. One of: Page layout: text and pictures where they sit, Exact look: page picture with selectable text on top, Article: headings, paragraphs and pictures in reading order | Page layout: text and pictures where they sit |
| Include pictures | On or off | On |
| Pages | Leave empty for every page, or list pages such as 1-3, 7, 10-. Text. Accepts {{variables}}. |  |

### Word to PDF

Search name: `docx-to-pdf` · runs on the device · updates as you type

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

Input:

- Word document (.docx): one file (.docx, application/vnd.openxmlformats-officedocument.wordprocessingml.document). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Convert with | Best available tries LibreOffice when it is installed, then the browser engine (real text, all scripts), then page images made on this device. One of: Best available, Browser engine (needs the Devvy backend), This device only, LibreOffice on the Devvy backend, if installed | Best available |
| On this device, make | Used only when neither LibreOffice nor the browser engine is available. One of: Page images that look like the document (any script), Selectable text, re-flowed (Latin scripts) | Page images that look like the document (any script) |
| Page size | One of: A3, A4, A5, A6, B5, Letter, Legal, Tabloid, Executive | A4 |
| Margin | Number, from 5 to 60 (mm) | 20 mm |
| Font | One of: Helvetica (sans serif), Times (serif) | Helvetica (sans serif) |

### PowerPoint to PDF

Search name: `pptx-to-pdf` · runs on the device · updates as you type

Converts a PowerPoint presentation to PDF, one slide per page at the slide size of the deck.

1. Add the presentation and press Run with Convert with left on Best available.
2. Read "Converted with" in the Notes tab to see which method produced the PDF.

- LibreOffice on the backend (tried first when it is installed there): closest to PowerPoint, with selectable text. It is the only method that reads older .ppt and OpenDocument .odp files. The file is uploaded to the backend.
- Browser engine on the backend: the slides are drawn on this device from their shapes, text, pictures, tables and charts, then printed to PDF by the backend. Text is selectable.
- This device only: the same drawing, saved as one picture per slide. Text cannot be selected and the file is larger.
- In both on-device drawings, animations and transitions are dropped, SmartArt and effects may look different, and fonts missing on this machine are substituted.
- When a method is missing, the message or the Notes tab says which of three situations applies. Backend offline: Best available falls back to page images made on this device for .pptx files, and choosing Browser engine or LibreOffice stops with a message asking you to start the backend. Backend running without LibreOffice: Best available uses the browser engine. Backend running without a browser engine (Chrome or Chromium): Best available uses LibreOffice if it is there and page images made on this device otherwise. "Why this method" in the Notes tab gives the reason. .ppt and .odp files cannot be converted without LibreOffice on the backend; the message says whether the backend is offline or LibreOffice is missing.

Input:

- Presentation (.pptx): one file (.pptx, .ppt, .odp, application/vnd.openxmlformats-officedocument.presentationml.presentation). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Convert with | Best available tries LibreOffice when it is installed, then the browser engine (real text, all scripts), then page images made on this device. Slides are drawn from the file's shapes, text, pictures, tables and charts; animations, SmartArt effects and fonts missing on this machine may look different. One of: Best available, Browser engine (needs the Devvy backend), This device only, LibreOffice on the Devvy backend, if installed | Best available |

## PDF Inspect

Look inside a PDF: properties, pages, fonts, images, attachments, structure, size and text.

### Properties

Search name: `pdf-inspector` · runs on the device · updates as you type

Shows the basic facts about a PDF: page count, version, title, author, the software that made it, dates, page size, and whether it has form fields, bookmarks or attachments. Fill in any of the New boxes to get a copy with those properties changed.

1. Add a PDF to read its properties.
2. To change the title, author, subject or keywords, type the new value. Boxes left empty keep the current value.
3. Download the copy from the Updated PDF tab. Its name ends in -edited.

- For a password-protected PDF the title, author and other document information stay hidden, and nothing can be changed until it is unlocked.
- A property cannot be emptied here, only replaced. To clear them all, use Remove metadata in PDF Security and Size.
- "Tagged for accessibility" means the file carries the structure information screen readers use. "Fast web view" means the file is arranged so that a browser can show the first page before the whole file has arrived.
- Dates are shown in UTC.

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| New title | Fill any of these boxes to get a copy of the PDF with the new values. Text. Accepts {{variables}}. |  |
| New author | Text. Accepts {{variables}}. |  |
| New subject | Text. Accepts {{variables}}. |  |
| New keywords | Text. Accepts {{variables}}. |  |

### Page count

Search name: `pdf-page-counter` · runs on the device · updates as you type

Counts the pages in one PDF or in many at once, with a total and a table per file.

- Password-protected files are counted too.
- A file that cannot be read is listed as "Could not be read" and left out of the total.
- The per-file table downloads as CSV, a plain table file that any spreadsheet app opens.

Input:

- PDFs: one or more files (.pdf, application/pdf). Drop, browse or paste.

### Page sizes

Search name: `pdf-page-dimensions` · runs on the device · updates as you type

Lists the size of every page in points, millimetres and inches, with the nearest standard paper size, the orientation and the rotation. Use it to find odd-sized or sideways pages before printing.

- A point (pt) is 1/72 of an inch, the unit PDF files use.
- Sizes are of the page as a reader shows it: after any cropping and with rotation applied.
- A paper name is given when the page is within 2 points of a standard size (A3 to A6, B5, Letter, Legal, Tabloid, Executive). Anything else is Custom.

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

### Fonts

Search name: `pdf-fonts` · runs on the device · updates as you type

Lists every font the PDF uses and whether the font is stored in the file (embedded). A PDF whose fonts are not embedded can look different on another device or at a print shop.

- "Subset" means only the characters the document uses are stored. That is normal and keeps the file small.
- "Uses" counts how many font entries in the file share that name, not how much text is set in it.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

### Images

Search name: `pdf-images` · runs on the device · updates as you type

Saves the pictures stored inside a PDF as separate files at their full stored size, or renders each whole page as a PNG picture. Use the first to recover photos and scans, the second when you want the page as it looks.

1. Choose The embedded images to pull the pictures out, or A picture of each page to render the pages.
2. Download the files. The Embedded images tab lists each stored picture with its size, colour space and how it was saved.

- JPEG pictures are saved as their original data, with no quality loss. Everything else is saved as PNG.
- An embedded image is the raw picture, not what you see on the page: it may be rotated, uncropped or split into strips, and text or drawings laid over it are not part of it.
- If no embedded image can be saved, including when the PDF has none, the pages are rendered as PNG at the chosen resolution instead.
- Pictures narrower or shorter than the minimum size are skipped. Set it to 0 to keep everything.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Get | Pages are rendered automatically when no embedded image can be extracted. One of: The embedded images, A picture of each page | The embedded images |
| Convert JPEG 2000 images to PNG | Most apps cannot open .jp2 files. Turn off to get the original data untouched. On or off | On |
| Skip images smaller than | Leaves out icons, rules and other fragments whose width or height is below this. Number, from 0 to 2000 (px) | 32 px |
| Page picture resolution | Used only when pages are rendered as pictures. It has no effect on embedded images, which keep their stored size. Number, from 36 to 600 (DPI) | 150 DPI |

### Attachments

Search name: `pdf-attachments` · runs on the device · updates as you type

Lists the files attached inside a PDF, such as spreadsheets or source documents, and lets you save them.

- Most PDFs have no attachments; the result then says 0.
- An attachment whose data cannot be read appears in the Details tab but is not offered for download.
- Attachments are saved exactly as stored. Take the usual care before opening files from someone you do not know.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

### Structure

Search name: `pdf-structure` · runs on the device · updates as you type

Shows how the file is built inside: a summary of what it holds, its bookmarks, a tree of its internal objects starting from the document root, and a table of every object. Meant for developers and for diagnosing broken or bloated PDFs.

- The tree stops after 4,000 lines and shows at most 200 items of any one list. An object referred to more than once is expanded the first time and marked "shown above" after that.
- Bookmarks are listed with their page number where the target can be worked out.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Tree depth | How many levels of nested objects the object tree opens up. Deeper is more complete and much longer. Slider from 1 to 8 levels | 4 levels |

### Version

Search name: `pdf-version` · runs on the device · updates as you type

Shows which version of the PDF format a file says it uses and which Acrobat release first supported it. Use it when a system accepts only certain versions, for example "PDF 1.4 or lower".

- The version can be written in two places, the file header and the document catalog. The higher of the two applies.
- This is the version the file declares. It is not a check that the file uses only features of that version.
- "Cross-reference" is the index of objects in the file. A compressed one can only be read by software that supports PDF 1.5 or later.

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

### Size breakdown

Search name: `pdf-size-analyzer` · runs on the device · updates as you type

Breaks the file size down into images, fonts, page content, attachments and other data: by kind, by page and by largest object. Use it to see why a PDF is big before trying to shrink it.

- Sizes are of the data as stored in the file, which is usually compressed.
- A picture used on several pages is counted on each of them in the By page tab, so that tab can add up to more than the file size.
- "Structure and other objects" is whatever is left after all data streams are counted.
- If images take most of the space, Compress in PDF Security and Size is likely to help. It does little for fonts.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

### Word count

Search name: `pdf-word-counter` · runs on the device · updates as you type

Counts the words and characters in the text of a PDF, in total and per page, estimates the reading time and gives you the text itself.

- Only real text is counted. A scanned page is a picture of text and counts as zero; run PDF OCR on it first.
- A word is a run of letters or digits. Hyphenated words and words with an apostrophe count as one.
- Reading time is the word count divided by the reading speed you set.
- Headers, footers and page numbers are part of the text and are counted.

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Reading speed | Used for the reading time. Around 230 is typical for an adult reading silently. Number, from 50 to 1000 (words/min) | 230 words/min |

### Colour spaces

Search name: `pdf-color-space` · runs on the device · updates as you type

Reports which colour models the PDF uses: RGB (made for screens), CMYK (made for printing presses), gray, or spot colours (special premixed inks). Use it to check a file before sending it to a printer.

- Pictures and page drawing (text, lines and fills) are checked separately. The Summary combines them.
- "Mixed RGB and CMYK" is the usual warning sign for print work.
- Only the content written directly on each page is scanned. Colours used inside nested graphics or in annotations may not be listed.
- The Annotations tab counts comments, links, form fields and other annotations by type.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

### Compare

Search name: `pdf-compare` · runs on the device · updates as you type

Compares two versions of a PDF page by page. Each pair of pages is rendered and the pixels that differ are painted magenta; the text is also compared line by line, and the document properties side by side.

1. Add the earlier version as Original PDF and the later one as Changed PDF.
2. Open Side by side to see the original, the changed page and the highlighted differences for each page.
3. Open Text changes for the wording: lines starting with + were added, lines starting with - were removed.
4. If two exports of the same document show speckles along the edges of letters, raise the colour tolerance.

- Pages are matched by position: page 3 against page 3. If a page was inserted or removed, every page after it shows as different.
- Only the first 120 pages are compared visually. The text of all pages is compared.
- Scanned pages have no text, so only the visual comparison says anything about them.
- A higher picture resolution catches finer changes and takes longer.
- The Side by side report is one self-contained HTML file that you can download and send to someone.

Input:

- Original PDF: one file (.pdf, application/pdf). Drop, browse or paste.
- Changed PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Compare how the pages look | Off compares only the text and the properties, which is much faster but misses changed pictures and layout. On or off | On |
| Picture resolution | One of: 72 DPI (fast), 96 DPI, 150 DPI (fine detail) | 96 DPI |
| Ignore colour differences up to | Raise this when the two files were exported by different apps and edges are smoothed slightly differently. Slider from 0 to 50 % | 10 % |
| Ignore spacing differences in text | Treats any run of spaces as one space and skips empty lines, so text that was only re-spaced is not reported. On or off | On |
| Unchanged lines to show around changes | Number, from 0 to 20 | 2 |

## PDF OCR

Read the text of scanned PDFs: make them searchable, or copy the text out. Pages are rendered on this device and recognised by Tesseract on the Devvy backend.

_needs the backend_

### Make searchable

Search name: `pdf-ocr` · runs on the backend · press Run

Adds an invisible layer of recognised text to scanned pages, so the PDF can be searched and its text selected and copied while looking exactly as before. OCR (optical character recognition) means reading text from a picture.

1. Add the scanned PDF and choose the language the text is written in.
2. Press Run. Pages that already have text are left alone unless you turn that option off.
3. Download the file ending in -searchable. The Notes tab says how many pages were recognised.

- Each page to be read is rendered to a picture on this device, then the PDF and those pictures are sent to your Devvy backend, where Tesseract (an open-source OCR engine) reads them. There is no on-device OCR: if the backend is not running, or Tesseract is not installed there, the tool stops with a message saying so.
- Only languages installed with Tesseract on the backend can be used; the Notes tab lists them. Choosing the wrong language gives poor text.
- Accuracy depends on the scan. Clean print at 300 DPI reads well; handwriting, low resolution, skewed pages and unusual fonts read poorly. Check important text by eye.
- A page counts as already having text when it holds 12 or more characters of real text.
- The page pictures in the PDF are not re-encoded, so their quality is unchanged and the file grows only by the added text.
- If every chosen page already has text, no file is made and the result says "Already searchable".

Input:

- Scanned PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Language of the text | Only languages installed with Tesseract on the Devvy backend can be used. The result lists which ones are installed. One of: English, German, French, Spanish, Italian, Portuguese, Dutch, Polish, Russian, Ukrainian, Turkish, Arabic, Hindi, Tamil, Telugu, Bengali, Chinese (Simplified), Chinese (Traditional), Japanese, Korean, Other or several (type the codes) | English |
| Tesseract language codes | Join several with +, for example eng+deu for a document in English and German. Text. Accepts {{variables}}. | eng |
| Scan resolution | The resolution at which pages are rendered before the text is recognised. Higher reads small print better and takes longer. One of: 200 DPI (faster), 300 DPI (recommended), 400 DPI (small print) | 300 DPI (recommended) |
| Leave pages that already have text as they are | Turn off to recognise every chosen page again, for example when an earlier text layer is poor. On or off | On |
| Pages | Leave empty for every page, or list pages such as 1-3, 7, 10-. Text. Accepts {{variables}}. |  |

### Extract text with OCR

Search name: `pdf-ocr-text` · runs on the backend · press Run

Gives you the text of each page as plain text. Pages with real text are read directly; scanned pages are read with OCR (optical character recognition, reading text from a picture).

1. Add the PDF and choose the language the text is written in.
2. Press Run, then copy or download the text from the Text tab.
3. The Pages tab shows which pages were read with OCR and which from the text already in the PDF.

- Each page to be read is rendered to a picture on this device, then the PDF and those pictures are sent to your Devvy backend, where Tesseract (an open-source OCR engine) reads them. There is no on-device OCR: if the backend is not running, or Tesseract is not installed there, the tool stops with a message saying so.
- Only languages installed with Tesseract on the backend can be used; the Notes tab lists them. Choosing the wrong language gives poor text.
- Accuracy depends on the scan. Clean print at 300 DPI reads well; handwriting, low resolution, skewed pages and unusual fonts read poorly. Check important text by eye.
- On pages with several columns or tables, the order of the text may not match how you would read the page. Try another Page layout setting if the text comes out jumbled.
- If every chosen page already has text and OCR is not forced, the text is read on this device, but the backend with Tesseract must still be running for the tool to start.

Input:

- Scanned PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Language of the text | Only languages installed with Tesseract on the Devvy backend can be used. The result lists which ones are installed. One of: English, German, French, Spanish, Italian, Portuguese, Dutch, Polish, Russian, Ukrainian, Turkish, Arabic, Hindi, Tamil, Telugu, Bengali, Chinese (Simplified), Chinese (Traditional), Japanese, Korean, Other or several (type the codes) | English |
| Tesseract language codes | Join several with +, for example eng+deu for a document in English and German. Text. Accepts {{variables}}. | eng |
| Scan resolution | The resolution at which pages are rendered before the text is recognised. Higher reads small print better and takes longer. One of: 200 DPI (faster), 300 DPI (recommended), 400 DPI (small print) | 300 DPI (recommended) |
| Use OCR on every page, even pages that have text | Useful when the stored text is garbled or was made by a poor earlier OCR. On or off | Off |
| Page layout | Tells the recogniser how the text is arranged on the page. Automatic suits most pages. One of: Automatic, One column of text, One block of text, Scattered text (forms, receipts) | Automatic |
| Pages | Leave empty for every page, or list pages such as 1-3, 7, 10-. Text. Accepts {{variables}}. |  |

## PDF Organise

Merge, split, extract, delete, reorder, rotate and impose PDF pages.

### Merge

Search name: `pdf-merge` · runs on the device · updates as you type

Joins two or more PDFs into one file, each document following the one before it. Use it to combine chapters, scans or attachments into a single document.

1. Add at least two PDFs.
2. Keep the order in which you added them, or choose By file name to sort them. Numbers in names sort naturally, so 2 comes before 10.
3. Download the result. It is named after the first file, with -merged added.

- Bookmarks are not carried into the merged file, and form fields may stop being fillable. Page content and comments are kept.
- The title and author of the originals are not kept.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDFs: one or more files (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Order | One of: As added, By file name | As added |

### Split

Search name: `pdf-split` · runs on the device · updates as you type

Cuts one PDF into several smaller PDFs: one per page, one per fixed number of pages, or one per range you list.

Example:

```
in:  A 10-page PDF, split By ranges with 1-3, 4-6, 7-
out: Three files holding pages 1 to 3, 4 to 6 and 7 to 10
```

- With Every N pages, the last file holds whatever is left over.
- In By ranges, each comma starts a new file. To put pages that are not next to each other in the same file, separate them with a space: "1-3 7, 8-" gives one file with pages 1, 2, 3 and 7 and another with page 8 onwards.
- Ranges may overlap; a page listed in two ranges appears in both files.
- The result is a new file built from the chosen pages: bookmarks are not carried over, and form fields may stop being fillable.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Split | One of: Every page into its own file, Every N pages, By ranges | Every page into its own file |
| Pages per file | Number, from 1 | 2 |
| Ranges, one file each | Commas separate files. 7- means page 7 to the end. Text. Accepts {{variables}}. | 1-2, 3- |

### Extract pages

Search name: `pdf-extract` · runs on the device · updates as you type

Saves the pages you list as a new PDF and leaves out the rest.

Example:

```
in:  Pages to keep: 2, 5-7, last (12-page PDF)
out: A 5-page PDF holding pages 2, 5, 6, 7 and 12
```

- Pages come out in the order you write them, so "5, 1" puts page 5 first. A page listed twice appears twice.
- A range written backwards counts down: 5-2 gives pages 5, 4, 3, 2.
- The result is a new file built from the chosen pages: bookmarks are not carried over, and form fields may stop being fillable.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Pages to keep | For example 1-3, 7, 10- (10- means page 10 to the end). Also: odd, even, last. Text. Accepts {{variables}}. | 1 |

### Delete pages

Search name: `pdf-delete-pages` · runs on the device · updates as you type

Removes the pages you list and keeps everything else in its original order.

Example:

```
in:  Pages to delete: 1, 4-5 (6-page PDF)
out: A 3-page PDF holding the old pages 2, 3 and 6
```

- At least one page must remain.
- The rest of the document is left as it was, including bookmarks, form fields and document properties.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Pages to delete | For example 1-3, 7, 10- (10- means page 10 to the end). Also: odd, even, last. Text. Accepts {{variables}}. |  |

### Reorder

Search name: `pdf-reorder` · runs on the device · updates as you type

Rearranges the pages into the order you type.

Example:

```
in:  New order: 3, 1 (4-page PDF, Append pages not listed on)
out: Pages in the order 3, 1, 2, 4
```

- With Append pages not listed turned off, pages you leave out are dropped from the result.
- To drag pages into place by eye instead, use the page grid in PDF Studio.
- The result is a new file built from the chosen pages: bookmarks are not carried over, and form fields may stop being fillable.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| New order | List the pages in the order you want. A page can appear more than once. Text. Accepts {{variables}}. |  |
| Append pages not listed | On adds the pages you did not mention after the listed ones, in their original order. Off leaves them out. On or off | On |

### Reverse

Search name: `pdf-reverse` · runs on the device · updates as you type

Puts the last page first and the first page last. Useful for a stack that was scanned back to front.

- The result is a new file built from the chosen pages: bookmarks are not carried over, and form fields may stop being fillable.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

### Rotate

Search name: `pdf-rotate` · runs on the device · updates as you type

Turns every page, or only the pages you list, by a quarter or half turn. Use it to fix pages that were scanned sideways or upside down.

- The turn is added to any rotation a page already has.
- Only the rotation setting of each page changes. Nothing is re-encoded, so there is no quality loss, and bookmarks and form fields are kept.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Rotate | One of: 90° clockwise, 180°, 90° anticlockwise | 90° clockwise |
| Pages | Leave empty for every page. For example 1-3, 7, 10- (10- means page 10 to the end). Also: odd, even, last. Text. Accepts {{variables}}. |  |

### Duplicate pages

Search name: `pdf-duplicate` · runs on the device · updates as you type

Adds extra copies of chosen pages, either straight after each original or together at the end of the document.

Example:

```
in:  Pages: 2, extra copies: 2, placed right after each original (3-page PDF)
out: Pages in the order 1, 2, 2, 2, 3
```

- At most 50 extra copies.
- Placed at the end, the chosen pages are repeated as a set: pages 2 and 3 with two extra copies give 1, 2, 3, 2, 3, 2, 3.
- The result is a new file built from the chosen pages: bookmarks are not carried over, and form fields may stop being fillable.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Pages to duplicate | Leave empty for every page. For example 1-3, 7, 10- (10- means page 10 to the end). Also: odd, even, last. Text. Accepts {{variables}}. |  |
| Extra copies | Number, from 1 to 50 | 1 |
| Place copies | One of: Right after each original, At the end of the document | Right after each original |

### Odd or even pages

Search name: `pdf-extract-odd-even` · runs on the device · updates as you type

Keeps only the odd-numbered or only the even-numbered pages, or gives you both as two separate files. Useful for printing double sided by hand, or for separating front sides from back sides.

- A one-page PDF has no even pages: choosing Even gives an error, and Both gives only the odd file.
- The result is a new file built from the chosen pages: bookmarks are not carried over, and form fields may stop being fillable.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Keep | One of: Both, as two files, Odd pages (1, 3, 5...), Even pages (2, 4, 6...) | Both, as two files |

### Interleave

Search name: `pdf-interleave` · runs on the device · updates as you type

Alternates the pages of two PDFs: page 1 of the first, page 1 of the second, page 2 of the first and so on. Use it when a single-sided scanner gave you all the front sides in one file and all the back sides in another.

1. Add the file with the front sides as the first PDF.
2. Add the file with the back sides as the second PDF.
3. If you scanned the backs by flipping the whole stack over, so the last back side came first, turn on Second file is in reverse order.

- If one file has more pages than the other, its extra pages follow at the end.
- The result is named after the first file. Bookmarks are not carried over.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- First PDF (pages 1, 3, 5...): one file (.pdf, application/pdf). Drop, browse or paste.
- Second PDF (pages 2, 4, 6...): one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Second file is in reverse order | Turn on when the back sides were scanned last page first. On or off | Off |

### Delete blank pages

Search name: `pdf-delete-blank` · runs on the device · updates as you type

Finds pages with nothing visible on them and removes them. Useful after double-sided scanning when many back sides were empty.

1. Add the PDF and read the Summary to see which pages were judged blank.
2. If an empty scan was missed, raise Ignore specks or Off-white tolerance. If a page with faint content was removed, lower them.

- Each page is drawn as a small picture (about 320 pixels on its longer side) and counts as blank when nearly every pixel is close to white. Very faint or very small marks can be missed.
- A page filled with a colour other than white is not blank.
- When no blank pages are found, only the summary is shown and no file is made. When every page looks blank, nothing is removed and you get an error.
- Every page has to be drawn, so long documents take longer than with the other tools on this screen.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Ignore specks up to | Raise this for scans with dust or faint marks. Slider from 0 to 2 % of the page | 0.1 % of the page |
| Off-white tolerance | How far from pure white still counts as blank paper. Slider from 0 to 60 | 12 |

### Booklet

Search name: `pdf-booklet` · runs on the device · updates as you type

Rearranges the pages two to a sheet so that the printed stack, folded in half, reads as a booklet in the right order.

1. Choose the paper you will print on. Each page is scaled to fit half of a landscape sheet.
2. Print the result double sided, flipping on the short edge.
3. Fold the stack in half and staple along the fold.

Example:

```
in:  An 8-page PDF
out: Four sheet sides holding pages 8 and 1, 2 and 7, 6 and 3, 4 and 5
```

That is two sheets of paper printed on both sides.

- Blank pages are added at the end when the page count is not a multiple of four.
- The pages become drawings on new sheets, so links, comments, form fields and bookmarks are not kept.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Sheet size | Sheets are landscape. Print double sided, flipping on the short edge. One of: A3, A4, A5, A6, B5, Letter, Legal, Tabloid, Executive | A4 |
| Gap at the fold | Empty space between the two pages on a sheet, so thick booklets do not lose content in the fold. Number, from 0 to 40 (mm) | 0 mm |
| Right-to-left binding | Swaps the two pages on each sheet, for books read from right to left such as Arabic, Hebrew or Japanese. On or off | Off |

### N-up

Search name: `pdf-n-up` · runs on the device · updates as you type

Shrinks the pages and places several on each sheet, for handouts or to save paper.

- Pages fill each sheet from left to right, then top to bottom.
- Each page keeps its proportions and is centred in its cell.
- If the margin and gap leave almost no room for the pages you get an error; make them smaller.
- The pages become drawings on new sheets, so links, comments, form fields and bookmarks are not kept.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Pages per sheet | One of: 2 (2 × 1), 2 (1 × 2, stacked), 4 (2 × 2), 6 (3 × 2), 6 (2 × 3), 8 (4 × 2), 9 (3 × 3), 16 (4 × 4) | 2 (2 × 1) |
| Sheet size | One of: A3, A4, A5, A6, B5, Letter, Legal, Tabloid, Executive | A4 |
| Sheet orientation | Automatic uses a landscape sheet when the grid has more columns than rows, and portrait otherwise. One of: Automatic, Portrait, Landscape | Automatic |
| Sheet margin | Number, from 0 to 50 (mm) | 8 mm |
| Gap between pages | Number, from 0 to 50 (mm) | 4 mm |
| Draw a border around each page | On or off | Off |

## PDF Page Layout

Crop, add margins, resize, number, stamp and watermark PDF pages.

### Trim edges

Search name: `pdf-trim-margins` · runs on the device · updates as you type

Cuts the same amount off the top, right, bottom and left of every page, or of the pages you list. Use it to remove scanner borders or wide margins from a whole document in one go.

Example:

```
in:  An A4 page (210 x 297 mm) with 10 mm on every side
out: A page of 190 x 277 mm
```

- Amounts are measured on the page as you see it, so Top is the top even on a rotated page.
- Trimming hides the cut area but does not delete it: the content is still stored in the file and other software can bring it back. To remove something sensitive, use Redact in PDF Studio.
- Each run trims from what is currently visible, so running the tool twice trims twice.
- The values must leave part of the page, or you get an error.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Top | Number, from 0 to 500 (mm) | 10 mm |
| Right | Number, from 0 to 500 (mm) | 10 mm |
| Bottom | Number, from 0 to 500 (mm) | 10 mm |
| Left | Number, from 0 to 500 (mm) | 10 mm |
| Pages | Leave empty for every page, or list pages such as 1-3, 7, 10-. Text. Accepts {{variables}}. |  |

### Margins

Search name: `pdf-margins` · runs on the device · updates as you type

Adds blank space around the pages, either by making the page larger or by shrinking the content to make room on the same paper size. Use it to leave room for binding, hole punching or handwritten notes.

Example:

```
in:  An A4 page with 15 mm on every side, Making the page larger
out: A page of 240 x 327 mm with the content unchanged in the middle
```

- Shrinking keeps the page size and the proportions of the content, so with unequal margins the content is centred in the space that is left.
- When content is shrunk, comments, links and form fields move and scale with it.
- The added space is empty, not painted. On a page with a coloured background it shows as white.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Top | Number, from 0 to 500 (mm) | 15 mm |
| Right | Number, from 0 to 500 (mm) | 15 mm |
| Bottom | Number, from 0 to 500 (mm) | 15 mm |
| Left | Number, from 0 to 500 (mm) | 15 mm |
| Make room by | One of: Making the page larger, Shrinking the content (page size stays) | Making the page larger |
| Pages | Leave empty for every page, or list pages such as 1-3, 7, 10-. Text. Accepts {{variables}}. |  |

### Resize pages

Search name: `pdf-resize` · runs on the device · updates as you type

Changes the paper size of the pages, for example from US Letter to A4, either scaling the content to fit or keeping it at its size and centring it.

Example:

```
in:  A US Letter page (216 x 279 mm) to A4, Scale content to fit on
out: An A4 page (210 x 297 mm) with the content at 97% of its size and a blank band above and below
```

- Content keeps its proportions. When the new page has a different shape, blank bands appear on two sides.
- With Same as each page, portrait pages stay portrait and landscape pages stay landscape.
- With Scale content to fit off, content larger than the new page is cut off at the edges.
- Text and line drawings stay sharp at any size. Pictures are stretched, so a large increase can make them look soft.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Page size | One of: A3, A4, A5, A6, B5, Letter, Legal, Tabloid, Executive, Custom | A4 |
| Width | Number, from 10 to 5000 (mm) | 210 mm |
| Height | Number, from 10 to 5000 (mm) | 297 mm |
| Orientation | One of: Same as each page, Portrait, Landscape | Same as each page |
| Scale content to fit | When off, content keeps its size and is centred on the new page. On or off | On |
| Pages | Leave empty for every page, or list pages such as 1-3, 7, 10-. Text. Accepts {{variables}}. |  |

### Page numbers

Search name: `pdf-page-numbers` · runs on the device · updates as you type

Prints a page number on every page, in the format, position and style you choose.

1. Choose a format, or Custom to write your own with {page} for the number, {pages} for the last number and {roman} for lower-case Roman numerals.
2. To leave a cover or contents pages without a number, set Start numbering on page to the first page that should carry one.
3. Set First number if the count should begin at something other than 1.

Example:

```
in:  A 12-page PDF, format "Page 1 of 12", Start numbering on page 3
out: Pages 1 and 2 carry no number, page 3 reads "Page 1 of 10" and the last page "Page 10 of 10"
```

- The number is drawn on top of the page. It does not replace a number that is already printed there, and running the tool twice prints two numbers.
- {ROMAN} gives upper-case Roman numerals.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Format | One of: 1, Page 1, 1 / 12, Page 1 of 12, - 1 -, i, ii, iii, Custom | 1 |
| Custom text | Use {page}, {pages} and {roman}. Text. Accepts {{variables}}. | {page} of {pages} |
| First number | The number printed on the first numbered page. Number, from 0 | 1 |
| Start numbering on page | Earlier pages, such as a cover, get no number. Number, from 1 | 1 |
| Position | One of: Bottom centre, Bottom right, Bottom left, Top centre, Top right, Top left | Bottom centre |
| Font | One of: Helvetica, Helvetica Bold, Times, Times Bold, Courier, Courier Bold | Helvetica |
| Text size | Number, from 4 to 96 (pt) | 10 pt |
| Colour | Colour | #333333 |
| Distance from edge | Number, from 0 to 100 (mm) | 10 mm |

### Header and footer

Search name: `pdf-header-footer` · runs on the device · updates as you type

Prints up to six pieces of text on each page: left, centre and right at the top, and the same at the bottom. Use it for a document title, a date, the file name or "Page x of y".

1. Type text into the boxes for the positions you want and empty the others.
2. Use placeholders that are filled in for each page: {page}, {pages}, {roman}, {date} and {file}.

Example:

```
in:  Footer centre: Page {page} of {pages}
out: Page 3 of 12
```

On the third page of a 12-page PDF.

- {date} is today's date written year-month-day, for example 2026-03-09. {file} is the file name without .pdf.
- {page} is the page's real position in the document, also when you stamp only some pages or skip the first.
- Long text is not wrapped or shortened, so the left, centre and right pieces can run into each other. The text is drawn over whatever is already on the page.
- Distance from edge applies to the header and the footer alike.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Header left | Text. Accepts {{variables}}. | {file} |
| Header centre | Text. Accepts {{variables}}. |  |
| Header right | Text. Accepts {{variables}}. | {date} |
| Footer left | Text. Accepts {{variables}}. |  |
| Footer centre | Use {page}, {pages}, {roman}, {date} and {file} in any box. Text. Accepts {{variables}}. | Page {page} of {pages} |
| Footer right | Text. Accepts {{variables}}. |  |
| Skip the first page | On or off | Off |
| Draw a thin rule under the header and over the footer | On or off | Off |
| Font | One of: Helvetica, Helvetica Bold, Times, Times Bold, Courier, Courier Bold | Helvetica |
| Text size | Number, from 4 to 96 (pt) | 9 pt |
| Colour | Colour | #333333 |
| Distance from edge | Number, from 0 to 100 (mm) | 10 mm |
| Pages | Leave empty for every page, or list pages such as 1-3, 7, 10-. Text. Accepts {{variables}}. |  |

### Date stamp

Search name: `pdf-add-date` · runs on the device · updates as you type

Prints a date on each page or on the pages you list, with optional text in front such as "Received: ".

Example:

```
in:  Date 9 March 2026, format "9 March 2026", text before the date "Received: "
out: Received: 9 March 2026
```

- With no date chosen, today's date on this device is used.
- Month names are in English.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Date | Leave empty for today. Date |  |
| Format | One of: 2026-03-09, 9 March 2026, March 9, 2026, 09/03/2026, 03/09/2026, 09.03.2026 | 9 March 2026 |
| Text before the date | Text. Accepts {{variables}}. |  |
| Position | One of: Bottom centre, Bottom right, Bottom left, Top centre, Top right, Top left | Top right |
| Font | One of: Helvetica, Helvetica Bold, Times, Times Bold, Courier, Courier Bold | Helvetica |
| Text size | Number, from 4 to 96 (pt) | 10 pt |
| Colour | Colour | #333333 |
| Distance from edge | Number, from 0 to 100 (mm) | 10 mm |
| Pages | Leave empty for every page, or list pages such as 1-3, 7, 10-. Text. Accepts {{variables}}. |  |

### Bates numbering

Search name: `pdf-bates` · runs on the device · updates as you type

Stamps every page with a running identifier made of a prefix, a number padded with zeros and a suffix. Bates numbering is used in legal and audit work so that any single page can be cited exactly.

Example:

```
in:  Prefix DOC-, first number 1, 6 digits, on a 3-page PDF
out: DOC-000001, DOC-000002, DOC-000003
```

The Range tab then says the next document starts at 4.

- Every page is stamped; there is no page selection.
- To continue a sequence across files, set First number to the "Next document starts at" value from the previous file.
- A number with more digits than the setting is printed in full, not cut.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Prefix | Text. Accepts {{variables}}. | DOC- |
| First number | Number, from 0 | 1 |
| Digits | Numbers are padded with leading zeros to this length, so 6 turns 42 into 000042. Number, from 1 to 12 | 6 |
| Suffix | Text. Accepts {{variables}}. |  |
| Position | One of: Bottom centre, Bottom right, Bottom left, Top centre, Top right, Top left | Bottom right |
| Font | One of: Helvetica, Helvetica Bold, Times, Times Bold, Courier, Courier Bold | Helvetica |
| Text size | Number, from 4 to 96 (pt) | 10 pt |
| Colour | Colour | #333333 |
| Distance from edge | Number, from 0 to 100 (mm) | 10 mm |

### Watermark

Search name: `pdf-watermark` · runs on the device · updates as you type

Puts text such as CONFIDENTIAL or DRAFT, or an image such as a logo, across each page: once in the centre, or repeated over the whole page.

1. Type the text, or add an image to use that instead.
2. Set the opacity and rotation, and turn on Repeat across the page to tile it.
3. Choose whether it sits on top of the page content or behind it.

- When an image is added, the text and its font, size and colour are ignored. Without an image, Image width is ignored.
- PNG and JPEG images are used as they are, so a PNG keeps its transparency. Other image types are converted to PNG first.
- Behind the page content suits pages with a clear background. A scan is one large picture that covers anything placed behind it, so use On top for scans.
- A watermark is ordinary page content. It discourages casual reuse but can be removed with a PDF editor.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.
- Watermark image (optional): one file (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Text | Used when no image is chosen. Text. Accepts {{variables}}. | CONFIDENTIAL |
| Font | One of: Helvetica, Helvetica Bold, Times, Times Bold, Courier, Courier Bold | Helvetica Bold |
| Text size | Number, from 6 to 400 (pt) | 64 pt |
| Text colour | Colour | #cc0000 |
| Image width | Used only when a watermark image is added. Slider from 5 to 100 % of page width | 40 % of page width |
| Opacity | Slider from 2 to 100 % | 20 % |
| Rotation | Slider from -90 to 90 ° | 45 ° |
| Repeat across the page | Off places one watermark in the centre of the page. On or off | Off |
| Place | Behind keeps text fully readable. On scans and pages with a solid background the content covers it, so use on top for those. One of: On top of the page content, Behind the page content | On top of the page content |
| Pages | Leave empty for every page, or list pages such as 1-3, 7, 10-. Text. Accepts {{variables}}. |  |

### Flatten

Search name: `pdf-flatten` · runs on the device · updates as you type

Makes filled-in form fields and annotations (comments, highlights, drawings, stamps) a fixed part of the page, so they can no longer be edited and look the same in every reader. Use it before sending a completed form or a marked-up document as final.

- The first three choices keep the page text selectable and sharp. Links stay working links.
- Everything, as page images replaces each page with a JPEG picture at the chosen resolution. Text can no longer be selected or searched, links, bookmarks and form fields are lost, and the file is often larger.
- An annotation that stores no picture of itself cannot be drawn in place and stays an annotation; the Summary counts these. Use page images to fix them in place.
- Hidden annotations and pop-up note windows are removed, not drawn.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Flatten | Page images also fix layers and annotations that carry no drawing of their own, but text can no longer be selected. One of: Form fields and annotations (text stays selectable), Form fields only, Annotations only (highlights, notes, ink, stamps), Everything, as page images | Form fields and annotations (text stays selectable) |
| Image resolution | Higher is sharper and gives a larger file. 150 suits reading on screen, 300 suits print. Number, from 50 to 400 (DPI) | 150 DPI |

## PDF Security and Size

Password protect, unlock and restrict PDFs, strip metadata and make files smaller.

### Protect

Search name: `pdf-protect` · runs on the backend · press Run

Encrypts a PDF with AES-256 so that it cannot be opened without the password.

1. Add the PDF and type the password people will need to open it.
2. Optionally set a different owner password. It also opens the file and allows the protection to be changed later.
3. Press Run and download the file ending in -protected.

- A forgotten password cannot be recovered. Keep a note of it, or keep the unprotected original.
- A PDF that is already protected is refused; use Change password instead.
- Very old PDF readers do not support AES-256 and cannot open the result.
- The PDF and the passwords you type are sent to your Devvy backend, which does the work. There is no on-device version: if the backend is not running, the tool stops with "Backend not connected".

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Password to open | Text. Accepts {{variables}}. |  |
| Owner password | A second password that also allows changing the protection. Defaults to the password above. Text. Accepts {{variables}}. |  |

### Unlock

Search name: `pdf-unlock` · runs on the backend · press Run

Removes the password and any limits on printing, copying or editing, giving an ordinary PDF. You must be able to open the file: this does not find out unknown passwords.

1. Add the PDF.
2. Type the current password if one is needed to open it. Leave the box empty for a PDF that opens freely but blocks printing or copying.
3. Press Run and download the file ending in -unlocked.

- Unlock only documents you have the right to use without restrictions.
- The PDF and the passwords you type are sent to your Devvy backend, which does the work. There is no on-device version: if the backend is not running, the tool stops with "Backend not connected".

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Current password | PDFs that open freely but block printing or copying need no password here. Text. Accepts {{variables}}. |  |

### Restrict

Search name: `pdf-restrict` · runs on the backend · press Run

Lets anyone open the PDF but switches off chosen actions such as printing, copying text or editing. The owner password is needed to lift the limits later.

1. Add the PDF and type an owner password.
2. Turn on the actions you want to allow and turn off the rest.
3. Optionally add a password to open, and give the current password if the PDF is already protected.
4. Press Run and download the file ending in -restricted.

- Restrictions are honoured by well-behaved PDF readers but are not strong protection. Anyone who can open the file can still retype or photograph it, and some software ignores the limits.
- Screen readers keep access to the text even when copying is turned off.
- If you set a password to open, it must differ from the owner password.
- The file is encrypted with AES-256.
- A forgotten password cannot be recovered. Keep a note of it, or keep the unprotected original.
- The PDF and the passwords you type are sent to your Devvy backend, which does the work. There is no on-device version: if the backend is not running, the tool stops with "Backend not connected".

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Owner password | Needed later to lift the restrictions. Text. Accepts {{variables}}. |  |
| Allow printing | On or off | On |
| Allow copying text and images | On or off | Off |
| Allow editing the content | On or off | Off |
| Allow comments and annotations | On or off | Off |
| Allow filling in forms | On or off | On |
| Allow inserting, deleting and rotating pages | On or off | Off |
| Password to open | Leave empty so anyone can open the PDF. Text. Accepts {{variables}}. |  |
| Current password | Text. Accepts {{variables}}. |  |

### Change password

Search name: `pdf-change-password` · runs on the backend · press Run

Replaces the password of a protected PDF with a new one.

- You need the current password.
- Limits on printing, copying or editing in the old file are not carried over: anyone with the new password can use the file fully. Run Restrict afterwards if you need them.
- A forgotten password cannot be recovered. Keep a note of it, or keep the unprotected original.
- The PDF and the passwords you type are sent to your Devvy backend, which does the work. There is no on-device version: if the backend is not running, the tool stops with "Backend not connected".

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Current password | Text. Accepts {{variables}}. |  |
| New password | Text. Accepts {{variables}}. |  |
| New owner password | Defaults to the new password. Text. Accepts {{variables}}. |  |

### Remove metadata

Search name: `pdf-remove-metadata` · runs on the device · updates as you type

Removes the information a PDF carries about itself: title, author, the software that made it, creation and change dates, and XMP metadata (a hidden block of descriptive data). Use it before sharing a file publicly.

- The Removed tab lists what was found and taken out.
- This does not touch what is on the pages. Names in the text, comments, attachments and data inside embedded photos all stay. To remove visible content, use Redact in PDF Studio.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Also remove editing-app private data and page thumbnails | Design and office apps can store their own working data and small page previews in a PDF. Neither is needed to view or print it. On or off | On |

### Compress

Search name: `pdf-compress` · runs on the device · updates as you type

Makes a PDF smaller, mostly by reducing its pictures: each one is scaled down to the chosen resolution for the size it is shown at, and saved again as JPEG. Use it to get a file under an email or upload limit.

1. Pick a quality: Screen for the smallest file, Ebook for a balance, Print to keep pictures sharp on paper.
2. Leave Compress with on Best available, or choose where the work is done.
3. Compare Before and After in the Result tab, then download the file ending in -compressed.

- DPI (dots per inch) here is how many picture pixels are kept per inch of page. Pictures already below the target are left alone.
- This is lossy: picture detail that is removed cannot be brought back, so keep the original. Text and line drawings stay sharp at every setting.
- On the backend: every image type is handled, including pictures with transparency; page content is repacked; duplicate and unused data is removed. If Ghostscript is installed there and you use a plain preset (no custom values, grayscale or metadata removal), it is tried as well and the smaller result is returned. This usually gives the smallest file. The PDF is uploaded to the backend. The Result tab names the engine that produced the file you got: "Devvy backend (pypdf and Pillow)" or "Devvy backend (Ghostscript)".
- On this device: only ordinary JPEG pictures and plainly stored lossless pictures are re-encoded. One-bit scans, CMYK JPEGs, colour-keyed and very small pictures are left as they are, and duplicates are not merged, so the saving is usually smaller. Each picture is decoded and re-encoded in the browser, which can be slow on large scans. Bookmarks and form fields are kept unless you turn on Drop unused data.
- When the backend is offline: Best available switches to this device without asking, and the Result tab shows "Compressed with: This device". Choosing Devvy backend stops with "Backend not connected". The two device-only options can be changed only while This device only is selected; in the automatic fallback their current values apply (by default lossless pictures are converted and unused data is kept).
- If the result would not be smaller, no file is made and the result says the PDF is already compact.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Quality | The resolution is what a picture keeps at the size it is shown on the page. Pictures already below it are not enlarged. One of: Screen (72 DPI, smallest), Ebook (150 DPI, balanced), Print (300 DPI, best quality), Custom | Ebook (150 DPI, balanced) |
| Picture resolution | Number, from 36 to 600 (DPI) | 120 DPI |
| JPEG quality | Lower gives a smaller file with more visible blur and blockiness in pictures. Slider from 10 to 95 % | 65 % |
| Convert pictures to grayscale | Removes colour from the pictures for a further saving. Coloured text and drawings are not changed. On or off | Off |
| Remove metadata (title, author, XMP, thumbnails) | On or off | Off |
| Compress with | Best available uses the backend when it is running and this device otherwise. The file never leaves your machine unless your backend is hosted elsewhere. One of: Best available, Devvy backend, This device only | Best available |
| Also convert lossless pictures to JPEG | Big savings for scans and photos. Turn off to keep screenshots and line art pixel-exact. On or off | On |
| Drop unused data (also drops bookmarks and form fields) | On or off | Off |

## PDF Studio

View, search, organise, annotate, sign, crop, capture and redact a PDF in one place, by working directly on the pages. Nothing leaves this device.

One screen for working directly on the pages of a PDF: read and search it, reorder, rotate and delete pages, type text, draw, highlight, sign, crop, black out content, save a picture of a page, and present it full screen. Everything happens on this device and is saved as a new PDF.

1. Open a PDF by dropping it on the screen or with Choose PDF.
2. Pick a tool from the bar, or press its letter key, then click or drag on the page. Select (V) moves, resizes and deletes the things you added.
3. Use the thumbnails on the left to jump between pages, or the grid (G) to see all pages at once.
4. Press Save PDF (Ctrl or Cmd+S). The result downloads as a new file ending in -edited; the original is not changed.

- PDF Viewer: scroll or use the arrow keys to read, zoom with + and -, or fit the width or the whole page. Find in document (Ctrl or Cmd+F) ignores capitals and Enter goes to the next match. A phrase that breaks across two lines may not be found, and scanned pages have no text to search.
- PDF Editor: the Text tool (T) adds new text where you click. Enter finishes, Shift+Enter starts a new line, and a double-click with Select reopens it. Text that is already in the PDF cannot be changed.
- PDF Organizer: open the grid (G), drag pages to reorder them, and hover a page to rotate or delete it. The thumbnails at the side work the same way, and R rotates the current page.
- Annotate PDF: Draw (D) is a freehand pen and Highlight (H) marks a rectangle you drag, each in a colour you choose. A highlight is an area on the page, not attached to the words under it.
- Sign PDF: Sign (S) asks you once to draw your signature or type your name, then each click places it; drag it or its corner to move and resize it. The signature is remembered in this browser for next time. It is a picture of a signature, not a certificate-based digital signature.
- Redact PDF: Redact (X) covers areas with black boxes. On saving, each page with a redaction is rebuilt as a picture (200 DPI), so the covered text and images are gone from the file. The rest of that page can then no longer be selected or searched.
- Crop PDF: with Crop (C), drag the area to keep, adjust it with the corners or the millimetre boxes, then press Crop this page or Crop all pages. Cropping hides the outside area but it is still stored in the file, so use Redact for anything sensitive.
- Page screenshot: Capture (A) saves or copies a picture of the whole current page, or of an area you drag, at 96 to 600 DPI as PNG or JPEG, including the things you added. Copy always puts a PNG on the clipboard.
- Present PDF: Present (P) shows one page at a time full screen. The arrow keys, Space or a click move forward, a click on the left third goes back, and Esc leaves. When the screen is opened through Present PDF, the show starts as soon as a file is chosen.
- After saving, the text, drawings, highlights and signatures you added are part of the page and cannot be edited again. Bookmarks are not kept in the saved file, and form fields may stop being fillable.
- Nothing is saved automatically. Undo (Ctrl or Cmd+Z) goes back up to 100 steps, and opening another file discards unsaved changes.
- Press ? for the full list of keyboard shortcuts.

Also found by searching for: PDF Studio (`pdf-studio`), PDF Viewer (`pdf-viewer`), PDF Editor (`pdf-editor`), PDF Organizer (`pdf-organizer`), Annotate PDF (`pdf-annotate`), Sign PDF (`pdf-sign`), Redact PDF (`pdf-redact`), Crop PDF (`pdf-crop`), Page screenshot (`pdf-screenshot`), Present PDF (`pdf-presentation`).
