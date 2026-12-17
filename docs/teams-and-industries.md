# Teams and industries

Devvy is browsed three ways: by **category** (what a tool works on), by **team** (who it helps) and by **industry** (where it helps). Teams and industries are a layer on top of the catalogue: they never change a tool's category, id, URL or saved data, and a tool can be in many.

Source of truth: [`studio/src/core/audiences.ts`](../studio/src/core/audiences.ts). It feeds:

- the app's Home ("Browse by team", "Browse by industry"), web, desktop and VS Code Studio;
- search: "hr", "hospital", "factory" find tools through team and industry names and job text, ranked below direct name matches;
- the app's side panel (web, desktop, VS Code Studio): a **Group by** switch at the top of the Tools list, Category (default, unchanged) | Team | Industry, saved with the app's state (`groupBy`); Engineering shows its sub-groups;
- the VS Code Tools view (`devvy.tools.groupBy`: `category` | `team` | `industry`, default `category`; the list-tree button in the view title);
- **My team / My industry**: a fresh profile's Home asks "What do you work on?" (team, optional industry, Skip); also in Settings and from the pinned section's header. When set, a pinned "For <team>" section tops the app's Tools list and the VS Code Tools view with the team's **starter set** (`starterOf`: the first tool of each job, then the second of each, no repeats, at most 10), then the industry's tools it lacks (at most 12 in all, `pinnedOf`), and Home's team browse opens on it. Saved with the app's state (`myTeam`, `myIndustry`) and in VS Code as `devvy.myTeam` / `devvy.myIndustry` (**Devvy: Choose My Team…**), kept in step both ways through the host bridge (`studio/src/platform/hostTeam.ts`, `extension/src/myTeam.ts`); both go with Export / Import;
- the website: `/teams/`, `/industries/`, `/teams/<id>/`, `/industries/<id>/`, the "Solutions" menu, the sitemap and llms.txt (`website/scripts/tools.mjs` writes `website/src/data/audiences.json`).

Each team or industry has an id, a name, a lucide icon, a one-line pain statement, an audience phrase ("HR and people teams"), search terms, and 4 to 8 **jobs to be done**: an outcome, the tool or mode ids that do it, and optionally a workflow template. A job with no tool yet is `planned: true` with a note: it shows as "Coming soon" with a "Request this tool" link. Healthcare, Banking & Finance, Legal services and Legal & Compliance are marked `sensitive` and get the stronger privacy line on the website.

Engineering's sub-groups are the developer functions of [`functions.ts`](../studio/src/core/functions.ts): Backend & APIs, Frontend & web, DevOps & cloud, QA & testing, Data & analytics, Security & privacy. The old website pages by role (`/tools/for/<function>/`) redirect to the team pages (`ROLE_REDIRECTS`; prerendered redirect pages, `dist/_redirects` for Cloudflare Pages, and `redir` lines in `deploy/staging/Caddyfile`).

## Teams

### Engineering

`engineering` · icon `CodeXml` · 110 screens · page `/teams/engineering/`

> Small chores (formatting a payload, decoding a token, testing an endpoint) eat the day and pull you out of flow.

Sub-groups: Backend & APIs (`#backend`), Frontend & web (`#frontend`), DevOps & cloud (`#devops`), QA & testing (`#qa`), Data & analytics (`#data`), Security & privacy (`#security`).

- **Format, validate and convert API payloads**: JSON Formatter (`json-tools`), JSON Studio (`json-explorer`), JSON Convert (`json-convert`), YAML & XML (`yaml-xml`), JSON Convert: Config converter (`config-convert`); workflow template "Generate TypeScript types from JSON" (`json-typescript`)
- **Send, save and test API requests, and read the email your app sends, without a cloud account**: API Client (`rest-api-tester`), gRPC Tester (`grpc-tester`), OpenAPI to Test Cases (`openapi-to-tests`), Mock API (`mock-api`), Mail Catcher (`mail-catcher`)
- **Decode and check tokens, hashes and encodings**: JWT (`jwt-tools`), Encode & Decode (`encoders`), Hash Generator (`hashing`), Hash Generator: bcrypt hash and verify (`bcrypt-hash`), SAML Decoder: SAML decoder (`saml-decoder`); workflow template "Decode a JWT and check that it has not expired" (`jwt-expiry`)
- **Ship front-end assets: minify code, compress images, make favicons**: HTML, CSS & JavaScript (`web-code`), Image Compressor (`image-compressor`), Image Generators: Favicon (`favicon-generator`), SVG Tools: Optimise (`svg-optimizer`)
- **Run containers, cron jobs and scripts from one place**: Docker UI (`docker-ui`), Cron Helper (`cron-studio`), Shell Script Executor (`shell-executor`), Code Executor (`code-executor`); workflow template "SSH health check: alert when a disk is nearly full" (`ssh-health`)
- **Generate realistic test data and diff the results**: Data Generator (`data-generator`), Diff (`diff-tool`), Smart JSON Diff (`smart-json-diff`)
- **Find leaked keys, tokens and personal data in logs and HAR files, and sanitise them before you share**: Clean and Replace: Find secrets and tokens (`secret-scanner`), Clean and Replace: Redact private details (`text-redactor`), HAR Viewer: HAR viewer (`har-viewer`), HAR Viewer: HAR sanitiser (`har-sanitizer`)
- **Check a project’s dependencies for licences and known vulnerabilities**: planned. No dependency scanner yet. The "Check a GitHub project" workflow covers repository health only.

### Product & Design

`product-design` · icon `PenTool` · 31 screens · page `/teams/product-design/`

> Design assets and product docs bounce between five web tools, each wanting an upload and an account.

