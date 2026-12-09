# Text

15 screens, 74 tools. [Back to the index](README.md)

- [Case Converter](#case-converter)
- [Clean and Replace](#clean-and-replace)
- [Encrypt Text](#encrypt-text)
- [Extract from Text](#extract-from-text)
- [Fancy Text](#fancy-text)
- [LaTeX Editor](#latex-editor)
- [Line Tools](#line-tools)
- [Lorem Ipsum](#lorem-ipsum)
- [Markdown Editor](#markdown-editor)
- [Markdown Tools](#markdown-tools)
- [Markdown Visualizer](#markdown-visualizer)
- [Mermaid Diagram](#mermaid-diagram)
- [Text Diff](#text-diff)
- [Text from Files](#text-from-files)
- [Text Statistics](#text-statistics)

## Case Converter

See your text in every case at once: upper, lower, title, sentence, camelCase, snake_case, kebab-case and more.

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

## Clean and Replace

Clean up messy text, find and replace, fix quotes, strip HTML and redact private details.

### Clean text

Search name: `text-cleaner` · runs on the device · updates as you type

Cleans up text copied from a web page, PDF, email or chat: removes HTML tags, hidden characters and stray spaces, with optional extra steps. Turn on only the steps you need.

Example:

```
in:  <p>Hello   "world" &amp; welcome</p>
out: Hello "world" & welcome
```

- Leave "Remove HTML tags" off for text that is not HTML but contains < and > signs, such as code or maths. Anything that looks like a tag is deleted.
- Invisible characters are a common cause of text that looks right but fails in a search, a password field or a program. Removing them also splits emoji that are built from several joined parts.
- "Remove accents" turns é into e and ü into u. Letters that are not a base letter plus an accent, such as ø or ß, are kept.
- "Join wrapped lines" turns every single line break into a space, including those in lists and addresses. Only empty lines between paragraphs are kept.
- "Remove links" deletes addresses that start with http://, https:// or www.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Remove HTML tags | On or off | On |
| Remove invisible characters | Zero-width characters, control codes and non-breaking spaces. On or off | On |
| Collapse repeated spaces | On or off | On |
| Trim each line | On or off | On |
| Remove empty lines | On or off | Off |
| Join wrapped lines | Single line breaks become spaces. Paragraph breaks stay. On or off | Off |
| Straighten quotes and dashes | Curly quotes become ' and ", long dashes become hyphens and the single ellipsis character becomes three full stops. On or off | Off |
| Normalise Unicode (NFKC) | Turns look-alike and styled characters into their plain form. On or off | Off |
| Remove accents | On or off | Off |
| Remove emoji | On or off | Off |
| Remove links | On or off | Off |

### Find and replace

Search name: `find-replace` · runs on the device · updates as you type

Replaces every occurrence of a word, phrase or pattern in a text with something else, and reports how many were changed. Leave the replacement empty to delete the matches.

1. Paste the text.
2. Type what to look for in Find and the new text in Replace with.
3. Check the count in the Result tab title, then copy the result.

Example:

```
in:  Hello world. Hello World.   (Find: world, Replace with: there)
out: Hello there. Hello there.
```

Capital letters are ignored unless "Match case" is on.

- All matches are replaced at once. There is no step-by-step confirmation.
- A regular expression is a pattern language for text. For example, with it turned on, Find (\d+)-(\d+)-(\d+) and Replace with $3/$2/$1 turns 2024-05-01 into 01/05/2024.
- In regular expression mode ^ and $ match the start and end of each line, and a $ in the replacement has a special meaning. Write $$ for a real dollar sign.
- With "Regular expression" off, the Find text is matched exactly as typed. It cannot contain a line break.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Find | Text. Accepts {{variables}}. | world |
| Replace with | Text. Accepts {{variables}}. | there |
| Regular expression | Use $1, $2 or $<name> in the replacement for captured groups. On or off | Off |
| Match case | On or off | Off |
| Whole words only | Skips matches inside a longer word, so "cat" does not match in "category". On or off | Off |
| Read \n and \t in the replacement | Typing \n in "Replace with" inserts a line break and \t a tab. Turn it off to insert those characters as typed. On or off | On |

### Smart quotes

Search name: `smart-quotes` · runs on the device · updates as you type

Switches between straight quotes, as typed on a keyboard, and curly "typographic" quotes, as used in print. Go curly for text to be published; go straight for code, data files and systems that reject special characters.

Example:

```
in:  "It's a test" -- he said...
out: “It’s a test” — he said…
```

- Opening and closing quotes are chosen from the spaces and brackets around them. Unusual cases can come out wrong, so check quotes inside quotes and measurements such as 5' 10".
- Leading apostrophes in years and a few short forms ('90s, 'em, 'tis, 'til, 'cause, rock 'n' roll) are handled. Others may get an opening quote instead.
- Going straight also converts low and angled quotes («», „“) and prime marks.
- With dashes on, going curly turns -- and --- into an em dash. Going straight turns an em dash into -- and an en dash into a single hyphen.
- Do not use the curly direction on code, HTML or JSON. It breaks the quotes those formats rely on.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Convert to | One of: Curly, Straight | Curly |
| Convert dashes too | Two hyphens become an em dash, or the reverse. On or off | On |
| Convert ellipses too | On or off | On |

### Strip HTML tags

Search name: `strip-html-tags` · runs on the device · updates as you type

Takes the tags out of HTML and leaves the readable text. Use it to get the wording of a web page or an HTML email without the markup.

Example:

```
in:  <h1>Release notes</h1>
<p>Version 2 is <strong>faster</strong> &amp; smaller.</p>
<script>track()</script>
out: Release notes

Version 2 is faster & smaller.
```

- Scripts, style sheets and the page head are removed completely, not only their tags.
- Link addresses and picture descriptions are lost. Only the visible link text stays.
- Table cells are separated by tabs, so a table can be pasted into a spreadsheet.
- With "Keep line breaks between blocks" off, the whole text comes out as one line.
- To keep headings, lists and links in a readable form, use HTML to Markdown instead.

Input:

- HTML: text (html). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Keep line breaks between blocks | On or off | On |

### Redact private details

Search name: `text-redactor` · runs on the device · updates as you type

Hides private details in a text or log file before you share it: email addresses, phone numbers, card numbers, IBANs, national ID numbers from many countries, API keys, tokens and passwords, and anything else you list. Use it on logs, support tickets and exports.

1. Paste the text, or choose a log file (large files are read in slices on this device).
2. Choose what to hide, and how: a label, a numbered placeholder that stays the same for the same value, or a mask that keeps the last digits.
3. Read the whole result before sharing it. The Summary tab counts what was hidden, not what was missed.

Example:

```
in:  user=ada@example.com key=AKIAIOSFODNN7EXAMPLE Aadhaar 2341 2341 2346
out: user=<EMAIL_1> key=<AWS_KEY_1> Aadhaar <AADHAAR_1>
```

With "A numbered placeholder". The same address gets the same placeholder everywhere in the text, so you can still follow who did what.

- Matching is by pattern. Names and postal addresses are not recognised unless you list them under "Also redact".
- Card numbers must pass the Luhn check and have a length their network uses. IBANs must pass the MOD 97 check. National ID numbers must pass their country's check digit where one is published, or match its exact format where none is (US SSN, UK National Insurance number, India PAN, Korea, UAE).
- National ID formats: India (Aadhaar, PAN), United States (SSN, ITIN), United Kingdom (National Insurance, NHS), Canada (SIN), Brazil (CPF, CNPJ), South Africa, Singapore (NRIC, FIN), Spain (DNI, NIE), Italy (codice fiscale), Netherlands (BSN), Belgium, France (NIR), Poland (PESEL), Sweden, Finland, Germany (Steuer-ID), Portugal (NIF), Ireland (PPS), Norway, China, Japan (My Number), South Korea, Mexico (CURP), Chile (RUT), Argentina (CUIT), Israel, Türkiye and the UAE.
- Secrets: private key blocks, JSON Web Tokens, AWS access keys (and secret keys next to their setting name), Google Cloud API keys and OAuth secrets, Azure storage keys, SAS signatures and Entra client secrets, GitHub, GitLab, Slack and Stripe tokens, Slack webhooks, Bearer tokens, passwords in links and values of settings such as password=, api_key= and token=.
- "Random-looking strings" also hides long mixed strings that no rule names, such as unknown API keys. It can hide IDs that are not secret; hex strings such as hashes and commit ids are left alone.
- Phone numbers are found in common formats with 7 to 15 digits. Other grouped numbers of that length can be hidden as phone numbers too. Only IPv4 addresses are found.
- Words under "Also redact" are matched anywhere, ignoring capital letters. For a pattern, write a regular expression between slashes, for example /ID-\d+/.
- "Solid blocks" and "Mask" keep the length and spacing of what was hidden, which can give away its size. A label or placeholder hides the length as well.
- Nothing is uploaded. The original is not changed or stored, and redaction cannot be undone from the result.

Input:

- Text: text. Type, paste, drop a file or open one.
- Or a log or text file: one file (.log, .txt, .text, .out, .csv, .tsv, .json, .jsonl, .ndjson, .xml, .yaml, .yml, .env, .ini, .conf, .cfg, .properties, .md, .sql, .har, text/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Email addresses | On or off | On |
| Phone numbers | On or off | On |
| Card numbers | Only numbers that pass the card checksum. On or off | On |
| IBANs | Only account numbers that pass the IBAN check. On or off | On |
| National ID numbers | Only numbers that pass the country's check digit or format rules. "All countries" skips bare 9 and 10 digit numbers (Canada SIN, Netherlands BSN, UK NHS number and others), which look like any other number: choose the country to find those. One of: None, All countries (distinctive formats), Argentina, Belgium, Brazil, Canada, Chile, China, Finland, France, Germany, India, Ireland, Israel, Italy, Japan, Mexico, Netherlands, Norway, Poland, Portugal, Singapore, South Africa, South Korea, Spain, Sweden, Türkiye, United Arab Emirates, United Kingdom, United States | All countries (distinctive formats) |
| Secrets, keys and tokens | API keys, tokens, private keys and passwords in settings and links. On or off | On |
| Random-looking strings | Long mixed strings no rule names, such as unknown keys. Can hide harmless IDs too. On or off | Off |
| IP addresses | On or off | On |
| Links | On or off | Off |
| Also redact | Text. Accepts {{variables}}. |  |
| Replace with | One of: A label such as [EMAIL], A numbered placeholder such as <EMAIL_1>, Mask, keeping the last digits, Solid blocks, My own text | A label such as [EMAIL] |
| Keep last | Letters and digits left visible at the end: 4 gives •••• •••• 2346. Spaces and dashes stay where they are. Number, from 0 to 12 (characters) | 4 characters |
| Keep first | Card numbers are often shown with the first 6 and last 4 (the PCI DSS limit). Number, from 0 to 12 (characters) | 0 characters |
| Mask character | Text. Accepts {{variables}}. | • |
| My text | Text. Accepts {{variables}}. | [REDACTED] |
| List the placeholders and what they replace | A separate tab, for your own use: do not share it with the redacted text. On or off | Off |

### Find secrets and tokens

Search name: `secret-scanner` · runs on the device · updates as you type

Scans a text, config file or log for secrets before it is shared or committed: API keys, tokens, private keys and passwords, and optionally personal data. Lists each one with its line number and a masked preview, and gives a redacted copy.

1. Paste the text or choose a file.
2. Read the Found tab: each row is one secret, with its line.
3. Rotate any real key that was found: removing it from a file does not make it safe if it was already shared.

Example:

```
in:  aws_access_key_id = AKIAIOSFODNN7EXAMPLE
out: Line 1, AWS access key ID, AKIA••••••••••••MPLE
```

- The rules are the same as in Redact private details. A rule needs a recognisable shape, so keys without one are only found with "Random-looking strings" on.
- Values are masked in the list so the list itself can be shared. Up to 5,000 findings are listed; the counts include all of them.
- Nothing is uploaded.

Input:

- Text: text. Type, paste, drop a file or open one.
- Or a log or text file: one file (.log, .txt, .text, .out, .csv, .tsv, .json, .jsonl, .ndjson, .xml, .yaml, .yml, .env, .ini, .conf, .cfg, .properties, .md, .sql, .har, text/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Random-looking strings | Long mixed strings no rule names. Can list harmless IDs too. On or off | On |
| Personal data too | Email addresses, card numbers, IBANs and national ID numbers. On or off | Off |

## Encrypt Text

Lock text with a passphrase using AES-256-GCM, and unlock it again. Nothing leaves this device.

### Encrypt

Search name: `encrypt-text` · runs on the device · updates as you type

Turns text into a scrambled block that can only be read again with the passphrase you choose. Use it to send a private note over email or chat, or to keep one in a place others can see.

1. Type or paste the text to protect.
2. Enter a passphrase. Several unrelated words are stronger and easier to remember than one short password.
3. Copy the encrypted block and send or store it.
4. Give the passphrase to the reader by a different route, for example in person or by phone. They paste the block into Decrypt.

- There is no recovery. If the passphrase is lost, the text cannot be read by anyone.
- The protection is only as strong as the passphrase. The Details tab estimates how long guessing it would take.
- The block changes every time the tool runs, even for the same text and passphrase. Every version decrypts correctly.
- The block is about a third longer than the text plus 60 bytes of overhead. It reveals the length of the text but nothing else about it.
- The method is AES-256-GCM, a standard cipher that also detects any change to the block. The Format tab documents the layout so other software can decrypt it.
- Key derivation is how the passphrase becomes the key. The default is Argon2id with the parameters OWASP recommends (19 MiB of memory, 2 passes, 1 lane). It makes every guess need that much memory, which takes away most of the advantage of graphics cards. PBKDF2-HMAC-SHA-256 at 600,000 rounds is offered for readers who only have PBKDF2.
- The block records which key derivation was used and its parameters: after the 4-byte mark "DVY2" come 1 byte for the function (2 = Argon2id, 1 = PBKDF2), 1 byte lanes, 2 reserved bytes, 4 bytes passes or rounds, 4 bytes memory in KiB, the 16-byte salt, the 12-byte nonce, then the ciphertext and tag. Those first 32 bytes are authenticated, so the settings cannot be weakened in transit. Decrypt reads them; there is nothing to choose.
- Blocks made before this format ("DVY1", starting "RFZZMQ", PBKDF2 only) still decrypt.

Input:

- Text to protect: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Passphrase | Not stored with the result. Without it the text cannot be recovered. Text. Accepts {{variables}}. |  |
| Key derivation | How the passphrase becomes the key. More memory and passes make each guess slower for an attacker and decryption a little slower for the reader. The choice is stored in the block. One of: Argon2id, 19 MiB, 2 passes (OWASP recommendation), Argon2id, 64 MiB, 3 passes (stronger, slower), Argon2id, 256 MiB, 3 passes (strongest; needs a device with spare memory), PBKDF2-SHA-256, 600,000 rounds (for older versions and other tools) | Argon2id, 19 MiB, 2 passes (OWASP recommendation) |
| Wrap lines at 64 characters | Breaks the block into short lines so it fits in an email or a printed page. Decrypt ignores the line breaks. On or off | Off |

### Decrypt

Search name: `decrypt-text` · runs on the device · updates as you type

Turns a block made by Encrypt back into the original text. You need the exact passphrase that was used to encrypt it.

1. Paste the whole encrypted block. It starts with "RFZZMg" (or "RFZZMQ" for blocks made by older versions).
2. Enter the passphrase. Capital letters and spaces matter.

- Only blocks made by this tool are read. Text encrypted by other programs is not supported.
- A wrong passphrase and a damaged or shortened block give the same error. The tool cannot tell which it is.
- Spaces and line breaks added to the block by an email program do not matter. Missing or changed characters do.
- There is no limit on attempts and no way to recover a forgotten passphrase.
- The key derivation (Argon2id or PBKDF2) and its settings are read from the block. A block made with a large Argon2id memory setting needs that much free memory here; a phone may not manage 256 MiB.

Input:

- Encrypted text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Passphrase | Not stored with the result. Without it the text cannot be recovered. Text. Accepts {{variables}}. |  |

## Extract from Text

Pull email addresses, links, phone numbers, numbers, hashtags and mentions out of any text.

### Email addresses

Search name: `extract-emails` · runs on the device · updates as you type

Finds every email address in a block of text and lists them, one per line. Use it to collect addresses from a pasted email thread, a web page or a log.

Example:

```
in:  Write to Ada <ada@example.com> or sales@shop.example.co.uk.
out: ada@example.com
sales@shop.example.co.uk
```

- Addresses that differ only in capital letters count as one when "Remove duplicates" is on. The first spelling found is kept.
- Only the address is taken, not a name written beside it.
- An address is matched by its shape. The tool does not check that the mailbox exists.
- The Counts tab shows how many times each value was found, and can be downloaded as CSV (a spreadsheet file).

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Remove duplicates | On or off | On |
| Sort the list | On or off | Off |
| Separate with | What goes between the items in the list. One of: New line, Comma, Semicolon | New line |

### Links

Search name: `extract-urls` · runs on the device · updates as you type

Finds every web address (URL) in a block of text and lists them. Use it to pull the links out of an article, an email or a chat export.

Example:

```
in:  Docs: https://example.com/docs?id=7, mirror at www.example.org.
out: https://example.com/docs?id=7
www.example.org
```

- A link must start with http://, https://, ftp:// or www. A bare name such as example.com is not picked up.
- Punctuation at the very end of a link (full stop, comma, closing bracket) is left off, so an address that really ends in one of those loses it.
- Links are compared exactly, so http://Example.com and http://example.com are listed separately.
- The Counts tab shows how many times each value was found, and can be downloaded as CSV (a spreadsheet file).

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Remove duplicates | On or off | On |
| Sort the list | On or off | Off |
| Separate with | What goes between the items in the list. One of: New line, Comma, Semicolon | New line |

### Phone numbers

Search name: `extract-phone-numbers` · runs on the device · updates as you type

Finds phone numbers written in common formats: with a country code, an area code in brackets, and spaces, dots or hyphens between the groups. Use it to collect contact numbers from pasted text.

Example:

```
in:  Call +44 20 7946 0958 or (415) 555-0132 by 2024-05-01.
out: +44 20 7946 0958
(415) 555-0132
```

- A match needs 7 to 15 digits in total. Dates written as 2024-05-01 are skipped, and digits inside links are ignored.
- This is a pattern match, not a check against real numbering plans. Other long numbers written in groups, such as order or card numbers, can be listed too, and unusual formats can be missed.
- Numbers are listed as written. The same number in two formats appears twice.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Remove duplicates | On or off | On |
| Sort the list | On or off | Off |
| Separate with | What goes between the items in the list. One of: New line, Comma, Semicolon | New line |

### Numbers

Search name: `extract-numbers` · runs on the device · updates as you type

Lists every number in the text and adds them up. Use it to total the figures in a message or to pull values out of a report.

Example:

```
in:  Order 1,204 units at 19.99 each, minus 5% is -1203.5 total.
out: 1,204
19.99
5
-1203.5
```

The Totals tab shows count 4, sum 25.49, smallest -1,203.5 and largest 1,204.

- A full stop is read as the decimal point and a comma as a thousands separator. Numbers written the other way round (1.204,50) are split into pieces.
- Scientific notation such as 1.5e3 is read as one number.
- "Whole numbers only" lists a number only when it has no fractional part. A decimal such as 19.99 or -1203.5 is skipped as a whole; its digits are not listed as separate numbers.
- A minus sign counts only when it is not attached to a letter or digit before it, so the 5 in "item-5" stays positive.
- Digits inside words, dates and phone numbers are listed as numbers too.
- "Remove duplicates" and "Sort the list" change the list only. The totals always use every number found.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Whole numbers only | Lists only numbers with no fractional part, such as 42, -7 and 1,204. A decimal such as 19.99 is skipped entirely, and so is left out of the totals. On or off | Off |
| Read 1,204 as one number | Treats a comma followed by exactly three digits as a thousands separator. Turn it off for comma-separated lists such as 100,200,300. On or off | On |
| Keep minus signs | On or off | On |
| Remove duplicates | On or off | Off |
| Sort the list | On or off | Off |
| Separate with | What goes between the items in the list. One of: New line, Comma, Semicolon | New line |

### Hashtags

Search name: `extract-hashtags` · runs on the device · updates as you type

Lists the hashtags in a piece of text. A hashtag is a # sign followed by letters, digits or underscores, as used on social networks.

Example:

```
in:  Notes from the #launch! #v2 #2024 and issue #15
out: #launch
#v2
```

Tags made only of digits, such as #2024 and #15, are left out.

- Letters from any alphabet are accepted. A tag ends at the first space, hyphen or other punctuation mark.
- Tags that differ only in capital letters count as one when "Remove duplicates" is on.
- A # that directly follows a letter, digit, & or / is ignored, which skips most links and HTML codes.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Remove duplicates | On or off | On |
| Sort the list | On or off | Off |
| Separate with | What goes between the items in the list. One of: New line, Comma, Semicolon | New line |

### Mentions

Search name: `extract-mentions` · runs on the device · updates as you type

Lists the @mentions in a piece of text: an @ sign followed by a user name, as used on social networks and chat apps.

Example:

```
in:  Thanks @maya_dev and @sam.lee! Mail hello@example.com.
out: @maya_dev
@sam.lee
```

The email address is not mistaken for a mention.

- User names may contain English letters, digits, underscores, dots and hyphens. A dot or hyphen at the end is left off.
- Names in other alphabets are not matched.
- Mentions that differ only in capital letters count as one when "Remove duplicates" is on.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Remove duplicates | On or off | On |
| Sort the list | On or off | Off |
| Separate with | What goes between the items in the list. One of: New line, Comma, Semicolon | New line |

### Markdown links

Search name: `markdown-link-extractor` · runs on the device · updates as you type

Reads a Markdown document and lists every link and picture in it with its text, address and title. Markdown is a plain-text way of writing formatted documents, common for README files and notes. Use this to check or collect the links in a document.

Example:

```
in:  See [the guide](https://example.com/guide "Guide") and ![logo](img/logo.png).
out: link   the guide  https://example.com/guide  Guide
image  logo       img/logo.png
```

- The Type column says "link" for [text](address) and reference-style links, "image" for pictures, and "autolink" for a bare address such as https://example.com or one written in angle brackets.
- Links inside code blocks are not listed, because Markdown does not treat them as links.
- The Addresses tab holds the addresses alone, one per line.

Input:

- Markdown: text (markdown). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Include images | On or off | On |
| Remove duplicate addresses | Keeps only the first link or picture for each address. On or off | Off |

## Fancy Text

Write in bold, italic, cursive, bubble and other Unicode letter styles, or turn styled text back to plain.

### All styles

Search name: `fancy-text-generator` · runs on the device · updates as you type

Shows your text in 24 letter styles at once, such as bold, italic, cursive, bubble and upside down. Hover a row to copy that version and paste it where ordinary formatting is not available.

- These are separate Unicode characters, not formatting, so the look survives when pasted into a social profile, a post or a chat that has no bold or italic button.
- Screen readers may skip the styled letters or read them one at a time, and search does not find them. Avoid them for important information.
- Only the English letters A to Z are changed. Accented letters, other alphabets and punctuation stay as they are. Digits change only in the styles that have their own digits.
- A device without a font for a style shows empty boxes instead. Check how the text looks where you post it.

Input:

- Text: text. Type, paste, drop a file or open one.

### Bold

Search name: `bold-text-generator` · runs on the device · updates as you type

Writes your text in bold letters that stay bold when pasted into places with no formatting, such as a social media profile or post.

Example:

```
in:  Hello World 123
out: 𝗛𝗲𝗹𝗹𝗼 𝗪𝗼𝗿𝗹𝗱 𝟭𝟮𝟯
```

- These are separate Unicode characters, not formatting, so the look survives when pasted into a social profile, a post or a chat that has no bold or italic button.
- Only the English letters A to Z are changed. Accented letters, other alphabets and punctuation stay as they are.
- Digits become bold in the two plain bold styles. The bold italic styles leave digits unchanged.
- Screen readers may skip the styled letters or read them one at a time, and search does not find them. Avoid them for important information.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Style | One of: Bold (sans), Bold (serif), Bold italic (sans), Bold italic (serif) | Bold (sans) |

### Italic

Search name: `italic-text-generator` · runs on the device · updates as you type

Writes your text in slanted letters that stay italic when pasted into places with no formatting, such as a social media profile or post.

Example:

```
in:  Hello
out: 𝘏𝘦𝘭𝘭𝘰
```

- These are separate Unicode characters, not formatting, so the look survives when pasted into a social profile, a post or a chat that has no bold or italic button.
- Only the English letters A to Z are changed. Accented letters, other alphabets and punctuation stay as they are. Digits are unchanged, because Unicode has no italic digits.
- Screen readers may skip the styled letters or read them one at a time, and search does not find them. Avoid them for important information.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Style | One of: Italic (sans), Italic (serif), Bold italic (sans), Bold italic (serif) | Italic (sans) |

### Cursive

Search name: `cursive-text-generator` · runs on the device · updates as you type

Writes your text in flowing, handwriting-style letters that can be pasted anywhere text is accepted.

Example:

```
in:  Hello
out: ℋℯ𝓁𝓁ℴ
```

- These are separate Unicode characters, not formatting, so the look survives when pasted into a social profile, a post or a chat that has no bold or italic button.
- Only the English letters A to Z are changed. Accented letters, other alphabets and punctuation stay as they are. Digits are unchanged.
- The letters do not join up as real handwriting does, and they are hard to read in long passages.
- Screen readers may skip the styled letters or read them one at a time, and search does not find them. Avoid them for important information.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Style | One of: Cursive, Cursive bold | Cursive |

### Bubble

Search name: `bubble-text` · runs on the device · updates as you type

Puts each letter inside a circle or a square. Use it for headings and short labels in posts and profiles.

Example:

```
in:  Hello 10
out: Ⓗⓔⓛⓛⓞ ①⓪
```

- Only the plain Bubble style has lower-case letters. The filled and squared styles turn everything into capitals.
- Digits are circled in the two Bubble styles and left as they are in the two Squared styles.
- Some apps draw a few of the filled squared letters (A, B, O and P) as coloured emoji.
- Only the English letters A to Z are changed. Accented letters, other alphabets and punctuation stay as they are.
- Screen readers may skip the styled letters or read them one at a time, and search does not find them. Avoid them for important information.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Style | One of: Bubble, Bubble (filled), Squared, Squared (filled) | Bubble |

### Small caps

Search name: `small-caps-text` · runs on the device · updates as you type

Replaces lower-case letters with small capital letters, the height of a lower-case letter. Capitals and digits stay as typed.

Example:

```
in:  Hello World 123
out: Hᴇʟʟᴏ Wᴏʀʟᴅ 123
```

- Unicode has no small capital for x, so it stays an ordinary x, and q uses a look-alike letter.
- Turning the text back to plain gives lower-case letters.
- These are separate Unicode characters, not formatting, so the look survives when pasted into a social profile, a post or a chat that has no bold or italic button.
- Screen readers may skip the styled letters or read them one at a time, and search does not find them. Avoid them for important information.

Input:

- Text: text. Type, paste, drop a file or open one.

### Strikethrough

Search name: `strikethrough-text` · runs on the device · updates as you type

Draws a line through or under your text so it looks crossed out or underlined, even where no formatting is available.

Example:

```
in:  Hello
out: H̶e̶l̶l̶o̶
```

- The letters stay the same. An invisible "combining" mark is added after every character, spaces included, and draws the line.
- The result has twice as many characters as the original, which matters where there is a length limit.
- How even the line looks depends on the font. In some apps it is broken or sits off-centre.
- Works with any alphabet. Use "Back to plain text" to remove the marks.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Style | One of: Strikethrough, Slashed, Underline, Double underline | Strikethrough |

### Upside down

Search name: `upside-down-text` · runs on the device · updates as you type

Turns text upside down so it reads correctly when the screen is rotated half a turn. Each line is written backwards using look-alike characters for the rotated letters.

Example:

```
in:  Hello World 123
out: ƐᄅƖ plɹoM ollǝH
```

- There are no real upside-down letters in Unicode. Look-alikes from other alphabets are used, so some letters are closer matches than others.
- English letters, digits and common punctuation are flipped. Anything else is kept as it is, in its reversed position.
- Each line is flipped separately, so the lines stay in the same order from top to bottom.
- Screen readers may skip the styled letters or read them one at a time, and search does not find them. Avoid them for important information.

Input:

- Text: text. Type, paste, drop a file or open one.

### Back to plain text

Search name: `fancy-to-plain-text` · runs on the device · updates as you type

Turns styled text, such as bold, cursive, bubble or upside-down letters, back into ordinary letters and digits. Use it to make text copied from a social profile searchable, readable by a screen reader or safe to paste into a form.

Example:

```
in:  𝓗𝓮𝓵𝓵𝓸 𝓦𝓸𝓻𝓵𝓭 ⓘⓝ ⓑⓤⓑⓑⓛⓔⓢ
out: Hello World in bubbles
```

- Strikethrough, slash and underline marks are removed.
- Styles that have only capitals (filled bubbles, squared) come back as capitals, and small caps come back as lower case. The original capitalisation cannot be recovered.
- Upside-down text is recognised when at least one in ten of its letters is a flipped look-alike. Short or mixed text can be missed; choose "Flip back" to force it.
- With "Flip back" every line is reversed, so use it only on text that really is upside down.
- Accents, emoji and other alphabets are left alone.

Input:

- Styled text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Upside-down text | Detect decides from the text. Flip back always reverses and un-flips it. Leave never does. One of: Detect, Flip back, Leave | Detect |

## LaTeX Editor

Write LaTeX with two engines. Preview engine (fast, common LaTeX): latex.js on this device, live as you type, with a PDF download printed by the browser engine. Full TeX engine: Tectonic on the Devvy backend, real TeX with every package, a log with clickable errors and the compiled PDF.

A LaTeX editor with a preview. LaTeX is a typesetting language used for scientific papers, theses and anything with a lot of mathematics: you write text with commands such as \section{...} and formulas between dollar signs, and it produces a laid-out document. The screen has two engines. The Preview engine redraws the page on this device as you type. The Full TeX engine builds the real PDF on the Devvy backend.

1. Type or paste LaTeX on the left, open a .tex file, or press Sample for a starting document.
2. Watch the Preview engine on the right while you write. It is a quick approximation of the page.
3. Press Compile (Ctrl/Cmd+Enter) to build the PDF with the Full TeX engine. It appears on the right and can be downloaded.
4. If the build fails, the Log lists the problems. Click one to jump to its line in the editor.
5. If the document reads other files (pictures, a .bib bibliography, a .sty style file), attach them with the paperclip button before compiling.

- The Preview engine is latex.js, not real TeX. It covers common LaTeX and does not run packages. Unsupported document classes are shown in the article style, and items it leaves out, such as the bibliography, are named in the toolbar after "not shown".
- When the Preview engine cannot read the document it says why and shows the text and formulas only. The document may still compile correctly with the Full TeX engine.
- The Full TeX engine is Tectonic running on the Devvy backend. Compile sends the source and the attached files there. If the backend is not running or has no TeX engine, only the preview is available.
- The first compile can take a minute or two while Tectonic downloads the TeX files it needs. Later compiles are much faster.
- Shell commands inside the document are turned off, so packages that run external programs do not work.
- "Download PDF (preview engine)" prints the preview through the backend browser engine. It sends the previewed document to the backend, and needs the backend but not TeX, and it looks like the preview, not like a real TeX build.
- Attached files are not saved with the document. Attach them again after reopening the screen.
- The source is saved on this device as you type. Use Save to write it to a .tex file.

Also found by searching for: LaTeX editor (`latex-editor`).

## Line Tools

Sort, reverse, shuffle, number, de-duplicate and tidy lines of text, and compare two lists.

### Sort lines

Search name: `sort-lines` · runs on the device · updates as you type

Puts the lines of a list in order: alphabetical, by number or by length. Use it to tidy a list of names, files or values.

Example:

```
in:  pear
Apple
banana 10
banana 9
apple
out: Apple
apple
banana 10
banana 9
pear
```

A to Z compares character by character, so "banana 10" comes before "banana 9". Choose Natural to put 9 before 10.

- A to Z and Z to A compare the raw characters. Accented letters sort after z, and with "Ignore case" off all capital letters come before all lower-case ones.
- "By first number in the line" uses the first number found anywhere in each line. Lines with no number go to the end.
- Spaces at the start of a line count, so indented lines sort first. Trim the lines first if that is not wanted.
- Lines that compare as equal keep their original order.

Input:

- Lines: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Order | One of: A to Z, Z to A, Natural (file2 before file10), By first number in the line, Shortest first, Longest first | A to Z |
| Ignore case | Treats capital and lower-case letters as the same when sorting and when removing duplicates. It has no effect on the number and length orders. On or off | On |
| Remove duplicates | Keeps the first copy of each line. Lines must match exactly, including spaces; capital letters are ignored when "Ignore case" is on. On or off | Off |
| Drop empty lines | On or off | On |

### Reverse lines

Search name: `reverse-lines` · runs on the device · updates as you type

Turns the order of the lines upside down: the last line becomes the first. The text inside each line is not changed.

Example:

```
in:  first
second
third
out: third
second
first
```

- Empty lines are kept. If the text ends with a line break, the result starts with an empty line.

Input:

- Lines: text. Type, paste, drop a file or open one.

### Shuffle lines

Search name: `shuffle-lines` · runs on the device · updates as you type

Puts the lines in a random order. Use it to draw a running order, pick names from a list or mix up test data.

- With no seed the order is new on every run, including each time you edit the text.
- A seed is any word or number. The same seed with the same lines always gives the same order, so a draw can be repeated or checked by someone else.
- The shuffle is fair for everyday use but is not made for security purposes such as lotteries with money at stake.

Input:

- Lines: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Seed | The same seed always gives the same order. Text. Accepts {{variables}}. |  |
| Drop empty lines | On or off | On |

### Remove duplicate lines

Search name: `remove-duplicate-lines` · runs on the device · updates as you type

Removes lines that appear more than once and keeps one copy of each. The remaining lines stay in their original order.

Example:

```
in:  pear
apple
Apple
pear
out: pear
apple
Apple
```

Turn on "Ignore case" to treat apple and Apple as the same line.

- Duplicates are found anywhere in the text, not only on neighbouring lines.
- The kept line is written exactly as it was, including its own spacing and capital letters.

Input:

- Lines: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Ignore case | On or off | Off |
| Ignore spaces at line ends | Lines that differ only by spaces or tabs at the start or end count as the same. On or off | On |
| Keep | Which copy stays, and so where the line ends up in the result. One of: First copy, Last copy | First copy |
| Leave empty lines alone | Keeps every empty line. Turn it off to keep only the first one. On or off | On |

### Remove empty lines

Search name: `remove-empty-lines` · runs on the device · updates as you type

Deletes the blank lines from a text so every remaining line follows directly on the one before.

Example:

```
in:  pear

apple


fig
out: pear
apple
fig
```

- This also removes the gaps between paragraphs. To keep one empty line between blocks, use "Remove extra spaces" instead.

Input:

- Lines: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Also remove lines with only spaces | On or off | On |

### Add line numbers

Search name: `line-numbers` · runs on the device · updates as you type

Puts a number in front of every line, or takes existing numbers off. Use it to number a list, or to clean up text copied from a numbered listing.

Example:

```
in:  pear
apple
fig
out: 1. pear
2. apple
3. fig
```

- Remove strips a leading number only when it is followed by a dot, bracket, colon, hyphen, bar or tab. A line such as "2024 report" is left alone.
- Remove also takes off real content that looks like a number, for example the "3." at the start of "3. Results".
- "Count by" can be negative to count down. A value of 0 is treated as 1.

Input:

- Lines: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Action | One of: Add, Remove | Add |
| Start at | Number | 1 |
| Count by | Number | 1 |
| After the number | One of: Dot and space (1. ), Bracket (1) ), Colon (1: ), Bar (1 \| ), Tab, Space | Dot and space (1. ) |
| Line the numbers up | Adds spaces in front of shorter numbers so that 9 and 10 end in the same column. On or off | On |
| Do not number empty lines | Empty lines stay empty and do not use up a number. On or off | Off |

### Trim white space

Search name: `trim-whitespace` · runs on the device · updates as you type

Removes spaces and tabs from the start and end of every line. Use it on text copied from a PDF, an email or a spreadsheet where stray spaces cause trouble.

Example:

```
in:    fig  
	pear
out: fig
pear
```

- Trimming the start removes indentation, which changes the meaning of code and of nested lists.
- Spaces between words are not touched. Use "Remove extra spaces" for those.
- Other invisible space characters, such as non-breaking spaces, are removed at the line ends too.

Input:

- Lines: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Trim | One of: Both ends, Start, End | Both ends |
| Remove empty lines at the top and bottom | On or off | On |

### Remove extra spaces

Search name: `remove-extra-spaces` · runs on the device · updates as you type

Replaces every run of spaces and tabs with a single space. Use it to fix text with double spaces after full stops or columns padded with spaces.

Example:

```
in:  kiwi   and    lime
out: kiwi and lime
```

- Every tab becomes a space, including a single one, so tab-separated columns are lost.
- Indentation at the start of lines is reduced to one space, or removed when "Trim each line" is on.

Input:

- Lines: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Trim each line | On or off | On |
| Allow one empty line at most | Two or more empty lines in a row become one, so paragraphs stay apart. On or off | On |

### Compare two lists

Search name: `compare-lists` · runs on the device · updates as you type

Compares two lists, one item per line, and sorts every item into "only in A", "only in B" and "in both". Use it to find which users are missing from an export, which SKUs were added, or which emails are on both lists.

1. Paste the first list into List A and the second into List B.
2. Turn on "Ignore case" or "Ignore spaces at line ends" if the lists were typed by people.
3. Choose what to show, or keep "Everything" to see all four groups with their counts.

Example:

```
in:  A: apple, Pear, kiwi
B: pear, plum
out: Only in A: apple, kiwi · Only in B: plum · In both: Pear
```

With "Ignore case" on, Pear and pear count as the same item; the spelling from list A is shown.

- Each list is de-duplicated first, so an item that appears twice is counted once.
- Items keep the order in which they first appear.
- Empty lines are ignored.

Input:

- List A: text. Type, paste, drop a file or open one.
- List B: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Show | One of: Everything, Only in A, Only in B, In both, All items (union) | Everything |
| Ignore case | On or off | On |
| Ignore spaces at line ends | On or off | On |

## Lorem Ipsum

Placeholder text by the paragraph, sentence, word or list item.

Search name: `lorem-ipsum` · runs on the device · updates as you type

Makes placeholder text: nonsense Latin words used to fill a page design before the real writing exists. Choose paragraphs, sentences, single words or list items.

- The text is random and changes each time an option changes. Enter a seed to get the same text again.
- The most you can make is 500 paragraphs, sentences or list items, or 20,000 words. Larger counts are cut to these limits.
- HTML wraps each paragraph in <p> tags and puts list items in a <ul> list. Markdown adds a "- " in front of list items; paragraphs, sentences and words look the same as plain text.
- Sentences have 6 to 16 words and paragraphs have 4 to 7 sentences.

| Option | What it does | Default |
|---|---|---|
| Make | One of: Paragraphs, Sentences, Words, List items | Paragraphs |
| How many | Number, from 1 to 20000 | 3 |
| Format | One of: Plain text, HTML, Markdown | Plain text |
| Start with "Lorem ipsum dolor sit amet" | On or off | On |
| Seed | The same seed always gives the same text. Text. Accepts {{variables}}. |  |

## Markdown Editor

Write Markdown with a live preview beside it. Export the result as HTML or keep the Markdown file.

A writing screen for Markdown, a plain-text way of writing formatted documents (# for a heading, **bold**, - for a list). You type on the left and see the finished page on the right as you go. "Markdown editor" opens it for writing; "Markdown preview" is the same screen used as a viewer: open or paste a .md file such as a README and switch to Preview to read it.

1. Type in the left pane, or open a file with the folder button (Ctrl/Cmd+O). You can also drop a .md or text file on the editor.
2. Use the toolbar above the editor for bold, headings, lists, links, tables and code blocks if you do not know the Markdown signs. For bold, italic, strikethrough and inline code, pressing the button again removes it.
3. Choose Editor, Split or Preview to show one pane or both.
4. Save the Markdown file (Ctrl/Cmd+S), or use Copy HTML, Export HTML or Export PDF for the finished page.

- The text is saved on this device as you type and is there when you come back. That is separate from saving to a file: a dot beside the file name marks changes not yet written to the file.
- In browsers that cannot write to files directly, Save becomes Download and gives you a copy.
- The preview supports GitHub-style tables, task lists, strikethrough, footnotes and coloured code. Scripts and unsafe HTML in the document are not run.
- Mermaid diagrams: a fenced code block that starts with ```mermaid is drawn as a diagram in the preview and in Copy HTML, Export HTML and Export PDF (as inline SVG, so it stays a vector drawing). If the diagram text has a mistake, a box with the error message and the source appears in its place and the rest of the page is unaffected. The Mermaid library is loaded the first time a document needs it. The Mermaid diagram screen has templates for each diagram type.
- "Line breaks" makes every line break start a new line, as chat apps do. Standard Markdown joins lines inside a paragraph.
- Dropping a picture on the editor puts it inside the document at the cursor, as a long block of encoded text. A picture of 1.5 MB or more is first scaled down on this device so it stays a reasonable size, and a line above the editor says so. To keep a large picture at full quality, link to it by address instead.
- A dropped file that is neither text nor a picture, such as a PDF or a zip file, is refused and the document is left as it was.
- Export PDF is printed by the Devvy backend when it is running, which sends the document to it. Writing, the preview and the other exports stay on this device. Otherwise it is drawn on this device with a simpler layout, and characters outside Latin, Greek and Cyrillic show as "?".
- Copy HTML gives only the body of the page. Export HTML gives a complete file with styles that opens on its own.
- Paste, Sample and New replace the whole document, after asking if there are unsaved changes.
- Shortcuts in the editor: Ctrl/Cmd+B bold, I italic, K link, E inline code, Shift+X strikethrough.

Also found by searching for: Markdown editor (`markdown-editor`), Markdown preview (`markdown-preview`).

## Markdown Tools

Convert Markdown to HTML or PDF, turn HTML into Markdown, tidy a document and build a table of contents.

### Markdown to HTML

Search name: `markdown-to-html` · runs on the device · updates as you type

Turns Markdown into HTML, the language of web pages. Markdown is a plain-text way of writing formatted documents: # for headings, * for emphasis, - for lists. Use this to publish notes or a README on a website or paste them into an email tool or CMS.

Example:

```
in:  # Hello

Some **bold** text.
out: <h1 id="hello">Hello</h1>
<p>Some <strong>bold</strong> text.</p>
```

- By default the result is a fragment to paste into an existing page. Turn on "Whole page with styles" for a file that opens on its own in a browser.
- The Preview tab always shows the styled page, whichever form the HTML tab holds.
- Code colours need the stylesheet from the whole-page option, or highlight.js styles on your own page. Only code blocks that name a known language are coloured.
- The page title is taken from the first heading.
- Mermaid diagrams: a fenced code block whose language is mermaid (flowchart, sequence, class, state, ER, Gantt, pie and the other Mermaid types) is drawn and placed in the HTML as an inline SVG, so the page needs no script to show it. If the diagram text has a mistake, a box with Mermaid's error message and the source appears in its place. The Mermaid library is loaded the first time a document contains such a block.

Input:

- Markdown: text (markdown). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Whole page with styles | Adds <html>, <head> and a small stylesheet so the file opens on its own. On or off | Off |
| GitHub extras (tables, task lists, footnotes) | Also covers ~~strikethrough~~ and plain web addresses becoming links. Turn it off for strict original Markdown. On or off | On |
| Colour code blocks | Adds highlight.js classes. The whole-page option includes the colours. On or off | On |
| Heading anchors | GitHub-style id on each heading, so #links work. On or off | On |
| Single line breaks become <br> | Normally a single line break inside a paragraph is ignored. Turn this on to keep each one as a new line, as chat apps do. On or off | Off |
| Remove scripts and unsafe HTML | Markdown may contain raw HTML. Leave this on unless you wrote the document yourself and need that HTML kept. On or off | On |
| Draw Mermaid diagrams | A code block marked ```mermaid is replaced by its diagram as inline SVG. Turn it off to keep the block as code, for a site that draws Mermaid itself. On or off | On |

### HTML to Markdown

Search name: `html-to-markdown` · runs on the device · updates as you type

Turns HTML, the code behind a web page, into Markdown, a plain-text format that is easy to read and edit. Use it to move content from a website or a rich-text editor into a README, a wiki or a notes app.

Example:

```
in:  <h1>Release 2.0</h1>
<p>The <strong>fastest</strong> version yet.</p>
out: # Release 2.0

The **fastest** version yet.
```

- Headings, bold, italics, strikethrough, links, pictures, lists, task lists, quotes, code and tables are converted.
- Layout and styling (colours, fonts, columns, alignment) have no Markdown form and are dropped. Scripts and style blocks are removed.
- Tables become Markdown tables with the first row as the header. Merged cells are not supported and line breaks inside a cell become spaces.
- Paste the HTML source, not the page address. This tool does not fetch pages.

Input:

- HTML: text (html). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Headings | One of: # Title, Underlined | # Title |
| Bullets | One of: -, *, + | - |
| Italics | One of: _text_, *text* | _text_ |
| Code blocks | Fenced puts ``` on the lines before and after the code. Indented starts each code line with four spaces. One of: Fenced, Indented | Fenced |
| Links | Inline writes the address next to the text: [text](address). Reference writes [text][1] and lists the addresses at the end. One of: Inline, Reference | Inline |

### Format Markdown

Search name: `markdown-formatter` · runs on the device · updates as you type

Tidies a Markdown document without changing what it says: consistent headings, list markers, spacing and aligned tables. It uses Prettier, a widely used code formatter. Use it before committing a README or sharing notes.

Example:

```
in:  ##Getting started
* Install the app
* Open a file
out: ## Getting started

- Install the app
- Open a file
```

- Code inside fenced blocks marked as JS, TS, CSS, HTML, JSON or YAML is reformatted too. Code in other languages is left as written.
- Underlined headings are rewritten in the # style, and emphasis written with * becomes _.
- With "Repair common slips first" off, text that is not valid Markdown, such as "##Title", is kept as ordinary text.

Input:

- Markdown: text (markdown). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Bullets | One of: -, *, + | - |
| Numbered lists | Both show as 1, 2, 3 when rendered. Writing 1. on every line keeps later changes to the list small. One of: 1. 2. 3., 1. 1. 1. | 1. 2. 3. |
| Long lines | One of: Leave as written, Wrap at the line width, One line per paragraph | Leave as written |
| Line width | Number, from 20 to 400 (chars) | 80 chars |
| Repair common slips first | For example "##Title" without a space, or a list that starts right under a paragraph. Prettier keeps such text as it is. On or off | On |

### Table of contents

Search name: `markdown-toc` · runs on the device · updates as you type

Builds a table of contents from the headings of a Markdown document, as a nested list you paste near the top of the file. Each entry can link to its heading.

1. Paste the whole document.
2. Choose which heading levels to include. Level 1 is a line starting with one #, level 2 with ##, and so on.
3. Copy the list and paste it into the document where the contents should appear.

Example:

```
in:  # Guide

## Getting started

### Install

## FAQ & tips
out: - [Guide](#guide)
  - [Getting started](#getting-started)
    - [Install](#install)
  - [FAQ & tips](#faq--tips)
```

- The links work on GitHub and on other sites that name heading anchors the same way. Elsewhere, turn "Link to headings" off.
- The document itself is not changed. Run the tool again after you add or rename headings.

Input:

- Markdown: text (markdown). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| From heading level | Slider from 1 to 6 | 1 |
| To heading level | Slider from 1 to 6 | 3 |
| List style | One of: Bullets, Numbers | Bullets |
| Link to headings | Anchors follow the GitHub naming rules. On or off | On |

### Markdown to PDF

Search name: `markdown-to-pdf` · runs on the device, or on the Devvy engine when it is running · press Run

Makes a PDF from a Markdown document, with headings, lists, tables, pictures and coloured code laid out on pages. Use it to share notes or a README with someone who wants a printable file.

1. Paste or open the Markdown.
2. Set the page size, margins and font.
3. Press Run, then download the file from the PDF tab.

- This tool tries the Devvy backend first. When the backend is running, the whole document is sent to it and printed there by a browser engine, which gives the best result.
- When the backend is not running, the PDF is drawn on this device instead. That version supports Latin, Greek and Cyrillic letters only; other scripts show as "?" and the Details tab says how many characters were affected.
- The Details tab states which of the two made the file.
- Press Run after changing the text or an option. This tool does not update as you type.
- On this device, pictures that cannot be loaded are left out and counted in the Details tab.
- Raw HTML in the document is cleaned of scripts before printing.
- Mermaid diagrams (code blocks marked ```mermaid) are drawn on this device and sent to the backend as inline SVG, so they stay sharp vector drawings in the PDF. A diagram with a mistake prints as a box with the error message. In the on-device fallback the diagram source is printed as a code block instead.

Input:

- Markdown: text (markdown). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Page size | One of: A4 (210 x 297 mm), US Letter (8.5 x 11 in), US Legal (8.5 x 14 in), A5 (148 x 210 mm), A3 (297 x 420 mm) | A4 (210 x 297 mm) |
| Landscape | On or off | Off |
| Margins | Number, from 0 to 80 (mm) | 20 mm |
| Font | The typeface for the text. Code inside a Markdown document stays in a fixed-width font. One of: Helvetica (sans serif), Times (serif), Courier (fixed width) | Helvetica (sans serif) |
| Text size | Number, from 6 to 36 (pt) | 11 pt |
| Line spacing | Slider from 1 to 2.5 | 1.45 |
| Page numbers | On or off | On |
| File name | Also used as the document title. When empty, Markdown to PDF uses the first heading and Text to PDF uses "document". Text. Accepts {{variables}}. |  |

### Text to PDF

Search name: `text-to-pdf` · runs on the device, or on the Devvy engine when it is running · press Run

Makes a PDF from plain text exactly as typed: line breaks and indentation are kept, long lines wrap to the page, and new pages are added as needed. Use it for notes, logs or a letter with no formatting.

- This tool tries the Devvy backend first. When the backend is running, the whole document is sent to it and printed there by a browser engine, which gives the best result.
- When the backend is not running, the PDF is drawn on this device instead. That version supports Latin, Greek and Cyrillic letters only; other scripts show as "?" and the Details tab says how many characters were affected.
- The Details tab states which of the two made the file.
- Press Run after changing the text or an option. This tool does not update as you type.
- No formatting is applied. Markdown signs such as # and ** are printed as typed; use Markdown to PDF for those.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Page size | One of: A4 (210 x 297 mm), US Letter (8.5 x 11 in), US Legal (8.5 x 14 in), A5 (148 x 210 mm), A3 (297 x 420 mm) | A4 (210 x 297 mm) |
| Landscape | On or off | Off |
| Margins | Number, from 0 to 80 (mm) | 20 mm |
| Font | The typeface for the text. Code inside a Markdown document stays in a fixed-width font. One of: Helvetica (sans serif), Times (serif), Courier (fixed width) | Helvetica (sans serif) |
| Text size | Number, from 6 to 36 (pt) | 11 pt |
| Line spacing | Slider from 1 to 2.5 | 1.45 |
| Page numbers | On or off | On |
| File name | Also used as the document title. When empty, Markdown to PDF uses the first heading and Text to PDF uses "document". Text. Accepts {{variables}}. |  |

## Markdown Visualizer

Markdown editor with a live preview: GitHub-flavoured Markdown, footnotes, KaTeX maths, highlighted code, heading anchors, contents, front matter, synced scrolling and pasted images. Exports .md, a standalone .html and PDF (text PDF through the backend browser engine, page images on the device when it is offline).

Write Markdown (a plain-text way of marking headings, lists, links and tables) on the left and see the formatted page on the right. Use it to draft a README or a document, then export it as a web page or a PDF.

1. Type in the editor, or choose Open (or drop a .md or .txt file on the editor). The buttons above the editor insert bold, headings, lists, links, tables, code blocks and maths blocks.
2. To add a picture, paste it from the clipboard, drop an image file on the editor, or use the Image button. It is stored inside the document, so the saved file needs no separate image files.
3. Switch between Split, Editor and Preview. The Contents button in the preview lists the headings; click one to jump to it in both panes.
4. Save (Ctrl/Cmd+S) writes the Markdown back to the opened file. Export HTML writes one self-contained page in the chosen page theme; Export PDF uses the chosen paper size.

- Export PDF asks the Devvy backend to print the page, which gives a PDF with selectable text. When the backend is not running, the PDF is made on this device as pictures of the pages: the text cannot be selected or searched, and it is always portrait. The Print button is an alternative: the print dialog of the browser can save a text PDF.
- PDF and Print always use the light page. The page theme choice applies to Export HTML only.
- Maths is written between $ signs (or $$ on their own lines for a block) and can be turned off with the Maths switch. Line breaks: when on, a single line break in the text starts a new line in the preview; when off, it takes a blank line to start a new paragraph, as on GitHub.
- A block of YAML between --- lines at the top (front matter) is shown as a table above the preview. Its title, when set, is used as the title of the exports.
- The preview removes scripts and other unsafe HTML written in the Markdown.
- Unsaved changes are kept as a draft and offered back after a reload. The tab itself remembers documents up to about 400,000 characters and pasted images up to about 1 MB; beyond that, save to a file to keep the work.
- In browsers that cannot write to files the Save button reads Download and gives a copy instead.

## Mermaid Diagram

Write a diagram as text in the Mermaid language and see it drawn as you type: flowcharts, sequence, class, state and ER diagrams, Gantt charts, pie charts, mind maps, timelines and more. Export SVG or PNG.

Mermaid is a small text language for diagrams: you describe the boxes and arrows in words and the picture is drawn for you. This screen is an editor with a live preview. Use it for a flowchart in a README, a sequence diagram for an API, a Gantt chart for a plan or an entity-relationship diagram for a database.

1. Pick a template for the kind of diagram you want, or type your own text on the left.
2. The preview on the right redraws about a third of a second after you stop typing. Zoom with the buttons above it.
3. If the text has a mistake, the message under the editor says what Mermaid expected and on which line; the last good drawing stays in view.
4. Export SVG for documents, slides and the web (sharp at any size), or PNG for places that only take pictures. Copy SVG puts the markup on the clipboard. Save keeps the text as a .mmd file.

Example:

```
in:  flowchart LR
  A[Start] --> B{OK?}
  B -- Yes --> C[Done]
  B -- No --> A
out: A left-to-right flowchart: Start, a decision diamond, and Done, with a loop back on No
```

- Templates: flowchart, sequence, class, state, entity relationship, Gantt, pie, mind map, timeline, Git graph, user journey, quadrant chart and XY chart. Mermaid has more types (C4, Sankey, block, packet, architecture, kanban, requirement); type their text directly.
- Choosing a template replaces the text, after asking if there are unsaved changes.
- Theme changes the colours of the drawing: Default, Neutral (greys, good for print), Dark, Forest and Base.
- Labels are drawn as SVG text, not HTML, so the exported SVG opens in any viewer and editor (Inkscape, Illustrator, Figma, Word, PowerPoint). The price is that Markdown formatting and HTML tags inside labels are not applied; use <br/> for a line break.
- PNG is drawn at the scale you choose (2x by default) on a white background, or on a dark one with the Dark theme. Very large diagrams are capped at 16,000 pixels on the longer side.
- The same diagrams work in the Markdown Editor: put the text in a code block marked ```mermaid.
- Everything runs on this device. The Mermaid library (version 11) is part of the app and is loaded when this screen opens. Links and scripts inside diagram text are disabled.
- The text is saved on this device as you type. In browsers that cannot write to files directly, Save becomes Download.

Also found by searching for: Mermaid live editor (`mermaid-editor`), Flowchart from text (`flowchart-maker`), Sequence diagram from text (`sequence-diagram`), Gantt chart from text (`gantt-chart`).

## Text Diff

Compare two texts side by side or inline, count the changes and copy a unified diff.

Shows exactly what changed between two versions of a text. Put the older version on the left and the newer one on the right: added and removed lines are highlighted, with the changed words picked out. "Text diff" opens it for plain text and "Markdown diff" opens the same screen with Markdown colouring for comparing two versions of a .md file.

1. Paste, type, drop or open the first version under Original and the second under Changed.
2. Read the Differences pane below. Its header counts the lines and words added and removed and gives a rough "% alike" figure.
3. Choose a layout: Side by side, Inline (one column, with removed and added lines one after the other) or Unified diff.
4. Use Copy diff or .patch to take the changes away in unified diff format, the text format used by Git and the patch command.

- "Ignore case" and "Ignore spacing" apply to the counts and to the unified diff only. The side-by-side and inline views always highlight every difference.
- "Ignore spacing" treats lines as equal when they differ only in the amount of white space or in spaces at the ends.
- The comparison is line by line. A paragraph typed as one long line counts as one changed line even if a single word differs.
- "% alike" is the share of lines that are the same in both versions.
- Word counts are skipped when the two texts together are longer than 400,000 characters.
- Markdown diff compares the Markdown source, not the rendered page. The text and Markdown screens keep their own separate pair of texts.
- Both texts are saved on this device and are still there when you come back. Texts over about 400,000 characters are kept only while the app stays open.
- Swap exchanges the two sides. Hide inputs gives the comparison the whole screen.

Also found by searching for: Text diff (`text-diff`), Markdown diff (`markdown-diff`).

## Text from Files

Pull the text out of a PDF, including scanned pages through OCR, or turn a picture into ASCII art.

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

### Image to ASCII art

Search name: `image-to-ascii` · runs on the device · updates as you type

Redraws a picture using text characters, where dense characters such as @ stand for dark areas and spaces for light ones. This is called ASCII art. Use it for a README banner, a code comment or a terminal greeting.

1. Drop or choose a picture.
2. Set the width in characters. More characters give more detail and a wider block of text.
3. If the text will be shown light on dark, as in most terminals, turn on "For a dark background".
4. Copy the result and paste it somewhere that uses a fixed-width font.

- The result only looks right in a fixed-width (monospace) font with normal line spacing. In an ordinary font the picture is distorted.
- Colour is not kept. Each character is chosen from the brightness of its part of the picture, and transparent areas count as white.
- Pictures with strong contrast and a simple subject work best. Raise Contrast for flat or dull pictures.
- If the result looks stretched or squashed, change "Character shape".
- Block shading uses characters outside basic ASCII, which some fonts and old terminals cannot show.

Input:

- File: one file (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Width | Slider from 20 to 300  chars | 100  chars |
| Characters | The set of characters used as shades, from light to dark. More shades give smoother tones. One of: Standard (10 shades), Detailed (70 shades), Simple (5 shades), Block shading, Zeros and ones, My own | Standard (10 shades) |
| My characters, lightest first | Text. Accepts {{variables}}. |  .:oO8@ |
| For a dark background | Uses dense characters for the bright parts of the picture. On or off | Off |
| Contrast | Slider from -50 to 100 % | 0 % |
| Character shape | Width of one character divided by its height. 0.5 suits most fixed-width fonts. Slider from 0.3 to 1 | 0.5 |

## Text Statistics

Count words, characters, lines, sentences and paragraphs, estimate reading time and find repeated words and phrases.

### Word count

Search name: `word-counter` · runs on the device · updates as you type

Counts the words in a text, together with characters, sentences, paragraphs and lines, and estimates how long it takes to read. Use it to check an essay, article or post against a length limit.

- A word is a run of letters and digits. Apostrophes and hyphens inside a word keep it together, so "don't" and "well-known" are one word each, but "3.5" counts as two.
- Unique words ignores capital letters, so "The" and "the" are one word.
- Languages written without spaces between words, such as Chinese or Japanese, are not counted correctly: a whole run of characters counts as one word.
- Reading time assumes 230 words per minute. Use the Reading time tool to set your own speed.

Input:

- Text: text. Type, paste, drop a file or open one.

### Character count

Search name: `character-counter` · runs on the device · updates as you type

Counts the characters in a text and shows how many are left before a limit, such as the length allowed for a post, a text message or a form field. It also breaks the count down into letters, digits, spaces and punctuation.

Example:

```
in:  Hello, world!
It is 5 o'clock.
out: Characters 30 · Left before the limit 250 · Without spaces 25 · Letters 20 · Digits 1 · Spaces and line breaks 5 · Punctuation 4
```

- A character is what you see as one symbol. An emoji or an accented letter counts as one, even when it is stored as several code units.
- Some services count differently. For example, a few count every link as a fixed length or an emoji as two, so treat the limit as a guide.
- Size in UTF-8 is the number of bytes the text takes when saved in the most common text encoding. Use it for limits given in bytes.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Character limit | The result shows how many characters are left, or how far over you are. Set to 0 for no limit. Number, from 0 | 280 |

### Line count

Search name: `line-counter` · runs on the device · updates as you type

Counts the lines in a text, how many are empty, and finds the longest line. Use it to check a list, a log or a file with a line-length rule.

- A line break at the very end of the text counts as one more, empty, line.
- A line with only spaces or tabs counts as empty.
- Lines are counted as typed. A long paragraph that wraps on screen is still one line.

Input:

- Text: text. Type, paste, drop a file or open one.

### Sentence count

Search name: `sentence-counter` · runs on the device · updates as you type

Counts the sentences in a text and shows the average, longest and shortest sentence in words, plus how many are questions or exclamations. Use it to spot writing with very long sentences.

Example:

```
in:  Dr. Smith arrived at 3 p.m. He said hello. Is it true? Yes!
out: Sentences 4 · Questions 1 · Exclamations 1
```

The full stops in "Dr." and "p.m." do not end a sentence.

- A sentence ends at a full stop, question mark, exclamation mark or ellipsis that is followed by a space or the end of a paragraph.
- Common abbreviations (Mr., Dr., etc., e.g., i.e. and similar) and single capital initials are not treated as sentence ends. Other abbreviations are, so the count is an estimate.
- A paragraph or heading with no closing punctuation counts as one sentence.

Input:

- Text: text. Type, paste, drop a file or open one.

### Paragraph count

Search name: `paragraph-counter` · runs on the device · updates as you type

Counts the paragraphs in a text and shows their average, longest and shortest length in words. A paragraph is a block of text separated from the next by an empty line.

- Lines that follow each other with no empty line between them belong to the same paragraph. Text that uses one line break per paragraph is counted as a single paragraph.
- Headings and list blocks set apart by empty lines count as paragraphs too.

Input:

- Text: text. Type, paste, drop a file or open one.

### Reading time

Search name: `reading-time` · runs on the device · updates as you type

Estimates how long a text takes to read silently and to speak aloud. Use it to label an article ("4 min read") or to time a speech or presentation.

Example:

```
in:  A text of 460 words
out: Reading time 2 min · Speaking time 3 min 32 s · Rounded up 2 min read
```

- The time is the word count divided by the speed, nothing more. Pictures, tables, pauses and difficult material are not allowed for.
- 230 words per minute is a typical adult reading speed and 130 a comfortable speaking pace. Change them to match your reader or speaker.
- "Rounded up" is the whole number of minutes used on article labels, never less than 1.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Reading speed | Number, from 50 to 1000 (wpm) | 230 wpm |
| Speaking speed | Number, from 50 to 400 (wpm) | 130 wpm |

### Full analysis

Search name: `text-analyzer` · runs on the device · updates as you type

Gives every count in one place and lists how often each word and each character is used. Use it to find overused words or to check keyword share in an article.

1. Paste the text.
2. Read the Summary tab for the totals.
3. Open the Words tab to see each word with its count and its share of all words. The Characters tab does the same for letters and digits.

- Capital letters are ignored in both tables.
- Share in the Words table is measured against every word in the text, including the common words that are left out of the list.
- The Characters table covers letters and digits only. Spaces and punctuation are not listed.
- The list of common words is English only.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Leave out common words | Skips words such as "the" and "and" in the word table. On or off | On |
| Shortest word to list | Words with fewer letters than this are left out of the word table. Number, from 1 to 20 (chars) | 1 chars |

### Duplicate words

Search name: `duplicate-word-finder` · runs on the device · updates as you type

Finds words typed twice in a row by mistake, such as "the the", and lists every word used more than once. Use it for proofreading.

Example:

```
in:  Is this the the second paragraph?
out: the · line 1 · Is this the the second paragraph?
```

- A doubled word is reported only when nothing but spaces separates the two copies and both are on the same line. "the, the" and a repeat across a line break are not reported.
- Some doubles are correct English, for example "had had" or "that that". Check each one.
- The second tab lists all repeated words, common ones such as "the" included.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Match case | When on, "The the" is not a repeat and "The" and "the" are counted separately. On or off | Off |
| List words used at least | Number, from 2 (times) | 2 times |

### Repeated phrases

Search name: `repeated-phrase-finder` · runs on the device · updates as you type

Lists groups of words that appear together more than once. Use it to catch phrases you lean on too often in an essay or article.

Example:

```
in:  The quick brown fox jumps. The quick brown fox returns.
out: brown fox 2
quick brown 2
the quick 2
```

Set "Words per phrase" to 4 to see "the quick brown fox" as one phrase.

- Only phrases of exactly the chosen length are listed. A repeated four-word phrase also shows up as several overlapping shorter ones at smaller settings.
- Capital letters and punctuation inside a sentence are ignored. A phrase never runs across the end of a sentence.
- Common words are not filtered out, so short settings list phrases such as "of the".

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Words per phrase | Slider from 2 to 8 | 2 |
| Used at least | Number, from 2 (times) | 2 times |
