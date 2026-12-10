# Manual test checklist

Generated from the tool registry by `npm run checklist` in `studio/`. 188 screens.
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
- [ ] **Certificate Generator** — `2 entry points`
- [ ] **Excel Viewer** — `4 entry points`
- [ ] **Mail Merge** — `3 entry points`
- [ ] **Office to PDF (batch)** — `4 entry points`
- [ ] **PDF to Excel** — `4 entry points`
- [ ] **Slide Organiser** — `4 entry points`
- [ ] **PowerPoint Viewer** — `4 entry points`
- [ ] **Résumé and CV Builder** — `3 entry points`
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
- [ ] **JSON Path · Find** — `json-path-find`
- [ ] **JSON Path · Extract** — `json-path-extract`
- [ ] **Data Generator · Fields or JSON Schema** — `generate-data`
- [ ] **Data Compare** — `whole screen`
- [ ] **Code Compare** — `whole screen`

### Design

- [ ] **Colour Picker · Pick and convert** — `pick-colour`

### Developer

- [ ] **Cheatsheets** — `53 entry points`
- [ ] **Diff** — `7 entry points`
- [ ] **Regex** — `6 entry points`
- [ ] **Cron Helper** — `2 entry points`
- [ ] **Keyboard Tester** — `2 entry points`
- [ ] **HTML, CSS, JS, TypeScript and React Playground** — `5 entry points`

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
- [ ] **Connections** — `2 entry points`

### Text

- [ ] **Markdown Editor** — `3 entry points`
- [ ] **LaTeX Editor** — `2 entry points`
- [ ] **Mermaid Diagram** — `5 entry points`

### Utilities

- [ ] **Repayment Calculator** — `whole screen`
- [ ] **Scientific Calculator** — `3 entry points`
- [ ] **Clocks and Timers** — `7 entry points`
- [ ] **QR Scanner** — `3 entry points`

### Files

- [ ] **File Encryption** — `3 entry points`
- [ ] **Folder Analyzer** — `3 entry points`
- [ ] **File Inspector · Compare two files** — `file-compare`
- [ ] **Archives (ZIP, 7z, RAR, TAR)** — `7 entry points`

### Images

- [ ] **Batch Images** — `6 entry points`
- [ ] **Image Compare** — `2 entry points`
- [ ] **Image Compressor** — `3 entry points`
- [ ] **Crop, Redact, Text and Watermark** — `6 entry points`
- [ ] **Passport Photo Maker** — `3 entry points`
- [ ] **Photo Editor** — `2 entry points`
- [ ] **Pixel Art Maker** — `2 entry points`
- [ ] **Remove Background** — `2 entry points`
- [ ] **Screenshot Studio** — `2 entry points`

### Audio & Video

- [ ] **Audio Cutter** — `5 entry points`
- [ ] **Audio Tag Editor** — `3 entry points`
- [ ] **Auto Captions** — `4 entry points`
- [ ] **Auto Clips** — `3 entry points`
- [ ] **Recorders** — `4 entry points`
- [ ] **Sound Generators · Tone and noise** — `tone-and-noise`
- [ ] **Video Trim & Crop** — `4 entry points`

### My Tools

- [ ] **Tool Builder** — `whole screen`

### PDF

- [ ] **Document Scanner** — `3 entry points`
- [ ] **Fill PDF Form** — `3 entry points`
- [ ] **OCR Languages** — `2 entry points`
- [ ] **PDF Studio** — `14 entry points`

### Social

- [ ] **Social Images** — `16 entry points`

### Workflows

- [ ] **Workflows** — `2 entry points`

## 2. Tools that take a file (218)

Give each a real file of its kind. Check the result opens correctly elsewhere.

### Business

- [ ] **AR & AP Ageing** — `ageing-report`
- [ ] **Contact List Cleaner · Clean a contact list** — `contact-list-cleaner`
- [ ] **Contact List Cleaner · Hash a column (SHA-256)** — `hash-column-sha256`
- [ ] **ID Validator · Mask card, account and ID numbers** — `mask-account-numbers`
- [ ] **Survey Scores (NPS, CSAT, CES) · Net Promoter Score (NPS)** — `nps-calculator`
- [ ] **Survey Scores (NPS, CSAT, CES) · Customer satisfaction (CSAT)** — `csat-calculator`
- [ ] **Survey Scores (NPS, CSAT, CES) · Customer Effort Score (CES)** — `ces-calculator`