- **Build accessible colour palettes and check contrast**: Colour Palettes (`colour-palettes`), Colour Picker: Contrast checker (`contrast-checker`), Colour Palettes: Colour blindness check (`color-blindness-simulator`), Colour Picker (`colour-picker`)
- **Turn screenshots into polished visuals for specs and launches**: Screenshot Studio (`screenshot-beautifier`), Mockups and Frames (`device-mockups`), Crop, Redact, Text and Watermark (`image-markup`)
- **Sketch flows and diagrams as text that lives next to the spec**: Mermaid Diagram (`mermaid-studio`), Markdown Editor (`markdown-visualizer`)
- **Prepare icons, SVGs and favicons for handoff**: SVG Tools (`svg-studio`), Image Generators: Favicon (`favicon-generator`), Image Generators: App icon set (`app-icon-generator`)
- **Set type scales and spacing developers can copy**: Typography and Layout (`type-layout`), CSS Generators (`css-generators`), CSS Units and Layout (`css-units`)
- **Record a walkthrough or a bug to show the team**: Recorders (`recorders`), Image Compare (`image-compare-view`)
- **Plan an A/B test and check whether the result is significant**: Marketing Calculators: A/B test sample size (`ab-test-sample-size`), Marketing Calculators: A/B test significance (`ab-test-significance`)
- **Open Figma or Sketch files offline**: planned. No Figma or Sketch file reader yet.

### Marketing & Content

`marketing` · icon `Megaphone` · 46 screens · page `/teams/marketing/`

> Every post needs the right size, the right link and the right length, and the tools for each are scattered across ad-filled sites.

- **Make post images and banners at each network’s exact size**: Social Images (`social-images`), Image Generators: Link preview image (`og-image-maker`), Resize and Rotate (`image-transformer`)
- **Track campaigns with clean, tagged links and QR codes, one at a time or in bulk from a sheet**: URL Tools: UTM builder (`utm-builder`), URL Tools: Remove tracking (`url-cleaner`), QR and Barcodes: QR code (`qr-generator`), QR and Barcodes: Label sheet from a list (`barcode-labels`)
- **Fit copy to the limit: count characters, split threads, check reading time**: Social Text: Character limits (`social-character-counter`), Social Text: Thread splitter (`thread-splitter`), Text Statistics: Full analysis (`text-analyzer`)
- **Compress and convert images so pages load fast**: Image Compressor (`image-compressor`), Image Converter (`image-converter`), Batch Images (`image-batch`); workflow template "Resize and compress images into a ZIP" (`images-zip`)
- **Turn a webinar into short captioned clips, add your logo, and fit each video to the network’s limits**: Auto Clips (`auto-clips`), Auto Captions (`auto-captions`), Video Trim & Crop (`video-studio`), Video Tools (`video-tools`), Subtitles (`subtitle-tools`), Social Video: Watermark (`video-watermark`), Social Video: Check for a platform (`platform-check`), Social Video: Fix for a platform (`platform-fix`)
- **Work out ad performance (CTR, CPC, CPM, ROAS) and A/B test results**: Marketing Calculators (`marketing-calculators`), Marketing Calculators: A/B test significance (`ab-test-significance`)
- **Send personalised letters and certificates from a spreadsheet**: Certificate Generator (`certificate-generator`), Mail Merge (`mail-merge`)
- **Schedule posts to social networks**: planned. Devvy does not post for you yet: there is no social scheduler.

### Sales

`sales` · icon `Handshake` · 31 screens · page `/teams/sales/`

> Quotes, proposals and lead lists get rebuilt by hand for every deal.

- **Send a branded quote or invoice as a PDF**: Business Documents (`business-documents`)
- **Price a deal: margin, markup, discount, commission and sales tax**: Business Calculators: Margin and markup (`profit-margin`), Everyday Money: Discount (`discount-calculator`), Business Calculators: Commission (`commission-calculator`), Everyday Money: VAT / GST / Sales tax (`vat-calculator`)
- **Clean and de-duplicate a lead list before importing it**: Contact List Cleaner: Clean a contact list (`contact-list-cleaner`), Contact List Cleaner: Phone numbers to E.164 (`phone-to-e164`), Contact List Cleaner: Email list checker (`email-list-checker`), CSV Tools: Clean (`csv-cleaner`), CSV Tools: Duplicates (`csv-duplicates`), Reconcile & Match: Fuzzy dedupe and cluster (`fuzzy-dedupe`), Extract from Text: Email addresses (`extract-emails`); workflow template "Extract, de-duplicate and sort email addresses" (`emails-unique`)
- **Get a contract signed and sent back as a PDF**: PDF Studio (`pdf-workspace`), Fill PDF Form (`pdf-form-filler`), Colour Key and Signature: Signature extractor (`signature-extractor`)
- **Tailor a deck: merge, reorder and convert slides**: PowerPoint Tools (`powerpoint-tools`), Slide Organiser (`powerpoint-slides`), PowerPoint Convert (`powerpoint-convert`)
- **Quote in the customer’s currency and time zone**: Currency Converter: Convert currency (`currency-converter`), Dates and Time: Time zones (`timezone-converter`)
- **Share your contact details: email signature and QR code**: Email Signature Generator: Email signature (`email-signature-generator`), QR and Barcodes: Contact QR code (`vcard-qr`)
- **Sync deals and contacts with your CRM**: planned. No CRM connector (Salesforce, HubSpot) yet.

### Customer Support

`support` · icon `Headset` · 21 screens · page `/teams/support/`

> Customers send screenshots, logs and odd files; you need to read them, redact them and reply fast.

- **Annotate and redact screenshots before sharing them**: Crop, Redact, Text and Watermark (`image-markup`), Screenshot Studio (`screenshot-beautifier`)
- **Remove personal data from text or a PDF before it goes into a ticket**: Clean and Replace: Redact private details (`text-redactor`), PDF Security and Size: Search and redact (`pdf-search-redact`), HAR Viewer: HAR sanitiser (`har-sanitizer`)
- **Open whatever a customer attached: archives, emails, unknown files, Office documents**: Archives (ZIP, 7z, RAR, TAR) (`zip-tools`), Email Tools: .eml and .msg viewer (`eml-viewer`), File Inspector (`file-inspection`), Word Viewer (`word-viewer`), Excel Viewer (`excel-viewer`)
- **Record a short screen video that shows the fix**: Recorders (`recorders`)
- **Read a pasted log or JSON error**: JSON Studio (`json-explorer`), JSON Formatter (`json-tools`), Line Tools (`line-tools`)
- **Answer customers across time zones**: Dates and Time: Time zones (`timezone-converter`), Clocks and Timers (`clocks`)
- **Find patterns in a ticket export and score CSAT, NPS and effort**: Survey Scores (NPS, CSAT, CES): Customer satisfaction (CSAT) (`csat-calculator`), Survey Scores (NPS, CSAT, CES): Net Promoter Score (NPS) (`nps-calculator`), Survey Scores (NPS, CSAT, CES): Customer Effort Score (CES) (`ces-calculator`), CSV Studio (`csv-grid`), CSV Chart (`csv-charts`), Excel Tools: Pivot (summarise) (`xlsx-pivot`)
- **Keep a shared library of reply snippets**: planned. No snippets or canned-replies tool yet.

