# Examples

[Back to the guide](README.md)

Fourteen everyday jobs, step by step, with the exact input to use and what you should see. Each
one names the tool, and you can open it by pressing **Cmd+K** (**Ctrl+K** on Windows and Linux)
and typing the name. The link under each example goes to that tool's full reference.

Examples 1 to 10 work everywhere, including the web app. Examples 11 and 12 use the Devvy engine,
so they need the desktop app or the VS Code extension (and, for some files, an extra program; see
[Install](install.md#extra-programs-for-some-heavy-tools)).

- [1. Decode a JWT](#1-decode-a-jwt)
- [2. Format and validate JSON](#2-format-and-validate-json)
- [3. Turn JSON into a CSV for a spreadsheet](#3-turn-json-into-a-csv-for-a-spreadsheet)
- [4. Test a regular expression](#4-test-a-regular-expression)
- [5. Compare two versions of a text](#5-compare-two-versions-of-a-text)
- [6. Check a download with a checksum](#6-check-a-download-with-a-checksum)
- [7. Hash a piece of text](#7-hash-a-piece-of-text)
- [8. Merge PDFs into one](#8-merge-pdfs-into-one)
- [9. Make a PDF smaller](#9-make-a-pdf-smaller)
- [10. Convert an image to another format](#10-convert-an-image-to-another-format)
- [11. Make a scanned PDF searchable (OCR)](#11-make-a-scanned-pdf-searchable-ocr)
- [12. Compress a video to fit a size limit](#12-compress-a-video-to-fit-a-size-limit)
- [13. Call an API with environment variables](#13-call-an-api-with-environment-variables)
- [14. Build a quick tool of your own](#14-build-a-quick-tool-of-your-own)

---

## 1. Decode a JWT

**Tool:** JWT → Decode (search `jwt decoder`) ·
[reference](../tools/security.md#jwt)

A JWT is the long three-part token many sites use after you sign in. Decoding it shows what it
says about you and when it expires.

1. Paste this token into **Token**:

   ```
   eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk5QQdQs_sCbQ6M
   ```

2. Read the **Summary** tab. You should see:
   - **Status:** No expiry claim (never expires)
   - **Signature:** Not checked (add a secret or public key)
   - **Algorithm:** HS256
3. The **Payload** tab shows the claims:

   ```json
   {
     "sub": "1234567890",
     "name": "John Doe",
     "iat": 1516239022
   }
   ```

4. Now check the signature. In **Options**, type `your-256-bit-secret` into
   **Secret (HS algorithms)**. **Signature** changes to **Signature is valid**. Change one letter
   of the secret and it says **Signature is NOT valid**.

Decoding happens on your device. Even so, treat a real token like a password.

## 2. Format and validate JSON

**Tool:** JSON Formatter (search `json formatter`) ·
[reference](../tools/data.md#json-formatter)

1. Paste this into **JSON**:

   ```json
   {"name":"Devvy","tags":["a","b"]}
   ```

2. The **Format** mode lays it out with 2-space indentation:

   ```json
   {
     "name": "Devvy",
     "tags": [
       "a",
       "b"
     ]
   }
   ```

   Change **Indentation** to 4 spaces or Tab, or turn on **Sort keys**, in **Options**.
3. Switch the mode to **Validate**. It reports **Valid JSON** and that the top level is an object,
   with the size.
4. Now break it on purpose: add a comma before the closing brace, `{"name":"Devvy",}`. Validate
   now says **Not valid JSON**, explains what is wrong in plain words, and gives the **Line**,
   **Column** and the text **Near** the problem.

## 3. Turn JSON into a CSV for a spreadsheet

**Tool:** CSV Tools → JSON to CSV (search `json to csv`) ·
[reference](../tools/data.md#json-to-csv)

1. Paste:

   ```json
   [{"id":1,"name":"Ada","address":{"city":"London"},"tags":["maths","code"]},
    {"id":2,"name":"Linus","active":true}]
   ```

2. The output is:

   ```
   id,name,address.city,tags,active
   1,Ada,London,maths; code,
   2,Linus,,,true
   ```

   Nested objects become their own columns (`address.city`), lists of plain values are joined
   with `; `, and a key missing from a row leaves an empty cell.
3. Click **Download** at the top of the **Output** pane and open the file in Excel, Numbers or
   LibreOffice. Using a spreadsheet that expects semicolons? Set **Separator** to Semicolon.

## 4. Test a regular expression

**Tool:** Regex (search `regex tester`) · [reference](../tools/developer.md#regex)

1. In the pattern box at the top, type `\b\d{3}-\d{4}\b` and make sure the **g** flag is on.
2. As the test text, paste:

   ```
   Call 555-1234 or 555-9876, not 5555-12345.
   ```

3. `555-1234` and `555-9876` are highlighted. `5555-12345` is not, because `\b` requires a word
   boundary on both sides. The **Matches** tab lists the two matches with their positions.
4. Open **Explain** to read the pattern in plain words.
5. Open **Replace** and type `[phone]` as the replacement. The result is:

   ```
   Call [phone] or [phone], not 5555-12345.
   ```

6. Open **Code** to copy the pattern as working code for JavaScript, Python, Go, Java, PCRE or
   .NET. It also warns about anything that behaves differently in that language.

## 5. Compare two versions of a text

**Tool:** Text Diff (search `text diff`) · [reference](../tools/text.md#text-diff)

1. Under **Original**, paste:

   ```
   apples
   bananas
   cherries
   ```

2. Under **Changed**, paste:

   ```
   apples
   blueberries
   cherries
   dates
   ```

3. The **Differences** pane highlights `bananas` as removed, and `blueberries` and `dates` as
   added. Its header counts the lines and words added and removed.
4. Choose **Unified diff** to see the change the way Git shows it:

   ```
    apples
   -bananas
   +blueberries
    cherries
   +dates
   ```

   (with a short header above it). **Copy diff** or **.patch** takes it away.

For code or JSON, the **Diff** screen (search `diff checker`) adds syntax colours, moved-block
detection, a JSON-aware mode that ignores key order, and a 3-way merge. See its
[reference](../tools/developer.md#diff).

## 6. Check a download with a checksum

**Tool:** Hash Generator → File checksum (search `file checksum`) ·
[reference](../tools/security.md#file-checksum)

Use this to make sure a file you downloaded is complete and has not been changed, for example the
Devvy installer.

1. Add the file (drop it on the drop area, or click to browse). Files of many gigabytes are fine:
   they are read in pieces, on your device.
2. Open the publisher's checksum list (for Devvy, `SHA256SUMS.txt` on the release page) and copy
   the line for your file. Paste it into **Expected checksum** in **Options**. The whole line
   works; the file name after the checksum is ignored.
3. The **Comparison** row at the top says **Match (SHA-256)**. If it says **No match**, the file
   is different from the one the checksum was made from: download it again.

## 7. Hash a piece of text

**Tool:** Hash Generator → Text hash (search `hash generator`) ·
[reference](../tools/security.md#hash-generator)

1. Type `The quick brown fox jumps over the lazy dog`.
2. Every algorithm updates as you type. Among them:

   ```
   MD5      9e107d9d372bb6826bd81d3542a419d6
   SHA-256  d7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592
   ```

3. Getting a different result from another tool? Every character counts, including a line break
   at the end. Turn on **Ignore a trailing newline** and compare again.

## 8. Merge PDFs into one

**Tool:** PDF Organise → Merge (search `merge pdf`) · [reference](../tools/pdf.md#merge)

1. Add two or more PDFs, for example `chapter-1.pdf` and `chapter-2.pdf`.
2. Keep **Order** on **As added**, or choose **By file name**. Numbers sort naturally, so
   `chapter-2` comes before `chapter-10`.
3. Download the result: `chapter-1-merged.pdf`, with every page of the first file followed by
   every page of the second.

This runs on your device; nothing is uploaded. Password-protected PDFs need to be unlocked first
(PDF Security and Size → Unlock). Bookmarks are not carried over.

## 9. Make a PDF smaller

**Tool:** PDF Security and Size → Compress (search `compress pdf`) ·
[reference](../tools/pdf.md#compress)

1. Add a PDF that has photos or scans in it.
2. Pick a **Quality**: **Screen (72 DPI, smallest)** for email, **Ebook (150 DPI, balanced)** (the
   default), or **Print (300 DPI, best quality)**.
3. Compare **Before** and **After** in the **Result** tab, then download the file ending in
   `-compressed`.

With **Compress with** on **Best available**, the engine is used when it is running (smaller
files) and your device otherwise; the Result tab says which. If the PDF is already as small as it
can get, it tells you so instead of making a file. Text stays sharp at every setting; keep the
original, because picture detail removed cannot be brought back.

## 10. Convert an image to another format

**Tool:** Image Converter → Any format (search `image converter`) ·
[reference](../tools/images.md#any-format)

1. Add a PNG screenshot.
2. Set **Convert to** to **WebP** (smaller files for the web). Leave **Quality** at 90%, or turn
   on **Lossless** to keep every pixel.
3. Download the result from the **Image** tab. The **Details** tab says which encoder wrote it.

Common formats are converted on your device. A few need the engine: HEIC photos from an iPhone,
TIFF input, and keeping an animation. If the engine is not running, the tool tells you.

## 11. Make a scanned PDF searchable (OCR)

**Tool:** PDF OCR → Make searchable (search `ocr`) · [reference](../tools/pdf.md#pdf-ocr)

*Needs the desktop app or VS Code, and Tesseract installed.*

1. Add a scanned PDF (one where you cannot select the text).
2. Choose the **Language of the text**. English comes with Tesseract. For another language, turn
   on **Download missing languages** (it downloads once, about 1 to 15 MB).
3. Press **Run**.
4. Download the file ending in `-searchable`. It looks exactly the same, but now you can search
   it and select and copy its text. The **Notes** tab says how many pages were read.

If Tesseract is not installed, the tool says so and shows the command to install it. Accuracy
depends on the scan: clean print at 300 DPI reads well, handwriting does not. To copy the text out
instead, use the **Extract text with OCR** mode.

## 12. Compress a video to fit a size limit

**Tool:** Video Tools → Compress (search `compress video`) ·
[reference](../tools/media.md#compress)

1. Add a video, for example a 60 MB phone recording.
2. Set **Aim for** to **A file size**, and **Target size** to `25` (most email), `16` (WhatsApp)
   or `10` (Discord).
3. Optionally set **Resolution** to **720p**. This shrinks the file a great deal and keeps the
   picture cleaner at small sizes.
4. Press **Run**. A progress notice appears; when it is done, the **Sizes** tab shows the final
   size and how much was saved. Download the MP4.

**Engine** on **Automatic** uses your device's own video encoders when it can and the file is
under 1 GB; otherwise it uses FFmpeg through the Devvy engine. The result's **Details** tab says
which was used, and why. If nothing seems to happen, see
[Troubleshooting](troubleshooting.md#nothing-happens-when-i-convert-a-video).

## 13. Call an API with environment variables

**Tool:** REST API Tester (search `rest api`) · [reference](../tools/api.md#rest-api-tester)

This uses JSONPlaceholder, a free practice API that needs no key.

1. Open **Variables** on the left rail. In the **Default** environment, click **Add variable**.
   Name: `baseUrl`. Value: `https://jsonplaceholder.typicode.com`.
2. Open **REST API Tester**. Leave the method on **GET** and type this URL:

   ```
   {{baseUrl}}/posts/1
   ```

3. Choose **Send** (or press **Enter** in the URL box).
4. The response is status **200** with this body (the body text is shortened here):

   ```json
   {
     "userId": 1,
     "id": 1,
     "title": "sunt aut facere repellat provident occaecati excepturi optio reprehenderit",
     "body": "quia et suscipit\nsuscipit recusandae ..."
   }
   ```

   **Headers**, **Cookies** and **Timeline** show the rest.
5. To try the same request against another server, create a second environment (for example
   "staging") with its own `baseUrl`, and switch to it in the top bar. Nothing else changes.
6. For an API that needs a key: add a variable such as `token`, click **Mark as secret**, then in
   the **Auth** tab choose Bearer and type `{{token}}` as the token. The request is saved with
   the `{{token}}` reference, never the key itself.
7. Type a name at the top and choose **Save** to keep the request in the tester's collection.

## 14. Build a quick tool of your own

**Tool:** Tool Builder (open **My tools** on the left rail) ·
[reference](../tools/my-tools.md#tool-builder)

Say you often need to keep only the lines of a log that mention one word.

1. Open **My tools** and click **New tool**. Name it `Keep lines with a word` and give it a
   one-sentence description. These are what search finds.
2. Add an option: id `word`, label `Word`, kind **Text**, default `error`.
3. Replace the code with:

   ```js
   return input.split('\n').filter((line) => line.includes(options.word)).join('\n');
   ```

4. Under **Test input**, type:

   ```
   10:01 started
   10:02 error: disk full
   10:03 retrying
   10:04 error: disk still full
   ```

   **Test output** shows:

   ```
   10:02 error: disk full
   10:04 error: disk still full
   ```

5. Choose **Open tool**. Your tool now has its own tab with the same input, options and output
   panes as the built-in ones, and it appears in search.

Your tool runs in a sandbox: it cannot read your files or the network (unless you turn on
**Network access** for it), and it is stopped after 5 seconds. Use **Export** to share it, and
always read a tool from someone else before you run it.

---

Want to chain several of these together? See [Workflows](workflows.md).
