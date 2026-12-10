# Tool audit

Every screen and mode in Devvy Studio, scored and given a verdict (December 2026). 196 screens and 666 modes after the changes below; 5 screens were merged or removed. Generated from the registry, the test sources and the verdicts written for this audit; re-score after large changes.

> **Since then:** the tool quality pass (December 2026) merged and removed more: 188 screens (185 listed) and 643 modes. Many ids below are now aliases or open another screen; [`studio/src/core/legacyIds.ts`](../studio/src/core/legacyIds.ts) lists where each removed id goes. This audit is kept as it was scored.

## How the score works

Each mode scores 0 to 5, one point for each of:

- **Help**: a plain-language summary of what it does.
- **Example**: a worked input and output (or, for generators with no input, notes that say what comes out).
- **Defaults**: a sample input, so the mode shows a result the moment it opens (or no typed input is needed).
- **Correctness**: the mode is exercised by name in a unit test.
- **Completeness**: steps or notes that cover limits, errors and edge cases.

**Value** is how many everyday jobs in [teams-and-industries.md](teams-and-industries.md) (studio/src/core/audiences.ts) name the screen or one of its modes: High is three or more, or one of the most used developer screens; Medium one or two; Low none. Low value is not a verdict on its own: many Low screens serve one team well.

A screen's score is the mean over its modes (custom screens: help, steps, notes, tests and an example or detailed notes), plus 0.5 for a workbench screen with its own help, capped at 5. Value is judged separately in the verdict: a high score does not save a duplicate, and a low score does not condemn a useful tool. Export is not scored: every workbench result can be copied and downloaded, and custom screens were checked by hand.

Verdicts: **keep** (good as it is, small polish listed), **boost** (improved in this audit, or next in line), **consolidate** (overlaps another screen; merge planned), **remove** (merged into another screen, old ids still work).

## Summary

| Verdict | Screens |
|---|---:|
| keep | 164 |
| boost | 21 |
| consolidate | 11 |
| remove | 5 |

Boosted in this audit: 12 (`csv-tools`, `json-tools`, `yaml-xml`, `case-tools`, `cheatsheets`, `diff-tool`, `id-generators`, `hashing`, `jwt-tools`, `secure-generators`, `lorem-ipsum`, `text-statistics`). Next in line for a boost (score under 3.5): 9 (`id-validators`, `svg-studio`, `llm-token-counter`, `network-test-results`, `pcap-viewer`, `background-keyer`, `image-filter-lab`, `device-mockups`, `office-to-pdf-batch`).

The boosts were chosen by likely use, not by score: the most used screens were already strong, so the gains there are missing worked examples, a JSON repair offer, an exact-length Lorem Ipsum and merged duplicates. Screens with a score under 3.5 mostly lack worked examples and tests for some modes; they are next.

## Removed or merged

Old ids stay as aliases or mode ids, so deep links (`?tool=`), favourites, recents, saved tabs, collection items, workflow steps and share links keep working; saved tabs and collection items move to the screen that took over, in the same mode with the same values. On the website the old tool pages become alias pages whose canonical is the new screen.

| Old screen | Now | Old ids | Why |
|---|---|---|---|
| Developer Reference (`dev-reference`) | `cheatsheets` | dev-reference, http-status, http-headers-reference, mime-lookup, git-commands (aliases; each opens the matching sheet) | Static tables only; the new Cheatsheets screen covers HTTP status codes and headers (generated from the same data), MIME lookup (same mime-db lookup, on the MIME sheet) and a fuller Git sheet. |
| Text Diff (`text-compare`) | `diff-tool` | text-compare, text-diff, markdown-diff (aliases) | Duplicate of Diff, which already had side by side, inline, unified patch, ignore case and whitespace, and more. |
| Case Converter (`case-converter`) | `case-tools` | case-converter (mode id, unchanged) | Two case converters; now one screen with All cases as its first mode. |
| JWT Inspector (`jwt-inspect`) | `jwt-tools` | jwt-inspect (mode id, unchanged) | Two JWT decoders; the inspector's findings and weak-secret test are now the Security review mode of JWT. |
| AI Assistant (`ai-assistant`) | `devvy-connections` | ai-assistant (alias) | Showed only whether an LLM provider is configured, with chat disabled; Connections shows the same. |

## Every screen

### api

