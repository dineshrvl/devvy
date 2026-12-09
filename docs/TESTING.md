# Manual test checklist

Generated from the tool registry by `npm run checklist` in `studio/`. 172 screens.
Automated tests already run every text and option tool with its sample input, so those
are the least likely to be broken. This list is ordered by what automation cannot reach.

**Before you start:** run the backend (`backend/scripts/dev_backend.sh`) and the app
(`cd studio && npm run dev`). Press F1 on any tool to see what it should do.

**End-to-end scripts:** `studio/scripts/e2e/` drives the built app in Chrome against the real backend (and, for gRPC, a local grpcio test server, `backend/tests/grpc_demo_server.py`).
Build once in `studio/` with `npx vite build && npm run build:runner`, then run `node scripts/e2e/grpc.mjs` or `node scripts/e2e/workflows.mjs`.
They need Chrome or Chromium (`CHROME=<path>` if it is not on the PATH) and Python with the backend requirements plus grpcio-tools and grpcio-reflection.
`E2E_SHOTS=<folder>` keeps the screenshots and `E2E_HEADED=1` shows the browser. Each prints PASS or FAIL per scenario and exits non-zero on a failure.

## 1. Screens with their own interface (84)

These need a person: dragging, drawing, canvases, editors. Nothing else can check them.

### Business

- [ ] **Business Documents** — `11 entry points`

### Sheets & Office

- [ ] **Cloud Files** — `5 entry points`
- [ ] **Google Sheets** — `4 entry points`
- [ ] **SheetVue** — `whole screen`
- [ ] **Excel Viewer** — `4 entry points`
- [ ] **Mail Merge** — `3 entry points`
- [ ] **Office to PDF (batch)** — `4 entry points`
- [ ] **PDF to Excel** — `4 entry points`
- [ ] **Slide Organiser** — `4 entry points`
- [ ] **PowerPoint Viewer** — `4 entry points`
- [ ] **Word Viewer** — `4 entry points`

### Data

- [ ] **CSV Chart** — `2 entry points`
- [ ] **CSV Studio** — `2 entry points`
- [ ] **Database Studio** — `whole screen`
- [ ] **JSON Studio** — `6 entry points`
- [ ] **Smart JSON Diff** — `whole screen`
- [ ] **JSON Compare** — `whole screen`
- [ ] **JSON Filter** — `whole screen`
- [ ] **JSON Aggregator** — `whole screen`
- [ ] **JSON Path Finder** — `whole screen`
- [ ] **JSON Path Extract** — `whole screen`
- [ ] **JSON Tree View** — `whole screen`
- [ ] **Data Generator** — `whole screen`
- [ ] **Data Compare** — `whole screen`
- [ ] **Code Compare** — `whole screen`

### Design

- [ ] **Colour Picker** — `4 entry points`

### Developer

- [ ] **Diff** — `4 entry points`
- [ ] **Regex** — `6 entry points`
- [ ] **Cron Helper** — `2 entry points`
- [ ] **Keyboard Tester** — `2 entry points`
- [ ] **HTML, CSS, JS, TypeScript and React Playground** — `5 entry points`
- [ ] **AI Assistant** — `whole screen`

### API

- [ ] **Mock API** — `whole screen`
- [ ] **API Client** — `3 entry points`
- [ ] **gRPC Tester** — `whole screen`
- [ ] **OpenAPI to Test Cases** — `whole screen`
- [ ] **Swagger Payload Builder** — `whole screen`
- [ ] **UI Recorder** — `whole screen`

### Security

- [ ] **TOTP Authenticator Codes** — `2 entry points`
- [ ] **SSL Certificate Generator** — `whole screen`

### DevOps

- [ ] **Docker UI** — `whole screen`
- [ ] **Kafka Topic Viewer** — `whole screen`
- [ ] **Filebeat Viewer** — `whole screen`
- [ ] **S3 Visualizer** — `whole screen`
- [ ] **Cron Manager** — `whole screen`
- [ ] **Shell Script Executor** — `whole screen`
- [ ] **Code Executor** — `whole screen`
- [ ] **Vector Viewer** — `whole screen`
- [ ] **Connections** — `whole screen`

### Text

- [ ] **Markdown Visualizer** — `whole screen`
- [ ] **Text Diff** — `3 entry points`
- [ ] **LaTeX Editor** — `2 entry points`
- [ ] **Markdown Editor** — `3 entry points`
- [ ] **Mermaid Diagram** — `5 entry points`

### Utilities

- [ ] **Repayment Calculator** — `whole screen`
- [ ] **Scientific Calculator** — `3 entry points`
- [ ] **Clocks and Timers** — `7 entry points`
- [ ] **QR Scanner** — `3 entry points`
- [ ] **Tone and Noise** — `3 entry points`

### Files

- [ ] **File Compare** — `2 entry points`
- [ ] **File Encryption** — `3 entry points`
- [ ] **Folder Analyzer** — `3 entry points`
- [ ] **Archives (ZIP, 7z, RAR, TAR)** — `7 entry points`

### Images

- [ ] **Batch Images** — `6 entry points`
- [ ] **Image Compare** — `2 entry points`
- [ ] **Image Compressor** — `3 entry points`
- [ ] **Crop, Redact, Text and Watermark** — `6 entry points`
- [ ] **Photo Editor** — `2 entry points`
- [ ] **Pixel Art Maker** — `2 entry points`
- [ ] **Remove Background** — `2 entry points`
- [ ] **Screenshot Studio** — `2 entry points`
- [ ] **Webcam Photo** — `2 entry points`

### Audio & Video

- [ ] **Audio Cutter** — `5 entry points`
- [ ] **Audio Tag Editor** — `3 entry points`
- [ ] **Auto Captions** — `4 entry points`
- [ ] **Auto Clips** — `3 entry points`
- [ ] **Recorders** — `4 entry points`
- [ ] **Video Trim & Crop** — `4 entry points`

### My Tools

- [ ] **Tool Builder** — `whole screen`

### PDF

