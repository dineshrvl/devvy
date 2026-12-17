# Navigation: Studios

The left pane used to list every screen: about 196 of them, under 17 categories. It now lists **39 Studios** instead. A Studio gathers the screens and modes for one kind of work (JSON, CSV, PDF, images…) behind one entry, with its sections as tabs inside the screen. Search stays granular: every screen, every mode and every alias is still its own result.

The model is plain data in `studio/src/core/nav.ts`; the map at the end of this page is generated from it (`npm run docs`).

## Why Studios

- **One place per job.** JSON diff, JSON to CSV, JSONPath and the formatter are all JSON work; they now sit in JSON Studio as sections (Explore, Format & validate, Query, Compare, Schema & types, Convert, Mock).
- **Converters is a hub.** Every "X to Y" conversion is in Converters, grouped by what it converts (JSON from/to, CSV & Excel, YAML & config, Documents, Images, Audio & video, Units, Number bases, Time zones, Colour, Currency). A conversion listed there by name opens there from search, even when a domain studio lists it too.
- **References, not copies.** A section points at existing screens, modes or aliases by slug. The same mode can be in several studios (JSON to CSV is in Converters, JSON Studio and CSV Studio); the tool itself is one definition. No tool code changed.
- **Nothing is lost.** Every screen and every mode is reachable from some studio. `navProblems()` checks it and `core/nav.test.ts` fails on any orphan, unknown slug, or screen owned by none or by two studios.

## The model

- **Studio**: id, name, category (plus `also` categories it is listed under), icon, description, keywords, the screens it **owns** (`tools`), and ordered **sections**.
- **Section**: id, name, items. An item is a slug: a whole screen (`json-tools`: its own mode picker shows all its modes), one mode (`json-to-csv`) or an alias of a custom screen (`json-diff` opens Diff on JSON). An item can carry its own label.
- **Ownership**: every built-in screen is owned by exactly one studio, its home. Ownership decides where a screen is listed when tools are grouped by team, industry or business function (a team lists the studios owning its screens), and which studio a whole screen opens in.

### Where a result opens (`placeOf`)

1. The studio you are in, if it lists the slug (by itself or as its whole screen): picking JSON to CSV inside JSON Studio stays in JSON Studio.
2. Converters, when it lists that exact slug.
3. The studio owning the screen, when it lists the slug or the whole screen.
4. Any studio listing the exact slug, then any listing the whole screen; a screen no studio lists whole opens on the first section with one of its modes.

Search uses rules 2 to 4 only, so the breadcrumb a result shows is where it opens: "json to csv" shows **Data › Converters › JSON from/to** and opens there with the JSON to CSV mode selected.

## Screens

- **Studio screen.** A studio tab shows the studio's sections as tabs above the tool and, when a section lists several items, those as a row of chips. Picking one switches the tool in place, inside the usual tool frame, so tool state, Bulk, Share, Favourites and Help work as before. It is not a second side panel.
- **A studio of one screen** (Regex, Cheatsheets, Workflows, Tool Builder, or any studio an edition or role leaves with one visible item) shows as that screen: no section bar, a plain row in the list.
- **VS Code editor tabs** (one tool per editor tab) show the tool without the section bar; the Tools view lists studios and their sections instead.

## Tabs: one tab per studio

Opening a screen goes to its studio's tab when there is one, and switches it to the right section and mode; a new tab is made only for a studio not open yet, or when asked (Ctrl/Cmd-click, or "open a new tab" as the click setting for a studio picked in the side panel). Inside a studio tab, sections always switch in place. So browsing all of JSON Studio is one tab, not ten.

The tab remembers each screen it has shown (`Tab.others`: mode, entry, section and a state key). Coming back to a screen restores its mode and values; custom screens that were visited stay mounted (hidden) while the tab is open and keep their state under their own key (`Tab.key`), so two screens in one tab never share state. Collections, "Open in a new editor tab" and the v1 tab state use that key. A duplicated tab copies only the screen on show.

Tabs saved before studios, and tabs made by collections, workflows or editor seeds, carry no studio: their studio is derived from what they show (`tabStudio`), so they join their studio from the first switch.

## Search

- The Palette (Ctrl/Cmd-K) and the side panel's filter search every screen, mode and alias, as before. Each result shows where it lives: "Studio › Section" beside it, and its category (or business functions in an edition) on the right.
- Ranking: an exact mode name first, then a screen of that name, then the rest as before; studios come after every screen and mode (a studio named like one of its own screens, such as PDF Studio, is not listed twice).
- Picking a result opens its studio with the section and mode selected, and opens its category and studio in the side panel so you can see where it is. The side panel's filter clears so the list shows that place.

## Side panel

