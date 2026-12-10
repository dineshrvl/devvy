# Tool coverage: teams and industries

What Devvy Studio covers today for each team and industry in [teams-and-industries.md](teams-and-industries.md), what is being built, and what to build next.

## Purpose and method

We listed the everyday jobs of 12 teams and 11 industries (989 jobs, December 2026) and checked each against the tool and mode ids in `studio/src/tools/**`. Each job is **Covered** (a tool does it today), **Partial** (a tool does part of it), **In progress** (in a build batch now) or **Gap**. Gaps are ranked by reach × pain ÷ effort (reach H/M/L = 3/2/1, pain 1 to 3, effort S/M/L = 1/2/3). Reach and pain are judgements, drawn from competitor catalogues, vendor and help-centre pages, forum summaries and how many teams share a job. They are **not** keyword-volume data: check volumes in a keyword tool before writing landing pages. Some Partial ratings come from reading tool definitions rather than running the tools. The per-job tables stay outside the repo; this page is the summary.

**Regions.** Users are global. Tax, payroll, banking and other regional jobs belong in one region-aware layer: rates per country, each with a source and an "as of" date, and a region picker that defaults from the locale. India is one region in that layer, next to the US, UK, EU, Canada, Australia, UAE, Singapore, Japan, Brazil and others. The layer is in progress, along with VAT/GST/sales tax for about 40 countries, bank ID validators (IBAN, BIC, ABA, BSB, sort code, Canadian transit, EU VAT number) and take-home salary for India, US, UK, Canada, Australia, Germany, UAE and Singapore.

## Coverage by team

| Team | Jobs | Covered | Partial | In progress | Gap |
|---|---:|---:|---:|---:|---:|
| Engineering | 102 | 44 | 21 | 6 | 31 |
| Product & Design | 45 | 27 | 6 | 3 | 9 |
| Marketing & Content | 65 | 34 | 11 | 3 | 17 |
| Sales | 42 | 20 | 5 | 8 | 9 |
| Customer Support | 36 | 18 | 7 | 2 | 9 |
| HR & People | 44 | 12 | 8 | 13 | 11 |
| Finance & Accounting | 46 | 12 | 14 | 5 | 15 |
| Operations & Supply chain | 40 | 14 | 8 | 6 | 12 |
| Legal & Compliance | 38 | 16 | 7 | 3 | 12 |
| IT & Admin | 47 | 20 | 7 | 7 | 13 |
| Data & Analytics | 45 | 20 | 11 | 1 | 13 |
| Everyone | 45 | 33 | 3 | 2 | 7 |
| **All teams** | **595** | **270** | **108** | **59** | **158** |

## Coverage by industry

| Industry | Jobs | Covered | Partial | In progress | Gap |
|---|---:|---:|---:|---:|---:|
| Software & SaaS | 37 | 19 | 10 | 1 | 7 |
| Healthcare | 41 | 8 | 9 | 0 | 24 |
| Manufacturing | 40 | 6 | 8 | 2 | 24 |
| Retail & E-commerce | 39 | 11 | 14 | 3 | 11 |
| Logistics | 35 | 5 | 6 | 4 | 20 |
| Banking & Finance | 35 | 9 | 8 | 6 | 12 |
| Education | 36 | 13 | 6 | 0 | 17 |
| Media & Creators | 39 | 18 | 7 | 0 | 14 |
| Real estate | 31 | 8 | 8 | 0 | 15 |
| Legal services | 30 | 10 | 8 | 0 | 12 |
| Government & Non-profit | 31 | 11 | 8 | 1 | 11 |
| **All industries** | **394** | **118** | **92** | **17** | **167** |

A job that several industries share (redaction, OCR, reorder point) is counted in each, because the presets and search terms differ. Transcription, captions and clip-making count as Covered: Auto Captions (`auto-captions`) and Auto Clips (`auto-clips`) do them.

