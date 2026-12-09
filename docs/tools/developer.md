# Developer

23 screens, 188 tools. [Back to the index](README.md)

- [Browser Tools](#browser-tools)
- [Case Converter](#case-converter)
- [Cheatsheets](#cheatsheets)
- [Colour Tools](#colour-tools)
- [Cron Helper](#cron-helper)
- [CSS Units and Layout](#css-units-and-layout)
- [Diff](#diff)
- [Encode & Decode](#encode--decode)
- [Git Helpers](#git-helpers)
- [HTML, CSS & JavaScript](#html-css--javascript)
- [HTML, CSS, JS, TypeScript and React Playground](#html-css-js-typescript-and-react-playground)
- [HTTP Request Code](#http-request-code)
- [ID and String Generators](#id-and-string-generators)
- [Image Generators](#image-generators)
- [Keyboard Tester](#keyboard-tester)
- [LLM Token Counter](#llm-token-counter)
- [Mock Data](#mock-data)
- [Network Calculators](#network-calculators)
- [Number Bases & Characters](#number-bases--characters)
- [Regex](#regex)
- [Semantic Versions](#semantic-versions)
- [Timestamps](#timestamps)
- [URL Tools](#url-tools)

## Browser Tools

What this browser supports, User-Agent and Client Hints parsing, and HTML to PDF with a real browser engine.

### This browser

Search name: `browser-info` · runs on the device · updates as you type

Reports what this browser and device are: browser and version, operating system, screen and window size, language, time zone and which web features are supported. Use it to check your own setup or to send exact details with a bug report.

1. Open the tabs to read each group of details.
2. In Features, choose a group or turn on "Only show what is missing" to see what this browser cannot do.
3. Download the feature table as CSV to attach to a report.

- Browsers deliberately report less than they used to, so some values are frozen or rounded: macOS always shows as 10.15.7 in the User-Agent, and Windows 11 looks like Windows 10. The Client Hints tab gives the real versions on Chrome and Edge. Firefox and Safari do not provide Client Hints.
- A feature marked Yes means the browser offers it. It may still need permission or a secure (https) page to work.
- The values are a snapshot. Run again after resizing the window or moving it to another screen.

| Option | What it does | Default |
|---|---|---|
| Feature group | One of: All, Storage, Workers, Graphics, Code, Network, Device, Sign-in, Media, Page | All |
| Only show what is missing | Lists only the features this browser does not support. On or off | Off |

### User-Agent parser

Search name: `user-agent` · runs on the device · updates as you type

A User-Agent is the line of text a browser or program sends to every website to say what it is. This reads one and tells you the browser, operating system, device type and whether it is a bot. Use it to make sense of entries in server logs or analytics.

1. Paste one User-Agent string, or several with one per line. A leading "User-Agent:" is ignored.
2. One string gives a detail view. Several give a table, plus a detail tab for each of the first six.
3. Leave the input empty to read this browser's own User-Agent.

- A User-Agent is whatever the sender chooses to send. It is easy to fake, so do not use it for security decisions.
- Modern browsers send reduced information: Chrome reports only its major version, Chrome on Android always says "Android 10; K", and Windows 11 cannot be told from Windows 10. The hints beside the rows say when this applies.
- Client Hints can only be read for this browser, not for pasted strings.

Input:

- User-Agent strings (one per line): text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Use this browser's User-Agent | Also used whenever the input is empty. Adds a Client Hints tab. On or off | Off |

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

## Case Converter

See text in every case at once, or convert it to one: camelCase, snake_case, kebab-case, Title Case, Sentence case, UPPER and lower case, or a URL slug.

### All cases

Search name: `case-converter` · runs on the device · updates as you type

Shows your text in 16 letter-case styles at once, from UPPER CASE and Title Case to the styles programmers use for names, such as camelCase and snake_case. Hover a row to copy that version.

Example:

```
in:  the quick brown fox. it jumps over parseHTTPResponse_v2!
out: Sentence case   The quick brown fox. It jumps over parsehttpresponse_v2!
camelCase       theQuickBrownFoxItJumpsOverParseHttpResponseV2
snake_case      the_quick_brown_fox_it_jumps_over_parse_http_response_v2
```

- The programming styles (camelCase, PascalCase, snake_case, CONSTANT_CASE, kebab-case, Train-Case, COBOL-CASE, dot.case, path/case) drop all punctuation and work on each line separately, so a list of names can be converted in one go.
- Words are split at spaces, punctuation and changes from lower to upper case, so "parseHTTPResponse" becomes parse, HTTP, Response.
- Title Case keeps short joining words such as "a", "of" and "the" in lower case, except at the start of the text or after a full stop, question mark, exclamation mark or colon.
- Title Case, Sentence case and Every Word Capitalised first turn everything to lower case, so names and abbreviations such as "NASA" lose their capitals. Sentence case restores only the word "I".

Input:

- Text: text. Type, paste, drop a file or open one.

### camelCase

Search name: `camel-case` · runs on the device · updates as you type

Joins the words with no separator, first word lower case and each later word capitalised. The usual style for variable and function names in JavaScript and Java.

Example:

```
in:  user profile image URL
XMLHttpRequest
out: userProfileImageUrl
xmlHttpRequest
```

- Words are found at spaces, punctuation, and changes from lower to upper case, so input in any style works: "XMLHttpRequest" is read as XML, Http, Request.
- Apostrophes are removed and all other punctuation is treated as a word break. Acronyms are not kept in capitals: "URL" becomes "Url" or "url".

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Convert each line on its own | On: every line is a separate name. Off: the whole text is treated as one name, so line breaks become word breaks. On or off | On |

### PascalCase

Search name: `pascal-case` · runs on the device · updates as you type

Joins the words with no separator and capitalises every word. The usual style for class and type names.

Example:

```
in:  user profile image URL
XMLHttpRequest
out: UserProfileImageUrl
XmlHttpRequest
```

- Words are found at spaces, punctuation, and changes from lower to upper case, so input in any style works: "XMLHttpRequest" is read as XML, Http, Request.
- Apostrophes are removed and all other punctuation is treated as a word break. Acronyms are not kept in capitals: "URL" becomes "Url" or "url".

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Convert each line on its own | On: every line is a separate name. Off: the whole text is treated as one name, so line breaks become word breaks. On or off | On |

### snake_case

Search name: `snake-case` · runs on the device · updates as you type

Lower-cases the words and joins them with underscores. The usual style for Python names and database columns.

Example:

```
in:  user profile image URL
XMLHttpRequest
out: user_profile_image_url
xml_http_request
```

- Words are found at spaces, punctuation, and changes from lower to upper case, so input in any style works: "XMLHttpRequest" is read as XML, Http, Request.
- Apostrophes are removed and all other punctuation is treated as a word break. Acronyms are not kept in capitals: "URL" becomes "Url" or "url".

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Convert each line on its own | On: every line is a separate name. Off: the whole text is treated as one name, so line breaks become word breaks. On or off | On |

### kebab-case

Search name: `kebab-case` · runs on the device · updates as you type

Lower-cases the words and joins them with hyphens. The usual style for CSS classes, file names and URL paths.

Example:

```
in:  user profile image URL
XMLHttpRequest
out: user-profile-image-url
xml-http-request
```

- Words are found at spaces, punctuation, and changes from lower to upper case, so input in any style works: "XMLHttpRequest" is read as XML, Http, Request.
- Apostrophes are removed and all other punctuation is treated as a word break. Acronyms are not kept in capitals: "URL" becomes "Url" or "url".

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Convert each line on its own | On: every line is a separate name. Off: the whole text is treated as one name, so line breaks become word breaks. On or off | On |

### CONSTANT_CASE

Search name: `constant-case` · runs on the device · updates as you type

Upper-cases the words and joins them with underscores. The usual style for constants and environment variables.

Example:

```
in:  user profile image URL
XMLHttpRequest
out: USER_PROFILE_IMAGE_URL
XML_HTTP_REQUEST
```

- Words are found at spaces, punctuation, and changes from lower to upper case, so input in any style works: "XMLHttpRequest" is read as XML, Http, Request.
- Apostrophes are removed and all other punctuation is treated as a word break. Acronyms are not kept in capitals: "URL" becomes "Url" or "url".

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Convert each line on its own | On: every line is a separate name. Off: the whole text is treated as one name, so line breaks become word breaks. On or off | On |

### dot.case

Search name: `dot-case` · runs on the device · updates as you type

Lower-cases the words and joins them with dots, as used for configuration keys and property names.

Example:

```
in:  user profile image URL
XMLHttpRequest
out: user.profile.image.url
xml.http.request
```

- Words are found at spaces, punctuation, and changes from lower to upper case, so input in any style works: "XMLHttpRequest" is read as XML, Http, Request.
- Apostrophes are removed and all other punctuation is treated as a word break. Acronyms are not kept in capitals: "URL" becomes "Url" or "url".

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Convert each line on its own | On: every line is a separate name. Off: the whole text is treated as one name, so line breaks become word breaks. On or off | On |

### path/case

Search name: `path-case` · runs on the device · updates as you type

Lower-cases the words and joins them with forward slashes, to make a path from a name.

Example:

```
in:  user profile image URL
XMLHttpRequest
out: user/profile/image/url
xml/http/request
```

- Words are found at spaces, punctuation, and changes from lower to upper case, so input in any style works: "XMLHttpRequest" is read as XML, Http, Request.
- Apostrophes are removed and all other punctuation is treated as a word break. Acronyms are not kept in capitals: "URL" becomes "Url" or "url".

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Convert each line on its own | On: every line is a separate name. Off: the whole text is treated as one name, so line breaks become word breaks. On or off | On |

### Sentence case

Search name: `sentence-case` · runs on the device · updates as you type

Lower-cases the text, then capitalises the first letter of each line and of each sentence (after a full stop, question mark or exclamation mark). Use it to fix text typed in capitals.

Example:

```
in:  the quick brown fox. it was a dark night! NASA launched at dawn
out: The quick brown fox. It was a dark night! Nasa launched at dawn
```

- Everything else is lower-cased, so names and acronyms lose their capitals ("NASA" becomes "nasa", or "Nasa" at the start of a sentence). The English word "I" on its own is kept capital.
- A line that is a single identifier such as get_user_by_id is split into words first: "Get user by id".

Input:

- Text: text. Type, paste, drop a file or open one.

### Title Case

Search name: `title-case` · runs on the device · updates as you type

Capitalises the first letter of each word, as in a headline. Short joining words such as "of" and "the" can stay lower case.

Example:

```
in:  the quick brown fox jumps over the lazy dog
out: The Quick Brown Fox Jumps Over the Lazy Dog
```

- Words written in capitals (NASA) or mixed case (iPhone) are kept as written, unless the whole line is in capitals, in which case every word is re-cased.
- A small word is still capitalised when it is first or last on the line, or follows a colon or the end of a sentence.
- The small-word list is English: a, an, and, as, at, but, by, en, for, if, in, nor, of, on, or, per, the, to, v, vs, via.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Keep small words lowercase | a, an, the, and, or, of, in, on, to and similar, except at the start or end. On or off | On |

### lowercase

Search name: `lowercase` · runs on the device · updates as you type

Changes every letter to lower case. Digits, punctuation and line breaks are left as they are.

Example:

```
in:  Hello World, NASA
out: hello world, nasa
```

Input:

- Text: text. Type, paste, drop a file or open one.

### UPPERCASE

Search name: `uppercase` · runs on the device · updates as you type

Changes every letter to upper case. Digits, punctuation and line breaks are left as they are.

Example:

```
in:  Hello World, nasa
out: HELLO WORLD, NASA
```

- Some letters grow when upper-cased: the German "ß" becomes "SS".

Input:

- Text: text. Type, paste, drop a file or open one.

### URL slug

Search name: `slug-generator` · runs on the device · updates as you type

Turns a title into a slug: the short, readable part of a web address, such as "my-first-post". Accents are removed, punctuation is dropped and the words are joined with a separator.

Example:

```
in:  10 Tips & Tricks for Café Owners — 2025 Edition!
out: 10-tips-and-tricks-for-cafe-owners-2025-edition
```

- Letters from non-Latin scripts (Cyrillic, Chinese, Arabic and so on) are kept, not transliterated. Emoji and symbols are dropped.
- A few letters with no accent-free form are spelled out: ß becomes ss, æ becomes ae, ø becomes o.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Separator | One of: Hyphen  my-post, Underscore  my_post, Dot  my.post | Hyphen  my-post |
| Lowercase | On or off | On |
| Write & as "and" | On or off | On |
| Maximum length | 0 means no limit. Long slugs are cut at a word boundary. Number, from 0 to 500 (chars) | 0 chars |
| Convert each line on its own | On: every line is a separate name. Off: the whole text is treated as one name, so line breaks become word breaks. On or off | On |

## Cheatsheets

Short, current cheat sheets for 46 languages, tools and formats: Git, Docker, kubectl, SQL, Python, regex, curl, openssl and more. Search every sheet at once, copy any example, and run the safe ones (JavaScript, TypeScript, Python, SQL, regex, jq, JSON, YAML, cron, HTML, CSS, Markdown) right in the browser.

A cheat sheet is a page of the commands and syntax you look up most often. Pick a technology on the left, or search all sheets at once for a task such as "undo commit", "port forward" or "group by".

1. Choose a sheet from the list on the left, grouped into Languages, Web, Tools, Data, Cloud, Networking and Formats. Jump to a section with the buttons at the top.
2. Or type in the search box: every word must appear in an example, its title, its note or its section. Results come from all sheets.
3. Copy an example with the copy button beside it.
4. Where an example has a Run, Test, Preview or Next runs button, open it to edit the example and see its result.

- JavaScript runs in a sandboxed worker; TypeScript is compiled first. Python and the SQL examples (in SQLite) run in the browser with Pyodide, which is downloaded the first time.
- The SQL and pandas sheets use a small sample data set, shown under "Sample data the examples use". Postgres and MySQL specific syntax is copy only.
- Regex examples open a live tester, jq examples run on the sample JSON, cron examples list the next runs in your time zone, and HTML and CSS examples render in a sandboxed preview.
- Go, Rust and Java programs run on the Devvy engine with the compiler installed on your computer.
- Shell, Git, Docker, kubectl, cloud CLI and network commands are never run: copy them and run them yourself. Read commands that delete or overwrite before you run them.
- Each sheet is loaded only when you open it, and the last sheet you viewed is reopened next time.

Also found by searching for: Developer Reference (`dev-reference`), HTTP status codes (`http-status`), HTTP headers (`http-headers-reference`), MIME types (`mime-lookup`), Git commands (`git-commands`), JavaScript cheat sheet (`javascript-cheatsheet`), TypeScript cheat sheet (`typescript-cheatsheet`), Python cheat sheet (`python-cheatsheet`), Go cheat sheet (`go-cheatsheet`), Rust cheat sheet (`rust-cheatsheet`), Java cheat sheet (`java-cheatsheet`), C# cheat sheet (`csharp-cheatsheet`), Bash cheat sheet (`bash-cheatsheet`), SQL cheat sheet (`sql-cheatsheet`), Regex cheat sheet (`regex-cheatsheet`), HTML cheat sheet (`html-cheatsheet`), CSS, Flexbox and Grid cheat sheet (`css-cheatsheet`), HTTP status codes and headers cheat sheet (`http-cheatsheet`), REST APIs cheat sheet (`rest-cheatsheet`), GraphQL cheat sheet (`graphql-cheatsheet`), JSON and YAML cheat sheet (`json-yaml-cheatsheet`), MIME types cheat sheet (`mime-cheatsheet`), Git cheat sheet (`git-cheatsheet`), Docker cheat sheet (`docker-cheatsheet`), Kubernetes (kubectl) cheat sheet (`kubernetes-cheatsheet`), Helm cheat sheet (`helm-cheatsheet`), Terraform cheat sheet (`terraform-cheatsheet`), Linux and shell cheat sheet (`linux-cheatsheet`), SSH cheat sheet (`ssh-cheatsheet`), Vim cheat sheet (`vim-cheatsheet`), tmux cheat sheet (`tmux-cheatsheet`), npm and pnpm cheat sheet (`npm-cheatsheet`), pip and uv cheat sheet (`pip-cheatsheet`), Make cheat sheet (`make-cheatsheet`), PostgreSQL and MySQL cheat sheet (`postgres-cheatsheet`), MongoDB cheat sheet (`mongodb-cheatsheet`), Redis cheat sheet (`redis-cheatsheet`), jq cheat sheet (`jq-cheatsheet`), Pandas cheat sheet (`pandas-cheatsheet`), AWS CLI cheat sheet (`aws-cheatsheet`), Google Cloud (gcloud) cheat sheet (`gcloud-cheatsheet`), Azure CLI (az) cheat sheet (`azure-cheatsheet`), tcpdump and Wireshark filters cheat sheet (`tcpdump-cheatsheet`), ip, ss and netstat cheat sheet (`ip-ss-cheatsheet`), curl cheat sheet (`curl-cheatsheet`), OpenSSL cheat sheet (`openssl-cheatsheet`), dig and DNS cheat sheet (`dig-cheatsheet`), nmap basics cheat sheet (`nmap-cheatsheet`), iperf3 cheat sheet (`iperf-cheatsheet`), Markdown cheat sheet (`markdown-cheatsheet`), Cron cheat sheet (`cron-cheatsheet`), Semantic versioning cheat sheet (`semver-cheatsheet`).

## Colour Tools

Convert colours between hex, RGB, HSL, OKLCH, OKLAB, LAB, LCH and Display P3 with gamut warnings, build shades with Tailwind, SCSS and Figma token exports, and check WCAG 2 and APCA contrast.

### Convert and shades

Search name: `color-tools` · runs on the device · updates as you type

Takes one colour and shows it in every common notation (hex, RGB, HSL, OKLCH and more), then builds a scale of eleven lighter and darker shades and a set of matching colours from it. Use it to translate a colour between design tools and code, or to start a palette from a brand colour.

1. Pick a colour, or type any CSS colour such as #3b82f6, rgb(59 130 246), hsl(217 91% 60%) or teal.
2. Copy the notation you need from the Formats tab.
3. Open Shades for the scale from 50 (lightest) to 950 (darkest), and the tabs after it for the same scale as CSS variables and design-tool exports.
4. Open Harmonies for colours that go with it: complementary, analogous, triadic and others.

- The typed colour, when filled in, is used instead of the picker.
- Shades and harmonies are worked out in OKLCH, a colour model where equal steps look equally different to the eye. The scale is similar in spirit to Tailwind's 50 to 950 steps but is not a copy of any Tailwind palette, and your input colour may not appear in it exactly.
- Gamut says whether ordinary (sRGB) screens can show the colour. If it is outside, the hex and RGB values are the nearest colour that can be shown.
- CMYK is a simple calculation without a print profile. Do not use it for print work that needs exact colour.

| Option | What it does | Default |
|---|---|---|
| Colour | Colour | #3b82f6 |
| Or any CSS colour | When filled in, this is used instead of the picker. Text. Accepts {{variables}}. |  |
| Name for CSS variables | Used in the exports, for example --brand-500. Text. Accepts {{variables}}. | brand |

### Contrast checker

Search name: `contrast-checker` · runs on the device · updates as you type

Measures how readable text of one colour is on a background of another, and says whether the pair meets the WCAG accessibility guidelines. Use it before choosing text, button and link colours.

1. Choose the text colour and the background colour, or type any CSS colour for either.
2. Read the ratio and the pass or fail for each WCAG level. Preview shows real text in the two colours.
3. If it fails, the result suggests the nearest lighter or darker text colour that passes.

Example:

```
in:  Text #6b7280 on background #ffffff
out: Contrast ratio 4.83:1
Passes AA
```

- WCAG 2 ratios run from 1:1 (no contrast) to 21:1 (black on white). AA needs 4.5:1 for normal text and 3:1 for large text; AAA needs 7:1 and 4.5:1.
- APCA is a newer method proposed for WCAG 3 that models perception more closely. It is shown for guidance and does not count for WCAG 2 conformance. A negative Lc value means light text on a dark background.
- A partly transparent text colour is blended over the background first. Transparency in the background colour is ignored.
- The suggested fix changes lightness only and keeps the hue.
- A ratio does not cover font weight, very thin fonts or text over images. Check those by eye.

| Option | What it does | Default |
|---|---|---|
| Text colour | Colour | #6b7280 |
| Background colour | Colour | #ffffff |
| Or any CSS text colour | Used instead of the picker when filled in. A translucent colour is blended over the background. Text. Accepts {{variables}}. |  |
| Or any CSS background | Text. Accepts {{variables}}. |  |
| Swap the two colours | On or off | Off |

## Cron Helper

Build, explain and test cron schedules: Unix, seconds-first, Quartz and AWS EventBridge syntax, with next run times in any time zone.

Cron is the standard way to tell a server "run this job every day at 9" using a short code of five or six fields, such as 0 9 * * *. This screen builds a cron expression for you, explains any expression in plain words, and lists exactly when it will next run.

1. To understand an existing schedule, paste the expression into the box. The Result panel says when it runs and lists the next run times.
2. To build one, click a common schedule or use the Builder: for each field (minute, hour, day of month, month, day of week) choose Every, Every N, Specific values or a Range.
3. Choose the Syntax your system uses: Unix (crontab, GitHub Actions, Kubernetes), seconds-first (Spring, node-cron), Quartz or AWS EventBridge. Switching converts the expression where possible.
4. Set the time zone the job will run in, then check the Next runs table. Download it as CSV if needed.
5. Copy the expression, or a ready snippet from "Use it in".

- The dialects differ in ways that break schedules. Unix has five fields and counts Sunday as 0. Quartz and AWS add fields, count Sunday as 1, and need a ? in one of the two day fields. The "Syntax reference" at the bottom lists every symbol.
- In Unix cron, if both day of month and day of week are set, the job runs when either one matches, not both.
- Next runs are worked out for the time zone you choose. Your scheduler may use another: GitHub Actions and EventBridge rules always run in UTC, and a crontab uses the server's own zone.
- When clocks change for daylight saving, a job in the skipped hour runs straight after the change, and a job in the repeated hour runs once.
- Shortcuts such as @daily are understood but have no fields to edit. Use "Expand it" to turn one into a normal expression.
- Nothing is scheduled or run here. The expression, syntax and time zone are remembered in this browser.

Also found by searching for: Cron expression builder (`cron-helper`).

## CSS Units and Layout

Convert px, rem and viewport units, build fluid clamp() values, snap to a grid and use the golden ratio.

### px, rem and em

Search name: `px-to-rem` · runs on the device · updates as you type

Converts a CSS length between pixels and the other units: rem (relative to the page's root font size), em and % (relative to the parent's font size), and print units such as pt, in, cm and mm.

Example:

```
in:  24 px, root font size 16
out: 1.5rem
```

- rem depends on the root font size, which is 16px in browsers unless the site or the reader changes it. Set Root font size to match your project.
- em and % depend on the font size of the parent element, so the same em value can mean different pixel sizes in different places.
- CSS fixes 1in at 96px and 1pt at 1/72in. These are not physical sizes on a screen.
- The Table tab converts a list of pixel values at once. Its Tailwind column gives the spacing-scale number (px divided by 4) where one exists.

| Option | What it does | Default |
|---|---|---|
| Value | Number | 24 |
| Unit | One of: px, rem, em, %, pt, pc, in, cm, mm | px |
| Root font size | The font size of the html element, which 1rem equals. Browsers use 16px unless the site changes it. Number, from 1 (px) | 16 px |
| Parent font size (for em and %) | Number, from 1 (px) | 16 px |
| Also convert these px values | Separated by spaces or commas. Text. Accepts {{variables}}. | 4 8 12 14 16 18 20 24 32 40 48 64 |

### Fluid clamp()

Search name: `clamp-generator` · runs on the device · updates as you type

Builds a CSS clamp() value that makes a font size or spacing grow smoothly with the width of the screen, between a smallest and a largest size, without media queries.

1. Enter the size you want on small screens and the size on large screens.
2. Enter the two viewport widths where growth should start and stop.
3. Copy the declaration. The "Sizes by width" tab shows the resulting size at common screen widths.

Example:

```
in:  16px at 360px wide, up to 32px at 1280px wide
out: clamp(1rem, 0.6087rem + 1.7391vw, 2rem)
```

- Below the first width the size stays at the smallest value; above the second it stays at the largest.
- Choose rem for text so the size still follows the reader's browser font-size setting.
- The Root font size must match your site's, or the rem values will be off.

| Option | What it does | Default |
|---|---|---|
| Smallest size | Number (px) | 16 px |
| Largest size | Number (px) | 32 px |
| At viewport width | Number, from 1 (px) | 360 px |
| Up to viewport width | Number, from 1 (px) | 1280 px |
| Root font size | The font size of the html element, which 1rem equals. Browsers use 16px unless the site changes it. Number, from 1 (px) | 16 px |
| Output unit | One of: rem, px | rem |
| CSS property | The property to write in the declaration, such as font-size, padding or gap. Text. Accepts {{variables}}. | font-size |

### Viewport units

Search name: `viewport-calculator` · runs on the device · updates as you type

Converts viewport units to pixels and back. 1vw is 1% of the browser window's width and 1vh is 1% of its height; vmin and vmax use the smaller and larger of the two.

Example:

```
in:  50 vw, viewport 1440 x 900
out: 720px
```

- The answer depends on the viewport size you enter. The "On other screens" tab shows the same value on common phone, tablet and desktop sizes.
- On phones the visible height changes as the address bar shows and hides, so vh can be taller than what is visible. CSS has dvh, svh and lvh for that; they are not calculated here.

| Option | What it does | Default |
|---|---|---|
| Value | Number | 50 |
| Unit | One of: vw, vh, vmin, vmax, px | vw |
| Viewport width | Number, from 1 (px) | 1440 px |
| Viewport height | Number, from 1 (px) | 900 px |
| Root font size | The font size of the html element, which 1rem equals. Browsers use 16px unless the site changes it. Number, from 1 (px) | 16 px |

### Grid

Search name: `grid-calculator` · runs on the device · updates as you type

Two layout helpers in one: rounds a list of sizes to a spacing grid (for example multiples of 8px), and works out the width of each column in a column grid with gutters and margins.

1. Enter the sizes to snap and the grid step. "Snapped sizes" shows each one rounded, and Scale lists multiples of the step.
2. Enter the container width, number of columns, gutter and side margin. Columns shows the width of a span of 1, 2, 3 and more columns.
3. Copy the CSS tab for a ready grid container and spacing variables.

Example:

```
in:  Size 13, grid step 8, round to nearest
out: 16px (2 steps, +3px)
```

- Column widths are for the full container width. On narrower screens a CSS grid shrinks the columns in proportion.
- The span percentages are of the area inside the side margins.

| Option | What it does | Default |
|---|---|---|
| Sizes to snap | px values separated by spaces or commas. Text. Accepts {{variables}}. | 5 13 18 22 37 50 99 |
| Grid step | Number, from 0.5 (px) | 8 px |
| Round | One of: Nearest, Up, Down | Nearest |
| Root font size | The font size of the html element, which 1rem equals. Browsers use 16px unless the site changes it. Number, from 1 (px) | 16 px |
| Container width | Number, from 1 (px) | 1200 px |
| Columns | Number, from 1 to 48 | 12 |
| Gutter | The gap between two columns. Number, from 0 (px) | 24 px |
| Side margin | Number, from 0 (px) | 24 px |

### Golden ratio

Search name: `golden-ratio` · runs on the device · updates as you type

The golden ratio (about 1.618) is a proportion often used in design to divide space and to step between font sizes. This splits a length into two parts in that ratio and builds a nine-step type scale from a base font size.

Example:

```
in:  Length 960px
out: Larger part 593.31px
Smaller part 366.69px
```

- "Scale ratio" changes only the type scale. The split always uses 1.618.
- The golden ratio makes font sizes grow quickly. For interface text the smaller ratios (1.2 to 1.333) usually give more usable steps.
- rem values in the type scale assume a 16px root font size.

| Option | What it does | Default |
|---|---|---|
| Length to split | Number, from 0 (px) | 960 px |
| Base font size | Number, from 1 (px) | 16 px |
| Scale ratio | One of: Golden ratio (1.618), Square root of it (1.272), Perfect fifth (1.5), Perfect fourth (1.333), Major third (1.25), Minor third (1.2) | Golden ratio (1.618) |
| Round sizes to whole px | On or off | Off |

## Diff

Compare two texts side by side or inline with syntax colours and word or character highlighting, detect moved blocks, and merge three versions with conflict resolution. Ignore case, whitespace or blank lines, copy single changes across to merge, export a unified patch, and see added, changed and removed lines in a summary. The JSON-aware option ignores key order and formatting. Large texts are compared in the background.

Shows exactly what differs between two versions of a text: which lines were added, removed or changed, with the changed words highlighted. Use it to compare two drafts, two config files, two API responses or two versions of code.

1. Put the first version in Original and the second in Changed: type, paste, drop a file or open one.
2. Read the Differences panel below. Red is only in the original, green only in the changed text. Choose Side by side, Inline (one column) or Summary (three lists: removed, changed, added).
3. Use the up and down arrows in the toolbar to step from one change to the next.
4. To merge, use the two small arrows on a change: the right arrow copies the original block into the changed text, the left arrow copies the changed block into the original.
5. Copy or download the result as a unified patch, the format used by git and the patch command.
6. To merge two edits of the same text, choose "3-way merge". Put the common starting version in Base, your edit in Mine and the other edit in Theirs. Changes made on one side only are merged for you; for each conflict choose Accept mine, Accept theirs, both in either order, or Keep base. Copy or download the Result.

- "Markdown diff" opens with Markdown colours and its own pair of texts; "JSON diff" does the same for JSON. Texts kept by the former separate Text Diff screen open here the first time.
- To compare JSON (the "JSON diff" tool), turn on JSON-aware. Both sides are parsed, their keys sorted and the text re-indented before comparing, so key order and formatting are not reported as changes. Both sides must be valid JSON. Array order still counts.
- With JSON-aware on, merging a change replaces both sides with the sorted, re-indented JSON.
- Whitespace, Ignore case and Ignore blank lines decide what counts as a difference. "No differences with these options" means the texts differ only in ways you chose to ignore.
- Language sets the syntax colours of the two editors, of the comparison rows (side by side and inline) and of the merge result. It does not change what counts as a difference. Colours in the comparison are left out for a side longer than 400,000 characters and on lines that contain tab characters.
- The comparison is by line. With "Moved lines" off, a block moved to another place shows as removed in one place and added in another. With it on, such a block is shown in blue on both sides, and hovering a line says where it went or came from. A block counts as moved when at least two lines with some content, or one long line, were removed and added unchanged; short single lines such as a closing bracket are not paired. The count of moved blocks appears in the toolbar. The patch export is unaffected: a patch has no notion of a move.
- 3-way merge works by lines, like git: a region that only one side changed, or that both changed identically, is merged automatically, and the header says how many of each. A region both sides changed differently is a conflict. Until you choose, the result holds it between conflict markers (<<<<<<< mine, ||||||| base, =======, >>>>>>> theirs), the same form git writes with its diff3 style, so the text can be finished in any editor. Editing any of the three inputs clears the choices. The Whitespace, Ignore case and JSON-aware options do not apply to the merge.
- Large texts are compared in the background and stopped after 30 seconds if the two sides have very little in common. Compare smaller sections in that case.
- The Summary lists show at most the first 2,000 lines of each kind.
- Both texts and your settings are remembered in this browser for next time, unless together they are longer than about 400,000 characters. Use Clear to remove them.

Also found by searching for: Diff checker (`diff-checker`), JSON diff (`json-diff`), Text Diff (`text-compare`), Text diff (`text-diff`), Markdown diff (`markdown-diff`), Three-way merge (`three-way-merge`).

## Encode & Decode

Base64, Base32, hex, URL and HTML encoding, ROT13, Morse code and image data URIs.

### Base64 encode

Search name: `base64` · runs on the device · updates as you type

Base64 writes any data using only letters, digits, "+" and "/", so it can travel through places that only accept plain text, such as JSON, email or a URL. This encodes text, or any file, as Base64.

1. Type or paste text, or add a file. If a file is added, the text is ignored.
2. Turn on "URL-safe alphabet" if the result will go in a URL or a file name.
3. Copy the result.

Example:

```
in:  Hello
out: SGVsbG8=
```

- Base64 is not encryption. Anyone can decode it.
- The result is about a third larger than the input.
- Text is encoded as UTF-8 before it is converted.
- A data: URI is never wrapped, whatever "Wrap lines at" says.

Input:

- Text: text. Type, paste, drop a file or open one.
- Or a file: one file. Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| URL-safe alphabet (- and _) | Uses - and _ in place of + and /, which have a meaning in URLs and file names. JWTs use this form. On or off | Off |
| Keep = padding | The = signs at the end fill the last group. Turn off where = is not allowed; decoders can work without it. On or off | On |
| Wrap lines at | One of: No wrapping, 64 characters (PEM), 76 characters (MIME) | No wrapping |
| Output a data: URI | Adds the data:type;base64, prefix so the result can be used directly as a link or image source. On or off | Off |

### Base64 decode

Search name: `base64-decode` · runs on the device · updates as you type

Turns Base64 back into the original text or file. Use it to read a Base64 value from a config file, an email source or an API response.

Example:

```
in:  SGVsbG8=
out: Hello
```

- Standard and URL-safe Base64 are both read. Missing "=" padding, line breaks and a leading "data:...;base64," are all accepted.
- If the decoded bytes are not readable text (an image or a PDF, for example) you get a file to download. Its type is guessed from the first bytes; unknown types are saved as .bin.
- To decode the parts of a JWT, use the JWT tool: it also reads the claims.

Input:

- Base64: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Result | How to show the decoded bytes. Latin-1 shows every byte as one character, which never fails but garbles UTF-8 text. One of: Text, or a file if it is binary, Text (UTF-8), Text (Latin-1), File | Text, or a file if it is binary |

### Base32

Search name: `base32-encoder` · runs on the device · updates as you type

Base32 writes data using only the letters A to Z and the digits 2 to 7, so it survives being typed by hand or read aloud. It is the usual format for two-factor (TOTP) secrets. This converts text to Base32 and back.

Example:

```
in:  Hello
out: JBSWY3DP
```

- Encoding takes text only, as UTF-8. There is no file input.
- Decoding ignores spaces, line breaks, missing "=" padding and letter case.
- The result is about 60% larger than the input.

Input:

- Text or Base32: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Direction | One of: Encode, Decode | Encode |
| Alphabet | Use Standard unless the other system asks for base32hex. One of: Standard (A-Z, 2-7), Extended hex (0-9, A-V) | Standard (A-Z, 2-7) |
| Keep = padding | On or off | On |
| Result | How to show the decoded bytes. Latin-1 shows every byte as one character, which never fails but garbles UTF-8 text. One of: Text, or a file if it is binary, Text (UTF-8), Text (Latin-1), File | Text, or a file if it is binary |

### Hex encode

Search name: `hex-encoder` · runs on the device · updates as you type

Shows each byte of the text as two hexadecimal digits (base 16, using 0 to 9 and a to f). Use it to see exactly which bytes a piece of text is made of, or to build a byte literal for code.

Example:

```
in:  Hello
out: 48 65 6c 6c 6f
```

- Text is encoded as UTF-8, so a character outside ASCII gives more than one byte: "é" is c3 a9.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Format | One of: 48656c6c6f, 48 65 6c 6c 6f, 48:65:6c:6c:6f, 0x48, 0x65, 0x6c, \x48\x65\x6c, %48%65%6c | 48 65 6c 6c 6f |
| Uppercase digits | On or off | Off |

### Hex decode

Search name: `hex-decoder` · runs on the device · updates as you type

Turns hexadecimal bytes back into text or a file.

Example:

```
in:  48 65 6c 6c 6f
out: Hello
```

- Spaces, commas, colons, semicolons, hyphens, underscores and the prefixes 0x, \x and % are ignored, so most layouts paste in as they are.
- There must be an even number of digits: two per byte.
- If the bytes are not readable text you get a file to download.

Input:

- Hex: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Result | How to show the decoded bytes. Latin-1 shows every byte as one character, which never fails but garbles UTF-8 text. One of: Text, or a file if it is binary, Text (UTF-8), Text (Latin-1), File | Text, or a file if it is binary |

### URL encode

Search name: `url-encoder` · runs on the device · updates as you type

Replaces characters that have a special meaning in a web address (spaces, &, ?, / and others) with % codes, so a value can be placed in a URL without breaking it. This is also called percent-encoding.

Example:

```
in:  Ada Lovelace & co
out: Ada%20Lovelace%20%26%20co
```

With "A value".

- Choose "A value" for one query parameter or path segment. Choose "A whole URL" when the input is a complete address whose : / ? & = must keep working.
- Non-ASCII characters are encoded as their UTF-8 bytes: "ö" becomes %C3%B6.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Encode | One of: A value (everything reserved), A whole URL (keeps : / ? & =), Form data (spaces become +), Every character | A value (everything reserved) |
| Each line separately | On: each line is encoded on its own and the line breaks are kept. Off: line breaks are encoded too. On or off | Off |

### URL decode

Search name: `url-decoder` · runs on the device · updates as you type

Turns % codes in a URL back into the characters they stand for, so an encoded address or query string is readable.

Example:

```
in:  Ada%20Lovelace%20%26%20co
out: Ada Lovelace & co
```

- A % code that is not valid UTF-8 is left as it is instead of causing an error.
- "Decode until nothing changes" stops after 8 extra passes.
- To split a URL into its parts, use URL Tools.

Input:

- Encoded text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Treat + as a space | Turn on for form data and query strings. On or off | Off |
| Decode until nothing changes | For text that was encoded more than once, such as %2520. On or off | Off |

### HTML entities encode

Search name: `html-entities` · runs on the device · updates as you type

Replaces characters that HTML treats as markup (& < > " ') with entities such as &lt;, so text can be shown on a web page as written instead of being read as tags.

Example:

```
in:  <a href="x">Tom & Jerry</a>
out: &lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&lt;/a&gt;
```

- Names come from the HTML 4 list (&copy;, &eacute;, &euro; and about 250 more). A character with no name there is written as a number.
- "Every character" leaves spaces and line breaks alone.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Escape | One of: Only & < > " ', Those and all non-ASCII characters, Every character | Only & < > " ' |
| Entity style | One of: Named where possible (&copy;), Decimal (&#169;), Hex (&#xA9;) | Named where possible (&copy;) |

### HTML entities decode

Search name: `html-decode` · runs on the device · updates as you type

Turns HTML entities such as &amp;, &eacute; and &#169; back into the characters they stand for.

Example:

```
in:  &lt;p&gt;Caf&eacute; &amp; &#169;&lt;/p&gt;
out: <p>Café & ©</p>
```

- Every named entity the browser knows is decoded, with or without the closing semicolon where HTML allows that.
- HTML tags are not removed. To strip tags, use HTML to text.

Input:

- HTML: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Decode until nothing changes | For text that was escaped more than once, such as &amp;amp;lt;. On or off | Off |

### ROT13 and Caesar

Search name: `rot13` · runs on the device · updates as you type

Simple letter-shifting ciphers. ROT13 moves each letter 13 places along the alphabet and is used to hide spoilers and puzzle answers. Caesar does the same with a shift you choose.

1. Paste the text and choose a cipher.
2. To decode ROT13, ROT5, ROT18 or ROT47, run the encoded text through the same cipher again.
3. To decode a Caesar shift, use the opposite shift: -3 undoes 3.

Example:

```
in:  Hello, World!
out: Uryyb, Jbeyq!
```

ROT13.

- These give no security at all. Do not use them to protect anything.
- Only the unaccented letters A to Z and the digits are moved. Accented letters and other scripts pass through unchanged.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Cipher | One of: ROT13 (letters), ROT5 (digits), ROT18 (letters and digits), ROT47 (all printable ASCII), Caesar with a custom shift | ROT13 (letters) |
| Shift | Slider from -25 to 25 | 3 |

### Morse code

Search name: `morse-code` · runs on the device · updates as you type

Converts text to Morse code (dots and dashes) and Morse code back to text.

Example:

```
in:  SOS
out: ... --- ...
```

- With "Detect automatically", input made only of dots, dashes, spaces and slashes is decoded; anything else is encoded.
- When encoding, accents are removed and characters with no Morse code are left out without a warning.
- When decoding, separate letters with a space and words with " / ", "|" or three spaces. The result is in capitals. A code that is not recognised shows as �.

Input:

- Text or Morse: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Direction | One of: Detect automatically, Text to Morse, Morse to text | Detect automatically |
| Symbols | One of: . and -, · and − | . and - |

### Image to Base64

Search name: `image-to-base64` · runs on the device · updates as you type

Turns an image file into a data URI: the whole image written as text that can be pasted straight into HTML or CSS, so the page needs no separate image file. Best for small icons and logos.

1. Add an image.
2. Copy from the tab you need: the full data URI, the Base64 only, a CSS background rule or an <img> tag.

- Images above 12 MB are refused.
- The data URI is about a third larger than the file, and the browser cannot cache it separately from the page. Link to large images instead.
- The image is not resized or recompressed.

Input:

- Image: one file (image/*). Drop, browse or paste.

## Git Helpers

Branch names, Conventional Commit messages, .gitignore files and GitHub address parsing.

### Branch name

Search name: `git-branch-name` · runs on the device · updates as you type

Turns a task title into a tidy Git branch name: lower case, no spaces or special characters, with an optional type prefix and ticket number. Also gives the commands to create and push the branch.

Example:

```
in:  Title "Add OAuth login for Google & GitHub accounts", type feature, ticket PROJ-142
out: feature/PROJ-142-add-oauth-login-for-google-github-accounts
```

- Accents are removed (é becomes e) and every other character that is not a letter or digit becomes the separator. Text in non-Latin scripts is dropped, so give such titles an English summary.
- The ticket ID keeps its capitals. The title is lower-cased unless "Keep capital letters" is on.
- A name over the maximum length is cut at a word boundary where possible. The prefix counts towards the length.
- The commands are for you to copy. Nothing is run and no repository is touched.

| Option | What it does | Default |
|---|---|---|
| Task or ticket title | Text. Accepts {{variables}}. | Add OAuth login for Google & GitHub accounts |
| Type | One of: feature/, feat/, fix/, bugfix/, hotfix/, chore/, docs/, refactor/, test/, release/, No prefix | feature/ |
| Ticket ID | Text. Accepts {{variables}}. | PROJ-142 |
| User prefix | Put in front of everything, for teams that name branches ada/feature/... Text. Accepts {{variables}}. |  |
| Word separator | One of: Hyphen, Underscore | Hyphen |
| Maximum length | Number, from 10 to 200 (chars) | 60 chars |
| Keep capital letters | On or off | Off |

### Commit message

Search name: `conventional-commit` · runs on the device · updates as you type

Writes a commit message in the Conventional Commits format, type(scope): summary, which many projects require and which release tools read to work out the next version number and the changelog.

1. Choose the type of change and, if useful, a scope: the part of the project it touches.
2. Write a one-line summary and, optionally, a longer body.
3. Add issue numbers, co-authors, or mark a breaking change.
4. Copy the Message, or the ready git commit command from the Command tab.

Example:

```
in:  Type fix, scope api, summary "handle empty response", issues 142
out: fix(api): handle empty response

Refs: #142
```

- The first letter of the summary is lower-cased and a final full stop is removed, as the convention asks.
- Body lines are wrapped at 72 characters.
- A breaking change adds "!" after the type and a "BREAKING CHANGE:" footer. Release tools treat that as a major version.
- The Checks tab warns when the first line is longer than 72 characters and shows the usual version effect of the type.
- Nothing is committed. Paste the message or command into your own terminal.

| Option | What it does | Default |
|---|---|---|
| Type | One of: feat: a new feature, fix: a bug fix, docs: documentation only, style: formatting, no code change, refactor: neither fixes a bug nor adds a feature, perf: a performance improvement, test: adding or fixing tests, build: build system or dependencies, ci: CI configuration, chore: other maintenance, revert: reverts an earlier commit | feat: a new feature |
| Scope | The part of the project the change touches. Shown in brackets after the type. Text. Accepts {{variables}}. | auth |
| Summary | Imperative mood, no full stop: "add", not "added". Text. Accepts {{variables}}. | add OAuth login for Google accounts |
| Body | Text. Accepts {{variables}}. | Users can now sign in with a Google account. Existing password accounts are linked by email address. |
| Breaking change | Turn on when people who use the code must change something after this commit. On or off | Off |
| What breaks | Text. Accepts {{variables}}. |  |
| Issues | Numbers become "Refs: #142". Write Closes #150 to close one. Text. Accepts {{variables}}. | 142 |
| Co-authors (Name <email> per line) | Text. Accepts {{variables}}. |  |

### .gitignore

Search name: `gitignore-generator` · runs on the device · updates as you type

Builds a .gitignore file, the list that tells Git which files not to track (dependencies, build output, editor settings, secrets), by combining ready-made rule sets for your languages, tools and operating system.

1. Type the template names separated by commas, for example "node, macos, vscode". The Templates option lists every name available.
2. Add any project-specific patterns under "Your own rules".
3. Download the result and save it as .gitignore in the root folder of the repository.

- The templates are built in and cover common cases. They are not the full github/gitignore collection, and nothing is downloaded.
- An unknown template name stops with an error that lists the valid names.
- A rule that appears in several templates is written once unless you choose to keep repeats.
- Adding a file to .gitignore does not remove it from Git if it was already committed. Run git rm --cached on it first.

| Option | What it does | Default |
|---|---|---|
| Templates (comma separated) | Available: node, react, nextjs, python, django, java, kotlin, go, rust, c, dotnet, ruby, rails, php, laravel, swift, flutter, terraform, docker, unity, macos, windows, linux, vscode, jetbrains, vim, secrets. Text. Accepts {{variables}}. | node, macos, vscode |
| Your own rules | Text. Accepts {{variables}}. |  |
| Keep rules repeated across templates | On or off | Off |

### GitHub address

Search name: `github-url-parser` · runs on the device · updates as you type

Reads any GitHub address (a file page, pull request, raw file, clone address or just owner/repo) and breaks it into owner, repository, branch, path and line numbers. It then gives you the other forms of the same address: HTTPS and SSH clone addresses, the raw file link, the API link and a ZIP download.

Example:

```
in:  https://github.com/facebook/react/blob/main/packages/react/index.js#L10-L24
out: Kind: File
Owner: facebook
Repository: react
Branch, tag or commit: main
Path: packages/react/index.js
Lines: 10-24
Raw file: https://raw.githubusercontent.com/facebook/react/main/packages/react/index.js
```

Some of the rows.

- The address is only read as text. GitHub is not contacted, so the tool cannot tell whether the repository, branch or file exists.
- If a branch name contains a slash (feature/login), only the part before the slash is taken as the branch and the rest is treated as the path. The address alone does not say where one ends.
- The generated links use the host from the address. For a GitHub Enterprise host such as github.example.com, the clone, raw, API and download links all point to that host (the API at /api/v3, or api.NAME.ghe.com for ghe.com addresses). Any host other than github.com is assumed to be GitHub Enterprise; the tool cannot check.

| Option | What it does | Default |
|---|---|---|
| GitHub address | Text. Accepts {{variables}}. | https://github.com/facebook/react/blob/main/packages/react/index.js#L10-L24 |

## HTML, CSS & JavaScript

Format HTML, CSS, JavaScript and TypeScript with Prettier. Minify with csso and terser, with sizes before and after.

### Format HTML

Search name: `html-formatter` · runs on the device · updates as you type

Re-indents HTML so the nesting of tags is easy to follow. The CSS inside <style> and the JavaScript inside <script> are formatted too. Use it on minified or hand-edited pages.

Example:

```
in:  <ul><li>One</li><li>Two</li></ul>
out: <ul>
  <li>One</li>
  <li>Two</li>
</ul>
```

- Prettier stops with an error on HTML it cannot parse, such as an unclosed tag. Set Formatter to js-beautify to re-indent broken or partial HTML.
- With js-beautify, only Print width, Tab width and Indent with tabs apply.
- Template languages (PHP, Jinja, Handlebars, ERB) are not understood and may be rearranged. Check the result.
- The formatter code is loaded the first time you use it, so the first run takes a moment longer.

Input:

- HTML: text (html). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Formatter | Prettier gives the standard layout but needs markup that parses. js-beautify only re-indents, so it also works on broken or partial code. One of: Prettier, js-beautify (tolerant) | Prettier |
| Syntax | One of: HTML, Vue single-file component | HTML |
| Print width | Lines are wrapped to fit this width where the syntax allows. Number, from 20 to 400 (chars) | 80 chars |
| Tab width | Number, from 1 to 8 (spaces) | 2 spaces |
| Indent with tabs | On or off | Off |
| Whitespace | Whitespace around inline elements can show on the page. "Never significant" gives the tidiest output but may add or remove visible gaps. One of: Significant for inline elements, Always significant, Never significant | Significant for inline elements |
| Closing > on the last attribute line | On or off | Off |
| One attribute per line | On or off | Off |

### Format CSS

Search name: `css-formatter` · runs on the device · updates as you type

Lays out a stylesheet with one declaration per line and consistent spacing. Also formats SCSS and Less, two languages that compile to CSS.

Example:

```
in:  a{color:red;margin:0}
out: a {
  color: red;
  margin: 0;
}
```

- Only the layout changes. Values, colours and the order of rules stay as written.
- Set Syntax to SCSS or Less for those files; as plain CSS some of their syntax will not parse.
- The indented Sass syntax (.sass files) is not supported.

Input:

- CSS: text (css). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Formatter | Prettier gives the standard layout but needs a stylesheet that parses. js-beautify only re-indents, so it also works on broken or partial code. One of: Prettier, js-beautify (tolerant) | Prettier |
| Syntax | One of: CSS, SCSS, Less | CSS |
| Print width | Lines are wrapped to fit this width where the syntax allows. Number, from 20 to 400 (chars) | 80 chars |
| Tab width | Number, from 1 to 8 (spaces) | 2 spaces |
| Indent with tabs | On or off | Off |
| Single quotes | On or off | Off |

### Format JavaScript

Search name: `javascript-formatter` · runs on the device · updates as you type

Rewrites JavaScript in a consistent, readable layout. Use it to tidy your own code or to read a minified file. JSX (the HTML-like syntax used by React) is accepted.

Example:

```
in:  const a={b:1,c:[1,2]};function f(x){return x*2}
out: const a = { b: 1, c: [1, 2] };
function f(x) {
  return x * 2;
}
```

- Formatting minified code restores the layout only. Shortened variable names stay short.
- Prettier needs code that parses. Set Formatter to js-beautify to re-indent a fragment or code with a syntax error.
- TypeScript will not parse here. Use Format TypeScript.

Input:

- JavaScript: text (javascript). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Formatter | Prettier gives the standard layout but needs code that parses. js-beautify only re-indents, so it also works on broken or partial code. One of: Prettier, js-beautify (tolerant) | Prettier |
| Print width | Lines are wrapped to fit this width where the syntax allows. Number, from 20 to 400 (chars) | 80 chars |
| Tab width | Number, from 1 to 8 (spaces) | 2 spaces |
| Indent with tabs | On or off | Off |
| Single quotes | On or off | Off |
| Semicolons | On or off | On |
| Trailing commas | Whether to put a comma after the last item of a list that is spread over several lines. One of: Wherever possible, Where ES5 allows, None | Wherever possible |
| Spaces inside { } | On or off | On |
| Parentheses around a single arrow parameter | On or off | On |
| Quote object keys | One of: Only where needed, All, if any needs it, As written | Only where needed |
| Single quotes in JSX | On or off | Off |

### Format TypeScript

Search name: `typescript-formatter` · runs on the device · updates as you type

Rewrites TypeScript in a consistent, readable layout. TSX (TypeScript with React markup) is accepted.

Example:

```
in:  type A={id:number;name?:string}
out: type A = { id: number; name?: string };
```

- The code is formatted, not compiled or type-checked. Type errors are not reported; only syntax errors stop it.
- There is no tolerant fallback here: the code must parse.

Input:

- TypeScript: text (typescript). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Print width | Lines are wrapped to fit this width where the syntax allows. Number, from 20 to 400 (chars) | 80 chars |
| Tab width | Number, from 1 to 8 (spaces) | 2 spaces |
| Indent with tabs | On or off | Off |
| Single quotes | On or off | Off |
| Semicolons | On or off | On |
| Trailing commas | Whether to put a comma after the last item of a list that is spread over several lines. One of: Wherever possible, Where ES5 allows, None | Wherever possible |
| Spaces inside { } | On or off | On |
| Parentheses around a single arrow parameter | On or off | On |
| Quote object keys | One of: Only where needed, All, if any needs it, As written | Only where needed |

### Minify HTML

Search name: `html-minifier` · runs on the device · updates as you type

Makes an HTML file smaller without changing how the page looks or works, by removing comments and whitespace the browser ignores and minifying the CSS and JavaScript inside it. Shows the size before and after, plain and gzipped.

1. Paste the HTML.
2. Leave Whitespace on Smart unless you know the page needs otherwise.
3. Check the Size tab, and the Notes tab if one appears: it lists any style or script block that could not be minified and was left as written.

- The contents of <pre> and <textarea>, and scripts of unknown types (templates, for example), are never changed.
- The HTML is not validated or repaired. Unclosed tags stay unclosed.
- Linked .css and .js files are not fetched. Minify those with the other tools on this screen.
- Test the page after using Aggressive whitespace or "Remove attribute quotes".

Input:

- HTML: text (html). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Whitespace | Smart is safe unless CSS turns a block element inline or sets white-space: pre. Aggressive can close the gap between inline elements such as links and buttons. One of: Conservative: collapse to one space, Smart: also remove around block tags, Aggressive: remove between all tags | Smart: also remove around block tags |
| Remove comments | Conditional comments and server-side includes are always kept. On or off | On |
| Minify inline CSS | Style blocks and style attributes, with csso. On or off | On |
| Minify inline JavaScript | Script blocks and on* handlers, with terser. JSON blocks are compacted. Top-level names are kept so other scripts can still use them. On or off | On |
| Shorten boolean attributes | disabled="disabled" becomes disabled. On or off | On |
| Remove default type attributes | type="text/javascript" on script and type="text/css" on style and stylesheet links. On or off | On |
| Remove attribute quotes where safe | class="card" becomes class=card. Valid HTML, but some older tools and XML parsers reject it. On or off | Off |

### Minify CSS

Search name: `css-minifier` · runs on the device · updates as you type

Makes a stylesheet as small as possible without changing what it does: removes whitespace and comments, shortens colours and numbers, and merges rules. Shows the size before and after, plain and gzipped.

Example:

```
in:  a { color: #ff0000; margin: 0px; }
out: a{color:red;margin:0}
```

- Plain CSS only. Compile SCSS or Less to CSS first.
- Merging can change the order of rules. If the page looks different afterwards, turn off "Merge and reorder rules".
- CSS that cannot be parsed is an error; some invalid declarations are dropped without one.

Input:

- CSS: text (css). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Merge and reorder rules | Combines rules with the same selector or the same declarations. Turn off to keep every rule where it was written. On or off | On |
| Keep /*! ... */ comments | These usually hold licence notices. On or off | On |

### Minify JavaScript

Search name: `javascript-minifier` · runs on the device · updates as you type

Makes a JavaScript file smaller for delivery to browsers: removes whitespace, comments and unreachable code, shortens expressions and renames local variables to single letters. Shows the size before and after, plain and gzipped.

Example:

```
in:  function add(first, second) {
  return first + second;
}
console.log(add(1, 2));
out: function add(d,n){return d+n}console.log(add(1,2));
```

The exact short names can differ.

- Plain JavaScript only. TypeScript and JSX must be compiled first.
- Minified code is hard to read but is not protected. Formatting it brings the structure back.
- With "Source type" on Detect, code containing import or export is treated as a module, where top-level names may be renamed.
- A source map is a second file that lets browser developer tools show the original code. It appears in its own tab; save it as output.min.js.map next to the minified file.

Input:

- JavaScript: text (javascript). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Compress | Removes dead code and rewrites expressions into shorter forms. On or off | On |
| Rename local variables | Shortens the names of variables and functions that cannot be seen outside their scope. Usually the largest saving. On or off | On |
| Rename and drop top-level names too | Only safe when no other script uses this file's global functions or variables. Modules are always treated this way. On or off | Off |
| Source type | One of: Detect, Classic script, ES module | Detect |
| Output syntax | The newest syntax terser may use to shorten code. Existing newer syntax is not converted down. One of: ES5, ES2015, ES2017, ES2020 and later | ES2020 and later |
| Keep licence comments | Comments starting with /*! or containing @license or @preserve. On or off | On |
| Remove console calls | On or off | Off |
| Remove debugger statements | On or off | On |
| Keep function and class names | For code that reads fn.name or prints stack traces. On or off | Off |
| Source map | Also produce a map from the minified code back to the original, for debugging. On or off | Off |

## HTML, CSS, JS, TypeScript and React Playground

Write HTML, CSS and JavaScript or TypeScript with a live sandboxed preview, an inspecting console, external scripts and stylesheets, three layouts, and sharing as a code, link or single HTML file. TypeScript, JSX and TSX are compiled on this device by the editor's own compiler, and React comes from the app itself, not a CDN.

A scratchpad for web code. Write HTML, CSS and JavaScript (or TypeScript) in three editors and see the page they make, live, beside them. Use it to try an idea, reproduce a bug or build a small demo without setting up a project.

1. Type in the HTML, CSS and JS editors. With "Run as I type" on, the Preview updates as you go; otherwise press Run.
2. Open the Console under the preview to see console.log output and errors, and to evaluate JavaScript in the page.
3. Switch the script editor between JS, TS, JSX and TSX. JSX and TSX are for React components: write tags such as <App /> in the script and render into an element of the HTML, for example <div id="root"></div>.
4. Add libraries or stylesheets by URL in the settings panel, for example a file from a CDN.
5. Share it: copy a share code or link, or download the result as a single HTML file.

- To use it as an HTML playground, CSS playground or JavaScript playground, write only in that editor. The other two can stay empty, and for JavaScript alone the Console shows the output.
- The preview runs in a sandbox. Your code cannot read this app's data, cookies or storage, and localStorage and cookies are not available inside it. Scripts, forms, pop-ups and alert() do work.
- TypeScript is compiled on this device. Syntax errors stop the run; type errors are underlined in the editor but do not stop it.
- JSX and TSX: the script is compiled by the same TypeScript compiler with JSX turned into React.createElement calls (the classic "react" mode). React 18 and ReactDOM are placed in the preview as the globals React and ReactDOM, taken from the copy of React that ships inside this app, so it works offline and nothing is fetched from a CDN. Start with ReactDOM.createRoot(document.getElementById("root")).render(<App />). Hooks are React.useState and so on, or const { useState } = React.
- With "Run script as an ES module" on you can also write import { useState } from "react" and import { createRoot } from "react-dom/client": those two names (and "react-dom") are mapped to the built-in copy. Any other package name is not available; import it from a full URL instead.
- The live preview uses React's development build, which prints warnings and readable errors to the Console. A downloaded or copied HTML file contains the minified production build (about 140 KB), so it runs on its own.
- The editor knows React, ReactDOM and JSX tags only loosely (as "any"): the full React type definitions are not bundled, so props and hooks are not type-checked in TSX. Only React itself is built in; other JSX libraries (Preact, Solid) and the newer automatic JSX runtime are not.
- Turn on "Run script as an ES module" to use import from a URL and top-level await.
- External scripts and stylesheets are loaded from the internet by the preview and need a connection. Only http and https URLs are used.
- A share code or link contains the whole playground (HTML, CSS, script, language and resource URLs) compressed into text; in a link it sits after #play= in the address, the part of a URL that browsers never send to a server. Nothing is uploaded, so it works only for someone who opens it in this app. A long playground makes a long link. To open one, paste the code or the whole link into Share, Open.
- A downloaded HTML file runs on its own in any browser and can be opened here again for editing.
- Your code is saved in this browser as you type and restored next time. The Console keeps the last 500 lines.
- Layouts: Columns, Rows or Tabs. Preview width can be set to phone or tablet size to check a responsive design.

Also found by searching for: HTML playground (`html-playground`), CSS playground (`css-playground`), JavaScript playground (`javascript-playground`), React (JSX and TSX) playground (`react-playground`).

## HTTP Request Code

Write a request as curl, fetch, axios or HTTPie, or convert a curl command to fetch, axios, Python, Go, Java, C#, PHP or HTTPie code.

### Convert curl

Search name: `curl-converter` · runs on the device · updates as you type

Turns a curl command into working code in other languages: JavaScript (fetch and axios), Python, Go, Java, C#, PHP and HTTPie. curl is the command-line tool for making web requests, and API documentation and browser developer tools ("Copy as cURL") give examples in it.

1. Paste the curl command. Line continuations with a backslash are fine.
2. Open the tab for your language and copy the code.
3. Check the Parsed tab to confirm the method, URL, headers and body were understood.

- Understood: method, URL, headers, data and JSON bodies (-d, --data-raw, --data-binary, --data-urlencode, --json), -G, form fields and file uploads (-F, -T), basic auth (-u), cookies (-b), user agent (-A), referer (-e), range (-r), redirects (-L), insecure (-k), --compressed, the time limit (--max-time) and the proxy (-x).
- Options with no equivalent, such as client certificates, retries and --connect-timeout, are left out of the code and listed in a Warnings tab, which opens first so they are not missed. Options that only change what curl prints or where it saves the response (-s, -v, -i, -o and similar) are left out without a warning, because they do not change the request.
- Values that curl would read from a file (-b cookies.txt, --data-urlencode name@file) cannot be read here and are listed in the Warnings tab.
- A command copied from a browser includes your cookies and tokens. Remove them before sharing the result.
- Shell variables such as $TOKEN are kept as plain text, not replaced.
- The request is only written as code. Nothing is sent. To send it and see the response, use the API Client.

Input:

- curl command: text (shell). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| JavaScript style | Two ways of writing the same asynchronous code. async/await is the modern form. One of: async/await, .then() | async/await |

### curl

Search name: `curl-generator` · runs on the device · updates as you type

Builds a curl command from a form. curl is the command-line tool for making web requests, available on almost every system, so a curl command is the usual way to share an API call.

1. Fill in the method, URL, headers, authorisation and body.
2. The code updates as you type. Copy or download it.
3. Paste it into a terminal to run it.

- The command is quoted for macOS and Linux shells (bash, zsh). In Windows Command Prompt the single quotes will not work; use PowerShell, Git Bash or WSL.
- "Skip certificate checks" turns off TLS verification. Use it only against your own test servers.
- Tokens and passwords you type appear in the generated code. Use a placeholder such as YOUR_TOKEN, or a {{variable}}, before sharing it.
- The request is only written as code. Nothing is sent. To send it and see the response, use the API Client.

| Option | What it does | Default |
|---|---|---|
| Method | One of: GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS | POST |
| URL | Text. Accepts {{variables}}. | https://api.example.com/v1/users |
| Query parameters (name=value per line) | Text. Accepts {{variables}}. |  |
| Headers (Name: value per line) | Text. Accepts {{variables}}. | Accept: application/json |
| Authorization | How the request proves who you are. The API's documentation says which one it expects. One of: None, Bearer token, Basic (user and password), API key header | Bearer token |
| Token | Write {{name}} to use a value from Variables. Text. Accepts {{variables}}. | YOUR_TOKEN |
| User | Text. Accepts {{variables}}. | user |
| Password | Text. Accepts {{variables}}. | password |
| Header name | Text. Accepts {{variables}}. | X-API-Key |
| Key | Text. Accepts {{variables}}. | YOUR_API_KEY |
| Body | The format of the data sent with the request. The matching Content-Type header is added unless you set one. Multipart form is the format used for file uploads. One of: None, JSON, Form (URL encoded), Multipart form, Plain text | JSON |
| Body content | For the form types write name=value per line. In multipart, a value starting with @ is a file path. Text. Accepts {{variables}}. | {   "name": "Ada Lovelace",   "email": "ada@example.com" } |
| Follow redirects (-L) | On or off | Off |
| Skip certificate checks (-k) | On or off | Off |
| Long option names | Writes --header and --request in place of -H and -X, which is easier to read in scripts. On or off | Off |
| Single line | On or off | Off |

### fetch

Search name: `fetch-generator` · runs on the device · updates as you type

Writes a request as JavaScript using fetch, the function for making web requests that is built into browsers and into Node.js 18 and later.

1. Fill in the method, URL, headers, authorisation and body.
2. The code updates as you type. Copy or download it.

- fetch does not treat 404 or 500 as an error. With "Include response handling" on, the code checks the status for you and reads the response as JSON. Change that line if the API returns something else.
- When run in a browser, the target server must allow your site through CORS, or the browser blocks the response.
- Tokens and passwords you type appear in the generated code. Use a placeholder such as YOUR_TOKEN, or a {{variable}}, before sharing it.
- The request is only written as code. Nothing is sent. To send it and see the response, use the API Client.

| Option | What it does | Default |
|---|---|---|
| Method | One of: GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS | POST |
| URL | Text. Accepts {{variables}}. | https://api.example.com/v1/users |
| Query parameters (name=value per line) | Text. Accepts {{variables}}. |  |
| Headers (Name: value per line) | Text. Accepts {{variables}}. | Accept: application/json |
| Authorization | How the request proves who you are. The API's documentation says which one it expects. One of: None, Bearer token, Basic (user and password), API key header | Bearer token |
| Token | Write {{name}} to use a value from Variables. Text. Accepts {{variables}}. | YOUR_TOKEN |
| User | Text. Accepts {{variables}}. | user |
| Password | Text. Accepts {{variables}}. | password |
| Header name | Text. Accepts {{variables}}. | X-API-Key |
| Key | Text. Accepts {{variables}}. | YOUR_API_KEY |
| Body | The format of the data sent with the request. The matching Content-Type header is added unless you set one. Multipart form is the format used for file uploads. One of: None, JSON, Form (URL encoded), Multipart form, Plain text | JSON |
| Body content | For the form types write name=value per line. In multipart, a value starting with @ is a file path. Text. Accepts {{variables}}. | {   "name": "Ada Lovelace",   "email": "ada@example.com" } |
| Style | Two ways of writing the same asynchronous code. async/await is the modern form. One of: async/await, .then() | async/await |
| Include response handling | On or off | On |

### axios

Search name: `axios-generator` · runs on the device · updates as you type

Writes a request as JavaScript using axios, a widely used request library for browsers and Node.js.

1. Fill in the method, URL, headers, authorisation and body.
2. The code updates as you type. Copy or download it.

- axios is a separate package. Install it in your project with npm install axios.
- Turn on "CommonJS require" for older Node.js projects that use require() in place of import.
- Tokens and passwords you type appear in the generated code. Use a placeholder such as YOUR_TOKEN, or a {{variable}}, before sharing it.
- The request is only written as code. Nothing is sent. To send it and see the response, use the API Client.

| Option | What it does | Default |
|---|---|---|
| Method | One of: GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS | POST |
| URL | Text. Accepts {{variables}}. | https://api.example.com/v1/users |
| Query parameters (name=value per line) | Text. Accepts {{variables}}. |  |
| Headers (Name: value per line) | Text. Accepts {{variables}}. | Accept: application/json |
| Authorization | How the request proves who you are. The API's documentation says which one it expects. One of: None, Bearer token, Basic (user and password), API key header | Bearer token |
| Token | Write {{name}} to use a value from Variables. Text. Accepts {{variables}}. | YOUR_TOKEN |
| User | Text. Accepts {{variables}}. | user |
| Password | Text. Accepts {{variables}}. | password |
| Header name | Text. Accepts {{variables}}. | X-API-Key |
| Key | Text. Accepts {{variables}}. | YOUR_API_KEY |
| Body | The format of the data sent with the request. The matching Content-Type header is added unless you set one. Multipart form is the format used for file uploads. One of: None, JSON, Form (URL encoded), Multipart form, Plain text | JSON |
| Body content | For the form types write name=value per line. In multipart, a value starting with @ is a file path. Text. Accepts {{variables}}. | {   "name": "Ada Lovelace",   "email": "ada@example.com" } |
| Style | Two ways of writing the same asynchronous code. async/await is the modern form. One of: async/await, .then() | async/await |
| CommonJS require | On or off | Off |

### HTTPie

Search name: `httpie-generator` · runs on the device · updates as you type

Builds a command for HTTPie, a command-line tool for calling APIs with a shorter, more readable syntax than curl.

1. Fill in the method, URL, headers, authorisation and body.
2. The code updates as you type. Copy or download it.
3. Paste it into a terminal where HTTPie is installed.

- HTTPie is not installed by default. The command starts with "http" or "https".
- Tokens and passwords you type appear in the generated code. Use a placeholder such as YOUR_TOKEN, or a {{variable}}, before sharing it.
- The request is only written as code. Nothing is sent. To send it and see the response, use the API Client.

| Option | What it does | Default |
|---|---|---|
| Method | One of: GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS | POST |
| URL | Text. Accepts {{variables}}. | https://api.example.com/v1/users |
| Query parameters (name=value per line) | Text. Accepts {{variables}}. |  |
| Headers (Name: value per line) | Text. Accepts {{variables}}. | Accept: application/json |
| Authorization | How the request proves who you are. The API's documentation says which one it expects. One of: None, Bearer token, Basic (user and password), API key header | Bearer token |
| Token | Write {{name}} to use a value from Variables. Text. Accepts {{variables}}. | YOUR_TOKEN |
| User | Text. Accepts {{variables}}. | user |
| Password | Text. Accepts {{variables}}. | password |
| Header name | Text. Accepts {{variables}}. | X-API-Key |
| Key | Text. Accepts {{variables}}. | YOUR_API_KEY |
| Body | The format of the data sent with the request. The matching Content-Type header is added unless you set one. Multipart form is the format used for file uploads. One of: None, JSON, Form (URL encoded), Multipart form, Plain text | JSON |
| Body content | For the form types write name=value per line. In multipart, a value starting with @ is a file path. Text. Accepts {{variables}}. | {   "name": "Ada Lovelace",   "email": "ada@example.com" } |
| Follow redirects | On or off | Off |
| Single line | On or off | Off |

## ID and String Generators

UUIDs (versions 1, 3, 4, 5, 6, 7), ULIDs, Nano IDs and random strings, one or in bulk, plus a decoder that reads the version, time and node out of a UUID or ULID.

### UUID and ULID

Search name: `uuid-generator` · runs on the device · updates as you type

Generates UUIDs, the 36-character identifiers (such as 3f2b8c1e-...) that programs use to label records so that two never collide, and ULIDs, a shorter sortable alternative. It can also decode an existing UUID or ULID to show its version and the time hidden inside it.

1. Choose a version. Use v4 for a plain random ID, or v7 if the IDs should sort by creation time (good for database keys).
2. Set how many you need, up to 5,000, and the formatting.
3. Copy or download the list. Press Cmd/Ctrl+Enter for a new set.
4. To decode an ID you already have, paste it into "Inspect a UUID or ULID" and open the Decoded tab.

Example:

```
in:  Version v5, namespace DNS, name example.com
out: cfbff0d1-9375-5685-968c-48ce8b15ae17
```

v3 and v5 always give the same UUID for the same name and namespace.

- v1, v6, v7 and ULID contain the time they were made, readable by anyone who has the ID. Do not use them where the creation time must stay private.
- v1 and v6 here use a random node value, not this computer's network address.
- v3 and v5 are not random: they are a fingerprint of the name. Use them to get a stable ID for a known string, never as a secret.
- UUIDs identify things; they are not passwords or access tokens. For a secret, use Random string or a key generator.

| Option | What it does | Default |
|---|---|---|
| Version | One of: v4 (random), v7 (time ordered), v1 (time and node), v6 (reordered v1), v5 (name, SHA-1), v3 (name, MD5), ULID (time ordered, Base32), Nil (all zeros), Max (all ones) | v4 (random) |
| How many | Number, from 1 to 5000 | 5 |
| Namespace | Says what kind of name you are giving: DNS for a domain name, URL for a web address. The same name in a different namespace gives a different UUID. One of: DNS, URL, OID, X.500, Custom UUID | DNS |
| Namespace UUID | Text. Accepts {{variables}}. |  |
| Names (one per line) | Text. Accepts {{variables}}. | example.com |
| Uppercase | On or off | Off |
| Hyphens | On or off | On |
| Wrap in braces | Writes {uuid}, the form used by Windows and .NET. On or off | Off |
| Inspect a UUID or ULID | Adds a Decoded tab. Leave empty to only generate. Text. Accepts {{variables}}. |  |

### Nano ID

Search name: `nanoid-generator` · runs on the device · updates as you type

Generates Nano IDs: short random identifiers that are safe to put in URLs. At the default 21 characters they are about as collision-proof as a UUID but much shorter.

1. Choose the length and how many.
2. Pick an alphabet, or type your own characters.
3. Check the Strength tab before shortening the length: it shows how many IDs you can make before a clash becomes likely.

Example:

```
out: 8UkvZZk7C8PHrom1gG8I7
QVWvLO6j_eJwXv8cTbR5I
```

Random each time: 21 characters from A-Z a-z 0-9 _ -, 126 bits each.

- Shorter IDs and smaller alphabets collide sooner. "IDs for a 1% collision chance" is the number of IDs after which there is a 1 in 100 chance that two are the same.
- The standard alphabet includes _ and -, so an ID can start or end with either. Choose "Letters and digits" if that is a problem.
- Repeated characters in a custom alphabet are counted once.

| Option | What it does | Default |
|---|---|---|
| Length | Slider from 4 to 64  chars | 21  chars |
| How many | Number, from 1 to 5000 | 5 |
| Alphabet | One of: Standard (A-Z a-z 0-9 _ -), Letters and digits, Lowercase and digits, No look-alike characters, Hex, Digits only, Custom | Standard (A-Z a-z 0-9 _ -) |
| Custom alphabet | Text. Accepts {{variables}}. | abcdef123456 |

### Random string

Search name: `random-string` · runs on the device · updates as you type

Generates random strings from the kinds of characters you choose. Use it for tokens, API keys, test data or passwords. The randomness comes from the browser's cryptographic generator, so the output is suitable for secrets.

1. Set the length and how many strings.
2. Turn the character sets on or off, or type the exact characters to use.
3. Copy the strings. The Strength tab shows the entropy, a measure of how hard a string is to guess.

Example:

```
out: tNwEnhUVUSgU9mR5E5uFSckC
K2K33D6RPG4mcx1Xr9EQi3MD
```

Random each time: 24 letters and digits, about 143 bits each.

- Each character is picked independently, so a string is not guaranteed to contain one of every chosen kind. If a password rule demands a digit and a symbol, check the result or generate again.
- As a rough guide, 128 bits of entropy or more is strong enough for any secret.
- The prefix is added in front and is not counted in the length or the entropy.
- Nothing is stored. Once you leave or regenerate, the strings are gone.

| Option | What it does | Default |
|---|---|---|
| Length | Slider from 1 to 256  chars | 24  chars |
| How many | Number, from 1 to 5000 | 5 |
| Lowercase a-z | On or off | On |
| Uppercase A-Z | On or off | On |
| Digits 0-9 | On or off | On |
| Symbols | On or off | Off |
| Leave out look-alikes | 0 O 1 l I \| On or off | Off |
| Custom characters | When filled in, only these characters are used. Text. Accepts {{variables}}. |  |
| Prefix | Text. Accepts {{variables}}. |  |

## Image Generators

Placeholder images, favicons, app icon sets, link preview images, code screenshots and sprite sheets.

### Placeholder image

Search name: `placeholder-image` · runs on the device · updates as you type

Makes a plain image of an exact size with its dimensions (or your own text) written on it. Use it to fill image slots in a design or page layout before the real pictures exist.

1. Enter the width and height in pixels.
2. Choose colours and, optionally, the text to show.
3. Download the image. With SVG you also get the code and a data URI to paste straight into HTML or CSS.

- The largest size is 8000 by 8000 pixels.
- SVG stays sharp at any size and is only a few hundred bytes. Its text uses the viewer's system font, so it can look slightly different from the PNG.
- JPG has no transparency and is lossy. PNG is the safe default.

| Option | What it does | Default |
|---|---|---|
| Width | Number, from 1 to 8000 (px) | 800 px |
| Height | Number, from 1 to 8000 (px) | 450 px |
| Background | Colour | #e2e8f0 |
| Text colour | Colour | #64748b |
| Text | Text. Accepts {{variables}}. |  |
| Format | One of: PNG, JPG, WebP, SVG | PNG |
| Draw diagonal lines | Draws a faint X from corner to corner, the usual sign for an image slot in a wireframe. On or off | Off |

### Favicon

Search name: `favicon-generator` · runs on the device · updates as you type

A favicon is the small icon a browser shows in the tab, bookmarks and home screen for a website. This takes one image and produces the whole set a site needs: favicon.ico, PNG icons in several sizes, an Apple touch icon, a web manifest and the HTML tags to link them.

1. Add a square image, ideally 512 pixels or larger. SVG works.
2. Adjust padding, background and corner rounding if needed.
3. Download the files and put them in the root folder of the site.
4. Paste the lines from the HTML tags tab into the <head> of your pages.

- favicon.ico contains the 16, 32 and 48 pixel sizes.
- The Apple touch icon always gets the background colour and square corners, because iOS does not show transparency and rounds the corners itself.
- With "Fill the background" on, the background colour is also written as the theme colour and background colour in the manifest and as the theme-color meta tag. With it off, the icons are transparent and no theme colour is written: the manifest has no colours and there is no theme-color tag, so browsers use their defaults. Add them by hand if you want one.
- The tags and manifest assume the files sit at the top level of the site (/favicon.ico). Change the paths if you put them elsewhere.
- Detailed images turn to mush at 16 pixels. A simple, bold shape works best.

Input:

- File: one file (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Padding | Empty space left around the image inside the icon. Slider from 0 to 30 % | 0 % |
| Fill the background | Off keeps transparency and writes no theme colour. On fills every icon and writes the colour as the theme colour in the manifest and the HTML tags. On or off | Off |
| Background colour | Used for the Apple touch icon always, because iOS does not show transparency, and for everything else when "Fill the background" is on. Colour | #ffffff |
| Rounded corners | Slider from 0 to 50 % | 0 % |
| Non-square images | One of: Fit inside, Crop to fill | Fit inside |
| Site name (for the manifest) | Text. Accepts {{variables}}. | My Site |

### App icon set

Search name: `app-icon-generator` · runs on the device · updates as you type

Makes every launcher icon size a mobile app needs from one image: the iOS AppIcon set for Xcode and the Android mipmap folders for Android Studio.

1. Add a square image of at least 1024 by 1024 pixels.
2. Choose the platforms and the background colour.
3. Download the files. Copy ios/AppIcon.appiconset into your Xcode asset catalogue and the android/mipmap-* folders into app/src/main/res.

- iOS icons cannot be transparent, so they always get the background colour. iOS rounds the corners itself; do not round them in your image.
- A non-square image is cropped to fill the square.
- If the source is smaller than 1024 pixels the large sizes are scaled up and look soft. A README.txt in the download says so.
- Android adaptive icons (separate foreground and background layers) are not produced. These are the classic single-layer launcher icons, plus a 512 pixel Play Store icon.

Input:

- File: one file (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Platforms | One of: iOS + Android, iOS, Android | iOS + Android |
| Background colour | iOS icons cannot be transparent, so they always get this background. Colour | #ffffff |
| Padding | Slider from 0 to 30 % | 0 % |
| Fill the background on Android too | On or off | On |
| Also make round Android icons | On or off | On |

### Link preview image

Search name: `og-image-maker` · runs on the device · updates as you type

Makes the preview picture that appears when a link is shared in chat apps and on social networks (the Open Graph or "og:image"). You give a title and it draws a card in the right size, and writes the meta tags that point to it.

1. Type the title, and optionally a subtitle and site name.
2. Choose the size for the network you care about, the colours and, if you like, a background photo.
3. Download the image and upload it to your site.
4. Copy the Meta tags tab into the page's <head> and replace https://your-site.example/ with the real address of the image.

- The title shrinks to fit. A very long title becomes small; keep it to a short sentence.
- A background photo is scaled to cover the card and darkened so the text stays readable. The two colours are then only visible if no photo is used.
- Networks cache preview images. After changing the image, use the network's own link debugger to refresh it.
- The image address in the tags must be a full https URL that anyone can reach.

Input:

- Background image (optional): one file (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Title | Text. Accepts {{variables}}. | How we cut our build time from 12 minutes to 90 seconds |
| Subtitle | Text. Accepts {{variables}}. | A practical guide to caching and parallel jobs |
| Site or author | Text. Accepts {{variables}}. | example.dev |
| Size | 1200 x 630 works on almost every network. Choose another only for a specific one. One of: Open Graph (1200 x 630), X / Twitter card (1200 x 600), LinkedIn (1200 x 627), Square (1080 x 1080) | Open Graph (1200 x 630) |
| Colour 1 | The background is a gradient from this colour at the top left. Colour | #0f172a |
| Colour 2 | The gradient ends in this colour at the bottom right. Colour | #1d4ed8 |
| Text colour | Colour | #ffffff |
| Accent colour | Colour | #38bdf8 |
| Alignment | One of: Left, Centre | Left |
| Format | One of: PNG, JPG | PNG |

### Code screenshot

Search name: `code-to-image` · runs on the device · updates as you type

Turns a piece of code into a picture with syntax colouring, in a window frame on a coloured backdrop. Use it for slides, blog posts, documentation and social posts.

1. Paste the code.
2. Pick the language (or leave on Detect), a theme and a backdrop.
3. Adjust font size, spacing and resolution, then download the PNG.

- At most 400 lines, and no line wider than 6,000 pixels. Long lines are not wrapped, so wrap the code yourself first.
- Tabs are shown as two spaces.
- Automatic language detection can guess wrong on short snippets. Choose the language if the colours look off.
- Resolution 2x gives a sharp image on high-density screens. Use 3x for print or large slides.
- Text in an image cannot be copied or read by screen readers. Where it matters, provide the code as text too.

Input:

- Code: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Language | One of: Detect, typescript, javascript, python, java, go, rust, c, cpp, csharp, php, ruby, swift, kotlin, sql, bash, json, yaml, xml, css, markdown, dockerfile, plaintext | Detect |
| Theme | One of: Midnight, Ember, Paper (light), Monochrome | Midnight |
| Backdrop | The coloured area behind the code window. It only shows when "Space around the window" is above 0. One of: Ocean, Sunset, Forest, Grape, Slate, None (transparent) | Ocean |
| Window title | Text. Accepts {{variables}}. | greet.ts |
| Font size | Slider from 10 to 28 px | 16 px |
| Space around the window | Slider from 0 to 128 px | 56 px |
| Window bar | The title bar with three coloured dots, in the style of a macOS window. On or off | On |
| Line numbers | On or off | Off |
| Resolution | One of: 1x, 2x, 3x | 2x |

### Sprite sheet

Search name: `sprite-sheet-generator` · runs on the device · updates as you type

Combines many small images into one image file (a sprite sheet), and writes the CSS classes and a JSON map that say where each one sits. Websites use this to load many icons in one request; games use it for animation frames.

1. Add one or more images. Each file name becomes the name of its CSS class and JSON entry.
2. Choose a layout. Use "Even grid" for animation frames that are all the same size.
3. Download the sheet with the CSS (for web pages) or the JSON (for games and custom code).
4. In HTML, show an icon with the two classes from the HTML tab, for example class="sprite sprite-home".

- The output is always PNG, and the images are not resized.
- The sheet cannot be larger than 16,384 pixels on either side.
- For 2x (retina) artwork, turn on "Images are 2x" so the CSS shows each icon at half its pixel size.
- Two files with the same name get -2, -3 added to the class name.
- The JSON has a "meta" object (the sheet file name, its size as w and h, and the scale: 2 for 2x artwork) and a "frames" object mapping each name to its x, y, w and h in pixels on the sheet. It is close to, but not exactly, the TexturePacker or any particular game engine format.

Input:

- File: one or more files (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Layout | One of: Compact rows, Even grid (animation frames), One row, One column | Compact rows |
| Columns | 0 picks a roughly square grid. Number, from 0 | 0 |
| Maximum sheet width | 0 picks a roughly square sheet. Number, from 0 (px) | 0 px |
| Space between images | A small gap stops neighbouring images from bleeding into each other when the sheet is scaled. Number, from 0 to 64 (px) | 2 px |
| CSS class prefix | Text. Accepts {{variables}}. | sprite |
| Sheet file name | Text. Accepts {{variables}}. | sprites.png |
| Images are 2x (retina) | The CSS sizes are halved and background-size is set. On or off | Off |
| Order | One of: By name, Tallest first, As added | By name |

## Keyboard Tester

Press any key to see its key, code, key code, location and modifiers, with the JavaScript to detect it.

Shows exactly what the browser reports when you press a key: the character (event.key), the physical key (event.code), the old numeric keyCode, which side of the keyboard it is on and which modifier keys are held. Use it when writing keyboard shortcuts, or to check that a key or keyboard works.

1. Click the large panel so it says "Listening", then press any key or key combination.
2. Read the four values, and copy the ready JavaScript condition or listener below them.
3. The History on the right lists every press, newest first. Turn on "Key releases" or "Auto-repeat" to see those events too.
4. Click anywhere outside the panel to give the keyboard back to the page.

- While the panel is listening it keeps every key, including Tab, Space and app shortcuts, so they can be inspected. The browser and operating system still keep a few for themselves, such as Cmd+Q, Alt+Tab and Ctrl+W, and those never reach the page.
- event.key changes with the keyboard layout and with Shift. event.code names the physical key and stays the same on every layout. Match by character for shortcuts such as Ctrl+S, and by physical key for game controls such as WASD.
- keyCode is deprecated and differs between browsers for some keys. Use it only for old code.
- On macOS no release event is sent for keys held together with Command, so "Held" is cleared when Command is released.
- History keeps the last 200 events and can be downloaded as CSV. Nothing typed here is stored or sent.

Also found by searching for: Keyboard tester (`keyboard-tester`).

## LLM Token Counter

Estimate how many tokens a prompt uses and roughly what it costs to send to a large language model. The count is approximate and worked out on this device.

Search name: `llm-token-counter` · runs on the device · updates as you type

Gives an approximate token count for a prompt and an estimated cost: tokens are the units language models read and bill by, roughly four characters of English each. Use it to check that a prompt fits a model's context window and to budget a job before running it.

1. Paste the prompt, document or code.
2. Choose a model, or Custom price to enter any provider's price per million tokens.
3. Set the expected length of the answer and how many times the prompt will be sent.

- The count is an estimate, shown with a range of about 15% either way. Each model family has its own tokenizer, and they can differ by a third on the same text. For an exact count use the provider's token-counting API or tokenizer.
- Prices are list prices as of 2026-11-03 (Anthropic API list prices (standard rate, prompts without caching or batch discounts)) and change often; check the provider's pricing page before relying on them. Prompt caching and batch processing cost less.
- Text in Chinese, Japanese, Korean and many other scripts uses more tokens per character than English.
- Nothing is sent to a model or anywhere else: the count is worked out on this device.

Input:

- Prompt or text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Model | Input / output price per million tokens, as of 2026-11-03. One of: Claude Opus 5.5 ($4 / $20), Claude Sonnet 5.5 ($2 / $10), Claude Haiku 5.5 ($0.1 / $0.5), Claude Fable 5.2 ($8 / $40), Claude Opus 5 ($5 / $25), Claude Sonnet 4.6 ($3 / $15), Claude Haiku 4.5 ($1 / $5), Custom price | Claude Opus 5.5 ($4 / $20) |
| Input price per million tokens | Number, from 0 ($) | 1 $ |
| Output price per million tokens | Number, from 0 ($) | 5 $ |
| Expected answer length | Number, from 0 (tokens) | 500 tokens |
| Number of requests | Number, from 1 | 1 |

## Mock Data

Realistic made-up records as JSON, CSV, SQL or TypeScript.

### Ready-made sets

Search name: `mock-data-generator` · runs on the device · updates as you type

Generates realistic-looking but made-up records (users, orders, products and more) for testing, demos and filling a development database. Pick a ready-made data set and get it as JSON, CSV, SQL, TypeScript or JSON Lines.

1. Choose a data set and a format.
2. Set the number of rows, up to 10,000.
3. To add columns, write one per line under Extra fields as name: type, for example "notes: sentence". The Types tab lists every type.
4. Copy or download the Data tab. Press Cmd/Ctrl+Enter for fresh data.

- All values are invented. Names and addresses are English-style, emails use example.com, example.org and example.net, and IBANs and phone numbers are not real.
- Each field is generated on its own, so values in one row do not agree with each other: the email does not match the name, and the city does not match the postal code.
- Set a Seed other than 0 to get exactly the same data every time, for repeatable tests.
- SQL output is a simple CREATE TABLE with one multi-row INSERT in generic SQL. Column types are guessed from the first row; adjust them for your database.

| Option | What it does | Default |
|---|---|---|
| Data set | One of: Users, Orders, Products, Companies, Blog posts, Addresses, Transactions, Access logs | Users |
| Format | One of: JSON, CSV, SQL inserts, TypeScript, JSON Lines | JSON |
| Rows | Number, from 1 to 10000 | 10 |
| Seed | 0 gives new data on every run. Any other number repeats the same data. Number, from 0 | 0 |
| Extra fields (name: type per line) | Text. Accepts {{variables}}. |  |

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

### CSV from columns

Search name: `mock-csv` · runs on the device · updates as you type

Generates a CSV file of made-up data from a list of columns you define. Use it to test a spreadsheet import, a data pipeline or a table view.

1. Write one column per line as name: type, for example "age: int(18,80)" or "plan: oneOf(free|pro|team)".
2. Set the number of rows (up to 10,000) and the delimiter.
3. Download the CSV. The Types tab lists every type.

Example:

```
in:  id: id
plan: oneOf(free|pro)
age: int(18,80)
out: id,plan,age
1,pro,42
2,free,67
```

With 2 rows. Values are random, so yours will differ.

- A line with only a name guesses the type from the name (email, city, phone and so on) and falls back to a random word.
- Lines starting with # or // are ignored.
- All values are invented. Names and addresses are English-style, emails use example.com, example.org and example.net, and IBANs and phone numbers are not real.
- Each field is generated on its own, so values in one row do not agree with each other: the email does not match the name, and the city does not match the postal code.
- Set a Seed other than 0 to get the same data every time.

Input:

- Columns: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Rows | Number, from 1 to 10000 | 25 |
| Seed | 0 gives new data on every run. Any other number repeats the same data. Number, from 0 | 0 |
| Delimiter | One of: Comma, Semicolon, Tab, Pipe | Comma |
| Header row | On or off | On |

## Network Calculators

IPv4 and IPv6 subnets, VLSM plans, CIDR lists (merge, exclude, overlap, lookup), EUI-64, address formats and file permissions.

### Subnet

Search name: `subnet-calculator` · runs on the device · updates as you type

Works out the details of an IPv4 network from an address and a prefix such as 192.168.1.130/26: the network address, subnet mask, broadcast address and the range of addresses that devices can use. The prefix (the number after the slash, also called CIDR notation) says how many leading bits identify the network.

Example:

```
in:  192.168.1.130/26
out: Network: 192.168.1.128/26
Subnet mask: 255.255.255.192
Broadcast: 192.168.1.191
Usable host range: 192.168.1.129 - 192.168.1.190
Usable hosts: 62
```

- An address with no prefix is treated as a /24.
- In a normal subnet the first address (network) and the last (broadcast) cannot be given to devices, so usable hosts is the total minus 2. A /31 and a /32 are special cases with no broadcast address.
- "Kind" says whether the address is private (such as 10.x or 192.168.x), public, loopback or another reserved range.
- IPv4 only. Use the IPv6 mode for IPv6.

| Option | What it does | Default |
|---|---|---|
| Address and prefix | Also accepts a mask: 192.168.1.130 255.255.255.192. Text. Accepts {{variables}}. | 192.168.1.130/26 |

### Split CIDR

Search name: `cidr-splitter` · runs on the device · updates as you type

Divides one IPv4 network into equal smaller subnets and lists each with its range. Use it to plan address space, for example carving a /22 into separate networks for teams or environments.

1. Enter the network to split, for example 10.0.0.0/22.
2. Choose how to split: by the new prefix length, by how many subnets you need, or by how many hosts each must hold.
3. Read the table, or copy the List tab for a plain list of subnets.

Example:

```
in:  10.0.0.0/22 split to new prefix 24
out: 10.0.0.0/24
10.0.1.0/24
10.0.2.0/24
10.0.3.0/24
```

- Subnet counts are powers of two. Asking for 5 subnets gives 8; asking for 100 hosts gives subnets of 126.
- All subnets are the same size. For subnets of different sizes use the VLSM planner.
- The table lists at most the first 4,096 subnets. The Summary gives the true total.

| Option | What it does | Default |
|---|---|---|
| Network | Text. Accepts {{variables}}. | 10.0.0.0/22 |
| Split by | New prefix: you give the size of each subnet. Subnet count or Hosts each: the prefix is worked out for you. One of: New prefix, Subnet count, Hosts each | New prefix |
| New prefix | Number, from 0 to 32 | 24 |
| Subnets needed | Number, from 1 | 4 |
| Hosts needed in each | Number, from 1 | 100 |

### Range to CIDR

Search name: `ip-range-to-cidr` · runs on the device · updates as you type

Turns a range of IPv4 addresses, given as a first and last address, into the shortest list of CIDR blocks that covers exactly that range. Firewalls, cloud security groups and routing tables usually want CIDR blocks, not ranges.

Example:

```
in:  192.168.1.10 to 192.168.1.20
out: 192.168.1.10/31
192.168.1.12/30
192.168.1.16/30
192.168.1.20/32
```

- The blocks cover the range exactly: no address outside it is included, which is why an awkward range needs several blocks.
- You can also type the whole range in the first box as 192.168.1.10 - 192.168.1.20.
- IPv4 only.

| Option | What it does | Default |
|---|---|---|
| First address | Text. Accepts {{variables}}. | 192.168.1.10 |
| Last address | Text. Accepts {{variables}}. | 192.168.2.99 |

### IP formats

Search name: `ip-converter` · runs on the device · updates as you type

Shows one IPv4 address in every notation: the usual dotted form, a single decimal number, hexadecimal, binary and octal, plus its IPv6-mapped form and reverse DNS name. Use it when a database, log or config stores addresses as numbers.

Example:

```
in:  192.168.1.10
out: Decimal (integer): 3232235786
IPv4-mapped IPv6: ::ffff:c0a8:010a
Reverse DNS name: 10.1.168.192.in-addr.arpa
```

Three of the rows.

- The input can be in any of these notations: dotted, a plain number, 0x hex, or 32 binary digits.
- A plain number is always read as a decimal integer, so "10" means 0.0.0.10.

| Option | What it does | Default |
|---|---|---|
| IPv4 address in any notation | Dotted, a plain number, 0x hex or 32 binary digits. Text. Accepts {{variables}}. | 192.168.1.10 |

### IPv6

Search name: `ipv6-calculator` · runs on the device · updates as you type

Reads an IPv6 address with a prefix and shows its shortest and full written forms, the network it belongs to, the first and last address, and what kind of address it is.

Example:

```
in:  2001:db8:85a3::8a2e:370:7334/64
out: Full form: 2001:0db8:85a3:0000:0000:8a2e:0370:7334
Network: 2001:db8:85a3::/64
```

Two of the rows.

- "::" stands for one run of zero groups and can appear only once in an address. Shortest form applies that rule; Full form writes all eight groups.
- Without a prefix, /64 is used, the standard size of a single IPv6 network.
- In a URL an IPv6 address must be wrapped in square brackets, as the "In a URL" row shows.

| Option | What it does | Default |
|---|---|---|
| Address and prefix | Without a prefix, /64 is used. Text. Accepts {{variables}}. | 2001:db8:85a3::8a2e:370:7334/64 |

### VLSM planner

Search name: `vlsm-planner` · runs on the device · updates as you type

Plans variable-length subnets (VLSM): give a network and the hosts each subnet needs, and it allocates the smallest block that fits each one, largest first, so every block lands on its natural boundary and no space is wasted between them.

1. Enter the network to divide, for example 10.10.0.0/22.
2. List one subnet per line: a name and the number of hosts it needs.
3. Read the plan; the Free space tab lists what is left as prefixes.

Example:

```
in:  192.168.10.0/24
LAN-A 100
LAN-B 50
LAN-C 20
WAN-1 2
out: LAN-A 192.168.10.0/25
LAN-B 192.168.10.128/26
LAN-C 192.168.10.192/27
WAN-1 192.168.10.224/31
```

- Each block holds the hosts plus the network and broadcast addresses (RFC 950), rounded up to a power of two: 100 hosts need a /25 (126 usable).
- A subnet of 2 hosts gets a /31 point-to-point block (RFC 3021) unless you turn that off; it then gets a /30.
- Sorting largest first is the standard VLSM method: with power-of-two sizes it never leaves gaps that a later, larger block would need.
- IPv4 only. IPv6 subnets are normally /64 each; use Split CIDR.

Input:

- Subnets: name and hosts per line: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Network to divide | Text. Accepts {{variables}}. | 10.20.0.0/24 |
| Use /31 for 2-host links (RFC 3021) | On or off | On |

### Merge CIDR list

Search name: `cidr-aggregate` · runs on the device · updates as you type

Takes a list of prefixes, single addresses and ranges, IPv4 and IPv6 mixed, and returns the shortest list of prefixes that covers exactly the same addresses: duplicates and prefixes inside others are dropped, and neighbours are joined (route summarisation, aggregation). It also gives the single supernet that would cover them all.

Example:

```
in:  10.0.0.0/24
10.0.1.0/24
10.0.2.0/23
10.0.1.128/25
out: 10.0.0.0/22
```

- The result covers exactly the input, never more. The supernet row is the one prefix that covers everything, and says how many extra addresses that would include.
- Accepts 10.0.0.0/8, 10.0.0.0 255.0.0.0, a bare address (a /32 or /128), a range 10.0.0.5-10.0.0.9, and several entries per line separated by commas or spaces. # starts a comment.
- An entry with host bits set (10.0.0.5/24) is read as its network (10.0.0.0/24) and listed under Notes.

Input:

- Prefixes, addresses or ranges: text. Type, paste, drop a file or open one.

### Exclude from CIDR list

Search name: `cidr-exclude` · runs on the device · updates as you type

Subtracts one list of prefixes from another and returns what remains as the fewest prefixes. Use it to write "everything except" rules: an allowlist minus a few blocks, or a VPN route list that leaves out the local networks.

Example:

```
in:  0.0.0.0/0 minus 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16
out: 0.0.0.0/5
8.0.0.0/7
11.0.0.0/8
... (the rest of IPv4 as prefixes)
```

- Works for IPv4 and IPv6; each family is handled on its own.
- The same entry forms as Merge CIDR list are accepted.

Input:

- Start from: text. Type, paste, drop a file or open one.
- Take out: text. Type, paste, drop a file or open one.

### Overlap check

Search name: `cidr-overlap-check` · runs on the device · updates as you type

Checks a list of prefixes or ranges (for example the subnets of several sites, VPCs or VPN peers) for conflicts: duplicates, one prefix inside another, and ranges that partly overlap. Each conflicting pair is listed with its line numbers and how many addresses they share.

- Turn on "Also list adjacent prefixes" to see neighbours that could be merged into one prefix.
- Prefixes cannot partly overlap; ranges can.
- Stops after 10,000 pairs.

Input:

- Prefixes or ranges: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Also list adjacent prefixes | On or off | Off |

### Address in prefix list

Search name: `cidr-lookup` · runs on the device · updates as you type

Looks up each address (or range) in a list of prefixes and gives the most specific prefix that contains it, as a router picks a route (longest-prefix match), plus how many prefixes contain it. Use it to check which firewall object, site or route an address belongs to.

- Addresses that no prefix contains are listed on their own tab.
- IPv4 and IPv6 both work.

Input:

- Prefix list: text. Type, paste, drop a file or open one.
- Addresses to look up: text. Type, paste, drop a file or open one.

### EUI-64

Search name: `ipv6-eui64` · runs on the device · updates as you type

Builds the modified EUI-64 interface identifier that IPv6 stateless autoconfiguration (SLAAC) makes from a MAC address: FF:FE is inserted in the middle and the universal/local bit is inverted (RFC 4291 Appendix A). Gives the link-local address, the SLAAC address in a /64 and the solicited-node multicast group. Enter an IPv6 address instead to get the MAC back.

Example:

```
in:  34-56-78-9A-BC-DE with 2001:db8:1::/64
out: Interface identifier: 3656:78ff:fe9a:bcde
SLAAC address: 2001:db8:1:0:3656:78ff:fe9a:bcde
```

- Many systems now use random or stable-private identifiers (RFC 7217, RFC 8981) instead of EUI-64, so an address may not reveal a MAC.

| Option | What it does | Default |
|---|---|---|
| MAC address (or an IPv6 address to reverse) | Text. Accepts {{variables}}. | 34-56-78-9A-BC-DE |
| IPv6 /64 prefix | Leave empty for the link-local address only. Text. Accepts {{variables}}. | 2001:db8:1::/64 |

### Address list

Search name: `ip-address-list` · runs on the device · updates as you type

Reads a list of IPv4 and IPv6 addresses and writes each in its shortest form (RFC 5952 for IPv6), its full form, its reverse DNS (PTR) name and what kind of address it is. Use it to clean up address lists, compare logs that write IPv6 differently, or prepare PTR records.

- A prefix length after an address is ignored here.
- The List tab gives one column as plain text; choose which with "List gives".

Input:

- Addresses, one per line: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| List gives | One of: Reverse DNS names, Shortest form, Full form | Reverse DNS names |

### chmod

Search name: `chmod-calculator` · runs on the device · updates as you type

Translates Unix file permissions between the three ways they are written: octal numbers (755), the letters shown by ls -l (rwxr-xr-x) and symbolic form (u=rwx,g=rx,o=rx). It explains who can read, write and run the file, and gives the chmod command to set it.

Example:

```
in:  755
out: Listing (ls -l): -rwxr-xr-x
Symbolic: u=rwx,g=rx,o=rx
Command: chmod 755 script.sh
```

- Each octal digit is the sum of read (4), write (2) and execute (1), for the owner, the group and everyone else in that order. 6 is read and write; 7 is everything.
- A change such as g+w or o-r needs something to change. It is applied to the "Starting value", which appears when you type one.
- Common values: 644 for ordinary files, 755 for programs and folders, 600 for private keys.
- A fourth leading digit sets the special bits: setuid (4), setgid (2) and sticky (1).
- The command is for you to copy. Nothing is changed on this device.

| Option | What it does | Default |
|---|---|---|
| Permissions | Octal (755, 4755), a listing (rwxr-xr-x) or symbolic (u=rwx,g=rx,o=r). Changes such as g+w are applied to the starting value. Text. Accepts {{variables}}. | 755 |
| Starting value for + and - changes | Text. Accepts {{variables}}. | 644 |
| File name for the command | Text. Accepts {{variables}}. | script.sh |
| Recursive (-R) | Adds -R so the command also changes everything inside a folder. On or off | Off |

## Number Bases & Characters

Convert numbers between bases, text to binary, octal, ASCII and Unicode code points, and inspect characters and bytes.

### Number base converter

Search name: `number-base-converter` · runs on the device · updates as you type

Converts a number between decimal (base 10), hexadecimal (16), binary (2), octal (8) and any other base from 2 to 36. It can also show how a negative number is stored in a fixed number of bits (two's complement).

1. Type the number. A 0x, 0b or 0o prefix marks it as hex, binary or octal; otherwise choose the base under "Written in".
2. Read the result in each base.
3. To see how a signed integer is stored, choose a two's complement width such as 32 bits.

Example:

```
in:  255
out: Decimal: 255
Hexadecimal: ff
Binary: 11111111
Octal: 377
Base 36: 73
```

- Whole numbers of any length are converted exactly; there is no 64-bit limit.
- Fractions are exact too. Where a fraction never ends in the target base (0.1 in binary, for example) it is cut at "Fraction places" and the repeating digits are named.
- Two's complement applies to whole numbers only.
- The IEEE 754 rows show how the value is stored as a floating-point number, which may be a rounded value. The hint beside each row shows what is actually stored.

| Option | What it does | Default |
|---|---|---|
| Number | Text. Accepts {{variables}}. | 255 |
| Written in | One of: Detect (0x, 0b, 0o prefix, else decimal), Binary (2), Octal (8), Decimal (10), Hexadecimal (16), Base 32, Base 36, Another base (2-36) | Detect (0x, 0b, 0o prefix, else decimal) |
| Input base | Number, from 2 to 36 | 7 |
| Extra output base | Decimal, hex, binary and octal are always shown. This adds one more base of your choice. Number, from 2 to 36 | 36 |
| Two's complement width | Two's complement is how computers store negative whole numbers. Choose the size of the integer type, for example 32 bits for an int. One of: Off, 8 bits, 16 bits, 32 bits, 64 bits, 128 bits, Another width | Off |
| Width | Number, from 2 to 4096 (bits) | 24 bits |
| Read the input as | With "bit pattern", ff at 8 bits is read as -1. One of: A value (minus sign for negatives), A two's complement bit pattern | A value (minus sign for negatives) |
| Fraction places | Where a fraction does not end in the target base, it is cut after this many places. Number, from 1 to 1000 | 20 |
| Show IEEE 754 float bits | Adds the bit patterns used to store the value as a 32-bit float and a 64-bit double. On or off | Off |
| Group digits | Binary in fours, hex in fours, decimal in thousands. On or off | Off |
| Uppercase letters | On or off | Off |

### Text and binary

Search name: `binary-converter` · runs on the device · updates as you type

Writes text as the ones and zeros a computer stores it as, eight binary digits for each byte, and turns such binary back into text.

Example:

```
in:  Hi
out: 01001000 01101001
```

- With "Detect automatically", input made only of groups of 8 (or 16, 24...) ones and zeros is decoded; anything else is encoded.
- Text is stored as UTF-8, so characters outside ASCII (accented letters, emoji) take two to four bytes each.
- To convert a number, not text, to binary, use Number base converter.

Input:

- Text or binary: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Direction | One of: Detect automatically, Text to binary, Binary to text | Detect automatically |
| Separator | One of: Space, Comma, New line, None | Space |
| Pad to 8 digits | On or off | On |

### Text and octal

Search name: `octal-converter` · runs on the device · updates as you type

Writes each byte of the text as an octal (base 8) number from 000 to 377, and turns such numbers back into text. Octal byte values appear in escape sequences such as \110 in C and shell strings.

Example:

```
in:  Hi
out: 110 151
```

- With "Detect automatically", input is decoded only if it is two or more three-digit octal numbers. Set Direction yourself for a single value.
- To convert a number, not text, to octal, use Number base converter.

Input:

- Text or octal: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Direction | One of: Detect automatically, Text to octal, Octal to text | Detect automatically |
| Separator | One of: Space, Comma, New line, None | Space |
| Pad to 3 digits | On or off | On |

### Text and ASCII codes

Search name: `ascii-converter` · runs on the device · updates as you type

Writes each character of the text as its ASCII code, a number from 0 to 127 that stands for a letter, digit or symbol, and turns a list of such codes back into text.

Example:

```
in:  Hi
out: 72 105
```

- With "Detect automatically", input made of two or more numbers from 0 to 255 is decoded to text. To encode text that is itself only numbers, such as "10 20", set Direction to "Text to decimal".
- Characters outside ASCII are shown as their UTF-8 bytes, so "é" gives 195 169. For Unicode numbers, use Code points.

Input:

- Text or decimal: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Direction | One of: Detect automatically, Text to decimal, Decimal to text | Detect automatically |
| Separator | One of: Space, Comma, New line | Space |

### ASCII table

Search name: `ascii-table` · runs on the device · updates as you type

A reference table of the ASCII character set: each of the 128 basic characters with its number in decimal, hex, octal and binary, its HTML code and its name. Use it to look up a control character or a character code.

- Filter by a single character (A), a number (65), a hex value (0x41) or part of a name (tab).
- A one-character filter matches that character or that decimal number, so "7" finds both the digit 7 and code 7.
- Latin-1 adds codes 128 to 255: accented Western European letters and symbols.

| Option | What it does | Default |
|---|---|---|
| Show | One of: ASCII (0-127), Printable only (32-126), Control characters (0-31, 127), ASCII and Latin-1 (0-255) | ASCII (0-127) |
| Filter | Text. Accepts {{variables}}. |  |

### Unicode escapes

Search name: `unicode-converter` · runs on the device · updates as you type

Writes non-ASCII characters as escape sequences such as \u00E9, so text can be placed in source code or config files that must stay plain ASCII, and turns escapes back into readable text.

Example:

```
in:  Café 😀
out: Caf\u00E9 \uD83D\uDE00
```

JavaScript style. The emoji needs two \u escapes there.

- With "Detect automatically", input containing anything that looks like an escape is decoded; otherwise it is encoded.
- Decoding understands \uXXXX, \u{X}, \UXXXXXXXX, \xXX, U+XXXX and numeric HTML references (&#233; and &#xE9;) mixed in one text. Named HTML entities such as &eacute; and escapes such as \n are left as they are.
- Line breaks and tabs are kept as they are unless "Escape ASCII too" is on.

Input:

- Text or escapes: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Direction | One of: Detect automatically, Text to escapes, Escapes to text | Detect automatically |
| Escape style | One of: JavaScript, Java, JSON  \u00E9, JavaScript code point  \u{E9}, Python  \u00E9 / \U0001F600, CSS  \E9, HTML hex  &#xE9;, HTML decimal  &#233;, U+00E9 | JavaScript, Java, JSON  \u00E9 |
| Escape ASCII too | Off: only characters outside plain ASCII are escaped. On: every character, including letters, digits and line breaks. On or off | Off |

### Code points

Search name: `code-point-converter` · runs on the device · updates as you type

A code point is the number Unicode gives to a character, written like U+0041 for "A". This lists the code point of every character in a text, or builds text from a list of code points.

Example:

```
in:  Hi 😀
out: U+0048 U+0069 U+0020 U+1F600
```

- "Detect automatically" only decodes when every item has a prefix: U+, 0x or &#. For bare numbers, set Direction to "Code points to text".
- When decoding bare numbers, they are read as decimal if Notation is "65" and as hex otherwise.
- An emoji or accented letter that looks like one character can be several code points. Unicode inspector explains such sequences.

Input:

- Text or code points: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Direction | One of: Detect automatically, Text to code points, Code points to text | Detect automatically |
| Notation | One of: U+0041, 0x41, 65, &#x41; | U+0041 |
| Separator | One of: Space, Comma, New line | Space |

### Unicode inspector

Search name: `unicode-inspector` · runs on the device · updates as you type

Shows exactly which characters a piece of text is made of: the official name, code point, script and byte encoding of each one. Use it to find out what an odd symbol is, why two strings that look the same do not match, or whether text hides invisible characters.

1. Paste the text.
2. Read the Characters tab for one row per character. Set List to "Only invisible and control characters" to find hidden ones.
3. Check Summary for warnings, Sequences for emoji and accents built from several code points, and Normalisation to compare composed and decomposed forms.

- Only the first 20,000 characters are inspected.
- The full table of Unicode names is loaded the first time you use this, so the first run takes a moment longer.
- Normalisation matters when "é" is stored as one code point in one string and as "e" plus a combining accent in another: they look the same but compare as different. NFC and NFD are the two standard ways to make them match.
- Summary warns when Latin, Cyrillic or Greek letters are mixed, which can mean a look-alike (spoofed) word, and when direction controls are present.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| List | One of: Every character, Only non-ASCII, Only invisible and control characters, Each different character once, with a count | Every character |

### Hex viewer

Search name: `hex-viewer` · runs on the device · updates as you type

Shows the raw bytes of any file: the position (offset), each byte in hexadecimal, and the same bytes as text where they are printable. Use it to check a file signature, look for a byte order mark, or see why a file will not open.

1. Add a file.
2. To look further into the file, set "Start at offset" and "Bytes to show".
3. Use the Table tab to read, the Text dump tab to copy, and the File tab for the size and detected type.

- At most 1,048,576 bytes (1 MB) are shown at a time. Move the start offset to see other parts. Files of any size can be opened because only the chosen part is read.
- In the ASCII column a dot stands for any byte that is not a printable ASCII character.
- This is a viewer. Bytes cannot be edited.
- "Type from first bytes" recognises a small set of common formats (PNG, JPEG, GIF, WebP, PDF, ZIP, gzip, MP3, MP4, WOFF2).

Input:

- File: one file. Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Bytes per row | One of: 8, 16, 24, 32 | 16 |
| Start at offset | Decimal, or hex with a 0x prefix. Text. Accepts {{variables}}. | 0 |
| Bytes to show | Number, from 16 to 1048576 (bytes) | 4096 bytes |
| Uppercase hex | On or off | Off |

### Whitespace visualizer

Search name: `whitespace-visualizer` · runs on the device · updates as you type

Makes invisible characters visible: spaces show as ·, tabs as →, line endings as ↵, and unusual ones such as no-break or zero-width spaces as labels like [NBSP] and [ZWSP]. Use it when text that looks right fails to match, parse or align.

Example:

```
in:  a b	c
out: a·b→	c
```

- The "Characters found" tab counts each kind and gives the line and column of its first occurrence.
- Summary reports mixed line endings (Windows CRLF and Unix LF in one file), mixed tab and space indentation, and lines with trailing whitespace.
- A carriage return shows as ␍, so a Windows line ending appears as ␍↵.
- The marked text is for reading only. Do not copy it back as your cleaned text.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Mark ordinary spaces | On or off | On |
| Mark line endings | On or off | On |

## Regex

Test a JavaScript regular expression with live highlighting, get it explained in plain language, keep should-match and should-not-match tests, then extract, replace or split with it. Exports code for JavaScript, Python, Go, Java, PCRE and .NET, and lists construct by construct what will not work or will match differently in each of those engines. Includes a quick reference and a library of common patterns.

A regular expression (regex) is a pattern that describes text to find, such as "three digits, a dash, four digits". This screen lets you write a pattern, see what it matches in your own text as you type, have it explained in plain words, and then use it to extract, replace or split text.

1. Type the pattern in the box at the top, without the surrounding slashes. Switch flags on or off beside it: g finds every match, i ignores case, m makes ^ and $ work on each line.
2. Paste the text to test on the left. Matches are highlighted, and the Matches tab lists each one with its position and captured groups.
3. Open Explain to read what each part of the pattern means, in order.
4. Use the pattern from the Extract, Replace or Split tab.
5. Open Code to get the pattern as working code for JavaScript, Python, Go, Java, PCRE (PHP and others) or .NET (C#). Above the code, each construct in your pattern that is a problem in that language is listed with its position and what to write instead.

- Extract (the "Regex match extractor") lists every match, or one captured group from each, one per line or separated as you choose. Turn on the g flag to get all of them.
- Replace swaps each match for the text you give. Use $1 for group 1, $<name> for a named group and $& for the whole match.
- Split (the "Regex splitter") cuts the test text into pieces wherever the pattern matches.
- Escape (the "Regex escape" tool) turns literal text containing characters such as . * ? ( ) into a pattern that matches exactly that text.
- Library has ready-made patterns for emails, URLs, dates, UUIDs and more, and Reference is a cheat sheet of the syntax.
- Tests keeps a list of texts that should and should not match. They are re-checked every time the pattern changes.
- Patterns run on this browser's JavaScript engine only. No PCRE, RE2, Java or .NET engine is included, so matches for those are not computed here.
- What the Code tab does instead is read your pattern and report, for the chosen language, every construct that is known to differ. Each is marked "Will not work" (it does not compile or cannot be expressed, such as lookbehind or a backreference in Go, \p{...} in Python, or a possessive quantifier in .NET), "Behaves differently" (it compiles but can match other text or needs a recent version, such as \d and \w matching non-ASCII characters in Python and .NET, $ matching before a final line break, or a variable-length lookbehind in PCRE) or "Small difference" (such as the dot matching a carriage return). The position of each occurrence in the pattern is given.
- Covered: lookahead and lookbehind (with fixed, bounded or unbounded length), backreferences, named groups and their name rules, atomic groups and possessive quantifiers, \p{...} by kind (general category, script, script extensions, binary property), \u and \u{...} escapes, \cX, \v, \d \w \s \b, the dot, ^ and $ with and without the m flag, the y flag, [] and [^], brackets and && inside a class, v-flag class subtraction and intersection, literal braces and large repeat counts. The list is drawn from each engine's documentation; it cannot foresee everything, so test in the target language before relying on a pattern.
- Without the g flag only the first match is found, and Replace changes only the first match.
- At most 5,000 matches are listed and Split returns at most 10,000 pieces.
- A pattern that takes more than 2 seconds on the test text is stopped. This usually means nested repeats such as (a+)+, which can also freeze a real program.
- Library patterns are practical, not complete validators. The email pattern, for example, accepts common addresses but does not prove an address exists.
- The pattern, flags, tests and test text are remembered in this browser for next time (test text only up to 200,000 characters, and the first 200 tests).

Also found by searching for: Regex tester (`regex-tester`), Regex match extractor (`regex-match-extractor`), Regex splitter (`regex-splitter`), Regex escape (`regex-escape`), Regex library (`regex-library`).

## Semantic Versions

Parse versions, compare them, test ranges and work out the next version.

### Parse

Search name: `semver-parser` · runs on the device · updates as you type

Semantic versioning (semver) is the MAJOR.MINOR.PATCH numbering used by most software packages, where each part says how big a change is. This checks that a version is valid, splits it into its parts and shows what the next version would be for each kind of release.

Example:

```
in:  v2.4.1-beta.3+build.118
out: Version: 2.4.1-beta.3
Major: 2
Minor: 4
Patch: 1
Pre-release: beta.3
Build metadata: build.118
Next major: 3.0.0
Next prerelease: 2.4.1-beta.4
```

Some of the rows.

- Major goes up for breaking changes, minor for new features, patch for fixes.
- A pre-release suffix such as -beta.3 marks a version as earlier than the same version without it: 2.4.1-beta.3 comes before 2.4.1.
- Build metadata (after +) is informational and ignored when versions are compared.
- A leading "v" is accepted and dropped. If the text is not a valid version, the closest valid one is suggested.
- Rules follow the npm semver library, the same one npm and Node.js use.

| Option | What it does | Default |
|---|---|---|
| Version | Text. Accepts {{variables}}. | v2.4.1-beta.3+build.118 |
| Loose parsing | Accept forms such as =1.2.3 and 1.2.3beta. On or off | Off |

### Compare and ranges

Search name: `semver-calculator` · runs on the device · updates as you type

Compares two versions to say which is newer, and tests a list of versions against a range such as ^1.4.0 to see which ones it allows. Use it to understand what a dependency range in package.json will accept.

1. Enter two versions to compare. The Compare tab says which is newer and what kind of difference it is.
2. Enter a range and a list of versions. The Range tab says yes or no for each, and Range details spells out what the range means.
3. Next versions shows the result of each kind of release from both versions, and Sorted lists all the versions newest first.

Example:

```
in:  A 1.4.2, B 1.10.0, range ^1.4.0
out: 1.4.2 is older than 1.10.0
Difference: minor
^1.4.0 means >=1.4.0 <2.0.0-0
```

- Versions compare by number, not as text: 1.10.0 is newer than 1.4.2.
- Caret (^1.4.0) allows changes that do not alter the first non-zero number, so anything from 1.4.0 up to but not including 2.0.0. Tilde (~1.4.0) allows only patch updates: 1.4.x.
- Pre-release versions such as 2.0.0-rc.1 do not satisfy a range unless the range itself names a pre-release of the same version. This is npm's rule.
- Text that is not a strict version is read loosely where possible ("v1.2" becomes 1.2.0). The "Read as" column shows how.
- Range syntax is npm's. Other ecosystems (Python, Ruby, Cargo) write ranges differently.

| Option | What it does | Default |
|---|---|---|
| Version A | Text. Accepts {{variables}}. | 1.4.2 |
| Version B | Text. Accepts {{variables}}. | 1.10.0 |
| Range | npm style: ^1.2.3, ~1.2, >=1 <2, 1.x, 1.2.3 - 2.0.0, a \|\| b. Text. Accepts {{variables}}. | ^1.4.0 |
| Versions to test (one per line) | Text. Accepts {{variables}}. | 1.3.9 1.4.0 1.4.2 1.10.0 2.0.0-rc.1 2.0.0 |
| Pre-release name | The label used for pre-release versions in the Next versions tab, as in 2.0.0-beta.0. Text. Accepts {{variables}}. | beta |

## Timestamps

Convert Unix timestamps, dates and other time formats (RFC 2822, RFC 3339, ISO week, Excel, .NET ticks, LDAP/FILETIME) in any time zone, one at a time or in batches.

### Timestamp converter

Search name: `timestamp-converter` · runs on the device · updates as you type

A Unix timestamp is a count of seconds since 1 January 1970 UTC, used by computers to store a moment in time. This turns a timestamp into a readable date, or a date into a timestamp, and shows the same moment in every common format and in time zones around the world.

1. Paste one timestamp or date. You get every format, plus an "Around the world" tab.
2. Paste several, one per line, to get a table with one row each.
3. To convert timestamps buried in log text, set "With several lines" to "Find Unix timestamps inside the text".

Example:

```
in:  1700000000
out: ISO 8601 (UTC): 2023-11-14T22:13:20.000Z
Unix milliseconds: 1700000000000
Read as: Unix seconds (detected from the size of the number)
```

Three of the rows.

- With "Detect automatically" the unit is guessed from the size of the number, which is right for present-day dates. A millisecond value from before about 1973 would be read as seconds; set "Numbers are" to be sure.
- A date written as 2025-06-30 14:05 with no offset is taken to be in the chosen time zone. Dates in other styles, such as "30 June 2025 14:05" or 06/30/2025, are taken to be in the chosen time zone too, and a date like 03/04/2025 is read month first.
- A date that states its own offset or zone, such as 2025-06-30T14:05:00+02:00, "30 June 2025 14:05 GMT" or an email Date header, keeps it; the chosen time zone is then only used to display the result. The "Read as" row says which of the two happened.
- Type "now", "today", "tomorrow" or "yesterday" in place of a date.
- A version 1, 6 or 7 UUID, a ULID or a MongoDB ObjectId shows the time it was created. Other UUID versions hold no time.
- Log scanning only converts whole numbers of exactly 10, 13, 16 or 19 digits that fall between 2001 and 2100, so that IDs are not mistaken for times.
- Excel serial dates use the 1900 date system and hold no time zone; they are read as clock time in the chosen zone.

Input:

- Timestamps or dates, one per line: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Time zone | Used to display results and to read dates that do not state their own offset. One of: This device, UTC, Pacific/Honolulu, America/Anchorage, America/Los Angeles, America/Vancouver, America/Phoenix, America/Denver, America/Chicago, America/Mexico City, America/New York, America/Toronto, America/Bogota, America/Lima, America/Caracas, America/Halifax, America/Santiago, America/St Johns, America/Sao Paulo, America/Argentina/Buenos Aires, Atlantic/Reykjavik, Europe/London, Europe/Dublin, Europe/Lisbon, Africa/Casablanca, Africa/Lagos, Europe/Madrid, Europe/Paris, Europe/Brussels, Europe/Amsterdam, Europe/Berlin, Europe/Zurich, Europe/Rome, Europe/Vienna, Europe/Prague, Europe/Stockholm, Europe/Oslo, Europe/Copenhagen, Europe/Warsaw, Europe/Budapest, Europe/Athens, Europe/Bucharest, Europe/Helsinki, Europe/Kyiv, Africa/Cairo, Africa/Johannesburg, Asia/Jerusalem, Europe/Istanbul, Europe/Moscow, Asia/Riyadh, Africa/Nairobi, Asia/Tehran, Asia/Dubai, Asia/Kabul, Asia/Karachi, Asia/Tashkent, Asia/Kolkata, Asia/Colombo, Asia/Kathmandu, Asia/Dhaka, Asia/Yangon, Asia/Bangkok, Asia/Ho Chi Minh, Asia/Jakarta, Asia/Singapore, Asia/Kuala Lumpur, Asia/Hong Kong, Asia/Shanghai, Asia/Taipei, Asia/Manila, Australia/Perth, Asia/Seoul, Asia/Tokyo, Australia/Darwin, Australia/Adelaide, Australia/Brisbane, Australia/Sydney, Australia/Melbourne, Pacific/Guam, Pacific/Noumea, Pacific/Auckland, Pacific/Fiji, Pacific/Chatham, Pacific/Apia, Pacific/Kiritimati, Another zone (type its name) | This device |
| Zone name | Any IANA time zone name. Fixed offsets such as +05:30 work on recent browsers. Text. Accepts {{variables}}. |  |
| Numbers are | Detection goes by size: seconds, milliseconds, microseconds, WebKit, FILETIME, .NET ticks, then nanoseconds. Excel, Cocoa and Julian numbers must be chosen here. One of: Detect automatically, Unix seconds, Unix milliseconds, Unix microseconds, Unix nanoseconds, Excel serial date, .NET ticks, LDAP / Windows FILETIME, WebKit / Chrome time, Apple Cocoa seconds (since 2001), Julian date | Detect automatically |
| With several lines | Choose the second setting to paste log lines: every Unix timestamp found in the text is replaced with a readable date. One of: One timestamp per line, as a table, Find Unix timestamps inside the text (logs) | One timestamp per line, as a table |
| Extra table column | One more format to add to the table when converting several lines. One of: None, RFC 2822, RFC 3339, HTTP date, SQL datetime, ISO week date, Excel serial, .NET ticks, LDAP / FILETIME, Long form | None |
| Keep the number next to the date | On or off | Off |

### Date to Unix time

Search name: `unix-timestamp` · runs on the device · updates as you type

Pick a date and time and get its Unix timestamp (seconds since 1 January 1970 UTC) along with every other format. Leave the date empty to get the current time.

1. Choose the date and time, and the time zone that clock time is in.
2. Optionally add or subtract an amount, for example 30 days for an expiry time.
3. Copy the format you need. The first row is Unix seconds.

- With the date empty, the result is the time of the last calculation. It does not tick; change an option or run again to refresh.
- Added days and weeks are exact multiples of 24 hours, so across a daylight-saving change the clock time moves by an hour.
- "Start of that day" and "End of that day" are midnight and 23:59:59 in the chosen zone, for building date-range queries.

| Option | What it does | Default |
|---|---|---|
| Date and time | Empty means now. Date and time |  |
| The date is in | Used to display results and to read dates that do not state their own offset. One of: This device, UTC, Pacific/Honolulu, America/Anchorage, America/Los Angeles, America/Vancouver, America/Phoenix, America/Denver, America/Chicago, America/Mexico City, America/New York, America/Toronto, America/Bogota, America/Lima, America/Caracas, America/Halifax, America/Santiago, America/St Johns, America/Sao Paulo, America/Argentina/Buenos Aires, Atlantic/Reykjavik, Europe/London, Europe/Dublin, Europe/Lisbon, Africa/Casablanca, Africa/Lagos, Europe/Madrid, Europe/Paris, Europe/Brussels, Europe/Amsterdam, Europe/Berlin, Europe/Zurich, Europe/Rome, Europe/Vienna, Europe/Prague, Europe/Stockholm, Europe/Oslo, Europe/Copenhagen, Europe/Warsaw, Europe/Budapest, Europe/Athens, Europe/Bucharest, Europe/Helsinki, Europe/Kyiv, Africa/Cairo, Africa/Johannesburg, Asia/Jerusalem, Europe/Istanbul, Europe/Moscow, Asia/Riyadh, Africa/Nairobi, Asia/Tehran, Asia/Dubai, Asia/Kabul, Asia/Karachi, Asia/Tashkent, Asia/Kolkata, Asia/Colombo, Asia/Kathmandu, Asia/Dhaka, Asia/Yangon, Asia/Bangkok, Asia/Ho Chi Minh, Asia/Jakarta, Asia/Singapore, Asia/Kuala Lumpur, Asia/Hong Kong, Asia/Shanghai, Asia/Taipei, Asia/Manila, Australia/Perth, Asia/Seoul, Asia/Tokyo, Australia/Darwin, Australia/Adelaide, Australia/Brisbane, Australia/Sydney, Australia/Melbourne, Pacific/Guam, Pacific/Noumea, Pacific/Auckland, Pacific/Fiji, Pacific/Chatham, Pacific/Apia, Pacific/Kiritimati, Another zone (type its name) | This device |
| Zone name | Any IANA time zone name. Fixed offsets such as +05:30 work on recent browsers. Text. Accepts {{variables}}. |  |
| Then add | Use a negative number to subtract. Number | 0 |
| Unit | One of: Seconds, Minutes, Hours, Days, Weeks | Hours |

## URL Tools

Take URLs apart, read and build query strings, remove tracking parameters and build UTM campaign links.

### Parse URL

Search name: `url-parser` · runs on the device · updates as you type

Splits a web address into its parts: scheme, host, port, path, each query parameter and the fragment (the part after #). Use it to see what a long link really points to or to debug a redirect.

Example:

```
in:  https://api.example.com:8443/v2/users?size=large#top
out: Scheme: https
Host: api.example.com
Subdomain: api
Registrable domain: example.com
Port: 8443
Path: /v2/users
?size: large
Fragment: top
```

Main rows only.

- Only the first line is read. Paste one URL.
- If the scheme is missing (example.com/path), https:// is added and the result says so.
- Percent-encoded values are shown decoded. A username or password in the URL is shown in plain text.
- The registrable domain is worked out from a short built-in list of two-part suffixes such as co.uk and com.au. For less common suffixes (github.io, for example) the split may be wrong.
- Nothing is fetched. The URL is only read as text.

Input:

- URL: text. Type, paste, drop a file or open one.

### Parse query string

Search name: `query-string-parser` · runs on the device · updates as you type

Lists the parameters in a query string (the part of a URL after the question mark) as a decoded table and as JSON.

Example:

```
in:  https://example.com/search?q=caf%C3%A9+au+lait&tags=a&tags=b
out: {
  "q": "café au lait",
  "tags": [
    "a",
    "b"
  ]
}
```

The JSON tab.

- A plus sign is read as a space, as in web forms.
- In the JSON, a key that appears more than once, or ends in [], becomes an array. The table keeps every pair in its original order.
- Nested keys such as user[name]=Ada are not expanded: the key stays "user[name]".
- All values are text. Numbers and true/false are not converted.

Input:

- URL or query string: text. Type, paste, drop a file or open one.

### Build query string

Search name: `query-string-builder` · runs on the device · updates as you type

Builds a correctly encoded query string from a list of names and values, and attaches it to a base URL if you give one.

1. Write one parameter per line as key=value (key: value also works), or paste a JSON object.
2. Set the Base URL, or clear it to get only the query string.
3. Repeat a key on several lines to send a list, and choose how lists are written under "Repeated keys".

Example:

```
in:  q=café au lait
page=2
out: https://example.com/search?q=caf%C3%A9%20au%20lait&page=2
```

- Lines starting with # are ignored.
- Write values as plain text. Anything already percent-encoded is encoded a second time (%20 becomes %2520).
- If the base URL already has a query string, the new parameters are added after it. A #fragment on the base URL stays at the end.
- In JSON input, arrays become repeated keys and nested objects are sent as JSON text.

Input:

- Parameters: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Base URL | Text. Accepts {{variables}}. | https://example.com/search |
| Spaces as | One of: %20, + (form style) | %20 |
| Repeated keys | One of: tags=a&tags=b, tags[]=a&tags[]=b, tags[0]=a&tags[1]=b, tags=a,b | tags=a&tags=b |
| Sort keys | Puts the parameters in alphabetical order. Useful for cache keys and request signing. On or off | Off |
| Leave out empty values | On or off | Off |

### Remove tracking

Search name: `url-cleaner` · runs on the device · updates as you type

Removes the parameters that advertising and analytics systems add to links to follow clicks, such as utm_source, fbclid and gclid. Use it before sharing a link.

Example:

```
in:  https://shop.example.com/lamp?color=black&utm_source=newsletter&fbclid=abc#reviews
out: https://shop.example.com/lamp?color=black#reviews
```

- One URL per line. Lines without a ? or # are passed through unchanged.
- Removal is by parameter name from a built-in list of about 70 names and prefixes. A tracker not on the list stays; add it under "Also remove".
- The Removed tab lists what was taken out of each line.
- Tracking built into the path, and short links that redirect (bit.ly, t.co), cannot be cleaned: nothing is fetched or followed.
- A few listed names can be needed by a site. If a cleaned link stops working, add the name to "Never remove".

Input:

- URLs: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Also remove | Extra parameter names, separated by commas. Text. Accepts {{variables}}. |  |
| Never remove | Parameter names to keep even though they are on the tracking list. Text. Accepts {{variables}}. |  |
| Remove the #fragment | On or off | Off |
| Remove the whole query string | Removes every parameter except those listed under "Never remove". On or off | Off |

### UTM builder

Search name: `utm-builder` · runs on the device · updates as you type

Adds UTM parameters to a link. These are five standard labels (source, medium, campaign, term, content) that analytics tools such as Google Analytics read to report which campaign a visitor came from.

1. Enter the page the link should open.
2. Fill in Source, Medium and Campaign. The other fields are optional.
3. Copy the Campaign URL and use it in the email, advert or post.

Example:

```
in:  Page URL https://example.com/pricing, source newsletter, medium email, campaign spring_launch
out: https://example.com/pricing?utm_source=newsletter&utm_medium=email&utm_campaign=spring_launch
```

- Other parameters already on the page URL are kept, and a #fragment stays at the end.
- The Campaign ID is never lower-cased or changed.
- Anyone who sees the link can read these values. Do not put private information in them.

| Option | What it does | Default |
|---|---|---|
| Page URL | Text. Accepts {{variables}}. | https://example.com/pricing |
| Source (utm_source) | Where the traffic comes from: newsletter, google, linkedin. Text. Accepts {{variables}}. | newsletter |
| Medium (utm_medium) | The channel: email, cpc, social, referral. Text. Accepts {{variables}}. | email |
| Campaign (utm_campaign) | A name for this promotion, the same on every link that belongs to it. Text. Accepts {{variables}}. | spring_launch |
| Term (utm_term) | Text. Accepts {{variables}}. |  |
| Content (utm_content) | Text. Accepts {{variables}}. |  |
| Campaign ID (utm_id) | Text. Accepts {{variables}}. |  |
| Lowercase, spaces to underscores | Analytics tools treat Email and email as different values. On or off | On |

### Remove UTM parameters

Search name: `utm-cleaner` · runs on the device · updates as you type

Removes only the utm_ parameters from links and leaves everything else, including other trackers, in place.

Example:

```
in:  https://example.com/?id=7&utm_source=x&gclid=abc
out: https://example.com/?id=7&gclid=abc
```

- One URL per line. To also remove fbclid, gclid and similar, use Remove tracking.

Input:

- URLs: text. Type, paste, drop a file or open one.