### HR & People

`hr` · icon `Users` · 19 screens · page `/teams/hr/`

> Offer letters, payslips and ID documents are among the most sensitive files in a company, and they end up in random online converters.

- **Send offer letters and certificates from one template and a spreadsheet**: Mail Merge (`mail-merge`), Certificate Generator (`certificate-generator`), Word Tools (`word-tools`)
- **Fill, sign and password-protect employee forms, split a combined PDF into one locked file per employee, and strip hidden author details**: Fill PDF Form (`pdf-form-filler`), PDF Studio (`pdf-workspace`), PDF Security and Size: Protect (`pdf-protect`), PDF Organise: Split by text (`pdf-split-text`), PDF Security and Size: Protect each file from a list (`pdf-protect-bulk`), Word Tools: Remove personal metadata (`docx-remove-metadata`), PDF Security and Size: Remove metadata (`pdf-remove-metadata`)
- **Redact CVs for blind screening, and anonymise staff data before it is shared**: PDF Security and Size: Search and redact (`pdf-search-redact`), Clean and Replace: Redact private details (`text-redactor`), Anonymise Columns (`anonymise-columns`)
- **Work out take-home pay, gratuity, final settlement and notice periods, for one employee or a whole sheet in bulk**: Salary and Payroll: Take-home pay (`take-home-pay`), Salary and Payroll: Gratuity and end-of-service pay (`gratuity-calculator`), Salary and Payroll: Full and final settlement (`full-final-settlement`), Salary and Payroll: Pro-rata salary (`pro-rata-salary`), Salary and Payroll: HRA exemption (India) (`hra-exemption`), Everyday Money: Salary (`salary-calculator`), Dates and Time: Working days (`working-days`), Dates and Time: Add or subtract days (`add-days`)
- **Schedule interviews across time zones**: Dates and Time: Time zones (`timezone-converter`), Clocks and Timers (`clocks`)
- **Draw an org chart as text you can keep up to date**: Mermaid Diagram (`mermaid-studio`)
- **Score an employee survey (eNPS) by team**: Survey Scores (NPS, CSAT, CES): Net Promoter Score (NPS) (`nps-calculator`), CSV Chart (`csv-charts`)
- **Generate payslips from a payroll sheet**: planned. Mail Merge can fill a payslip template today; a payslip generator with tax rules is planned.

### Finance & Accounting

`finance` · icon `Receipt` · 31 screens · page `/teams/finance/`

> Month-end means retyping PDF statements, chasing formula errors and comparing two versions of the same workbook.

- **Pull tables out of PDF statements into Excel**: PDF to Excel (`pdf-to-excel`), PDF OCR: Make searchable (`pdf-ocr`)
- **Reconcile the bank, vendor statements and GSTR-2B, or two exports, with tolerances**: Reconcile & Match: Bank reconciliation (`bank-reconciliation`), Reconcile & Match: Vendor or customer statement (`vendor-statement-reconciliation`), Reconcile & Match: GSTR-2B vs purchase register (India) (`gstr-2b-reconciliation`), Reconcile & Match: Reconcile two tables (`reconcile-tables`), Data Compare (`data-compare`), Excel Tools: Compare two workbooks (`xlsx-compare`)
- **Audit a workbook’s formulas, links and hidden sheets**: Excel Tools: List formulas, names, links and hidden parts (`xlsx-audit`), Office File Inspector (`office-inspector`)
- **Summarise a ledger with pivots and charts, and age receivables and payables**: SheetVue (`sheet-vue`), Excel Tools: Pivot (summarise) (`xlsx-pivot`), AR & AP Ageing (`ageing-report`), CSV Chart (`csv-charts`)
- **Invoice with GST or VAT, check a GSTIN or a whole vendor list in bulk, and work out TDS**: Business Documents (`business-documents`), Everyday Money: VAT / GST / Sales tax (`vat-calculator`), Everyday Money: Invoice tax (several lines) (`tax-invoice-calculator`), TDS Calculator (India): TDS on a payment (`tds-calculator`), ID Validator: GSTIN (India) (`gstin-validator`), ID Validator: HSN / SAC code lookup (`hsn-sac-lookup`)
- **Model loans, interest and returns**: Loans and Interest: Loan, EMI and mortgage (`loan-calculator`), Loans and Interest: Compound interest (`compound-interest`), Loans and Interest: CAGR (`cagr-calculator`), Loans and Interest: ROI (`roi-calculator`)
- **Check bank details, write amounts in words and convert currencies**: ID Validator: IBAN (`iban-validator`), ID Validator: IFSC (India) (`ifsc-validator`), Maths: Amount in words (`amount-in-words`), Currency Converter: Convert currency (`currency-converter`)
- **Build depreciation schedules: straight-line, declining balance, MACRS and India WDV**: Depreciation: Depreciation schedule (`depreciation-schedule`), Depreciation: MACRS depreciation (US) (`macrs-depreciation`), Depreciation: Depreciation for India (IT Act and Companies Act) (`india-depreciation`)

### Operations & Supply chain

`operations` · icon `Boxes` · 16 screens · page `/teams/operations/`

> Labels, stock sheets and supplier paperwork are done by hand because the right small tool is missing.