- [ ] **Fill PDF Form** — `3 entry points`
- [ ] **OCR Languages** — `2 entry points`
- [ ] **PDF Studio** — `14 entry points`

### Social

- [ ] **Social Images** — `12 entry points`

### Workflows

- [ ] **Workflows** — `2 entry points`

## 2. Tools that take a file (238)

Give each a real file of its kind. Check the result opens correctly elsewhere.

### Data

- [ ] **Anonymise Columns** — `anonymise-columns`
- [ ] **CSV Tools · Format** — `csv-formatter`
- [ ] **CSV Tools · Validate** — `csv-validator`
- [ ] **CSV Tools · Clean** — `csv-cleaner`
- [ ] **CSV Tools · Change separator** — `csv-delimiter-converter`
- [ ] **CSV Tools · CSV to TSV** — `csv-to-tsv`
- [ ] **CSV Tools · TSV to CSV** — `tsv-to-csv`
- [ ] **CSV Tools · CSV to JSON** — `csv-to-json`
- [ ] **CSV Tools · Duplicates** — `csv-duplicates`
- [ ] **CSV Tools · Missing values** — `csv-missing`
- [ ] **CSV Tools · Sort and filter** — `csv-sort-filter`
- [ ] **CSV Tools · Merge columns** — `csv-merge-columns`
- [ ] **CSV Tools · Split a column** — `csv-split-column`
- [ ] **CSV Tools · Analyse columns** — `csv-analyzer`

### Design

- [ ] **Colour Palettes · Palette from an image** — `image-palette`
- [ ] **Colour Palettes · Dominant colours** — `color-extractor`
- [ ] **Typography and Layout · Font inspector** — `font-inspector`

### Developer

- [ ] **Encode & Decode · Base64 encode** — `base64`
- [ ] **Encode & Decode · Image to Base64** — `image-to-base64`
- [ ] **Number Bases & Characters · Hex viewer** — `hex-viewer`
- [ ] **Browser Tools · HTML to PDF** — `html-to-pdf`
- [ ] **Image Generators · Favicon** — `favicon-generator`
- [ ] **Image Generators · App icon set** — `app-icon-generator`
- [ ] **Image Generators · Link preview image** — `og-image-maker`
- [ ] **Image Generators · Sprite sheet** — `sprite-sheet-generator`

### Security

- [ ] **Hash Generator · File checksum** — `file-hash`
- [ ] **Photo Metadata · View and edit metadata** — `exif-viewer`
- [ ] **Photo Metadata · Remove metadata** — `exif-remover`
- [ ] **ID and Card Checker · Mask card, account and ID numbers** — `mask-account-numbers`

### Files

- [ ] **Batch Tools · Batch rename** — `batch-rename`
- [ ] **Batch Tools · Contact sheet** — `contact-sheet`
- [ ] **Batch Tools · Batch images** — `batch-images`
- [ ] **File Inspector · Inspect file** — `file-inspector`
- [ ] **File Inspector · Detect type** — `file-type-detector`
- [ ] **File Inspector · Find duplicates** — `duplicate-files`

### Images

- [ ] **Caption and Metadata · Add caption** — `add-caption`
- [ ] **Caption and Metadata · Remove metadata** — `remove-metadata`
- [ ] **Colour Key and Signature · Remove white background** — `remove-white-background`
- [ ] **Colour Key and Signature · Green screen** — `green-screen-remover`
- [ ] **Colour Key and Signature · Signature extractor** — `signature-extractor`
- [ ] **Combine and Split · Combine** — `image-combine`
- [ ] **Combine and Split · Stitch horizontally** — `screenshot-stitch-horizontal`
- [ ] **Combine and Split · Stitch vertically** — `screenshot-stitch-vertical`
- [ ] **Combine and Split · Split into grid** — `image-split`
- [ ] **Image Converter · Any format** — `image-convert`
- [ ] **Image Converter · PNG to JPG** — `png-to-jpg`
- [ ] **Image Converter · JPG to PNG** — `jpg-to-png`
- [ ] **Image Converter · PNG to WebP** — `png-to-webp`
- [ ] **Image Converter · JPG to WebP** — `jpg-to-webp`
- [ ] **Image Converter · WebP to PNG** — `webp-to-png`
- [ ] **Image Converter · WebP to JPG** — `webp-to-jpg`
- [ ] **Image Converter · AVIF to PNG** — `avif-to-png`
- [ ] **Image Converter · AVIF to JPG** — `avif-to-jpg`
- [ ] **Image Converter · BMP to PNG** — `bmp-to-png`
- [ ] **Image Converter · GIF to PNG** — `gif-to-png`
- [ ] **Image Converter · Image to ICO** — `image-to-ico`
- [ ] **Image Filters · Filters** — `image-filters`
- [ ] **Image Filters · Effects** — `image-effects`
- [ ] **Image Filters · Grayscale** — `grayscale-image`
- [ ] **Image Filters · Sepia** — `sepia-filter`
- [ ] **Image Filters · Invert** — `invert-image`
- [ ] **Image Filters · Blur** — `blur-image`
- [ ] **Image Filters · Sharpen** — `sharpen-image`
- [ ] **Image Filters · Emboss** — `emboss-image`
- [ ] **Image Filters · Edge detection** — `edge-detection`
- [ ] **Image Filters · Posterize** — `posterize-image`
- [ ] **Image Filters · Solarize** — `solarize-image`
- [ ] **Image Filters · Threshold** — `threshold-image`
- [ ] **Image Filters · Pixelate** — `image-pixelate`
- [ ] **Image Filters · Hue shift** — `hue-shift`
- [ ] **Image Filters · Gamma** — `gamma-correction`
- [ ] **Image Filters · Colorize** — `colorize-image`
- [ ] **Image Filters · Duotone** — `duotone-generator`
- [ ] **Image Filters · Halftone** — `halftone-generator`
- [ ] **Image Filters · Film grain** — `film-grain`
- [ ] **Image Filters · Vignette** — `vignette-effect`
- [ ] **Image Filters · Photo to sketch** — `photo-to-sketch`
- [ ] **Image Filters · Colour blindness simulator** — `image-color-blindness`
- [ ] **GIF Maker · Images to GIF** — `gif-maker`
- [ ] **GIF Maker · Animation to frames** — `gif-frames`
- [ ] **Mockups and Frames · Browser window** — `browser-mockup`
- [ ] **Mockups and Frames · macOS window** — `macos-window-frame`
- [ ] **Mockups and Frames · Windows window** — `windows-window-frame`
- [ ] **Mockups and Frames · Phone** — `phone-mockup`
- [ ] **Mockups and Frames · Laptop** — `laptop-mockup`
- [ ] **Resize and Rotate · Resize** — `image-resize`
- [ ] **Resize and Rotate · Circle crop** — `circle-crop`
- [ ] **Resize and Rotate · Rounded corners** — `rounded-corners`
- [ ] **Resize and Rotate · Rotate** — `image-rotate`
- [ ] **Resize and Rotate · Flip** — `image-flip`
- [ ] **Resize and Rotate · Free transform** — `image-transform`
- [ ] **Resize and Rotate · Border** — `image-border`
- [ ] **Resize and Rotate · Dimensions** — `image-dimensions`
- [ ] **Resize and Rotate · Metadata** — `image-metadata`
- [ ] **Resize and Rotate · Viewer** — `image-viewer`