**In progress now** (not repeated in the backlog below): bulk barcode and QR label sheets; split a PDF by text and name the files; a separate password for each PDF from a CSV; certificate generator; compress a PDF to a target size and split by size; passport and ID photos; VAT/GST/sales tax for about 40 countries; take-home salary for 8 countries, plus India CTC, PF, ESI, PT, gratuity, HRA and full-and-final; TDS; GSTIN, PAN, IFSC and HSN validators; bank ID validators; contact cleaner (phones, emails, names); email signature; NPS, CSAT, CES and eNPS; inventory and shipping calculators (reorder point, safety stock, EOQ, volumetric weight, CBM); email header analyser; CSV join and list compare; bcrypt and Argon2; config converter (TOML, INI, .env, .properties); .eml viewer; LLM token counter; SAML decoder; SPF/DKIM/DMARC builder and DMARC report reader; HAR viewer and sanitiser; A/B test calculator.

## Where the gaps cluster

1. **Matching with tolerance.** Bank reconciliation, vendor statements, GST and marketplace settlements, stock counts and freight audits all need two tables matched on a key with an amount and date window, many-to-one matching and a review queue. Exact-key compare and the join in progress are the base; tolerance matching is the missing engine.
2. **Regional rules on a global layer.** Depreciation, statutory payroll extras, stamp duty, deposit products and payment QR formats differ by country. Each should be a region in the shared layer, with dated, sourced rates.
3. **Industry file formats.** HL7 v2, FHIR, DICOM, X12, EDIFACT, ISO 20022, MT940, NACHA and BACS files carry patient, partner or account data, and the common readers are upload services. Offline readers are a strong local-first story.
4. **Domain calculator packs.** Manufacturing quality, real estate, education, clinical work and product management each need a set of small text-only tools. Most are S effort.
5. **Privacy presets on the existing redactors.** Secrets and tokens, keep-last-4 masking, national ID masks, HIPAA Safe Harbor, FOIA exemption codes, and column-level anonymisation of datasets.
6. **PDF assembly for filings.** Bookmarks, index pages, exhibit stamps, PDF/A, accessibility checks and a fillable-form builder.
7. **Local models beyond speech.** Offline translation, name detection (NER), grammar checks, text to speech and noise reduction. Each needs a model download and M or L effort.

## Unified backlog: top 40 gaps

Deduplicated across the three studies; In progress items are excluded. Ties are broken by how many teams and industries a gap serves.

Items 1 to 3 are now built: Anonymise Columns (`anonymise-columns`), ID Validator (`card-number-checker`, `national-id-checker`, `mask-account-numbers`), and secrets, national IDs, IBANs, numbered placeholders, keep-last-4 masking and large log files in Redact private details (`text-redactor`) with Find secrets and tokens (`secret-scanner`). The PDF redactor's built-in patterns are unchanged. The counts above predate them.

Items 4, 5, 7, 15, 18, 19 and 36, most of 27 and part of 28 are now built:
- Property Calculators: `rental-property-calculator`, `home-loan-affordability`, `seller-net-sheet`, `construction-cost-estimator`, `stamp-duty-calculator`.
- Grant Budget: `grant-budget` (removed in the December 2026 tool quality pass; the id opens Business Calculators).
- Quality and SPC: `process-capability`, `pareto-chart`, `oee-calculator`, `aql-sampling-plan` (normal and tightened, from MIL-STD-105D), `control-chart`, `8d-report`.
- Depreciation: `depreciation-schedule`, `macrs-depreciation`, `india-depreciation`.
- GPA and CGPA: `gpa-calculator`, `cgpa-to-percentage`.

Still open from those items:
- Rent vs buy, regional area units and carpet area.
- The gradebook (weighted categories, drop lowest).
- UK capital allowances.
- AQL reduced inspection.
- Takt time, MTBF and MTTR.
- 5 Whys, A3 and fishbone templates.