| Tool | Value | Score | Verdict | Reason | Modes (score) |
|---|---|---:|---|---|---|
| API Client (`rest-api-tester`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| gRPC Tester (`grpc-tester`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
| HAR Viewer (`har-tools`) | High | 4.0 | keep | Works; polish: no worked example: 2 of 2 modes. | `har-viewer` 4, `har-sanitizer` 4 |
| Mock API (`mock-api`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
| OpenAPI to Test Cases (`openapi-to-tests`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
| Swagger Payload Builder (`swagger-payload-builder`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
| UI Recorder (`ui-recorder`) | Low | 5 | keep | Custom screen with help and tests. | (own screen) |

### business

| Tool | Value | Score | Verdict | Reason | Modes (score) |
|---|---|---:|---|---|---|
| AR & AP Ageing (`ageing-report`) | Medium | 5.0 | keep | Complete. | `ageing-report` 5 |
| Bank and Tax ID Validator (`id-validators`) | High | 3.2 | boost | Next round: no worked example: 7 of 12 modes; not named in a test: bic-validator, eu-vat-number, uk-sort-code… | `iban-validator` 5, `bic-validator` 2, `eu-vat-number` 3, `uk-sort-code` 3, `aba-routing` 4, `canada-transit` 2, `au-bsb` 2, `abn-validator` 3, `gstin-validator` 5, `pan-validator` 3, `ifsc-validator` 3, `hsn-sac-lookup` 3 |
| Business Calculators (`business-calculators`) | Medium | 4.0 | keep | Works; polish: not named in a test: profit-margin, markup-calculator, break-even-calculator…. | `profit-margin` 4, `markup-calculator` 4, `break-even-calculator` 4, `commission-calculator` 4, `revenue-calculator` 4 |
| Business Documents (`business-documents`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| Contact List Cleaner (`contact-cleaner`) | Medium | 4.8 | keep | Complete. | `contact-list-cleaner` 5, `phone-to-e164` 5, `email-list-checker` 5, `name-splitter` 4, `hash-column-sha256` 5 |
| Depreciation (`depreciation`) | Medium | 4.7 | keep | Works; polish: not named in a test: depreciation-schedule. | `depreciation-schedule` 4, `macrs-depreciation` 5, `india-depreciation` 5 |
| Email Signature Generator (`email-signature`) | Medium | 5.0 | keep | Complete. | `email-signature-generator` 5 |
| Grant Budget (`grant-budget`) | Medium | 5.0 | keep | Complete. | `grant-budget` 5 |
| Inventory and Shipping Calculators (`inventory-shipping`) | High | 5.0 | keep | Complete. | `reorder-point` 5, `safety-stock` 5, `eoq-calculator` 5, `volumetric-weight` 5, `cbm-calculator` 5 |
| Marketing Calculators (`marketing-calculators`) | High | 4.7 | keep | Works; polish: not named in a test: cpc-calculator, conversion-rate. | `roas-calculator` 5, `cpc-calculator` 4, `cpm-calculator` 5, `ctr-calculator` 5, `conversion-rate` 4, `ab-test-sample-size` 5, `ab-test-significance` 5 |
| Property Calculators (`property-calculators`) | High | 4.4 | keep | Works; polish: not named in a test: rental-property-calculator, home-loan-affordability, seller-net-sheet. | `rental-property-calculator` 4, `home-loan-affordability` 4, `seller-net-sheet` 4, `construction-cost-estimator` 5, `stamp-duty-calculator` 5 |
| Quality and SPC (`quality-tools`) | High | 4.7 | keep | Works; polish: not named in a test: aql-sampling-plan, oee-calculator. | `aql-sampling-plan` 4, `process-capability` 5, `pareto-chart` 5, `oee-calculator` 4, `control-chart` 5, `8d-report` 5 |
| Salary and Payroll (`payroll`) | Medium | 4.4 | keep | Works; polish: not named in a test: hra-exemption, full-final-settlement, pro-rata-salary. | `take-home-pay` 5, `gratuity-calculator` 5, `hra-exemption` 4, `full-final-settlement` 4, `pro-rata-salary` 4 |
| Survey Scores (NPS, CSAT, CES) (`survey-scores`) | Medium | 5.0 | keep | Complete. | `nps-calculator` 5, `csat-calculator` 5, `ces-calculator` 5, `employee-nps` 5 |
| TDS Calculator (India) (`tds-india`) | Medium | 3.5 | keep | Works; polish: not named in a test: tds-rate-chart. | `tds-calculator` 5, `tds-rate-chart` 2 |

### data

| Tool | Value | Score | Verdict | Reason | Modes (score) |
|---|---|---:|---|---|---|
| Anonymise Columns (`anonymise-columns`) | High | 5.0 | keep | Complete. | `anonymise-columns` 5 |
| Code Compare (`code-compare`) | Low | 5 | keep | Custom screen with help and tests. | (own screen) |
| CSV Chart (`csv-charts`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| CSV Studio (`csv-grid`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| CSV Tools (`csv-tools`) | High | 4.3 | boost | Examples for validate, missing values and analyse. | `csv-formatter` 5, `csv-validator` 4, `csv-cleaner` 4, `csv-delimiter-converter` 4, `csv-to-tsv` 5, `tsv-to-csv` 4, `csv-to-json` 4, `json-to-csv` 5, `csv-duplicates` 4, `csv-missing` 5, `csv-sort-filter` 4, `csv-merge-columns` 4, `csv-split-column` 4, `csv-analyzer` 4, `csv-join` 5 |
| Data Compare (`data-compare`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| Data Generator (`data-generator`) | Medium | 5 | consolidate | v1 test data generator; Mock Data covers most of it. | (own screen) |
| Database Studio (`database-studio`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
| JSON Aggregator (`json-aggregator`) | Low | 4 | keep | Custom screen with help and tests. | (own screen) |
| JSON Compare (`json-compare`) | Medium | 4 | keep | Custom screen with help and tests. | (own screen) |
| JSON Convert (`json-convert`) | Medium | 4.7 | keep | Works; polish: no worked example: 1 of 6 modes; not named in a test: json-to-sql. | `json-to-typescript` 5, `json-to-sql` 4, `yaml-json` 5, `json-path` 5, `json-schema` 4, `config-convert` 5 |
| JSON Filter (`json-filter`) | Low | 4 | keep | Custom screen with help and tests. | (own screen) |
| JSON Formatter (`json-tools`) | High | 4.5 | boost | Validate now offers a repaired copy of broken JSON with the list of fixes; worked example added. Strong already: lossless numbers, duplicate-key and precision checks. | `json-formatter` 5, `json-minifier` 5, `json-validator` 5, `json-sort-keys` 5, `json-escape` 3, `json-unescape` 5, `json-flatten` 4, `json-unflatten` 4 |
| JSON Path Extract (`json-path-extract`) | Low | 4 | keep | Custom screen with help and tests. | (own screen) |
| JSON Path Finder (`json-path-finder`) | Low | 4 | keep | Custom screen with help and tests. | (own screen) |
| JSON Studio (`json-explorer`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| JSON Tree View (`json-tree-view`) | Low | 4 | consolidate | v1 tree view; JSON Studio has the tree with editing. Keep until v1 saved items migrate. | (own screen) |
| Reconcile & Match (`reconcile`) | High | 5.0 | keep | Complete. | `bank-reconciliation` 5, `vendor-statement-reconciliation` 5, `gstr-2b-reconciliation` 5, `stock-count-reconciliation` 5, `marketplace-settlement-reconciliation` 5, `reconcile-tables` 5, `fuzzy-match` 5, `fuzzy-dedupe` 5 |
| Smart JSON Diff (`smart-json-diff`) | Medium | 4 | keep | Custom screen with help and tests. | (own screen) |
| SQL (`sql-tools`) | High | 4.6 | keep | Works; polish: not named in a test: sql-minifier, sql-in-clause. | `sql-formatter` 5, `sql-minifier` 4, `sql-in-clause` 4, `sql-insert-generator` 5, `csv-to-sql` 5 |
| Statistics (`data-statistics`) | Medium | 4.0 | keep | Works; polish: not named in a test: statistics-calculator, standard-deviation, percentile-calculator. | `statistics-calculator` 4, `standard-deviation` 4, `percentile-calculator` 4 |
| YAML & XML (`yaml-xml`) | High | 4.5 | boost | Examples for the YAML and XML validators. | `yaml-formatter` 5, `yaml-validator` 5, `xml-formatter` 4, `xml-validator` 4 |

### design

| Tool | Value | Score | Verdict | Reason | Modes (score) |
|---|---|---:|---|---|---|
| Backgrounds and Textures (`background-images`) | Low | 4.0 | keep | Works; polish: not named in a test: pattern-generator, noise-texture-generator, background-generator. | `pattern-generator` 4, `noise-texture-generator` 4, `background-generator` 4 |
| Colour Palettes (`colour-palettes`) | Medium | 4.0 | keep | Works; polish: no worked example: 1 of 4 modes; not named in a test: color-blindness-simulator. | `palette-generator` 5, `color-blindness-simulator` 3, `image-palette` 4, `color-extractor` 4 |
| Colour Picker (`colour-picker`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
| CSS Generators (`css-generators`) | Medium | 4.1 | keep | Works; polish: not named in a test: mesh-gradient-generator, css-shadow, text-shadow-generator…. | `gradient-generator` 5, `mesh-gradient-generator` 4, `css-shadow` 4, `text-shadow-generator` 4, `border-radius` 4, `glassmorphism-generator` 4, `neumorphism-generator` 4, `neo-brutalism-generator` 4, `css-button-generator` 4, `css-blob-generator` 4, `css-pattern-generator` 4, `css-noise-generator` 4 |
| SVG Tools (`svg-studio`) | Medium | 3.2 | boost | Next round: no worked example: 4 of 4 modes; not named in a test: svg-optimizer, svg-inspector, svg-tools | `svg-optimizer` 3, `svg-inspector` 3, `svg-to-png` 4, `svg-tools` 3 |
| Typography and Layout (`type-layout`) | Medium | 4.1 | keep | Works; polish: not named in a test: type-scale, responsive-font-calculator, spacing-calculator…. | `type-scale` 4, `responsive-font-calculator` 4, `spacing-calculator` 4, `aspect-ratio` 4, `dpi-calculator` 4, `font-pairing` 4, `font-inspector` 4, `text-favicon` 5 |

### developer

| Tool | Value | Score | Verdict | Reason | Modes (score) |
|---|---|---:|---|---|---|
| Browser Tools (`browser-tools`) | Low | 4.0 | keep | Works; polish: no worked example: 2 of 3 modes; not named in a test: browser-info. | `browser-info` 4, `user-agent` 4, `html-to-pdf` 4 |
| Case Converter (`case-tools`) | High | 4.4 | boost | Took over Case Converter as its All cases mode and its name; examples for lower and upper case. | `case-converter` 5, `camel-case` 5, `pascal-case` 4, `snake-case` 5, `kebab-case` 5, `constant-case` 4, `dot-case` 4, `path-case` 4, `sentence-case` 4, `title-case` 4, `lowercase` 4, `uppercase` 4, `slug-generator` 5 |
| Cheatsheets (`cheatsheets`) | High | 5 | boost | New: replaces Developer Reference. 46 sheets, search across all, runnable JS/TS/Python/SQL/regex/jq/JSON/YAML/cron/HTML/CSS/Markdown examples. | (own screen) |
| Colour Tools (`colour-tools`) | Medium | 5.0 | keep | Complete. | `color-tools` 5, `contrast-checker` 5 |
| Cron Helper (`cron-studio`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| CSS Units and Layout (`css-units`) | Medium | 4.0 | keep | Works; polish: not named in a test: px-to-rem, clamp-generator, viewport-calculator…. | `px-to-rem` 4, `clamp-generator` 4, `viewport-calculator` 4, `grid-calculator` 4, `golden-ratio` 4 |
| Diff (`diff-tool`) | High | 5 | boost | Took over Text Diff (text-compare, text-diff, markdown-diff); Markdown flavour with its own texts, old texts carried over. | (own screen) |
| Encode & Decode (`encoders`) | High | 4.4 | keep | Works; polish: not named in a test: base32-encoder, hex-encoder, hex-decoder…. | `base64` 5, `base64-decode` 5, `base32-encoder` 4, `hex-encoder` 3, `hex-decoder` 4, `url-encoder` 5, `url-decoder` 5, `html-entities` 4, `html-decode` 4, `rot13` 5, `morse-code` 5, `image-to-base64` 4 |
| Git Helpers (`git-helpers`) | Medium | 4.2 | keep | Works; polish: not named in a test: git-branch-name, conventional-commit, gitignore-generator. | `git-branch-name` 4, `conventional-commit` 4, `gitignore-generator` 4, `github-url-parser` 5 |
| HTML, CSS & JavaScript (`web-code`) | Medium | 4.6 | keep | Works; polish: no worked example: 1 of 7 modes; not named in a test: html-minifier, css-minifier. | `html-formatter` 5, `css-formatter` 5, `javascript-formatter` 5, `typescript-formatter` 5, `html-minifier` 3, `css-minifier` 4, `javascript-minifier` 5 |
| HTML, CSS, JS, TypeScript and React Playground (`code-playground`) | Low | 5 | keep | Custom screen with help and tests. | (own screen) |
| HTTP Request Code (`request-code`) | Low | 4.0 | keep | Works; polish: no worked example: 1 of 5 modes; not named in a test: curl-generator, fetch-generator, axios-generator…. | `curl-converter` 4, `curl-generator` 4, `fetch-generator` 4, `axios-generator` 4, `httpie-generator` 4 |
| ID and String Generators (`id-generators`) | High | 4.0 | boost | Examples for Nano ID and random strings. | `uuid-generator` 4, `nanoid-generator` 4, `random-string` 4 |
| Image Generators (`image-generators`) | High | 4.2 | keep | Works; polish: no worked example: 1 of 6 modes. | `placeholder-image` 5, `favicon-generator` 4, `app-icon-generator` 4, `og-image-maker` 4, `code-to-image` 4, `sprite-sheet-generator` 4 |
| Keyboard Tester (`key-events`) | Low | 4 | keep | Custom screen with help and tests. | (own screen) |
| LLM Token Counter (`llm-token-counter`) | Medium | 3.0 | boost | Next round: no worked example: 1 of 1 modes; not named in a test: llm-token-counter | `llm-token-counter` 3 |
| Mock Data (`mock-data`) | Medium | 4.3 | consolidate | Overlaps Data Generator (v1). Merge the field types into one generator. | `mock-data-generator` 4, `mock-json` 5, `mock-csv` 4 |
| Network Calculators (`network-calc`) | Medium | 4.2 | keep | Works; polish: no worked example: 3 of 13 modes; not named in a test: subnet-calculator, cidr-splitter, ip-range-to-cidr…. | `subnet-calculator` 4, `cidr-splitter` 4, `ip-range-to-cidr` 4, `ip-converter` 4, `ipv6-calculator` 4, `vlsm-planner` 5, `cidr-aggregate` 5, `cidr-exclude` 5, `cidr-overlap-check` 4, `cidr-lookup` 4, `ipv6-eui64` 4, `ip-address-list` 4, `chmod-calculator` 4 |
| Number Bases & Characters (`number-bases`) | Low | 4.5 | keep | Works; polish: no worked example: 1 of 10 modes; not named in a test: unicode-converter, code-point-converter, whitespace-visualizer. | `number-base-converter` 5, `binary-converter` 5, `octal-converter` 5, `ascii-converter` 5, `ascii-table` 5, `unicode-converter` 4, `code-point-converter` 4, `unicode-inspector` 4, `hex-viewer` 4, `whitespace-visualizer` 4 |
| Regex (`regex-studio`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| Semantic Versions (`semver-tools`) | Low | 4.0 | keep | Works; polish: not named in a test: semver-parser, semver-calculator. | `semver-parser` 4, `semver-calculator` 4 |
| Timestamps (`timestamp-tools`) | High | 5.0 | keep | Complete. | `timestamp-converter` 5, `unix-timestamp` 5 |
| URL Tools (`url-tools`) | High | 4.5 | keep | Works; polish: not named in a test: url-parser, query-string-builder. | `url-parser` 4, `query-string-parser` 5, `query-string-builder` 4, `url-cleaner` 5, `utm-builder` 5, `utm-cleaner` 4 |

### devops

| Tool | Value | Score | Verdict | Reason | Modes (score) |
|---|---|---:|---|---|---|
| Code Executor (`code-executor`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
| Connections (`devvy-connections`) | Low | 5 | keep | Took over the AI Assistant id (that screen only showed the LLM status shown here). | (own screen) |
| Cron Manager (`cron-manager`) | Medium | 5 | consolidate | Overlaps Cron Helper (cron-studio) for writing schedules; its own value is the backend job list. Merge the editor part. | (own screen) |
| Docker UI (`docker-ui`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
| Filebeat Viewer (`filebeat-viewer`) | Low | 5 | keep | Custom screen with help and tests. | (own screen) |
| Kafka Topic Viewer (`kafka-topic-viewer`) | Low | 5 | keep | Custom screen with help and tests. | (own screen) |
| Link & Transport Calculators (`link-calculators`) | Low | 4.0 | keep | Works; polish: not named in a test: bandwidth-delay-product, tcp-throughput, tcp-window-size…. | `bandwidth-delay-product` 4, `tcp-throughput` 4, `tcp-window-size` 4, `network-delay` 4, `transfer-time` 4, `protocol-overhead` 4, `ip-fragmentation` 4 |
| Network Diagnostics (`network-diagnostics`) | Low | 4.3 | keep | Works; polish: not named in a test: traceroute-host, network-interfaces. | `ping-host` 5, `traceroute-host` 4, `dns-lookup` 3, `tcp-port-check` 5, `tls-certificate-check` 5, `network-interfaces` 4 |
| Network Simulators (`network-simulators`) | Low | 4.3 | keep | Works; polish: not named in a test: queue-calculator, bottleneck-simulator. | `queue-calculator` 4, `bottleneck-simulator` 4, `netem-builder` 5 |
| Network Test Results (`network-test-results`) | Low | 3.0 | boost | Next round: no worked example: 4 of 4 modes; not named in a test: ping-output-parser, traceroute-parser, mtr-parser… | `ping-output-parser` 3, `traceroute-parser` 3, `mtr-parser` 3, `iperf3-reader` 3 |
| Packet & Checksum Tools (`packet-tools`) | Low | 3.5 | keep | Works; polish: no worked example: 2 of 4 modes; not named in a test: packet-decoder, internet-checksum, crc-calculator…. | `packet-decoder` 3, `internet-checksum` 4, `crc-calculator` 4, `mac-address-tools` 3 |
| Packet Capture Viewer (`pcap-viewer`) | Low | 3.0 | boost | Next round: not named in a test: pcap-viewer | `pcap-viewer` 3 |
| RF & Satellite Link (`rf-link`) | Low | 4.0 | keep | Works; polish: not named in a test: free-space-path-loss, satellite-link-budget, satellite-slant-range…. | `free-space-path-loss` 4, `satellite-link-budget` 4, `satellite-slant-range` 4, `satellite-doppler` 4, `db-calculator` 4 |
| S3 Visualizer (`s3-visualizer`) | Low | 5 | keep | Custom screen with help and tests. | (own screen) |
| Shell Script Executor (`shell-executor`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
| Vector Viewer (`vector-viewer`) | Low | 4 | keep | Custom screen with help and tests. | (own screen) |

### files

| Tool | Value | Score | Verdict | Reason | Modes (score) |
|---|---|---:|---|---|---|
| Archives (ZIP, 7z, RAR, TAR) (`zip-tools`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
| Batch Tools (`batch-file-tools`) | Low | 4.0 | keep | Works; polish: not named in a test: contact-sheet, batch-images. | `batch-rename` 5, `contact-sheet` 3, `batch-images` 4 |
| File Compare (`file-comparison`) | Low | 5 | keep | Custom screen with help and tests. | (own screen) |
| File Encryption (`file-encryption`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| File Inspector (`file-inspection`) | Medium | 4.0 | keep | Complete. | `file-inspector` 4, `file-type-detector` 4, `duplicate-files` 4 |
| Folder Analyzer (`folder-analysis`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |

### images

| Tool | Value | Score | Verdict | Reason | Modes (score) |
|---|---|---:|---|---|---|
| Batch Images (`image-batch`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| Caption and Metadata (`image-annotator`) | Medium | 3.0 | consolidate | Remove metadata duplicates Photo Metadata > Remove metadata (lossless, more formats); Add caption belongs in Resize and Rotate. Not merged now: the two remove-metadata modes take different options, so workflow steps would change. | `add-caption` 3, `remove-metadata` 3 |
| Colour Key and Signature (`background-keyer`) | Medium | 3.0 | boost | Next round: not named in a test: remove-white-background, green-screen-remover, signature-extractor | `remove-white-background` 3, `green-screen-remover` 3, `signature-extractor` 3 |
| Combine and Split (`image-joiner`) | Low | 3.8 | keep | Works; polish: not named in a test: image-combine, screenshot-stitch-horizontal, screenshot-stitch-vertical…. | `image-combine` 4, `screenshot-stitch-horizontal` 4, `screenshot-stitch-vertical` 3, `image-split` 4 |
| Crop, Redact, Text and Watermark (`image-markup`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| GIF Maker (`gif-tools`) | Medium | 3.5 | keep | Works; polish: not named in a test: gif-maker, gif-frames. | `gif-maker` 4, `gif-frames` 3 |
| Image Compare (`image-compare-view`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
| Image Compressor (`image-compressor`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| Image Converter (`image-converter`) | Medium | 4.0 | keep | Complete. | `image-convert` 4, `png-to-jpg` 4, `jpg-to-png` 4, `png-to-webp` 4, `jpg-to-webp` 4, `webp-to-png` 4, `webp-to-jpg` 4, `avif-to-png` 4, `avif-to-jpg` 4, `bmp-to-png` 4, `gif-to-png` 4, `image-to-ico` 4 |
| Image Filters (`image-filter-lab`) | Low | 2.9 | boost | Next round: not named in a test: image-filters, image-effects, grayscale-image… | `image-filters` 3, `image-effects` 3, `grayscale-image` 3, `sepia-filter` 2, `invert-image` 3, `blur-image` 3, `sharpen-image` 3, `emboss-image` 3, `edge-detection` 3, `posterize-image` 2, `solarize-image` 2, `threshold-image` 3, `image-pixelate` 3, `hue-shift` 3, `gamma-correction` 3, `colorize-image` 3, `duotone-generator` 3, `halftone-generator` 3, `film-grain` 3, `vignette-effect` 3, `photo-to-sketch` 3, `image-color-blindness` 3 |
| Mockups and Frames (`device-mockups`) | Medium | 3.0 | boost | Next round: not named in a test: browser-mockup, macos-window-frame, windows-window-frame… | `browser-mockup` 3, `macos-window-frame` 3, `windows-window-frame` 3, `phone-mockup` 3, `laptop-mockup` 3 |
| Passport Photo Maker (`passport-photo`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
| Photo Editor (`photo-editor-view`) | Low | 5 | keep | Custom screen with help and tests. | (own screen) |
| Pixel Art Maker (`pixel-art-editor`) | Low | 5 | keep | Custom screen with help and tests. | (own screen) |
| Remove Background (`background-remover`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
| Resize and Rotate (`image-transformer`) | Medium | 3.7 | keep | Works; polish: not named in a test: circle-crop, rounded-corners, image-flip…. | `image-resize` 5, `circle-crop` 3, `rounded-corners` 3, `image-rotate` 5, `image-flip` 3, `image-transform` 3, `image-border` 4, `image-dimensions` 4, `image-metadata` 4, `image-viewer` 3 |
| Screenshot Studio (`screenshot-beautifier`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| Webcam Photo (`webcam-camera`) | Low | 5 | consolidate | Camera overlaps the recorders screen (Screen, Camera and Audio Recorder). | (own screen) |

### media

| Tool | Value | Score | Verdict | Reason | Modes (score) |
|---|---|---:|---|---|---|
| Audio Analyser (`audio-analyse`) | Low | 4.0 | keep | Complete. | `audio-inspector` 4, `audio-waveform` 4, `audio-spectrogram` 4 |
| Audio Cutter (`audio-studio`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
| Audio Editor (`audio-edit`) | Medium | 4.4 | keep | Complete. | `audio-volume` 5, `normalize-audio` 4, `reverse-audio` 4, `stereo-to-mono` 4, `audio-speed` 5, `audio-converter` 4, `audio-pitch` 4, `audio-tempo` 5 |
| Audio Tag Editor (`audio-tag-editor`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
| Auto Captions (`auto-captions`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
| Auto Clips (`auto-clips`) | Medium | 4 | keep | Custom screen with help and tests. | (own screen) |
| Recorders (`recorders`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| Social Video (`social-video`) | High | 4.0 | keep | Complete. | `video-watermark` 4, `video-join` 4, `video-reframe` 4, `platform-check` 4, `platform-fix` 4 |
| Sound Generators (`sound-generators`) | Low | 5.0 | consolidate | Overlaps Sound Generator (sound-generator). Merge into one screen with modes. | `binaural-beats` 5, `dtmf-generator` 5, `frequency-sweep` 5 |
| Subtitles (`subtitle-tools`) | High | 4.5 | keep | Complete. | `subtitle-converter` 5, `subtitle-shift` 5, `burn-subtitles` 4, `mux-subtitles` 4 |
| Video Tools (`video-tools`) | High | 4.0 | keep | Complete. | `video-converter` 4, `video-compress` 4, `video-resize` 4, `video-rotate` 4, `video-speed` 4, `mute-video` 4, `extract-audio` 4, `video-to-gif` 4, `gif-maker-media` 4, `video-frames` 4, `video-thumbnails` 4, `video-inspector` 4 |
| Video Trim & Crop (`video-studio`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |

### my-tools

| Tool | Value | Score | Verdict | Reason | Modes (score) |
|---|---|---:|---|---|---|
| Tool Builder (`tool-builder`) | Low | 5 | keep | Custom screen with help and tests. | (own screen) |

### office

| Tool | Value | Score | Verdict | Reason | Modes (score) |
|---|---|---:|---|---|---|
| Certificate Generator (`certificate-generator`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| Cloud Files (`cloud-files`) | Low | 5 | keep | Custom screen with help and tests. | (own screen) |
| Excel Convert (`excel-convert`) | Medium | 4.2 | keep | Works; polish: no worked example: 2 of 12 modes; no sample input: csv-to-xlsx, json-to-xlsx, html-table-to-xlsx…. | `xlsx-to-csv` 5, `xlsx-to-tsv` 4, `xlsx-to-json` 5, `xlsx-to-html` 4, `xlsx-to-markdown` 5, `xlsx-to-sql` 5, `xlsx-to-xml` 5, `xlsx-to-pdf` 4, `csv-to-xlsx` 4, `json-to-xlsx` 4, `html-table-to-xlsx` 3, `markdown-table-to-xlsx` 3 |
| Excel Tools (`excel-tools`) | High | 4.4 | keep | Complete. | `xlsx-merge` 5, `xlsx-split` 4, `xlsx-combine-sheets` 4, `xlsx-compare` 4, `xlsx-remove-duplicates` 5, `xlsx-clean` 5, `xlsx-unpivot` 5, `xlsx-pivot` 5, `xlsx-transpose` 4, `xlsx-find-replace` 5, `xlsx-audit` 4, `xlsx-formulas-to-values` 4, `xlsx-unprotect` 4, `office-remove-open-password` 4, `xlsx-properties` 4 |
| Excel Viewer (`excel-viewer`) | Medium | 4 | keep | Custom screen; screen not named in a test. | (own screen) |
| Google Sheets (`google-sheets`) | Low | 5 | keep | Custom screen with help and tests. | (own screen) |
| Mail Merge (`mail-merge`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| Office File Inspector (`office-inspector`) | Medium | 4.0 | keep | Complete. | `office-file-inspector` 4 |
| Office to PDF (batch) (`office-to-pdf-batch`) | Medium | 3 | boost | Next round: screen not named in a test | (own screen) |
| PDF to Excel (`pdf-to-excel`) | Medium | 4 | keep | Custom screen; screen not named in a test. | (own screen) |
| PowerPoint Convert (`powerpoint-convert`) | Medium | 4.2 | keep | Works; polish: not named in a test: pptx-to-images. | `pptx-to-images` 3, `pptx-to-pdf-office` 4, `pptx-to-text` 5, `pptx-to-markdown` 4, `pptx-to-notes` 4, `images-to-pptx` 4, `pdf-to-pptx` 4, `markdown-to-pptx` 5, `outline-to-pptx` 5 |
| PowerPoint Tools (`powerpoint-tools`) | Medium | 4.1 | keep | Complete. | `pptx-merge` 4, `pptx-split` 4, `pptx-extract-media` 4, `pptx-extract-text` 4, `pptx-find-replace` 5, `pptx-slide-numbers` 4, `pptx-watermark` 4, `pptx-resize` 4, `pptx-remove-notes` 4, `pptx-remove-metadata` 4, `pptx-compress-images` 4 |
| PowerPoint Viewer (`powerpoint-viewer`) | Low | 4 | keep | Custom screen; screen not named in a test. | (own screen) |
| SheetVue (`sheet-vue`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| Slide Organiser (`powerpoint-slides`) | Medium | 4 | keep | Custom screen; screen not named in a test. | (own screen) |
| Word Convert (`word-convert`) | Low | 3.9 | keep | Works; polish: no worked example: 3 of 9 modes; not named in a test: docx-to-images. | `word-to-pdf-office` 4, `docx-to-html` 4, `docx-to-markdown` 4, `docx-to-text` 4, `docx-to-images` 3, `markdown-to-docx` 4, `html-to-docx` 4, `text-to-docx` 4, `pdf-to-docx` 4 |
| Word Tools (`word-tools`) | High | 4.2 | keep | Complete. | `docx-merge` 4, `docx-split` 4, `docx-find-replace` 5, `docx-extract-images` 4, `docx-comments-changes` 4, `docx-accept-changes` 4, `docx-remove-comments` 4, `docx-remove-metadata` 4, `docx-compare` 4, `docx-watermark` 4, `docx-header-footer` 5, `docx-page-setup` 4 |
| Word Viewer (`word-viewer`) | Medium | 4 | keep | Custom screen; screen not named in a test. | (own screen) |

### pdf

| Tool | Value | Score | Verdict | Reason | Modes (score) |
|---|---|---:|---|---|---|
| Fill PDF Form (`pdf-form-filler`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| OCR Languages (`pdf-ocr-languages`) | Low | 4 | keep | Custom screen; screen not named in a test. | (own screen) |
| PDF Convert (`pdf-convert`) | Medium | 3.5 | keep | Works; polish: not named in a test: pdf-to-png, pdf-to-jpg, pdf-to-webp…. | `pdf-to-images` 4, `pdf-to-png` 3, `pdf-to-jpg` 3, `pdf-to-webp` 3, `images-to-pdf` 4, `pdf-to-html` 3, `docx-to-pdf` 4, `pptx-to-pdf` 4 |
| PDF Form Data (`pdf-form-data`) | Low | 4.3 | keep | Works; polish: no sample input: pdf-form-import. | `pdf-form-fields` 4, `pdf-form-export` 5, `pdf-form-import` 4 |
| PDF Inspect (`pdf-inspect`) | Medium | 3.8 | keep | Works; polish: not named in a test: pdf-images, pdf-word-counter, pdf-compare. | `pdf-inspector` 4, `pdf-page-counter` 4, `pdf-page-dimensions` 4, `pdf-fonts` 4, `pdf-images` 3, `pdf-attachments` 4, `pdf-structure` 4, `pdf-version` 4, `pdf-size-analyzer` 4, `pdf-word-counter` 3, `pdf-color-space` 4, `pdf-compare` 3 |
| PDF OCR (`pdf-ocr-tools`) | High | 4.0 | keep | Complete. | `pdf-ocr` 4, `pdf-ocr-text` 4 |
| PDF Organise (`pdf-organise`) | High | 4.4 | keep | Works; polish: not named in a test: pdf-delete-blank. | `pdf-merge` 4, `pdf-split` 5, `pdf-split-text` 5, `pdf-split-size` 4, `pdf-extract` 5, `pdf-delete-pages` 5, `pdf-reorder` 5, `pdf-reverse` 4, `pdf-rotate` 4, `pdf-duplicate` 5, `pdf-extract-odd-even` 4, `pdf-interleave` 4, `pdf-delete-blank` 3, `pdf-booklet` 5, `pdf-n-up` 4 |
| PDF Page Layout (`pdf-layout`) | High | 4.8 | keep | Complete. | `pdf-trim-margins` 5, `pdf-margins` 5, `pdf-resize` 5, `pdf-page-numbers` 5, `pdf-header-footer` 5, `pdf-add-date` 5, `pdf-bates` 5, `pdf-watermark` 4, `pdf-flatten` 4 |
| PDF Security and Size (`pdf-security`) | High | 4.0 | keep | Works; polish: not named in a test: pdf-restrict, pdf-change-password. | `pdf-protect` 4, `pdf-unlock` 4, `pdf-restrict` 3, `pdf-change-password` 3, `pdf-sign-certificate` 4, `pdf-verify-signatures` 4, `pdf-test-certificate` 5, `pdf-search-redact` 4, `pdf-remove-metadata` 4, `pdf-compress` 4, `pdf-compress-target` 4, `pdf-protect-bulk` 5 |
| PDF Studio (`pdf-workspace`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |

### security

| Tool | Value | Score | Verdict | Reason | Modes (score) |
|---|---|---:|---|---|---|
| Email Tools (`email-tools`) | High | 4.3 | keep | Works; polish: no worked example: 4 of 7 modes; no sample input: eml-viewer. | `email-header-analyzer` 4, `eml-viewer` 3, `spf-record-builder` 5, `dkim-record-builder` 5, `dmarc-record-builder` 5, `email-record-checker` 4, `dmarc-report-reader` 4 |
| Hash Generator (`hashing`) | High | 4.8 | boost | Example for Argon2 with the OWASP defaults explained. | `hash-generator` 5, `file-hash` 4, `bcrypt-hash` 5, `argon2-hash` 5 |
| ID and Card Checker (`id-card-checker`) | Medium | 5.0 | keep | Complete. | `card-number-checker` 5, `national-id-checker` 5, `mask-account-numbers` 5 |
| JWT (`jwt-tools`) | High | 4.7 | boost | Took over JWT Inspector as the Security review mode (weak-secret test, findings); examples for Decode and Sign. | `jwt-decoder` 5, `jwt-inspect` 4, `jwt-generator` 5 |
| Key and Secret Generators (`key-generators`) | Medium | 4.0 | keep | Works; polish: not named in a test: key-pair-generator, rsa-key-generator, ssh-key-generator…. | `key-pair-generator` 4, `rsa-key-generator` 4, `ssh-key-generator` 4, `secret-generator` 4 |
| Password and Key Generators (`secure-generators`) | High | 4.4 | boost | Examples for passwords, passphrases and PINs. | `password-generator` 4, `passphrase-generator` 4, `pin-generator` 4, `random-hex` 5, `random-base64` 5 |
| Photo Metadata (`photo-metadata`) | Medium | 4.0 | keep | Complete. | `exif-viewer` 4, `exif-remover` 4 |
| SAML Decoder (`saml-tools`) | Medium | 4.0 | keep | Works; polish: no worked example: 1 of 1 modes. | `saml-decoder` 4 |
| SSL Certificate Generator (`ssl-cert-generator`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
| TOTP Authenticator Codes (`totp`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |

### social

| Tool | Value | Score | Verdict | Reason | Modes (score) |
|---|---|---:|---|---|---|
| Social Images (`social-images`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| Social Text (`social-text`) | Medium | 3.6 | keep | Works; polish: no worked example: 2 of 5 modes; not named in a test: social-character-counter, caption-formatter, line-break-formatter…. | `social-character-counter` 4, `caption-formatter` 3, `line-break-formatter` 4, `hashtag-formatter` 4, `thread-splitter` 3 |

### text

| Tool | Value | Score | Verdict | Reason | Modes (score) |
|---|---|---:|---|---|---|
| Clean and Replace (`clean-replace`) | High | 4.3 | keep | Works; polish: not named in a test: text-cleaner, find-replace, smart-quotes…. | `text-cleaner` 4, `find-replace` 4, `smart-quotes` 4, `strip-html-tags` 4, `text-redactor` 5, `secret-scanner` 5 |
| Encrypt Text (`text-encryption`) | Low | 3.5 | keep | Works; polish: no worked example: 2 of 2 modes; no sample input: decrypt-text. | `encrypt-text` 4, `decrypt-text` 3 |
| Extract from Text (`text-extractors`) | Medium | 4.0 | keep | Works; polish: not named in a test: extract-emails, extract-urls, extract-phone-numbers…. | `extract-emails` 4, `extract-urls` 4, `extract-phone-numbers` 4, `extract-numbers` 4, `extract-hashtags` 4, `extract-mentions` 4, `markdown-link-extractor` 4 |
| Fancy Text (`fancy-text`) | Low | 3.9 | keep | Works; polish: no worked example: 1 of 9 modes; not named in a test: fancy-text-generator, bold-text-generator, italic-text-generator…. | `fancy-text-generator` 3, `bold-text-generator` 4, `italic-text-generator` 4, `cursive-text-generator` 4, `bubble-text` 4, `small-caps-text` 4, `strikethrough-text` 4, `upside-down-text` 4, `fancy-to-plain-text` 4 |
| LaTeX Editor (`latex-studio`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
| Line Tools (`line-tools`) | Medium | 3.8 | keep | Works; polish: no worked example: 1 of 9 modes; not named in a test: sort-lines, reverse-lines, shuffle-lines…. | `sort-lines` 4, `reverse-lines` 3, `shuffle-lines` 3, `remove-duplicate-lines` 4, `remove-empty-lines` 3, `line-numbers` 4, `trim-whitespace` 4, `remove-extra-spaces` 4, `compare-lists` 5 |
| Lorem Ipsum (`lorem-ipsum`) | High | 4.0 | boost | Exact character count added (for field-limit tests); worked example. | `lorem-ipsum` 4 |
| Markdown Editor (`markdown-studio`) | Medium | 5 | consolidate | Overlaps Markdown Preview (markdown-visualizer, a v1 screen with saved items). Merge once v1 saved items can open in Markdown Editor. | (own screen) |
| Markdown Tools (`markdown-tools`) | Low | 4.2 | keep | Works; polish: no worked example: 2 of 6 modes; not named in a test: html-to-markdown, markdown-formatter, markdown-toc. | `markdown-to-html` 5, `html-to-markdown` 4, `markdown-formatter` 4, `markdown-toc` 4, `markdown-to-pdf` 4, `text-to-pdf` 4 |
| Markdown Visualizer (`markdown-visualizer`) | Low | 5 | consolidate | v1 Markdown Preview; Markdown Editor does the same and more. Keep until v1 collection items migrate. | (own screen) |
| Mermaid Diagram (`mermaid-studio`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
| Text from Files (`text-from-files`) | Low | 4.0 | keep | Complete. | `pdf-to-text` 4, `image-to-ascii` 4 |
| Text Statistics (`text-statistics`) | High | 3.9 | boost | Plural fix ("1 word"); examples for word, paragraph and full analysis. | `word-counter` 4, `character-counter` 4, `line-counter` 3, `sentence-counter` 4, `paragraph-counter` 4, `reading-time` 4, `text-analyzer` 4, `duplicate-word-finder` 4, `repeated-phrase-finder` 4 |

### utilities

| Tool | Value | Score | Verdict | Reason | Modes (score) |
|---|---|---:|---|---|---|
| Body and Fitness (`body-fitness`) | Medium | 5.0 | keep | Complete. | `pace-calculator` 5, `bmi-calculator` 5, `calorie-calculator` 5 |
| Clocks and Timers (`clocks`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| Currency Converter (`currency-tools`) | High | 5.0 | keep | Complete. | `currency-converter` 5 |
| Dates and Time (`dates-time`) | High | 4.6 | keep | Works; polish: not named in a test: working-days, week-number, duration-calculator…. | `date-difference` 5, `add-days` 5, `working-days` 4, `week-number` 4, `age-calculator` 5, `duration-calculator` 4, `time-calculator` 5, `relative-time` 4, `iso-8601-formatter` 5, `timezone-converter` 5 |
| Everyday Money (`everyday-money`) | High | 4.7 | keep | Works; polish: not named in a test: split-bill, fuel-cost-calculator, electricity-cost-calculator. | `tip-calculator` 5, `split-bill` 4, `discount-calculator` 5, `vat-calculator` 5, `tax-invoice-calculator` 5, `unit-price` 5, `salary-calculator` 5, `freelance-rate-calculator` 5, `fuel-cost-calculator` 4, `electricity-cost-calculator` 4 |
| GPA and CGPA (`grades`) | Medium | 5.0 | keep | Complete. | `gpa-calculator` 5, `cgpa-to-percentage` 5 |
| Loans and Interest (`loans-interest`) | High | 4.8 | keep | Works; polish: not named in a test: cagr-calculator, roi-calculator. | `loan-calculator` 5, `emi-calculator` 5, `mortgage-calculator` 5, `simple-interest` 5, `compound-interest` 5, `sip-calculator` 5, `cagr-calculator` 4, `roi-calculator` 4, `rule-of-72` 5, `inflation-calculator` 5, `savings-goal` 5 |
| Maths (`maths-tools`) | Medium | 4.9 | keep | Works; polish: not named in a test: quadratic-solver. | `gcd-lcm` 5, `prime-checker` 5, `factorial-calculator` 5, `exponent-calculator` 5, `logarithm-calculator` 5, `modulo-calculator` 5, `quadratic-solver` 4, `fraction-calculator` 5, `roman-numerals` 5, `number-to-words` 5, `amount-in-words` 5 |
| Percentages and Ratios (`percent-ratio`) | Medium | 4.6 | keep | Works; polish: not named in a test: ratio-calculator, average-calculator, weighted-average. | `percentage-calculator` 5, `percentage-change` 5, `ratio-calculator` 4, `proportion-calculator` 5, `average-calculator` 4, `weighted-average` 4, `resolution-calculator` 5 |
| QR and Barcodes (`codes`) | High | 4.8 | keep | Complete. | `qr-generator` 4, `wifi-qr` 5, `vcard-qr` 4, `barcode-generator` 5, `barcode-2d` 5, `gs1-barcode` 5, `postal-barcode` 5, `barcode-labels` 5, `ean-barcode` 5, `upc-barcode` 5 |
| QR Scanner (`qr-reader`) | High | 5 | keep | Custom screen with help and tests. | (own screen) |
| Random (`random-tools`) | Medium | 4.8 | keep | Works; polish: no worked example: 1 of 5 modes. | `random-number` 5, `random-picker` 4, `random-name` 5, `random-color` 5, `dice-roller` 5 |
| Repayment Calculator (`repayment-calculator`) | Low | 5 | consolidate | v1 Loan Repayment overlaps Loans and Interest. Keep until v1 saved items migrate. | (own screen) |
| Scientific Calculator (`calculator`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
| Tone and Noise (`sound-generator`) | Low | 5 | consolidate | See Sound Generators. | (own screen) |
| Unit Converter (`units`) | High | 4.4 | keep | Works; polish: not named in a test: weight-converter, area-converter, volume-converter…. | `unit-converter` 5, `length-converter` 5, `weight-converter` 4, `area-converter` 4, `volume-converter` 4, `temperature-converter` 5, `speed-converter` 4, `bytes-converter` 4 |

### workflows

| Tool | Value | Score | Verdict | Reason | Modes (score) |
|---|---|---:|---|---|---|
| Workflows (`workflows`) | Medium | 5 | keep | Custom screen with help and tests. | (own screen) |