### Audio & Video

- [ ] **Audio Analyser · Inspector** — `audio-inspector`
- [ ] **Audio Analyser · Waveform image** — `audio-waveform`
- [ ] **Audio Analyser · Spectrogram image** — `audio-spectrogram`
- [ ] **Audio Editor · Volume** — `audio-volume`
- [ ] **Audio Editor · Normalise** — `normalize-audio`
- [ ] **Audio Editor · Reverse** — `reverse-audio`
- [ ] **Audio Editor · Stereo to mono** — `stereo-to-mono`
- [ ] **Audio Editor · Speed (tape style)** — `audio-speed`
- [ ] **Audio Editor · Convert format** — `audio-converter`
- [ ] **Subtitles · SRT / VTT converter** — `subtitle-converter`
- [ ] **Subtitles · Shift / resync** — `subtitle-shift`
- [ ] **Subtitles · Burn subtitles into video** — `burn-subtitles`
- [ ] **Subtitles · Add a subtitle track** — `mux-subtitles`
- [ ] **Video Tools · Convert format** — `video-converter`
- [ ] **Video Tools · Compress** — `video-compress`
- [ ] **Video Tools · Resize** — `video-resize`
- [ ] **Video Tools · Rotate / flip** — `video-rotate`
- [ ] **Video Tools · Speed** — `video-speed`
- [ ] **Video Tools · Remove sound** — `mute-video`
- [ ] **Video Tools · Extract audio** — `extract-audio`
- [ ] **Video Tools · Video to GIF** — `video-to-gif`

### Sheets & Office

- [ ] **Excel Convert · Excel to CSV** — `xlsx-to-csv`
- [ ] **Excel Convert · Excel to TSV** — `xlsx-to-tsv`
- [ ] **Excel Convert · Excel to JSON** — `xlsx-to-json`
- [ ] **Excel Convert · Excel to HTML table** — `xlsx-to-html`
- [ ] **Excel Convert · Excel to Markdown table** — `xlsx-to-markdown`
- [ ] **Excel Convert · Excel to SQL** — `xlsx-to-sql`
- [ ] **Excel Convert · Excel to XML** — `xlsx-to-xml`
- [ ] **Excel Convert · Excel to PDF** — `xlsx-to-pdf`
- [ ] **Excel Convert · CSV or TSV to Excel** — `csv-to-xlsx`
- [ ] **Excel Convert · JSON to Excel** — `json-to-xlsx`
- [ ] **Excel Convert · HTML table to Excel** — `html-table-to-xlsx`
- [ ] **Excel Convert · Markdown table to Excel** — `markdown-table-to-xlsx`
- [ ] **Excel Tools · Merge workbooks** — `xlsx-merge`
- [ ] **Excel Tools · Split a sheet** — `xlsx-split`
- [ ] **Excel Tools · Combine sheets into one** — `xlsx-combine-sheets`
- [ ] **Excel Tools · Compare two workbooks** — `xlsx-compare`
- [ ] **Excel Tools · Remove duplicate rows** — `xlsx-remove-duplicates`
- [ ] **Excel Tools · Clean data** — `xlsx-clean`
- [ ] **Excel Tools · Unpivot (wide to long)** — `xlsx-unpivot`
- [ ] **Excel Tools · Pivot (summarise)** — `xlsx-pivot`
- [ ] **Excel Tools · Transpose** — `xlsx-transpose`
- [ ] **Excel Tools · Find and replace across sheets** — `xlsx-find-replace`
- [ ] **Excel Tools · List formulas, names, links and hidden parts** — `xlsx-audit`
- [ ] **Excel Tools · Convert formulas to values** — `xlsx-formulas-to-values`
- [ ] **Excel Tools · Remove sheet protection** — `xlsx-unprotect`
- [ ] **Excel Tools · Workbook properties and metadata removal** — `xlsx-properties`
- [ ] **Office File Inspector** — `office-file-inspector`
- [ ] **PowerPoint Convert · PowerPoint to images** — `pptx-to-images`
- [ ] **PowerPoint Convert · PowerPoint to PDF (best available)** — `pptx-to-pdf-office`
- [ ] **PowerPoint Convert · PowerPoint to text outline** — `pptx-to-text`
- [ ] **PowerPoint Convert · PowerPoint to Markdown** — `pptx-to-markdown`
- [ ] **PowerPoint Convert · Speaker notes to document** — `pptx-to-notes`
- [ ] **PowerPoint Convert · Images to PowerPoint** — `images-to-pptx`
- [ ] **PowerPoint Convert · PDF to PowerPoint** — `pdf-to-pptx`
- [ ] **PowerPoint Convert · Markdown to PowerPoint** — `markdown-to-pptx`
- [ ] **PowerPoint Tools · Merge presentations** — `pptx-merge`
- [ ] **PowerPoint Tools · Split a presentation** — `pptx-split`
- [ ] **PowerPoint Tools · Extract images and media** — `pptx-extract-media`
- [ ] **PowerPoint Tools · Extract text** — `pptx-extract-text`
- [ ] **PowerPoint Tools · Find and replace** — `pptx-find-replace`
- [ ] **PowerPoint Tools · Slide numbers, footer and date** — `pptx-slide-numbers`
- [ ] **PowerPoint Tools · Watermark or logo** — `pptx-watermark`
- [ ] **PowerPoint Tools · Change slide size** — `pptx-resize`
- [ ] **PowerPoint Tools · Remove speaker notes** — `pptx-remove-notes`
- [ ] **PowerPoint Tools · Remove metadata** — `pptx-remove-metadata`
- [ ] **PowerPoint Tools · Compress pictures** — `pptx-compress-images`
- [ ] **Word Convert · Word to PDF** — `word-to-pdf-office`
- [ ] **Word Convert · Word to HTML** — `docx-to-html`
- [ ] **Word Convert · Word to Markdown** — `docx-to-markdown`
- [ ] **Word Convert · Word to plain text** — `docx-to-text`
- [ ] **Word Convert · Word to images** — `docx-to-images`
- [ ] **Word Convert · Markdown to Word** — `markdown-to-docx`
- [ ] **Word Convert · HTML to Word** — `html-to-docx`
- [ ] **Word Convert · Text to Word** — `text-to-docx`
- [ ] **Word Convert · PDF to Word** — `pdf-to-docx`
- [ ] **Word Tools · Merge documents** — `docx-merge`
- [ ] **Word Tools · Split document** — `docx-split`
- [ ] **Word Tools · Find and replace** — `docx-find-replace`
- [ ] **Word Tools · Extract images** — `docx-extract-images`
- [ ] **Word Tools · List comments and tracked changes** — `docx-comments-changes`
- [ ] **Word Tools · Accept or reject all changes** — `docx-accept-changes`
- [ ] **Word Tools · Remove comments** — `docx-remove-comments`
- [ ] **Word Tools · Remove personal metadata** — `docx-remove-metadata`
- [ ] **Word Tools · Compare two documents** — `docx-compare`
- [ ] **Word Tools · Add watermark** — `docx-watermark`
- [ ] **Word Tools · Page numbers, header and footer** — `docx-header-footer`
- [ ] **Word Tools · Page size, margins and orientation** — `docx-page-setup`

