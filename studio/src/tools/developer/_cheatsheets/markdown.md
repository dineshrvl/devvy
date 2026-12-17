---
lang: markdown
run: markdown
docs: CommonMark | https://commonmark.org/help/
docs: GitHub Flavored Markdown | https://github.github.com/gfm/
---
CommonMark with the GitHub extras (tables, task lists, strikethrough, autolinks, footnotes, alerts). Preview renders the example as GitHub would, near enough; GitHub alerts show as quotes here.

## Text

### Headings
~~~~
# Heading 1
## Heading 2
### Heading 3

Alternative heading 1
=====================
~~~~

### Emphasis
~~~~
*italic* or _italic_
**bold** or __bold__
***bold italic***
~~strikethrough~~
`inline code`
Line one with two trailing spaces  
or a backslash\
makes a line break.
~~~~

### Paragraphs, quotes and rules
~~~~
A paragraph is separated by a blank line.

> A quote.
>
> > A nested quote.

---
~~~~

### Escaping
~~~~
\*not italic\*, \# not a heading, 1\. not a list, \`not code\`
~~~~

## Lists

### Bullet and numbered lists
~~~~
- Item
- Item
  - Nested (indent two spaces)
    - Deeper

1. First
2. Second
   1. Nested numbered
3. Numbers can all be 1.
~~~~

### Task lists
~~~~
- [x] Write the docs
- [ ] Ship it
- [ ] Celebrate
~~~~

## Links and images