- **Print barcodes, QR asset tags and GS1 labels for stock and shipments, one by one or a sheet from a list**: QR and Barcodes: Label sheet from a list (`barcode-labels`), QR and Barcodes: Barcode (`barcode-generator`), QR and Barcodes: GS1 barcode (`gs1-barcode`), QR and Barcodes: EAN barcode (`ean-barcode`)
- **Scan a barcode or QR code with the camera**: QR Scanner (`qr-reader`)
- **Raise purchase orders and packing slips**: Business Documents (`business-documents`)
- **Convert units, compare cost per unit and work out shipping weight and CBM**: Unit Converter: Any unit (`unit-converter`), Everyday Money: Unit price (`unit-price`), Unit Converter: Weight (`weight-converter`), Inventory and Shipping Calculators: Volumetric and chargeable weight (`volumetric-weight`), Inventory and Shipping Calculators: CBM and container load (`cbm-calculator`)
- **Combine, clean, pivot and reconcile stock and order sheets, and check stock counts**: Excel Tools: Combine sheets into one (`xlsx-combine-sheets`), CSV Tools: Join two files (`csv-join`), Reconcile & Match: Stock count vs system (`stock-count-reconciliation`), Excel Tools: Remove duplicate rows (`xlsx-remove-duplicates`), Reconcile & Match: Fuzzy dedupe and cluster (`fuzzy-dedupe`), Excel Tools: Pivot (summarise) (`xlsx-pivot`), CSV Tools (`csv-tools`)
- **Plan around working days and lead times**: Dates and Time: Working days (`working-days`), Dates and Time: Add or subtract days (`add-days`), Dates and Time: Date difference (`date-difference`)
- **Automate a repeating file job without code**: Workflows (`workflows`); workflow template "Filter and sort CSV rows" (`csv-filter-sort`)
- **Work out reorder points, safety stock and order quantities**: Inventory and Shipping Calculators: Reorder point (`reorder-point`), Inventory and Shipping Calculators: Safety stock (`safety-stock`), Inventory and Shipping Calculators: Economic order quantity (EOQ) (`eoq-calculator`)

### Legal & Compliance

`legal` · icon `Scale` · 22 screens · page `/teams/legal/` · sensitive

> Privileged documents should never touch a stranger’s server, yet redacting, comparing and stamping them usually means an upload.

- **Redact names, numbers and patterns from a PDF, for real**: PDF Security and Size: Search and redact (`pdf-search-redact`), PDF Studio (`pdf-workspace`)
- **Compare two drafts of a contract**: Word Tools: Compare two documents (`docx-compare`), PDF Inspect: Compare (`pdf-compare`), Diff (`diff-tool`)
- **Clean a document before it goes out: changes, comments and metadata**: Word Tools: Accept or reject all changes (`docx-accept-changes`), Word Tools: Remove comments (`docx-remove-comments`), Word Tools: Remove personal metadata (`docx-remove-metadata`), PDF Security and Size: Remove metadata (`pdf-remove-metadata`)
- **Bates-number and stamp a production set, and fit it under an e-filing size limit**: PDF Page Layout: Bates numbering (`pdf-bates`), PDF Page Layout: Header and footer (`pdf-header-footer`), PDF Organise: Merge (`pdf-merge`), PDF Organise: Split by size (`pdf-split-size`), PDF Security and Size: Compress to a size (`pdf-compress-target`)
- **Sign with a certificate and verify signatures**: PDF Security and Size: Sign with certificate (`pdf-sign-certificate`), PDF Security and Size: Verify signatures (`pdf-verify-signatures`)
- **Prove a file has not changed since you sent it**: Hash Generator: File checksum (`file-hash`); workflow template "Hash a batch of files into a table" (`hash-files`)
- **Count deadlines in calendar or working days**: Dates and Time: Add or subtract days (`add-days`), Dates and Time: Working days (`working-days`)
- **Extract key dates and parties from a contract**: planned. No contract clause or date extractor yet.

### IT & Admin

`it-admin` · icon `Server` · 30 screens · page `/teams/it-admin/`

> Admins juggle subnets, certificates, passwords and full disks, often on machines that cannot reach the internet.

- **Plan subnets and convert IP ranges**: Network Calculators: Subnet (`subnet-calculator`), Network Calculators: VLSM planner (`vlsm-planner`), Network Calculators: Merge CIDR list (`cidr-aggregate`), Network Calculators: Split CIDR (`cidr-splitter`), Network Calculators: Range to CIDR (`ip-range-to-cidr`), Network Calculators: IPv6 (`ipv6-calculator`)
- **Generate strong passwords, SSH keys, 2FA secrets and Wi-Fi QR codes**: Password and Key Generators: Password (`password-generator`), Key and Secret Generators: SSH key (`ssh-key-generator`), TOTP Authenticator Codes (`totp`), QR and Barcodes: Wi-Fi QR code (`wifi-qr`)
- **Make a certificate for an internal service and verify a download’s checksum**: SSL Certificate Generator (`ssl-cert-generator`), Hash Generator: File checksum (`file-hash`)
- **Trace a suspicious email and open .eml or .msg files safely**: Email Tools: Email header analyzer (`email-header-analyzer`), Email Tools: .eml and .msg viewer (`eml-viewer`)
- **Set up SPF, DKIM and DMARC, read DMARC reports and debug SAML sign-in**: Email Tools: DMARC record builder (`dmarc-record-builder`), Email Tools: SPF record builder (`spf-record-builder`), Email Tools: DKIM record builder (`dkim-record-builder`), Email Tools: SPF, DKIM and DMARC checker (`email-record-checker`), Email Tools: DMARC report reader (`dmarc-report-reader`), SAML Decoder: SAML decoder (`saml-decoder`)
- **Find what fills a disk and remove duplicate files**: Folder Analyzer (`folder-analysis`), File Inspector: Find duplicates (`duplicate-files`)
- **Run and schedule maintenance scripts**: Shell Script Executor (`shell-executor`), Cron Manager (`cron-manager`), Cron Helper (`cron-studio`); workflow template "SSH health check: alert when a disk is nearly full" (`ssh-health`)
- **Bulk-create users for your directory**: planned. No Active Directory or Google Workspace import builder yet; CSV Tools can prepare the file.

### Data & Analytics

`data-analytics` · icon `ChartColumn` · 34 screens · page `/teams/data-analytics/`

> Analysts spend more time cleaning and converting data than analysing it.