### PDF

- [ ] **PDF Convert · PDF to images** — `pdf-to-images`
- [ ] **PDF Convert · PDF to PNG** — `pdf-to-png`
- [ ] **PDF Convert · PDF to JPG** — `pdf-to-jpg`
- [ ] **PDF Convert · PDF to WebP** — `pdf-to-webp`
- [ ] **PDF Convert · Images to PDF** — `images-to-pdf`
- [ ] **PDF Convert · PDF to HTML** — `pdf-to-html`
- [ ] **PDF Convert · Word to PDF** — `docx-to-pdf`
- [ ] **PDF Convert · PowerPoint to PDF** — `pptx-to-pdf`
- [ ] **PDF Form Data · List form fields** — `pdf-form-fields`
- [ ] **PDF Form Data · Export form values** — `pdf-form-export`
- [ ] **PDF Form Data · Fill form from JSON** — `pdf-form-import`
- [ ] **PDF Inspect · Properties** — `pdf-inspector`
- [ ] **PDF Inspect · Page count** — `pdf-page-counter`
- [ ] **PDF Inspect · Page sizes** — `pdf-page-dimensions`
- [ ] **PDF Inspect · Fonts** — `pdf-fonts`
- [ ] **PDF Inspect · Images** — `pdf-images`
- [ ] **PDF Inspect · Attachments** — `pdf-attachments`
- [ ] **PDF Inspect · Structure** — `pdf-structure`
- [ ] **PDF Inspect · Version** — `pdf-version`
- [ ] **PDF Inspect · Size breakdown** — `pdf-size-analyzer`
- [ ] **PDF Inspect · Word count** — `pdf-word-counter`
- [ ] **PDF Inspect · Colour spaces** — `pdf-color-space`
- [ ] **PDF Inspect · Compare** — `pdf-compare`
- [ ] **PDF Page Layout · Trim edges** — `pdf-trim-margins`
- [ ] **PDF Page Layout · Margins** — `pdf-margins`
- [ ] **PDF Page Layout · Resize pages** — `pdf-resize`
- [ ] **PDF Page Layout · Page numbers** — `pdf-page-numbers`
- [ ] **PDF Page Layout · Header and footer** — `pdf-header-footer`
- [ ] **PDF Page Layout · Date stamp** — `pdf-add-date`
- [ ] **PDF Page Layout · Bates numbering** — `pdf-bates`
- [ ] **PDF Page Layout · Watermark** — `pdf-watermark`
- [ ] **PDF Page Layout · Flatten** — `pdf-flatten`
- [ ] **PDF Organise · Merge** — `pdf-merge`
- [ ] **PDF Organise · Split** — `pdf-split`
- [ ] **PDF Organise · Extract pages** — `pdf-extract`
- [ ] **PDF Organise · Delete pages** — `pdf-delete-pages`
- [ ] **PDF Organise · Reorder** — `pdf-reorder`
- [ ] **PDF Organise · Reverse** — `pdf-reverse`
- [ ] **PDF Organise · Rotate** — `pdf-rotate`
- [ ] **PDF Organise · Duplicate pages** — `pdf-duplicate`
- [ ] **PDF Organise · Odd or even pages** — `pdf-extract-odd-even`
- [ ] **PDF Organise · Interleave** — `pdf-interleave`
- [ ] **PDF Organise · Delete blank pages** — `pdf-delete-blank`
- [ ] **PDF Organise · Booklet** — `pdf-booklet`
- [ ] **PDF Organise · N-up** — `pdf-n-up`
- [ ] **PDF Security and Size · Search and redact** — `pdf-search-redact`
- [ ] **PDF Security and Size · Remove metadata** — `pdf-remove-metadata`
- [ ] **PDF Security and Size · Compress** — `pdf-compress`