### Data

- [ ] **Anonymise Columns** — `anonymise-columns`
- [ ] **CSV Tools · Format** — `csv-formatter`
- [ ] **CSV Tools · Validate** — `csv-validator`
- [ ] **CSV Tools · Clean** — `csv-cleaner`
- [ ] **CSV Tools · Change separator** — `csv-delimiter-converter`
- [ ] **CSV Tools · CSV to JSON** — `csv-to-json`
- [ ] **CSV Tools · Duplicates** — `csv-duplicates`
- [ ] **CSV Tools · Missing values** — `csv-missing`
- [ ] **CSV Tools · Sort and filter** — `csv-sort-filter`
- [ ] **CSV Tools · Merge columns** — `csv-merge-columns`
- [ ] **CSV Tools · Split a column** — `csv-split-column`
- [ ] **CSV Tools · Analyse columns** — `csv-analyzer`
- [ ] **CSV Tools · Join two files** — `csv-join`
- [ ] **Reconcile & Match · Bank reconciliation** — `bank-reconciliation`
- [ ] **Reconcile & Match · Vendor or customer statement** — `vendor-statement-reconciliation`
- [ ] **Reconcile & Match · GSTR-2B vs purchase register (India)** — `gstr-2b-reconciliation`
- [ ] **Reconcile & Match · Stock count vs system** — `stock-count-reconciliation`
- [ ] **Reconcile & Match · Marketplace settlement vs orders** — `marketplace-settlement-reconciliation`
- [ ] **Reconcile & Match · Reconcile two tables** — `reconcile-tables`
- [ ] **Reconcile & Match · Fuzzy match two lists** — `fuzzy-match`
- [ ] **Reconcile & Match · Fuzzy dedupe and cluster** — `fuzzy-dedupe`

### Design

- [ ] **Colour Palettes · Palette from an image** — `image-palette`
- [ ] **Colour Palettes · Dominant colours** — `color-extractor`
- [ ] **Typography and Layout · Font inspector** — `font-inspector`

### Developer

- [ ] **Encode & Decode · Base64 encode** — `base64`
- [ ] **Encode & Decode · Image to Base64** — `image-to-base64`
- [ ] **Number Bases & Characters · Hex viewer** — `hex-viewer`
- [ ] **Image Generators · Favicon** — `favicon-generator`
- [ ] **Image Generators · App icon set** — `app-icon-generator`
- [ ] **Image Generators · Link preview image** — `og-image-maker`
- [ ] **Image Generators · Sprite sheet** — `sprite-sheet-generator`

### API

- [ ] **HAR Viewer · HAR viewer** — `har-viewer`
- [ ] **HAR Viewer · HAR sanitiser** — `har-sanitizer`

### Security

- [ ] **Hash Generator · File checksum** — `file-hash`
- [ ] **Email Tools · .eml and .msg viewer** — `eml-viewer`
- [ ] **Email Tools · DMARC report reader** — `dmarc-report-reader`
- [ ] **Photo Metadata · View and edit metadata** — `exif-viewer`
- [ ] **Photo Metadata · Remove metadata** — `exif-remover`

### Files

- [ ] **Batch Tools · Batch rename** — `batch-rename`
- [ ] **Batch Tools · Contact sheet** — `contact-sheet`
- [ ] **Batch Tools · Batch images** — `batch-images`
- [ ] **File Inspector · Inspect file** — `file-inspector`
- [ ] **File Inspector · Detect type** — `file-type-detector`
- [ ] **File Inspector · Find duplicates** — `duplicate-files`

### Images

- [ ] **Image Caption** — `add-caption`
- [ ] **Colour Key and Signature · Remove white background** — `remove-white-background`
- [ ] **Colour Key and Signature · Green screen** — `green-screen-remover`
- [ ] **Colour Key and Signature · Signature extractor** — `signature-extractor`
- [ ] **Combine and Split · Combine** — `image-combine`
- [ ] **Combine and Split · Stitch horizontally** — `screenshot-stitch-horizontal`
- [ ] **Combine and Split · Stitch vertically** — `screenshot-stitch-vertical`
- [ ] **Combine and Split · Split into grid** — `image-split`
- [ ] **Image Converter** — `image-convert`
- [ ] **Image Filters · Filters** — `image-filters`
- [ ] **Image Filters · Effects** — `image-effects`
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
- [ ] **Social Video · Check for a platform** — `platform-check`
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

