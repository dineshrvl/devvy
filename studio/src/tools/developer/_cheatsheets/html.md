---
lang: html
run: html
docs: MDN HTML elements | https://developer.mozilla.org/en-US/docs/Web/HTML/Element
docs: HTML living standard | https://html.spec.whatwg.org/
---
HTML elements people use every day. Preview shows the example in a sandboxed frame; edit it and the preview follows.

## Document

### Page skeleton
```
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Page title</title>
  <meta name="description" content="One sentence for search results.">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/styles.css">
  <script type="module" src="/app.js"></script>
</head>
<body>
  <h1>Hello</h1>
</body>
</html>
```

### Social and SEO meta tags
```norun
<link rel="canonical" href="https://example.com/page/">
<meta property="og:title" content="Page title">
<meta property="og:description" content="Short summary">
<meta property="og:image" content="https://example.com/og.png">
<meta property="og:type" content="website">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0f172a">
<meta name="robots" content="noindex">
```

### Semantic layout
```
<header><nav aria-label="Main"><a href="/">Home</a> · <a href="/docs">Docs</a></nav></header>
<main>
  <article>
    <h1>Article title</h1>
    <p>Published <time datetime="2026-03-14">14 March 2026</time></p>
    <section><h2>Section</h2><p>Text…</p></section>
    <aside>Related links</aside>
  </article>
</main>
<footer><small>© 2026 Example</small></footer>
```

## Text

### Headings, paragraphs and inline text
```
<h2>Heading level 2</h2>
<p>Text with <strong>importance</strong>, <em>emphasis</em>, <mark>highlight</mark>,
<code>inline code</code>, <kbd>Ctrl</kbd>+<kbd>C</kbd>, H<sub>2</sub>O and E=mc<sup>2</sup>.</p>
<p>A line<br>break, and an <abbr title="HyperText Markup Language">HTML</abbr> abbreviation.</p>
<blockquote cite="https://example.com">A quotation.</blockquote>
<pre><code>preformatted
  code block</code></pre>
<hr>
```

### Lists
```
<ul><li>Unordered</li><li>List</li></ul>
<ol start="3" reversed><li>Three</li><li>Two</li></ol>
<dl><dt>Term</dt><dd>Definition</dd></dl>
```

### Links
```
<a href="https://example.com" target="_blank" rel="noopener noreferrer">External link</a>
<a href="#section-2">Jump to a section</a>
<a href="mailto:hi@example.com?subject=Hello">Email us</a>
<a href="tel:+442079460958">Call us</a>
<a href="/report.pdf" download>Download the report</a>
```

## Media

### Images
```
<img src="https://picsum.photos/320/180" alt="Describe the picture" width="320" height="180" loading="lazy" decoding="async">
<figure>
  <img src="https://picsum.photos/200/100" alt="A sample photo" width="200" height="100">
  <figcaption>A caption</figcaption>
</figure>
```

### Responsive images
```norun
<picture>
  <source srcset="hero.avif" type="image/avif">
  <source srcset="hero.webp" type="image/webp">
  <img src="hero.jpg" alt="Hero" width="1200" height="600"
       srcset="hero-600.jpg 600w, hero-1200.jpg 1200w" sizes="(max-width: 600px) 100vw, 1200px">
</picture>
```

### Video, audio and iframes
```norun
<video src="clip.mp4" controls muted playsinline poster="poster.jpg" preload="metadata">
  <track kind="captions" src="clip.vtt" srclang="en" label="English" default>
</video>
<audio src="podcast.mp3" controls></audio>
<iframe src="https://www.youtube-nocookie.com/embed/ID" title="Video" loading="lazy" allowfullscreen></iframe>
```

## Forms

### A complete form
```
<form action="/signup" method="post">
  <label for="email">Email</label>
  <input id="email" name="email" type="email" required autocomplete="email" placeholder="you@example.com">

  <label for="pw">Password</label>
  <input id="pw" name="password" type="password" minlength="12" required autocomplete="new-password">

  <label><input type="checkbox" name="terms" required> I accept the terms</label>
  <button type="submit">Sign up</button>
</form>
```

### Input types
```
<input type="text" pattern="[A-Z]{3}" title="Three capital letters">
<input type="number" min="0" max="10" step="0.5" value="2">
<input type="range" min="0" max="100" value="40">
<input type="date"> <input type="time"> <input type="datetime-local">
<input type="color" value="#3b82f6"> <input type="file" accept="image/*" multiple>
<input type="search" placeholder="Search"> <input type="tel"> <input type="url">
```

### Select, radio, textarea and fieldset
```
<fieldset>
  <legend>Plan</legend>
  <label><input type="radio" name="plan" value="free" checked> Free</label>
  <label><input type="radio" name="plan" value="pro"> Pro</label>
</fieldset>
<select name="country">
  <optgroup label="Europe"><option value="uk">United Kingdom</option><option value="fr" selected>France</option></optgroup>
</select>
<input list="langs" placeholder="Language"><datalist id="langs"><option value="JavaScript"><option value="Python"></datalist>
<textarea name="msg" rows="3" maxlength="500">Hello</textarea>
```

## Interactive

### Details and summary
```
<details open>
  <summary>Show more</summary>
  <p>Hidden content that toggles without JavaScript.</p>
</details>
```

### Dialog
```
<dialog id="dlg"><p>Hello from a dialog</p><form method="dialog"><button>Close</button></form></dialog>
<button onclick="document.getElementById('dlg').showModal()">Open dialog</button>
```

### Popover
```
<button popovertarget="tip">Toggle popover</button>
<div id="tip" popover>Shown in the top layer. Press Esc to close.</div>
```

### Tables
```
<table>
  <caption>Quarterly sales</caption>
  <thead><tr><th scope="col">Quarter</th><th scope="col">Revenue</th></tr></thead>
  <tbody>
    <tr><th scope="row">Q1</th><td>€120k</td></tr>
    <tr><th scope="row">Q2</th><td>€150k</td></tr>
  </tbody>
  <tfoot><tr><th scope="row">Total</th><td>€270k</td></tr></tfoot>
</table>
```

## Accessibility

### Labels and ARIA basics
Use a native element before reaching for ARIA.
```
<button aria-label="Close" aria-expanded="false">✕</button>
<img src="https://picsum.photos/40" alt="" role="presentation">
<div role="status" aria-live="polite">Saved</div>
<input aria-describedby="hint" placeholder="Username"><small id="hint">3 to 20 letters</small>
<a href="#main" class="skip">Skip to content</a>
```

### Data attributes and templates
```
<ul id="list" data-sort="asc"></ul>
<template id="row"><li class="item"></li></template>
<script>
  const t = document.getElementById('row');
  for (const name of ['Ada', 'Lin']) {
    const li = t.content.cloneNode(true);
    li.querySelector('li').textContent = name;
    document.getElementById('list').append(li);
  }
</script>
```