### Text

- [ ] **Clean and Replace · Redact private details** — `text-redactor`
- [ ] **Clean and Replace · Find secrets and tokens** — `secret-scanner`
- [ ] **Text from Files · PDF to text** — `pdf-to-text`
- [ ] **Text from Files · Image to ASCII art** — `image-to-ascii`

### Utilities

- [ ] **QR and Barcodes · QR code** — `qr-generator`
- [ ] **QR and Barcodes · Wi-Fi QR code** — `wifi-qr`
- [ ] **QR and Barcodes · Contact QR code** — `vcard-qr`

## 3. Tools that use the backend (16)

Confirm the backend is connected first. Check the error message when it is stopped.

### Audio & Video

- [ ] **Audio Editor · Pitch (keep length)** — `audio-pitch`
- [ ] **Audio Editor · Tempo (keep pitch)** — `audio-tempo`
- [ ] **Video Tools · Images to GIF** — `gif-maker-media`
- [ ] **Video Tools · Extract frames** — `video-frames`
- [ ] **Video Tools · Thumbnails** — `video-thumbnails`
- [ ] **Video Tools · Inspector** — `video-inspector`

### Sheets & Office

- [ ] **Excel Tools · Remove file-open password** — `office-remove-open-password`

### PDF

- [ ] **PDF OCR · Make searchable** — `pdf-ocr`
- [ ] **PDF OCR · Extract text with OCR** — `pdf-ocr-text`
- [ ] **PDF Security and Size · Protect** — `pdf-protect`
- [ ] **PDF Security and Size · Unlock** — `pdf-unlock`
- [ ] **PDF Security and Size · Restrict** — `pdf-restrict`
- [ ] **PDF Security and Size · Change password** — `pdf-change-password`
- [ ] **PDF Security and Size · Sign with certificate** — `pdf-sign-certificate`
- [ ] **PDF Security and Size · Verify signatures** — `pdf-verify-signatures`
- [ ] **PDF Security and Size · Create a test certificate** — `pdf-test-certificate`

## 4. Tools that run as you type (290)

Automated tests cover these with sample input. Spot-check and look at the layout.

### Business

- [ ] **Business Calculators · Profit margin** — `profit-margin`
- [ ] **Business Calculators · Markup** — `markup-calculator`
- [ ] **Business Calculators · Break-even** — `break-even-calculator`
- [ ] **Business Calculators · Commission** — `commission-calculator`
- [ ] **Business Calculators · Revenue** — `revenue-calculator`
- [ ] **Marketing Calculators · ROAS** — `roas-calculator`
- [ ] **Marketing Calculators · CPC** — `cpc-calculator`
- [ ] **Marketing Calculators · CPM** — `cpm-calculator`
- [ ] **Marketing Calculators · CTR** — `ctr-calculator`
- [ ] **Marketing Calculators · Conversion rate** — `conversion-rate`

### Data

- [ ] **CSV Tools · JSON to CSV** — `json-to-csv`
- [ ] **Statistics · Summary statistics** — `statistics-calculator`
- [ ] **Statistics · Standard deviation** — `standard-deviation`
- [ ] **Statistics · Percentiles** — `percentile-calculator`
- [ ] **JSON Convert · JSON to types** — `json-to-typescript`
- [ ] **JSON Convert · JSON to SQL** — `json-to-sql`
- [ ] **JSON Convert · YAML and JSON** — `yaml-json`
- [ ] **JSON Convert · JSONPath and JMESPath query** — `json-path`
- [ ] **JSON Convert · JSON Schema** — `json-schema`
- [ ] **JSON Formatter · Format** — `json-formatter`
- [ ] **JSON Formatter · Minify** — `json-minifier`
- [ ] **JSON Formatter · Validate** — `json-validator`
- [ ] **JSON Formatter · Sort keys** — `json-sort-keys`
- [ ] **JSON Formatter · Escape string** — `json-escape`
- [ ] **JSON Formatter · Unescape string** — `json-unescape`
- [ ] **JSON Formatter · Flatten** — `json-flatten`
- [ ] **JSON Formatter · Unflatten** — `json-unflatten`
- [ ] **SQL · Format** — `sql-formatter`
- [ ] **SQL · Minify** — `sql-minifier`
- [ ] **SQL · IN clause** — `sql-in-clause`
- [ ] **SQL · INSERT generator** — `sql-insert-generator`
- [ ] **SQL · CSV to SQL** — `csv-to-sql`
- [ ] **YAML & XML · Format YAML** — `yaml-formatter`
- [ ] **YAML & XML · Validate YAML** — `yaml-validator`
- [ ] **YAML & XML · Format XML** — `xml-formatter`
- [ ] **YAML & XML · Validate XML** — `xml-validator`

### Design