### DevOps

- [ ] **Packet Capture Viewer** — `pcap-viewer`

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
- [ ] **PowerPoint Convert · PowerPoint to PDF** — `pptx-to-pdf-office`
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
- [ ] **PDF Convert · Images to PDF** — `images-to-pdf`
- [ ] **PDF Convert · PDF to HTML** — `pdf-to-html`
- [ ] **PDF Convert · HTML to PDF** — `html-to-pdf`
- [ ] **PDF Convert · PDF to text** — `pdf-to-text`
- [ ] **PDF Form Data · List form fields** — `pdf-form-fields`
- [ ] **PDF Form Data · Export form values** — `pdf-form-export`
- [ ] **PDF Form Data · Fill form from JSON** — `pdf-form-import`
- [ ] **PDF Inspect · Properties** — `pdf-inspector`
- [ ] **PDF Inspect · Fonts** — `pdf-fonts`
- [ ] **PDF Inspect · Images** — `pdf-images`
- [ ] **PDF Inspect · Attachments** — `pdf-attachments`
- [ ] **PDF Inspect · Structure** — `pdf-structure`
- [ ] **PDF Inspect · Size breakdown** — `pdf-size-analyzer`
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
- [ ] **PDF Organise · Split by text** — `pdf-split-text`
- [ ] **PDF Organise · Split by size** — `pdf-split-size`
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
- [ ] **PDF Security and Size · Compress to a size** — `pdf-compress-target`

### Text

- [ ] **Clean and Replace · Redact private details** — `text-redactor`
- [ ] **Clean and Replace · Find secrets and tokens** — `secret-scanner`

### Utilities

- [ ] **QR and Barcodes · QR code** — `qr-generator`
- [ ] **QR and Barcodes · Wi-Fi QR code** — `wifi-qr`
- [ ] **QR and Barcodes · Contact QR code** — `vcard-qr`
- [ ] **QR and Barcodes · Label sheet from a list** — `barcode-labels`

## 3. Tools that use the backend (26)

Confirm the backend is connected first. Check the error message when it is stopped.

### Audio & Video

- [ ] **Audio Editor · Pitch (keep length)** — `audio-pitch`
- [ ] **Audio Editor · Tempo (keep pitch)** — `audio-tempo`
- [ ] **Social Video · Watermark** — `video-watermark`
- [ ] **Social Video · Join videos** — `video-join`
- [ ] **Social Video · Reframe** — `video-reframe`
- [ ] **Social Video · Fix for a platform** — `platform-fix`
- [ ] **Video Tools · Extract frames** — `video-frames`
- [ ] **Video Tools · Thumbnails** — `video-thumbnails`
- [ ] **Video Tools · Inspector** — `video-inspector`

### DevOps

- [ ] **Network Diagnostics · Ping** — `ping-host`
- [ ] **Network Diagnostics · Traceroute** — `traceroute-host`
- [ ] **Network Diagnostics · DNS lookup** — `dns-lookup`
- [ ] **Network Diagnostics · TCP port check** — `tcp-port-check`
- [ ] **Network Diagnostics · TLS certificate check** — `tls-certificate-check`
- [ ] **Network Diagnostics · Network interfaces** — `network-interfaces`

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
- [ ] **PDF Security and Size · Protect each file from a list** — `pdf-protect-bulk`

## 4. Tools that run as you type (323)

Automated tests cover these with sample input. Spot-check and look at the layout.

### Business