Also built outside the list: **Convert Anything** (`convert-anything`), one screen that detects any dropped file or pasted text and converts it. Data formats convert any to any on the device: JSON, JSON5, JSONC, NDJSON, YAML, TOML, XML, INI, .env, .properties, HCL, plist, CSV, TSV, Excel, Markdown and HTML tables, MessagePack, CBOR, BSON, Avro, Parquet and Protobuf, plus SQL INSERT output. Documents, pictures, sound, video and archives go to the existing converter modes. Pairs such as `xml-to-json`, `parquet-to-csv` and `avro-to-json` are aliases of it. It serves the format-conversion jobs of Engineering and Data & Analytics; the counts above predate it.

| # | Build | Serves | Eff | Reach | Pain | Score |
|---:|---|---|:-:|:-:|:-:|---:|
| 1 | **Anonymise columns** in CSV or Excel: salted hash, mask, fake, drop, date shift, generalise (ZIP3, age bands), small-cell suppression | Data, HR, Healthcare, Government | S | H | 3 | 9 |
| 2 | **ID and account masking presets** for the redactors: keep last 4 digits, national IDs (Aadhaar first 8, SSN, NI number and others), plus a card Luhn and network checker | Banking, Real estate, Legal, Support | S | H | 3 | 9 |
| 3 | **Secret and token patterns** in `text-redactor` (JWT, API and cloud keys), consistent pseudonyms, large log files | Software, Engineering, Support | S | H | 3 | 9 |
| 4 | **Rental deal analyser**: yield, cap rate, cash-on-cash, DSCR, GRM | Real estate, Banking | S | H | 3 | 9 |
| 5 | **Grant budget** with direct and indirect costs (US MTDC de minimis rate, other funders as presets) | Government & Non-profit | S | H | 3 | 9 |
| 6 | **Clinical calculators**: BSA, eGFR, CrCl, QTc, dose (mg/kg), drip rate, lab units (mg/dL to mmol/L) | Healthcare | S | H | 3 | 9 |
| 7 | **Process capability and Pareto**: Cp, Cpk, Pp, Ppk with spec limits; sorted Pareto with cumulative line | Manufacturing, Operations | S | H | 3 | 9 |
| 8 | **Marketplace image presets**: pad to white at a fill %, minimum size, per marketplace, with a rules check | Retail & E-commerce | S | H | 3 | 9 |
| 9 | **Filing deadline calculator** with court and public-holiday calendars per region | Legal, Legal services | S | H | 3 | 9 |
| 10 | **Submission similarity**: % similarity for a pair, n × n matrix for a class | Education | S | H | 3 | 9 |
| 11 | **Readability scores**: Flesch, grade level, passive voice, plain-language hints in `text-statistics` | Marketing, Product, Education, Healthcare, Government | S | H | 2 | 6 |
| 12 | **Snippet library** with variables, copy to clipboard (a planned job in Support) | Support, Sales | S | H | 2 | 6 |
| 13 | **AR and AP ageing** buckets from an invoice list | Finance | S | H | 2 | 6 |
| 14 | **Bulk UTM builder** from a sheet, with naming presets | Marketing | S | H | 2 | 6 |
| 15 | **Depreciation schedules** per region: straight-line, declining balance, India Companies Act and IT Act blocks, US MACRS, UK capital allowances (planned in Finance) | Finance, Banking | S | H | 2 | 6 |
| 16 | **SaaS and growth metrics**: MRR, ARR, churn, NRR, LTV, CAC, engagement rate | Software, Sales, Product, Marketing | S | H | 2 | 6 |
| 17 | **ABC/XYZ analysis**, stock cover and inventory turnover from a sales export | Operations, Retail, Logistics | S | H | 2 | 6 |
| 18 | **OEE** with the six big losses, plus takt time, MTBF and MTTR | Manufacturing, Operations | S | H | 2 | 6 |
| 19 | **AQL sampling plan** lookup (ISO 2859-1 / ANSI Z1.4) | Manufacturing, Retail | S | H | 2 | 6 |
| 20 | **Video watermark and video join** | Media, Marketing | S | H | 2 | 6 |
| 21 | **Platform video spec checker** and safe-zone overlay for Reels, Shorts and TikTok | Media, Marketing | S | H | 2 | 6 |
| 22 | **Bulk user CSV builder** for AD, Entra ID, Google Workspace and Okta (planned in IT & Admin) | IT & Admin, HR | S | M | 3 | 6 |
| 23 | **Release notes from commits** (conventional commits; paste a log or read a repo) | Engineering, Product | S | H | 2 | 6 |
| 24 | **Script and legacy-font converters**: Krutidev and other legacy Indic fonts to Unicode, Zawgyi to Unicode, and similar | Government, Everyone | S | H | 2 | 6 |
| 25 | **ICD-10-CM and LOINC lookup** from bundled public files | Healthcare | S | H | 2 | 6 |
| 26 | **Teacher printables**: rubric builder, maths worksheets, word search and bingo, shuffled test versions | Education | S | H | 2 | 6 |
| 27 | **GPA, CGPA and gradebook** (weighted categories, drop lowest, 4.0 / 10-point / percentage) | Education | S | H | 2 | 6 |
| 28 | **Property calculators**: affordability, rent vs buy, seller net sheet, materials estimate, regional area units, carpet area | Real estate | S | H | 2 | 6 |
| 29 | **Catalogue helpers**: variant and SKU matrix, bulk GTIN check digits, bulk price rules, listing length limits | Retail & E-commerce | S | H | 2 | 6 |
| 30 | **XIRR and NPV** for irregular cash flows | Finance, Banking | S | H | 2 | 6 |
| 31 | **Court bundle**: merge with index page, bookmarks, repagination, exhibit stamps and cover sheets | Legal, Finance, Manufacturing (PPAP packs) | M | H | 3 | 4.5 |
| 32 | **PDF accessibility checker** (PDF/UA machine checks: tags, title, language, alt text) | Government, Education | M | H | 3 | 4.5 |
| 33 | **Local log viewer**: big files, levels, time range, JSON lines, stack traces | Engineering, Support, Software | M | H | 3 | 4.5 |
| 34 | **Fuzzy dedupe and clustering** of values (key collision, n-gram, edit distance) | Data, Sales | M | H | 3 | 4.5 |
| 35 | **Video jump cut** on silence, and **voice noise reduction** | Media, Marketing | M | H | 3 | 4.5 |
| 36 | **8D report builder**, with 5 Whys, A3 and fishbone templates | Manufacturing | M | H | 3 | 4.5 |
| 37 | **Quiz maker and flashcards**: answer keys, versions, Moodle XML / GIFT / QTI and Anki export (planned in Education) | Education | M | H | 3 | 4.5 |
| 38 | **Marketplace fee and profit calculator** with dated fee tables per marketplace and region | Retail & E-commerce | M | H | 3 | 4.5 |
| 39 | **Time tracker** with 0.1-hour rounding into an invoice (planned in Legal services) | Legal services, everyone who bills hours | M | H | 3 | 4.5 |
| 40 | **Product calculators**: RICE/ICE prioritiser, t-test, chi-square, correlation, confusion matrix | Product, Data | S | M | 2 | 4 |