- [ ] **Backgrounds and Textures · Pattern image** — `pattern-generator`
- [ ] **Backgrounds and Textures · Noise texture** — `noise-texture-generator`
- [ ] **Backgrounds and Textures · Wallpaper** — `background-generator`
- [ ] **Colour Palettes · Palette from a colour** — `palette-generator`
- [ ] **Colour Palettes · Colour blindness check** — `color-blindness-simulator`
- [ ] **CSS Generators · Gradient** — `gradient-generator`
- [ ] **CSS Generators · Mesh gradient** — `mesh-gradient-generator`
- [ ] **CSS Generators · Box shadow** — `css-shadow`
- [ ] **CSS Generators · Text shadow** — `text-shadow-generator`
- [ ] **CSS Generators · Border radius** — `border-radius`
- [ ] **CSS Generators · Glassmorphism** — `glassmorphism-generator`
- [ ] **CSS Generators · Neumorphism** — `neumorphism-generator`
- [ ] **CSS Generators · Neo-brutalism** — `neo-brutalism-generator`
- [ ] **CSS Generators · Button** — `css-button-generator`
- [ ] **CSS Generators · Blob shape** — `css-blob-generator`
- [ ] **CSS Generators · CSS pattern** — `css-pattern-generator`
- [ ] **CSS Generators · CSS noise** — `css-noise-generator`
- [ ] **SVG Tools · Optimise** — `svg-optimizer`
- [ ] **SVG Tools · Inspect** — `svg-inspector`
- [ ] **SVG Tools · SVG to PNG** — `svg-to-png`
- [ ] **SVG Tools · Convert** — `svg-tools`
- [ ] **Typography and Layout · Type scale** — `type-scale`
- [ ] **Typography and Layout · Fluid font size** — `responsive-font-calculator`
- [ ] **Typography and Layout · Spacing scale** — `spacing-calculator`
- [ ] **Typography and Layout · Aspect ratio** — `aspect-ratio`
- [ ] **Typography and Layout · DPI and print size** — `dpi-calculator`
- [ ] **Typography and Layout · Font pairing** — `font-pairing`
- [ ] **Typography and Layout · Text favicon** — `text-favicon`

### Developer

- [ ] **Code Case Converter · camelCase** — `camel-case`
- [ ] **Code Case Converter · PascalCase** — `pascal-case`
- [ ] **Code Case Converter · snake_case** — `snake-case`
- [ ] **Code Case Converter · kebab-case** — `kebab-case`
- [ ] **Code Case Converter · CONSTANT_CASE** — `constant-case`
- [ ] **Code Case Converter · dot.case** — `dot-case`
- [ ] **Code Case Converter · path/case** — `path-case`
- [ ] **Code Case Converter · Sentence case** — `sentence-case`
- [ ] **Code Case Converter · Title Case** — `title-case`
- [ ] **Code Case Converter · lowercase** — `lowercase`
- [ ] **Code Case Converter · UPPERCASE** — `uppercase`
- [ ] **Code Case Converter · URL slug** — `slug-generator`
- [ ] **Encode & Decode · Base64 decode** — `base64-decode`
- [ ] **Encode & Decode · Base32** — `base32-encoder`
- [ ] **Encode & Decode · Hex encode** — `hex-encoder`
- [ ] **Encode & Decode · Hex decode** — `hex-decoder`
- [ ] **Encode & Decode · URL encode** — `url-encoder`
- [ ] **Encode & Decode · URL decode** — `url-decoder`
- [ ] **Encode & Decode · HTML entities encode** — `html-entities`
- [ ] **Encode & Decode · HTML entities decode** — `html-decode`
- [ ] **Encode & Decode · ROT13 and Caesar** — `rot13`
- [ ] **Encode & Decode · Morse code** — `morse-code`
- [ ] **Number Bases & Characters · Number base converter** — `number-base-converter`
- [ ] **Number Bases & Characters · Text and binary** — `binary-converter`
- [ ] **Number Bases & Characters · Text and octal** — `octal-converter`
- [ ] **Number Bases & Characters · Text and ASCII codes** — `ascii-converter`
- [ ] **Number Bases & Characters · ASCII table** — `ascii-table`
- [ ] **Number Bases & Characters · Unicode escapes** — `unicode-converter`
- [ ] **Number Bases & Characters · Code points** — `code-point-converter`
- [ ] **Number Bases & Characters · Unicode inspector** — `unicode-inspector`
- [ ] **Number Bases & Characters · Whitespace visualizer** — `whitespace-visualizer`
- [ ] **Timestamps · Timestamp converter** — `timestamp-converter`
- [ ] **Timestamps · Date to Unix time** — `unix-timestamp`
- [ ] **URL Tools · Parse URL** — `url-parser`
- [ ] **URL Tools · Parse query string** — `query-string-parser`
- [ ] **URL Tools · Build query string** — `query-string-builder`
- [ ] **URL Tools · Remove tracking** — `url-cleaner`
- [ ] **URL Tools · UTM builder** — `utm-builder`
- [ ] **URL Tools · Remove UTM parameters** — `utm-cleaner`
- [ ] **HTML, CSS & JavaScript · Format HTML** — `html-formatter`
- [ ] **HTML, CSS & JavaScript · Format CSS** — `css-formatter`
- [ ] **HTML, CSS & JavaScript · Format JavaScript** — `javascript-formatter`
- [ ] **HTML, CSS & JavaScript · Format TypeScript** — `typescript-formatter`
- [ ] **HTML, CSS & JavaScript · Minify HTML** — `html-minifier`
- [ ] **HTML, CSS & JavaScript · Minify CSS** — `css-minifier`
- [ ] **HTML, CSS & JavaScript · Minify JavaScript** — `javascript-minifier`
- [ ] **Browser Tools · This browser** — `browser-info`
- [ ] **Browser Tools · User-Agent parser** — `user-agent`
- [ ] **Colour Tools · Convert and shades** — `color-tools`
- [ ] **Colour Tools · Contrast checker** — `contrast-checker`
- [ ] **CSS Units and Layout · px, rem and em** — `px-to-rem`
- [ ] **CSS Units and Layout · Fluid clamp()** — `clamp-generator`
- [ ] **CSS Units and Layout · Viewport units** — `viewport-calculator`
- [ ] **CSS Units and Layout · Grid** — `grid-calculator`
- [ ] **CSS Units and Layout · Golden ratio** — `golden-ratio`
- [ ] **ID and String Generators · UUID and ULID** — `uuid-generator`
- [ ] **ID and String Generators · Nano ID** — `nanoid-generator`
- [ ] **ID and String Generators · Random string** — `random-string`
- [ ] **Git Helpers · Branch name** — `git-branch-name`
- [ ] **Git Helpers · Commit message** — `conventional-commit`
- [ ] **Git Helpers · .gitignore** — `gitignore-generator`
- [ ] **Git Helpers · GitHub address** — `github-url-parser`
- [ ] **Image Generators · Placeholder image** — `placeholder-image`
- [ ] **Image Generators · Code screenshot** — `code-to-image`
- [ ] **Mock Data · Ready-made sets** — `mock-data-generator`
- [ ] **Mock Data · JSON from a template** — `mock-json`
- [ ] **Mock Data · CSV from columns** — `mock-csv`
- [ ] **Network Calculators · Subnet** — `subnet-calculator`
- [ ] **Network Calculators · Split CIDR** — `cidr-splitter`
- [ ] **Network Calculators · Range to CIDR** — `ip-range-to-cidr`
- [ ] **Network Calculators · IP formats** — `ip-converter`
- [ ] **Network Calculators · IPv6** — `ipv6-calculator`
- [ ] **Network Calculators · chmod** — `chmod-calculator`
- [ ] **Developer Reference · HTTP status codes** — `http-status`
- [ ] **Developer Reference · HTTP headers** — `http-headers-reference`
- [ ] **Developer Reference · MIME types** — `mime-lookup`
- [ ] **Developer Reference · Git commands** — `git-commands`
- [ ] **HTTP Request Code · Convert curl** — `curl-converter`
- [ ] **HTTP Request Code · curl** — `curl-generator`
- [ ] **HTTP Request Code · fetch** — `fetch-generator`
- [ ] **HTTP Request Code · axios** — `axios-generator`
- [ ] **HTTP Request Code · HTTPie** — `httpie-generator`
- [ ] **Semantic Versions · Parse** — `semver-parser`
- [ ] **Semantic Versions · Compare and ranges** — `semver-calculator`

