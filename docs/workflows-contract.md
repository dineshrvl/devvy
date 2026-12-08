# Workflows: the tool contract

Any tool mode can be a workflow step (the **Tool** step, `studio/src/workflows/steps/tool.ts`). A
workflow also runs outside the app: with `node runner.mjs`, in scheduled runs and on a remote runner
(`studio/src/runner`). There is no page there: no `document`, no canvas, no Web Audio or WebCodecs.
This file says which modes work in that setting and how that is checked.

## The contract

- **Input kind**, from the mode's declared inputs: `none` (options only), `text`, `json` (a code
  input in JSON), `file` (one file input) or `files` (a multiple file input, or several file inputs).
- **Output kind**, from the result: `text` (code, HTML), `json` (key/value results), `number` (a
  key/value result whose headline is a number), `table`, `file` (an image, media, or one file) or `files`.
  These are derived by `inputKind` and `outputKind` in `studio/src/workflows/contract.test.ts`.
- **Workflow-ready**: run on sample input of its input kind, in Node, the mode produces output, or
  turns the sample down with a message written for people (a setting it needs, "this PDF has no form
  fields"). Backend modes are ready when the engine is running; the catalogue test does not run them.
- **Not ready**, with a reason:
  - `viewer-only`: a custom screen with no modes; it cannot be a step at all.
  - `needs-device`: it works as a step when the workflow runs in the app, but not in Node (command-line
    and scheduled runs), because it needs the page: canvas and image decoding, `DOMParser`, Web Audio,
    WebCodecs, or the PDF renderer.
  - `needs-person`: none found so far (no mode asks a question while it runs).

## The check

`studio/src/workflows/contract.test.ts` walks every mode in the registry, builds sample input
(`contract.samples.ts`: text by language; PDF, Word, PowerPoint, Excel, images in six formats, MP3,
MP4, a font, certificates and text files by what a file input accepts), runs it in Node, and
classifies it. It **fails** when a mode crashes (a `TypeError`, "x is not defined" for something that
is not a device feature, a timeout): such a mode would break a user's scheduled workflow.

## Current counts (Node, 539 modes in 620 screens and modes)

| | Count |
| --- | --- |
| Workflow-ready | 417 (of which 16 run on the engine) |
| Not ready: needs-device | 122 |
| Not ready: viewer-only (screens without modes) | 81 |
| Not ready: needs-person | 0 |

`CONTRACT_REPORT=<file> npx vitest run src/workflows/contract.test.ts` writes every verdict and these
counts to a file.

## XML and HTML without a page

The runner and the headless API call `installNodeDom()` (`studio/src/platform/nodeDom.ts`): a
`DOMParser` and `XMLSerializer` for XML built on `@xmldom/xmldom`, strict like a browser (a file that is
not well-formed XML gives a `<parsererror>` document), plus the newer DOM methods the tools use
(`children`, `remove`, `append`, `before`, `replaceWith`, iteration over node lists, and
`querySelector`/`closest`/`matches` for simple selectors: tags with `ns\:` prefixes, `*`, `[attr]`,
`[attr="v"]`, `.class`, `#id`, descendant and `>`). With it the Word, PowerPoint, Excel and SVG tools
run in scheduled and command-line runs as they do in the app.

HTML is not parsed there (xmldom is not an HTML parser and would get it wrong quietly). A step that
parses or sanitises HTML says so plainly instead of crashing: "This step needs the Devvy app: it runs
when the workflow runs in the app, not in scheduled or command-line runs" (`NeedsAppError` in
`studio/src/platform/page.ts`). Those steps are counted as needs-device: `markdown-to-html`,
`markdown-to-pdf`, `html-to-pdf`, `docx-to-pdf`, `html-table-to-xlsx`, `markdown-to-docx`,
`html-to-docx`, `text-to-docx`, `word-to-pdf-office`, `docx-to-images`, `code-to-image`.
`strip-html-tags` and `text-cleaner` work without a page: their result is plain text, so tags are
removed by pattern there.

Fixed while auditing: **HTML decode** used the page to decode entities and crashed in Node; it now
decodes numeric and common named entities without a page. The Office, SVG and HTML-to-text tools
above crashed in scheduled runs with "DOMParser is not defined".

## Next steps

- **HTML in Node.** The HTML steps listed above could run in scheduled runs with a real HTML parser
  and sanitiser in the runner (for example a small DOM such as linkedom, bundled into the runner only).
- **Canvas and media in Node.** Most of the remaining needs-device modes draw or decode images, audio
  or video. Some could use the engine (backend) when it is there, as several image tools already do.
- **Declare readiness on the mode** (and show it in the step picker), instead of deriving it from a run,
  so a scheduled workflow can warn before it runs a needs-device step.
- **Run file modes through the headless API.** `studio/src/headless/index.ts` runs text modes only;
  the catalogue test uses the same runner function (`runMode`) directly for file modes.
- **File references and multi-output ports**: the bigger redesign, not started.
