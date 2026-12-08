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
| Workflow-ready | 379 (of which 16 run on the engine) |
| Not ready: needs-device | 160 |
| Not ready: viewer-only (screens without modes) | 81 |
| Not ready: needs-person | 0 |

Fixed while auditing: **HTML decode** used the page to decode entities and crashed in Node; it now
decodes numeric and common named entities without a page.

## Next steps

- **Office tools in Node.** About 45 Word, PowerPoint and Excel modes (and `svg-*`, `strip-html-tags`,
  `text-cleaner`) are `needs-device` only because they parse XML with the page's `DOMParser`. Giving the
  runner an XML DOM (for example `@xmldom/xmldom`, already a dependency, where the code uses no
  `querySelector`) would make them ready for scheduled runs. This is the largest gain.
- **Markdown/HTML sanitising in Node.** `markdown-to-html`, `markdown-to-pdf`, `html-to-pdf` and
  `docx-to-pdf` stop at `DOMPurify.sanitize is not a function` without a page. They should either
  sanitise without a page or say plainly that they need the app.
- **Declare readiness on the mode** (and show it in the step picker), instead of deriving it from a run,
  so a scheduled workflow can warn before it runs a `needs-device` step.
- **Run file modes through the headless API.** `studio/src/headless/index.ts` runs text modes only;
  the catalogue test uses the same runner function (`runMode`) directly for file modes.
- **File references and multi-output ports**: the bigger redesign, not started.