### Security

- [ ] **Hash Generator · Text hash** — `hash-generator`
- [ ] **JWT · Decode** — `jwt-decoder`
- [ ] **JWT · Sign** — `jwt-generator`
- [ ] **Key and Secret Generators · Key pair** — `key-pair-generator`
- [ ] **Key and Secret Generators · RSA key** — `rsa-key-generator`
- [ ] **Key and Secret Generators · SSH key** — `ssh-key-generator`
- [ ] **Key and Secret Generators · Secret** — `secret-generator`
- [ ] **Password and Key Generators · Password** — `password-generator`
- [ ] **Password and Key Generators · Passphrase** — `passphrase-generator`
- [ ] **Password and Key Generators · PIN** — `pin-generator`
- [ ] **Password and Key Generators · Random hex** — `random-hex`
- [ ] **Password and Key Generators · Random Base64** — `random-base64`
- [ ] **ID and Card Checker · Check card numbers** — `card-number-checker`
- [ ] **ID and Card Checker · Check national ID numbers** — `national-id-checker`
- [ ] **JWT Inspector** — `jwt-inspect`

### Audio & Video

- [ ] **Sound Generators · Binaural beats** — `binaural-beats`
- [ ] **Sound Generators · DTMF dial tones** — `dtmf-generator`
- [ ] **Sound Generators · Frequency sweep** — `frequency-sweep`

### Sheets & Office

- [ ] **PowerPoint Convert · Outline to PowerPoint** — `outline-to-pptx`

### Social

- [ ] **Social Text · Character limits** — `social-character-counter`
- [ ] **Social Text · Caption formatter** — `caption-formatter`
- [ ] **Social Text · Line break keeper** — `line-break-formatter`
- [ ] **Social Text · Hashtag formatter** — `hashtag-formatter`
- [ ] **Social Text · Thread splitter** — `thread-splitter`

### Text

- [ ] **Case Converter** — `case-converter`
- [ ] **Clean and Replace · Clean text** — `text-cleaner`
- [ ] **Clean and Replace · Find and replace** — `find-replace`
- [ ] **Clean and Replace · Smart quotes** — `smart-quotes`
- [ ] **Clean and Replace · Strip HTML tags** — `strip-html-tags`
- [ ] **Encrypt Text · Encrypt** — `encrypt-text`
- [ ] **Encrypt Text · Decrypt** — `decrypt-text`
- [ ] **Extract from Text · Email addresses** — `extract-emails`
- [ ] **Extract from Text · Links** — `extract-urls`
- [ ] **Extract from Text · Phone numbers** — `extract-phone-numbers`
- [ ] **Extract from Text · Numbers** — `extract-numbers`
- [ ] **Extract from Text · Hashtags** — `extract-hashtags`
- [ ] **Extract from Text · Mentions** — `extract-mentions`
- [ ] **Extract from Text · Markdown links** — `markdown-link-extractor`
- [ ] **Fancy Text · All styles** — `fancy-text-generator`
- [ ] **Fancy Text · Bold** — `bold-text-generator`
- [ ] **Fancy Text · Italic** — `italic-text-generator`
- [ ] **Fancy Text · Cursive** — `cursive-text-generator`
- [ ] **Fancy Text · Bubble** — `bubble-text`
- [ ] **Fancy Text · Small caps** — `small-caps-text`
- [ ] **Fancy Text · Strikethrough** — `strikethrough-text`
- [ ] **Fancy Text · Upside down** — `upside-down-text`
- [ ] **Fancy Text · Back to plain text** — `fancy-to-plain-text`
- [ ] **Line Tools · Sort lines** — `sort-lines`
- [ ] **Line Tools · Reverse lines** — `reverse-lines`
- [ ] **Line Tools · Shuffle lines** — `shuffle-lines`
- [ ] **Line Tools · Remove duplicate lines** — `remove-duplicate-lines`
- [ ] **Line Tools · Remove empty lines** — `remove-empty-lines`
- [ ] **Line Tools · Add line numbers** — `line-numbers`
- [ ] **Line Tools · Trim white space** — `trim-whitespace`
- [ ] **Line Tools · Remove extra spaces** — `remove-extra-spaces`
- [ ] **Lorem Ipsum** — `lorem-ipsum`
- [ ] **Markdown Tools · Markdown to HTML** — `markdown-to-html`
- [ ] **Markdown Tools · HTML to Markdown** — `html-to-markdown`
- [ ] **Markdown Tools · Format Markdown** — `markdown-formatter`
- [ ] **Markdown Tools · Table of contents** — `markdown-toc`
- [ ] **Markdown Tools · Markdown to PDF** — `markdown-to-pdf`
- [ ] **Markdown Tools · Text to PDF** — `text-to-pdf`
- [ ] **Text Statistics · Word count** — `word-counter`
- [ ] **Text Statistics · Character count** — `character-counter`
- [ ] **Text Statistics · Line count** — `line-counter`
- [ ] **Text Statistics · Sentence count** — `sentence-counter`
- [ ] **Text Statistics · Paragraph count** — `paragraph-counter`
- [ ] **Text Statistics · Reading time** — `reading-time`
- [ ] **Text Statistics · Full analysis** — `text-analyzer`
- [ ] **Text Statistics · Duplicate words** — `duplicate-word-finder`
- [ ] **Text Statistics · Repeated phrases** — `repeated-phrase-finder`