- **Open a huge CSV and filter it on your laptop**: CSV Studio (`csv-grid`), CSV Tools (`csv-tools`); workflow template "Filter and sort CSV rows" (`csv-filter-sort`)
- **Query databases and export the results**: Database Studio (`database-studio`), SQL (`sql-tools`)
- **Chart a dataset, describe its columns and test whether a difference is significant**: CSV Chart (`csv-charts`), SheetVue (`sheet-vue`), Statistics (`data-statistics`), Marketing Calculators: A/B test significance (`ab-test-significance`), Marketing Calculators: A/B test sample size (`ab-test-sample-size`)
- **Convert between CSV, JSON, Excel and SQL**: CSV Tools: CSV to JSON (`csv-to-json`), CSV Tools: JSON to CSV (`json-to-csv`), Excel Convert: Excel to CSV (`xlsx-to-csv`), JSON Convert (`json-convert`); workflow template "Clean a CSV file and convert it to JSON" (`csv-clean-json`)
- **Anonymise or pseudonymise a dataset before it is shared (GDPR, HIPAA)**: Anonymise Columns (`anonymise-columns`)
- **Pull data from an API into a table**: API Client (`rest-api-tester`); workflow template "Fetch JSON from an API and save it as CSV" (`api-to-csv`)
- **Compare, join or fuzzy-match two datasets, compare two lists, and cluster near-duplicates**: CSV Tools: Join two files (`csv-join`), Data Compare (`data-compare`), Reconcile & Match: Fuzzy match two lists (`fuzzy-match`), Reconcile & Match: Fuzzy dedupe and cluster (`fuzzy-dedupe`), Line Tools: Compare two lists (`compare-lists`), JSON Compare (`json-compare`)
- **Dashboards that refresh on a schedule**: planned. Workflows can already run on a schedule; a dashboard view of their results is planned.

### Everyone

`everyone` · icon `Sparkles` · 57 screens · page `/teams/everyone/`

> Everyday file chores (shrinking a PDF, converting a photo, counting days) send people to ad-filled sites that keep a copy.

- **Merge, split and compress PDFs, down to the size a portal accepts, one file or a folder in bulk**: PDF Organise: Merge (`pdf-merge`), PDF Organise: Split (`pdf-split`), PDF Security and Size: Compress (`pdf-compress`), PDF Security and Size: Compress to a size (`pdf-compress-target`), PDF Organise: Split by size (`pdf-split-size`)
- **Turn Word, Excel and PowerPoint files into PDFs, one file or a folder in bulk**: Word Convert: Word to PDF (`word-to-pdf-office`), Excel Convert: Excel to PDF (`xlsx-to-pdf`), PowerPoint Convert: PowerPoint to PDF (`pptx-to-pdf-office`), Office to PDF (batch) (`office-to-pdf-batch`)
- **Shrink and convert photos, make a passport photo, or remove the background**: Image Compressor (`image-compressor`), Image Converter (`image-converter`), Passport Photo Maker (`passport-photo`), Remove Background (`background-remover`)
- **Open and make ZIP files**: Archives (ZIP, 7z, RAR, TAR) (`zip-tools`)
- **Convert units, currencies and time zones**: Unit Converter: Any unit (`unit-converter`), Currency Converter: Convert currency (`currency-converter`), Dates and Time: Time zones (`timezone-converter`)
- **Make a QR code for a link or the Wi-Fi**: QR and Barcodes: QR code (`qr-generator`), QR and Barcodes: Wi-Fi QR code (`wifi-qr`)
- **Count words and clean up pasted text**: Text Statistics: Full analysis (`text-analyzer`), Clean and Replace: Clean text (`text-cleaner`), Case Converter: All cases (`case-converter`)
- **Timers, pomodoro and a world clock**: Clocks and Timers (`clocks`)

## Industries

### Software & SaaS

`software-saas` · icon `Cloud` · 53 screens · page `/industries/software-saas/`

> Engineering, support and growth all need small tools, and none of them should put customer data into a third-party upload.

- **Debug an API request end to end**: API Client (`rest-api-tester`), HAR Viewer: HAR viewer (`har-viewer`), JWT (`jwt-tools`), JSON Studio (`json-explorer`)
- **Count LLM prompt tokens and estimate what a feature will cost**: LLM Token Counter (`llm-token-counter`)
- **Stand up a mock API for a demo or a front end, and catch the signup and reset email your app sends in a test**: Mock API (`mock-api`), Mail Catcher (`mail-catcher`), Data Generator (`data-generator`)
- **Turn an OpenAPI spec into test cases**: OpenAPI to Test Cases (`openapi-to-tests`), Swagger Payload Builder (`swagger-payload-builder`)
- **Make release assets: social cards and screenshots**: Image Generators: Link preview image (`og-image-maker`), Screenshot Studio (`screenshot-beautifier`)
- **Answer tickets with redacted logs and screenshots, with no keys or tokens left in them**: Crop, Redact, Text and Watermark (`image-markup`), Clean and Replace: Redact private details (`text-redactor`), Clean and Replace: Find secrets and tokens (`secret-scanner`)
- **Track a signup funnel from an export**: CSV Chart (`csv-charts`), Marketing Calculators: Ad metrics (`ad-metrics`), Percentages and Ratios: Percentage change (`percentage-change`)
- **Uptime checks and a status page**: planned. No uptime monitor yet; a scheduled workflow can call a health endpoint meanwhile.

### Healthcare

`healthcare` · icon `HeartPulse` · 14 screens · page `/industries/healthcare/` · sensitive

> Patient information cannot go to free online converters, yet clinics still need to fill forms, scan records and share files.

- **Redact or de-identify patient details before a document or dataset is shared**: PDF Security and Size: Search and redact (`pdf-search-redact`), Clean and Replace: Redact private details (`text-redactor`), Anonymise Columns (`anonymise-columns`), Crop, Redact, Text and Watermark (`image-markup`)
- **Make scanned records searchable**: PDF OCR: Make searchable (`pdf-ocr`), PDF OCR: Extract text with OCR (`pdf-ocr-text`)
- **Fill and sign intake and consent forms**: Fill PDF Form (`pdf-form-filler`), PDF Studio (`pdf-workspace`)
- **Remove hidden metadata and location from photos and files**: Photo Metadata: Remove metadata (`exif-remover`), PDF Security and Size: Remove metadata (`pdf-remove-metadata`), Word Tools: Remove personal metadata (`docx-remove-metadata`)
- **Encrypt a file before it is emailed**: File Encryption (`file-encryption`), PDF Security and Size: Protect (`pdf-protect`)
- **Convert units and work out ages, BMI and intervals**: Unit Converter: Any unit (`unit-converter`), Dates and Time: Age (`age-calculator`), Body and Fitness: BMI (`bmi-calculator`), Dates and Time: Date difference (`date-difference`)
- **Read HL7 and FHIR messages**: planned. No HL7 v2 viewer yet. FHIR resources are JSON and open in JSON Studio today.
- **Open DICOM images**: planned. No DICOM viewer yet.

