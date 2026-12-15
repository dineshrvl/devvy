# Plan: one static page per tool

> **Update, 15 December 2026:** Pro is retired. Devvy is completely free, the MCP server included; AI
> and company features are Enterprise ("Talk to us"). Where this file says Pro, it is out of date:
> [plans.md](../plans.md) is the source of truth.

**Status: implemented (December 2026).** The generator lives in `website/src/pages/` (`model.ts`: names,
titles, descriptions, related tools; `ToolPage.tsx`, `Listing.tsx`; `head.ts`: meta and JSON-LD),
`website/src/entry-server.tsx` (`staticPages()`, `homeHead()`, `llmsTexts()`) and
`website/scripts/prerender.mjs`, which writes every page, `sitemap.xml`, `robots.txt`, `llms.txt` and
`llms-full.txt` in one pass (about 3 seconds). Differences from the plan below are noted inline; the main
ones: URLs end in a slash (`/tools/<slug>/`, written as `dist/tools/<slug>/index.html`), one shared
social image (`website/public/og.png`, made by `scripts/og-image.cjs`), and **no Pro anywhere on tool
pages**: every tool is free, heavy tools included (they run on the user's own machine in the desktop app
or VS Code, not in the browser). The rest of this document is the original plan, kept for reference.

## Why

People search for the job, not the product: "cron expression explained", "decode jwt", "merge pdf
without uploading". Today the website is one prerendered page (`dist/index.html`) and every tool
link goes straight to the app (`https://app.thedevvy.com/?tool=<slug>`), so none of the 800+ tools
can rank on its own. A static, prerendered page per tool, written from the same registry the app
uses, gives each job a page that works without JavaScript, links into the app, and cannot drift from
the app because it is generated.

## What the registry gives us

From `allEntries()` in `studio/src/core/registry` (what `registry-entry.ts` already reads):

