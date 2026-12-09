---
name: devvy-documents
description: Work with documents, PDFs and images on the user's computer with Devvy. Use when the user wants a Word, PowerPoint or Excel file turned into PDF, the text of a PDF, PDFs merged, split, compressed, rotated, watermarked or protected, scanned pages read with OCR, Word converted to Markdown or HTML, or an image converted, compressed or resized (PNG, JPEG, WebP, AVIF, GIF, HEIC), and the Devvy tools are connected.
---

# Documents, PDFs and images with Devvy

All of these run on the user's computer; the files are not uploaded anywhere. Pass every file as an
absolute path. New files are saved in Devvy's output folder and their paths come back in the result:
tell the user where the file is.

## Office files to PDF

`devvy_convert_document` with `path`: .docx, .doc, .pptx, .ppt, .xlsx, .xls, .odt, .odp, .ods, .rtf.
It uses LibreOffice on the computer; the first run can take a while (Devvy may download it once).
For other conversions (Word to Markdown or HTML, Excel to CSV or JSON, Markdown to Word) search
`devvy_list_tools` and run the match with `devvy_run_tool`.

## Reading PDFs

`devvy_pdf_text` returns the text page by page. A long document comes back as a file instead: its
`path`, the page count and a preview. Read the pages you need with `devvy_read_output` (`page`,
`last_page`) rather than all of them, or pass the path as `input_path` to a text tool (word count,
search, diff). Pages that come back empty are usually scanned images: run the OCR tool
(`devvy_list_tools` with `"pdf ocr"`) through `devvy_run_tool` for those. Summarise or quote from
the text; do not paste a whole long document back.

## Other PDF jobs

Merge, split, extract pages, rotate, compress, watermark, add or remove a password, and more: search
`devvy_list_tools` with `category: "pdf"` and plain words ("merge pdf", "split pdf", "compress pdf",
"pdf password"). Several files go in one `files` input as a list of paths, in the order the user
wants.

## Images

`devvy_image_convert` with `path` and any of:
- `format`: keep, png, jpeg, webp, avif or gif
- `quality`: 1 to 100 (JPEG, WebP, AVIF; default 82)
- `max_side`: shrink so the longer side is at most this many pixels
- `target_kb`: aim for a file of at most this size

Report the new size next to the old one. For many images, run it once per file. Devvy's other
picture, video and design tools need a browser and are not offered to assistants: point the user to
the Devvy app for those.

If no `devvy_*` tools are connected, see the devvy-tools skill for how to add them.