- [ ] **Business Calculators · Margin and markup** — `profit-margin`
- [ ] **Business Calculators · Break-even** — `break-even-calculator`
- [ ] **Business Calculators · Commission** — `commission-calculator`
- [ ] **Business Calculators · Revenue** — `revenue-calculator`
- [ ] **Visiting Cards and Menus · Visiting card** — `visiting-card`
- [ ] **Visiting Cards and Menus · Menu card or price list** — `menu-card`
- [ ] **Contact List Cleaner · Phone numbers to E.164** — `phone-to-e164`
- [ ] **Contact List Cleaner · Email list checker** — `email-list-checker`
- [ ] **Contact List Cleaner · Split full names** — `name-splitter`
- [ ] **Depreciation · Depreciation schedule** — `depreciation-schedule`
- [ ] **Depreciation · MACRS depreciation (US)** — `macrs-depreciation`
- [ ] **Depreciation · Depreciation for India (IT Act and Companies Act)** — `india-depreciation`
- [ ] **Email Signature Generator** — `email-signature-generator`
- [ ] **ID Validator · Check card numbers** — `card-number-checker`
- [ ] **ID Validator · Check national ID numbers** — `national-id-checker`
- [ ] **ID Validator · IBAN** — `iban-validator`
- [ ] **ID Validator · BIC / SWIFT code** — `bic-validator`
- [ ] **ID Validator · EU VAT number** — `eu-vat-number`
- [ ] **ID Validator · UK sort code** — `uk-sort-code`
- [ ] **ID Validator · US routing number (ABA)** — `aba-routing`
- [ ] **ID Validator · Canadian transit number** — `canada-transit`
- [ ] **ID Validator · Australian BSB** — `au-bsb`
- [ ] **ID Validator · Australian ABN** — `abn-validator`
- [ ] **ID Validator · GSTIN (India)** — `gstin-validator`
- [ ] **ID Validator · PAN (India)** — `pan-validator`
- [ ] **ID Validator · IFSC (India)** — `ifsc-validator`
- [ ] **ID Validator · HSN / SAC code lookup** — `hsn-sac-lookup`
- [ ] **Inventory and Shipping Calculators · Reorder point** — `reorder-point`
- [ ] **Inventory and Shipping Calculators · Safety stock** — `safety-stock`
- [ ] **Inventory and Shipping Calculators · Economic order quantity (EOQ)** — `eoq-calculator`
- [ ] **Inventory and Shipping Calculators · Volumetric and chargeable weight** — `volumetric-weight`
- [ ] **Inventory and Shipping Calculators · CBM and container load** — `cbm-calculator`
- [ ] **Marketing Calculators · Ad metrics** — `ad-metrics`
- [ ] **Marketing Calculators · A/B test sample size** — `ab-test-sample-size`
- [ ] **Marketing Calculators · A/B test significance** — `ab-test-significance`
- [ ] **Salary and Payroll · Take-home pay** — `take-home-pay`
- [ ] **Salary and Payroll · Gratuity and end-of-service pay** — `gratuity-calculator`
- [ ] **Salary and Payroll · HRA exemption (India)** — `hra-exemption`
- [ ] **Salary and Payroll · Full and final settlement** — `full-final-settlement`
- [ ] **Salary and Payroll · Pro-rata salary** — `pro-rata-salary`
- [ ] **Property Calculators · Rental deal analyser** — `rental-property-calculator`
- [ ] **Property Calculators · Home loan affordability** — `home-loan-affordability`
- [ ] **Property Calculators · Seller net sheet** — `seller-net-sheet`
- [ ] **Property Calculators · Construction cost and materials** — `construction-cost-estimator`
- [ ] **Property Calculators · Stamp duty and transfer tax** — `stamp-duty-calculator`
- [ ] **Quality and SPC · AQL sampling plan** — `aql-sampling-plan`
- [ ] **Quality and SPC · Process capability (Cpk)** — `process-capability`
- [ ] **Quality and SPC · Pareto chart** — `pareto-chart`
- [ ] **Quality and SPC · OEE** — `oee-calculator`
- [ ] **Quality and SPC · SPC control chart** — `control-chart`
- [ ] **Quality and SPC · 8D report** — `8d-report`
- [ ] **TDS Calculator (India) · TDS on a payment** — `tds-calculator`
- [ ] **TDS Calculator (India) · TDS rate chart** — `tds-rate-chart`

### Data

- [ ] **CSV Tools · JSON to CSV** — `json-to-csv`
- [ ] **Statistics** — `statistics-calculator`
- [ ] **JSON Convert · JSON to types** — `json-to-typescript`
- [ ] **JSON Convert · JSON to SQL** — `json-to-sql`
- [ ] **JSON Convert · YAML and JSON** — `yaml-json`
- [ ] **JSON Convert · JSONPath and JMESPath query** — `json-path`
- [ ] **JSON Convert · JSON Schema** — `json-schema`
- [ ] **JSON Convert · Config converter** — `config-convert`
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
- [ ] **Data Generator · JSON from a template** — `mock-json`