| Field | Source | Notes |
|---|---|---|
| `slug` | screen id, mode id or alias id | 1,056 unique (December 2026), all `[a-z0-9-]+` |
| `name` | mode or alias name, else screen name | 159 modes have one-word names ("Decode", "Merge", "Compress") |
| `toolName` | the screen's name | "JWT", "PDF Organise" |
| `category` | screen category | 17 categories |
| `description` | mode description, else screen description | some mode descriptions are a caveat, not a description |
| `keywords` | mode keywords, else screen keywords | currently cut to 8 for `tools.json` |
| `kind` | `screen` (166), `mode` (536), `alias` (154) | |
| `needsBackend`, `usesBackendWhenAvailable` | | 31 need the backend (free; they run on the user's own machine in the desktop app or VS Code) |
| `help` (**not exported yet**) | `HelpDoc`: `summary`, `steps[]`, `example {input, output, note}`, `notes[]` | the same text as the in-app help and `docs/tools/` |

Two facts shape the templates:
- **Generic mode names.** "Decode" alone is a bad title. Page names need the screen name and, for the
  most-searched tools, a hand-written override.
- **Duplicate names.** 36 names are used by more than one slug (for example "Format" for
  `json-formatter`, `csv-formatter`, `sql-formatter`; "Compress" for `video-compress` and
  `pdf-compress`). Titles must always be unique, so the screen name is part of the default title.

## URL scheme

- Tool page: `https://thedevvy.com/tools/<slug>`
- All tools: `https://thedevvy.com/tools`
- Category: `https://thedevvy.com/tools/category/<category-id>`
  (not `/tools/<category-id>`: the category id `workflows` is also a tool slug.)
- Open in app (canonical deep link, already supported by `studio/src/platform/deeplink.ts`, which
  accepts any screen, mode or alias slug): `https://app.thedevvy.com/?tool=<slug>`

**Which slugs get an indexable page**

| kind | Page | `<link rel="canonical">` | In sitemap |
|---|---|---|---|
| screen | yes: overview, lists its modes | itself | yes |
| mode | yes: its own job | itself | yes |
| alias | yes, so links and old URLs work | the target screen's page | no |

That is 702 indexable pages (166 + 536) plus 154 alias pages that canonicalise to their screen.
An alias can be promoted to its own canonical page later via the override file, if search data shows
it is a distinct query.

**Files and hosting.** *(Built: `dist/tools/<slug>/index.html`, canonical `https://thedevvy.com/tools/<slug>/`
with the trailing slash. Cloudflare Pages and Caddy's `file_server` both serve that with a 200 and
redirect `/tools/<slug>` to it; the site's Caddy block no longer falls back to the home page, and
unknown paths get `404.html`.)* Write each page as `dist/tools/<slug>/index.html` and use the trailing-slash
form only if the host redirects to it; otherwise write `dist/tools/<slug>.html`. Pick one and make the
canonical URL exactly what the host serves with a 200, with no redirect:
- Cloudflare Pages serves `tools/<slug>.html` at `/tools/<slug>` (and redirects the `.html` form),
  which matches the scheme above. **Recommended.**
- The staging Caddy (`deploy/staging/Caddyfile`, `(static)` block) currently does
  `try_files {path} /index.html`, which would serve the home page for unknown `/tools/...` URLs
  (a soft 404). It needs `try_files {path} {path}.html /index.html` and a real 404 for
  `/tools/*` paths with no file, and `Cache-Control: no-cache` for `/tools/*` like the home page.
  (Owned by whoever edits `deploy/`; listed here so it is not missed.)

## Page template

Every page has the same structure. Text in `{braces}` comes from the registry.

```
<title>            {seoTitle} | Devvy Studio                      (≤ 60 characters where possible)
<meta description> {metaDescription}                               (120–155 characters)
<link canonical>   https://thedevvy.com/tools/{canonicalSlug}
og:title, og:description, og:url, og:type=website, og:image (one shared 1200x630 image per category)
twitter:card summary_large_image

Breadcrumb: Devvy Studio › Tools › {categoryName} › {seoName}
H1:         {seoName}
Lead:       {help.summary || description}
Badge:      "Runs on your device. Nothing is uploaded."     (needsBackend false)
            "Heavy tool: free, runs on your own machine in the desktop app or VS Code."  (needsBackend true;
             same wording as website/src/components/ToolsList.tsx)
            + "Uses the Devvy backend on your machine when it is running, for a better result." (usesBackendWhenAvailable)
CTA:        [Open {seoName} in Devvy]  -> https://app.thedevvy.com/?tool={slug}
            (built as "Open in Devvy (free, no signup)")
            secondary: [Download the desktop app] -> /#download ; for needsBackend: [Get the free desktop app] -> /#download
H2 How to use it          {help.steps} as an ordered list (omit if none)
H2 Example                {help.example.input} / {help.example.output} in <pre>, {help.example.note} (omit if none)
H2 Good to know           {help.notes} as a list (omit if none)
H2 More in {toolName}     links to the screen page and every sibling mode (modes and screens only)
H2 Related tools          up to 8 links: same category first, ranked by keyword overlap, then by FEATURED order
                          from website/src/data/tools.ts; then 2 links into other categories with keyword overlap
Footer strip:             "800+ tools, free and open source" -> /tools ; "Request a tool" -> /#request?tool={seoName}
```

### Name and title rules

```
seoName =
  overrides[slug].name
  ?? (kind == 'mode' && name is one word or does not contain a word of toolName)
       ? `${toolName}: ${name}`                       e.g. "Hash Generator: Text hash"
       : name                                         e.g. "Timestamp converter", "Cron expression builder"

seoTitle =
  overrides[slug].title
  ?? `${seoName}${needsBackend ? '' : ' online, free and private'}`   trimmed to fit 60 chars with " | Devvy Studio"
     (drop " online, free and private" first if too long, then the " | Devvy Studio" suffix)

metaDescription =
  overrides[slug].description
  ?? first sentence(s) of help.summary, else description, cut at a sentence or word boundary ≤ 155 chars,
     then append " Runs in your browser, no upload." if it fits and needsBackend is false.
```

`website/scripts/seo-overrides.json` (new, hand-written, small): `{ "<slug>": { "name"?, "title"?,
"description"?, "canonical"? } }`. Start with the FEATURED list in `website/src/data/tools.ts` and
the 159 one-word mode names that matter most; leave the rest to the rules. The build fails if two
pages end up with the same title.

### Structured data (JSON-LD in `<head>`)

Three blocks per page:

1. `SoftwareApplication` (for the tool):
   - `name`: seoName; `description`: metaDescription; `url`: canonical URL
   - `applicationCategory`: `DeveloperApplication` (developer, data, text, api, devops, security,
     workflows, my-tools), `BusinessApplication` (office, business), `MultimediaApplication` (images,
     media, design, social), `UtilitiesApplication` (pdf, files, utilities)
   - `operatingSystem`: `"Web, Windows, macOS, Linux"`
   - `isAccessibleForFree`: `true` (every tool is free)
   - `offers`: `{ "@type": "Offer", "price": "0", "priceCurrency": "USD" }` for every tool, heavy tools
     included. (The Pro plan, $5/month, appears only in the home page's `SoftwareApplication` offers.)
   - *(Built: `@type` is `WebApplication` for browser tools and `SoftwareApplication` for heavy tools.)*
   - `featureList`: the keywords; `softwareHelp`: link to the help on GitHub (`docs/tools/<category>.md`)
   - `isPartOf`: `{ "@type": "SoftwareApplication", "name": "Devvy Studio", "url": "https://thedevvy.com" }`
   - **Never** add `aggregateRating` or `review`: we have none, and inventing them breaks Google's
     guidelines. (Consequence: Google shows no software rich result for these pages; the markup
     still helps it understand them.)
2. `HowTo`, only when `help.steps` exists: `name` "How to {verb phrase} with Devvy" (default
   "How to use {seoName}"), `step` = each step as a `HowToStep` with `text`, `tool` = `{ "@type":
   "HowToTool", "name": "Devvy Studio" }`. Google no longer shows HowTo rich results (since 2023);
   keep it because it is accurate and cheap, but do not expect a visual change in results.
3. `BreadcrumbList`: Devvy Studio › Tools › Category › Tool. Breadcrumb results are still shown.

Validate a sample with the Rich Results Test and the Schema.org validator before launch.

### Internal linking

- Home page tools list (`ToolsList.tsx`) links each tool to `/tools/<slug>` (the page), and the page
  links to the app. Keep the direct "Open" button in the list as well.
- `/tools`: all categories with counts, each listing its screens; modes under their screen.
- `/tools/category/<id>`: H1 "{Category name} tools", one paragraph, all screens and modes in the
  category, each with its one-line description.
- Each tool page: breadcrumb, siblings ("More in {toolName}"), related tools (rules above), category
  link. Every page is reachable within three clicks from the home page.
- Footer of the home page: add "All tools" → `/tools`.

### Sitemap and robots

- `dist/sitemap.xml`: `/`, `/tools`, every `/tools/category/<id>`, and every screen and mode page
  (not aliases). `<lastmod>` = `tools.json`'s `generated` date. 703 + 1 + 17 + 1 URLs, well under the
  50,000 limit, so one file is enough.
- `robots.txt` (built by `prerender.mjs`, so it follows `VITE_SITE_URL`): `Sitemap: https://thedevvy.com/sitemap.xml`,
  plus comment lines pointing at `/llms.txt` and `/llms-full.txt`.
- Submit the sitemap in Google Search Console and Bing Webmaster Tools (see `checklist.md`).
- The app (`app.thedevvy.com`) should not compete with these pages: add `<meta name="robots"
  content="noindex">` to the hosted app build, or at least a canonical to the site. (Studio change;
  flag to whoever owns `studio/`.)

---

## Example pages (fully written)

Written from the current registry and help text. These are what the generator should produce with
the overrides shown; use them as the test fixtures for the template.

### Example 1: `/tools/cron-studio` (screen)

Override: `{ "cron-studio": { "name": "Cron expression builder and explainer", "title": "Cron expression builder and explainer | Devvy Studio" } }`.
The alias `/tools/cron-helper` ("Cron expression builder") canonicalises here.

```html
<title>Cron expression builder and explainer | Devvy Studio</title>
<meta name="description" content="Build, explain and test cron schedules in Unix, Quartz and AWS EventBridge syntax, with next run times in any time zone. Runs in your browser.">
<link rel="canonical" href="https://thedevvy.com/tools/cron-studio">
```

> Devvy Studio › Tools › Developer › Cron expression builder and explainer
>
> # Cron expression builder and explainer
>
> Cron is the standard way to tell a server "run this job every day at 9" using a short code of five
> or six fields, such as `0 9 * * *`. This screen builds a cron expression for you, explains any
> expression in plain words, and lists exactly when it will next run.
>
> **Runs on your device. Nothing is uploaded.**
>
> [Open Cron Helper in Devvy](https://app.thedevvy.com/?tool=cron-studio) · [Download the desktop app](https://thedevvy.com/#download)
>
> ## How to use it
> 1. To understand an existing schedule, paste the expression into the box. The Result panel says
>    when it runs and lists the next run times.
> 2. To build one, click a common schedule or use the Builder: for each field (minute, hour, day of
>    month, month, day of week) choose Every, Every N, Specific values or a Range.
> 3. Choose the Syntax your system uses: Unix (crontab, GitHub Actions, Kubernetes), seconds-first
>    (Spring, node-cron), Quartz or AWS EventBridge. Switching converts the expression where possible.
> 4. Set the time zone the job will run in, then check the Next runs table. Download it as CSV if
>    needed.
> 5. Copy the expression, or a ready snippet from "Use it in".
>
> ## Good to know
> - The dialects differ in ways that break schedules. Unix has five fields and counts Sunday as 0.
>   Quartz and AWS add fields, count Sunday as 1, and need a `?` in one of the two day fields. The
>   "Syntax reference" at the bottom lists every symbol.
> - In Unix cron, if both day of month and day of week are set, the job runs when either one
>   matches, not both.
> - Next runs are worked out for the time zone you choose. Your scheduler may use another: GitHub
>   Actions and EventBridge rules always run in UTC, and a crontab uses the server's own zone.
> - When clocks change for daylight saving, a job in the skipped hour runs straight after the
>   change, and a job in the repeated hour runs once.
> - Shortcuts such as `@daily` are understood but have no fields to edit. Use "Expand it" to turn
>   one into a normal expression.
> - Nothing is scheduled or run here. The expression, syntax and time zone are remembered in this
>   browser.
>
> ## Related tools
> - [Cron Manager](/tools/cron-manager): keep a list of job definitions and export them as a crontab file
> - [Timestamp converter](/tools/timestamp-converter): Unix time, ISO 8601, RFC 2822 and more, around the world
> - [Regex](/tools/regex-studio): test, explain and export regular expressions
> - [Diff](/tools/diff-tool): compare two texts and merge three versions
> - [All Developer tools](/tools/category/developer)
>
> 800+ tools, free and open source. [Browse all tools](/tools) · [Request a tool](/#request)

JSON-LD:

```json
[
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "name": "Cron expression builder and explainer",
    "description": "Build, explain and test cron schedules in Unix, Quartz and AWS EventBridge syntax, with next run times in any time zone. Runs in your browser.",
    "url": "https://thedevvy.com/tools/cron-studio",
    "applicationCategory": "DeveloperApplication",
    "operatingSystem": "Web, Windows, macOS, Linux",
    "isAccessibleForFree": true,
    "offers": { "@type": "Offer", "price": "0", "priceCurrency": "USD" },
    "featureList": ["crontab", "schedule", "cron expression", "next run", "quartz", "eventbridge", "cron builder", "cron generator"],
    "softwareHelp": { "@type": "CreativeWork", "url": "https://github.com/dineshrvl/devvy/blob/main/docs/tools/developer.md#cron-helper" },
    "isPartOf": { "@type": "SoftwareApplication", "name": "Devvy Studio", "url": "https://thedevvy.com" }
  },
  {
    "@context": "https://schema.org",
    "@type": "HowTo",
    "name": "How to build and check a cron expression",
    "tool": { "@type": "HowToTool", "name": "Devvy Studio" },
    "step": [
      { "@type": "HowToStep", "text": "To understand an existing schedule, paste the expression into the box. The Result panel says when it runs and lists the next run times." },
      { "@type": "HowToStep", "text": "To build one, click a common schedule or use the Builder: for each field (minute, hour, day of month, month, day of week) choose Every, Every N, Specific values or a Range." },
      { "@type": "HowToStep", "text": "Choose the Syntax your system uses: Unix (crontab, GitHub Actions, Kubernetes), seconds-first (Spring, node-cron), Quartz or AWS EventBridge. Switching converts the expression where possible." },
      { "@type": "HowToStep", "text": "Set the time zone the job will run in, then check the Next runs table. Download it as CSV if needed." },
      { "@type": "HowToStep", "text": "Copy the expression, or a ready snippet from \"Use it in\"." }
    ]
  },
  {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      { "@type": "ListItem", "position": 1, "name": "Devvy Studio", "item": "https://thedevvy.com/" },
      { "@type": "ListItem", "position": 2, "name": "Tools", "item": "https://thedevvy.com/tools" },
      { "@type": "ListItem", "position": 3, "name": "Developer", "item": "https://thedevvy.com/tools/category/developer" },
      { "@type": "ListItem", "position": 4, "name": "Cron expression builder and explainer" }
    ]
  }
]
```

### Example 2: `/tools/jwt-decoder` (mode of JWT)

Override: `{ "jwt-decoder": { "name": "JWT decoder", "title": "JWT decoder: decode and verify tokens | Devvy Studio",
"description": "Decode a JSON Web Token, read its claims and expiry, and check its signature with a secret, PEM key, JWK or JWKS. The token stays on your device." } }`.
Without the override the rules would give "JWT: Decode", and the registry's mode description (a
caveat) would make a poor meta description; this is why the rule prefers `help.summary`.

```html
<title>JWT decoder: decode and verify tokens | Devvy Studio</title>
<meta name="description" content="Decode a JSON Web Token, read its claims and expiry, and check its signature with a secret, PEM key, JWK or JWKS. The token stays on your device.">
<link rel="canonical" href="https://thedevvy.com/tools/jwt-decoder">
```

> Devvy Studio › Tools › Security › JWT decoder
>
> # JWT decoder
>
> A JWT (JSON Web Token) is the long three-part string, separated by dots, that many sites and APIs
> use to prove who you are after sign-in. This decodes one so you can read what it claims (who it is
> for, when it expires) and, if you supply the key, checks whether its signature is genuine.
>
> **Runs on your device. Nothing is uploaded.**
>
> [Open JWT decoder in Devvy](https://app.thedevvy.com/?tool=jwt-decoder) · [Download the desktop app](https://thedevvy.com/#download)
>
> ## How to use it
> 1. Paste the token. A leading "Bearer " and any line breaks are ignored.
> 2. Read Summary for the expiry status, algorithm and standard claims. Payload and Header show the
>    full JSON.
> 3. To check the signature, enter the shared secret (for HS256, HS384, HS512) or paste the public
>    key, certificate, JWK or JWKS (for RS, PS, ES and EdDSA).
>
> ## Good to know
> - Anyone can read a JWT: the contents are only Base64URL-encoded, not encrypted. Decoding one
>   proves nothing about who made it. Only a valid signature does.
> - Signature and Status are separate checks. A token can have a valid signature and still be
>   expired; a server would reject it.
> - Warnings point out risky tokens: alg "none" (unsigned), times given in milliseconds, or a header
>   that supplies its own key.
> - Encrypted tokens (JWE, five parts) cannot be read.
> - The token and keys stay on this device. Even so, treat a live token like a password and avoid
>   pasting production tokens into tools you do not control.
> - Times are shown in UTC and in this device's local time.
>
> ## More in JWT
> - [JWT](/tools/jwt-tools): decode, check and sign JSON Web Tokens
> - [Sign a JWT](/tools/jwt-generator): create a signed token from a JSON payload, for testing an API or a login flow
>
> ## Related tools
> - [JWT Inspector](/tools/jwt-inspect): read claims with real dates and see what is expired, unsigned or risky
> - [Key and Secret Generators](/tools/key-generators): key pairs, RSA and SSH keys, random secrets
> - [Hash Generator](/tools/hashing): MD5 to BLAKE3, with optional HMAC
> - [Base64 decode](/tools/base64-decode): decode Base64 text or files
> - [All Security tools](/tools/category/security)
>
> 800+ tools, free and open source. [Browse all tools](/tools) · [Request a tool](/#request)

JSON-LD: `SoftwareApplication` as in example 1 with `name` "JWT decoder", `applicationCategory`
`DeveloperApplication`, `featureList` `["jwt debugger", "jwt verify", "token expiry", "json web token",
"bearer", "jws"]`, `softwareHelp` `docs/tools/security.md#decode`; `HowTo` "How to decode and verify a
JWT" with the three steps; `BreadcrumbList` Devvy Studio › Tools › Security
(`/tools/category/security`) › JWT decoder.

### Example 3: `/tools/pdf-merge` (mode of PDF Organise)

Override: `{ "pdf-merge": { "name": "Merge PDF files", "title": "Merge PDF files on your device, no upload | Devvy Studio" } }`.

```html
<title>Merge PDF files on your device, no upload | Devvy Studio</title>
<meta name="description" content="Join two or more PDFs into one file, in the order you choose or by file name. Combine chapters, scans or attachments. Runs in your browser, no upload.">
<link rel="canonical" href="https://thedevvy.com/tools/pdf-merge">
```

> Devvy Studio › Tools › PDF › Merge PDF files
>
> # Merge PDF files
>
> Joins two or more PDFs into one file, each document following the one before it. Use it to
> combine chapters, scans or attachments into a single document.
>
> **Runs on your device. Nothing is uploaded.**
>
> [Open Merge PDF files in Devvy](https://app.thedevvy.com/?tool=pdf-merge) · [Download the desktop app](https://thedevvy.com/#download)
>
> ## How to use it
> 1. Add at least two PDFs.
> 2. Keep the order in which you added them, or choose By file name to sort them. Numbers in names
>    sort naturally, so 2 comes before 10.
> 3. Download the result. It is named after the first file, with -merged added.
>
> ## Good to know
> - Bookmarks are not carried into the merged file, and form fields may stop being fillable. Page
>   content and comments are kept.
> - The title and author of the originals are not kept.
> - Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).
>
> ## More in PDF Organise
> - [Split](/tools/pdf-split): split one PDF into several files
> - [Extract pages](/tools/pdf-extract) · [Delete pages](/tools/pdf-delete-pages) ·
>   [Reorder](/tools/pdf-reorder) · [Rotate](/tools/pdf-rotate) · [Reverse](/tools/pdf-reverse) ·
>   [Interleave](/tools/pdf-interleave) · [N-up](/tools/pdf-n-up) · [Booklet](/tools/pdf-booklet) ·
>   [Duplicate pages](/tools/pdf-duplicate) · [Delete blank pages](/tools/pdf-delete-blank) ·
>   [Odd or even pages](/tools/pdf-extract-odd-even)
> - [PDF Organise](/tools/pdf-organise): all page tools on one screen
>
> ## Related tools
> - [PDF Studio](/tools/pdf-workspace): view, annotate, reorder, fill forms and sign in one place
> - [Fill PDF Form](/tools/pdf-form-filler): fill in a form beside a view of the pages
> - [PDF Page Layout](/tools/pdf-layout): crop, number, stamp and watermark pages
> - [PDF Convert](/tools/pdf-convert): pages to images, images and Office files to PDF
> - [All PDF tools](/tools/category/pdf)
>
> 800+ tools, free and open source. [Browse all tools](/tools) · [Request a tool](/#request)

JSON-LD: `SoftwareApplication` with `name` "Merge PDF files", `applicationCategory`
`UtilitiesApplication`, free offer, `featureList` `["combine", "join", "concatenate"]` (add
"merge pdf", "combine pdf" in the override's keywords), `softwareHelp` `docs/tools/pdf.md#merge`;
`HowTo` "How to merge PDF files" with the three steps; `BreadcrumbList` Devvy Studio › Tools › PDF
(`/tools/category/pdf`) › Merge PDF files.

---

## Implementation steps

Order matters: data first, then components, then the prerender loop, then hosting.

### 1. Export help from the registry (`website/scripts/registry-entry.ts`)

Add a second export next to `websiteTools()`, so `tools.json` (which the home page bundles into the
client) does not grow:

```ts
export function toolPages() {
  return allEntries().map((e) => ({
    slug: e.slug,
    target: e.tool.id,                                  // the screen; aliases canonicalise here
    help: e.mode?.help ?? (e.mode ? undefined : e.tool.help) ?? null,
    keywords: e.mode?.keywords ?? (e.mode ? [] : e.tool.keywords) ?? [],   // not cut to 8
    siblings: e.tool.modes?.map((m) => m.id) ?? [],
  }));
}
```

(For an alias the help is the screen's help; for a screen with modes and no help of its own, use
the first sentence of each mode's summary to build an overview.)

### 2. Write the data (`website/scripts/tools.mjs`)

After writing `tools.json`, call `mod.toolPages()` and write `website/src/data/tool-pages.json`.
Commit it like `tools.json` (Cloudflare Pages does not run `npm run tools`). Print the counts of
indexable pages and the number of pages with no help, so gaps are visible.

### 3. Overrides (`website/scripts/seo-overrides.json`)

New hand-written file as described above. Seed it with the three examples in this document and the
FEATURED slugs from `website/src/data/tools.ts`.

### 4. Components (`website/src/pages/`)

- `ToolPage.tsx`, `ToolsIndex.tsx`, `CategoryPage.tsx`, built from `components/ui.tsx` (`Container`,
  `SectionHead`, `Steps`) so they match the site and Tailwind picks up their classes.
- A small `seo.ts` with `seoName`, `seoTitle`, `metaDescription`, `related(slug)` and `jsonLd(slug)`
  as pure functions, unit-tested (unique titles, length limits, no rating fields, every linked slug
  exists).
- The site's `Nav` and `Footer` use `#section` links that only work on `/`. Give them a `base` prop
  (`''` on the home page, `'/'` elsewhere) so links become `/#pricing` on tool pages.

### 5. Server entry (`website/src/entry-server.tsx`)

Keep `render()` for the home page and add:

```ts
export function renderTool(slug: string): { html: string; head: string }
export function renderCategory(id: string): { html: string; head: string }
export function renderToolsIndex(): { html: string; head: string }
export function pageList(): { path: string; kind: 'tool' | 'category' | 'index'; slug?: string; indexable: boolean }[]
```

`head` is the `<title>`, meta description, canonical, Open Graph and JSON-LD `<script
type="application/ld+json">` tags as a string (JSON escaped with `<` → `<`).

### 6. Prerender loop (`website/scripts/prerender.mjs`)

Today it imports `render` from `dist-ssr/entry-server.js`, replaces `<!--app-html-->` in
`dist/index.html`, and deletes `dist-ssr`. Extend it:

1. Read `dist/index.html` once as the **template** before writing the home page.
2. Write the home page as now.
3. For tool, category and index pages, start from the template and:
   - replace the template's `<title>…</title>`, `meta name="description"` and `og:*` tags with
     `head` (remove the originals, then insert `head` before `</head>`);
   - replace `<!--app-html-->` with `html`;
   - **remove the `<script type="module" src="/assets/…">` tag and any `modulepreload` links.** The
     client entry (`src/main.tsx`) hydrates `<App />`, which would not match a tool page's markup.
     Tool pages are static HTML; keep the inline theme script and the CSS `<link>`. (If an
     interactive bit is ever needed, add a second, tiny Vite entry for tool pages instead.)
4. Write `dist/tools/<slug>.html` (see "Files and hosting"), `dist/tools.html` or `dist/tools/index.html`
   for the index (match the host), and `dist/tools/category/<id>.html`.
5. Write `dist/sitemap.xml` from `pageList()` (indexable only), with `lastmod` from `tools.json`.
6. Fail the build on: duplicate titles, a canonical pointing at a page that was not written, a
   description over 160 characters, or a related link to a missing slug.
7. Then delete `dist-ssr` as now. Log "prerendered N tool pages, M categories, sitemap with K URLs".

### 7. Website wiring

- `ToolsList.tsx`: each row links to `/tools/<slug>`; keep the existing "Open in app" action.
- `Footer.tsx`: "All tools" → `/tools`.
- `public/robots.txt`: `Sitemap:` line.
- `public/_headers`: `/tools/*` → `Cache-Control: public, max-age=0, must-revalidate`.

### 8. Check before launch

- `npm run build`, then `npx wrangler pages dev dist`: open `/tools/cron-studio`,
  `/tools/cron-helper` (canonical to `cron-studio`), `/tools/jwt-decoder`, `/tools/pdf-merge`, a
  needsBackend tool such as `/tools/pdf-ocr-tools`, `/tools/category/workflows` and an unknown
  `/tools/nope` (must be a 404, not the home page).
- View source with JavaScript disabled: the whole page is there.
- Rich Results Test on the three examples; Lighthouse SEO score on one page.
- Count (December 2026): 1,056 tool pages (846 indexed, 210 alias pages), sitemap 898 URLs; 36 retired tool pages redirect (`_redirects`).