Just below the cut: redaction verifier for received PDFs (4), image to SVG tracing (4), CSP builder (4), `docker run` to Compose (4), Jupyter viewer (4), fillable-form builder (3), search across a folder of documents (3), offline translation (3).

## High-pain, bigger builds

Scored lower only because they are M or L effort. Most are strong local-first stories, because today's tools for them upload regulated or confidential data.

| Build | Serves | Eff | Why it matters |
|---|---|:-:|---|
| **Reconcile tool**: key plus amount ± tolerance and date ± days, one-to-one and many-to-one, review queue; presets for bank rec, vendor statements, stock counts, GST 2B, marketplace settlements, freight invoice audit | Finance, Banking, Retail, Logistics, Operations | M | The month-end chore of every accountant; exact-key compare misses fees, FX and delays |
| **Bank statement mode for PDF to Excel**: join rows across pages, normalise dates and debit/credit, check running balances; bank CSV normaliser | Finance, Banking | M | Statement converters are mostly upload services |
| **Accounting import formats**: Excel to Tally XML and Tally to CSV, DATEV, QuickBooks IIF/QBO, Xero and other bank-import CSVs, OFX/QIF | Finance | M | Each ledger wants its own format; paid converters fill the gap |
| **ISO 20022 and statement formats**: pain.001, pacs.008, camt.052/053/054 as tables; MT940/942 and camt.053 to CSV; NACHA (US) and BACS (UK) file viewers and validators | Banking, Finance | M | Cross-border payments moved to ISO 20022 in 2025; ops staff receive XML they cannot read |
| **HL7 v2 viewer, validator and anonymiser; FHIR viewer and flattener** | Healthcare | M | Online parsers mean disclosing PHI |
| **DICOM viewer, tag editor and anonymiser** | Healthcare | L | Clinics receive imaging on CDs with no viewer |
| **X12 reader** (837/835 claims with CARC/RARC; 204/210/214/856/850/810/997) and **EDIFACT reader**, with CSV export | Healthcare, Logistics, Retail | M | Billers and 3PLs cannot read EDI; online viewers see partner data |
| **Shipping-label crop to 4×6**: per-marketplace presets, drop invoice pages, sort by courier | Retail, Logistics, Operations | M | A daily chore for many online sellers |
| **SPC control charts**: X-bar R/S, I-MR, p/np/c/u, with Western Electric and Nelson rules | Manufacturing | M | Required by automotive customers; small shops pay for add-ins |
| **Container and pallet load planner** | Logistics | L | Web planners cap free use |
| **CAD and 3D viewers**: STL/OBJ/3MF with measurement, DXF, STEP through the engine; G-code preview | Manufacturing | L | Suppliers get CAD files under NDA without CAD seats |
| **Contract key-terms extractor** (dates, parties, notice periods; planned in Legal) | Legal | L | Missed renewals; AI review tools need uploads |
| **PDF/A conversion and check** | Legal, Government | M | Courts and archives require it; not offered today |
| **SBOM and vulnerability scan** (planned in Engineering) | Engineering, Software | L | Security questionnaires and supply-chain rules |