### Manufacturing

`manufacturing` · icon `Factory` · 10 screens · page `/industries/manufacturing/`

> Shop-floor paperwork, labels and quality numbers live in spreadsheets, on PCs that are often offline.

- **Print and scan barcodes and GS1 labels for parts and pallets**: QR and Barcodes: GS1 barcode (`gs1-barcode`), QR and Barcodes: Barcode (`barcode-generator`), QR and Barcodes: Label sheet from a list (`barcode-labels`), QR and Barcodes: 2D barcode (`barcode-2d`), QR Scanner (`qr-reader`)
- **Convert engineering units: torque, pressure, length**: Unit Converter: Any unit (`unit-converter`), Unit Converter: Length (`length-converter`)
- **Inspect a batch: AQL sample size and accept/reject numbers, mean, standard deviation**: Quality and SPC: AQL sampling plan (`aql-sampling-plan`), Statistics: Summary statistics (`statistics-calculator`)
- **Track OEE, and chart line output and defects (Pareto) from a CSV**: Quality and SPC: OEE (`oee-calculator`), Quality and SPC: Pareto chart (`pareto-chart`), CSV Chart (`csv-charts`)
- **Answer a complaint: 8D report and marked-up photos of the defect**: Quality and SPC: 8D report (`8d-report`), Crop, Redact, Text and Watermark (`image-markup`), Image Caption: Add caption (`add-caption`)
- **Stamp revision and date on work instructions**: PDF Page Layout: Header and footer (`pdf-header-footer`), PDF Page Layout: Watermark (`pdf-watermark`), PDF Page Layout: Date stamp (`pdf-add-date`)
- **SPC control charts (X-bar R, I-MR, p, c) and process capability (Cpk)**: Quality and SPC: SPC control chart (`control-chart`), Quality and SPC: Process capability (Cpk) (`process-capability`)
- **View CAD files (STEP, DXF)**: planned. No CAD viewer yet.

### Retail & E-commerce

`retail-ecommerce` · icon `ShoppingCart` · 15 screens · page `/industries/retail-ecommerce/`

> Product photos, price changes and feeds pile up, and each goes through a different paid app.

- **Product photos: remove the background, resize, compress and size for social posts**: Remove Background (`background-remover`), Batch Images (`image-batch`), Image Compressor (`image-compressor`), Social Images (`social-images`)
- **Price products: margin, markup, discounts and VAT**: Business Calculators: Margin and markup (`profit-margin`), Everyday Money: Discount (`discount-calculator`), Everyday Money: VAT / GST / Sales tax (`vat-calculator`)
- **Make EAN and UPC barcodes, and print price and shelf labels from a product list**: QR and Barcodes: EAN barcode (`ean-barcode`), QR and Barcodes: UPC barcode (`upc-barcode`), QR and Barcodes: Label sheet from a list (`barcode-labels`)
- **Clean a product feed before you upload it**: CSV Tools: Clean (`csv-cleaner`), CSV Tools: Duplicates (`csv-duplicates`), Reconcile & Match: Fuzzy dedupe and cluster (`fuzzy-dedupe`), CSV Tools: Validate (`csv-validator`)
- **Measure campaigns: ROAS, conversion rate and tagged links**: Marketing Calculators: Ad metrics (`ad-metrics`), URL Tools: UTM builder (`utm-builder`)
- **Plan stock: reorder points, safety stock and order quantities**: Inventory and Shipping Calculators: Reorder point (`reorder-point`), Inventory and Shipping Calculators: Safety stock (`safety-stock`), Inventory and Shipping Calculators: Economic order quantity (EOQ) (`eoq-calculator`)
- **Invoices, receipts and packing slips, parcel shipping weight, and marketplace payouts and stock counts checked**: Business Documents (`business-documents`), Inventory and Shipping Calculators: Volumetric and chargeable weight (`volumetric-weight`), Reconcile & Match: Marketplace settlement vs orders (`marketplace-settlement-reconciliation`), Reconcile & Match: Stock count vs system (`stock-count-reconciliation`)
- **Validate a Shopify or Google Merchant feed**: planned. CSV Tools checks the structure; a validator with each marketplace’s rules is planned.

### Logistics

`logistics` · icon `Truck` · 12 screens · page `/industries/logistics/`

> Shipments run on labels, time zones and spreadsheets passed between carriers.

- **Make SSCC and GS1-128 shipping labels**: QR and Barcodes: GS1 barcode (`gs1-barcode`), QR and Barcodes: Barcode (`barcode-generator`)
- **Scan labels with a camera**: QR Scanner (`qr-reader`)
- **Convert weights, volumes and distances**: Unit Converter: Weight (`weight-converter`), Unit Converter: Volume (`volume-converter`), Unit Converter: Length (`length-converter`)
- **Work out transit days and delivery dates across time zones**: Dates and Time: Working days (`working-days`), Dates and Time: Add or subtract days (`add-days`), Dates and Time: Time zones (`timezone-converter`)
- **Print packing slips and address labels from a list**: QR and Barcodes: Label sheet from a list (`barcode-labels`), Business Documents (`business-documents`), Mail Merge (`mail-merge`)
- **Estimate fuel costs for a route**: Everyday Money: Fuel cost (`fuel-cost-calculator`)
- **Merge carrier rate sheets, and reconcile carrier invoices and stock counts**: Excel Tools (`excel-tools`), CSV Tools (`csv-tools`), Reconcile & Match: Reconcile two tables (`reconcile-tables`), Reconcile & Match: Stock count vs system (`stock-count-reconciliation`)
- **Work out volumetric weight, CBM and container load**: Inventory and Shipping Calculators: Volumetric and chargeable weight (`volumetric-weight`), Inventory and Shipping Calculators: CBM and container load (`cbm-calculator`)

### Banking & Finance

`banking-finance` · icon `Landmark` · 12 screens · page `/industries/banking-finance/` · sensitive

> Client statements and models are confidential, and auditors ask where every file went.

