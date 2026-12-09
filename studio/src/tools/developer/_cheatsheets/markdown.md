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