## Data we must not bundle without a licence

- **CPT** codes: licensed by the AMA. HCPCS Level II is public and can ship.
- **SNOMED CT**: licensed per country.
- **Card BIN/IIN tables**: licensed by the card schemes and data vendors. The Luhn check and network detection from public prefixes are fine.
- **Dangerous goods lists** (IATA DGR, ADR, IMDG): licensed.

Usable today: ICD-10-CM (public domain), LOINC (free after accepting its licence), HS 2022 headings, IFSC (an MIT-licensed dataset), GS1 check-digit rules. Tax, fee, duty and stamp-duty tables change often: ship them as dated data files with a visible "rates as of" date and an optional refresh, so tools still work offline.

## Out of scope: jobs that need the network

These jobs reach a third party by nature, so they are not local-first. They are left out of the backlog on purpose:

- posting to social networks, CRM sync, short links with click tracking;
- DNS, MX and TXT lookup, WHOIS, ping, port check and traceroute, live TLS checks, speed tests;
- geocoding and distance matrices, multi-carrier shipment tracking;
- live GSTIN or company-registry status, sanctions and watchlist screening;
- uptime monitoring and a status page (planned in Software & SaaS; a scheduled workflow covers it meanwhile).

Lookups such as DNS, ports and TLS could still run from the local backend without sending data to a tool vendor. If that fits the positioning, a single "Network diagnostics" screen would cover them.

AI-text detection is also left out despite demand: accuracy is poor and false accusations harm students.