### Design

- [ ] **Backgrounds and Textures · Pattern image** — `pattern-generator`
- [ ] **Backgrounds and Textures · Noise texture** — `noise-texture-generator`
- [ ] **Backgrounds and Textures · Wallpaper** — `background-generator`
- [ ] **Colour Picker · Shades and tokens** — `color-tools`
- [ ] **Colour Picker · Contrast checker** — `contrast-checker`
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
- [ ] **Typography and Layout · Screen resolution** — `resolution-calculator`

### Developer

- [ ] **Case Converter** — `case-converter`
- [ ] **Encode & Decode · Base64 decode** — `base64-decode`
- [ ] **Encode & Decode · Base32** — `base32-encoder`
- [ ] **Encode & Decode · Hex encode** — `hex-encoder`
- [ ] **Encode & Decode · Hex decode** — `hex-decoder`
- [ ] **Encode & Decode · URL encode** — `url-encoder`
- [ ] **Encode & Decode · URL decode** — `url-decoder`
- [ ] **Encode & Decode · HTML entities encode** — `html-entities`
- [ ] **Encode & Decode · HTML entities decode** — `html-decode`
- [ ] **Number Bases & Characters · Number base converter** — `number-base-converter`
- [ ] **Number Bases & Characters · Text to codes** — `text-to-codes`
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
- [ ] **User-Agent Parser** — `user-agent`
- [ ] **CSS Units and Layout · px, rem and em** — `px-to-rem`
- [ ] **CSS Units and Layout · Fluid clamp()** — `clamp-generator`
- [ ] **CSS Units and Layout · Viewport units** — `viewport-calculator`
- [ ] **CSS Units and Layout · Grid** — `grid-calculator`
- [ ] **CSS Units and Layout · Golden ratio** — `golden-ratio`
- [ ] **ID and String Generators · UUID and ULID** — `uuid-generator`
- [ ] **ID and String Generators · Nano ID** — `nanoid-generator`
- [ ] **ID and String Generators · Random string** — `random-string`
- [ ] **.gitignore Generator** — `gitignore-generator`
- [ ] **Image Generators · Placeholder image** — `placeholder-image`
- [ ] **Image Generators · Code screenshot** — `code-to-image`
- [ ] **Network Calculators · Subnet** — `subnet-calculator`
- [ ] **Network Calculators · Split CIDR** — `cidr-splitter`
- [ ] **Network Calculators · Range to CIDR** — `ip-range-to-cidr`
- [ ] **Network Calculators · IP formats** — `ip-converter`
- [ ] **Network Calculators · IPv6** — `ipv6-calculator`
- [ ] **Network Calculators · VLSM planner** — `vlsm-planner`
- [ ] **Network Calculators · Merge CIDR list** — `cidr-aggregate`
- [ ] **Network Calculators · Exclude from CIDR list** — `cidr-exclude`
- [ ] **Network Calculators · Overlap check** — `cidr-overlap-check`
- [ ] **Network Calculators · Address in prefix list** — `cidr-lookup`
- [ ] **Network Calculators · EUI-64** — `ipv6-eui64`
- [ ] **Network Calculators · Address list** — `ip-address-list`
- [ ] **Network Calculators · chmod** — `chmod-calculator`
- [ ] **HTTP Request Code · Convert curl** — `curl-converter`
- [ ] **HTTP Request Code · curl** — `curl-generator`
- [ ] **HTTP Request Code · fetch** — `fetch-generator`
- [ ] **HTTP Request Code · axios** — `axios-generator`
- [ ] **HTTP Request Code · HTTPie** — `httpie-generator`
- [ ] **Semantic Versions · Parse** — `semver-parser`
- [ ] **Semantic Versions · Compare and ranges** — `semver-calculator`
- [ ] **LLM Token Counter** — `llm-token-counter`

### Security