- **Loan, EMI and mortgage schedules, and home-loan eligibility (FOIR, DTI)**: Loans and Interest: Loan, EMI and mortgage (`loan-calculator`), Property Calculators: Home loan affordability (`home-loan-affordability`)
- **Compound interest, CAGR, SIP and inflation**: Loans and Interest: Compound interest (`compound-interest`), Loans and Interest: CAGR (`cagr-calculator`), Loans and Interest: SIP (`sip-calculator`), Loans and Interest: Inflation (`inflation-calculator`)
- **Turn PDF statements into spreadsheets**: PDF to Excel (`pdf-to-excel`)
- **Reconcile bank statements with the books, and any two exports**: Reconcile & Match: Bank reconciliation (`bank-reconciliation`), Reconcile & Match: Reconcile two tables (`reconcile-tables`), Data Compare (`data-compare`), Excel Tools: Compare two workbooks (`xlsx-compare`)
- **Sign, verify, encrypt and password-protect documents, each statement with its own password**: PDF Security and Size: Sign with certificate (`pdf-sign-certificate`), PDF Security and Size: Verify signatures (`pdf-verify-signatures`), PDF Security and Size: Protect (`pdf-protect`), PDF Security and Size: Protect each file from a list (`pdf-protect-bulk`), File Encryption (`file-encryption`), Hash Generator: File checksum (`file-hash`)
- **Check card and national ID numbers, and mask account numbers to the last 4 digits**: ID Validator: Check card numbers (`card-number-checker`), ID Validator: Check national ID numbers (`national-id-checker`), ID Validator: Mask card, account and ID numbers (`mask-account-numbers`)
- **Convert currencies**: Currency Converter: Convert currency (`currency-converter`)
- **Validate IBAN, SWIFT/BIC, routing numbers and tax IDs, one or a list of thousands in bulk**: ID Validator: IBAN (`iban-validator`), ID Validator: BIC / SWIFT code (`bic-validator`), ID Validator: US routing number (ABA) (`aba-routing`), ID Validator: UK sort code (`uk-sort-code`), ID Validator: EU VAT number (`eu-vat-number`)

### Education

`education` · icon `GraduationCap` · 14 screens · page `/industries/education/`

> Teachers make worksheets, certificates and grades on school laptops that block installs and uploads.

- **Write papers and worksheets in LaTeX or Markdown**: LaTeX Editor (`latex-studio`), Markdown Editor (`markdown-visualizer`)
- **Print certificates for a whole class**: Certificate Generator (`certificate-generator`), Mail Merge (`mail-merge`)
- **Work out grades, GPA, CGPA to percentage and weighted averages**: GPA and CGPA: GPA calculator (`gpa-calculator`), GPA and CGPA: CGPA to percentage (`cgpa-to-percentage`), Percentages and Ratios: Weighted average (`weighted-average`), Percentages and Ratios: Percentage (`percentage-calculator`)
- **Maths helpers: fractions, quadratics, primes**: Maths: Fractions (`fraction-calculator`), Maths: Quadratic equation (`quadratic-solver`), Maths: Prime check (`prime-checker`), Scientific Calculator (`calculator`)
- **Run the classroom: pick a random student or number, timers and pomodoro**: Random: Pick from a list (`random-picker`), Random: Number (`random-number`), Clocks and Timers (`clocks`)
- **Teach and practise programming: 100 classic problems in Python or JavaScript, with tests, hints and walkthroughs**: Coding practice (`coding-practice`), Cheatsheets (`cheatsheets`)
- **Record a lesson, join the parts, add your school’s logo and subtitles**: Recorders (`recorders`), Social Video: Join videos (`video-join`), Social Video: Watermark (`video-watermark`), Subtitles (`subtitle-tools`)
- **Quizzes and flashcards**: planned. No quiz or flashcard maker yet.

### Media & Creators

`media-creators` · icon `Clapperboard` · 16 screens · page `/industries/media-creators/`

> Creators pay for five subscriptions to trim, convert, caption and resize, and upload raw footage to each.

- **Trim, join, watermark, compress and convert video**: Video Trim & Crop (`video-studio`), Video Tools (`video-tools`), Social Video: Join videos (`video-join`), Social Video: Watermark (`video-watermark`)
- **Burn in or convert subtitles**: Subtitles (`subtitle-tools`)
- **Cut and clean up audio**: Audio Cutter (`audio-studio`), Audio Editor (`audio-edit`), Audio Editor: Normalise (`normalize-audio`)
- **Thumbnails, post images and videos at each platform’s size and limits**: Social Images (`social-images`), Video Tools: Thumbnails (`video-thumbnails`), Social Video: Check for a platform (`platform-check`), Social Video: Fix for a platform (`platform-fix`), Social Video: Reframe (`video-reframe`)
- **Record your screen and webcam**: Recorders (`recorders`)
- **Tag music and podcast files**: Audio Tag Editor (`audio-tag-editor`)
- **Make GIFs from clips**: Video Tools: Video to GIF (`video-to-gif`), GIF Maker (`gif-tools`)
- **Transcribe and caption videos, and cut long ones into short vertical clips**: Auto Captions (`auto-captions`), Auto Clips (`auto-clips`)

### Real estate

`real-estate` · icon `House` · 11 screens · page `/industries/real-estate/`

> Listings, contracts and ID documents move between agents, buyers and lenders as email attachments.

- **What a buyer can afford: mortgage repayments, loan eligibility and stamp duty**: Property Calculators: Home loan affordability (`home-loan-affordability`), Loans and Interest: Loan, EMI and mortgage (`loan-calculator`), Property Calculators: Stamp duty and transfer tax (`stamp-duty-calculator`)
- **Convert areas and estimate building costs and materials**: Unit Converter: Area (`area-converter`), Property Calculators: Construction cost and materials (`construction-cost-estimator`)
- **Listing photos: resize, compress and remove location data**: Batch Images (`image-batch`), Photo Metadata: Remove metadata (`exif-remover`)
- **Fill and sign offers and leases**: Fill PDF Form (`pdf-form-filler`), PDF Studio (`pdf-workspace`)
- **Merge disclosures into one PDF small enough to email**: PDF Organise: Merge (`pdf-merge`), PDF Security and Size: Compress to a size (`pdf-compress-target`), PDF Security and Size: Compress (`pdf-compress`)
- **A QR code on the sign that opens the listing**: QR and Barcodes: QR code (`qr-generator`)
- **Run the numbers on a deal: rental yield, cap rate, DSCR and the seller's net proceeds**: Property Calculators: Rental deal analyser (`rental-property-calculator`), Property Calculators: Seller net sheet (`seller-net-sheet`)
- **Measure a floor plan**: planned. No floor-plan measuring tool yet.

