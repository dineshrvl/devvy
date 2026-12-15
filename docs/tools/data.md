# Data

25 screens, 147 tools. [Back to the index](README.md)

- [Anonymise Columns](#anonymise-columns)
- [Code Compare](#code-compare)
- [Convert Anything](#convert-anything)
- [CSV Chart](#csv-chart)
- [CSV Studio](#csv-studio)
- [CSV Tools](#csv-tools)
- [Data Compare](#data-compare)
- [Data Generator](#data-generator)
- [Data Profiler](#data-profiler)
- [Database Studio](#database-studio)
- [DataFrame Studio](#dataframe-studio)
- [JSON Aggregator](#json-aggregator)
- [JSON Compare](#json-compare)
- [JSON Convert](#json-convert)
- [JSON Filter](#json-filter)
- [JSON Formatter](#json-formatter)
- [JSON Path](#json-path)
- [JSON Studio](#json-studio)
- [Notebook Viewer](#notebook-viewer)
- [Reconcile & Match](#reconcile--match)
- [Smart JSON Diff](#smart-json-diff)
- [SQL](#sql)
- [SQL on Files](#sql-on-files)
- [Statistics](#statistics)
- [YAML & XML](#yaml--xml)

## Anonymise Columns

Anonymise or pseudonymise a CSV or Excel file column by column: salted hash, mask, made-up values, date shift, age bands, ZIP3 and postcode prefixes, and small-count suppression, with a preview before you export.

Search name: `anonymise-columns` · runs on the device · updates as you type

Makes a copy of a table that is safer to share: each column is kept, removed, hashed, masked, replaced with made-up values, date-shifted or generalised, as you choose. Preview the result, then download it as CSV or Excel. Use it before sending patient, staff or customer data to a colleague, a vendor or a public release.

1. Paste a CSV or choose a CSV or Excel file.
2. Read the Rules tab: it suggests a method for every column from its name. Copy the rules into Rules and change what you need, one "column: method" per line.
3. Set a salt if you will anonymise more files the same way: the same salt gives the same hashes, pseudonyms are per run.
4. Check the Preview and the Summary warnings, then download the file.

Example:

```
in:  name: pseudonym
email: hash
date_of_birth: year
age: band 10 90
zip: zip3
admitted: shift
out: Ada Lovelace → Alex Adeyemi, ada@example.com → 3f9a…, 1985-12-10 → 1985, 39 → 30-39, 02139 → 021, 2024-03-01 → 2023-11-17
```

- Methods: keep (leave the column as it is); drop (remove the column); clear (empty every cell); hash (salted SHA-256: the same value always gives the same code with the same salt); mask F L (hide all but the first F and last L letters and digits (mask 0 4)); pseudonym (a made-up value, the same for the same input in this run (names, emails, IDs)); shift (move dates by a random number of days per person, so intervals stay true); band W [TOP] (numbers into bands of W (30-39); TOP and above become one band (band 10 90 gives 90+)); prefix N (keep the first N letters and digits (postcode, phone area)); zip3 (US ZIP code to its first 3 digits, and 000 for the 17 sparsely populated areas HIPAA names); outward (UK postcode to its outward code (SW1A 1AA to SW1A)); month (dates to year and month (2024-03)); year (dates to the year (2024)); round N (numbers to the nearest N (round 1000)); suppress K (counts from 1 to K-1 become <K (small-cell suppression)).
- Hash is SHA-256 of the salt followed by the value, cut to the length you choose. Keep the salt private: anyone who has it can test guesses such as a list of email addresses. With the Salt box empty, a random salt for this session is used and shown in the summary.
- Date shift moves all the dates of one person by the same number of days (up to the limit, either way), so lengths of stay and intervals stay true. Choose the person column; without one, the whole table moves together.
- The k-anonymity check groups rows by the columns you list (after the changes) and reports groups smaller than k, where a person could be picked out. It can blank those values or drop those rows.
- This helps with GDPR pseudonymisation and HIPAA Safe Harbor style de-identification, but it does not decide whether data is anonymous: free-text columns, rare values and other files can still identify people. Pseudonymised data is still personal data under GDPR.
- Nothing is uploaded. The key file of pseudonyms, if you ask for it, can undo the pseudonyms: keep it apart from the data.

Input:

- CSV: text (csv). Type, paste, drop a file or open one.
- Or a CSV or Excel file: one file (.csv, .tsv, .tab, .txt, .xlsx, .xlsm, .xlsb, .xls, .ods, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Rules | One "column: method" per line. A column is its name or its number from 1. Columns not listed are kept as they are. Text. Accepts {{variables}}. |  |
| Salt | Used by hash and date shift. The same salt gives the same results on another run or file. Text. Accepts {{variables}}. |  |
| Hash length | Number, from 8 to 64 (characters) | 16 characters |
| Person column (for date shift) | Rows with the same value here have their dates moved by the same number of days. Text. Accepts {{variables}}. |  |
| Largest date shift | Number, from 1 to 3650 (days) | 365 days |
| Dates with slashes are | Dates written 2024-12-31 are always read correctly. One of: Day first (31/12/2024), Month first (12/31/2024) | Day first (31/12/2024) |
| Mask character | Text. Accepts {{variables}}. | * |
| k-anonymity check on | Columns that could identify someone in combination (quasi-identifiers), separated by commas. Text. Accepts {{variables}}. |  |
| Smallest group (k) | Number, from 2 to 100 | 5 |
| Rows in smaller groups | One of: Only report them, Blank those columns (*), Remove the rows | Only report them |
| Sheet | For Excel files: the sheet name or its number from 1. Text. Accepts {{variables}}. |  |
| Download as | One of: Same as the input, CSV, Excel (.xlsx), CSV and Excel | Same as the input |
| Also download the pseudonym key | Original value and its pseudonym, per column. Anyone with it can undo the pseudonyms. On or off | Off |

## Code Compare

Compare two pieces of code or two files in a diff editor and export a unified diff, or fetch one file at two branches, tags or commits of a GitHub, GitLab or Bitbucket Cloud repository set in Connections and compare the two versions. Git mode compares a single file, not whole branches.

Shows the differences between two pieces of text or code, line by line. It can also fetch one file at two branches, tags or commits of a hosted Git repository (GitHub, GitLab or Bitbucket Cloud) and compare those two versions. It does not compare whole branches, folders or pull requests.

1. In "Text or files" mode, paste into each side, or open or drop a file on each side. Both sides can be edited in place.
2. Step through the changes with Previous change and Next change. Switch between Side by side and Inline, and turn on "Ignore whitespace" to hide changes in leading and trailing spaces.
3. Choose "Unified diff" to get the changes as a patch (the format git diff prints, with three lines of context) to copy or save.
4. In "One file from Git" mode, pick a repository, choose the Original and Changed branch (or type a tag or commit SHA), enter the path of the one file to compare or choose "Browse files", then Compare. To compare another file, enter its path and choose Compare again.

- Git mode needs a repository added under Connections, Git Repositories, for GitHub, GitLab or Bitbucket Cloud: its name, its owner (user, organisation or group), the API URL (for example https://api.github.com, or your own server) and a read-only access token. Public repositories work without a token. The token can be a variable such as {{github_token}}.
- Git mode compares exactly one file per comparison: the same path is fetched once at each ref. It does not list which files differ between two branches, and it does not compare folders, whole branches or pull requests. For that, use git diff or the hosting service's compare page.
- Supported services: GitHub and GitHub Enterprise (API URL https://api.github.com or https://host/api/v3), GitLab and self-hosted GitLab (https://gitlab.com/api/v4 or https://host/api/v4) and Bitbucket Cloud (https://api.bitbucket.org/2.0). Bitbucket Server / Data Center is not supported. The service is recognised from the API URL.
- Git requests go from this app straight to the hosting service's API with your token; the Devvy backend is not involved.
- A file that exists on only one side is shown as added or removed. The file list of a very large repository can be incomplete; type the path instead.
- Files over 5 MB are not opened, whether chosen with Open or dropped. In Git mode, a file over 3 MB is not fetched. The language for colouring is detected from the file name or content and can be set by hand.
- The two sides are remembered with the tab only when together they are under 300,000 characters.

## Convert Anything

Drop any file or paste text: its format is detected and it converts to any format it can become. Data formats (JSON, YAML, TOML, XML, CSV, Excel, Parquet, Avro, MessagePack, CBOR, BSON, Protobuf and more) convert here, any to any; documents, pictures, sound, video and archives go through the screen that converts them.

Search name: `convert-anything` · runs on the device · updates as you type

One screen for converting files and text. Drop a file (or several) or paste text: the format is detected from the extension and the content, and it converts to the format you choose. The result says what was detected and lists every format the input can become.

1. Drop one or more files, or paste text in the box.
2. Check "Detected format" in the result. If it is wrong, choose the right one under "From".
3. Choose the target under "To". If the input cannot become it, the result lists the formats it can become.
4. Copy or download the result. Several files come back as one ZIP, with a report of what happened to each.

Example:

```
in:  id,name,address.city
1,Ada,London
out: [
  {
    "id": 1,
    "name": "Ada",
    "address": {
      "city": "London"
    }
  }
]
```

CSV to JSON: the dotted column becomes a nested object.

- Data formats convert here, any to any: JSON, JSON5, JSONC, JSON Lines (NDJSON), YAML (several documents too), TOML, XML, INI, .env, .properties, HCL, plist (XML and binary), CSV, TSV, Excel, Markdown tables, HTML tables, MessagePack, CBOR, BSON, Avro, Parquet and Protocol Buffers; SQL INSERT statements are written only.
- Documents (Word, PowerPoint, PDF, Markdown, HTML, text), pictures, sound and video are converted by the screen that converts them (Word Convert, PDF Convert, Image Converter, Audio Editor, Video Tools and so on), with the same results. A target that needs the engine says so in the list.
- Archives (ZIP, TAR, TAR.GZ, 7z, RAR and the others the Archives screen opens) can be repacked as ZIP, TAR or TAR.GZ.
- Documents and tables meet in records: a table is a list of records, one per row; a column named address.city becomes city inside address, and nested objects written to a table become dotted columns. Lists inside records are written to a table as JSON text.
- XML: attributes are keys with the prefix (default @), element text next to attributes is under #text, and a repeated element becomes a list. Choose "XML elements as lists: Always" for the same shape whatever the count.
- Binary values (bytes) are Base64 text in the text formats; 64-bit integers stay exact in the binary formats and become text in JSON when they are too large for a JavaScript number. Dates are ISO 8601 text in formats without a date type.
- Protocol Buffers needs the .proto text and the message type: choose Protocol Buffers under From or To to fill them in.
- Parquet is read when uncompressed or Snappy-compressed, and written with Snappy. Avro reads null, deflate and snappy containers and writes null or deflate, with the schema worked out from the data.
- Comments in YAML, TOML, INI, JSONC and HCL are not carried over.
- Everything runs on this device. The libraries for each format load only when that format is used.

Input:

- Files: one or more files. Drop, browse or paste.
- Or paste text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| From | Detect looks at the file extension and the content. The result says what was found; choose here when it is wrong. One of: Detect, JSON, JSON5, JSON with comments (JSONC), JSON Lines / NDJSON, YAML, TOML, XML, INI, .env, Java .properties, HCL (Terraform), Property list (plist), CSV, TSV, Excel workbook, Markdown table, HTML table, MessagePack, CBOR, BSON, Avro container file, Parquet, Protocol Buffers (binary), Word document, PowerPoint deck, PDF, EPUB e-book, Kindle e-book (MOBI, AZW3), OpenDocument text, Rich Text document, Older Word, WordPerfect or Works document, Apple Pages, Numbers or Keynote file, XPS document, Visio drawing, Publisher file, Email message, MBOX mailbox, vCard contacts, iCalendar calendar, Markdown document, HTML page, Plain text, Picture, Audio, Video, Archive | Detect |
| To | If the input cannot become this format, the result lists what it can become. One of: JSON, JSON5, JSON with comments (JSONC), JSON Lines / NDJSON, YAML, TOML, XML, INI, .env, Java .properties, HCL (Terraform), Property list (plist), CSV, TSV, Excel workbook, Markdown table, HTML table, SQL INSERT statements, MessagePack, CBOR, BSON, Avro container file, Parquet, Protocol Buffers (binary), PDF, Word document (.docx), PowerPoint deck (.pptx), HTML page, Markdown document, Plain text, EPUB e-book, OpenDocument text (.odt), Rich Text (.rtf), OpenDocument spreadsheet (.ods), Excel 97-2003 workbook (.xls), OpenDocument presentation (.odp), vCard contacts (.vcf), iCalendar calendar (.ics), SVG drawing, PNG picture, JPEG picture, WEBP picture, AVIF picture, JPEG XL picture, GIF picture, TIFF picture, BMP picture, ICO picture, MP3 audio, WAV audio, M4A audio, OPUS audio, OGG audio, FLAC audio, MP4 video, MKV video, MOV video, WEBM video, ZIP archive, TAR archive, TAR.GZ archive | JSON |
| Read numbers and true/false in text | CSV, TSV, tables, INI, .env, .properties and XML hold only text. On, 42 and true become a number and a boolean; values with leading zeros stay text. On or off | On |
| First row holds column names | For CSV, TSV and Excel, read and written. On or off | On |
| CSV separator in the input | One of: Detect, Comma ,, Semicolon ;, Pipe \| | Detect |
| Sheet | For an Excel input: the sheet name or its number, counting from 1. Text. Accepts {{variables}}. |  |
| Table number | For Markdown and HTML with several tables. Number, from 1 | 1 |
| Nest dotted column names | From a table to a document: the column address.city becomes "city" inside "address". Nested data written to a table is flattened the same way. On or off | On |
| Indentation | One of: 2 spaces, 4 spaces, Tab, Compact (JSON, XML) | 2 spaces |
| CSV separator | One of: Comma ,, Semicolon ;, Pipe \| | Comma , |
| Quote every value | On or off | Off |
| YAML style | One of: Block (one value per line), Block, short lists and maps inline, Flow ({ } and [ ] everywhere) | Block (one value per line) |
| A list as separate documents (---) | On or off | Off |
| XML attribute prefix | Keys that start with this are attributes: {"@id": 1} is id="1". Text. Accepts {{variables}}. | @ |
| XML text key | The key for an element's text when it also has attributes or children. Text. Accepts {{variables}}. | #text |
| XML elements as lists | One of: Only when repeated, Always (same shape every time) | Only when repeated |
| XML root element | Used when the data has no single top-level key to be the root. Text. Accepts {{variables}}. | root |
| Name for list items | The element (XML) or key (TOML, INI, HCL) that items of a top-level list go under. Text. Accepts {{variables}}. | item |
| SQL table name | Text. Accepts {{variables}}. | data |
| SQL dialect | One of: PostgreSQL, MySQL / MariaDB, SQLite, SQL Server | PostgreSQL |
| Include CREATE TABLE | On or off | On |
| Avro compression | One of: Deflate, None | Deflate |
| Proto definition | The .proto text that describes the message. Imports of other files are not followed; google/protobuf well-known types are built in. Text. Accepts {{variables}}. |  |
| Message type | Its name, with or without the package. Text. Accepts {{variables}}. |  |

Also found by searching for: XML to JSON (`xml-to-json`), JSON to XML (`json-to-xml`), XML to YAML (`xml-to-yaml`), YAML to XML (`yaml-to-xml`), XML to CSV (`xml-to-csv`), CSV to XML (`csv-to-xml`), TOML to YAML (`toml-to-yaml`), YAML to TOML (`yaml-to-toml`), TOML to JSON (`toml-to-json`), JSON to TOML (`json-to-toml`), CSV to YAML (`csv-to-yaml`), YAML to CSV (`yaml-to-csv`), JSON to Parquet (`json-to-parquet`), Parquet to JSON (`parquet-to-json`), CSV to Parquet (`csv-to-parquet`), Parquet to CSV (`parquet-to-csv`), Parquet to Excel (`parquet-to-xlsx`), Excel to Parquet (`xlsx-to-parquet`), NDJSON to CSV (`ndjson-to-csv`), CSV to NDJSON (`csv-to-ndjson`), NDJSON to JSON (`ndjson-to-json`), JSON to NDJSON (`json-to-ndjson`), MessagePack to JSON (`msgpack-to-json`), JSON to MessagePack (`json-to-msgpack`), CBOR to JSON (`cbor-to-json`), JSON to CBOR (`json-to-cbor`), BSON to JSON (`bson-to-json`), JSON to BSON (`json-to-bson`), Avro to JSON (`avro-to-json`), JSON to Avro (`json-to-avro`), Avro to CSV (`avro-to-csv`), CSV to Avro (`csv-to-avro`), plist to JSON (`plist-to-json`), JSON to plist (`json-to-plist`), HCL to JSON (`hcl-to-json`), JSON to HCL (`json-to-hcl`), HCL to YAML (`hcl-to-yaml`), Protobuf to JSON (`protobuf-to-json`), JSON to Protobuf (`json-to-protobuf`), Markdown table to CSV (`markdown-table-to-csv`), CSV to Markdown table (`csv-to-markdown-table`), Markdown table to JSON (`markdown-table-to-json`), JSON to Markdown table (`json-to-markdown-table`), HTML table to CSV (`html-table-to-csv`), CSV to HTML table (`csv-to-html-table`), HTML table to JSON (`html-table-to-json`), JSON5 to JSON (`json5-to-json`), JSON to JSON5 (`json-to-json5`), JSONC to JSON (`jsonc-to-json`), TSV to JSON (`tsv-to-json`), JSON to TSV (`json-to-tsv`), INI to YAML (`ini-to-yaml`), .env to YAML (`env-to-yaml`), Properties to YAML (`properties-to-yaml`), Excel to YAML (`xlsx-to-yaml`), YAML to Excel (`yaml-to-xlsx`), XML to Excel (`xml-to-xlsx`).

## CSV Chart

Draw a bar, line, area, scatter, pie or histogram chart from CSV data: several series, a second axis, sums, averages and counts per category, and export as PNG, SVG or data.

Draws a chart from CSV data without a spreadsheet. Paste a table or load a file, pick the chart type and the columns, and download the picture. Six types are available: bar, line, area, scatter, pie and histogram.

1. Paste CSV on the left or drop a file. The first row must hold the column names.
2. Choose a chart type at the top.
3. In Settings, pick the column for the X axis (the labels along the bottom) and click one or more number columns for the Y axis. Each becomes its own series.
4. If several rows share the same X value, choose how to combine them under "Rows that share an X value": sum, average, median, count and so on.
5. Add a title and axis titles if wanted, then download PNG or SVG, or copy the chart as an image.

- The columns are guessed when data is loaded. Change them in Settings if the guess is wrong.
- With no Y column chosen, the chart counts the rows for each X value.
- "Split into series by" draws one series for each value of another column, using the first Y column only. The eight most common values get their own series and the rest are combined as "Other".
- The small R button on a Y column draws it as a line against a second axis on the right. Use it when two series have very different sizes.
- A pie chart uses one column for slice size and shows 12 slices at most by default; the smallest are combined as "Other". A histogram counts how many values of one column fall into each range. A scatter chart needs numbers on both axes.
- Cells that are not numbers are left out of the chart without a warning.
- A logarithmic axis cannot show zero or negative values.
- PNG is saved at twice the size on screen. SVG is a vector file that stays sharp at any size, for documents and print. "Data CSV" downloads the numbers the chart shows, after combining.
- Files larger than 1 MB are charted straight from the file and are not shown as text. For more than 2,000 rows, rows are summed per X value unless you choose otherwise.
- Pasted data is remembered on this device. The chart settings are not, apart from the chart type.

Also found by searching for: CSV chart (`csv-chart`).

## CSV Studio

Open a CSV file of any size in a spreadsheet grid, read in a background thread on this device. Typed column filters, multi-column sort, find and replace, cell and column editing with undo, and export to CSV, TSV, JSON, SQL or Excel.

A spreadsheet-style screen for looking at and editing a CSV file. CSV (comma-separated values) is a plain-text table with one row per line. Open a file of any size, search and filter the rows, sort them, correct values, add or remove rows and columns, then save the file or export it in another format.

1. Drop a CSV or TSV file on the screen, choose one, or paste CSV text and press "Open as a table". Sample loads a small example.
2. Find rows: type in the search box to keep rows that contain every word you type, in any column. Click a column heading to see its type, statistics and most common values, and to add a filter for that column.
3. Sort: click the arrow at the right of a column heading. Hold Shift and click another to sort by several columns.
4. Edit: double-click a cell or press Enter to change it, press Delete to clear it. Use the row and column buttons to add, delete, rename, move or duplicate, or drag a column heading to move the column. Ctrl+Z undoes and Ctrl+Shift+Z redoes.
5. Replace many values at once with Find and replace (Ctrl+F).
6. Save writes your edits back to the file. Export gives CSV, TSV, JSON, SQL or an Excel workbook.

- Save writes the whole table in its original order and original separator, whatever filter or sort is showing. Export writes only the rows currently shown, in the order shown, and adds "-view" to the file name when a filter or sort is active.
- In browsers that cannot write to files directly, Save downloads a copy.
- Filters depend on the column type: text columns offer contains, equals, starts with and patterns; number and date columns offer comparisons and ranges; true/false columns offer is true and is false. If a type is detected wrongly, change it in the column panel.
- Clicking a value in the list of most common values keeps only rows with that value. Click more values to add them.
- SQL export writes a CREATE TABLE statement and INSERT statements. Set the table name and the database dialect in the export menu.
- An Excel workbook holds at most 1,048,575 data rows. JSON export turns plain numbers and true/false into real values.
- Undo remembers the last 200 changes. Opening another file, or switching "First row holds column names", clears the undo history.
- Small tables (up to 20,000 cells) are remembered on this device and reopened next time. Larger ones are held in memory only, so save before you leave.
- Above about 150,000 rows, filtering and sorting take a moment and column statistics are worked out only when you ask.
- Rows with a different number of values from the header are padded with empty cells and counted in a warning.
- The whole file is loaded into memory. Very large files are limited by the memory of this device.

Also found by searching for: CSV studio (`csv-studio`).

## CSV Tools

Format, check, clean, convert, sort, filter, join and reshape CSV text or files, and see what each column holds. Large input is parsed in a background thread on this device.

### Format

Search name: `csv-formatter` · runs on the device · updates as you type

Rewrites CSV neatly, or lays it out so people can read it. CSV (comma-separated values) is a plain-text table: one row per line, with the values separated by commas. Choose tidy CSV for a clean file, aligned columns for reading or pasting into a message, or a Markdown table for documentation.

Example:

```
in:  name,city,age
Ada,London,36
Linus,Helsinki,28
out: name  | city     | age
------+----------+----
Ada   | London   | 36
Linus | Helsinki | 28
```

With Output set to "Aligned columns".

- Tidy CSV keeps the data and normalises the writing: quotes only where they are needed, one line ending style, no empty lines, and short rows padded to the full width.
- Aligned columns and Markdown tables are for reading. They are no longer CSV and cannot be loaded back as data reliably. Aligned columns need a fixed-width font.
- Line breaks inside a value become a space in aligned output and <br> in a Markdown table.
- A file chosen under "Or a CSV file" is used instead of the pasted text. Remove the file to go back to the text.
- A result longer than about 1.5 million characters is offered as a file to download, not shown on screen.

Input:

- CSV: text (csv). Type, paste, drop a file or open one.
- Or a CSV file: one file (.csv, .tsv, .tab, .txt, text/csv, text/tab-separated-values, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Separator in the input | The character between values. Leave on Detect unless the columns come out wrong. One of: Detect, Comma ,, Semicolon ;, Tab, Pipe \| | Detect |
| Output | One of: Tidy CSV, Aligned columns, Markdown table | Tidy CSV |
| Quote every value | Puts double quotes around all values. Normally only values containing the separator, a quote or a line break are quoted. On or off | Off |
| Trim spaces around values | On or off | On |
| First row holds column names | Turn off when the first row is data. The columns are then called Column 1, Column 2 and so on. On or off | On |

### Validate

Search name: `csv-validator` · runs on the device · updates as you type

Checks a CSV file for the faults that make imports fail: rows with too many or too few values, broken quotes, and missing or repeated column names. Use it before loading a file into a database, a spreadsheet or another system.

1. Paste the CSV or choose a file.
2. Read the verdict on the Result tab.
3. Open the Problems tab for the row number and description of each finding. Row 1 is the first line of the file.

Example:

```
in:  id,name,email
1,Ada,ada@example.com
2,"Linus,linus@example.com
3,Grace
out: Verdict  2 problems to fix
Row 3    Quoted field unterminated
Row 3    Has 2 fields, expected 3
```

- Problems to fix: a row with a different number of values from the rest, a quote that is never closed, a column with no name, and a column name used twice.
- Minor notes, which do not make the file invalid: empty lines, and values with spaces before or after them.
- The check is about structure only. It does not know what the values should be, so a wrong date or a misspelt name passes.
- The "expected" count in a message is the number of column names in the header row. A row wider than the header is reported with its real width, for example "Has 5 fields, expected 4", and the columns beyond the header are reported as having no name.
- Column names are compared without regard to capital letters, so "Name" and "name" count as the same name.
- A file chosen under "Or a CSV file" is used instead of the pasted text. Remove the file to go back to the text.

Input:

- CSV: text (csv). Type, paste, drop a file or open one.
- Or a CSV file: one file (.csv, .tsv, .tab, .txt, text/csv, text/tab-separated-values, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Separator in the input | The character between values. Leave on Detect unless the columns come out wrong. One of: Detect, Comma ,, Semicolon ;, Tab, Pipe \| | Detect |
| First row holds column names | Turn off when the first row is data. The columns are then called Column 1, Column 2 and so on. On or off | On |

### Clean

Search name: `csv-cleaner` · runs on the device · updates as you type

Fixes the common untidiness in a CSV file in one pass: stray spaces, empty rows and columns, and repeated rows. Use it on exports from spreadsheets and forms before analysing or importing them.

Example:

```
in:  First Name, startDate ,empty
 Ada   Lovelace ,2019,
,,
Ada Lovelace,2019,
out: first_name,start_date
Ada Lovelace,2019
```

With Column names set to snake_case. The second data row became a duplicate once its spaces were tidied.

- The What changed tab counts what was removed. Check it before replacing your file.
- Rows count as duplicates when every value matches after spaces are trimmed. Capital letters matter. The first copy is kept.
- A column is empty when it has no value in any row, even if it has a name.
- "Collapse repeated spaces" also turns line breaks and tabs inside a value into a single space.
- The first row is always treated as column names. Rows shorter than the header are padded with empty values.
- The separator is detected from the input unless you choose one, and the result is written with the same separator.

Input:

- CSV: text (csv). Type, paste, drop a file or open one.
- Or a CSV file: one file (.csv, .tsv, .tab, .txt, text/csv, text/tab-separated-values, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Trim spaces around values | On or off | On |
| Collapse repeated spaces | On or off | On |
| Remove empty rows | On or off | On |
| Remove empty columns | On or off | On |
| Remove duplicate rows | On or off | On |
| Column names | Rewrites the names in the first row. snake_case turns "First Name" and "firstName" into first_name, which suits databases and code. One of: Leave as they are, snake_case, lower case, Title Case | Leave as they are |
| Separator in the input | The character between values. Leave on Detect unless the columns come out wrong. One of: Detect, Comma ,, Semicolon ;, Tab, Pipe \| | Detect |

### Change separator

Search name: `csv-delimiter-converter` · runs on the device · updates as you type

Rewrites a delimited file with a different character between the values: comma, semicolon, tab or pipe (|). Use it when a program expects another separator, for example a spreadsheet set to a European locale, which reads semicolons.

Example:

```
in:  name,note
Ada,"likes tea, coffee"
Linus,"a;b"
out: name;note
Ada;likes tea, coffee
Linus;"a;b"
```

Quotes are added or removed as the new separator requires, so no value is split or joined.

- Every row is converted as it is, the first row included. Empty lines are dropped.
- Only the separator changes. Decimal commas inside numbers are not converted to decimal points.
- Choose Tab under To for TSV (tab-separated values), which pastes straight into spreadsheet cells, or Tab under From to turn cells copied from a spreadsheet into CSV. A value that itself contains a tab or a line break is put in quotes; some simple TSV readers do not understand quotes.
- A file chosen under "Or a CSV file" is used instead of the pasted text. Remove the file to go back to the text.

Input:

- CSV: text (csv). Type, paste, drop a file or open one.
- Or a CSV file: one file (.csv, .tsv, .tab, .txt, text/csv, text/tab-separated-values, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| From | The character between values. Leave on Detect unless the columns come out wrong. One of: Detect, Comma ,, Semicolon ;, Tab, Pipe \| | Detect |
| To | One of: Comma ,, Semicolon ;, Tab, Pipe \| | Semicolon ; |
| Quote every value | On or off | Off |

### CSV to JSON

Search name: `csv-to-json` · runs on the device · updates as you type

Converts a CSV table to JSON, the data format most web services and programs exchange. Each row becomes one object whose keys are the column names.

Example:

```
in:  name,city,age
Ada,London,36
out: [
  {
    "name": "Ada",
    "city": "London",
    "age": 36
  }
]
```

- "List of rows" writes each row as a plain list, with the column names as the first row. "One list per column" writes one entry per column holding all its values.
- With real values on, only plain numbers and the words true and false are converted. Numbers with a leading zero, with more than 15 digits or with thousands separators stay as text, so codes and long IDs are not damaged. "yes" and "no" stay as text.
- Two columns with the same name collide in the object shapes: only the last one is kept. Rename one first.
- A file chosen under "Or a CSV file" is used instead of the pasted text. Remove the file to go back to the text.
- A result longer than about 1.5 million characters is offered as a file to download, not shown on screen.

Input:

- CSV: text (csv). Type, paste, drop a file or open one.
- Or a CSV file: one file (.csv, .tsv, .tab, .txt, text/csv, text/tab-separated-values, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Shape | How the table is arranged in the JSON. A list of objects is what most programs expect. One of: List of objects, List of rows, One list per column | List of objects |
| Turn numbers and true/false into real values | Empty cells become null. Values such as 007 stay as text. On or off | On |
| Indentation | One of: 2 spaces, 4 spaces, None | 2 spaces |
| Separator in the input | The character between values. Leave on Detect unless the columns come out wrong. One of: Detect, Comma ,, Semicolon ;, Tab, Pipe \| | Detect |
| First row holds column names | Turn off when the first row is data. The columns are then called Column 1, Column 2 and so on. On or off | On |

### JSON to CSV

Search name: `json-to-csv` · runs on the device · updates as you type

Converts JSON to a CSV table that opens in a spreadsheet. Each object in the list becomes a row and each key becomes a column.

Example:

```
in:  [{"id":1,"name":"Ada","address":{"city":"London"},"tags":["maths","code"]},
 {"id":2,"name":"Linus","active":true}]
out: id,name,address.city,tags,active
1,Ada,London,maths; code,
2,Linus,,,true
```

- The input should be a list of objects. A single object becomes one row, a list of lists is read as rows with the first as column names, and an object that holds exactly one list of objects is unwrapped to that list.
- Columns are the keys of all objects together, in the order first seen. A key missing from an object leaves an empty cell.
- Nested objects become columns named with dots, such as address.city. A list of plain values is joined with "; ". A list of objects is kept as JSON text in one cell.
- With "Spread nested objects into columns" off, every nested object or list is written as JSON text in one cell.
- null becomes an empty cell, so null and an empty string cannot be told apart afterwards.

Input:

- JSON: text (json). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Separator | One of: Comma ,, Semicolon ;, Tab, Pipe \| | Comma , |
| Spread nested objects into columns | address.city becomes its own column. On or off | On |
| Include column names | On or off | On |
| Quote every value | On or off | Off |

### Duplicates

Search name: `csv-duplicates` · runs on the device · updates as you type

Finds rows that appear more than once in a CSV file. It can give you the file with the extra copies removed, or only the extra copies so you can inspect them. Name columns to treat rows as duplicates when only those match, for example the same email address.

Example:

```
in:  id,name
1,Ada
2,Grace
1,Ada
out: id,name
1,Ada
2,Grace
```

- The first copy of each row is kept and later copies are removed. Row order does not change.
- Spaces around values are ignored when comparing. Capital letters matter unless "Ignore upper and lower case" is on.
- "Only the duplicates" lists the later copies, not the first occurrence of each.
- In the Summary tab, "Values that repeat" is the number of different rows (or column values) that occur more than once.
- The separator is detected from the input unless you choose one, and the result is written with the same separator.

Input:

- CSV: text (csv). Type, paste, drop a file or open one.
- Or a CSV file: one file (.csv, .tsv, .tab, .txt, text/csv, text/tab-separated-values, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Show | What the first tab holds. One of: File without duplicates, Only the duplicates | File without duplicates |
| Compare these columns | Separate names with commas. Use the column name, or its number counting from 1. Text. Accepts {{variables}}. |  |
| Ignore upper and lower case | On or off | Off |
| Separator in the input | The character between values. Leave on Detect unless the columns come out wrong. One of: Detect, Comma ,, Semicolon ;, Tab, Pipe \| | Detect |

### Missing values

Search name: `csv-missing` · runs on the device · updates as you type

Finds the gaps in a CSV file: empty cells and placeholders such as N/A or null. It can report them, remove the rows that have them, or fill them with a value of your choice.

1. Paste the CSV or choose a file. The report shows how many values each column lacks and which rows have gaps.
2. To change the data, set Do to "Remove rows with a missing value" or "Fill missing values".
3. To act on some columns only, name them under "Only these columns".

Example:

```
in:  id,name,email
1,Ada,
2,,linus@example.com
3,Grace,grace@example.com
out: name   1 missing (33.3%)
email  1 missing (33.3%)
Rows with gaps: 2, complete rows: 1
```

- Placeholders are matched as whole cell values, ignoring capital letters and surrounding spaces. Edit "Also count as missing" to match your file; a real value of "-" or "none" would otherwise count as missing.
- In the By column table, "Present" is the number of rows that already had a value in that column, and "Missing" is the number that did not. Both describe the file as it came in.
- With "Fill missing values", the By column table gains a "Filled by this run" column and the Summary tab gives the total number of cells that were filled.
- Row numbers count the header as row 1, so the first data row is row 2.
- Filling puts the same text in every gap. It does not calculate averages or copy the value from the row above.
- The By column report always covers every column, whatever is entered under "Only these columns".

Input:

- CSV: text (csv). Type, paste, drop a file or open one.
- Or a CSV file: one file (.csv, .tsv, .tab, .txt, text/csv, text/tab-separated-values, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Do | One of: Report missing values, Remove rows with a missing value, Fill missing values | Report missing values |
| Fill with | Text. Accepts {{variables}}. | 0 |
| Only these columns | Use the column name, or its number counting from 1. Text. Accepts {{variables}}. |  |
| Also count as missing | Empty cells always count. Text. Accepts {{variables}}. | NA, N/A, null, none, NaN, - |
| Separator in the input | The character between values. Leave on Detect unless the columns come out wrong. One of: Detect, Comma ,, Semicolon ;, Tab, Pipe \| | Detect |

### Sort and filter

Search name: `csv-sort-filter` · runs on the device · updates as you type

Keeps only the rows of a CSV file that meet a condition, and puts them in order by one column. Use it to pull out one department, one date range or the top ten of something.

1. Paste the CSV or choose a file.
2. To filter, name the column, choose a comparison and enter the value. Choose "No filter" to keep every row.
3. To sort, name a column under "Sort by column". Leave it empty to keep the original order.
4. Set "Keep at most" to cut the result to the first rows, for example 10 for a top ten.

Example:

```
in:  The sample file with Sort by column: salary, Largest first, department equals Engineering
out: The four Engineering rows: Grace Hopper (131500) twice, then Ada Lovelace (125000), then the row whose salary is N/A.
```

- Numbers are compared as numbers, including values with thousands separators, currency signs or a % sign. Other values are compared as text.
- When more than half of the filled cells in the sort column are numbers, the numbers come first in the chosen order and text such as N/A goes after them, in both directions. In a column that is mostly text, a number counts as smaller than any text.
- Empty cells always go last, in both directions.
- "is greater than" and the similar comparisons against a number skip cells that are not numbers. Dates written year first (2021-09-01) compare correctly as text.
- "matches pattern" takes a regular expression, a pattern language for text. For example ^A matches values that start with A.
- Only one filter and one sort column are available here. For several of each, use CSV Studio.
- The filter runs first, then the sort, then the row limit.

Input:

- CSV: text (csv). Type, paste, drop a file or open one.
- Or a CSV file: one file (.csv, .tsv, .tab, .txt, text/csv, text/tab-separated-values, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Sort by column | Use the column name, or its number counting from 1. Text. Accepts {{variables}}. | salary |
| Order | One of: Smallest first, Largest first | Largest first |
| Filter column | Use the column name, or its number counting from 1. Text. Accepts {{variables}}. | department |
| Keep rows where it | One of: No filter, contains, does not contain, equals, does not equal, starts with, ends with, is greater than, is at least, is less than, is at most, is empty, is not empty, matches pattern | equals |
| Value | Text. Accepts {{variables}}. | Engineering |
| Match case | Applies to the filter only. When off, "engineering" matches "Engineering". On or off | Off |
| Keep at most | 0 keeps every row. Number, from 0 (rows) | 0 rows |
| Separator in the input | The character between values. Leave on Detect unless the columns come out wrong. One of: Detect, Comma ,, Semicolon ;, Tab, Pipe \| | Detect |

### Merge columns

Search name: `csv-merge-columns` · runs on the device · updates as you type

Joins two or more columns of a CSV file into one, with text of your choice between the values. Use it to build a full name from first and last name, or an address from its parts.

Example:

```
in:  first,last,age
Ada,Lovelace,36   (Columns: first, last · Between: a space · Name: full_name)
out: full_name,age
Ada Lovelace,36
```

- The new column takes the place of the leftmost merged column. The originals are removed unless "Keep the original columns" is on.
- Empty values are left out, so no stray separator appears where a value is missing.
- Without a name, the new column is named after the merged ones joined with underscores, for example first_last.

Input:

- CSV: text (csv). Type, paste, drop a file or open one.
- Or a CSV file: one file (.csv, .tsv, .tab, .txt, text/csv, text/tab-separated-values, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Columns to merge | In the order they should appear. Use the column name, or its number counting from 1. Text. Accepts {{variables}}. | name, department |
| Put between the values | Text. Accepts {{variables}}. |  -  |
| Name of the new column | Text. Accepts {{variables}}. |  |
| Keep the original columns | On or off | Off |
| Separator in the input | The character between values. Leave on Detect unless the columns come out wrong. One of: Detect, Comma ,, Semicolon ;, Tab, Pipe \| | Detect |

### Split a column

Search name: `csv-split-column` · runs on the device · updates as you type

Breaks one column of a CSV file into several at a chosen character, such as a space, comma or hyphen. Use it to separate first and last names, or a code such as AB-1234 into its parts.

Example:

```
in:  name,age
Ada King Lovelace,36
Cher,70   (Split at: a space · Most parts: 2)
out: first_name,last_name,age
Ada,King Lovelace,36
Cher,,70
```

- With "Most parts" set, text after the last allowed split stays together in the final part. Rows with fewer parts get empty cells.
- The number of new columns is set by the row with the most parts. Columns without a name from you are numbered, for example name_3.
- Each part is trimmed of surrounding spaces.
- With a pattern and a part limit, the text kept in the last part is rejoined with single spaces, so the original separators there are lost.

Input:

- CSV: text (csv). Type, paste, drop a file or open one.
- Or a CSV file: one file (.csv, .tsv, .tab, .txt, text/csv, text/tab-separated-values, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Column to split | Use the column name, or its number counting from 1. Text. Accepts {{variables}}. | name |
| Split at | A space by default. Text. Accepts {{variables}}. |   |
| Split at a pattern (regular expression) | Reads "Split at" as a pattern. For example [,;] splits at a comma or a semicolon, and \s+ at any run of spaces. On or off | Off |
| Names of the new columns | Text. Accepts {{variables}}. | first_name, last_name |
| Most parts | 0 for no limit. Extra text stays in the last part. Number, from 0 | 2 |
| Keep the original column | On or off | Off |
| Separator in the input | The character between values. Leave on Detect unless the columns come out wrong. One of: Detect, Comma ,, Semicolon ;, Tab, Pipe \| | Detect |

### Analyse columns

Search name: `csv-analyzer` · runs on the device · updates as you type

Gives an overview of an unfamiliar CSV file: what kind of data each column holds, how many values are missing or distinct, the range and average of number columns, and the most common values. Use it as a first look before cleaning or importing a file.

Example:

```
in:  name,age,city
Ada,36,London
Linus,,Helsinki
Grace,85,New York
out: age  integer, 2 filled, 1 missing, min 36, max 85, mean 60.5
name, city  text, 3 unique values each
```

- Type is worked out from the values: integer (whole numbers), number, boolean (true, false, yes, no), date, or text. "mixed" means the column holds several kinds and less than 90% of it is text.
- Mean, median and standard deviation are given for number columns only. For other columns Min and Max are the first and last values in character order, where capital letters come before lower-case ones.
- Numbers with thousands separators, currency signs, a % sign or brackets for negatives are understood.
- Most common shows the top three values with their counts.
- Dates are recognised by their shape only. They are not checked against the calendar.
- The File tab adds totals for the whole file, including duplicate and uneven rows.

Input:

- CSV: text (csv). Type, paste, drop a file or open one.
- Or a CSV file: one file (.csv, .tsv, .tab, .txt, text/csv, text/tab-separated-values, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Count as missing | Empty cells always count. Text. Accepts {{variables}}. | NA, N/A, null, none, NaN, - |
| Separator in the input | The character between values. Leave on Detect unless the columns come out wrong. One of: Detect, Comma ,, Semicolon ;, Tab, Pipe \| | Detect |

### Join two files

Search name: `csv-join` · runs on the device · updates as you type

Matches the rows of two files on a shared key, such as an ID or an email address, and puts the columns of file B next to the matching rows of file A. It does what VLOOKUP, XLOOKUP or a Power Query merge does, without formulas, and can also list the rows that have no match.

1. Paste or choose file A (the main list) and file B (the lookup table). Files can be CSV, TSV or Excel; the first sheet is used unless you name one.
2. Enter the key column of each file. If both use the same name, fill in only the first.
3. Pick the kind of join. Left keeps every row of A, as VLOOKUP does; Inner keeps only matches; the two "Only in" choices list the rows without a match.
4. Optionally name the columns of B to bring across. The result can be copied or downloaded as CSV.

Example:

```
in:  A: id,name / 1,Ada / 2,Linus
B: id,team / 1,Core
out: id,name,team / 1,Ada,Core / 2,Linus,
```

Left join on id. Linus has no row in B, so his team is empty.

- Keys are compared as text. Spaces around them are ignored unless you turn that off; turn on "Ignore case" for emails and names.
- For a key made of several columns, list them separated by commas, in the same order for both files.
- When a key appears more than once in B, every match gives a row, as in SQL. Choose "First match only" to behave like VLOOKUP.
- A column of B whose name is already used in A gets " (B)" after its name.
- Both files are read on this device. Excel cells are read as they are displayed, with dates as yyyy-mm-dd.

Input:

- File A (CSV): text (csv). Type, paste, drop a file or open one.
- File B (CSV): text (csv). Type, paste, drop a file or open one.
- Or file A: one file (.csv, .tsv, .txt, .xlsx, .xlsm, .xls, .ods). Drop, browse or paste.
- Or file B: one file (.csv, .tsv, .txt, .xlsx, .xlsm, .xls, .ods). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Key column in A | Use the column name, or its number counting from 1. Several columns: separate them with commas. Text. Accepts {{variables}}. | id |
| Key column in B | Leave empty when it has the same name as in A. Text. Accepts {{variables}}. |  |
| Join | One of: Left: every row of A, with B’s columns where the key matches (VLOOKUP), Inner: only rows whose key is in both files, Full: every row of both files, Right: every row of B, with A’s columns where the key matches, Only in A: rows of A whose key is not in B, Only in B: rows of B whose key is not in A | Left: every row of A, with B’s columns where the key matches (VLOOKUP) |
| Columns of B to bring across | Separate names with commas. Use the column name, or its number counting from 1. Text. Accepts {{variables}}. |  |
| When a key is in B more than once | One of: A row for every match (SQL), First match only (VLOOKUP) | A row for every match (SQL) |
| Ignore case in keys | On or off | Off |
| Ignore spaces around keys | On or off | On |
| Sheet in Excel file A | Text. Accepts {{variables}}. |  |
| Sheet in Excel file B | Text. Accepts {{variables}}. |  |

Also found by searching for: CSV to TSV (`csv-to-tsv`), TSV to CSV (`tsv-to-csv`).

## Data Compare

Compare the schema and rows of two tables on this device, from CSV, TSV, Excel or JSON files or pasted from a spreadsheet: column types, changed cells by key, and rows found on one side only. Compares files and pasted tables only; it does not connect to databases.

Compares two tables: which columns each has and what type of data is in them (the schema), and which rows differ. A table is a file (CSV, TSV, Excel, JSON) or text you paste. It does not connect to a database; to compare database tables, export each one to a file first. Use it to check an export against an earlier one, or a migrated table against its source.

1. Give a table on the Left and on the Right. Drop or open a file: CSV, TSV, Excel (.xlsx, .xls, .ods), JSON or JSON Lines. Or paste one: choose Paste, or click the side and press Ctrl/Cmd+V, with cells copied from a spreadsheet, CSV or TSV text, or JSON on the clipboard. If a file has several sheets or arrays, pick the one to compare.
2. Optionally enter Key columns (comma separated): the columns that identify a row, such as id. Left empty, a column that is unique on both sides is chosen.
3. Choose Compare.
4. Read the Summary, then the Schema, "Changed cells", "Only left" and "Only right" views. Each view can be copied or downloaded as CSV; from the Summary, the download is the full result as JSON.

- If no column is unique on both sides and you gave no key, whole rows are matched instead: a changed row then appears once under Only left and once under Only right, and there is no Changed cells view.
- Column types are inferred from the values; the files are not asked for a declared type.
- "Trim spaces" is on by default. "Ignore case", "Ignore columns" and "Number tolerance" loosen the comparison further. Turn "Compare rows" off to compare the schema only.
- What is compared: two files, two pasted tables, or one of each. Nothing else. There is no database comparison in this build, and the data sources saved in Connections are not used by this screen: export each table or query result to CSV, Excel or JSON from your database client and compare those.
- The first row of a pasted table is read as the column names. Pasted text is treated as JSON when it starts with [ or {, as tab-separated when its first line has tabs, and otherwise as CSV with the delimiter detected.
- Files and pasted tables are read on this device in a background worker. Nothing is uploaded, and the tables are not kept when the tab closes.

## Data Generator

Generate realistic test data from fields or a JSON Schema, up to a million rows, as JSON, JSON Lines, CSV, TSV, SQL, XML, YAML or Excel, with locales and a seed for repeatable output.

### Fields or JSON Schema

Search name: `generate-data` · runs on the device · updates as you type

Makes rows of realistic fake data (names, emails, addresses, dates, numbers, ids) for testing and demos. Describe the columns as a list of fields or as a JSON Schema, and choose how many rows and which file format.

1. Pick a template or add fields. Give each field a name and a type; the wand button picks a type for each field from its name.
2. Set Rows (1 to 1,000,000), Locale (the language and country that names and addresses come from) and Format: JSON, JSON Lines, CSV, TSV, SQL, XML, YAML or Excel.
3. Up to 2,000 rows the output is rebuilt as you edit. Above that, choose Generate; a progress bar shows the rows done and Cancel stops it.
4. Copy or download the output. To reuse the field list, type a template name and choose Save, or save the template as a file and open it later with "Open template".

- Enter a Seed to get the same rows every time. With the seed empty, each run is different. Relative dates such as "1 year ago" are measured from today 00:00 UTC, so they shift from day to day even with a seed.
- Field names shape the output: address.city nests an object, tags[3] makes an array of three, items[1-4].sku an array of one to four objects.
- A Template field builds text from other fields, for example {firstName|lower}@example.com. A Formula field does arithmetic over other fields, for example round(price * qty, 2). A list such as paid:5, pending:2, failed picks one value by weight.
- "Null %" leaves that share of a field's values empty.
- SQL output has a dialect (PostgreSQL, MySQL / MariaDB, SQLite, SQL Server, Oracle), an optional CREATE TABLE statement and a number of rows per INSERT.
- Excel output is limited to 250,000 rows. Its preview is shown as CSV; Download gives the .xlsx file.
- For large outputs the pane shows only the beginning; Download gives the whole file.
- Saved templates are kept in this browser.

### JSON from a template

Search name: `mock-json` · runs on the device · updates as you type

Generates made-up JSON in exactly the shape you need. You write one example object as a template, and every placeholder in it (an @ sign followed by a data type, such as "@email" or "@int(18,80)") is replaced with a generated value. Everything else is kept exactly as written. Use it to mock an API response.

1. Write the template as JSON. Where a value should be generated, write @ and a type name as the whole string: {"name": "@fullName", "age": "@int(18,80)"}.
2. For a list, write an array with one example item. ["@word", 3] gives exactly 3 items; without a number you get 1 to 3.
3. Set how many records to make and how to wrap them.
4. The Types tab lists every type name and what it produces.

Example:

```
in:  { "id": "@uuid", "plan": "@oneOf(free|pro)", "type": "name", "tags": ["@word", 2] }
out: [
  {
    "id": "0b8f2c1e-6d0a-4f5e-9a3b-7c2d1e4f5a6b",
    "plan": "pro",
    "type": "name",
    "tags": [
      "alias",
      "vero"
    ]
  }
]
```

Generated values are random, so yours will differ. "name" has no @ sign, so it is kept as text.

- Only a string that is a placeholder and nothing else is replaced: "@email" is, "name", "date", "url" and "Contact: @email" are not. Plain strings, numbers, true, false and null are copied as they are.
- The @ sign is used so that placeholders do not clash with {{variables}}. To get text that itself starts with @, double it: "@@ada" gives "@ada".
- An @word that is not a known type, such as "@ada", is kept as text and listed in a Not replaced tab so that a mistyped type name is noticed.
- "Also replace bare type names" brings back the older behaviour, where a string that is exactly a type name is replaced without the @ sign. With it on, ordinary values such as "name", "text", "date", "color" and "url" are replaced too, so leave it off unless a template was written for that behaviour.
- A list can have at most 100 items.
- All values are invented. Names and addresses are English-style, emails use example.com, example.org and example.net, and IBANs and phone numbers are not real.
- Set a Seed other than 0 to get the same data every time.

Input:

- Template: text (json). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Rows | Number, from 1 to 10000 | 5 |
| Seed | 0 gives new data on every run. Any other number repeats the same data. Number, from 0 | 0 |
| Wrap in | Array: a plain list. { data, total }: the list inside an object, as many APIs return it. JSON Lines: one record per line. One of: Array, { data, total }, JSON Lines | Array |
| Minify | On or off | Off |
| Also replace bare type names (older templates) | Off: only "@type" placeholders are replaced. On: a string that is exactly a type name, such as "email" or "int(1,9)", is replaced too. This also replaces ordinary values such as "name", "date" and "url". On or off | Off |

Also found by searching for: Ready-made data sets (`mock-data-generator`), CSV from columns (`mock-csv`).

## Data Profiler

Profile a CSV, Excel, JSON or JSON Lines file: type, missing share, distinct values, min, max, mean, median, standard deviation, top values and a histogram for each column, a correlation matrix, and a one-file HTML report.

A quick first look at a dataset before you analyse it. For every column you see what kind of data it holds, how much is missing, how many different values there are and how the numbers are spread, with a histogram and the most common values. Numeric columns also get a correlation matrix. It all runs on this device, with no Python, so it works in the browser, the desktop app, VS Code and on a phone.

1. Open or drop a file (CSV, TSV, Excel, JSON or JSON Lines), paste a table from a spreadsheet, or try the sample.
2. Read the totals at the top: rows, columns, missing cells and rows that appear more than once.
3. Each column card shows its type and statistics. Numbers get min, max, mean, median, standard deviation, quartiles and a histogram; dates the earliest and latest; text the shortest and longest length. Hover over a bar to see its range and count.
4. The correlation matrix at the bottom compares every pair of numeric columns: red for columns that rise together, blue for one that falls as the other rises.
5. Download the HTML report to share the profile: one file, readable in any browser, with nothing loaded from the internet. JSON copies the raw numbers.

Example:

```
in:  salary column: 52000, 61000, (empty), 75000
out: Type integer, 1 missing (25%), mean 62,666.67, median 61,000, std 11,590.23
```

- The statistics follow pandas: the standard deviation is the sample one (divided by n - 1), quartiles are interpolated, and correlation is Pearson's over the rows where both columns have a number. Results match df.describe() and df.corr().
- Missing means an empty cell or one of NA, N/A, null, NaN, None and -. Missing cells are left out of every statistic.
- A column is a number column when at least 95% of its values are numbers; the others are counted under "Not of this type", so one stray word does not hide the statistics.
- Large files are read and profiled in a background worker, so the page stays responsive. The whole file is read into memory, so files of a few hundred MB need a computer with enough memory.
- Parquet is binary: open it in DataFrame Studio or SQL on Files, which read Parquet, and export it as CSV to profile it here.
- The correlation matrix covers up to 40 numeric columns.

## Database Studio

Connect to PostgreSQL, MySQL or MariaDB, ClickHouse, SQLite, DuckDB, MongoDB and Redis, browse the schema, and run queries in tabs with autocomplete. Results in a grid with paging, sorting, copy and export to CSV, JSON or Excel. Passwords stay in the system keychain; read-only connections and a confirmation before destructive statements.

_needs the backend_

A database client in one screen. Save connections to your databases, browse their databases, schemas, tables and columns, and run queries in several tabs. The Devvy engine on this computer connects to the databases, so this screen needs the desktop app or the VS Code extension.

1. Choose New connection, pick the type of database, and fill in the server, port, user, password and database (or the file, for SQLite and DuckDB). Test connection checks it before you save.
2. Click a connection on the left to open its schema: databases, schemas, tables and views, then columns with their types. Primary keys are marked, and foreign keys show the column they refer to. Double-click a table (or press its play button) to open a query that shows its first 100 rows.
3. Write a query in a tab. Autocomplete offers SQL words and the tables and columns of the parts of the schema you have opened; type a table name and a dot to see its columns.
4. Press Run or Ctrl+Enter to run everything in the tab, or select part of the text to run only that. Several statements separated by semicolons each get a result tab. Explain (Ctrl+Shift+E) shows how the database would run the query.
5. Rows and Time in the toolbar set how many rows are fetched (1,000 by default) and how long a query may run. Cancel stops a running query on the server.
6. In the results, click a column heading to sort (Shift+click to add a column), click a cell to copy it or its row, and use Export for a CSV, JSON or Excel file, tab-separated rows or INSERT statements.
7. History lists the queries you ran; Saved keeps the queries you save with the bookmark button. To keep the tabs themselves, save this screen to a collection: the queries and their connection are saved, never a password.

- Types: PostgreSQL (and compatible servers such as CockroachDB, TimescaleDB, Supabase and Neon), MySQL and MariaDB, ClickHouse over HTTP (port 8123, or 8443 with TLS), SQLite files, DuckDB (a .duckdb file or files to query), MongoDB and Redis.
- Query files: a DuckDB connection with CSV, TSV, JSON, Parquet or Excel files lists each file as a view named after it, so SELECT * FROM sales reads sales.csv. DuckDB is downloaded the first time it is used (about 16 to 25 MB, depending on the computer), checked against its published checksum and kept in the app data folder.
- MongoDB queries are written as in the mongo shell: db.users.find({age: {$gt: 30}}).sort({age: -1}).limit(10), db.orders.aggregate([...]), insertOne, updateMany, deleteOne and so on. Redis takes one command per line, such as HGETALL user:1 or SCAN 0 MATCH user:* COUNT 100.
- Passwords, SSH passwords and SSH keys are saved encrypted by the engine on this computer (on macOS with a key in your user folder, on Windows and Linux with a key in Credential Manager or the Secret Service). They are never saved in the app's settings, in history or in collections, and are not shown again once saved.
- Read-only connections run only statements that read (SELECT, SHOW, EXPLAIN and the like). The database is also opened read-only where it allows: a read-only transaction on PostgreSQL and MySQL, readonly mode on ClickHouse, a read-only file for SQLite and DuckDB.
- DROP, TRUNCATE, DELETE or UPDATE without WHERE, ALTER ... DROP, a MongoDB drop() or an empty-filter deleteMany or updateMany, and Redis FLUSHDB or FLUSHALL ask for a confirmation first.
- Results are capped: at most 100,000 rows and 32 MB per result, and very long values are shortened. A capped result says so. Rows are fetched from the server in batches, so a large table is never read whole.
- Each query tab has its own connection, so a long query in one tab does not block another. Connections are closed when the tab is closed, when the screen is closed, after the idle time set on the connection (15 minutes by default) and when the engine stops.
- If the connection drops, Devvy opens a new one. A query that only reads is run again; one that changes data is not, and the message says so, so you can check whether it was applied.
- SSH tunnel: the database server and port are as seen from the SSH server, often localhost. Sign in with an SSH agent, a key file, a pasted key or a password. New SSH servers are remembered; a server whose key changed is refused.
- TLS: Required encrypts the connection without checking the certificate; Verify certificate also checks it, against the CA file you give or the system certificates.

## DataFrame Studio

Load CSV, Excel, JSON or Parquet into a pandas DataFrame and work on it in Python cells, or with buttons that write the pandas code: profile, filter, sort, group, pivot, merge, clean and change types. Results as a table or a chart; export CSV, Excel, JSON, Parquet or a .py script.

A small pandas notebook for files. Load one or more data files, and the first becomes df. Write Python in cells, as in Jupyter, or use Actions to filter, sort, group, pivot, merge and clean without writing code: each action adds the pandas code it used as a new cell, so you can read it, change it and keep it.

1. Add or drop files: CSV, TSV, Excel, JSON, JSON Lines or Parquet. The first becomes df and the others get names from their file names (orders.csv becomes orders). A cell that loads them is added and run.
2. The first time, Devvy asks to download Python for data once (the size is shown). In the desktop app and VS Code the engine downloads pandas from the Python Package Index; on the web, the browser downloads Python from this site and keeps it.
3. Write pandas code in a cell and press Run or Ctrl+Enter. The value of the last line is shown: a DataFrame or Series as a table (switch to Chart to plot it), anything else as text. print() output and errors appear above it.
4. Actions writes the code for you: Profile, Filter rows, Sort, Group by and aggregate, Pivot, Merge two DataFrames, Fill or drop missing values, Change a column type, Rename and Drop columns.
5. The left side lists the files, the DataFrames with their size and columns (click a column to copy its name), and Export: save a DataFrame as CSV, Excel, JSON or Parquet.
6. The file button at the top saves every cell as a .py script that runs on its own; History brings back code you ran before.

Example:

```
in:  df.groupby("region", as_index=False)["units"].sum()
out: A table with one row per region and its total units
```

- Each cell has a time limit (2 minutes by default; up to 10 in the side panel). Stop ends a long run at once. Either way Python is restarted and variables are gone: Run all runs the cells again from the top.
- Tables show the first 1,000 rows of a result; Export always writes every row.
- Desktop app and VS Code: Python runs on this computer in its own process, with as much memory as the computer has, and reads the files directly. pandas and numpy are about 21 to 28 MB to download, depending on the computer; Parquet adds pyarrow (29 to 55 MB). They are checked against their published checksums and kept in the app data folder.
- Web app: Python runs in the browser (Pyodide), about 21 MB the first time and nothing after that; Parquet adds pyarrow (about 10 MB). Browsers limit memory, so files of a few hundred MB are better opened in the desktop app. Excel files are read by the page and handed to pandas as CSV.
- Your data never leaves this device in either case.
- The cells (not their results) are kept between visits on this device.

## JSON Aggregator

Combine any number of JSON documents: concatenate, deep or shallow merge (arrays by key, union, position), group by a field or join arrays on a key, with a conflict report. Then aggregate the result: count, sum, average, min, max, median and distinct per group.

Combines two or more JSON documents into one, and can then summarise the result per group. Use it to merge configuration files, stack several exports into one array, or join two lists on a shared key.

1. Add the inputs: paste into each input pane, or choose "Open files" to add several files at once.
2. Pick "How to combine": one array (concatenate), deep merge, shallow merge of top-level keys, one object with a key per input, group items by a field, or join arrays on a key (inner, left, right or full).
3. For merges, choose what happens when both sides have an array (concatenate, union, merge items by key or by position, replace) and which input wins when values conflict.
4. Optionally turn on "Then aggregate": enter the fields to group by and add measures (count, sum, average, min, max, median, distinct) with an output name each.
5. Pick the output format (JSON, Minified, NDJSON or CSV) and copy or download the result.

- When a merge has to choose between two different values, the Conflicts list shows the path, the value kept and the value dropped.
- Leaving "Group by" empty gives one row of totals.
- Inputs are remembered with the tab only while they total under 400,000 characters.

## JSON Compare

Compare two JSON documents as written: text diff and structural differences side by side, with ignore rules, number tolerance, and JSON Patch (RFC 6902) and Merge Patch (RFC 7386) output.

Compares two JSON documents as they are written: arrays are compared item by item in position. Use it for two versions of a configuration file or an API response. For record sets whose order differs, use Smart JSON Diff.

1. Paste JSON into Left and Right, or open or drop a file on each side.
2. Choose Compare. Inputs up to 300 KB in total are also compared as you type while Live is on.
3. Read the Differences list (changed, added, removed) and click an entry to jump to it in the Result pane.
4. Switch the Result view to Text diff, Side by side, JSON Patch, Merge Patch or Report, then copy or download it.

- The array mode can be changed to "Any order" or "Match by key" in the toolbar; Options holds the key field, ignore rules, number tolerance and the other comparison settings.
- JSON Patch (RFC 6902) is a list of add, remove and replace operations that turns the left document into the right one. Merge Patch (RFC 7386) is a partial document that does the same when merged in. Both are always exact and do not apply the ignore options.
- Format, Minify and Sort keys above each side rewrite that side's text.
- A file over 2 MB is not shown in the editor; it is read when you compare. Documents over 4 MB are compared in full but not drawn in the Result editors.
- The comparison stops after 200,000 differences and says so.

## JSON Convert

Turn JSON into types for nine languages, SQL, YAML or a JSON Schema, validate it against a schema, query it with JSONPath or JMESPath, and convert TOML, INI, .env and .properties files.

### JSON to types

Search name: `json-to-typescript` · runs on the device · updates as you type

Reads a sample of JSON and writes the type definitions that describe it, so you do not have to type them by hand. Output can be TypeScript, Zod, JSON Schema, Go, Python, Rust, Kotlin, Java or C#.

1. Paste a representative sample, ideally an array with several items so optional fields can be spotted.
2. Choose the output language and name the root type.
3. Review the result, then copy or download it.

Example:

```
in:  {"id":1,"name":"Ada","tags":["a"]}
out: export interface User {
  id: number;
  name: string;
  tags: string[];
}
```

TypeScript, root type name User.

- The types describe only what is in the sample. A field that is null or an empty array in every sample comes out as null or unknown[]; a field that can hold other values in real data will not be known.
- A key missing from some items of an array becomes optional.
- Objects with the same fields share one type. Nested types are named after the key they were found under.
- JSON with comments, trailing commas or unquoted keys is accepted.
- The JSON Schema output here is always draft 2020-12. The JSON Schema mode offers other drafts and more options.

Input:

- JSON: text (json). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Output | One of: TypeScript, Zod schemas, JSON Schema (2020-12), Go structs, Python dataclasses, Python pydantic models, Rust structs (serde), Kotlin data classes, Java records, C# classes | TypeScript |
| Root type name | Text. Accepts {{variables}}. | User |
| Declare as | One of: interface, type alias | interface |
| Add export | On or off | On |
| Readonly properties | On or off | Off |
| Field names | Renamed fields are mapped back to the JSON key (serde rename, @SerialName, @JsonProperty, alias). Go fields are always capitalised. One of: Language convention, Keep JSON keys where legal | Language convention |
| Optional fields | One of: Keys missing from some samples, Every field optional, Every field required | Keys missing from some samples |
| Treat null as optional | A key that is sometimes null becomes optional instead of nullable. On or off | Off |
| Date, time and UUID types | Strings that all look like a date, date-time, email, URL or UUID get the matching type or validator where the language has one. On or off | On |

### JSON to SQL

Search name: `json-to-sql` · runs on the device · updates as you type

Turns a JSON array of objects into SQL: a CREATE TABLE statement with a column for each key, and INSERT statements for each object. Use it to load API data into a database.

Example:

```
in:  [{"id":1,"name":"Ada"}]
out: CREATE TABLE IF NOT EXISTS "users" (
  "id" INTEGER NOT NULL,
  "name" TEXT NOT NULL
);

INSERT INTO "users" ("id", "name") VALUES (1, 'Ada');
```

- The input must be an array of objects, or a single object. Strict JSON only.
- Columns are every key found in any object. An object without a key gets NULL there.
- Nested objects and arrays are not split into separate tables. They are stored in one column as JSON text.
- Column types are guessed from the values. No primary key or index is added.

Input:

- JSON array of objects: text (json). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Table name | Text. Accepts {{variables}}. | users |
| Database | One of: PostgreSQL, MySQL / MariaDB, SQLite, SQL Server | PostgreSQL |
| Include CREATE TABLE | On or off | On |
| Rows per INSERT | 1 writes a separate statement for each object. A higher number groups rows, which loads faster. Number, from 1 to 1000 | 1 |

### YAML and JSON

Search name: `yaml-json` · runs on the device · updates as you type

Converts YAML to JSON or JSON to YAML. Both hold the same kind of data; YAML is the indentation-based format common in configuration files, JSON the bracketed one common in APIs.

Example:

```
in:  name: api
ports:
  - 8080
out: {
  "name": "api",
  "ports": [
    8080
  ]
}
```

- With "Detect automatically", input that parses as JSON and starts with {, [ or a quote is converted to YAML. Everything else is read as YAML.
- YAML comments are lost, because JSON has no comments. Anchors and aliases are replaced by the data they refer to.
- A YAML file with several documents separated by --- becomes one JSON array.
- JSON numbers larger than 9007199254740991 may lose digits. Use JSON Formatter if you need them exact.

Input:

- YAML or JSON: text (yaml). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Direction | One of: Detect automatically, YAML to JSON, JSON to YAML | Detect automatically |
| Indentation | One of: 2 spaces, 4 spaces | 2 spaces |

### JSONPath and JMESPath query

Search name: `json-path` · runs on the device · updates as you type

Pulls values out of a JSON document with a query, without writing code. JSONPath and JMESPath are two small query languages for JSON: you describe a path such as "the title of every book under 10" and get the matching values.

1. Paste the JSON.
2. Choose the language and type the query.
3. The matches appear as JSON. For JSONPath, Show can list where each match was found.

Example:

```
in:  JSONPath $.store.books[?(@.price < 10)].title on the sample
out: [
  "Dune",
  "Emma"
]
```

- JSONPath basics: $ is the whole document, .name a key, [0] an item, [*] every item, ..name a key at any depth, [?(@.price < 10)] a filter.
- JMESPath has no leading $, writes literals in backticks (`10`) and can reshape results and call functions such as length and sort_by. The supported syntax and functions are listed under the JMESPath option.
- JSONPath always returns an array of matches unless "Unwrap a single match" is on. No match gives [].
- This is not jq. jq filters will not run here.

Input:

- JSON: text (json). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Language | One of: JSONPath, JMESPath | JSONPath |
| JSONPath | Text. Accepts {{variables}}. | $.store.books[?(@.price < 10)].title |
| JMESPath | JMESPath: a.b, [0], [-1], [1:5:2], [*], .*, [], [?price < `10` && tag == 'x'], a \| b, \|\| && !, [a, b], {x: a}, @, &expr and functions abs, avg, ceil, floor, contains, ends_with, starts_with, join, keys, values, length, map, max, min, max_by, min_by, merge, not_null, reverse, sort, sort_by, sum, to_array, to_number, to_string, type. Text. Accepts {{variables}}. | store.books[?price < `10`].title |
| Show | A path says where a match was found, for example $['store']['books'][0]['title']. One of: Matching values, Paths of the matches, Paths and values | Matching values |
| Unwrap a single match | Show one match on its own instead of inside an array. On or off | Off |

### JSON Schema

Search name: `json-schema` · runs on the device · updates as you type

A JSON Schema is a JSON document that describes what other JSON must look like: which keys, which types, which are required. This mode writes a schema from sample JSON, or checks JSON against a schema you supply and lists every place it does not match.

1. To generate: paste sample JSON and leave the Schema box empty.
2. To validate: paste the JSON in the first box and the schema in the second.
3. Each problem is listed with where it is in the JSON, what is wrong and which rule of the schema it breaks.

- A generated schema is a starting point drawn from one sample. It records types and required keys, not limits such as minimum values, lengths or allowed values. Add those by hand.
- Supported drafts: 2020-12, 2019-09, draft 7, draft 6 and draft 4. A draft 4 schema is checked by rewriting it to the equivalent draft 7 schema first (id becomes $id; a true exclusiveMinimum or exclusiveMaximum becomes the numeric form), so the "schema rule" shown for a problem uses draft 7 keyword names. Draft 3 schemas are refused.
- A schema that refers to other files or URLs with $ref cannot be resolved: nothing is fetched. References inside the same document work.
- String formats such as email and date-time are checked when validating.

Input:

- JSON: text (json). Type, paste, drop a file or open one.
- Schema (optional, to validate): text (json). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Draft | When generating, the draft written into $schema. When validating, the rules used; a choice other than the first overrides the schema's own $schema. One of: From $schema (2020-12 when absent), Draft 2020-12, Draft 2019-09, Draft 7, Draft 6, Draft 4 | From $schema (2020-12 when absent) |
| Detect string formats | date, date-time, email, uri and uuid. Used when generating. Formats are always checked when validating. On or off | On |
| Mark keys as required | Keys present in every sample object are listed as required. On or off | On |
| Disallow other keys | Adds additionalProperties: false to every object when generating. On or off | Off |
| Schema title | Text. Accepts {{variables}}. |  |

### Config converter

Search name: `config-convert` · runs on the device · updates as you type

Converts configuration files between TOML (pyproject.toml, Cargo.toml), INI, .env, Java .properties, JSON and YAML. Paste a file, choose what it should become, and copy the result.

1. Paste the configuration. Its format is detected; choose it under "From" if the guess is wrong.
2. Choose the format to convert to.
3. Copy or download the result.

Example:

```
in:  [server]
host = "0.0.0.0"
port = 8080
out: {
  "server": {
    "host": "0.0.0.0",
    "port": 8080
  }
}
```

- Comments are not carried over: JSON has none, and the other formats would put them in the wrong place.
- INI, .env and .properties hold only text. With "Read numbers and true/false" on, values such as 8080 and true become numbers and booleans; values with leading zeros stay text.
- INI sections become objects, and [a.b] becomes b inside a. Repeated keys written as key[] become a list.
- Writing .env, nested keys are joined with "_" in upper case (database.host becomes DATABASE_HOST). Writing .properties, they are joined with dots and lists use [0], [1] as Spring Boot reads them.
- TOML has no null, so keys whose value is null are left out; the result says which.

Input:

- Configuration: text (ini). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| From | One of: Detect, JSON, YAML, TOML, INI, .env, .properties | Detect |
| To | One of: JSON, YAML, TOML, INI, .env, .properties | JSON |
| Read numbers and true/false | For INI, .env and .properties input, which store everything as text. On or off | On |
| Nest dotted .properties keys | server.port=8080 becomes {"server": {"port": 8080}}. Off keeps "server.port" as one key. On or off | On |
| Indentation | One of: 2 spaces, 4 spaces | 2 spaces |

## JSON Filter

Keep the records of a JSON array that pass rules with nested AND / OR groups (equals, contains, regex, ranges, in list, exists, type) or a JSONPath query, then pick fields, sort, remove duplicates and page. Output as JSON, NDJSON or CSV. Runs in a Web Worker, so large files stay responsive.

Keeps the records of a JSON array that pass conditions you set, then shapes what is left. Use it to cut a large export down to the rows and fields you need.

1. Paste JSON or open a file. If the array is inside the document, enter where it is under "Filter the array at" (for example data.items).
2. In Rules mode, add rules: a field, an operator (equals, contains, matches regex, >, between, in list, exists, is empty, type is and others) and a value. Put rules in groups set to "All of (AND)" or "Any of (OR)"; groups can be nested.
3. Or switch to JSONPath mode and write one expression, for example $.items[?(@.price > 10)]. JSONPath is a query language for JSON; every match becomes one record of the result.
4. Under "Shape the result", keep or remove fields, sort, skip and limit records, and remove duplicates by a field.
5. Pick the output format (JSON, Minified, NDJSON or CSV) and copy or download the result.

- With no rules, every record passes.
- Field names can be paths such as customer.name or items[*].price.
- NDJSON is one JSON record per line.
- The output pane shows the first 1.5 MB of a long result; Copy and Download give all of it.
- A file over 2 MB is kept out of the editor and only its beginning is shown; it is still filtered in full. Input over 200,000 characters is not remembered with the tab.

## JSON Formatter

Format, minify, validate, sort, escape and flatten JSON. Large numbers keep every digit.

### Format

Search name: `json-formatter` · runs on the device · updates as you type

Lays out JSON with line breaks and indentation so it is easy to read. Use it on minified API responses, log lines or config files.

Example:

```
in:  {"name":"Devvy","tags":["a","b"]}
out: {
  "name": "Devvy",
  "tags": [
    "a",
    "b"
  ]
}
```

Standard layout, 2 spaces.

- Standard layout accepts strict JSON only. Comments, trailing commas and single quotes are reported as errors with a line and column. Switch Layout to Prettier to format JSON with comments or JSON5.
- In Standard layout, if a key appears twice in one object only the last value is kept.
- Numbers too large or too precise for a 64-bit float, such as 9007199254740993, are written back exactly as they were typed.

Input:

- JSON: text (json). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Layout | One of: Standard: one value per line, Prettier: fit to print width | Standard: one value per line |
| Indentation | One of: 2 spaces, 4 spaces, Tab | 2 spaces |
| Sort keys | Puts the keys of every object in A to Z order. On or off | Off |
| Print width | An array or object that fits within this many characters stays on one line. Number, from 20 to 400 (chars) | 80 chars |
| Input syntax | JSON keeps comments if there are any. JSON5 also writes keys without quotes where it can. One of: JSON or JSON with comments, JSON5 | JSON or JSON with comments |

### Minify

Search name: `json-minifier` · runs on the device · updates as you type

Removes every space and line break that JSON does not need, giving the smallest text with the same data. Also shows the size before and after.

Example:

```
in:  {
  "a": 1,
  "b": [1, 2]
}
out: {"a":1,"b":[1,2]}
```

- Strict JSON only: comments and trailing commas are errors.
- If a key appears twice in one object only the last value is kept.
- Numbers too large or too precise for a 64-bit float, such as 9007199254740993, are written back exactly as they were typed.

Input:

- JSON: text (json). Type, paste, drop a file or open one.

### Validate

Search name: `json-validator` · runs on the device · updates as you type

Checks whether text is valid JSON. If it is not, it gives the line and column of the first problem and says what is wrong in plain words. If it is, it reports size, counts and two things that are legal but risky: repeated keys and numbers that will lose digits.

Example:

```
in:  {"name": "Devvy", "tags": ["a", "b",]}
out: Result  Not valid JSON: there is a comma before this closing bracket. Remove the trailing comma
Line    1
Column  37
Repaired  {"name": "Devvy", "tags": ["a", "b"]}, laid out over several lines
```

- Only the first syntax error is reported. Fix it and the next one, if any, appears.
- This checks syntax against the JSON standard. It does not check the data against a JSON Schema.
- "Numbers that lose precision" lists integers above 9007199254740991 and decimals with more than 17 significant digits. Most parsers round these.
- When the text is not valid but the damage is of a common kind (trailing commas, comments, single quotes, unquoted keys, Python True/None, a missing closing bracket or quote, a Markdown code fence), a Repaired tab gives a corrected copy and Fixes lists what was changed. Check it before use: a repair is a best guess.

Input:

- JSON: text (json). Type, paste, drop a file or open one.

### Sort keys

Search name: `json-sort-keys` · runs on the device · updates as you type

Reorders the keys of every object alphabetically, at every level. Use it to compare two JSON documents or to keep config files in a stable order.

Example:

```
in:  {"b":2,"a":{"d":1,"c":[3,1]}}
out: {
  "a": {
    "c": [
      3,
      1
    ],
    "d": 1
  },
  "b": 2
}
```

- Arrays keep their order. Only object keys are sorted.
- Sorting is by character code, so all capital letters come before lower-case ones ("Z" before "a") and "10" comes before "2".
- Numbers too large or too precise for a 64-bit float, such as 9007199254740993, are written back exactly as they were typed.

Input:

- JSON: text (json). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Order | One of: A to Z, Z to A | A to Z |
| Indentation | One of: 2 spaces, 4 spaces, Tab | 2 spaces |

### Escape string

Search name: `json-escape` · runs on the device · updates as you type

Turns any text into a JSON string value: quotes and backslashes get a backslash in front, and line breaks and tabs become \n and \t. Use it to paste multi-line text or code into a JSON field.

Example:

```
in:  He said "hi"
out: "He said \"hi\""
```

- The input is treated as plain text, not parsed as JSON. To minify a JSON document, use Minify.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Wrap in double quotes | On or off | On |
| Escape non-ASCII as \uXXXX | Writes accented letters, non-Latin text and emoji as \u codes so the result is safe in ASCII-only systems. On or off | Off |

### Unescape string

Search name: `json-unescape` · runs on the device · updates as you type

Turns an escaped JSON string back into the text it stands for: \n becomes a real line break, \" becomes a quote. Use it on JSON that has been stored inside a string, as often seen in logs.

Example:

```
in:  "{\"a\":1}"
out: {
  "a": 1
}
```

With "Format the result if it is JSON" on.

- Only one level is undone. Text that was escaped twice needs two passes.
- Escapes that JSON does not define, such as \x41 or \', are an error.

Input:

- Escaped string: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Format the result if it is JSON | On or off | On |

### Flatten

Search name: `json-flatten` · runs on the device · updates as you type

Collapses nested JSON into one object with a single level, where each key is the full path to a value. Useful for spreadsheets, environment variables and translation files.

Example:

```
in:  {"a":{"b":[1,2]},"c":true}
out: {
  "a.b.0": 1,
  "a.b.1": 2,
  "c": true
}
```

- The top level must be an object or an array.
- Empty objects and arrays are kept as values, for example "a.b": [].
- If a key already contains the separator, Unflatten cannot tell it from a path. Choose a separator that does not appear in your keys.
- Numbers too large or too precise for a 64-bit float, such as 9007199254740993, are written back exactly as they were typed.

Input:

- JSON: text (json). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Key separator | One of: Dot  a.b.c, Slash  a/b/c, Underscore  a_b_c, Double underscore  a__b__c | Dot  a.b.c |
| Array indexes as [0] | Off: tags.0. On: tags[0]. On or off | Off |
| Indentation | One of: 2 spaces, 4 spaces, Tab | 2 spaces |

### Unflatten

Search name: `json-unflatten` · runs on the device · updates as you type

The reverse of Flatten: rebuilds nested objects and arrays from keys that are paths.

Example:

```
in:  {"a.b.0":1,"a.b.1":2,"c":true}
out: {
  "a": {
    "b": [
      1,
      2
    ]
  },
  "c": true
}
```

- A group of keys becomes an array only when its indexes are exactly 0, 1, 2 and so on with none missing. Otherwise it becomes an object with number-like keys.
- Use the same separator that was used to flatten.

Input:

- Flat JSON: text (json). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Key separator | One of: Dot  a.b.c, Slash  a/b/c, Underscore  a_b_c, Double underscore  a__b__c | Dot  a.b.c |
| Indentation | One of: 2 spaces, 4 spaces, Tab | 2 spaces |

## JSON Path

Find where a value lives in JSON and get its JSONPath, JSON Pointer, JavaScript accessor or jq path; test an expression; and pull data out with several named JSONPath expressions, exported as JSON, NDJSON or CSV.

### Find

Search name: `json-path-find` · runs on the device · updates as you type

Tells you the path to a value inside a JSON document, so you can paste it into code or a query. It also tests a JSONPath expression and shows which nodes it selects.

1. Paste JSON or open a file. It is shown as a tree.
2. Click a row, or search for a key or value and step through the matches.
3. Copy the path of the picked node in the notation you need: JSONPath ($.items[0].name), JSON Pointer (/items/0/name, RFC 6901), a JavaScript accessor or a jq path.
4. To check an expression, type it under "Test an expression" or choose "Use this path in the tester below". The matched values are listed and can be shown in the tree.

- A JSONPath expression starts with $, the root of the document. Filters such as $.items[?(@.price > 10)], recursive descent (..), slices and unions are supported.
- Search can match case, use a regular expression, and be limited to keys or to values. At most 5,000 matches are listed.
- The document is parsed in a background worker and the tree loads rows a page at a time, so large files stay usable.

### Extract

Search name: `json-path-extract` · runs on the device · updates as you type

Pulls values out of a JSON document with one or more JSONPath expressions and gives them back as a new document. JSONPath is a query language for JSON: $.orders[*].total means "the total of every order".

1. Paste JSON or open a file.
2. Write an expression, for example $.items[*].name, and give it an output name. Choose "Add expression" for more; Examples and History insert ready-made ones.
3. Choose what to return: Values, Paths, Pointers (JSON Pointer, the /a/0/b notation) or Path + value.
4. Pick the output format (JSON, Minified, NDJSON or CSV) and copy or download the result.

- The result is an object with one key per expression, each holding a list of matches. "First only" returns the first match instead of a list. "Unwrap single" outputs the result directly when there is only one expression.
- Filters such as [?(@.price > 10)], recursive descent (..), slices and unions are supported.
- The expression history is kept in this browser and is shared by all JSON Path tabs.
- The output pane shows the first 1.5 MB of a long result; Copy and Download give all of it.

## JSON Studio

Explore, edit, query and repair JSON. Tree with in-place editing and undo, table view for arrays, queries in jq, JSONata, JSONPath and JMESPath, sorting, and repair of broken JSON. Reads JSON5, JSONC and JSON Lines. Files of 50 MB and more are parsed in a background worker on this device and shown in a virtualised tree.

A workspace for one JSON document. Paste or open JSON on the left; on the right, browse it as a collapsible tree, edit values in place, view an array of objects as a table, or run a query. Use it as a JSON viewer for large API responses and data files, and as an editor when you need to change or repair them.

1. Paste JSON on the left, drop a file, or use Open a file. The tree appears on the right.
2. Tree: click the arrow to open or close a branch. Double-click a value to edit it or a key to rename it. Select a row to copy its path, duplicate it, delete it, add a child or sort its contents. Undo and Redo are in the header.
3. Table: select an array of objects in the tree, then open the Table tab. Click a column heading to sort. Download the table as CSV.
4. Query: choose jq, JSONata, JSONPath or JMESPath and type an expression. The result updates as you type. Examples fills in a working expression for the sample document; Cheat sheet lists the syntax (click an entry to copy it); Save keeps the expression under a name in this browser. "Use as document" replaces the document with the result.

- Search finds keys and values anywhere in the document. Step through the matches with the arrows beside the box.
- Expand all, Collapse all and "Expand to level" above the tree open the whole document or just its first levels. Select a row to copy its path as JSONPath, JSON Pointer or a JavaScript accessor.
- Format, Sort keys, Copy and Download in the left header act on the whole document.
- Besides strict JSON it reads JSON5 and JSONC (comments, trailing commas, unquoted keys, single quotes) and JSON Lines (one JSON value per line, shown as one array). A note says when the input was not strict JSON. Format rewrites it as strict JSON, which removes comments.
- If the text is broken (a missing bracket or quote, for example) the error is shown with its line and column. Where a repair is possible, "Repair and load" lists what it will change. Check the repaired data: a repair is a best guess.
- jq is the real jq 1.8 program, compiled to WebAssembly and loaded from the app itself, so it works offline. A program that prints several values shows them as one array, with the count above the result. Command-line flags are not offered; use @csv, @tsv, tostring and similar inside the program. JSONata is version 2.
- When an expression is wrong, the message gives the line and column where the language reports it, and a caret marks the place. jq, JSONata and JMESPath report positions; JSONPath does not.
- Numbers that a JavaScript number cannot hold exactly (integers above 9,007,199,254,740,991, or more than 17 significant digits) are kept as written and saved back unchanged. A note appears when the document has any. jq computes with them as jq does (it keeps an untouched literal exact and rounds once it does arithmetic); in JSONata, JSONPath and JMESPath they compare by their approximate value.
- Documents over about 4 MB are edited as text in parts of about 1 MB: step through the parts with the arrows, edit, and press Apply changes. The whole document is then read again; if the edit breaks the JSON, the error gives the line and nothing changes until it is fixed. Applying a text edit clears the undo history. The tree, table, queries and export always work on the whole document.
- JSON Schema checking is in the JSON Converter screen (JSON Schema mode). It handles drafts 2020-12, 2019-09, 7, 6 and 4.
- Large files are parsed in the background on this device. Memory is the practical limit: a file needs several times its size in free memory.
- A value with more than 200 items, or longer than 20,000 characters, cannot be edited in one box. Edit the values inside it.
- The table shows at most 60 columns.
- Keyboard in the tree: arrow keys move and open or close, Enter edits, Delete removes, Ctrl or Cmd+Z undoes.
- Documents under about 500,000 characters are remembered in this browser for next time. Clear the editor to remove the saved copy.

Also found by searching for: JSON Studio (`json-studio`), Query JSON (`json-query`), jq playground (`jq-playground`), JSONata playground (`jsonata-playground`), JSON viewer (`json-viewer`).

## Notebook Viewer

Read a Jupyter notebook (.ipynb) without Jupyter: markdown, highlighted code and outputs (tables, charts, images, errors), with code and outputs shown or hidden, and export to HTML, PDF or a script.

Opens a Jupyter notebook the way Jupyter shows it, so you can read one you were sent, or turn it into a report, without installing Python. Nothing in the notebook runs.

1. Open or drop an .ipynb file, or try the sample. In VS Code, right-click a notebook and choose Open With, Devvy Notebook Viewer.
2. Markdown cells are rendered, code cells are highlighted with their In [n] number, and outputs appear below them: printed text, tables, charts and images, and errors with their traceback.
3. Use the Code and Outputs switches to hide the code (a report for readers) or the outputs (just the code). In/Out hides the cell numbers.
4. HTML saves the notebook as it is shown, as one file. PDF prints it with page numbers. Script saves the code cells as a .py file, with the markdown as comments.

- The notebook is shown in a sandboxed frame: scripts in the notebook or in its HTML outputs never run, and HTML outputs are cleaned (no scripts, forms or frames). Interactive widgets and JavaScript charts (Plotly, Bokeh) need a running notebook: their picture is shown if the notebook saved one, otherwise a note.
- Images from the internet in markdown cells are not loaded, so opening a notebook never contacts another site. Images attached to cells or produced by the code are shown.
- LaTeX math is shown as written ($x^2$), not typeset.
- PDF: with the Devvy engine running (desktop app or VS Code), a browser engine prints it with selectable text. Without it the pages are drawn on this device as pictures.
- Notebook formats 4 and 3 are read. Files over 200 MB are not opened.

## Reconcile & Match

Reconcile a bank statement with the books, a vendor statement with the ledger, GSTR-2B with the purchase register or a stock count with the system, with amount tolerance, a date window, many-to-one matching and a review queue. Also fuzzy matching of two lists and fuzzy dedupe.

### Bank reconciliation

Search name: `bank-reconciliation` · runs on the device · updates as you type

Matches the lines of a bank statement with your cash book or general ledger export by amount and date, allowing a few days for clearing. It shows what matched, what is only on the statement (fees, interest, direct debits to record), what is only in the books (outstanding cheques, deposits in transit), and the adjusted balances.

1. Paste or choose the bank statement and the books export (CSV or Excel). Columns are found from their names: Date, Amount, or Debit and Credit, Description.
2. Set the date window (3 days by default) and, if amounts can differ, a tolerance.
3. Enter the opening balances for the closing and adjusted balances.
4. Review the Suggested tab (lines that add up to one deposit or payment), accept or reject by number, then download the workbook.

Example:

```
in:  Bank: 08/03 deposit 750.00 · Books: 07/03 cheque 500.00 and 07/03 cheque 250.00
out: Suggestion 1: 2 lines of B add up to 1 of A
```

- Amounts are read with a decimal point or a decimal comma (detected per file, or set it), with any thousands separator, currency signs or codes, brackets or a trailing minus for negatives, and DR / CR.
- Dates are read as ISO (2024-03-31), day first or month first (detected from values above 12, or set it), with month names in several languages, or as Excel dates.
- Matching is one-to-one: each row is used once. Exact amounts and the nearest dates are paired first, so duplicates and repeated amounts pair up in date order and the extra rows stay unmatched.
- Suggestions (similar keys, small amount differences, several lines adding up to one) are never matched until you accept them: type their numbers, or "all", into Accept suggestions. The download follows your decisions.
- Large files are matched in a background thread, so the page stays responsive. Everything runs on this device; nothing is uploaded.
- The tolerances and date window are options of this tab: save the tab to a collection to reuse them next month.

Input:

- Bank (CSV): text (csv). Type, paste, drop a file or open one.
- Books (CSV): text (csv). Type, paste, drop a file or open one.
- Or the bank file: one file (.csv, .tsv, .tab, .txt, .xlsx, .xlsm, .xlsb, .xls, .ods, text/csv). Drop, browse or paste.
- Or the books file: one file (.csv, .tsv, .tab, .txt, .xlsx, .xlsm, .xlsb, .xls, .ods, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Key column in Bank | Empty: found from the column names. Several columns: separate them with commas (GSTIN, Invoice number). "-" for none. Text. Accepts {{variables}}. |  |
| Key column in Books | Empty: found from the column names. Give the same number of columns as in Bank. Text. Accepts {{variables}}. |  |
| Amount column in Bank | Empty: found from the column names. Add or subtract columns with spaces around + and -: "Credit - Debit" or "IGST + CGST + SGST". Text. Accepts {{variables}}. |  |
| Amount column in Books | Empty: found from the column names. Debit and credit columns are found too, as credit minus debit. Text. Accepts {{variables}}. |  |
| Amounts may differ by | Rounding, bank charges or FX differences. In the currency of the files. Number, from 0 | 0 |
| or by a percentage | The larger of the two tolerances applies. Number, from 0 to 100 (%) | 0 % |
| Compare dates | On or off | On |
| Dates may differ by | Clearing delays: a cheque written on the 28th may reach the bank on the 2nd. Number, from 0 to 366 (days) | 3 days |
| Date column in Bank | Text. Accepts {{variables}}. |  |
| Date column in Books | Text. Accepts {{variables}}. |  |
| Signs | Money in is + on a bank statement but often a debit in the books. Detect tries both and keeps the one that matches more rows. One of: Detect, Same in both files, Opposite: Books has the reverse sign, Ignore signs (compare sizes) | Detect |
| Also match rows without a matching key on amount and date | For rows whose key is empty on one side, such as payments with no invoice number. Without key columns, rows are always matched this way. On or off | On |
| Lines that may add up to one | Finds 2 up to this many lines on one side whose total equals one line on the other (a deposit of several cheques, one payment for several invoices), within the date window. 0 turns it off. Offered as suggestions. Number, from 0 to 8 | 3 |
| Add up rows with the same key first | For settlement lines per order, an invoice per tax rate, or stock counted in several bins. On or off | Off |
| Keys | One of: Document numbers: ignore prefixes, punctuation and leading zeros (INV-00042 = 42), Exact, ignoring case and spaces | Exact, ignoring case and spaces |
| Suggest pairs with similar keys from | Typos and different prefixes or years ("RR/23-24/0451" and "451"). 0 turns it off. Slider from 0 to 100 % similar | 0 % similar |
| Suggest pairs whose amounts differ by up to | Bank fees taken from a transfer, short payments. 0 turns it off. Number, from 0 | 0 |
| Accept suggestions | Numbers from the Suggested tab. Accepted pairs move to Matched. Text. Accepts {{variables}}. |  |
| Reject suggestions | Rejected pairs go back to the unmatched lists. Text. Accepts {{variables}}. |  |
| Description column in Bank | Used to choose between rows with the same amount. "-" for none. Text. Accepts {{variables}}. |  |
| Description column in Books | Text. Accepts {{variables}}. |  |
| Bank opening balance | For the closing and adjusted balances in the summary. Text. Accepts {{variables}}. |  |
| Books opening balance | Text. Accepts {{variables}}. |  |
| Decimal separator | One of: Detect, Point (1,234.56), Comma (1.234,56) | Detect |
| Dates with slashes or dots | ISO dates (2024-03-31) and dates with month names are always read correctly. One of: Detect, Day first (31/03/2024), Month first (03/31/2024), Year first (24/03/31) | Detect |
| Lines above the header in Bank | Bank exports often start with the account name and period. Number, from 0 to 100 | 0 |
| Lines above the header in Books | Number, from 0 to 100 | 0 |
| Sheet in Excel file Bank | Text. Accepts {{variables}}. |  |
| Sheet in Excel file Books | Text. Accepts {{variables}}. |  |

### Vendor or customer statement

Search name: `vendor-statement-reconciliation` · runs on the device · updates as you type

Matches the lines of a supplier (or customer) statement with your ledger by document number, after dropping prefixes, punctuation and leading zeros, so "INV-00101" matches "101". Amounts within the tolerance are matched; the same invoice with a different amount is listed under Differences, the disputes to raise.

1. Paste or choose the statement and your ledger export.
2. Check the key columns found (invoice or document number) and the tolerance (1.00 by default).
3. Payments without an invoice number are matched on amount; payments covering several invoices are suggested.
4. Read Differences and the two "Only in" tabs: invoices you have not booked, or the supplier has not.

Example:

```
in:  Statement: INV-00103 2310.00 · Ledger: 0103 2130.00
out: Differences: same key, amount differs, 180.00
```

- Amounts are read with a decimal point or a decimal comma (detected per file, or set it), with any thousands separator, currency signs or codes, brackets or a trailing minus for negatives, and DR / CR.
- Dates are read as ISO (2024-03-31), day first or month first (detected from values above 12, or set it), with month names in several languages, or as Excel dates.
- Matching is one-to-one: each row is used once. Exact amounts and the nearest dates are paired first, so duplicates and repeated amounts pair up in date order and the extra rows stay unmatched.
- Suggestions (similar keys, small amount differences, several lines adding up to one) are never matched until you accept them: type their numbers, or "all", into Accept suggestions. The download follows your decisions.
- Large files are matched in a background thread, so the page stays responsive. Everything runs on this device; nothing is uploaded.
- The tolerances and date window are options of this tab: save the tab to a collection to reuse them next month.

Input:

- Statement (CSV): text (csv). Type, paste, drop a file or open one.
- Ledger (CSV): text (csv). Type, paste, drop a file or open one.
- Or the statement file: one file (.csv, .tsv, .tab, .txt, .xlsx, .xlsm, .xlsb, .xls, .ods, text/csv). Drop, browse or paste.
- Or the ledger file: one file (.csv, .tsv, .tab, .txt, .xlsx, .xlsm, .xlsb, .xls, .ods, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Key column in Statement | Empty: found from the column names. Several columns: separate them with commas (GSTIN, Invoice number). "-" for none. Text. Accepts {{variables}}. |  |
| Key column in Ledger | Empty: found from the column names. Give the same number of columns as in Statement. Text. Accepts {{variables}}. |  |
| Amount column in Statement | Empty: found from the column names. Add or subtract columns with spaces around + and -: "Credit - Debit" or "IGST + CGST + SGST". Text. Accepts {{variables}}. |  |
| Amount column in Ledger | Empty: found from the column names. Debit and credit columns are found too, as credit minus debit. Text. Accepts {{variables}}. |  |
| Amounts may differ by | Rounding, bank charges or FX differences. In the currency of the files. Number, from 0 | 1 |
| or by a percentage | The larger of the two tolerances applies. Number, from 0 to 100 (%) | 0 % |
| Compare dates | On or off | Off |
| Dates may differ by | Clearing delays: a cheque written on the 28th may reach the bank on the 2nd. Number, from 0 to 366 (days) | 7 days |
| Date column in Statement | Text. Accepts {{variables}}. |  |
| Date column in Ledger | Text. Accepts {{variables}}. |  |
| Signs | Money in is + on a bank statement but often a debit in the books. Detect tries both and keeps the one that matches more rows. One of: Detect, Same in both files, Opposite: Ledger has the reverse sign, Ignore signs (compare sizes) | Detect |
| Also match rows without a matching key on amount and date | For rows whose key is empty on one side, such as payments with no invoice number. Without key columns, rows are always matched this way. On or off | On |
| Lines that may add up to one | Finds 2 up to this many lines on one side whose total equals one line on the other (a deposit of several cheques, one payment for several invoices), within the date window. 0 turns it off. Offered as suggestions. Number, from 0 to 8 | 3 |
| Add up rows with the same key first | For settlement lines per order, an invoice per tax rate, or stock counted in several bins. On or off | Off |
| Keys | One of: Document numbers: ignore prefixes, punctuation and leading zeros (INV-00042 = 42), Exact, ignoring case and spaces | Document numbers: ignore prefixes, punctuation and leading zeros (INV-00042 = 42) |
| Suggest pairs with similar keys from | Typos and different prefixes or years ("RR/23-24/0451" and "451"). 0 turns it off. Slider from 0 to 100 % similar | 85 % similar |
| Suggest pairs whose amounts differ by up to | Bank fees taken from a transfer, short payments. 0 turns it off. Number, from 0 | 0 |
| Accept suggestions | Numbers from the Suggested tab. Accepted pairs move to Matched. Text. Accepts {{variables}}. |  |
| Reject suggestions | Rejected pairs go back to the unmatched lists. Text. Accepts {{variables}}. |  |
| Description column in Statement | Used to choose between rows with the same amount. "-" for none. Text. Accepts {{variables}}. |  |
| Description column in Ledger | Text. Accepts {{variables}}. |  |
| Decimal separator | One of: Detect, Point (1,234.56), Comma (1.234,56) | Detect |
| Dates with slashes or dots | ISO dates (2024-03-31) and dates with month names are always read correctly. One of: Detect, Day first (31/03/2024), Month first (03/31/2024), Year first (24/03/31) | Detect |
| Lines above the header in Statement | Bank exports often start with the account name and period. Number, from 0 to 100 | 0 |
| Lines above the header in Ledger | Number, from 0 to 100 | 0 |
| Sheet in Excel file Statement | Text. Accepts {{variables}}. |  |
| Sheet in Excel file Ledger | Text. Accepts {{variables}}. |  |

### GSTR-2B vs purchase register (India)

Search name: `gstr-2b-reconciliation` · runs on the device · updates as you type

Matches the GSTR-2B download (or 2A) with your purchase register by supplier GSTIN and invoice number, comparing the tax (IGST + CGST + SGST). Invoices only in your register are input tax credit at risk until the supplier files them; invoices only in 2B are missing from your books.

1. Download GSTR-2B as Excel from the GST portal, open the B2B sheet and choose it here (set the sheet and the lines above the header, as the portal file has title rows).
2. Choose your purchase register. GSTIN, invoice number and tax columns are found from their names; name them if not.
3. Invoice numbers are compared without prefixes, punctuation and leading zeros; similar numbers ("RR/23-24/0451" and "451") are suggested.
4. Register lines of one invoice (one per tax rate) are added up first. Download the workbook with matched, differences and the two "only in" lists.

Example:

```
in:  2B: 07AAGFF2194N1Z1 FK0099812 tax 450.00 · Register: same GSTIN and bill, IGST 405
out: Differences: 45.00
```

- A regional preset of the same engine as the other reconciliations: it only sets the columns and tolerances.
- Amounts are read with a decimal point or a decimal comma (detected per file, or set it), with any thousands separator, currency signs or codes, brackets or a trailing minus for negatives, and DR / CR.
- Dates are read as ISO (2024-03-31), day first or month first (detected from values above 12, or set it), with month names in several languages, or as Excel dates.
- Matching is one-to-one: each row is used once. Exact amounts and the nearest dates are paired first, so duplicates and repeated amounts pair up in date order and the extra rows stay unmatched.
- Suggestions (similar keys, small amount differences, several lines adding up to one) are never matched until you accept them: type their numbers, or "all", into Accept suggestions. The download follows your decisions.
- Large files are matched in a background thread, so the page stays responsive. Everything runs on this device; nothing is uploaded.
- The tolerances and date window are options of this tab: save the tab to a collection to reuse them next month.

Input:

- GSTR-2B (CSV): text (csv). Type, paste, drop a file or open one.
- Register (CSV): text (csv). Type, paste, drop a file or open one.
- Or the gstr-2b file: one file (.csv, .tsv, .tab, .txt, .xlsx, .xlsm, .xlsb, .xls, .ods, text/csv). Drop, browse or paste.
- Or the register file: one file (.csv, .tsv, .tab, .txt, .xlsx, .xlsm, .xlsb, .xls, .ods, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Key column in GSTR-2B | Empty: found from the column names. Several columns: separate them with commas (GSTIN, Invoice number). "-" for none. Text. Accepts {{variables}}. |  |
| Key column in Register | Empty: found from the column names. Give the same number of columns as in GSTR-2B. Text. Accepts {{variables}}. |  |
| Amount column in GSTR-2B | Empty: found from the column names. Add or subtract columns with spaces around + and -: "Credit - Debit" or "IGST + CGST + SGST". Text. Accepts {{variables}}. |  |
| Amount column in Register | Empty: found from the column names. Debit and credit columns are found too, as credit minus debit. Text. Accepts {{variables}}. |  |
| Amounts may differ by | Rounding, bank charges or FX differences. In the currency of the files. Number, from 0 | 1 |
| or by a percentage | The larger of the two tolerances applies. Number, from 0 to 100 (%) | 0 % |
| Compare dates | On or off | Off |
| Dates may differ by | Clearing delays: a cheque written on the 28th may reach the bank on the 2nd. Number, from 0 to 366 (days) | 3 days |
| Date column in GSTR-2B | Text. Accepts {{variables}}. |  |
| Date column in Register | Text. Accepts {{variables}}. |  |
| Signs | Money in is + on a bank statement but often a debit in the books. Detect tries both and keeps the one that matches more rows. One of: Detect, Same in both files, Opposite: Register has the reverse sign, Ignore signs (compare sizes) | Same in both files |
| Also match rows without a matching key on amount and date | For rows whose key is empty on one side, such as payments with no invoice number. Without key columns, rows are always matched this way. On or off | Off |
| Lines that may add up to one | Finds 2 up to this many lines on one side whose total equals one line on the other (a deposit of several cheques, one payment for several invoices), within the date window. 0 turns it off. Offered as suggestions. Number, from 0 to 8 | 0 |
| Add up rows with the same key first | For settlement lines per order, an invoice per tax rate, or stock counted in several bins. On or off | On |
| Keys | One of: Document numbers: ignore prefixes, punctuation and leading zeros (INV-00042 = 42), Exact, ignoring case and spaces | Document numbers: ignore prefixes, punctuation and leading zeros (INV-00042 = 42) |
| Suggest pairs with similar keys from | Typos and different prefixes or years ("RR/23-24/0451" and "451"). 0 turns it off. Slider from 0 to 100 % similar | 85 % similar |
| Suggest pairs whose amounts differ by up to | Bank fees taken from a transfer, short payments. 0 turns it off. Number, from 0 | 0 |
| Accept suggestions | Numbers from the Suggested tab. Accepted pairs move to Matched. Text. Accepts {{variables}}. |  |
| Reject suggestions | Rejected pairs go back to the unmatched lists. Text. Accepts {{variables}}. |  |
| Description column in GSTR-2B | Used to choose between rows with the same amount. "-" for none. Text. Accepts {{variables}}. |  |
| Description column in Register | Text. Accepts {{variables}}. |  |
| Decimal separator | One of: Detect, Point (1,234.56), Comma (1.234,56) | Detect |
| Dates with slashes or dots | ISO dates (2024-03-31) and dates with month names are always read correctly. One of: Detect, Day first (31/03/2024), Month first (03/31/2024), Year first (24/03/31) | Detect |
| Lines above the header in GSTR-2B | Bank exports often start with the account name and period. Number, from 0 to 100 | 0 |
| Lines above the header in Register | Number, from 0 to 100 | 0 |
| Sheet in Excel file GSTR-2B | Text. Accepts {{variables}}. |  |
| Sheet in Excel file Register | Text. Accepts {{variables}}. |  |

### Stock count vs system

Search name: `stock-count-reconciliation` · runs on the device · updates as you type

Adds up the counted quantity per SKU (from several bins or count sheets) and compares it with the quantity on hand in the system. Variances, items not counted and items counted but not in the system each get their own tab.

1. Paste or choose the count sheet and the system export.
2. Check the SKU and quantity columns found.
3. Set a tolerance in units if small differences are acceptable.
4. Download the workbook; Variances shows count minus system.

Example:

```
in:  Count: A-100 24 (B1) + 6 (B7) · System: A-100 30
out: Matched
```

- Amounts are read with a decimal point or a decimal comma (detected per file, or set it), with any thousands separator, currency signs or codes, brackets or a trailing minus for negatives, and DR / CR.
- Dates are read as ISO (2024-03-31), day first or month first (detected from values above 12, or set it), with month names in several languages, or as Excel dates.
- Matching is one-to-one: each row is used once. Exact amounts and the nearest dates are paired first, so duplicates and repeated amounts pair up in date order and the extra rows stay unmatched.
- Suggestions (similar keys, small amount differences, several lines adding up to one) are never matched until you accept them: type their numbers, or "all", into Accept suggestions. The download follows your decisions.
- Large files are matched in a background thread, so the page stays responsive. Everything runs on this device; nothing is uploaded.
- The tolerances and date window are options of this tab: save the tab to a collection to reuse them next month.

Input:

- Count (CSV): text (csv). Type, paste, drop a file or open one.
- System (CSV): text (csv). Type, paste, drop a file or open one.
- Or the count file: one file (.csv, .tsv, .tab, .txt, .xlsx, .xlsm, .xlsb, .xls, .ods, text/csv). Drop, browse or paste.
- Or the system file: one file (.csv, .tsv, .tab, .txt, .xlsx, .xlsm, .xlsb, .xls, .ods, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Key column in Count | Empty: found from the column names. Several columns: separate them with commas (GSTIN, Invoice number). "-" for none. Text. Accepts {{variables}}. |  |
| Key column in System | Empty: found from the column names. Give the same number of columns as in Count. Text. Accepts {{variables}}. |  |
| Quantity column in Count | Empty: found from the column names. Add or subtract columns with spaces around + and -: "Credit - Debit" or "IGST + CGST + SGST". Text. Accepts {{variables}}. |  |
| Quantity column in System | Empty: found from the column names. Debit and credit columns are found too, as credit minus debit. Text. Accepts {{variables}}. |  |
| Amounts may differ by | Rounding, bank charges or FX differences. In the currency of the files. Number, from 0 (units) | 0 units |
| or by a percentage | The larger of the two tolerances applies. Number, from 0 to 100 (%) | 0 % |
| Compare dates | On or off | Off |
| Dates may differ by | Clearing delays: a cheque written on the 28th may reach the bank on the 2nd. Number, from 0 to 366 (days) | 0 days |
| Date column in Count | Text. Accepts {{variables}}. |  |
| Date column in System | Text. Accepts {{variables}}. |  |
| Signs | Money in is + on a bank statement but often a debit in the books. Detect tries both and keeps the one that matches more rows. One of: Detect, Same in both files, Opposite: System has the reverse sign, Ignore signs (compare sizes) | Same in both files |
| Also match rows without a matching key on amount and date | For rows whose key is empty on one side, such as payments with no invoice number. Without key columns, rows are always matched this way. On or off | Off |
| Lines that may add up to one | Finds 2 up to this many lines on one side whose total equals one line on the other (a deposit of several cheques, one payment for several invoices), within the date window. 0 turns it off. Offered as suggestions. Number, from 0 to 8 | 0 |
| Add up rows with the same key first | For settlement lines per order, an invoice per tax rate, or stock counted in several bins. On or off | On |
| Keys | One of: Document numbers: ignore prefixes, punctuation and leading zeros (INV-00042 = 42), Exact, ignoring case and spaces | Exact, ignoring case and spaces |
| Suggest pairs with similar keys from | Typos and different prefixes or years ("RR/23-24/0451" and "451"). 0 turns it off. Slider from 0 to 100 % similar | 0 % similar |
| Suggest pairs whose amounts differ by up to | Bank fees taken from a transfer, short payments. 0 turns it off. Number, from 0 (units) | 0 units |
| Accept suggestions | Numbers from the Suggested tab. Accepted pairs move to Matched. Text. Accepts {{variables}}. |  |
| Reject suggestions | Rejected pairs go back to the unmatched lists. Text. Accepts {{variables}}. |  |
| Description column in Count | Used to choose between rows with the same amount. "-" for none. Text. Accepts {{variables}}. |  |
| Description column in System | Text. Accepts {{variables}}. |  |
| Decimal separator | One of: Detect, Point (1,234.56), Comma (1.234,56) | Detect |
| Dates with slashes or dots | ISO dates (2024-03-31) and dates with month names are always read correctly. One of: Detect, Day first (31/03/2024), Month first (03/31/2024), Year first (24/03/31) | Detect |
| Lines above the header in Count | Bank exports often start with the account name and period. Number, from 0 to 100 | 0 |
| Lines above the header in System | Number, from 0 to 100 | 0 |
| Sheet in Excel file Count | Text. Accepts {{variables}}. |  |
| Sheet in Excel file System | Text. Accepts {{variables}}. |  |

### Marketplace settlement vs orders

Search name: `marketplace-settlement-reconciliation` · runs on the device · updates as you type

Adds up the settlement lines of each order (principal, commission, fees) and compares the net with your order total. Orders never paid out, payouts with no order, and the fee taken from each order are listed.

1. Paste or choose the settlement report and your order export.
2. Check the order ID and amount columns found.
3. Set a percentage tolerance for expected fees, or keep 0 to see every fee under Differences.
4. Download the workbook.

Example:

```
in:  Settlement 402-111: 59.99 - 9.00 - 3.50 · Order 402-111: 59.99
out: Differences: -12.50
```

- Amounts are read with a decimal point or a decimal comma (detected per file, or set it), with any thousands separator, currency signs or codes, brackets or a trailing minus for negatives, and DR / CR.
- Dates are read as ISO (2024-03-31), day first or month first (detected from values above 12, or set it), with month names in several languages, or as Excel dates.
- Matching is one-to-one: each row is used once. Exact amounts and the nearest dates are paired first, so duplicates and repeated amounts pair up in date order and the extra rows stay unmatched.
- Suggestions (similar keys, small amount differences, several lines adding up to one) are never matched until you accept them: type their numbers, or "all", into Accept suggestions. The download follows your decisions.
- Large files are matched in a background thread, so the page stays responsive. Everything runs on this device; nothing is uploaded.
- The tolerances and date window are options of this tab: save the tab to a collection to reuse them next month.

Input:

- Settlement (CSV): text (csv). Type, paste, drop a file or open one.
- Orders (CSV): text (csv). Type, paste, drop a file or open one.
- Or the settlement file: one file (.csv, .tsv, .tab, .txt, .xlsx, .xlsm, .xlsb, .xls, .ods, text/csv). Drop, browse or paste.
- Or the orders file: one file (.csv, .tsv, .tab, .txt, .xlsx, .xlsm, .xlsb, .xls, .ods, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Key column in Settlement | Empty: found from the column names. Several columns: separate them with commas (GSTIN, Invoice number). "-" for none. Text. Accepts {{variables}}. |  |
| Key column in Orders | Empty: found from the column names. Give the same number of columns as in Settlement. Text. Accepts {{variables}}. |  |
| Amount column in Settlement | Empty: found from the column names. Add or subtract columns with spaces around + and -: "Credit - Debit" or "IGST + CGST + SGST". Text. Accepts {{variables}}. |  |
| Amount column in Orders | Empty: found from the column names. Debit and credit columns are found too, as credit minus debit. Text. Accepts {{variables}}. |  |
| Amounts may differ by | Rounding, bank charges or FX differences. In the currency of the files. Number, from 0 | 0 |
| or by a percentage | The larger of the two tolerances applies. Number, from 0 to 100 (%) | 0 % |
| Compare dates | On or off | Off |
| Dates may differ by | Clearing delays: a cheque written on the 28th may reach the bank on the 2nd. Number, from 0 to 366 (days) | 7 days |
| Date column in Settlement | Text. Accepts {{variables}}. |  |
| Date column in Orders | Text. Accepts {{variables}}. |  |
| Signs | Money in is + on a bank statement but often a debit in the books. Detect tries both and keeps the one that matches more rows. One of: Detect, Same in both files, Opposite: Orders has the reverse sign, Ignore signs (compare sizes) | Same in both files |
| Also match rows without a matching key on amount and date | For rows whose key is empty on one side, such as payments with no invoice number. Without key columns, rows are always matched this way. On or off | Off |
| Lines that may add up to one | Finds 2 up to this many lines on one side whose total equals one line on the other (a deposit of several cheques, one payment for several invoices), within the date window. 0 turns it off. Offered as suggestions. Number, from 0 to 8 | 0 |
| Add up rows with the same key first | For settlement lines per order, an invoice per tax rate, or stock counted in several bins. On or off | On |
| Keys | One of: Document numbers: ignore prefixes, punctuation and leading zeros (INV-00042 = 42), Exact, ignoring case and spaces | Document numbers: ignore prefixes, punctuation and leading zeros (INV-00042 = 42) |
| Suggest pairs with similar keys from | Typos and different prefixes or years ("RR/23-24/0451" and "451"). 0 turns it off. Slider from 0 to 100 % similar | 0 % similar |
| Suggest pairs whose amounts differ by up to | Bank fees taken from a transfer, short payments. 0 turns it off. Number, from 0 | 0 |
| Accept suggestions | Numbers from the Suggested tab. Accepted pairs move to Matched. Text. Accepts {{variables}}. |  |
| Reject suggestions | Rejected pairs go back to the unmatched lists. Text. Accepts {{variables}}. |  |
| Description column in Settlement | Used to choose between rows with the same amount. "-" for none. Text. Accepts {{variables}}. |  |
| Description column in Orders | Text. Accepts {{variables}}. |  |
| Decimal separator | One of: Detect, Point (1,234.56), Comma (1.234,56) | Detect |
| Dates with slashes or dots | ISO dates (2024-03-31) and dates with month names are always read correctly. One of: Detect, Day first (31/03/2024), Month first (03/31/2024), Year first (24/03/31) | Detect |
| Lines above the header in Settlement | Bank exports often start with the account name and period. Number, from 0 to 100 | 0 |
| Lines above the header in Orders | Number, from 0 to 100 | 0 |
| Sheet in Excel file Settlement | Text. Accepts {{variables}}. |  |
| Sheet in Excel file Orders | Text. Accepts {{variables}}. |  |

### Reconcile two tables

Search name: `reconcile-tables` · runs on the device · updates as you type

The general form of the reconcile engine: rows are paired on a key column (when there is one), then on amount within a tolerance and date within a window. Several rows that add up to one can be suggested. Every outcome gets its own tab and its own sheet in the download.

1. Paste or choose the two files.
2. Name the key, amount and date columns, or let them be found from the names.
3. Set the tolerance and the date window.
4. Review suggestions, then download.

Example:

```
in:  A: 1002 99.90 · B: 1002 99.00
out: Differences: same key, amount differs, 0.90
```

- Amounts are read with a decimal point or a decimal comma (detected per file, or set it), with any thousands separator, currency signs or codes, brackets or a trailing minus for negatives, and DR / CR.
- Dates are read as ISO (2024-03-31), day first or month first (detected from values above 12, or set it), with month names in several languages, or as Excel dates.
- Matching is one-to-one: each row is used once. Exact amounts and the nearest dates are paired first, so duplicates and repeated amounts pair up in date order and the extra rows stay unmatched.
- Suggestions (similar keys, small amount differences, several lines adding up to one) are never matched until you accept them: type their numbers, or "all", into Accept suggestions. The download follows your decisions.
- Large files are matched in a background thread, so the page stays responsive. Everything runs on this device; nothing is uploaded.
- The tolerances and date window are options of this tab: save the tab to a collection to reuse them next month.

Input:

- A (CSV): text (csv). Type, paste, drop a file or open one.
- B (CSV): text (csv). Type, paste, drop a file or open one.
- Or the a file: one file (.csv, .tsv, .tab, .txt, .xlsx, .xlsm, .xlsb, .xls, .ods, text/csv). Drop, browse or paste.
- Or the b file: one file (.csv, .tsv, .tab, .txt, .xlsx, .xlsm, .xlsb, .xls, .ods, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Key column in A | Empty: found from the column names. Several columns: separate them with commas (GSTIN, Invoice number). "-" for none. Text. Accepts {{variables}}. |  |
| Key column in B | Empty: found from the column names. Give the same number of columns as in A. Text. Accepts {{variables}}. |  |
| Amount column in A | Empty: found from the column names. Add or subtract columns with spaces around + and -: "Credit - Debit" or "IGST + CGST + SGST". Text. Accepts {{variables}}. |  |
| Amount column in B | Empty: found from the column names. Debit and credit columns are found too, as credit minus debit. Text. Accepts {{variables}}. |  |
| Amounts may differ by | Rounding, bank charges or FX differences. In the currency of the files. Number, from 0 | 0 |
| or by a percentage | The larger of the two tolerances applies. Number, from 0 to 100 (%) | 0 % |
| Compare dates | On or off | On |
| Dates may differ by | Clearing delays: a cheque written on the 28th may reach the bank on the 2nd. Number, from 0 to 366 (days) | 3 days |
| Date column in A | Text. Accepts {{variables}}. |  |
| Date column in B | Text. Accepts {{variables}}. |  |
| Signs | Money in is + on a bank statement but often a debit in the books. Detect tries both and keeps the one that matches more rows. One of: Detect, Same in both files, Opposite: B has the reverse sign, Ignore signs (compare sizes) | Detect |
| Also match rows without a matching key on amount and date | For rows whose key is empty on one side, such as payments with no invoice number. Without key columns, rows are always matched this way. On or off | On |
| Lines that may add up to one | Finds 2 up to this many lines on one side whose total equals one line on the other (a deposit of several cheques, one payment for several invoices), within the date window. 0 turns it off. Offered as suggestions. Number, from 0 to 8 | 0 |
| Add up rows with the same key first | For settlement lines per order, an invoice per tax rate, or stock counted in several bins. On or off | Off |
| Keys | One of: Document numbers: ignore prefixes, punctuation and leading zeros (INV-00042 = 42), Exact, ignoring case and spaces | Exact, ignoring case and spaces |
| Suggest pairs with similar keys from | Typos and different prefixes or years ("RR/23-24/0451" and "451"). 0 turns it off. Slider from 0 to 100 % similar | 90 % similar |
| Suggest pairs whose amounts differ by up to | Bank fees taken from a transfer, short payments. 0 turns it off. Number, from 0 | 0 |
| Accept suggestions | Numbers from the Suggested tab. Accepted pairs move to Matched. Text. Accepts {{variables}}. |  |
| Reject suggestions | Rejected pairs go back to the unmatched lists. Text. Accepts {{variables}}. |  |
| Description column in A | Used to choose between rows with the same amount. "-" for none. Text. Accepts {{variables}}. |  |
| Description column in B | Text. Accepts {{variables}}. |  |
| Decimal separator | One of: Detect, Point (1,234.56), Comma (1.234,56) | Detect |
| Dates with slashes or dots | ISO dates (2024-03-31) and dates with month names are always read correctly. One of: Detect, Day first (31/03/2024), Month first (03/31/2024), Year first (24/03/31) | Detect |
| Lines above the header in A | Bank exports often start with the account name and period. Number, from 0 to 100 | 0 |
| Lines above the header in B | Number, from 0 to 100 | 0 |
| Sheet in Excel file A | Text. Accepts {{variables}}. |  |
| Sheet in Excel file B | Text. Accepts {{variables}}. |  |

### Fuzzy match two lists

Search name: `fuzzy-match` · runs on the device · updates as you type

Pairs the rows of two lists whose names are the same or nearly the same: "Acme Inc." and "ACME INC", "Umbrella Corp" and "Umbrela Corporation". Exact matches after normalising are paired at once; similar ones are suggested with a score for you to accept or reject.

1. Paste or choose list A and list B (CSV or Excel).
2. Name the column to compare in each. Several columns (first name, last name) are joined with a space.
3. Set the lowest similarity to suggest. 85 catches typos and abbreviations; lower finds more but with more wrong pairs.
4. Read the Suggested tab, then type the numbers to accept or reject, or "all". Download the workbook, or list A with its matches.

Example:

```
in:  A: Umbrella Corp · B: Umbrela Corporation
out: Suggestion 1, score 94 (with legal suffixes ignored)
```

- Normalising: case, accents, punctuation and word order are ignored ("Wayne Enterprises" = "Enterprises Wayne"); with "Ignore legal suffixes", Inc, Ltd, LLC, GmbH, Pvt and the like are dropped too.
- The score is a token-sort similarity from 0 to 100: 100 minus the edit distance as a share of the longer text, after sorting the words.
- Candidates are found through shared three-letter pieces, so 100,000 rows on each side are matched without comparing every pair. Large files run in a background thread.
- Each row of B is used once unless you turn that off; then B works as a lookup table, as VLOOKUP does.

Input:

- List A (CSV): text (csv). Type, paste, drop a file or open one.
- List B (CSV): text (csv). Type, paste, drop a file or open one.
- Or file A: one file (.csv, .tsv, .tab, .txt, .xlsx, .xlsm, .xlsb, .xls, .ods, text/csv). Drop, browse or paste.
- Or file B: one file (.csv, .tsv, .tab, .txt, .xlsx, .xlsm, .xlsb, .xls, .ods, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Column to compare in A | Name or number from 1. Several: separate with commas; they are joined with a space. Text. Accepts {{variables}}. | company |
| Column to compare in B | Text. Accepts {{variables}}. | name |
| Suggest pairs from | Slider from 50 to 100 % similar | 85 % similar |
| Ignore legal suffixes (Inc, Ltd, GmbH) | On or off | On |
| Use each row of B once | On or off | On |
| Accept suggestions scoring at least | 100 accepts none on its own: you review them all. Number, from 50 to 100 | 100 |
| Accept suggestions | Text. Accepts {{variables}}. |  |
| Reject suggestions | Text. Accepts {{variables}}. |  |
| Sheet in Excel file A | Text. Accepts {{variables}}. |  |
| Sheet in Excel file B | Text. Accepts {{variables}}. |  |

### Fuzzy dedupe and cluster

Search name: `fuzzy-dedupe` · runs on the device · updates as you type

Groups the spellings in a column that are probably the same thing into clusters, each with a representative (the most common spelling), and adds a cluster number to every row. Nothing is merged until you choose: review the clusters, keep apart the ones that are wrong, then download.

1. Paste a CSV or choose a CSV or Excel file, and name the column (or columns) to compare.
2. Choose a method. Similarity finds typos and abbreviations; Fingerprint only groups values that differ in case, punctuation or word order.
3. Read the Clusters tab. Type the numbers of clusters that are not duplicates into "Keep apart".
4. Download the rows with Cluster, Cluster size and Representative columns, or turn on "Replace with the representative".

Example:

```
in:  Acme Inc. · ACME Inc · Acme Incorporated · Initech · Inittech
out: Cluster 1: Acme Inc. (3 spellings), cluster 2: Initech (2)
```

- Methods, as in OpenRefine: Fingerprint (key collision: case, accents, punctuation, word order and repeated words ignored), N-gram (letter pairs: also catches spacing such as "Mc Donald"), Phonetic (Soundex of each word: "Smith" and "Smyth") and Similarity (fingerprint, then token-sort similarity at or above the threshold).
- Clusters are built transitively: if A is like B and B like C, all three are one cluster. The Similarity column shows how close each spelling is to the representative, so a loose chain stands out.
- For 100,000 rows only the distinct spellings are compared, through shared three-letter pieces, in a background thread.

Input:

- CSV: text (csv). Type, paste, drop a file or open one.
- Or a CSV or Excel file: one file (.csv, .tsv, .tab, .txt, .xlsx, .xlsm, .xlsb, .xls, .ods, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Column to compare | Name or number from 1. Several (name, city): separate with commas; they are joined with a space. Text. Accepts {{variables}}. | company |
| Method | One of: Similarity (typos and abbreviations), Fingerprint (case, punctuation, word order), N-gram (spacing and small typos), Phonetic (sounds alike) | Similarity (typos and abbreviations) |
| Similar from | Slider from 50 to 100 % | 85 % |
| Ignore legal suffixes (Inc, Ltd, GmbH) | On or off | On |
| Keep apart | Clusters that are not duplicates after all. Their spellings get numbers of their own (3.1, 3.2). Text. Accepts {{variables}}. |  |
| Replace with the representative | Writes the representative into the compared column instead of adding a column. Only with one compared column. On or off | Off |
| Sheet in an Excel file | Text. Accepts {{variables}}. |  |

## Smart JSON Diff

For large record sets (exports, API dumps, prod vs test): matches records by an id field whatever their order, lines both sides up, groups differences by field and exports CSV, JSON Patch or a report. Runs in a background worker.

Compares two sets of JSON records, such as two exports of the same table, when the records may be in a different order on each side. Records are paired by an id field, so a record that only moved is not reported as changed.

1. Paste JSON into Left and Right, or open or drop a file on each side. JSON Lines (one JSON value per line, also called NDJSON) is accepted.
2. Leave the array mode on "Match by key". The key field is detected (id, uuid, code and similar); to set it yourself, open Options and fill in "Key field for arrays of objects", or "Key per array" with lines such as $.orders[*].items=sku.
3. Choose Compare. Inputs up to 300 KB in total are also compared as you type while Live is on.
4. Read the Differences pane: "By field" groups the changes by field name, "List" shows every change with its path. Click one to jump to it in the Result pane.
5. Use the Result views for a side-by-side view, a text diff, JSON Patch, Merge Patch or a report, and the download buttons for the differences as CSV or JSON and the report as HTML.

- Options can ignore paths or keys (for example updatedAt, $.meta.*, **.etag), ignore case or extra whitespace, treat "1" and 1 as equal, treat null and a missing key as equal, allow a number tolerance, and report items whose order changed.
- JSON Patch (RFC 6902, a list of add, remove and replace operations) and Merge Patch (RFC 7386, a partial document to merge in) are always exact: they do not apply the ignore options.
- A file over 2 MB is not shown in the editor; it is read when you compare. Documents over 4 MB are compared in full but not drawn in the Result editors: use the list, the patches and the report.
- The comparison stops after 200,000 differences and says so. The Result pane shows the first 1.5 MB of long output; Copy and Download give all of it.
- Inputs are remembered with the tab only when both sides together are under 400 KB. Opened files are not remembered.

## SQL

Format and minify SQL, build IN lists, and generate INSERT statements from rows or CSV.

### Format

Search name: `sql-formatter` · runs on the device · updates as you type

Lays out a SQL query with one clause per line and consistent indentation, so a long one-line query becomes readable.

Example:

```
in:  select id, name from users where active = true order by name
out: SELECT
  id,
  name
FROM
  users
WHERE
  active = TRUE
ORDER BY
  name
```

- Only the layout and keyword case change. The query is not run, checked against a database or optimised.
- If formatting fails, choose the Dialect that matches your database: each one has its own quoting and syntax rules.
- Text inside quotes and comments is kept as written.

Input:

- SQL: text (sql). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Dialect | One of: Standard SQL, PostgreSQL, MySQL, MariaDB, SQLite, SQL Server, Oracle PL/SQL, BigQuery, Snowflake, Redshift, ClickHouse, DuckDB, Spark, Trino, Hive, Db2 | Standard SQL |
| Keywords | One of: UPPERCASE, lowercase, Leave as written | UPPERCASE |
| Indentation | One of: 2 spaces, 4 spaces, Tab | 2 spaces |
| Blank lines between statements | Number, from 0 to 3 | 1 |

### Minify

Search name: `sql-minifier` · runs on the device · updates as you type

Puts SQL on as few lines as possible by removing comments and extra whitespace. Useful for embedding a query in code, a config value or a log line.

Example:

```
in:  select  id , name -- cols
from users where id = 1 ;
out: select id,name from users where id=1;
```

- Text inside single quotes, double quotes, backticks and PostgreSQL $$ blocks is never changed.
- If comments are kept, each "--" comment keeps its line break so it does not swallow the code after it.
- Keyword case is not changed.

Input:

- SQL: text (sql). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Remove comments | Optimizer hints such as /*+ ... */ are always kept. On or off | On |
| One statement per line | Starts a new line after each semicolon. On or off | Off |

### IN clause

Search name: `sql-in-clause` · runs on the device · updates as you type

Turns a column of values, such as IDs copied from a spreadsheet, into a SQL IN (...) list ready to paste after WHERE.

1. Paste the values: one per line, or all on one line separated by commas, semicolons or tabs.
2. Type the column name, or clear it to get the list on its own.
3. Copy the result into your query.

Example:

```
in:  ada@example.com
bob@example.com
bob@example.com
out: email IN ('ada@example.com', 'bob@example.com')
```

- Quotes already around a value are removed first, then added back correctly, with any apostrophe inside doubled.
- With "Numbers bare, text quoted", the values are left unquoted only if every one of them is a number.
- When split into several lists, the lists are joined with OR (or AND for NOT IN).
- With "No quotes" the values go into the SQL exactly as typed. Only use it for values you trust.

Input:

- Values: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Column | Text. Accepts {{variables}}. | email |
| Quotes | One of: Numbers bare, text quoted, Quote everything, No quotes | Numbers bare, text quoted |
| NOT IN | On or off | Off |
| Remove duplicates | On or off | On |
| Values per line | 0 keeps everything on one line. Number, from 0 | 0 |
| Split into lists of | Oracle allows at most 1000 values per list. 0 means no splitting. Number, from 0 (values) | 0 values |
| Database | Decides how quotes inside values are escaped. One of: PostgreSQL, MySQL / MariaDB, SQLite, SQL Server | PostgreSQL |

### INSERT generator

Search name: `sql-insert-generator` · runs on the device · updates as you type

Builds INSERT statements from rows of data, so you can load a few rows from a spreadsheet or an API response into a database table.

1. Paste the rows with the column names in the first row: cells copied from a spreadsheet, CSV text, or a JSON array of objects.
2. Set the table name and the database.
3. Copy or download the SQL and run it in your database client.

Example:

```
in:  id,name
1,Ada
2,O'Neil
out: INSERT INTO "users" ("id", "name") VALUES
  (1, 'Ada'),
  (2, 'O''Neil');
```

- The table must already exist. To also get a CREATE TABLE statement, use CSV to SQL.
- Numbers with leading zeros (007), and whole numbers longer than 15 digits, are kept as text so no digits are lost.
- For JSON input the values keep their JSON types, and the two detection options do not apply. Nested objects and arrays are inserted as JSON text.
- A dot in the table name is read as schema.table.
- For SQL Server, "Rows per INSERT" is capped at 1000.

Input:

- Rows (first row is the column names): text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Table name | Text. Accepts {{variables}}. | users |
| Database | One of: PostgreSQL, MySQL / MariaDB, SQLite, SQL Server | PostgreSQL |
| Rows per INSERT | SQL Server accepts at most 1000 rows per statement. Number, from 1 to 5000 | 500 |
| Detect numbers and booleans | On: 42, 3.5, true and null are written without quotes. Off: every cell is written as quoted text. On or off | On |
| Empty cells become NULL | On or off | On |
| Wrap in a transaction | Adds BEGIN and COMMIT so either every row is inserted or none is. On or off | Off |

### CSV to SQL

Search name: `csv-to-sql` · runs on the device · updates as you type

Turns a CSV file into SQL that creates a table and fills it: a CREATE TABLE statement with a column type guessed for each column, followed by an INSERT for every row.

1. Paste the CSV or open the file.
2. Set the table name and the database.
3. Check the guessed column types in CREATE TABLE and adjust them if needed, then run the SQL.

Example:

```
in:  id,name,joined
1,Ada,2024-03-14
2,Linus,
out: CREATE TABLE IF NOT EXISTS "users" (
  "id" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "joined" DATE
);

INSERT INTO "users" ("id", "name", "joined") VALUES (1, 'Ada', '2024-03-14');
INSERT INTO "users" ("id", "name", "joined") VALUES (2, 'Linus', NULL);
```

- Types are guessed from the rows you paste: whole numbers, decimals, true/false, dates written as YYYY-MM-DD, and text for everything else. A column is NOT NULL only if no cell in it is empty.
- No primary key, index or length limit is added. Edit the CREATE TABLE statement for those.
- Without a header row the columns are named column_1, column_2 and so on. Repeated header names get _2, _3 added.
- Dates in other formats, such as 14/03/2024, are treated as text.

Input:

- CSV: text (csv). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Table name | Text. Accepts {{variables}}. | users |
| Database | One of: PostgreSQL, MySQL / MariaDB, SQLite, SQL Server | PostgreSQL |
| Separator | One of: Detect automatically, Comma, Semicolon, Tab, Pipe | Detect automatically |
| First row is the header | On or off | On |
| Include CREATE TABLE | On or off | On |
| Detect numbers and booleans | On: 42, 3.5, true and null are written without quotes and get matching column types. Off: every column is text. On or off | On |
| Empty cells become NULL | On or off | On |
| Rows per INSERT | 1 writes a separate statement for each row. A higher number groups rows, which loads faster. Number, from 1 to 1000 | 1 |

## SQL on Files

Drop CSV, JSON, Parquet or Excel files and query them with SQL: each file becomes a table, joins across files work, and results go to a grid or a chart with export to CSV, JSON or Excel. DuckDB, on this computer or in the browser.

Ask questions of data files with SQL, without importing them into a database. Each file you add becomes a table named after it, so SELECT * FROM sales reads sales.csv, and one query can join several files. It is the same DuckDB as Database Studio's file connections, in a screen made for files you drop.

1. Add or drop files: CSV, TSV, JSON, JSON Lines, Parquet or Excel. Each one is listed on the left as a table with its columns and their types.
2. The first time, Devvy asks to download DuckDB once (the size is shown).
3. Write a query (DuckDB's SQL: GROUP BY ALL, QUALIFY, PIVOT, list functions and the rest) and press Run or Ctrl+Enter. Select part of the text to run only that.
4. Results appear in a grid: click a heading to sort, click a cell to copy it, and Export for CSV, JSON or Excel. Chart plots the result.
5. Click a table name to start a query for it; the X removes a table.

Example:

```
in:  SELECT region, sum(units * unit_price) AS revenue FROM sales GROUP BY ALL ORDER BY revenue DESC
out: Revenue per region, largest first
```

- Desktop app and VS Code: DuckDB runs on the engine and is downloaded once (16 to 25 MB depending on the computer), the same add-on Database Studio uses. For a .duckdb database file or files you want to keep as a saved connection, use Database Studio.
- Web app: DuckDB runs in the browser with Python (about 22 MB the first time, kept by the browser). Your files never leave this device.
- Excel: the first sheet is read by the page and handed to DuckDB as CSV.
- A result shows up to the row limit chosen at the top (1,000 by default). Queries have a 5-minute time limit; Stop ends one at once.
- The query text is kept between visits on this device; the files are not.

## Statistics

Mean, median, spread, confidence interval, percentiles, z-scores and a frequency table for a list of numbers.

Search name: `statistics-calculator` · runs on the device · updates as you type

Describes a list of numbers: the average, the middle value, how spread out the values are and which ones are unusually far from the rest. Use it for test scores, measurements, prices or any column of figures.

1. Type or paste the numbers.
2. Read the Summary tab. Mean is the ordinary average and median is the middle value when the numbers are sorted.
3. Open Sorted values to see how far each number is from the mean, and Frequency to see how many fall into each range.

Example:

```
in:  12, 15, 11, 18, 22, 15, 19, 25, 15, 30, 14, 17
out: Mean 17.75 · Median 16 · Mode 15 · Smallest 11 · Largest 30 · Standard deviation 5.5453 (sample) · Outliers 30
```

- Separate the numbers with commas, spaces, semicolons or new lines. A leading currency sign and a trailing % are ignored, so 15% is read as 15.
- Standard deviation and variance are given twice. Use "sample" when the numbers are a selection from a larger group, and "population" when they are the whole group.
- The confidence interval is the range that probably contains the true average of the larger group the numbers were drawn from. It assumes a random sample and roughly bell-shaped data.
- Quartiles use the same method as QUARTILE.INC in spreadsheets. Other programs can give slightly different quartiles for small lists.
- Outliers are values more than 1.5 times the interquartile range below Q1 or above Q3. It is a rule of thumb, not proof of an error.
- A z-score says how many standard deviations a value is from the mean. Skewness measures lopsidedness and excess kurtosis how heavy the tails are; both are 0 for a perfect bell curve.
- Geometric and harmonic means are "not defined" when any number is zero or negative.
- Anything that cannot be read as a number is skipped and listed at the bottom of the summary.
- Standard deviation, step by step: Choose "A sample" when the numbers are part of a larger group you want to draw conclusions about, which is the usual case. Choose "The whole population" when you have every value. The sample figure is always slightly larger.
- Standard deviation, step by step: A sample needs at least two numbers.
- Standard deviation, step by step: Variance is the standard deviation squared. Coefficient of variation is the standard deviation as a percentage of the mean, for comparing spread between sets with different units or sizes.
- Standard deviation, step by step: The "about 68%" and "about 95%" hints hold only for bell-shaped data.
- Standard deviation, step by step: Separate the numbers with commas, spaces, semicolons or new lines. A leading currency sign and a trailing % are ignored, so 15% is read as 15.
- Percentiles and percentile rank: There is no single agreed formula for percentiles, which is why there are three methods. They agree closely on large lists and can differ noticeably on small ones.
- Percentiles and percentile rank: The two interpolated methods can return a value between two numbers in the list. Nearest rank always returns a number from the list.
- Percentiles and percentile rank: The exclusive method is "not defined" for percentiles too close to 0 or 100 for the length of the list.
- Percentiles and percentile rank: The Common percentiles tab lists the 1st to the 99th with the chosen method.
- Percentiles and percentile rank: Separate the numbers with commas, spaces, semicolons or new lines. A leading currency sign and a trailing % are ignored, so 15% is read as 15.

Input:

- Numbers: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Show | Full summary covers everything at once. The other two focus on one measure with its working and extra settings. One of: Full summary, Standard deviation, step by step, Percentiles and percentile rank | Full summary |
| Decimal places | The most decimal places shown in results. Trailing zeros are not shown. Slider from 0 to 10 | 4 |
| Commas inside numbers are thousands separators | Turn on for values such as 1,234,567. Separate the numbers with spaces or new lines. On or off | Off |
| Confidence level | How sure the interval for the mean should be. A higher level gives a wider interval. One of: 90%, 95%, 99% | 95% |
| The numbers are | Decides whether the sum of squared differences is divided by n - 1 or by n. One of: A sample (divide by n - 1), The whole population (divide by n) | A sample (divide by n - 1) |
| Percentile | Slider from 0 to 100 th | 90 th |
| Method | Use the inclusive method unless you need to match another program or a textbook. One of: Interpolated, inclusive (spreadsheet PERCENTILE.INC), Interpolated, exclusive (PERCENTILE.EXC), Nearest rank (always a value from the list) | Interpolated, inclusive (spreadsheet PERCENTILE.INC) |
| Find the rank of this value | Shows the percent of numbers at or below it. Number | 20 |

Also found by searching for: Standard deviation calculator (`standard-deviation`), Percentile calculator (`percentile-calculator`).

## YAML & XML

Format and validate YAML and XML. YAML is formatted with Prettier, so comments stay.

### Format YAML

Search name: `yaml-formatter` · runs on the device · updates as you type

Tidies the layout of YAML, the indentation-based format used for configuration files (Docker Compose, Kubernetes, CI pipelines). Fixes uneven indentation and spacing without changing the data.

1. Paste the YAML.
2. Keep Formatter on Prettier to preserve comments. Choose Rewrite only if you need to sort keys or force a quote style.
3. Copy the result.

Example:

```
in:  a:   1
list:
    - x
    - y
out: a: 1
list:
  - x
  - y
```

- Rewrite removes every comment, and replaces anchors and aliases (&name and *name) with full copies of the data they point to.
- Rewrite does not wrap long lines. Prettier only wraps where the Wrap prose option says so.
- Invalid YAML stops with an error that gives the line. Use Validate YAML for a fuller explanation.

Input:

- YAML: text (yaml). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Formatter | One of: Prettier (keeps comments), Rewrite (sort keys, force quotes) | Prettier (keeps comments) |
| Print width | Lines are wrapped to fit this width where the syntax allows. Number, from 20 to 400 (chars) | 80 chars |
| Tab width | Number, from 1 to 8 (spaces) | 2 spaces |
| Single quotes | On or off | Off |
| Wrap prose | Whether to re-break lines of ordinary text. One of: As written, At the print width, One line per paragraph | As written |
| Spaces inside { } | On or off | On |
| Indentation | One of: 2 spaces, 4 spaces | 2 spaces |
| Sort keys | On or off | Off |
| String quotes | One of: Only where needed, Always single, Always double | Only where needed |
| Compact flow style | Writes everything as { } and [ ] on as few lines as possible. On or off | Off |

### Validate YAML

Search name: `yaml-validator` · runs on the device · updates as you type

Checks that YAML can be parsed. If not, it shows the line and column of the first problem. If it can, it reports how many documents, keys and values the file holds.

Example:

```
in:  name: Devvy
  version: 2
tags: [a, b
out: Result  Not valid YAML: bad indentation of a mapping entry
Line    2
Column  10
```

- Only the first error is reported.
- A key that appears twice in the same mapping is reported as an error.
- Tabs used for indentation are a common cause of errors: YAML allows only spaces. The result says so when that is the problem.
- This checks syntax only. It does not know whether the file is a correct Kubernetes manifest, Compose file or any other schema.
- Values are read by YAML 1.2 rules, so yes, no, on and off are plain text, not true and false.

Input:

- YAML: text (yaml). Type, paste, drop a file or open one.

### Format XML

Search name: `xml-formatter` · runs on the device · updates as you type

Indents XML so its structure is readable, or removes the whitespace between tags to make it as small as possible.

Example:

```
in:  <a><b id="1">x</b><c/></a>
out: <a>
  <b id="1">x</b>
  <c/>
</a>
```

- The XML must be well-formed. If it is not, you get the line and column of the first problem and nothing is formatted.
- Whitespace inside text is trimmed and re-indented. Do not use this on documents where exact spacing inside elements matters.

Input:

- XML: text (xml). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Output | One of: Indented, Minified | Indented |
| Indentation | One of: 2 spaces, 4 spaces, Tab | 2 spaces |
| Keep short text on one line | On: <title>Dune</title>. Off: the text goes on its own indented line. On or off | On |
| Keep comments | On or off | On |

### Validate XML

Search name: `xml-validator` · runs on the device · updates as you type

Checks that XML is well-formed: every tag is closed and correctly nested, attribute values are quoted, and there is a single root element. Reports the line and column of the first problem.

Example:

```
in:  <note><to>Ada</to><from>Linus</note>
out: Result  Not well-formed: expected closing tag 'from' (opened in line 1, col 19) instead of closing tag 'note'.
Line    1
Column  30
```

- The document is not checked against a DTD or an XSD schema, so it cannot tell you whether the right elements are present.
- Only the first error is reported.
- An attribute with no value (such as <input disabled>) is an error, as XML requires.

Input:

- XML: text (xml). Type, paste, drop a file or open one.
