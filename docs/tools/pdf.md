# PDF

12 screens, 121 tools. [Back to the index](README.md)

- [Document Scanner](#document-scanner)
- [Fill PDF Form](#fill-pdf-form)
- [Image to Text](#image-to-text)
- [OCR Languages](#ocr-languages)
- [PDF Convert](#pdf-convert)
- [PDF Form Data](#pdf-form-data)
- [PDF Inspect](#pdf-inspect)
- [PDF OCR](#pdf-ocr)
- [PDF Organise](#pdf-organise)
- [PDF Page Layout](#pdf-page-layout)
- [PDF Security and Size](#pdf-security-and-size)
- [PDF Studio](#pdf-studio)

## Document Scanner

Scan paper with the camera: Devvy finds the page edges, straightens the page, cleans it up in colour, grey or black and white, and makes one PDF of all the pages. Photos never leave this device.

Turns photos of paper (notes, forms, receipts, ID copies, whiteboards) into a clean, straight, multi-page PDF on this device. No upload, no account.

1. Press Camera to take a photo of a page (or Photos to pick photos you already have). Put the paper on a darker surface so its edges stand out.
2. Devvy finds the page and shows its four corners. Drag any corner onto the paper's corner if it is off, or press Auto to try again, or Whole to keep the whole photo.
3. Pick a look: Colour (brighter and sharper), Grey, B&W (crisp text, shadows removed) or Original. Rotate turns the page.
4. Press Done, then add more pages. Reorder them with the arrows.
5. Choose A4, Letter or the photo's own size, name the file and press Make PDF. On a phone you can share it straight to WhatsApp, mail or Drive.

- Edge finding looks for the largest light area in the photo, so it works best with white paper on a darker desk and the whole page in view. On a white table, drag the corners yourself.
- Large photos are scaled to at most 3,000 pixels on the long side before straightening, which is still more than 300 dpi for an A4 page.
- Text recognition (OCR) is not done here. The desktop app's PDF OCR can make the scanned PDF searchable.
- Everything runs on this device; the photos and the PDF are never uploaded.

Also found by searching for: Scan to PDF (`scan-to-pdf`), Receipt scanner (`receipt-scanner`).

## Fill PDF Form

Fill in the fields of a PDF form beside a view of the pages, then save it. Text, checkboxes, radio buttons, dropdowns, lists and dates. Nothing leaves this device.

Fills in a PDF that has real form fields (an AcroForm, the kind you can click into in a PDF reader). The fields are listed beside the pages, each one is outlined on its page, and the result is saved as a PDF that other readers open with your answers in place.

1. Open the PDF with Open, or drop it on the screen.
2. Fill in the fields in the panel on the right. Click an outlined field on the page to jump to it in the panel; click in the panel to see where the field is on the page.
3. Optionally turn on Flatten to make the answers a fixed part of the page.
4. Press Save (Ctrl or Cmd+S), or Save as to choose a new file.

- Field types: text (one or several lines, with a character limit when the form sets one), checkbox, radio buttons, dropdown (with typing when the form allows it), list, and date. A field is shown with a date picker only when the form itself marks it as a date; the date is written in the pattern the form asks for.
- Fill form from JSON: Import values reads a JSON file such as {"Name": "Ada Lovelace", "Subscribe": true, "Country": "India"} and puts each value into the field with that name. Export values saves the names and current values of every field in the same shape, which is also the way to find out what the fields are called.
- Flatten turns the fields into ordinary page content so the answers can no longer be changed in a PDF reader. It cannot be undone, so a flattened file is always saved as a new file ending in -flattened.
- Without Flatten, Save writes back to the file you opened where the browser or desktop app allows it; otherwise a copy ending in -filled is saved.
- PDFs of up to 3,000 pages can be opened here.
- Required fields that are still empty are listed above the pages. They do not stop you saving.
- Read-only fields, buttons and signature fields are listed but cannot be changed here. To sign a signature field, use Sign with certificate in PDF Security and Size.
- Calculations and checks written in JavaScript inside the form are not run, so a total that the form would normally work out is not updated.
- Text is drawn into the fields with Helvetica, or Noto Sans for Greek, Cyrillic and accented Latin letters. Text in other scripts is stored in the field and drawn by whichever PDF reader opens the file; it cannot be flattened here.
- A scanned or flat form has no fields. Use the Text tool in PDF Studio to type onto it.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Also found by searching for: Fill PDF form (`pdf-fill-form`), Flatten PDF form (`pdf-flatten-form`).

## Image to Text

Copy the text out of photos, screenshots and scans (OCR). Paste a screenshot, drop pictures or take a photo; get the text, the layout, a table as CSV, a searchable PDF, or a Word or Excel file.

### Image to text

Search name: `image-to-text` · runs on the device, or on the Devvy engine when it is running · press Run

Copies the text out of a picture: a screenshot, a photo of a page, a sign or a whiteboard, a scan. OCR (optical character recognition) means reading letters from an image. You can keep the layout, rebuild a table as CSV, or make a searchable PDF.

1. Paste a screenshot (Ctrl+V or Cmd+V), drop pictures, or choose them. On a phone, take a photo with Camera.
2. Choose the language of the text.
3. Press Run, then copy or download the text from the Text tab.
4. For columns that must stay lined up, turn on Keep the layout. For a table, turn on Find a table and download the CSV. For a PDF you can search, turn on Searchable PDF.

Example:

```
in:  A screenshot of an error dialog
out: Could not save "report.xlsx".
The file is open in another program.
```

Paste the screenshot and press Run.

- Where it runs: with the Devvy desktop app running, its engine reads the pictures with Tesseract on this computer, in any of more than 120 languages (download more in OCR Languages). Without it (the web app, the mobile app), Tesseract runs on this device in WebAssembly and nothing is uploaded; the first run downloads the recogniser and the English model (about 7 MB) from this app and the browser keeps them for next time. On the device only English is available for now.
- Accuracy depends on the picture. Sharp, straight, well-lit text reads well; handwriting, blur, low contrast, curved pages and decorative fonts read poorly. Small screenshots are enlarged before reading. Check names and numbers by eye.
- Keep the layout and Find a table work from the position of each word, so they need a picture that is not skewed. A table without lines between columns is split where the gaps between words are wide.
- Several pictures are read one after another: the text comes in one document with a heading per picture, the table has a File column, and the searchable PDF has one page per picture. Bulk runs the tool once per file for large batches.
- HEIC and TIFF pictures cannot be read here; convert them to PNG or JPEG first with Image Converter. For scanned PDFs, use PDF OCR.

Input:

- Pictures: one or more files (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Language of the text | English comes with Tesseract. Other languages are downloaded to the Devvy backend once, here or in OCR Languages, and then work in every OCR tool. The result lists which ones are installed. One of: English, Hindi, Spanish, French, German, Portuguese, Italian, Russian, Arabic, Chinese (Simplified), Chinese (Traditional), Japanese, Korean, Bengali, Tamil, Telugu, Marathi, Gujarati, Kannada, Malayalam, Punjabi, Urdu, Afrikaans, Albanian, Amharic, Armenian, Assamese, Azerbaijani, Azerbaijani (Cyrillic), Basque, Belarusian, Bosnian, Breton, Bulgarian, Burmese, Catalan, Cebuano, Cherokee, Chinese (Simplified, vertical), Chinese (Traditional, vertical), Corsican, Croatian, Czech, Danish, Dhivehi, Dutch, Dzongkha, English (Middle), Esperanto, Estonian, Faroese, Filipino, Finnish, French (Middle), Galician, Georgian, Georgian (Old), German (Fraktur), Greek, Greek (Ancient), Haitian Creole, Hebrew, Hungarian, Icelandic, Indonesian, Inuktitut, Irish, Italian (Old), Japanese (vertical), Javanese, Kazakh, Khmer, Korean (vertical), Kurdish (Kurmanji), Kyrgyz, Lao, Latin, Latvian, Lithuanian, Luxembourgish, Macedonian, Malay, Maltese, Maori, Mongolian, Nepali, Norwegian, Occitan, Odia, Pashto, Persian, Polish, Quechua, Romanian, Sanskrit, Scottish Gaelic, Serbian, Serbian (Latin), Sindhi, Sinhala, Slovak, Slovenian, Spanish (Old), Sundanese, Swahili, Swedish, Syriac, Tajik, Tatar, Thai, Tibetan, Tigrinya, Tongan, Turkish, Ukrainian, Uyghur, Uzbek, Uzbek (Cyrillic), Vietnamese, Welsh, Western Frisian, Yiddish, Yoruba, Other or several (type the codes) | English |
| Tesseract language codes | Join several with +, for example eng+deu for a document in English and German. Text. Accepts {{variables}}. | eng |
| More languages on the same pages | For documents that mix languages. Type names or codes separated by commas. Each extra language slows recognition a little, and unrelated ones lower accuracy. Text. Accepts {{variables}}. |  |
| Download missing languages | When a chosen language is not installed, fetch its data (about 1 to 15 MB each) from the Tesseract project on GitHub to your Devvy backend before recognising. It stays installed for next time. On or off | Off |
| Page layout | How the text is arranged. Automatic suits most pictures; "One block" often reads screenshots of a paragraph better. One of: Automatic, One column of text, One block of text, Scattered text (receipts, labels), A single line | Automatic |
| Keep the layout | Place each word where it is on the picture, with spaces, so columns of a form, receipt or code screenshot stay lined up. Off: plain paragraphs. On or off | Off |
| Find a table (CSV) | Rebuild rows and columns from where the words are, for a table in a screenshot or a photo of a price list. Shown in a Table tab that downloads as CSV. Check it: merged cells and wrapped text can land in the wrong column. On or off | Off |
| Searchable PDF | Also make a PDF of the pictures, one per page, with the recognised text invisible behind them so it can be searched and copied. On or off | Off |
| Where to read | This device: nothing leaves it, English only for now, and the first run downloads the recogniser (about 7 MB) from this app. The engine (desktop app) reads more than 120 languages. One of: Devvy engine if running, else this device, This device only, Devvy engine only | Devvy engine if running, else this device |

### Image to Word

Search name: `image-to-docx` · runs on the device, or on the Devvy engine when it is running · press Run

Turns a photo or scan of a page into a Word document you can edit. The text is read exactly as Image to text reads it, then written as paragraphs; several pictures give a heading per picture.

- The words are kept, not the look: fonts, columns, tables and pictures from the page are not rebuilt. For a table, use Image to Excel.
- Where it runs and which languages can be read are the same as Image to text.

Input:

- Pictures: one or more files (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Language of the text | English comes with Tesseract. Other languages are downloaded to the Devvy backend once, here or in OCR Languages, and then work in every OCR tool. The result lists which ones are installed. One of: English, Hindi, Spanish, French, German, Portuguese, Italian, Russian, Arabic, Chinese (Simplified), Chinese (Traditional), Japanese, Korean, Bengali, Tamil, Telugu, Marathi, Gujarati, Kannada, Malayalam, Punjabi, Urdu, Afrikaans, Albanian, Amharic, Armenian, Assamese, Azerbaijani, Azerbaijani (Cyrillic), Basque, Belarusian, Bosnian, Breton, Bulgarian, Burmese, Catalan, Cebuano, Cherokee, Chinese (Simplified, vertical), Chinese (Traditional, vertical), Corsican, Croatian, Czech, Danish, Dhivehi, Dutch, Dzongkha, English (Middle), Esperanto, Estonian, Faroese, Filipino, Finnish, French (Middle), Galician, Georgian, Georgian (Old), German (Fraktur), Greek, Greek (Ancient), Haitian Creole, Hebrew, Hungarian, Icelandic, Indonesian, Inuktitut, Irish, Italian (Old), Japanese (vertical), Javanese, Kazakh, Khmer, Korean (vertical), Kurdish (Kurmanji), Kyrgyz, Lao, Latin, Latvian, Lithuanian, Luxembourgish, Macedonian, Malay, Maltese, Maori, Mongolian, Nepali, Norwegian, Occitan, Odia, Pashto, Persian, Polish, Quechua, Romanian, Sanskrit, Scottish Gaelic, Serbian, Serbian (Latin), Sindhi, Sinhala, Slovak, Slovenian, Spanish (Old), Sundanese, Swahili, Swedish, Syriac, Tajik, Tatar, Thai, Tibetan, Tigrinya, Tongan, Turkish, Ukrainian, Uyghur, Uzbek, Uzbek (Cyrillic), Vietnamese, Welsh, Western Frisian, Yiddish, Yoruba, Other or several (type the codes) | English |
| Tesseract language codes | Join several with +, for example eng+deu for a document in English and German. Text. Accepts {{variables}}. | eng |
| More languages on the same pages | For documents that mix languages. Type names or codes separated by commas. Each extra language slows recognition a little, and unrelated ones lower accuracy. Text. Accepts {{variables}}. |  |
| Download missing languages | When a chosen language is not installed, fetch its data (about 1 to 15 MB each) from the Tesseract project on GitHub to your Devvy backend before recognising. It stays installed for next time. On or off | Off |
| Where to read | One of: Devvy engine if running, else this device, This device only, Devvy engine only | Devvy engine if running, else this device |

### Image to Excel

Search name: `image-to-xlsx` · runs on the device, or on the Devvy engine when it is running · press Run

Turns a screenshot or photo of a table into a workbook: rows and columns are rebuilt from where the words are, and numbers become number cells. Several pictures give a sheet each.

- Check the result: a table without lines between columns is split where the gaps between words are wide, and merged or wrapped cells can land in the wrong column.
- For tables in a PDF use PDF to Excel; for a scanned PDF, make it searchable with PDF OCR first.

Input:

- Pictures: one or more files (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Language of the text | English comes with Tesseract. Other languages are downloaded to the Devvy backend once, here or in OCR Languages, and then work in every OCR tool. The result lists which ones are installed. One of: English, Hindi, Spanish, French, German, Portuguese, Italian, Russian, Arabic, Chinese (Simplified), Chinese (Traditional), Japanese, Korean, Bengali, Tamil, Telugu, Marathi, Gujarati, Kannada, Malayalam, Punjabi, Urdu, Afrikaans, Albanian, Amharic, Armenian, Assamese, Azerbaijani, Azerbaijani (Cyrillic), Basque, Belarusian, Bosnian, Breton, Bulgarian, Burmese, Catalan, Cebuano, Cherokee, Chinese (Simplified, vertical), Chinese (Traditional, vertical), Corsican, Croatian, Czech, Danish, Dhivehi, Dutch, Dzongkha, English (Middle), Esperanto, Estonian, Faroese, Filipino, Finnish, French (Middle), Galician, Georgian, Georgian (Old), German (Fraktur), Greek, Greek (Ancient), Haitian Creole, Hebrew, Hungarian, Icelandic, Indonesian, Inuktitut, Irish, Italian (Old), Japanese (vertical), Javanese, Kazakh, Khmer, Korean (vertical), Kurdish (Kurmanji), Kyrgyz, Lao, Latin, Latvian, Lithuanian, Luxembourgish, Macedonian, Malay, Maltese, Maori, Mongolian, Nepali, Norwegian, Occitan, Odia, Pashto, Persian, Polish, Quechua, Romanian, Sanskrit, Scottish Gaelic, Serbian, Serbian (Latin), Sindhi, Sinhala, Slovak, Slovenian, Spanish (Old), Sundanese, Swahili, Swedish, Syriac, Tajik, Tatar, Thai, Tibetan, Tigrinya, Tongan, Turkish, Ukrainian, Uyghur, Uzbek, Uzbek (Cyrillic), Vietnamese, Welsh, Western Frisian, Yiddish, Yoruba, Other or several (type the codes) | English |
| Tesseract language codes | Join several with +, for example eng+deu for a document in English and German. Text. Accepts {{variables}}. | eng |
| More languages on the same pages | For documents that mix languages. Type names or codes separated by commas. Each extra language slows recognition a little, and unrelated ones lower accuracy. Text. Accepts {{variables}}. |  |
| Download missing languages | When a chosen language is not installed, fetch its data (about 1 to 15 MB each) from the Tesseract project on GitHub to your Devvy backend before recognising. It stays installed for next time. On or off | Off |
| Page layout | One of: Automatic, One block (most tables), Scattered text | One block (most tables) |
| Where to read | One of: Devvy engine if running, else this device, This device only, Devvy engine only | Devvy engine if running, else this device |

Also found by searching for: OCR an image (`ocr-image`), Screenshot to text (`screenshot-to-text`), Photo to text (`photo-to-text`), Extract text from image (`extract-text-from-image`), Image to Word (`image-to-word`), Image to Excel (`image-to-excel`).

## OCR Languages

See which languages text recognition can read, and download more to the Devvy backend: over 120 languages, each a few megabytes.

_needs the backend_

Manages the languages that OCR (reading text from scans and pictures) can recognise. English comes with Tesseract, the recognition engine on the Devvy backend; every other language is a data file that is downloaded once and then works in all OCR tools: Make searchable, Extract text with OCR, and the image text tools.

1. Find the language by typing its name or code in the search box.
2. Press Download. The size is fetched and shown first; press Download again to start, and watch the progress bar.
3. When it says Installed, choose that language in any OCR tool.

- The files come from the Tesseract project's own repository on GitHub (tesseract-ocr/tessdata_fast, Apache-2.0 licence). The backend downloads them directly; nothing about your documents is sent anywhere. An internet connection is needed for the download only.
- Sizes range from under 1 MB to about 15 MB. These are the "fast" models, which are the usual choice: quick, and close to the larger "best" models in accuracy on clean print.
- Downloaded languages are kept in a tessdata folder inside the app's data folder on the machine where the backend runs, shown at the top of the screen. A file is put in place only after it has arrived completely and passed a size check.
- Languages marked "With Tesseract" were installed with the engine itself and cannot be removed here. Downloaded ones can be removed to free space.
- Several languages can be used together on one document. Variants marked "vertical" are for Chinese, Japanese and Korean text written top to bottom.
- If the backend is not running, or Tesseract is not installed there, the screen says so and nothing can be downloaded.

Also found by searching for: OCR language packs (`ocr-language-packs`).

## PDF Convert

Turn PDF pages into images, HTML or plain text (with OCR for scanned pages), and turn images, HTML and web pages into PDF. Also turns XPS, Apple Pages, Numbers and Keynote, Visio and Publisher files into PDF or images. Word and PowerPoint to PDF are in Word Convert and PowerPoint Convert.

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

### HTML to PDF

Search name: `html-to-pdf` · runs on the device, or on the Devvy engine when it is running · press Run

Turns an HTML document into a PDF file. With the Devvy backend running, a real browser engine prints it, giving the same result as "Save as PDF" in Chrome. Without the backend, the page is drawn on this device and each PDF page is a picture.

1. Paste the HTML or choose an HTML file.
2. Set the page size, orientation and margins, or let the document's own @page CSS decide.
3. If the HTML refers to images, fonts or stylesheets by relative paths, set Base URL to the address they should be loaded from.
4. Press Run and download the PDF. The Details tab says which engine made it.

- When the backend is available, the HTML is sent to your Devvy backend to be printed. It goes nowhere else. Without the backend nothing leaves this device.
- On-device rendering produces images of the page: text cannot be selected or searched, links do not work, pages are cut at fixed heights (which can split a line of text), and the file is larger.
- Page numbers, header text, @page rules and scripts need the browser engine. The Details tab lists any that were not applied.
- On-device rendering removes scripts and refuses very long documents at high sharpness. Choose Draft or split the HTML.
- Images and fonts on other sites must be reachable from wherever the rendering happens, and on-device they must also allow cross-origin use, or they are left out.

Input:

- HTML: text (html). Type, paste, drop a file or open one.
- Or an HTML file: one file (.html, .htm, .xhtml, text/html). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Page size | One of: A4, US Letter, US Legal, Tabloid, A3, A5 | A4 |
| Landscape | On or off | Off |
| Margins | Number, from 0 to 50 (mm) | 15 mm |
| Use the document's own @page rules | Page size and margins come from the CSS in the document. Browser engine only. On or off | Off |
| Run scripts | Lets JavaScript in the document run before printing, for charts and pages that build themselves. Browser engine only; on-device rendering always removes scripts. On or off | Off |
| Page numbers | Printed in the bottom margin, so margins must be at least 8 mm. Browser engine only. One of: None, Bottom centre: 1 / 3, Bottom right: 1 / 3, Bottom centre: Page 1 of 3 | None |
| Header text | Browser engine only. Text. Accepts {{variables}}. |  |
| Base URL | Where relative links to images, fonts and stylesheets should be loaded from. Text. Accepts {{variables}}. |  |
| Sharpness (on-device only) | Higher is crisper but makes a larger file and takes longer. Has no effect with the browser engine. One of: Draft, Normal, High | Normal |
| File name | Text. Accepts {{variables}}. | document.pdf |

### PDF to text

Search name: `pdf-to-text` · runs on the device, or on the Devvy engine when it is running · press Run

Copies the text out of a PDF into plain text you can edit, search or paste elsewhere. Pages that are only pictures, such as scans, are read with OCR (optical character recognition: software that recognises letters in an image).

1. Drop or choose a PDF.
2. To read only part of it, list the pages, for example 1-3, 5, 8- (8- means page 8 to the end).
3. For a scan in another language, enter its OCR language code.
4. Press Run. The Pages tab shows, page by page, whether the text came from the PDF itself or from OCR.

- Text stored in the PDF is read on this device. Only pages that need OCR leave it: each is drawn as a picture and sent to the Devvy backend, which runs the Tesseract OCR engine. Set "Text recognition (OCR)" to off to keep every page on this device.
- Without the backend, or without Tesseract installed on it, scanned pages are skipped and listed under "Pages with no text". If no page has text, the tool reports an error.
- OCR makes mistakes, most often in names, numbers, small print and handwriting. Check anything important against the original.
- Text comes out in the order it is stored in the file. Columns, tables, headers and footers can be mixed together or out of order.
- A page counts as having text when it holds at least three letters or digits. A scan with an invisible text layer added by a scanner is read from that layer; choose "Every page" to ignore it and run OCR instead.
- DPI means dots per inch: how finely each page is drawn before OCR. Higher values help with small print and take longer.
- A password-protected PDF needs its password. Only the "open" password is asked for.

Input:

- File: one file (application/pdf, .pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Pages | Text. Accepts {{variables}}. |  |
| Text recognition (OCR) | When to read a page as a picture instead of using the text stored in the PDF. Needs the Devvy backend. One of: Pages without text, Every page (ignore the text layer), Off | Pages without text |
| OCR language | Tesseract language codes, joined with + for mixed text (eng+deu). The error message lists the languages installed on the backend. Text. Accepts {{variables}}. | eng |
| OCR resolution | One of: 200 DPI (faster), 300 DPI (recommended), 400 DPI (small print) | 300 DPI (recommended) |
| Mark where each page starts | Adds a line such as "--- Page 3 ---" before each page, with "(OCR)" when the page was read by text recognition. On or off | On |
| Password | Text. Accepts {{variables}}. |  |

### Pages, Numbers and Keynote to PDF

Search name: `iwork-to-pdf` · runs on the device, or on the Devvy engine when it is running · press Run

Opens Apple iWork files on any computer. Pages, Numbers and Keynote usually save a preview inside the file; on this device that preview becomes the PDF or pictures, and the text is read from the document itself.

1. Add the file. A file saved as a package (a folder) must first be saved as a single file in the app: File > Advanced > Change File Type > Single File.
2. Choose PDF, pictures or text.
3. Press Run. Notes says what the result was made from.

- On this device nothing is re-drawn: the result is the preview the app saved. Most files have a preview PDF with every page. Some only have a preview picture of the first page or slide, and the Notes tab says so plainly. Files saved with "Include preview in document" off have no preview at all.
- Text is read from the document on this device (Pages, Numbers and Keynote 2013 and later, and iWork '09), in the order it is stored, without formatting.
- With the Devvy desktop app and LibreOffice installed, the whole document is drawn by LibreOffice instead. The layout is close but not exact, because LibreOffice does not have Apple's fonts and effects.
- To edit the document, use Word Convert (Pages to Word) with LibreOffice, or export from the Apple app.

Input:

- Pages, Numbers or Keynote file: one file (.pages, .numbers, .key). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| To | One of: PDF, PNG pictures, JPEG pictures, Text | PDF |
| Convert with | Best available uses LibreOffice on the Devvy engine when it is installed, which draws the whole document, and the preview saved inside the file otherwise. One of: Best available, This device only (the preview), LibreOffice on the Devvy engine | Best available |

### XPS to PDF

Search name: `xps-to-pdf` · runs on the device · press Run

XPS is Microsoft's fixed-page format, made by "Microsoft XPS Document Writer" and Windows printing. This reads every page and draws it again as a vector PDF, pictures or SVG, entirely on this device.

- Shapes, lines, pictures (PNG and JPEG), clipping, transparency and text are drawn. The text uses the fonts saved in the file and can be selected and searched in the PDF.
- Gradient fills are drawn in their middle colour. Pictures in TIFF or HD Photo and visual brushes are left out; the Notes tab counts anything not drawn exactly.
- LibreOffice cannot open XPS, so the Devvy engine is not used here.

Input:

- XPS or OXPS file: one file (.xps, .oxps, application/vnd.ms-xpsdocument, application/oxps). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| To | One of: PDF, PNG pictures, JPEG pictures, SVG, one per page | PDF |

### Visio to PDF

Search name: `visio-to-pdf` · runs on the Devvy engine · press Run

Opens Visio drawings without Visio. LibreOffice on the Devvy engine draws each page; the pictures are then made on this device from its PDF.

- This needs the Devvy desktop app with LibreOffice installed. Without it nothing is converted and the result says what is missing. No Visio reader with a suitable licence runs in a browser.
- SVG gives the first page only. Choose PDF or pictures for every page.
- Shapes, connectors, text and themes are drawn closely; a few stencil effects and fonts can differ.

Input:

- Visio drawing: one file (.vsdx, .vsd, .vdx, .vsdm, application/vnd.visio, application/vnd.ms-visio.drawing). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| To | One of: PDF (every page), PNG pictures (every page), JPEG pictures (every page), SVG (first page) | PDF (every page) |

### Publisher to PDF

Search name: `publisher-to-pdf` · runs on the Devvy engine · press Run

Opens Publisher files without Publisher. LibreOffice on the Devvy engine draws the pages.

- This needs the Devvy desktop app with LibreOffice installed. Without it nothing is converted and the result says what is missing.
- Publisher 98 to 2016 files are read. Complex layouts, WordArt and some fonts can move a little.

Input:

- Publisher file (.pub): one file (.pub, application/x-mspublisher, application/vnd.ms-publisher). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| To | One of: PDF, PNG pictures, JPEG pictures | PDF |

Also found by searching for: PDF to PNG (`pdf-to-png`), PDF to JPG (`pdf-to-jpg`), PDF to WebP (`pdf-to-webp`), Pages to PDF (`pages-to-pdf`), Numbers to PDF (`numbers-to-pdf`), Keynote to PDF (`keynote-to-pdf`), Pages to JPG (`pages-to-jpg`), Pages to text (`pages-to-text`), XPS to PDF (`xps-to-pdf`), OXPS to PDF (`oxps-to-pdf`), XPS to JPG (`xps-to-jpg`), XPS to PNG (`xps-to-png`), Visio to PDF (`vsdx-to-pdf`), Visio to PNG (`vsdx-to-png`), Visio to SVG (`vsdx-to-svg`), Publisher to PDF (`pub-to-pdf`).

## PDF Form Data

List the fields of a PDF form, export their values as JSON, and fill a form from JSON. For filling in by hand, use Fill PDF Form.

### List form fields

Search name: `pdf-form-fields` · runs on the device · updates as you type

Lists every form field in a PDF with its exact name, type, current value, allowed options, and where it sits. Use it to see what a form contains, or to learn the field names before filling it from JSON.

- Position is the page number and the field rectangle in points (1/72 inch) from the top left corner of the page as displayed: x, y, width, height.
- A radio group or a field shown in several places has one row, with the position of its first appearance and the count of the others.
- The date pattern is shown only when the form marks the field as a date.
- A PDF without form fields gives the result "No form fields". Scanned forms and forms flattened earlier have none.

Input:

- PDF form: one file (.pdf, application/pdf). Drop, browse or paste.

### Export form values

Search name: `pdf-form-export` · runs on the device · updates as you type

Reads what has been filled into a PDF form and gives it as JSON, one entry per field. Use it to collect answers from returned forms, or as a template for Fill form from JSON.

Example:

```
out: {
  "Name": "Ada Lovelace",
  "Subscribe": true,
  "Country": "India",
  "Interests": ["Maths", "Music"]
}
```

Text fields give text, checkboxes true or false, radio groups and dropdowns the chosen option (empty text when nothing is chosen), and lists a list.

- Buttons and signature fields are left out.
- A text field that is empty gives an empty text, so every fillable field appears.

Input:

- PDF form: one file (.pdf, application/pdf). Drop, browse or paste.

### Fill form from JSON

Search name: `pdf-form-import` · runs on the device · updates as you type

Puts values from JSON into the fields of a PDF form and gives back the filled PDF. Use it when the answers already exist as data, or to fill the same form many times.

1. Add the PDF form.
2. Paste JSON with one entry per field: the exact field name, then the value. List form fields shows the names, and Export form values gives a ready template.
3. Download the file ending in -filled, and check the Result tab for anything that was not filled.

Example:

```
in:  {"Name": "Ada Lovelace", "Subscribe": true, "Country": "India"}
out: form-filled.pdf with the three fields set
```

Use text for text fields, true or false for checkboxes, the option text for radio groups and dropdowns, and a list for lists that allow several choices.

- Fields that are not named in the JSON keep what they hold.
- An entry is skipped, and listed in the Result tab with the reason, when no field has that name, the option does not exist, the text is longer than the field allows, or the field is read-only.
- A list of {"name": ..., "value": ...} objects is accepted as well.
- Text beyond Latin, Greek and Cyrillic is stored in the field and drawn by the PDF reader that opens the file; such text cannot be flattened here.

Input:

- PDF form: one file (.pdf, application/pdf). Drop, browse or paste.
- Values (JSON): text (json). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Flatten: make the answers a fixed part of the page | The fields are removed and their contents drawn onto the page, so the answers can no longer be edited. This cannot be undone. On or off | Off |
| Also fill read-only fields | Forms mark some fields as not for the person filling in, such as totals. Turn this on to set them anyway. On or off | Off |

## PDF Inspect

Look inside a PDF: properties, pages, fonts, images, attachments, structure, size and text.

### Properties

Search name: `pdf-inspector` · runs on the device · updates as you type

Shows the basic facts about a PDF: page count, version, title, author, the software that made it, dates, the size of every page, and whether it has form fields, bookmarks or attachments, and can count its words. Fill in any of the New boxes to get a copy with those properties changed. Add several PDFs to count the pages in all of them.

1. Add a PDF to read its properties. The Pages tab lists the size of every page.
2. Turn on Count words for the word and character count per page, the reading time and the text.
3. To change the title, author, subject or keywords, type the new value. Boxes left empty keep the current value. Download the copy from the Updated PDF tab; its name ends in -edited.
4. Add several PDFs to get a page count per file and in total.

- For a password-protected PDF the title, author and other document information stay hidden, and nothing can be changed until it is unlocked. Pages are still counted.
- A property cannot be emptied here, only replaced. To clear them all, use Remove metadata in PDF Security and Size.
- "Tagged for accessibility" means the file carries the structure information screen readers use. "Fast web view" means the file is arranged so that a browser can show the first page before the whole file has arrived.
- Dates are shown in UTC.
- Version: it can be written in two places, the file header and the document catalog; the higher of the two applies. This is the version the file declares, not a check that it uses only features of that version. A compressed cross-reference (the index of objects in the file) can only be read by software that supports PDF 1.5 or later.
- Page sizes are of the page as a reader shows it, after any cropping and with rotation applied, in points (1/72 of an inch), millimetres and inches. A paper name is given when the page is within 2 points of a standard size (A3 to A6, B5, Letter, Legal, Tabloid, Executive); anything else is Custom.
- Page count of several files: a file that cannot be read is listed as "Could not be read" and left out of the total. The per-file table downloads as CSV.
- Word count: only real text is counted. A scanned page is a picture of text and counts as zero; run PDF OCR on it first. A word is a run of letters or digits; hyphenated words and words with an apostrophe count as one. Headers, footers and page numbers are counted.

Input:

- PDF: one or more files (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Show | Everything, or one part on its own (to save it or chain it in a workflow). One of: Everything, Page count, Page sizes, Version, Word count | Everything |
| Count words | Adds a word and character count per page, the reading time and the text itself. Reading all the text takes a moment on a long PDF. On or off | Off |
| Reading speed | Used for the reading time. Around 230 is typical for an adult reading silently. Number, from 50 to 1000 (words/min) | 230 words/min |
| New title | Fill any of these boxes to get a copy of the PDF with the new values. Text. Accepts {{variables}}. |  |
| New author | Text. Accepts {{variables}}. |  |
| New subject | Text. Accepts {{variables}}. |  |
| New keywords | Text. Accepts {{variables}}. |  |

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
- If no embedded image can be saved, including when the PDF has none, the pages are rendered as PNG at the chosen resolution instead, up to the first 300 pages.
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

Also found by searching for: PDF page count (`pdf-page-counter`), PDF page sizes (`pdf-page-dimensions`), PDF version (`pdf-version`), PDF word count (`pdf-word-counter`).

## PDF OCR

Read the text of scanned PDFs: make them searchable, or copy the text out. Pages are rendered on this device and recognised by Tesseract on the Devvy backend.

_needs the backend_

### Make searchable

Search name: `pdf-ocr` · runs on the Devvy engine · press Run

Adds an invisible layer of recognised text to scanned pages, so the PDF can be searched and its text selected and copied while looking exactly as before. OCR (optical character recognition) means reading text from a picture.

1. Add the scanned PDF and choose the language the text is written in.
2. Press Run. Pages that already have text are left alone unless you turn that option off.
3. Download the file ending in -searchable. The Notes tab says how many pages were recognised.

- Each page to be read is rendered to a picture on this device, then the PDF and those pictures are sent to your Devvy backend, where Tesseract (an open-source OCR engine) reads them. There is no on-device OCR: if the backend is not running, or Tesseract is not installed there, the tool stops with a message saying so.
- Languages: English is installed with Tesseract. More than 120 others (including Hindi, Bengali, Tamil, Telugu, Marathi, Gujarati, Kannada, Malayalam, Punjabi, Urdu, the European languages, Chinese, Japanese, Korean, Arabic, Hebrew and Russian) are downloaded on request: turn on Download missing languages, or use the OCR Languages screen, which shows sizes and progress. The data comes from the Tesseract project on GitHub (tessdata_fast, Apache-2.0), goes to the backend's data folder and is then available to every OCR tool. Downloading needs an internet connection once per language.
- For a document that mixes languages, add the others under More languages on the same pages. Choosing the wrong language gives poor text; adding languages that are not in the document lowers accuracy.
- Accuracy depends on the scan. Clean print at 300 DPI reads well; handwriting, low resolution, skewed pages and unusual fonts read poorly. Check important text by eye.
- A page counts as already having text when it holds 12 or more characters of real text.
- The page pictures in the PDF are not re-encoded, so their quality is unchanged and the file grows only by the added text.
- If every chosen page already has text, no file is made and the result says "Already searchable".

Input:

- Scanned PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Language of the text | English comes with Tesseract. Other languages are downloaded to the Devvy backend once, here or in OCR Languages, and then work in every OCR tool. The result lists which ones are installed. One of: English, Hindi, Spanish, French, German, Portuguese, Italian, Russian, Arabic, Chinese (Simplified), Chinese (Traditional), Japanese, Korean, Bengali, Tamil, Telugu, Marathi, Gujarati, Kannada, Malayalam, Punjabi, Urdu, Afrikaans, Albanian, Amharic, Armenian, Assamese, Azerbaijani, Azerbaijani (Cyrillic), Basque, Belarusian, Bosnian, Breton, Bulgarian, Burmese, Catalan, Cebuano, Cherokee, Chinese (Simplified, vertical), Chinese (Traditional, vertical), Corsican, Croatian, Czech, Danish, Dhivehi, Dutch, Dzongkha, English (Middle), Esperanto, Estonian, Faroese, Filipino, Finnish, French (Middle), Galician, Georgian, Georgian (Old), German (Fraktur), Greek, Greek (Ancient), Haitian Creole, Hebrew, Hungarian, Icelandic, Indonesian, Inuktitut, Irish, Italian (Old), Japanese (vertical), Javanese, Kazakh, Khmer, Korean (vertical), Kurdish (Kurmanji), Kyrgyz, Lao, Latin, Latvian, Lithuanian, Luxembourgish, Macedonian, Malay, Maltese, Maori, Mongolian, Nepali, Norwegian, Occitan, Odia, Pashto, Persian, Polish, Quechua, Romanian, Sanskrit, Scottish Gaelic, Serbian, Serbian (Latin), Sindhi, Sinhala, Slovak, Slovenian, Spanish (Old), Sundanese, Swahili, Swedish, Syriac, Tajik, Tatar, Thai, Tibetan, Tigrinya, Tongan, Turkish, Ukrainian, Uyghur, Uzbek, Uzbek (Cyrillic), Vietnamese, Welsh, Western Frisian, Yiddish, Yoruba, Other or several (type the codes) | English |
| Tesseract language codes | Join several with +, for example eng+deu for a document in English and German. Text. Accepts {{variables}}. | eng |
| More languages on the same pages | For documents that mix languages. Type names or codes separated by commas. Each extra language slows recognition a little, and unrelated ones lower accuracy. Text. Accepts {{variables}}. |  |
| Download missing languages | When a chosen language is not installed, fetch its data (about 1 to 15 MB each) from the Tesseract project on GitHub to your Devvy backend before recognising. It stays installed for next time. On or off | Off |
| Scan resolution | The resolution at which pages are rendered before the text is recognised. Higher reads small print better and takes longer. One of: 200 DPI (faster), 300 DPI (recommended), 400 DPI (small print) | 300 DPI (recommended) |
| Leave pages that already have text as they are | Turn off to recognise every chosen page again, for example when an earlier text layer is poor. On or off | On |
| Pages | Leave empty for every page, or list pages such as 1-3, 7, 10-. Text. Accepts {{variables}}. |  |

### Extract text with OCR

Search name: `pdf-ocr-text` · runs on the Devvy engine · press Run

Gives you the text of each page as plain text. Pages with real text are read directly; scanned pages are read with OCR (optical character recognition, reading text from a picture).

1. Add the PDF and choose the language the text is written in.
2. Press Run, then copy or download the text from the Text tab.
3. The Pages tab shows which pages were read with OCR and which from the text already in the PDF.

- Each page to be read is rendered to a picture on this device, then the PDF and those pictures are sent to your Devvy backend, where Tesseract (an open-source OCR engine) reads them. There is no on-device OCR: if the backend is not running, or Tesseract is not installed there, the tool stops with a message saying so.
- Languages: English is installed with Tesseract. More than 120 others (including Hindi, Bengali, Tamil, Telugu, Marathi, Gujarati, Kannada, Malayalam, Punjabi, Urdu, the European languages, Chinese, Japanese, Korean, Arabic, Hebrew and Russian) are downloaded on request: turn on Download missing languages, or use the OCR Languages screen, which shows sizes and progress. The data comes from the Tesseract project on GitHub (tessdata_fast, Apache-2.0), goes to the backend's data folder and is then available to every OCR tool. Downloading needs an internet connection once per language.
- For a document that mixes languages, add the others under More languages on the same pages. Choosing the wrong language gives poor text; adding languages that are not in the document lowers accuracy.
- Accuracy depends on the scan. Clean print at 300 DPI reads well; handwriting, low resolution, skewed pages and unusual fonts read poorly. Check important text by eye.
- On pages with several columns or tables, the order of the text may not match how you would read the page. Try another Page layout setting if the text comes out jumbled.
- If every chosen page already has text and OCR is not forced, the text is read on this device, but the backend with Tesseract must still be running for the tool to start.

Input:

- Scanned PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Language of the text | English comes with Tesseract. Other languages are downloaded to the Devvy backend once, here or in OCR Languages, and then work in every OCR tool. The result lists which ones are installed. One of: English, Hindi, Spanish, French, German, Portuguese, Italian, Russian, Arabic, Chinese (Simplified), Chinese (Traditional), Japanese, Korean, Bengali, Tamil, Telugu, Marathi, Gujarati, Kannada, Malayalam, Punjabi, Urdu, Afrikaans, Albanian, Amharic, Armenian, Assamese, Azerbaijani, Azerbaijani (Cyrillic), Basque, Belarusian, Bosnian, Breton, Bulgarian, Burmese, Catalan, Cebuano, Cherokee, Chinese (Simplified, vertical), Chinese (Traditional, vertical), Corsican, Croatian, Czech, Danish, Dhivehi, Dutch, Dzongkha, English (Middle), Esperanto, Estonian, Faroese, Filipino, Finnish, French (Middle), Galician, Georgian, Georgian (Old), German (Fraktur), Greek, Greek (Ancient), Haitian Creole, Hebrew, Hungarian, Icelandic, Indonesian, Inuktitut, Irish, Italian (Old), Japanese (vertical), Javanese, Kazakh, Khmer, Korean (vertical), Kurdish (Kurmanji), Kyrgyz, Lao, Latin, Latvian, Lithuanian, Luxembourgish, Macedonian, Malay, Maltese, Maori, Mongolian, Nepali, Norwegian, Occitan, Odia, Pashto, Persian, Polish, Quechua, Romanian, Sanskrit, Scottish Gaelic, Serbian, Serbian (Latin), Sindhi, Sinhala, Slovak, Slovenian, Spanish (Old), Sundanese, Swahili, Swedish, Syriac, Tajik, Tatar, Thai, Tibetan, Tigrinya, Tongan, Turkish, Ukrainian, Uyghur, Uzbek, Uzbek (Cyrillic), Vietnamese, Welsh, Western Frisian, Yiddish, Yoruba, Other or several (type the codes) | English |
| Tesseract language codes | Join several with +, for example eng+deu for a document in English and German. Text. Accepts {{variables}}. | eng |
| More languages on the same pages | For documents that mix languages. Type names or codes separated by commas. Each extra language slows recognition a little, and unrelated ones lower accuracy. Text. Accepts {{variables}}. |  |
| Download missing languages | When a chosen language is not installed, fetch its data (about 1 to 15 MB each) from the Tesseract project on GitHub to your Devvy backend before recognising. It stays installed for next time. On or off | Off |
| Scan resolution | The resolution at which pages are rendered before the text is recognised. Higher reads small print better and takes longer. One of: 200 DPI (faster), 300 DPI (recommended), 400 DPI (small print) | 300 DPI (recommended) |
| Use OCR on every page, even pages that have text | Useful when the stored text is garbled or was made by a poor earlier OCR. On or off | Off |
| Page layout | Tells the recogniser how the text is arranged on the page. Automatic suits most pages. One of: Automatic, One column of text, One block of text, Scattered text (forms, receipts) | Automatic |
| Pages | Leave empty for every page, or list pages such as 1-3, 7, 10-. Text. Accepts {{variables}}. |  |

## PDF Organise

Merge, split (by pages, by the text on them or by file size), extract, delete, reorder, rotate and impose PDF pages.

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

### Split by text

Search name: `pdf-split-text` · runs on the device · press Run

Cuts a PDF that holds many documents one after another, such as a month of payslips, Form 16 certificates or a batch of invoices, into one PDF each, and names every file from text on its pages: the employee ID, PAN or invoice number. All files download together as a ZIP.

1. Add the PDF. With the defaults (every page) the Page text tab shows what was read from each page; use it to pick the words to look for.
2. Choose how files start: at each page with a phrase such as "Payslip for the month", whenever a value such as the employee ID changes (for documents of several pages), or every N pages.
3. In Name each file from, type the label printed before the value, such as Employee ID:, or a regular expression such as PAN:\s*([A-Z]{5}\d{4}[A-Z]).
4. Optionally set the file name, such as payslip-{value}-march, then press Run and download all files as a ZIP.

Example:

```
in:  6 pages: pages 1-2 say "Employee ID: 1001", pages 3-4 "Employee ID: 1002", pages 5-6 "Employee ID: 1003". Start a new file whenever the name value changes; Name each file from: Employee ID:
out: 1001.pdf (pages 1-2), 1002.pdf (pages 3-4), 1003.pdf (pages 5-6)
```

- Only text that is really in the PDF can be read. A scanned PDF (pictures of pages) has none: run OCR on it first (PDF OCR), then split the result.
- With "At each page containing a phrase", pages before the first match (a cover page) go into the first file.
- With "Whenever the name value changes", a page where the value is not found stays with the file before it, so continuation pages are kept together.
- A file whose value is not found is named no-match and its number. Two files with the same value get -2, -3 added. Characters that cannot be in a file name are replaced.
- To protect each file with its own password afterwards, use Protect each file from a list in PDF Security and Size.
- Bookmarks are not carried into the files, and form fields may stop being fillable. The PDF stays on this device.

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Start a new file | One of: At each page containing a phrase, Whenever the name value changes, Every N pages | Every N pages |
| Phrase that starts a file | A page that contains this starts a new file; the pages after it belong to it until the next such page. Text. Accepts {{variables}}. |  |
| The phrase is | One of: Plain text, A regular expression | Plain text |
| Pages per file | Number, from 1 | 1 |
| Name each file from | The label printed before the value, such as Employee ID: or Invoice No, takes the rest of that line. A regular expression takes its first group in brackets: Employee ID: (\d+). Text. Accepts {{variables}}. |  |
| File name | {value} is the text found, {n} the file number, {page} its first page and {file} the original file name. Empty: {value} when a name pattern is set, otherwise {file}-{n}. Text. Accepts {{variables}}. |  |
| Match capitals exactly | On or off | Off |

### Split by size

Search name: `pdf-split-size` · runs on the device · press Run

Cuts a large PDF into consecutive parts, each as many pages as fit under the size you set. Use it when a court, tax or job portal, or an email system, refuses files above a limit.

1. Add the PDF.
2. Set the largest size a part may have, such as 10 MB.
3. Press Run and download the parts. They are numbered in page order: -part-1, -part-2 and so on.

- Each part is measured as it is saved, so the sizes shown are the real file sizes. MB here is 1,024 x 1,024 bytes, as portals and Windows count it.
- Fonts and pictures used on several pages are stored once in each part that needs them, so the parts together can be larger than the original.
- A single page larger than the limit cannot be split further: it becomes a part of its own and is flagged. Make it smaller first with Compress to a size in PDF Security and Size.
- Bookmarks are not carried into the parts. The PDF stays on this device.

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Largest part | Number, from 0.05 | 10 |
| Unit | One of: MB, KB | MB |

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

Password protect (one file or a batch, each with its own password), unlock and restrict PDFs, sign them with a certificate and check signatures, search and redact text, strip metadata and make files smaller, down to a size you choose.

### Protect

Search name: `pdf-protect` · runs on the Devvy engine · press Run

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

Search name: `pdf-unlock` · runs on the Devvy engine · press Run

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

Search name: `pdf-restrict` · runs on the Devvy engine · press Run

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

Search name: `pdf-change-password` · runs on the Devvy engine · press Run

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

### Sign with certificate

Search name: `pdf-sign-certificate` · runs on the Devvy engine · press Run

Signs a PDF with a digital certificate. Unlike a drawn signature, this is a cryptographic seal: any PDF reader can check that the file has not been changed since signing and see which certificate signed it. The signature follows the PAdES standard used for electronic signatures in the EU and elsewhere.

1. Add the PDF and your certificate file (.p12 or .pfx, also called PKCS#12), and type the certificate's password.
2. Optionally add a name, reason and location, and the address of a timestamp server.
3. For a signature that shows on a page, turn on the signature box and give its page, position and size. To place it by dragging, open the PDF in PDF Studio and choose Certificate.
4. Press Run and download the file ending in -signed. Check it with Verify signatures.

- The PDF, the certificate file and its password are sent to your Devvy backend, which signs the file with pyHanko. They are held in memory for that one request, are not written to disk, kept or logged. There is no on-device version: without the backend the tool stops with "Backend not connected".
- Whether other people's readers show the signer as trusted depends on the certificate. One issued by a recognised certificate authority is trusted; a self-signed or test certificate shows as "validity unknown" or "not verified", because anyone can make one. The Result tab says which kind yours is.
- No certificate? Create a test certificate makes a self-signed one for trying this out. It is not trusted by others.
- The signature is added to the end of the file without rewriting it, so signatures already on the PDF stay valid. Sign last: editing the file afterwards, other than adding more signatures or filling form fields, makes the signature show as invalid.
- Without a timestamp server the level is PAdES B-B and the time comes from the backend's own clock. With one it is PAdES B-T. Long-term validation data (B-LT, B-LTA) is not added.
- On a page that is stored rotated, the signature box is placed where you ask but its text follows the page's own direction.

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.
- Certificate (.p12 or .pfx): one file (.p12, .pfx, application/x-pkcs12). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Certificate password | Sent to your Devvy backend with the certificate for this one signing. Neither is stored or written to any log. Text. Accepts {{variables}}. |  |
| Name to show | Text. Accepts {{variables}}. |  |
| Reason | Text. Accepts {{variables}}. |  |
| Location | Text. Accepts {{variables}}. |  |
| Timestamp server | The address of an RFC 3161 timestamp server, often given by whoever issued your certificate. With one, the signature also proves when it was made, from the server's clock instead of this computer's. The server receives a fingerprint of the signature, not the document. Text. Accepts {{variables}}. |  |
| Show a signature box on a page | Without it the signature is invisible on the pages and shows only in the reader's signature panel. To place the box by dragging, use Certificate in PDF Studio. On or off | Off |
| Page | Number, from 1 | 1 |
| From the left edge | Number, from 0 (mm) | 20 mm |
| From the top edge | Number, from 0 (mm) | 20 mm |
| Width | Number, from 8 (mm) | 70 mm |
| Height | Number, from 4 (mm) | 25 mm |
| PDF password | Text. Accepts {{variables}}. |  |

### Verify signatures

Search name: `pdf-verify-signatures` · runs on the Devvy engine · press Run

Reads every certificate signature in a PDF and reports, for each one, who signed it, when, whether the document was changed after signing, and whether the signer's identity can be trusted.

1. Add the signed PDF and press Run.
2. Read the Summary tab first, then the tab for each signature.
3. To check a signer that your computer does not already trust, add the root certificate of their certificate authority and run again.

- Integrity and trust are separate. Integrity: the signed content has not been altered. Trust: the certificate chains to a root you trust, so the name in it means something. A signature can be intact and still untrusted.
- Trust is not established without a trusted root. A self-signed or test certificate always shows "Trust is not established": it proves the file is unchanged since signing, but not who signed it, because anyone can make such a certificate.
- Changes after signing are reported in three grades: none; changes that signing allows (filling form fields, adding further signatures or timestamps); and changes that it does not allow, which are shown as a problem. If the signed bytes themselves were altered the signature is reported as broken.
- The signing time is proof only when it comes from a timestamp server. Otherwise it is whatever the signer's computer clock said.
- Revocation is not checked: the check works offline and does not ask the issuer whether a certificate has been withdrawn since.
- A drawn or typed signature placed as a picture is not a certificate signature and is not listed here.
- The PDF is sent to your Devvy backend, which checks it with pyHanko. There is no on-device version.

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.
- Trusted root certificates (optional): one or more files (.pem, .crt, .cer, .der). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Also trust this computer's certificate store | The certificate authorities trusted by the operating system where the Devvy backend runs. Turn off to trust only the root certificates you add here. On or off | On |
| PDF password | Text. Accepts {{variables}}. |  |

### Create a test certificate

Search name: `pdf-test-certificate` · runs on the Devvy engine · press Run

Makes a self-signed certificate and private key in one password-protected .p12 file, so you can try Sign with certificate without buying a certificate.

1. Type a name and a password.
2. Press Run and download test-certificate.p12.
3. Use the file and the password in Sign with certificate, or with Certificate in PDF Studio.

- Not trusted by others. Anyone can make a certificate like this with any name in it, so a PDF reader will show signatures made with it as "validity unknown" or "signer not verified". It still proves that the file has not changed since it was signed.
- For signatures that other people's software accepts, get a certificate from a recognised certificate authority or your organisation.
- The certificate is made on your Devvy backend (RSA 2048-bit, SHA-256) and returned as a file. Nothing is kept there: if you lose the file or its password, make a new one.

| Option | What it does | Default |
|---|---|---|
| Name in the certificate | Text. Accepts {{variables}}. | Test Signer |
| Password for the certificate file | You will need it each time you sign with this certificate. Text. Accepts {{variables}}. |  |
| Valid for | Number, from 1 to 3650 (days) | 365 days |

### Search and redact

Search name: `pdf-search-redact` · runs on the device, or on the Devvy engine when it is running · updates as you type

Finds text throughout a PDF and removes it for good. First it lists every match so that you can review them; when you turn on Apply, each match is covered with a black box and the text underneath is removed from the file itself, not just hidden.

1. Add the PDF. Type the words or phrases to remove, one per line, and turn on any ready-made patterns.
2. Read the Matches tab: page, what was found and where. Adjust the search until the list is what you want removed.
3. Turn on Apply the redactions and download the file ending in -redacted.
4. Open the result and search it for the words, to see for yourself that they are gone.

- With the Devvy backend (pikepdf and qpdf): the PDF is uploaded to it. Under each box the letters are deleted from the page content, pictures are cropped so the covered part is painted over, vector shapes wholly inside are deleted, and links, comments and form fields are removed. The rest of the page stays real text that can be selected and searched. After editing, the page is read back as a text extractor would read it; if any covered letter is still found, the page is not trusted and is turned into a picture instead.
- A page the backend cannot edit safely is replaced with a 200 DPI picture of itself with the boxes painted in, and the Result tab names the page and the reason. This happens for text in legacy Asian or vertical encodings, fonts without size information, pictures stored as stencils or in formats that cannot be rewritten (such as JBIG2 or JPEG 2000 with unusual colour), and damaged page content.
- Without the backend: Best available falls back to this device, which cannot edit page content. Every page with a match is replaced with a picture, so its covered content is gone but so is its selectable text. The search on this device estimates where a match sits from the width of its line, so the boxes are made slightly larger.
- When any page is replaced with a picture the file is rebuilt, and bookmarks, fillable form fields and attachments are not kept. When the backend edits every page, they are kept.
- What the search can miss: text inside pictures and scans (run OCR first, or draw boxes by hand in PDF Studio), text that the PDF stores in an order different from how it reads, and words broken by a hyphen at a line end. Phrases are matched across a line break. Always review the list.
- Card numbers are listed only when their check digit is valid, which filters out most other long numbers. Phone numbers are 7 to 15 digits with common separators and will also match other numbers of that shape.
- Not searched: bookmarks, attachments, form field names and the file name. Remove metadata clears the title, author and XMP block. A certificate signature on the file stops being valid once the file is changed.
- To choose areas by eye, or to drop individual matches before applying, use Redact in PDF Studio: Mark matches there makes each match a box you can delete.

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Words or phrases, one per line | Text. Accepts {{variables}}. |  |
| Email addresses | On or off | Off |
| Phone numbers | 7 to 15 digits, with or without a country code. Other long numbers written with spaces or dashes can match too, so review the list. On or off | Off |
| Card numbers | 13 to 19 digits that pass the card check sum. On or off | Off |
| US social security numbers | On or off | Off |
| IBAN account numbers | On or off | Off |
| Dates written in digits | 03/04/2021 or 2021-04-03. On or off | Off |
| Pattern (regular expression) | For anything with a fixed shape, such as invoice or case numbers. Text. Accepts {{variables}}. |  |
| Match capitals exactly | On or off | Off |
| Whole words only | So that "art" does not match inside "party". On or off | Off |
| Pages | Leave empty for every page, or list pages such as 1-3, 7, 10-. Text. Accepts {{variables}}. |  |
| Apply the redactions | Off: only list what was found, so that you can review it. On: make the redacted PDF. On or off | Off |
| Method | Remove text takes the covered letters out of the file and leaves the rest of the page selectable. Page becomes a picture replaces each affected page with an image of itself, which also removes the content but loses the selectable text of that page. One of: Remove text (backend), else picture, Remove text: Devvy backend only, Page becomes a picture: this device | Remove text (backend), else picture |
| Also remove metadata (title, author, XMP) | On or off | Off |
| Also remove hidden layers | Deletes the content of layers that are switched off, which a reader could switch back on. Needs the Devvy backend. On or off | Off |

### Remove metadata

Search name: `pdf-remove-metadata` · runs on the device · updates as you type

Removes the information a PDF carries about itself: title, author, the software that made it, creation and change dates, and XMP metadata (a hidden block of descriptive data). Use it before sharing a file publicly.

- The Removed tab lists what was found and taken out.
- This does not touch what is on the pages. Names in the text, comments, attachments and data inside embedded photos all stay. To remove visible content, use Search and redact, or Redact in PDF Studio.
- Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Also remove editing-app private data and page thumbnails | Design and office apps can store their own working data and small page previews in a PDF. Neither is needed to view or print it. On or off | On |

### Compress

Search name: `pdf-compress` · runs on the device, or on the Devvy engine when it is running · updates as you type

Makes a PDF smaller, mostly by reducing its pictures: each one is scaled down to the chosen resolution for the size it is shown at, and saved again as JPEG. Use it to get a file under an email or upload limit.

1. Pick a quality: Screen for the smallest file, Ebook for a balance, Print to keep pictures sharp on paper.
2. Leave Compress with on Best available, or choose where the work is done.
3. Compare Before and After in the Result tab, then download the file ending in -compressed.

- DPI (dots per inch) here is how many picture pixels are kept per inch of page. Pictures already below the target are left alone.
- This is lossy: picture detail that is removed cannot be brought back, so keep the original. Text and line drawings stay sharp at every setting.
- On the backend: every image type is handled, including pictures with transparency; page content is repacked; duplicate and unused data is removed. Then qpdf packs the file: objects go into compressed object streams, Flate data is squeezed at the highest level, and fonts and pictures that no page uses are dropped. The PDF is uploaded to the backend. The Result tab names the engines that produced the file you got, for example "Devvy backend (pypdf, Pillow and qpdf)".
- Fast web view (linearise) reorders the file so that the first page can be shown while the rest is still downloading. It needs the backend and makes the file slightly larger; turn it on for PDFs that are opened from a website.
- Ghostscript is not part of Devvy (its licence, AGPL, does not allow it to be shipped with this app). If you have installed it yourself where the backend runs, a plain preset also tries it and the smaller result is returned.
- PDF/A conversion is not offered. PDF/A is the archival form of PDF: fonts embedded, colours tied to a colour profile, no encryption or scripts. Converting an existing file to it reliably means re-rendering fonts and colours, which needs Ghostscript or a commercial engine, and Devvy includes neither. A file that is already PDF/A keeps its PDF/A marker through compression only when its pictures are left untouched.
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
| Fast web view (linearise) | Arranges the file so a browser can show the first page before the whole file has downloaded. Useful for PDFs served from a website. Done on the Devvy backend only; it adds a little to the size. On or off | Off |
| Compress with | Best available uses the backend when it is running and this device otherwise. The file never leaves your machine unless your backend is hosted elsewhere. One of: Best available, Devvy backend, This device only | Best available |
| Also convert lossless pictures to JPEG | Big savings for scans and photos. Turn off to keep screenshots and line art pixel-exact. On or off | On |
| Drop unused data (also drops bookmarks and form fields) | On or off | Off |

### Compress to a size

Search name: `pdf-compress-target` · runs on the device, or on the Devvy engine when it is running · press Run

Shrinks a PDF to fit under a size limit, such as the 1 MB, 500 KB or 200 KB that government, exam, visa and job portals ask for. It tries picture settings from gentle to strong and gives you the best-looking file that fits.

1. Add the PDF.
2. Enter the limit, such as 1 MB or 200 KB.
3. Press Run. The Result tab shows the size reached, the setting used and how many tries it took. Download the file ending in -under-1MB (or your limit).

- It reuses Compress: each try scales pictures down to a resolution (150 DPI down to 40 DPI) and saves them as JPEG at a lower quality. A binary search over the steps finds the gentlest one that fits in a few tries.
- Only pictures can be squeezed this way. A PDF that is mostly text, fonts or vector drawings may not get much smaller; if the limit cannot be reached you still get the smallest file found, with a note. Split by size in PDF Organise can then cut it into parts under the limit.
- MB and KB are counted as portals and Windows count them: 1 KB is 1,024 bytes and 1 MB is 1,024 KB.
- On the Devvy backend every picture type is handled; on this device only JPEG and plain lossless pictures are re-encoded, so the backend usually gets further. The Result tab names the engine.
- Password-protected PDFs must be unlocked first.

Input:

- PDF: one file (.pdf, application/pdf). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Make it smaller than | Number, from 0.01 | 1 |
| Unit | One of: MB, KB | MB |
| Allow grayscale pictures if needed | When colour pictures at the lowest quality are still too big, try them in grayscale too. On or off | Off |
| Remove metadata (title, author, XMP, thumbnails) | On or off | On |
| Compress with | Best available uses the backend when it is running and this device otherwise. One of: Best available, Devvy backend, This device only | Best available |

### Protect each file from a list

Search name: `pdf-protect-bulk` · runs on the Devvy engine · press Run

Locks a batch of PDFs, such as payslips or Form 16 certificates, so that each one opens only with its own password, made from that person's row in a list: their PAN, date of birth, employee ID or a mix. Encryption is AES-256.

1. Add the PDFs and the list (CSV, Excel or JSON), or paste the list. Press Sample to see one.
2. Choose how files are matched to rows: by a column holding the file name or an ID that appears in it, or simply in order.
3. Write the password pattern, such as {pan|upper} or {dob|date:DDMMYYYY}, or {name|upper|first:4}{dob|date:DDMM} for the common "first four letters of the name and day and month of birth".
4. Press Run. Check the Report tab, then download all files as a ZIP. Each file keeps its name.

Example:

```
in:  File 1001.pdf, row: file=1001.pdf, dob=1990-03-12. Password: {dob|date:DDMMYYYY}
out: 1001.pdf, which opens with 12031990
```

- Dates are read from 1990-03-12, 12/03/1990, 12-03-1990, 12.03.1990, 12 Mar 1990 and Excel dates. Dates with slashes or dashes are read day first; a date such as 03/25/1990, which cannot be day first, is read month first.
- A file that matches no row, or more than one, is not protected and is listed in the Report with the reason. A row that makes an empty password is refused.
- Files that are already password protected are refused; unlock them first.
- pdf-lib, which does the other PDF work on this device, cannot encrypt. The PDFs, the list values used and the passwords are sent to your Devvy backend, which encrypts each file with pypdf (AES-256) and keeps nothing. If the backend is not running, the tool stops with "Backend not connected".
- Very old PDF readers do not support AES-256. A forgotten password cannot be recovered, so keep the list.

Input:

- PDFs: one or more files (.pdf, application/pdf). Drop, browse or paste.
- List (CSV, Excel or JSON): one file (.csv, .tsv, .txt, .xlsx, .xlsm, .xls, .ods, .json). Drop, browse or paste.
- Or paste the list as CSV: text (csv). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Match files to rows | One of: By a column holding the file name or ID, In order (first file, first row) | By a column holding the file name or ID |
| Column with the file name or ID | A value may be the whole file name (1001.pdf or 1001) or a word in it: 1001 finds payslip-1001-march.pdf. Text. Accepts {{variables}}. |  |
| Password | Columns in curly braces, with filters: {dob\|date:DDMMYYYY}, {name\|upper\|first:4}{dob\|date:DDMM}. Filters after a bar change the value: upper, lower, title, trim, nospace, digits, first:4, last:4, date:DDMMYYYY (also DD-MM-YYYY, YYYYMMDD, DDMM, DD MMM YYYY). Text. Accepts {{variables}}. |  |
| Owner password | A second password that also opens the files and allows the protection to be changed. Each file's own password is used when empty. Not saved with the tab. Text. Accepts {{variables}}. |  |
| Show the passwords in the report | Off: each password is shown as its first and last character, so you can check it was made without it being on screen. On or off | Off |

## PDF Studio

View, search, organise, annotate, sign, crop, capture, redact and fill in a PDF in one place, by working directly on the pages. Everything is done on this device except true redaction and certificate signing, which use the Devvy backend.

One screen for working directly on the pages of a PDF: read and search it, reorder, rotate and delete pages, type text, draw, highlight, sign, crop, black out content, fill in form fields, sign with a certificate, save a picture of a page, and present it full screen. The result is saved as a new PDF. Two jobs send the PDF to your Devvy backend: redaction that removes the text itself, and certificate signing. Everything else happens on this device.

1. Open a PDF by dropping it on the screen or with Choose PDF.
2. Pick a tool from the bar, or press its letter key, then click or drag on the page. Select (V) moves, resizes and deletes the things you added.
3. Use the thumbnails on the left to jump between pages, or the grid (G) to see all pages at once.
4. Press Save PDF (Ctrl or Cmd+S) and choose where to put the new file, suggested with a name ending in -edited. The original is not changed. In browsers without a save dialog the file is downloaded.

- PDF Viewer: scroll or use the arrow keys to read, zoom with + and -, or fit the width or the whole page. Find in document (Ctrl or Cmd+F) ignores capitals and Enter goes to the next match. A phrase that breaks across two lines may not be found, and scanned pages have no text to search.
- PDF Editor: the Text tool (T) adds new text where you click. Enter finishes, Shift+Enter starts a new line, and a double-click with Select reopens it. Text that is already in the PDF cannot be changed.
- PDF Organizer: open the grid (G), drag pages to reorder them, and hover a page to rotate or delete it. The thumbnails at the side work the same way, and R rotates the current page.
- Annotate PDF: Draw (D) is a freehand pen and Highlight (H) marks a rectangle you drag, each in a colour you choose. A highlight is an area on the page, not attached to the words under it.
- Sign PDF: Sign (S) asks you to make a signature: draw it with a mouse, finger or pen (strokes are smoothed, and a pen draws thicker when pressed harder), type your name in one of four handwriting fonts, or add a photo or scan of your signature on paper, whose paper becomes transparent. Make initials the same way. Pick a signature or initials in the bar and click on the page to place it; with Select, drag it to move it, its corner to resize it and its round handle to turn it (Shift for 15° steps), or type the angle. Initial every page puts a copy at the same place on every other page. Date places today's date in the layout you choose, and Text types a name, title or anything else. Saving draws everything into the pages (flattened), so the result opens the same in every reader. It is a picture of a signature, not a certificate signature: for one that proves the file has not changed, press Certificate afterwards (or K).
- Saved signatures: only when Remember is ticked are your signatures and initials kept, in this browser on this device (local storage), never uploaded; untick it to delete them. Without it they are forgotten when the tab closes. The handwriting fonts (Dancing Script, Great Vibes, Sacramento and Caveat, under the SIL Open Font License) are downloaded from this app the first time you open Type.
- Redact PDF: Redact (X) covers areas with black boxes that are applied when you save. With the method "Remove text", the PDF is sent to your Devvy backend, which takes the covered letters, pictures, vector shapes, links, comments and form fields out of the file and leaves the rest of the page as real text you can still select and search. With "Page becomes a picture", or when the backend is not running, each affected page is rebuilt on this device as a 200 DPI picture: the covered content is gone, and so is the selectable text of that page. A page the backend cannot edit safely (for example text in a legacy Asian encoding or a picture format it cannot rewrite) is also rebuilt as a picture, and the message after saving says which pages and why.
- Search and redact: with Redact chosen, pick Word or phrase, a ready pattern (email addresses, phone numbers, card numbers, US social security numbers, IBANs, dates) or your own regular expression, and press Mark matches. Every match becomes a pending black box. Review them: with Select, click a box and press Delete to keep that text, or Undo to remove them all. Nothing is removed until you save. The search runs on this device, which estimates positions from the width of each line, so the boxes are slightly larger. Only with the method "Remove text: Devvy backend only" is the PDF sent to the backend to search, which finds each match from the exact position of each letter. Ready patterns ignore capitals. A very long list stops at the first 5000 matches and the message says so. Card numbers are marked only when their check digit is valid. Scanned pages have no text to search, and a phrase is found only where the PDF stores its letters in reading order.
- Remove metadata leaves the title, author and other document information out of the saved file. Remove hidden layers (backend only) deletes the content of layers that are switched off. Redaction does not look inside bookmarks, attachments or the names of form fields; check those separately. A certificate signature already on the file stops being valid once the file is changed.
- Fill form fields: Form (F) lists the fields of a PDF form in a panel on the right and outlines them on the pages; click one on the page to jump to it. When you save in PDF Studio, the fields you filled become a fixed part of the page (flattened) and the other fields are no longer fillable. To keep a form fillable, or to import and export values as JSON, use Fill PDF Form. Changes to fields are not part of Undo.
- Sign with a certificate: Certificate (K) signs the edited PDF with your certificate file (.p12 or .pfx) and its password. Drag on a page to place a visible signature box, or leave it out for an invisible signature; you can show your drawn signature inside the box. Optionally give a name, reason, location and the address of an RFC 3161 timestamp server. Press Sign and save. A PDF you have not edited here is signed exactly as it is, so earlier signatures on it stay valid; if you have made edits, they are saved into a rebuilt file first and that file is signed. The PDF, the certificate and the password are sent to your Devvy backend for signing; they are held in memory for that one request and are not stored or written to logs, and the password is cleared from the screen afterwards. The signature (PAdES) is the last change to the file: editing it later makes the signature show as invalid. A self-signed or test certificate proves the file is unchanged but not who signed it. Check signatures with Verify signatures in PDF Security and Size.
- Crop PDF: with Crop (C), drag the area to keep, adjust it with the corners or the millimetre boxes, then press Crop this page or Crop all pages. Cropping hides the outside area but it is still stored in the file, so use Redact for anything sensitive.
- Page screenshot: Capture (A) saves or copies a picture of the whole current page, or of an area you drag, at 96 to 600 DPI as PNG or JPEG, including the things you added. Copy always puts a PNG on the clipboard.
- Present PDF: Present (P) shows one page at a time full screen. The arrow keys, Space or a click move forward, a click on the left third goes back, and Esc leaves. When the screen is opened through Present PDF, the show starts as soon as a file is chosen.
- After saving, the text, drawings, highlights and signatures you added are part of the page and cannot be edited again. Bookmarks are not kept in the saved file, form fields stop being fillable, and layers that were switched off may become visible unless you remove them.
- Nothing is saved automatically. Undo (Ctrl or Cmd+Z) goes back up to 100 steps, and opening another file discards unsaved changes.
- PDFs of up to 3,000 pages can be opened here; split a longer one first with the PDF Organizer.
- Press ? for the full list of keyboard shortcuts.

Also found by searching for: PDF Studio (`pdf-studio`), PDF Viewer (`pdf-viewer`), PDF Editor (`pdf-editor`), PDF Organizer (`pdf-organizer`), Annotate PDF (`pdf-annotate`), Sign PDF (`pdf-sign`), Sign a PDF (`sign-pdf`), E-sign PDF (`esign-pdf`), Add signature to PDF (`add-signature-to-pdf`), Fill and sign (`fill-and-sign`), Redact PDF (`pdf-redact`), Crop PDF (`pdf-crop`), Page screenshot (`pdf-screenshot`), Present PDF (`pdf-presentation`), Fill form fields in PDF Studio (`pdf-studio-form`), Search and redact on the page (`pdf-search-redact-studio`), Sign with certificate: place on the page (`pdf-sign-certificate-place`).