### Links
~~~~
[Inline link](https://example.com "Optional title")
<https://example.com> and https://example.com (autolinks)
[Reference link][docs] and [docs] again.
[Jump to a heading](#tables)

[docs]: https://example.com/docs
~~~~

### Images
~~~~
![Alt text](https://picsum.photos/120/60 "Title")
[![Image that links](https://picsum.photos/60/30)](https://example.com)
<img src="https://picsum.photos/80/40" width="80" alt="HTML for sizing">
~~~~

## Code

### Code blocks with highlighting
~~~~
```js
const greet = (name) => `Hello, ${name}`;
```

```diff
- removed line
+ added line
```

    Four-space indent also makes a code block.
~~~~

### Code containing backticks
~~~~
`` Use `code` inside inline code ``

````md
```js
console.log("a fenced block inside a fenced block");
```
````
~~~~

## Tables

### Tables and alignment
~~~~
| Tool   | Language | Stars |
| :----- | :------: | ----: |
| jq     | C        | 31k   |
| ripgrep| Rust     | 50k   |
| `fd`   | Rust     | 35k   |
~~~~

## GitHub extras

### Footnotes
~~~~
Markdown was created in 2004.[^1]

[^1]: By John Gruber, with Aaron Swartz.
~~~~

### Alerts
~~~~
> [!NOTE]
> Useful information.

> [!WARNING]
> Critical content demanding attention.
~~~~

### Collapsible sections
~~~~
<details>
<summary>Click to expand</summary>

Hidden **Markdown** content.

</details>
~~~~

### Mentions, references and emoji
On GitHub these link to people, issues and commits.
~~~~
@octocat please review #123 and org/repo#45, fixed in a5c3785.
:rocket: :white_check_mark:
~~~~

### Maths and diagrams
GitHub renders $...$ maths and mermaid code blocks.
~~~~
Inline $E = mc^2$ and a block:

$$
\sum_{i=1}^{n} i = \frac{n(n+1)}{2}
$$

```mermaid
graph LR
  A[Write] --> B[Preview] --> C[Publish]
```
~~~~

### Front matter
Many site generators read YAML at the top of the file.
~~~~ norun
---
title: Release notes
date: 2026-03-14
tags: [release, changelog]
---

# Release notes
~~~~

### Comments
~~~~
<!-- This is not shown in the rendered page -->
Visible text.
~~~~

## Links in depth

### Reference-style links
Keeps long URLs out of the text; the definitions can go anywhere and do not render.
~~~~
See the [runbook][rb] and the [deploy guide][].

[rb]: https://wiki.example.com/shop/runbook "Shop runbook"
[deploy guide]: ./docs/deploy.md
~~~~

### Links to headings and lines
Heading anchors are the text in lower case, spaces as hyphens, most punctuation removed.
~~~~
[Jump to setup](#local-setup)
[Config section](docs/config.md#kafka-settings)
[Line 42 on Bitbucket](src/App.java#lines-42)
[Lines 10-20 on GitHub](src/App.java#L10-L20)
~~~~

### Autolinks and plain URLs
~~~~
<https://example.com> and <ops@example.com>
GitHub also links https://example.com on its own.
Stop a link: `https://example.com` or https\://example.com
~~~~

## Tables in depth

### Pipes, code and line breaks inside cells
Escape a pipe as \|; use <br> for a line break inside a cell.
~~~~
| Command | Meaning |
|---------|---------|
| `a \| b` | pipe output of a into b |
| `kubectl get pods -o wide` | pods with node<br>and IP |
| **bold**, [link](https://example.com) | inline formatting works |
~~~~

### Generate a table from data
Tables are tedious by hand; generate them.
~~~~ norun
column -t -s, data.csv                                   # check alignment first
csvlook data.csv                                         # csvkit: Markdown-ish table
jq -r '(.[0] | keys_unsorted | "| " + join(" | ") + " |"), (.[] | [.[] | tostring] | "| " + join(" | ") + " |")' data.json
~~~~

## Diagrams

### Mermaid sequence diagram
~~~~
```mermaid
sequenceDiagram
  participant A as Edge device
  participant G as Gateway
  participant N as Shop API
  A->>G: session up
  G->>N: event (Kafka)
  N-->>G: ack
```
~~~~

### Mermaid flowchart with decisions
~~~~
```mermaid
flowchart TD
  start([Alert fires]) --> check{Link up?}
  check -- yes --> app[Check the service]
  check -- no --> net[Check the network path]
  app --> done([Resolved])
  net --> done
```
~~~~

### Mermaid state diagram
~~~~
```mermaid
stateDiagram-v2
  [*] --> Pending
  Pending --> Running
  Running --> Succeeded
  Running --> Failed
  Failed --> Pending: retry
```
~~~~

## Documents people write

### README skeleton
~~~~
# shop-api

One sentence on what this service does and who uses it.

## Run locally

```bash
docker compose up -d
./mvnw spring-boot:run
```

## Configuration

| Variable | Default | Meaning |
|----------|---------|---------|
| `KAFKA_BOOTSTRAP` | `localhost:9092` | Kafka brokers |

## Deploy

See [the runbook](docs/runbook.md).
~~~~

### Pull request description
~~~~
## What
Adds retry with backoff to the Kafka producer.

## Why
Messages were dropped during broker restarts (Shop-1234).

## How to test
- [ ] `./mvnw verify`
- [ ] Restart a broker in the dev stack; no errors in the logs

## Risk
Low: behind the `producer.retry.enabled` flag.
~~~~

### Changelog (Keep a Changelog style)
~~~~
## [1.5.0] - 2026-03-14
### Added
- Retry with backoff for the Kafka producer.
### Fixed
- Wrong time zone in the nightly report.
### Removed
- The deprecated `/v1/status` endpoint.
~~~~

## Where Markdown differs

### GitHub, Bitbucket, Confluence and Jira
~~~~ norun
GitHub            GFM: tables, task lists, alerts, mermaid, maths, footnotes
Bitbucket Cloud   CommonMark-based: tables and code; no alerts; [TOC] for a table of contents
Confluence        pastes Markdown via Insert > Markup; native format is not Markdown
Jira              wiki markup in older editors: *bold*, {code}...{code}, h2. Heading
~~~~

### Lint and format
~~~~ norun
npx markdownlint-cli2 "**/*.md"
npx prettier --write "**/*.md"
npx markdown-link-check README.md        # find broken links
~~~~