- [ ] **Hash Generator · Text hash** — `hash-generator`
- [ ] **Hash Generator · bcrypt hash and verify** — `bcrypt-hash`
- [ ] **Hash Generator · Argon2 hash and verify** — `argon2-hash`
- [ ] **JWT · Decode** — `jwt-decoder`
- [ ] **JWT · Security review** — `jwt-inspect`
- [ ] **JWT · Sign** — `jwt-generator`
- [ ] **Key and Secret Generators · Key pair** — `key-pair-generator`
- [ ] **Key and Secret Generators · RSA key** — `rsa-key-generator`
- [ ] **Key and Secret Generators · SSH key** — `ssh-key-generator`
- [ ] **Key and Secret Generators · Secret** — `secret-generator`
- [ ] **Email Tools · Email header analyzer** — `email-header-analyzer`
- [ ] **Email Tools · SPF record builder** — `spf-record-builder`
- [ ] **Email Tools · DKIM record builder** — `dkim-record-builder`
- [ ] **Email Tools · DMARC record builder** — `dmarc-record-builder`
- [ ] **Email Tools · SPF, DKIM and DMARC checker** — `email-record-checker`
- [ ] **Password and Key Generators · Password** — `password-generator`
- [ ] **Password and Key Generators · Passphrase** — `passphrase-generator`
- [ ] **Password and Key Generators · PIN** — `pin-generator`
- [ ] **Password and Key Generators · Random hex** — `random-hex`
- [ ] **Password and Key Generators · Random Base64** — `random-base64`
- [ ] **SAML Decoder** — `saml-decoder`

### Audio & Video

- [ ] **Sound Generators · Binaural beats** — `binaural-beats`
- [ ] **Sound Generators · DTMF dial tones** — `dtmf-generator`
- [ ] **Sound Generators · Frequency sweep** — `frequency-sweep`

### DevOps

- [ ] **Link & Transport Calculators · Bandwidth-delay product** — `bandwidth-delay-product`
- [ ] **Link & Transport Calculators · TCP throughput** — `tcp-throughput`
- [ ] **Link & Transport Calculators · Window for a target rate** — `tcp-window-size`
- [ ] **Link & Transport Calculators · Delay budget** — `network-delay`
- [ ] **Link & Transport Calculators · Transfer time** — `transfer-time`
- [ ] **Link & Transport Calculators · Protocol overhead and MTU** — `protocol-overhead`
- [ ] **Link & Transport Calculators · IP fragmentation** — `ip-fragmentation`
- [ ] **Network Simulators · Queueing delay** — `queue-calculator`
- [ ] **Network Simulators · Bottleneck simulation** — `bottleneck-simulator`
- [ ] **Network Simulators · Impairment profile (tc/netem)** — `netem-builder`
- [ ] **Packet & Checksum Tools · Packet header decoder** — `packet-decoder`
- [ ] **Packet & Checksum Tools · Internet checksum** — `internet-checksum`
- [ ] **Packet & Checksum Tools · CRC calculator** — `crc-calculator`
- [ ] **Packet & Checksum Tools · MAC address formatter** — `mac-address-tools`
- [ ] **RF & Satellite Link · Free-space path loss** — `free-space-path-loss`
- [ ] **RF & Satellite Link · Link budget** — `satellite-link-budget`
- [ ] **RF & Satellite Link · Slant range and delay** — `satellite-slant-range`
- [ ] **RF & Satellite Link · LEO Doppler** — `satellite-doppler`
- [ ] **RF & Satellite Link · dB and dBm** — `db-calculator`
- [ ] **Network Test Results · Ping output** — `ping-output-parser`
- [ ] **Network Test Results · Traceroute output** — `traceroute-parser`
- [ ] **Network Test Results · mtr report** — `mtr-parser`
- [ ] **Network Test Results · iperf3 results** — `iperf3-reader`

### Sheets & Office

- [ ] **PowerPoint Convert · Outline to PowerPoint** — `outline-to-pptx`

### Social

- [ ] **Social Text · Character limits** — `social-character-counter`
- [ ] **Social Text · Caption formatter** — `caption-formatter`
- [ ] **Social Text · Hashtags** — `hashtag-formatter`
- [ ] **Social Text · Thread splitter** — `thread-splitter`