### Utilities

- [ ] **QR and Barcodes · Barcode** — `barcode-generator`
- [ ] **QR and Barcodes · 2D barcode** — `barcode-2d`
- [ ] **QR and Barcodes · GS1 barcode** — `gs1-barcode`
- [ ] **QR and Barcodes · Postal barcode** — `postal-barcode`
- [ ] **QR and Barcodes · EAN barcode** — `ean-barcode`
- [ ] **QR and Barcodes · UPC barcode** — `upc-barcode`
- [ ] **Currency Converter** — `currency-converter`
- [ ] **Dates and Time · Date difference** — `date-difference`
- [ ] **Dates and Time · Add or subtract days** — `add-days`
- [ ] **Dates and Time · Working days** — `working-days`
- [ ] **Dates and Time · Week number** — `week-number`
- [ ] **Dates and Time · Age** — `age-calculator`
- [ ] **Dates and Time · Duration sum** — `duration-calculator`
- [ ] **Dates and Time · Time arithmetic** — `time-calculator`
- [ ] **Dates and Time · Relative time** — `relative-time`
- [ ] **Dates and Time · ISO 8601 and formats** — `iso-8601-formatter`
- [ ] **Dates and Time · Time zones** — `timezone-converter`
- [ ] **Loans and Interest · Loan** — `loan-calculator`
- [ ] **Loans and Interest · EMI** — `emi-calculator`
- [ ] **Loans and Interest · Mortgage** — `mortgage-calculator`
- [ ] **Loans and Interest · Simple interest** — `simple-interest`
- [ ] **Loans and Interest · Compound interest** — `compound-interest`
- [ ] **Loans and Interest · SIP** — `sip-calculator`
- [ ] **Loans and Interest · CAGR** — `cagr-calculator`
- [ ] **Loans and Interest · ROI** — `roi-calculator`
- [ ] **Loans and Interest · Rule of 72** — `rule-of-72`
- [ ] **Loans and Interest · Inflation** — `inflation-calculator`
- [ ] **Loans and Interest · Savings goal** — `savings-goal`
- [ ] **Body and Fitness · Pace** — `pace-calculator`
- [ ] **Body and Fitness · BMI** — `bmi-calculator`
- [ ] **Body and Fitness · Calories** — `calorie-calculator`
- [ ] **Maths · GCD and LCM** — `gcd-lcm`
- [ ] **Maths · Prime check** — `prime-checker`
- [ ] **Maths · Factorial** — `factorial-calculator`
- [ ] **Maths · Powers and roots** — `exponent-calculator`
- [ ] **Maths · Logarithm** — `logarithm-calculator`
- [ ] **Maths · Modulo** — `modulo-calculator`
- [ ] **Maths · Quadratic equation** — `quadratic-solver`
- [ ] **Maths · Fractions** — `fraction-calculator`
- [ ] **Maths · Roman numerals** — `roman-numerals`
- [ ] **Maths · Number to words** — `number-to-words`
- [ ] **Maths · Amount in words** — `amount-in-words`
- [ ] **Everyday Money · Tip** — `tip-calculator`
- [ ] **Everyday Money · Split bill** — `split-bill`
- [ ] **Everyday Money · Discount** — `discount-calculator`
- [ ] **Everyday Money · VAT / sales tax** — `vat-calculator`
- [ ] **Everyday Money · Unit price** — `unit-price`
- [ ] **Everyday Money · Salary** — `salary-calculator`
- [ ] **Everyday Money · Freelance rate** — `freelance-rate-calculator`
- [ ] **Everyday Money · Fuel cost** — `fuel-cost-calculator`
- [ ] **Everyday Money · Electricity cost** — `electricity-cost-calculator`
- [ ] **Percentages and Ratios · Percentage** — `percentage-calculator`
- [ ] **Percentages and Ratios · Percentage change** — `percentage-change`
- [ ] **Percentages and Ratios · Ratio** — `ratio-calculator`
- [ ] **Percentages and Ratios · Proportion** — `proportion-calculator`
- [ ] **Percentages and Ratios · Average** — `average-calculator`
- [ ] **Percentages and Ratios · Weighted average** — `weighted-average`
- [ ] **Percentages and Ratios · Screen resolution** — `resolution-calculator`
- [ ] **Random · Number** — `random-number`
- [ ] **Random · Pick from a list** — `random-picker`
- [ ] **Random · Name** — `random-name`
- [ ] **Random · Colour** — `random-color`
- [ ] **Random · Dice** — `dice-roller`
- [ ] **Unit Converter · Any unit** — `unit-converter`
- [ ] **Unit Converter · Length** — `length-converter`
- [ ] **Unit Converter · Weight** — `weight-converter`
- [ ] **Unit Converter · Area** — `area-converter`
- [ ] **Unit Converter · Volume** — `volume-converter`
- [ ] **Unit Converter · Temperature** — `temperature-converter`
- [ ] **Unit Converter · Speed** — `speed-converter`
- [ ] **Unit Converter · Data size** — `bytes-converter`