- **Category** (the default): category ▸ studio ▸ sections. A studio row opens the studio (its open tab, or a new one at its first section); its chevron shows the sections, and a section opens that section. The studio and section on show are highlighted.
- **Team / Industry**: each team or industry lists the studios owning its screens (Engineering's sub-groups too).
- **Favourites and Recent**: unchanged; a starred mode is listed as that mode, with its "Studio › Section".
- **Company editions with business functions**: function ▸ category ▸ studio, the studios computed from the function's tools. Hidden tools never appear; a studio left with one visible item shows as that item; an edition's own tools (owned by no studio) are listed as screens.

## Deep links

- `?tool=<slug>`: any screen, mode or alias, opened in its studio with its section selected (unchanged for existing links).
- `?tool=<screen>&mode=<mode>`: that mode of the screen.
- `?studio=<id>&section=<id>`: a studio at a section (its first item); without `section`, the studio's first section.
- `&bulk=1` still opens Bulk.

## VS Code

The Tools view uses the same model through the headless registry (`nav()` in `studio/src/headless`): category ▸ studio ▸ section, a section with several items expanding to them; a studio of one screen is that screen's row. Grouping by team, industry and business function works as in the app. Older cores without `nav()` keep the screen list.

## Website

Tool pages stay one per screen and mode (they bring the search traffic). When `tools.json` carries studio data, a page shows its "Studio › Section" breadcrumb and an "Open in <Studio>" link (`?tool=…`), and the tools index groups by studio.

## Genuine merges

None of the screens were merged in this change: the navigation layer gives one place per job without touching tool code, and merging screens changes saved tabs, workflow steps and collections. Candidates, for later, with the alias mechanism used before (old ids become aliases or mode ids; `movedTab` moves saved tabs):

| Screens | Why | Risk |
|---|---|---|
| Key and Secret Generators (`key-generators`) into Password and Key Generators (`secure-generators`) | `secret-generator` repeats `random-hex` and `random-base64` | Low: mode ids unchanged, old screen id as an alias |
| Timestamps (`timestamp-tools`) into Dates and Time (`dates-time`) | `timestamp-converter` overlaps `iso-8601-formatter` | Low |
| JSON Compare, Smart JSON Diff and Diff's JSON flavour | three JSON diffs | Medium: v1 screens with saved items |
| Repayment Calculator and Loans | a v1 screen kept until its saved items migrate | Medium |
| Cron Manager's editor and Cron Helper | audit | Medium |

Until then each pair sits side by side in one section of its studio, so the overlap costs one click, not a hunt.

Done in the tool quality pass (December 2026), each old id still opening its new home (`studio/src/core/legacyIds.ts`): Colour Tools into Colour Picker (`colour-picker`); Tone and Noise into Sound Generators (`sound-generators`); Mock Data into Data Generator (`data-generator`); the Markdown editor into one Markdown Editor (`markdown-visualizer`), with Mermaid; JSON Tree View into JSON Studio (`json-explorer`); Webcam Photo removed (Recorders, `recorders`, records the camera).

## Map

<!-- nav-map:start -->

### Developer

**Encode & Decode** `encode`: Base64, hex, URL and HTML encoding, number bases and characters.

Owns: `encoders`, `number-bases`, `url-tools`

| Section | Items |
|---|---|
| Base64, hex & more (`encode`) | Encode & Decode `encoders` |
| URLs (`url`) | URL Tools `url-tools` |
| Number bases & characters (`numbers`) | Number Bases & Characters `number-bases` |

**Code & Web** `code`: Playground, HTTP request code, Git helpers, versions, browser and keyboard, LLM tokens.

Owns: `code-playground`, `request-code`, `git-helpers`, `semver-tools`, `browser-tools`, `key-events`, `llm-token-counter`

| Section | Items |
|---|---|
| Playground (`playground`) | HTML, CSS, JS, TypeScript and React Playground `code-playground` |
| HTTP request code (`http`) | HTTP Request Code `request-code` |
| Git (`git`) | .gitignore Generator `git-helpers` |
| Versions (`versions`) | Semantic Versions `semver-tools` |
| Browser & keyboard (`browser`) | User-Agent Parser `browser-tools`, Keyboard Tester `key-events` |
| LLM tokens (`tokens`) | LLM Token Counter `llm-token-counter` |

**Regex** `regex`: Test, explain and reuse regular expressions.

Owns: `regex-studio`

| Section | Items |
|---|---|
| Regex (`regex`) | Regex `regex-studio` |

**Cheatsheets & Practice** `cheatsheets`: Searchable, runnable cheatsheets, and 100 interview problems with tests, hints and solutions.

Owns: `cheatsheets`, `coding-practice`

| Section | Items |
|---|---|
| Cheatsheets (`cheatsheets`) | Cheatsheets `cheatsheets` |
| Coding practice (`practice`) | Coding practice `coding-practice` |

**Diff & Compare** `compare` (also under Data): Compare text, code, JSON, tables, documents, files, images and lists.

Owns: `diff-tool`, `code-compare`, `data-compare`, `image-compare-view`

| Section | Items |
|---|---|
| Text (`text`) | Diff `diff-tool` |
| Code (`code`) | Code Compare `code-compare` |
| JSON (`json`) | JSON diff `json-diff`, Smart JSON Diff `smart-json-diff`, JSON Compare `json-compare` |
| Tables (`tables`) | Data Compare `data-compare`, Compare two workbooks `xlsx-compare` |
| Documents (`documents`) | Compare two documents `docx-compare`, Compare `pdf-compare` |
| Files (`files`) | Compare two files `file-compare` |
| Images (`images`) | Image Compare `image-compare-view` |
| Lists (`lists`) | Compare two lists `compare-lists` |

**Generators** `generators`: IDs, mock data, passwords and keys, lorem ipsum, random values and placeholder images.

Owns: `id-generators`, `data-generator`, `random-tools`, `lorem-ipsum`

| Section | Items |
|---|---|
| IDs & strings (`ids`) | ID and String Generators `id-generators` |
| Mock data (`mock`) | Data Generator `data-generator`, JSON from a template `mock-json` |
| Passwords & keys (`passwords`) | Password and Key Generators `secure-generators`, Key and Secret Generators `key-generators` |
| Lorem ipsum (`lorem`) | Lorem Ipsum `lorem-ipsum` |
| Random (`random`) | Random `random-tools` |
| Placeholder images (`placeholder`) | Placeholder image `placeholder-image` |

**Format & Minify** `formatters`: Format, validate and minify JSON, YAML, XML, HTML, CSS, JavaScript, SQL and Markdown.

Owns: `web-code`, `yaml-xml`

| Section | Items |
|---|---|
| HTML, CSS & JS (`web`) | HTML, CSS & JavaScript `web-code` |
| YAML & XML (`yaml-xml`) | YAML & XML `yaml-xml` |
| JSON (`json`) | Format `json-formatter`, Minify `json-minifier`, Validate `json-validator` |
| SQL (`sql`) | Format `sql-formatter`, Minify `sql-minifier` |
| Markdown (`markdown`) | Format Markdown `markdown-formatter` |
| CSV (`csv`) | Format `csv-formatter` |

### Data

**Converters** `converters` (also under Utilities, Developer): Convert between formats: any file in one place, or JSON, CSV, Excel, YAML, documents, images, media, units, number bases and time zones.

Owns: `units`, `convert-anything`

| Section | Items |
|---|---|
| Any format (`anything`) | Convert Anything `convert-anything` |
| JSON from/to (`json`) | JSON to CSV `json-to-csv`, CSV to JSON `csv-to-json`, YAML and JSON `yaml-json`, Config converter `config-convert`, JSON to Excel `json-to-xlsx`, Excel to JSON `xlsx-to-json`, JSON to SQL `json-to-sql`, JSON to types `json-to-typescript` |
| CSV & Excel (`csv`) | Change separator `csv-delimiter-converter`, CSV or TSV to Excel `csv-to-xlsx`, Excel to CSV `xlsx-to-csv`, Excel Convert `excel-convert` |
| YAML & config (`yaml`) | YAML and JSON `yaml-json`, Config converter `config-convert` |
| Documents (`documents`) | Word Convert `word-convert`, PowerPoint Convert `powerpoint-convert`, PDF Convert `pdf-convert`, Office to PDF (batch) `office-to-pdf-batch`, PDF to Excel `pdf-to-excel`, Markdown to HTML `markdown-to-html`, HTML to Markdown `html-to-markdown`, Markdown to PDF `markdown-to-pdf`, HTML to PDF `html-to-pdf`, Ebook Converter `ebook-converter`, Email Converter `email-convert`, Contacts & Calendar `contacts-calendar` |
| Images (`images`) | Image Converter `image-converter`, SVG to PNG `svg-to-png`, Image to Base64 `image-to-base64` |
| Audio & video (`media`) | Convert format `video-converter`, Convert format `audio-converter`, Video to GIF `video-to-gif`, SRT / VTT converter `subtitle-converter` |
| Units (`units`) | Unit Converter `units` |
| Number bases (`numbers`) | Number base converter `number-base-converter`, Text to codes `text-to-codes`, Roman numerals `roman-numerals`, Number to words `number-to-words` |
| Time zones & timestamps (`time`) | Timestamp converter `timestamp-converter`, Time zones `timezone-converter` |
| Colour (`colour`) | Shades and tokens `color-tools` |
| Currency (`currency`) | Convert currency `currency-converter` |

**JSON Studio** `json`: Everything JSON in one place: explore, format and validate, query, compare, schema and types, convert and mock.

Owns: `json-explorer`, `json-tools`, `json-convert`, `json-filter`, `json-aggregator`, `json-path-finder`, `smart-json-diff`, `json-compare`

| Section | Items |
|---|---|
| Explore (`explore`) | JSON Studio `json-explorer` |
| Format & validate (`format`) | JSON Formatter `json-tools` |
| Query (`query`) | JSONPath and JMESPath query `json-path`, JSON Filter `json-filter`, JSON Path `json-path-finder`, Extract `json-path-extract`, JSON Aggregator `json-aggregator` |
| Compare (`compare`) | JSON diff `json-diff`, Smart JSON Diff `smart-json-diff`, JSON Compare `json-compare` |
| Schema & types (`schema`) | JSON Schema `json-schema`, JSON to types `json-to-typescript` |
| Convert (`convert`) | JSON to CSV `json-to-csv`, CSV to JSON `csv-to-json`, YAML and JSON `yaml-json`, Config converter `config-convert`, JSON to SQL `json-to-sql`, JSON to Excel `json-to-xlsx`, Excel to JSON `xlsx-to-json` |
| Mock (`mock`) | JSON from a template `mock-json` |

**CSV Studio** `csv`: Edit, clean, transform, analyse, chart, anonymise and convert CSV files.

Owns: `csv-grid`, `csv-tools`, `csv-charts`, `anonymise-columns`, `data-statistics`

| Section | Items |
|---|---|
| Edit (`edit`) | CSV Studio `csv-grid` |
| Clean & validate (`clean`) | Format `csv-formatter`, Validate `csv-validator`, Clean `csv-cleaner`, Duplicates `csv-duplicates`, Missing values `csv-missing` |
| Transform (`transform`) | Sort and filter `csv-sort-filter`, Merge columns `csv-merge-columns`, Split a column `csv-split-column`, Join two files `csv-join`, Change separator `csv-delimiter-converter` |
| Analyse & chart (`analyse`) | Analyse columns `csv-analyzer`, CSV Chart `csv-charts`, Statistics `data-statistics` |
| Convert (`convert`) | CSV to JSON `csv-to-json`, JSON to CSV `json-to-csv`, Change separator `csv-delimiter-converter`, CSV to SQL `csv-to-sql`, CSV or TSV to Excel `csv-to-xlsx` |
| Anonymise (`anonymise`) | Anonymise Columns `anonymise-columns` |
| Compare (`compare`) | Data Compare `data-compare` |
| Mock (`mock`) | JSON from a template `mock-json` |

**Data Science** `data-science`: pandas DataFrames, SQL over files with DuckDB, data profiles and Jupyter notebooks, without installing Python.

Owns: `dataframe-studio`, `sql-on-files`, `data-profiler`, `notebook-viewer`

| Section | Items |
|---|---|
| DataFrames (pandas) (`dataframes`) | DataFrame Studio `dataframe-studio` |
| SQL on files (DuckDB) (`sql`) | SQL on Files `sql-on-files` |
| Profile (`profile`) | Data Profiler `data-profiler` |
| Notebooks (`notebooks`) | Notebook Viewer `notebook-viewer` |

**SQL & Databases** `sql`: Query databases, format and minify SQL, and turn data into INSERT statements.

Owns: `database-studio`, `sql-tools`

| Section | Items |
|---|---|
| Database (`database`) | Database Studio `database-studio` |
| SQL (`sql`) | SQL `sql-tools` |
| From data (`from-data`) | CSV to SQL `csv-to-sql`, JSON to SQL `json-to-sql`, Excel to SQL `xlsx-to-sql` |

### Text

**Text Studio** `text`: Clean and replace, lines, case, counts, extract, fancy text and lorem ipsum.

Owns: `clean-replace`, `line-tools`, `case-tools`, `text-statistics`, `text-extractors`, `fancy-text`

| Section | Items |
|---|---|
| Clean & replace (`clean`) | Clean and Replace `clean-replace` |
| Lines (`lines`) | Line Tools `line-tools` |
| Case (`case`) | Case Converter `case-tools` |
| Count & analyse (`count`) | Text Statistics `text-statistics` |
| Extract (`extract`) | Extract from Text `text-extractors` |
| Fancy text (`fancy`) | Fancy Text `fancy-text` |
| Lorem ipsum (`lorem`) | Lorem Ipsum `lorem-ipsum` |
| From files (`from-files`) | PDF to text `pdf-to-text` |

**Markdown & Diagrams** `markdown`: Write and preview Markdown, convert it, draw Mermaid diagrams and typeset LaTeX.

Owns: `markdown-visualizer`, `markdown-tools`, `mermaid-studio`, `latex-studio`

| Section | Items |
|---|---|
| Editor (`editor`) | Markdown Editor `markdown-visualizer` |
| Convert (`convert`) | Markdown Tools `markdown-tools` |
| Diagrams (`diagrams`) | Mermaid Diagram `mermaid-studio` |
| LaTeX (`latex`) | LaTeX Editor `latex-studio` |

### API

**API Studio** `api`: Call REST and gRPC APIs, mock them, catch the mail they send, test from OpenAPI, read HAR files and record UI flows.

Owns: `rest-api-tester`, `grpc-tester`, `mock-api`, `mail-catcher`, `openapi-to-tests`, `swagger-payload-builder`, `har-tools`, `ui-recorder`

| Section | Items |
|---|---|
| API client (`client`) | API Client `rest-api-tester` |
| gRPC (`grpc`) | gRPC Tester `grpc-tester` |
| Mock API (`mock`) | Mock API `mock-api` |
| Mail catcher (`mail`) | Mail Catcher `mail-catcher` |
| OpenAPI (`openapi`) | OpenAPI to Test Cases `openapi-to-tests`, Swagger Payload Builder `swagger-payload-builder` |
| HAR (`har`) | HAR Viewer `har-tools` |
| UI recorder (`record`) | UI Recorder `ui-recorder` |
| Request code (`code`) | HTTP Request Code `request-code` |

### DevOps

**DevOps Studio** `devops`: Run scripts and code, SSH, Docker, logs and streams, S3, scheduled jobs and connections.

Owns: `shell-executor`, `code-executor`, `ssh-commands`, `ssh-config`, `ssh-keys`, `ssh-host-files`, `ssh-runner`, `sftp-browser`, `ssh-diagnostics`, `docker-ui`, `kafka-topic-viewer`, `filebeat-viewer`, `vector-viewer`, `s3-visualizer`, `cron-manager`, `devvy-connections`

| Section | Items |
|---|---|
| Run code (`run`) | Shell Script Executor `shell-executor`, Code Executor `code-executor` |
| SSH commands (`ssh`) | SSH Command Builder `ssh-commands` |
| SSH config & keys (`ssh-files`) | SSH Config Tools `ssh-config`, SSH Key Inspector `ssh-keys`, SSH Host Files `ssh-host-files` |
| SSH servers (`ssh-servers`) | SSH Multi-host Runner `ssh-runner`, SSH File Browser `sftp-browser`, SSH Connection Test `ssh-diagnostics` |
| Containers (`containers`) | Docker UI `docker-ui` |
| Logs & streams (`streams`) | Kafka Topic Viewer `kafka-topic-viewer`, Filebeat Viewer `filebeat-viewer`, Vector Viewer `vector-viewer` |
| Storage (`storage`) | S3 Visualizer `s3-visualizer` |
| Scheduled jobs (`jobs`) | Cron Manager `cron-manager`, Cron Helper `cron-studio` |
| Connections (`connections`) | Connections `devvy-connections` |

**Network Studio** `network`: Subnets and IPs, speed test, HTTP timing, availability and SLAs, diagnostics, test results, packets and captures, links and RF.

Owns: `network-calc`, `speed-test`, `http-timing`, `availability`, `network-diagnostics`, `network-test-results`, `packet-tools`, `pcap-viewer`, `link-calculators`, `network-simulators`, `rf-link`

| Section | Items |
|---|---|
| IP & subnets (`ip`) | Network Calculators `network-calc` |
| Speed test (`speed`) | Internet Speed Test `speed-test` |
| HTTP timing (curl) (`http-timing`) | HTTP Timing (curl) `http-timing` |
| Availability & SLA (`sla`) | Availability `availability` |
| Diagnostics (`diagnose`) | Network Diagnostics `network-diagnostics` |
| Test results (`results`) | Network Test Results `network-test-results` |
| Packets & captures (`packets`) | Packet & Checksum Tools `packet-tools`, Packet Capture Viewer `pcap-viewer` |
| Links & throughput (`links`) | Link & Transport Calculators `link-calculators`, Network Simulators `network-simulators` |
| RF & satellite (`rf`) | RF & Satellite Link `rf-link` |

### Sheets & Office

**Sheets & Excel** `sheets`: View, clean, merge and convert spreadsheets; Google Sheets; tables from PDFs.

Owns: `sheet-vue`, `excel-viewer`, `excel-tools`, `excel-convert`, `google-sheets`, `pdf-to-excel`

| Section | Items |
|---|---|
| SheetVue (`sheetvue`) | SheetVue `sheet-vue` |
| View (`view`) | Excel Viewer `excel-viewer` |
| Excel tools (`tools`) | Excel Tools `excel-tools` |
| Convert (`convert`) | Excel Convert `excel-convert` |
| Google Sheets (`google`) | Google Sheets `google-sheets` |
| From PDF (`from-pdf`) | PDF to Excel `pdf-to-excel` |

**Word & Documents** `word`: View, edit, convert and inspect Word files and the other document formats (ODT, RTF, older .doc, Pages); mail merge and certificates; emails, mailboxes, contacts and calendars; read and make ebooks.

Owns: `word-viewer`, `word-tools`, `word-convert`, `mail-merge`, `certificate-generator`, `office-inspector`, `office-to-pdf-batch`, `resume-builder`, `epub-reader`, `ebook-converter`, `email-convert`, `contacts-calendar`

| Section | Items |
|---|---|
| View (`view`) | Word Viewer `word-viewer` |
| Résumé & cover letter (`resume`) | Résumé and CV Builder `resume-builder` |
| Word tools (`tools`) | Word Tools `word-tools` |
| Convert (`convert`) | Word Convert `word-convert`, Office to PDF (batch) `office-to-pdf-batch` |
| Mail merge (`merge`) | Mail Merge `mail-merge`, Certificate Generator `certificate-generator` |
| Email, contacts & calendars (`email`) | Email Converter `email-convert`, Contacts & Calendar `contacts-calendar` |
| Inspect (`inspect`) | Office File Inspector `office-inspector` |
| Ebooks (`ebooks`) | EPUB Reader `epub-reader`, Ebook Converter `ebook-converter` |

**PowerPoint** `slides`: View, organise, edit and convert presentations.

Owns: `powerpoint-viewer`, `powerpoint-slides`, `powerpoint-tools`, `powerpoint-convert`

| Section | Items |
|---|---|
| View (`view`) | PowerPoint Viewer `powerpoint-viewer` |
| Organise slides (`organise`) | Slide Organiser `powerpoint-slides` |
| PowerPoint tools (`tools`) | PowerPoint Tools `powerpoint-tools` |
| Convert (`convert`) | PowerPoint Convert `powerpoint-convert` |

### Security

**Hash & Crypto** `crypto`: Hashes, JWT, passwords and keys, certificates, 2FA codes, SAML and encryption.

Owns: `hashing`, `jwt-tools`, `secure-generators`, `key-generators`, `ssl-cert-generator`, `totp`, `saml-tools`, `text-encryption`

| Section | Items |
|---|---|
| Hash (`hash`) | Hash Generator `hashing` |
| JWT (`jwt`) | JWT `jwt-tools` |
| Passwords & keys (`passwords`) | Password and Key Generators `secure-generators`, Key and Secret Generators `key-generators` |
| Certificates (`certs`) | SSL Certificate Generator `ssl-cert-generator` |
| 2FA codes (`totp`) | TOTP Authenticator Codes `totp` |
| SAML (`saml`) | SAML Decoder `saml-tools` |
| Encrypt (`encrypt`) | Encrypt Text `text-encryption`, File Encryption `file-encryption` |

**Email & Privacy** `privacy`: Email authentication records and headers, photo metadata, card and ID checks, redaction.

Owns: `email-tools`, `photo-metadata`

| Section | Items |
|---|---|
| Email security (`email`) | Email Tools `email-tools`, Email Converter `email-convert` |
| Photo metadata (`metadata`) | Photo Metadata `photo-metadata`, Remove metadata `exif-remover` |
| Cards & IDs (`ids`) | Check card numbers `card-number-checker`, Check national ID numbers `national-id-checker`, Mask card, account and ID numbers `mask-account-numbers` |
| Redact & scan (`redact`) | Redact private details `text-redactor`, Find secrets and tokens `secret-scanner`, Search and redact `pdf-search-redact` |

### Images

**Image Studio** `image`: Edit, resize, crop and redact, compress, convert, filter, remove backgrounds and batch images.

Owns: `photo-editor-view`, `image-transformer`, `image-markup`, `image-compressor`, `image-converter`, `image-filter-lab`, `background-remover`, `background-keyer`, `image-joiner`, `image-batch`, `image-annotator`

| Section | Items |
|---|---|
| Photo editor (`edit`) | Photo Editor `photo-editor-view` |
| Resize & rotate (`resize`) | Resize and Rotate `image-transformer` |
| Crop, redact & text (`markup`) | Crop, Redact, Text and Watermark `image-markup`, Add caption `add-caption` |
| Compress (`compress`) | Image Compressor `image-compressor` |
| Convert (`convert`) | Image Converter `image-converter` |
| Filters (`filters`) | Image Filters `image-filter-lab` |
| Background (`background`) | Remove Background `background-remover`, Colour Key and Signature `background-keyer` |
| Combine & split (`combine`) | Combine and Split `image-joiner` |
| Batch (`batch`) | Batch Images `image-batch` |
| Metadata (`metadata`) | View and edit metadata `exif-viewer`, Remove metadata `exif-remover` |

**Image Maker** `image-maker`: Collages, memes, screenshots, mockups, icons and placeholders, passport photos, pixel art and GIFs.

Owns: `screenshot-beautifier`, `device-mockups`, `image-generators`, `passport-photo`, `pixel-art-editor`, `gif-tools`, `collage-maker`, `meme-maker`

| Section | Items |
|---|---|
| Design Studio (`design`) | Design Studio `design-studio` |
| Collage (`collage`) | Collage Maker `collage-maker` |
| Meme (`meme`) | Meme Maker `meme-maker` |
| Screenshots (`screenshot`) | Screenshot Studio `screenshot-beautifier` |
| Mockups & frames (`mockups`) | Mockups and Frames `device-mockups` |
| Icons & placeholders (`generate`) | Image Generators `image-generators` |
| Passport photo (`passport`) | Passport Photo Maker `passport-photo` |
| Pixel art (`pixel`) | Pixel Art Maker `pixel-art-editor` |
| GIF (`gif`) | GIF Maker `gif-tools` |

### PDF

**PDF Studio** `pdf`: View and edit, organise, page layout, security and size, convert, forms, OCR and inspect.

Owns: `pdf-workspace`, `pdf-organise`, `pdf-layout`, `pdf-security`, `pdf-convert`, `pdf-form-filler`, `pdf-form-data`, `pdf-ocr-tools`, `pdf-ocr-languages`, `image-to-text`, `pdf-inspect`, `doc-scanner`

| Section | Items |
|---|---|
| View & edit (`edit`) | PDF Studio `pdf-workspace` |
| Scan (`scan`) | Document Scanner `doc-scanner` |
| Organise (`organise`) | PDF Organise `pdf-organise` |
| Page layout (`layout`) | PDF Page Layout `pdf-layout` |
| Security & size (`security`) | PDF Security and Size `pdf-security` |
| Convert (`convert`) | PDF Convert `pdf-convert` |
| Forms (`forms`) | Fill PDF Form `pdf-form-filler`, PDF Form Data `pdf-form-data` |
| OCR (`ocr`) | Image to Text `image-to-text`, PDF OCR `pdf-ocr-tools`, OCR Languages `pdf-ocr-languages` |
| Inspect (`inspect`) | PDF Inspect `pdf-inspect` |

### Audio & Video

**Audio Studio** `audio`: Cut and join, effects and conversion, analysis, tags, tones and sounds.

Owns: `audio-studio`, `audio-edit`, `audio-analyse`, `audio-tag-editor`, `sound-generators`

| Section | Items |
|---|---|
| Cut & join (`cut`) | Audio Cutter `audio-studio` |
| Effects & convert (`edit`) | Audio Editor `audio-edit` |
| Analyse (`analyse`) | Audio Analyser `audio-analyse` |
| Tags (`tags`) | Audio Tag Editor `audio-tag-editor` |
| Tones & sounds (`generate`) | Tone and noise `tone-and-noise`, Sound Generators `sound-generators` |
| Record (`record`) | Voice recorder `voice-recorder` |

**Video Studio** `video`: Trim and crop, convert and edit, social video, captions and subtitles, clips and recording.

Owns: `video-studio`, `video-tools`, `social-video`, `auto-captions`, `subtitle-tools`, `auto-clips`, `recorders`, `teleprompter`

| Section | Items |
|---|---|
| Trim & crop (`trim`) | Video Trim & Crop `video-studio` |
| Convert & edit (`tools`) | Video Tools `video-tools` |
| Social video (`social`) | Social Video `social-video` |
| Captions & subtitles (`captions`) | Auto Captions `auto-captions`, Subtitles `subtitle-tools` |
| Clips (`clips`) | Auto Clips `auto-clips` |
| Record (`record`) | Recorders `recorders` |
| Teleprompter (`prompter`) | Teleprompter `teleprompter` |

### Files

**Files Studio** `files`: Archives, file inspection, folders, encryption, batch renaming and cloud files.

Owns: `zip-tools`, `file-inspection`, `folder-analysis`, `file-encryption`, `batch-file-tools`, `cloud-files`

| Section | Items |
|---|---|
| Archives (`archives`) | Archives (ZIP, 7z, RAR, TAR) `zip-tools` |
| Inspect (`inspect`) | File Inspector `file-inspection`, Office File Inspector `office-inspector` |
| Folders (`folders`) | Folder Analyzer `folder-analysis` |
| Encrypt (`encrypt`) | File Encryption `file-encryption` |
| Batch (`batch`) | Batch Tools `batch-file-tools` |
| Compare (`compare`) | Compare two files `file-compare` |
| Cloud files (`cloud`) | Cloud Files `cloud-files` |

### Design

**Colour** `colour` (also under Developer): Pick, convert and check colours; palettes.

Owns: `colour-picker`, `colour-palettes`

| Section | Items |
|---|---|
| Picker (`picker`) | Colour Picker `colour-picker` |
| Shades & contrast (`convert`) | Shades and tokens `color-tools`, Contrast checker `contrast-checker` |
| Palettes (`palettes`) | Colour Palettes `colour-palettes` |

**Design** `web-design` (also under Social): Design Studio for posters, posts, invitations, cards and slides; CSS generators, units and layout, typography, backgrounds and SVG.

Owns: `design-studio`, `css-generators`, `css-units`, `type-layout`, `background-images`, `svg-studio`

| Section | Items |
|---|---|
| Design Studio (`studio`) | Design Studio `design-studio` |
| CSS generators (`css`) | CSS Generators `css-generators` |
| Units & layout (`units`) | CSS Units and Layout `css-units` |
| Typography (`type`) | Typography and Layout `type-layout` |
| Backgrounds (`backgrounds`) | Backgrounds and Textures `background-images` |
| SVG (`svg`) | SVG Tools `svg-studio` |

### Utilities

**Calculators** `calculators`: Scientific calculator, maths, percentages, statistics, grades and fitness.

Owns: `calculator`, `maths-tools`, `percent-ratio`, `grades`, `body-fitness`

| Section | Items |
|---|---|
| Scientific (`scientific`) | Scientific Calculator `calculator` |
| Maths (`maths`) | Maths `maths-tools` |
| Percentages & ratios (`percent`) | Percentages and Ratios `percent-ratio` |
| Statistics (`stats`) | Statistics `data-statistics` |
| Grades (`grades`) | GPA and CGPA `grades` |
| Body & fitness (`fitness`) | Body and Fitness `body-fitness` |

**Money** `money`: Loans and interest, everyday money and currency.

Owns: `loans-interest`, `repayment-calculator`, `everyday-money`, `currency-tools`

| Section | Items |
|---|---|
| Loans & interest (`loans`) | Loans and Interest `loans-interest`, Repayment Calculator `repayment-calculator` |
| Everyday money (`everyday`) | Everyday Money `everyday-money` |
| Currency (`currency`) | Currency Converter `currency-tools` |

**Time & Date** `time` (also under Developer): Dates, timestamps, time zones, cron schedules, clocks and timers.

Owns: `dates-time`, `timestamp-tools`, `cron-studio`, `clocks`

| Section | Items |
|---|---|
| Dates (`dates`) | Dates and Time `dates-time` |
| Timestamps (`timestamps`) | Timestamps `timestamp-tools` |
| Cron (`cron`) | Cron Helper `cron-studio` |
| Clocks & timers (`clocks`) | Clocks and Timers `clocks` |

**QR & Barcodes** `codes`: Make and scan QR codes and barcodes.

Owns: `codes`, `qr-reader`

| Section | Items |
|---|---|
| Make (`make`) | QR and Barcodes `codes` |
| Scan (`scan`) | QR Scanner `qr-reader` |

### Business

**Business Documents** `business-docs`: Invoices, quotes, receipts and more; email signatures; mail merge and certificates.

Owns: `business-documents`, `email-signature`, `card-maker`

| Section | Items |
|---|---|
| Documents (`documents`) | Business Documents `business-documents` |
| Cards & menus (`cards`) | Visiting Cards and Menus `card-maker` |
| Email signature (`signature`) | Email Signature Generator `email-signature` |
| Mail merge (`merge`) | Mail Merge `mail-merge`, Certificate Generator `certificate-generator` |

**Finance & Accounting** `finance`: Reconciliation, ageing, payroll and TDS, depreciation, bank and tax IDs, budgets and margins.

Owns: `reconcile`, `ageing-report`, `payroll`, `tds-india`, `depreciation`, `id-validators`, `business-calculators`

| Section | Items |
|---|---|
| Reconcile & match (`reconcile`) | Reconcile & Match `reconcile` |
| Ageing (`ageing`) | AR & AP Ageing `ageing-report` |
| Payroll & TDS (`payroll`) | Salary and Payroll `payroll`, TDS Calculator (India) `tds-india` |
| Depreciation (`depreciation`) | Depreciation `depreciation` |
| Bank & tax IDs (`ids`) | ID Validator `id-validators` |
| Margins & break-even (`margins`) | Business Calculators `business-calculators` |

**Sales & Operations** `sales-ops`: Marketing maths, contact lists, surveys, inventory and shipping, quality and property.

Owns: `marketing-calculators`, `contact-cleaner`, `survey-scores`, `inventory-shipping`, `quality-tools`, `property-calculators`

| Section | Items |
|---|---|
| Marketing (`marketing`) | Marketing Calculators `marketing-calculators` |
| Contact lists (`contacts`) | Contact List Cleaner `contact-cleaner`, Contacts & Calendar `contacts-calendar` |
| Surveys (`surveys`) | Survey Scores (NPS, CSAT, CES) `survey-scores` |
| Inventory & shipping (`inventory`) | Inventory and Shipping Calculators `inventory-shipping` |
| Quality & SPC (`quality`) | Quality and SPC `quality-tools` |
| Property (`property`) | Property Calculators `property-calculators` |

### Social

**Social Studio** `social`: Social images, thumbnails, grids and carousels, and post text.

Owns: `social-images`, `post-splitter`, `social-text`

| Section | Items |
|---|---|
| Images (`images`) | Social Images `social-images` |
| Grid & carousel (`split`) | Grid and Carousel Splitter `post-splitter` |
| Text (`text`) | Social Text `social-text` |

### Workflows

**Workflows** `workflows`: Chain tools into workflows.

Owns: `workflows`

| Section | Items |
|---|---|
| Workflows (`workflows`) | Workflows `workflows` |

### My Tools

**Tool Builder** `tool-builder`: Build your own tools.

Owns: `tool-builder`, `marketplace`

| Section | Items |
|---|---|
| Tool Builder (`builder`) | Tool Builder `tool-builder` |
| Marketplace (`marketplace`) | Marketplace `marketplace` |

<!-- nav-map:end -->