### Text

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
- [ ] **Fancy Text · Back to plain text** — `fancy-to-plain-text`
- [ ] **Line Tools · Sort lines** — `sort-lines`
- [ ] **Line Tools · Reverse lines** — `reverse-lines`
- [ ] **Line Tools · Shuffle lines** — `shuffle-lines`
- [ ] **Line Tools · Remove duplicate lines** — `remove-duplicate-lines`
- [ ] **Line Tools · Remove empty lines** — `remove-empty-lines`
- [ ] **Line Tools · Add line numbers** — `line-numbers`
- [ ] **Line Tools · Trim white space** — `trim-whitespace`
- [ ] **Line Tools · Remove extra spaces** — `remove-extra-spaces`
- [ ] **Line Tools · Compare two lists** — `compare-lists`
- [ ] **Lorem Ipsum** — `lorem-ipsum`
- [ ] **Markdown Tools · Markdown to HTML** — `markdown-to-html`
- [ ] **Markdown Tools · HTML to Markdown** — `html-to-markdown`
- [ ] **Markdown Tools · Format Markdown** — `markdown-formatter`
- [ ] **Markdown Tools · Table of contents** — `markdown-toc`
- [ ] **Markdown Tools · Markdown to PDF** — `markdown-to-pdf`
- [ ] **Markdown Tools · Text to PDF** — `text-to-pdf`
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
- [ ] **Loans and Interest · Loan, EMI and mortgage** — `loan-calculator`
- [ ] **Loans and Interest · Simple interest** — `simple-interest`
- [ ] **Loans and Interest · Compound interest** — `compound-interest`
- [ ] **Loans and Interest · SIP** — `sip-calculator`
- [ ] **Loans and Interest · CAGR** — `cagr-calculator`
- [ ] **Loans and Interest · ROI** — `roi-calculator`
- [ ] **Loans and Interest · Rule of 72** — `rule-of-72`
- [ ] **Loans and Interest · Inflation** — `inflation-calculator`
- [ ] **Loans and Interest · Savings goal** — `savings-goal`
- [ ] **GPA and CGPA · GPA calculator** — `gpa-calculator`
- [ ] **GPA and CGPA · CGPA to percentage** — `cgpa-to-percentage`
- [ ] **Body and Fitness · Pace** — `pace-calculator`
- [ ] **Body and Fitness · BMI** — `bmi-calculator`
- [ ] **Body and Fitness · Calories** — `calorie-calculator`
- [ ] **Maths · GCD and LCM** — `gcd-lcm`
- [ ] **Maths · Prime check** — `prime-checker`
- [ ] **Maths · Quadratic equation** — `quadratic-solver`
- [ ] **Maths · Fractions** — `fraction-calculator`
- [ ] **Maths · Roman numerals** — `roman-numerals`
- [ ] **Maths · Number to words** — `number-to-words`
- [ ] **Maths · Amount in words** — `amount-in-words`
- [ ] **Everyday Money · Tip** — `tip-calculator`
- [ ] **Everyday Money · Split bill** — `split-bill`
- [ ] **Everyday Money · Discount** — `discount-calculator`
- [ ] **Everyday Money · VAT / GST / Sales tax** — `vat-calculator`
- [ ] **Everyday Money · Invoice tax (several lines)** — `tax-invoice-calculator`
- [ ] **Everyday Money · Unit price** — `unit-price`
- [ ] **Everyday Money · Salary** — `salary-calculator`
- [ ] **Everyday Money · Freelance rate** — `freelance-rate-calculator`
- [ ] **Everyday Money · Fuel cost** — `fuel-cost-calculator`
- [ ] **Everyday Money · Electricity cost** — `electricity-cost-calculator`
- [ ] **Percentages and Ratios · Percentage** — `percentage-calculator`
- [ ] **Percentages and Ratios · Percentage change** — `percentage-change`
- [ ] **Percentages and Ratios · Ratio** — `ratio-calculator`
- [ ] **Percentages and Ratios · Proportion** — `proportion-calculator`
- [ ] **Percentages and Ratios · Weighted average** — `weighted-average`
- [ ] **Random · Number** — `random-number`
- [ ] **Random · Pick from a list** — `random-picker`
- [ ] **Unit Converter · Any unit** — `unit-converter`
- [ ] **Unit Converter · Length** — `length-converter`
- [ ] **Unit Converter · Weight** — `weight-converter`
- [ ] **Unit Converter · Area** — `area-converter`
- [ ] **Unit Converter · Volume** — `volume-converter`
- [ ] **Unit Converter · Temperature** — `temperature-converter`
- [ ] **Unit Converter · Speed** — `speed-converter`
- [ ] **Unit Converter · Data size** — `bytes-converter`