### Legal services

`legal-services` · icon `Gavel` · 10 screens · page `/industries/legal-services/` · sensitive

> Client confidentiality rules out online PDF tools, yet every matter needs redaction, comparison and numbering.

- **Bates-number a production**: PDF Page Layout: Bates numbering (`pdf-bates`), PDF Organise: Merge (`pdf-merge`)
- **Redact privileged text from PDFs**: PDF Security and Size: Search and redact (`pdf-search-redact`)
- **Compare drafts**: Word Tools: Compare two documents (`docx-compare`), PDF Inspect: Compare (`pdf-compare`)
- **Make scanned exhibits searchable**: PDF OCR: Make searchable (`pdf-ocr`)
- **Strip changes, comments and metadata before documents go out**: Word Tools: Accept or reject all changes (`docx-accept-changes`), Word Tools: Remove personal metadata (`docx-remove-metadata`), PDF Security and Size: Remove metadata (`pdf-remove-metadata`)
- **Sign and verify with certificates**: PDF Security and Size: Sign with certificate (`pdf-sign-certificate`), PDF Security and Size: Verify signatures (`pdf-verify-signatures`)
- **Fill engagement letters from a client list**: Mail Merge (`mail-merge`)
- **Track time and bill it**: planned. Business Documents makes the invoice; a time tracker is planned.

### Government & Non-profit

`government-nonprofit` · icon `Building` · 12 screens · page `/industries/government-nonprofit/`

> Public bodies and charities handle sensitive records on tight budgets and locked-down PCs.

- **Redact records and anonymise datasets before a freedom-of-information or open-data release**: PDF Security and Size: Search and redact (`pdf-search-redact`), Clean and Replace: Redact private details (`text-redactor`), Anonymise Columns (`anonymise-columns`)
- **Check colour contrast for accessibility**: Colour Picker: Contrast checker (`contrast-checker`), Colour Palettes: Colour blindness check (`color-blindness-simulator`)
- **Make scanned archives searchable**: PDF OCR: Make searchable (`pdf-ocr`)
- **Thank-you letters and donation receipts from a spreadsheet**: Mail Merge (`mail-merge`), Business Documents (`business-documents`)
- **Fill and sign forms**: Fill PDF Form (`pdf-form-filler`), PDF Studio (`pdf-workspace`)
- **Encrypt files before sharing them**: File Encryption (`file-encryption`)
- **Check that a PDF is accessible (tags, reading order)**: planned. No accessible-PDF checker yet.

## The gap list

Jobs no tool does yet (`planned: true`). Each is "Coming soon" in the app and on the website, with a "Request this tool" link. The full coverage map and the ranked backlog are in [tool-coverage.md](tool-coverage.md).

| Team or industry | Job | Note |
| --- | --- | --- |
| Engineering | Check a project’s dependencies for licences and known vulnerabilities | No dependency scanner yet. The "Check a GitHub project" workflow covers repository health only. |
| Product & Design | Open Figma or Sketch files offline | No Figma or Sketch file reader yet. |
| Marketing & Content | Schedule posts to social networks | Devvy does not post for you yet: there is no social scheduler. |
| Sales | Sync deals and contacts with your CRM | No CRM connector (Salesforce, HubSpot) yet. |
| Customer Support | Keep a shared library of reply snippets | No snippets or canned-replies tool yet. |
| HR & People | Generate payslips from a payroll sheet | Mail Merge can fill a payslip template today; a payslip generator with tax rules is planned. |
| Legal & Compliance | Extract key dates and parties from a contract | No contract clause or date extractor yet. |
| IT & Admin | Bulk-create users for your directory | No Active Directory or Google Workspace import builder yet; CSV Tools can prepare the file. |
| Data & Analytics | Dashboards that refresh on a schedule | Workflows can already run on a schedule; a dashboard view of their results is planned. |
| Software & SaaS | Uptime checks and a status page | No uptime monitor yet; a scheduled workflow can call a health endpoint meanwhile. |
| Healthcare | Read HL7 and FHIR messages | No HL7 v2 viewer yet. FHIR resources are JSON and open in JSON Studio today. |
| Healthcare | Open DICOM images | No DICOM viewer yet. |
| Manufacturing | View CAD files (STEP, DXF) | No CAD viewer yet. |
| Retail & E-commerce | Validate a Shopify or Google Merchant feed | CSV Tools checks the structure; a validator with each marketplace’s rules is planned. |
| Education | Quizzes and flashcards | No quiz or flashcard maker yet. |
| Real estate | Measure a floor plan | No floor-plan measuring tool yet. |
| Legal services | Track time and bill it | Business Documents makes the invoice; a time tracker is planned. |
| Government & Non-profit | Check that a PDF is accessible (tags, reading order) | No accessible-PDF checker yet. |

## Mapping a new tool

A new screen gets its teams and industries automatically; check them, then tune:

1. **Category defaults** (`TEAM_BY_CATEGORY`, `INDUSTRY_BY_CATEGORY`): every screen in a category gets these. Keep them honest: a default should be true for nearly every tool in the category.
2. **Keyword rules** (`TEAM_KEYWORDS`, `INDUSTRY_KEYWORDS`): whole words in the screen's name, id or mode ids (`barcode`, `mortgage`, `redact`…).
3. **Overrides**: `EXTRA[id]` adds teams or industries; `ONLY[id]` replaces everything above.
4. **Jobs**: if the tool does a job a team or industry has, add its id (or the mode's id) to that job's `tools`, best first. A tool named in a job is always in that audience. If it fills a planned job, remove `planned` and the note.
5. **Engineering** follows `functions.ts`: give the tool a developer function there (category default, `KEYWORDS`, `EXTRA` or `ONLY`) and it appears in Engineering under that sub-group.

Then run `npx vitest run src/core/audiences.test.ts` in `studio/` (job ids must be real screens or modes, not aliases; workflow templates must exist; every team and industry keeps at least 5 real tools in its jobs; search keeps its existing top results), `node scripts/tools.mjs` in `website/` to refresh the site data, and regenerate this page (the lists above follow `audiences.ts`).

Map honestly: list a tool under a job only if it does that job today. When nothing does, add the job as planned with a short note rather than stretching a tool to fit.
