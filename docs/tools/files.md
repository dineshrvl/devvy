# Files

6 screens, 23 tools. [Back to the index](README.md)

- [Archives (ZIP, 7z, RAR, TAR)](#archives-zip-7z-rar-tar)
- [Batch Tools](#batch-tools)
- [File Compare](#file-compare)
- [File Encryption](#file-encryption)
- [File Inspector](#file-inspector)
- [Folder Analyzer](#folder-analyzer)

## Archives (ZIP, 7z, RAR, TAR)

Create ZIP, TAR and TAR.GZ archives from files and whole folders (ZIP with optional AES-256 password protection), and browse or extract ZIP, 7z, RAR, TAR, TAR.GZ, TAR.BZ2, TAR.XZ, GZ and ISO archives. Everything happens on this device.

Makes and opens archives. An archive is one file that holds many files and folders, usually compressed so they take less space. The screen has two tabs. Create packs files and folders into a ZIP (with an optional password), a TAR or a TAR.GZ ("Create ZIP", "Create TAR"). Browse and extract lists what is inside a ZIP, 7z, RAR, TAR, TAR.GZ, TAR.BZ2, TAR.XZ, GZ or ISO file without unpacking it ("Browse ZIP", "Open 7z", "Open RAR") and saves all or some of its files ("Extract from ZIP", "Extract TAR").

1. To create: on the Create tab, drop files and folders or use Add files and Add folder. Choose the format (ZIP, TAR or TAR.GZ), set the archive name and compression, turn on "Protect with a password" if wanted (ZIP only), and press Create.
2. To browse: on the Browse and extract tab, drop or choose an archive. The format is recognised from the file itself, not its name, and shown beside the name. The list shows each file with its size and, where the format records them, its compressed size, date and checksum. Use the filter box to narrow it, for example *.png or docs/.
3. To extract: tick the files you want, or none for all of them, then use "Extract to a folder" or "Save as files". Enter the password first if the archive is protected.

- A password hides the contents of the files but not their names. Anyone can still list the file names in a protected ZIP.
- AES-256 is the strong choice, but Windows Explorer cannot open AES archives; the recipient needs 7-Zip, WinZip or similar. ZipCrypto opens everywhere and can be broken with modest effort, so use it only when the recipient cannot open AES.
- Photos, videos, PDFs and other already-compressed files barely shrink. "Store" skips compression and is fastest for those.
- Folders keep their structure inside the archive. "Put everything inside a folder" adds one top-level folder around the contents.
- "Extract to a folder" writes the files straight into a folder you pick and keeps the folder structure. It is offered only in browsers that allow writing to folders. "Save as files" downloads each file separately.
- "Drop folder paths" saves every extracted file directly into one place, without its folders.
- ZIP-based formats such as DOCX, XLSX, EPUB, JAR and APK can be opened too, to look at the files inside them.
- Only the index of an archive is read until you extract, and files are streamed, so archives larger than memory work.
- The file list can be copied or downloaded as CSV.
- Formats that open: ZIP (and ZIP-based files); TAR; TAR.GZ and .tgz; a single .gz file; 7z; RAR 4 and RAR 5; TAR.BZ2; TAR.XZ; ISO 9660 disc images; and also CAB, CPIO, AR (.deb, .a), XAR and LHA.
- ZIP and TAR are read straight from the file, so size is limited only by disk space. TAR.GZ is decompressed on this device first, then read the same way. 7z, RAR, TAR.BZ2, TAR.XZ, ISO and the others are read by libarchive (the library behind bsdtar, compiled to WebAssembly and built into the app). libarchive loads the whole archive into memory, so those formats are limited to 1 GB, show no packed size, date or checksum, and unpack one file at a time.
- Passwords: protected ZIP archives (AES and ZipCrypto) open with their password. Encrypted 7z and RAR archives cannot be decrypted, because libarchive has no 7z or RAR decryption; the screen says so when it meets one. If only the contents are encrypted the file names are still listed, and if the names are encrypted too nothing can be read. Use 7-Zip or WinRAR for those.
- Not supported: Zstandard archives (.tar.zst, .zst), because this build of libarchive has no Zstandard decoder; and single files compressed with bzip2 or xz that are not TAR archives (.bz2, .xz on their own). Multi-volume RAR sets (.part1.rar) and solid archives larger than memory are also out of reach.
- Symbolic links, hard links and device entries inside TAR and other Unix archives are left out, with a note saying how many: a browser cannot create them.
- Creating TAR and TAR.GZ: the standard POSIX (ustar) format with extended headers for long or non-English file names, readable by tar, bsdtar, 7-Zip and WinRAR. File dates are kept; all files are stored with mode 644 and folders 755, and owner names are left empty. TAR has no encryption: to protect one, encrypt the finished archive with File Encryption, or make a password-protected ZIP instead. Creating 7z and RAR is not offered.

Also found by searching for: Create ZIP (`zip-create`), Browse ZIP (`zip-browser`), Extract from ZIP (`zip-tool`), Open 7z, RAR and other archives (`archive-extractor`), Extract TAR, TAR.GZ, TAR.BZ2, TAR.XZ (`tar-extract`), Create TAR or TAR.GZ (`tar-create`).

## Batch Tools

Rename many files with a pattern, resize and convert many images, and build a contact sheet.

### Batch rename

Search name: `batch-rename` · runs on the device · updates as you type

Gives many files new names in one go, using a pattern with a counter, find and replace, and a change of letter case. Use it to turn camera names such as IMG_0042.JPG into something meaningful, or to number a set of documents.

1. Add the files.
2. Write the name pattern. Text is used as typed and the parts in curly brackets are filled in for each file.
3. Check the Preview tab, which lists each current name beside its new one.
4. Download the renamed copies from the Renamed files tab.

Example:

```
in:  IMG_0007.JPG, IMG_0042.JPG   (Name pattern: holiday-{n})
out: holiday-01.JPG, holiday-02.JPG
```

- The files on your disk are not renamed. You download copies with the new names, and the originals stay as they are.
- The steps run in a fixed order: find and replace first, then the letter case, then the pattern. {name} is the name after those changes and {original} is the untouched name. Both are without the extension.
- {date} is the date the file was last modified, written as 2026-03-05.
- The extension is added back automatically. Put {ext} in the pattern only if you want to place it yourself.
- If two files would get the same name, -1, -2 and so on are added. Characters that are not allowed in file names are replaced with a hyphen.
- Find is case-sensitive and replaces every occurrence in the name.

Input:

- Files to rename: one or more files. Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Name pattern | {name} current name, {original} untouched name, {n} counter, {date} file date, {ext} extension. The extension is kept unless you place {ext} yourself. Text. Accepts {{variables}}. | {name}-{n} |
| Find | Text. Accepts {{variables}}. |  |
| Replace with | Text. Accepts {{variables}}. |  |
| Find is a regular expression | Reads Find as a pattern. For example \d+ matches any run of digits, and $1 in "Replace with" inserts a bracketed group. On or off | Off |
| Letter case | One of: Keep as is, lower case, UPPER CASE, Title Case, kebab-case, snake_case | Keep as is |
| Counter starts at | Number, from 0 | 1 |
| Counter digits | Zeros are added in front to reach this many digits, so 2 gives 01, 02, 03. This keeps files in order when sorted by name. Number, from 1 to 8 | 2 |
| Number files in name order | Off keeps the order the files were added in. On or off | On |

### Contact sheet

Search name: `contact-sheet` · runs on the device · updates as you type

Arranges many pictures as small thumbnails in a grid and saves the grid as one image. Photographers call this a contact sheet. Use it to give someone an overview of a shoot, or to print an index of a folder of images.

1. Add the images. They are placed left to right, top to bottom, in the order added.
2. Set the number of columns and the thumbnail width. The sheet grows downwards to fit every picture.
3. Choose whether file names are printed under the pictures, then download the sheet.

- "Show all" fits the whole picture inside its box and leaves empty bands at the sides. "Fill and crop" fills the box and cuts off whatever does not fit.
- The sheet can be at most 16,384 pixels on a side. With many pictures, use a smaller thumbnail width or more columns.
- A file that cannot be read as an image leaves an empty box.
- Long file names are shortened with an ellipsis to fit under the thumbnail.
- JPEG and WebP sheets are saved at 90% quality. PNG is lossless and larger.

Input:

- Images for the sheet: one or more files (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Columns | Slider from 1 to 12 | 4 |
| Thumbnail width | Number, from 40 to 2000 (px) | 320 px |
| Thumbnail shape | Width to height of each box. 1:1 is square, 3:2 and 4:3 suit landscape photos, 2:3 and 3:4 suit portrait ones. One of: 1:1, 4:3, 3:2, 16:9, 3:4, 2:3 | 1:1 |
| Picture in its box | One of: Show all, Fill and crop | Show all |
| Spacing | Number, from 0 to 200 (px) | 16 px |
| Show file names | On or off | On |
| Title | Text. Accepts {{variables}}. |  |
| Background | Colour | #ffffff |
| Save as | One of: PNG, JPEG, WebP | PNG |

### Batch images

Search name: `batch-images` · runs on the device · updates as you type

Resizes, converts and compresses many images with one set of settings. Use it to shrink photos for a website or an email, or to turn a folder of PNG files into JPEG or WebP.

1. Add the images.
2. Choose how to resize. "Fit inside a box" makes each image as large as possible within the width and height without changing its shape.
3. Choose the format and quality.
4. Download the results. The Report tab lists the size of each file before and after.

Example:

```
in:  A 4000 x 3000 photo with Fit inside a box, 1600 x 1600
out: 1600 x 1200
```

- Small images are not enlarged unless "Allow enlarging small images" is on. "Exact size" and percentages above 100 always apply.
- Every image is saved again, even with "Keep size". For JPEG and WebP this loses a little quality each time, so work from the originals.
- "Keep" keeps PNG, JPEG and WebP. Any other format, such as GIF or BMP, is saved as PNG, and an animated image becomes a single still frame.
- Hidden information in the files, such as camera details and GPS location, is not copied to the results.
- Lower quality gives smaller JPEG and WebP files; around 80% is hard to tell from the original. The Change column can show a plus sign when a file grew, which happens when converting to PNG or raising quality.
- JPEG has no transparency. Transparent areas are filled with the background colour.
- The largest result allowed is 16,384 pixels on a side. A file that cannot be processed is skipped and named in the Report.

Input:

- Images to process: one or more files (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Resize | All choices except "Exact size" keep the shape of the picture. One of: Keep size, Fit inside a box, Set width, Set height, Scale by percent, Exact size (may stretch) | Fit inside a box |
| Width | Number, from 1 to 16384 (px) | 1600 px |
| Height | Number, from 1 to 16384 (px) | 1600 px |
| Scale | Slider from 1 to 200 % | 50 % |
| Allow enlarging small images | On or off | Off |
| Format | One of: Keep (PNG, JPEG or WebP), JPEG, PNG, WebP | Keep (PNG, JPEG or WebP) |
| Quality | For JPEG and WebP. PNG is always lossless. Slider from 1 to 100 % | 82 % |
| Background for JPEG | Fills transparent areas, which JPEG cannot store. Colour | #ffffff |
| Add to file names | Added before the extension, so photo.jpg becomes photo-small.jpg. Leave empty to keep the names. Text. Accepts {{variables}}. |  |

## File Compare

Check whether two files are identical, see where they first differ, and view a text diff.

Tells you whether two files are exactly the same, byte for byte, and if not, where they first differ. Use it to check that a copy, download or backup matches the original, or to see what changed between two versions of a text file.

1. Drop or choose a file under File A and another under File B. The comparison starts at once.
2. Read the verdict: identical or different, with the position of the first difference.
3. Check the table for the size, SHA-256 checksum, detected type and modified date of each file.
4. For two text files, read the diff below, side by side or inline. For other files, the bytes around the first difference are shown in hexadecimal.

- "Identical" means every byte matches. The file names and dates play no part.
- SHA-256 is a fingerprint of the content. Matching values on both sides confirm the files are the same; you can also compare one against a checksum published by a download site.
- The text diff appears only when both files are text and each is 3 MB or smaller. Larger or binary files get the hex view.
- Formats such as Word, PDF and images are binary. Two documents that look the same can differ in many bytes, and the hex view will not show the difference in a readable way.
- Files of any size work. They are read in pieces on this device and never loaded whole.
- Copy report puts the verdict, sizes and checksums on the clipboard as text.

Also found by searching for: Compare two files (`file-compare`).

## File Encryption

Encrypt a file of any size with a passphrase and decrypt it again. Chunked AES-256-GCM with a key made by Argon2id (OWASP parameters; PBKDF2 optional). The format is documented on the screen. The passphrase is never stored.

Locks a file with a passphrase so that only someone who knows the passphrase can open it, and unlocks it again. Use "Encrypt a file" before putting a private file on a USB stick, in cloud storage or in an email. Use "Decrypt a file" to turn an encrypted .enc file back into the original.

1. To encrypt: choose Encrypt, drop the file, type a passphrase twice and run it. Download the result, which has .enc added to its name.
2. To decrypt: choose Decrypt, drop the .enc file, enter the passphrase and run it. The original file comes back with its original name. Dropping an .enc file switches to Decrypt for you.
3. Give the passphrase to the recipient by a different route from the file, for example by phone.

- There is no way to recover a forgotten passphrase, and no back door. Keep it in a password manager.
- The protection is only as strong as the passphrase. A phrase of several unrelated words works well; the screen estimates how long guessing would take.
- Your original file is not changed or deleted. Remove it yourself if only the encrypted copy should remain.
- The file name and type are hidden inside the encrypted file. Its size is not hidden: the .enc file is slightly larger than the original.
- Decrypting also checks the file. A wrong passphrase, a single changed byte or a cut-off file is detected and reported, and no damaged output is produced.
- The .enc format is specific to Devvy. The recipient needs Devvy, or a program written to the format documented on the screen. Other tools such as 7-Zip cannot open it. To share with someone who has no Devvy, use a password-protected ZIP from ZIP Archives.
- The method is AES-256-GCM, a standard cipher, in 1 MiB chunks, so files larger than memory work.
- Key derivation is how the passphrase becomes the 256-bit key. New files use Argon2id, the winner of the Password Hashing Competition, which forces every guess to use a set amount of memory and so takes away most of the advantage of graphics cards. The default is the OWASP recommendation: 19 MiB of memory, 2 passes, 1 lane. Two stronger settings (64 MiB and 256 MiB, 3 passes) are offered; they take longer to unlock and the 256 MiB one can fail on a phone.
- PBKDF2-HMAC-SHA-256 at 600,000 rounds is still offered for a file that must open in an older version of Devvy or in software without Argon2. Files encrypted before this change (PBKDF2) decrypt as before.
- The file format, "DVYENC03": 8-byte magic; 1 byte naming the key derivation function (2 = Argon2id v1.3); 1 byte lanes; 2 reserved bytes; 4 bytes passes; 4 bytes memory in KiB; 16-byte salt; 4-byte chunk size; 7-byte nonce prefix; 1 reserved byte; then the chunks, each AES-256-GCM ciphertext plus a 16-byte tag. Integers are big-endian. The 48-byte header is authenticated with every chunk, so the recorded parameters cannot be altered. The screen shows the same table, and the PBKDF2 layout ("DVYENC02"), under "File format".
- Decrypting reads the key derivation and its parameters from the header; there is nothing to choose. A file that asks for more than 2 GiB of memory is refused.
- The passphrase is not stored and the file never leaves this device.

Also found by searching for: Encrypt a file (`encrypt-file`), Decrypt a file (`decrypt-file`).

## File Inspector

Identify files by their content, read hashes and a hex preview, and find duplicate files.

### Inspect file

Search name: `file-inspector` · runs on the device · updates as you type

Tells you what a file really is and gives its fingerprints. It identifies the type from the content, not the name, and calculates checksums: short codes that change if even one byte of the file changes. Use it to check that a download is intact and genuine, or to look inside an unknown file.

1. Drop or choose any file.
2. Read the Summary tab for the detected type, the size and the checksums.
3. To verify a download, compare the SHA-256 value with the one published by the source. They must match exactly.
4. Open the Hex tab to see the raw bytes, with the offset on the left and readable characters on the right.

- SHA-256 and SHA-512 are the checksums to rely on. MD5, SHA-1 and CRC-32 (a simple error-detection code) are shown only so you can match older published values; they do not protect against deliberate tampering.
- Entropy measures how random the bytes look, from 0 to 8 bits per byte. Plain text sits around 4 to 5. Values near 8 mean compressed or encrypted data.
- Files of any size can be checked. Above 64 MB only the start of the file is loaded for type detection and preview, while the checksums still cover every byte.
- The type comes from known signatures at the start of the file. A type the tool does not know is reported as unknown binary data, which does not mean the file is damaged.
- The Text tab appears for text files and shows at most the first 200,000 bytes.
- The "Hex preview starts at" value is rounded down so each line begins on a multiple of 16 for large files.

Input:

- File to inspect: one file. Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Hex preview length | One of: 256 bytes, 512 bytes, 4 KB, 64 KB | 512 bytes |
| Hex preview starts at | Position in the file, counted in bytes from 0, where the hex preview begins. Number, from 0 (byte) | 0 byte |

### Detect type

Search name: `file-type-detector` · runs on the device · updates as you type

Works out what kind of file something is by reading its first bytes, and says whether the file name agrees. Use it on a file with a missing or wrong extension, or to check that an attachment is what its name claims.

1. Drop one file for a full verdict, or several for a table.
2. Read the Verdict. "The name is misleading" means the extension does not fit the content.

- Most file formats start with a fixed marker, called a signature or magic number. The tool matches that marker against a list of known formats.
- A mismatch is not always a problem, but treat it with care: a program disguised as a picture or document is a common trick.
- Formats without a signature, such as plain text and CSV, are recognised by looking at the content, which is less certain. Unknown formats are reported as "Unknown binary data".
- Office documents, EPUB books, JAR and APK files are ZIP archives inside. To tell them apart the whole file is read, up to 300 MB; larger ones are reported as plain ZIP.
- "Type reported by the system" is what the browser says, which is normally a guess from the extension.
- The media type, also called MIME type, is the standard label for a format, such as image/png.

Input:

- Files to identify: one or more files. Drop, browse or paste.

### Find duplicates

Search name: `duplicate-files` · runs on the device · updates as you type

Finds files whose content is exactly the same, even when their names differ. Use it to clear out repeated photos, downloads or documents.

1. Add two or more files.
2. Read the Summary for the number of extra copies and the space they take.
3. Open the Duplicates tab. Files with the same group number are identical, so all but one in each group can be deleted.

- Files are compared by size first, then by a SHA-256 fingerprint of the whole content. Names and dates are ignored.
- Only exact copies are found. A resized or re-saved photo, or a document with one changed letter, is a different file.
- Nothing is deleted. The tool only reports; remove the copies yourself.
- For a whole folder, use Folder Analyzer, which scans subfolders and shows progress.

Input:

- Files to compare: one or more files. Drop, browse or paste.

## Folder Analyzer

Pick a folder to see what takes up space: a size tree, the largest files, counts by file type, and files with identical content (hashed in a background worker with progress).

Shows what is inside a folder and what takes up the space. Pick a folder to get four views: a size tree, the largest files, a count by file type, and files with identical content. "File size analyzer" opens it on the size tree, for finding what fills a disk. "Folder inspector" opens it on the By type tab, for counting how many files of each kind a folder holds.

1. Choose a folder or drop one on the screen. Your browser may ask you to confirm before the files are listed.
2. Size tree: open folders to follow the space down to the subfolders and files that use it. Each row shows its share of its parent.
3. Largest files: the 200 biggest files in the folder and its subfolders.
4. By type: the number of files and total size for each file extension.
5. Duplicates: press Scan to find files with exactly the same content.
6. Type in the filter box to narrow every view to paths containing that text, for example .png or src/.

- Nothing is changed or deleted. The screen only reports; clean up in your file manager.
- Only names and sizes are read, except in the duplicate scan, which reads the content of files that share a size and compares them by SHA-256 fingerprint. Names do not matter for duplicates.
- Sizes are the sizes of the file contents. The space used on disk can be a little different.
- Very large folders are trimmed for display: a folder shows its 300 largest children and the tree shows at most 5,000 rows. The totals still count everything.
- Each view can be copied or downloaded as CSV for a spreadsheet.
- The list is a snapshot. Choose the folder again to pick up changes.

Also found by searching for: File size analyzer (`file-size-analyzer`), Folder inspector (`folder-inspector`).
