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

### Landmarks and a skip link
Screen-reader users jump between landmarks; one main per page, and label repeated navs.
```
<a href="#main" class="skip">Skip to content</a>
<header><nav aria-label="Primary"><a href="/" aria-current="page">Home</a> · <a href="/docs">Docs</a></nav></header>
<main id="main" tabindex="-1"><h1>Orders</h1><p>Content</p></main>
<aside aria-labelledby="help-title"><h2 id="help-title">Help</h2></aside>
<footer><nav aria-label="Footer"><a href="/privacy">Privacy</a></nav></footer>
<style>.skip{position:absolute;left:-999px}.skip:focus{left:8px;top:8px;background:#fff;padding:4px}</style>
```

### Accessible form errors
```
<form novalidate>
  <label for="email">Email</label>
  <input id="email" type="email" aria-invalid="true" aria-describedby="email-err" value="not-an-email">
  <p id="email-err" role="alert" style="color:#b91c1c">Enter an email like name@example.com</p>
  <button>Save</button>
</form>
```

### Button or link?
```
<a href="/orders/42">View order</a>                 <!-- goes somewhere: a link -->
<button type="button" onclick="this.textContent='Saved'">Save</button>   <!-- does something: a button -->
<!-- avoid <div onclick>: not focusable, no keyboard, not announced as a control -->
```

## Forms in depth

### Built-in validation
```
<form onsubmit="event.preventDefault(); this.querySelector('output').value = 'valid!'">
  <input name="user" required minlength="3" maxlength="20" pattern="[a-z0-9_]+" title="lower case letters, digits, _" placeholder="username">
  <input name="age" type="number" min="18" max="120" step="1" placeholder="age">
  <input name="site" type="url" placeholder="https://…">
  <button>Submit</button> <output></output>
</form>
<style>input:user-invalid{outline:2px solid #dc2626}</style>
```

### Autocomplete and mobile keyboards
```
<input name="email" type="email" autocomplete="email">
<input name="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456">
<input name="new-password" type="password" autocomplete="new-password">
<input name="street" autocomplete="street-address" placeholder="Street">
<input name="amount" inputmode="decimal" placeholder="0.00">
<input type="search" enterkeyhint="search" placeholder="Search">
```

### Range, colour, file and output
```
<form oninput="out.value = a.valueAsNumber * 2">
  <input type="range" id="a" min="0" max="50" value="10"> × 2 = <output name="out" for="a">20</output>
</form>
<input type="color" value="#4f46e5">
<input type="file" accept=".csv,image/*" multiple>
<input type="datetime-local" value="2026-03-14T09:30">
```

## More elements

### Progress, meter, time and inline semantics
```
<progress value="70" max="100">70%</progress>
<meter value="0.8" low="0.3" high="0.7" optimum="0.2">80%</meter>
<p>Published <time datetime="2026-03-14T09:30Z">14 March</time>.
Press <kbd>Ctrl</kbd>+<kbd>C</kbd>. <abbr title="Kubernetes">K8s</abbr> is <mark>highlighted</mark>.
H<sub>2</sub>O, x<sup>2</sup>, <del>old</del> <ins>new</ins>, <code>npm ci</code>, <q>a short quote</q></p>
```

### Exclusive accordion and search
details with the same name close each other (Baseline 2024).
```
<search><form><input type="search" name="q" placeholder="Search docs"></form></search>
<details name="faq" open><summary>What is Devvy?</summary><p>A toolbox.</p></details>
<details name="faq"><summary>Is it free?</summary><p>For staff, yes.</p></details>
<details name="faq"><summary>Where are the docs?</summary><p>In the app.</p></details>
```

### Dialog that returns a value
```
<dialog id="ask">
  <form method="dialog">
    <p>Delete this file?</p>
    <button value="cancel">Cancel</button> <button value="ok">Delete</button>
  </form>
</dialog>
<button onclick="document.getElementById('ask').showModal()">Delete…</button> <span id="res"></span>
<script>
  const ask = document.getElementById('ask');
  ask.addEventListener('close', () => { document.getElementById('res').textContent = 'You chose: ' + ask.returnValue; });
</script>
```

### inert, hidden and contenteditable
```
<div inert style="opacity:.5"><button>Cannot focus me</button> <input placeholder="or me"></div>
<p hidden>Not shown and not read out</p>
<p hidden="until-found">Found by Ctrl+F, then shown</p>
<div contenteditable="plaintext-only" style="border:1px dashed #999;padding:4px">Edit me</div>
```

## Performance and embedding

### Loading scripts, styles and fonts
```norun
<head>
  <link rel="preconnect" href="https://cdn.example.com" crossorigin>
  <link rel="preload" href="/fonts/inter.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/app.css">
  <script src="/app.js" defer></script>              <!-- runs after parsing, in order -->
  <script src="/analytics.js" async></script>        <!-- runs when loaded, any order -->
  <script type="module" src="/main.js"></script>     <!-- deferred by default -->
  <link rel="modulepreload" href="/chunk.js">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="manifest" href="/manifest.webmanifest">
</head>
```

### Lazy images and priority hints
```norun
<img src="hero.avif" alt="Team at work" width="1200" height="600" fetchpriority="high">   <!-- the LCP image -->
<img src="chart.png" alt="Sales by month" width="600" height="300" loading="lazy" decoding="async">
<iframe src="https://www.youtube-nocookie.com/embed/xyz" title="Demo video" loading="lazy" width="560" height="315"></iframe>
<!-- width and height reserve space, so the page does not jump while images load -->
```

### Sandboxed iframes
```norun
<!-- sandbox turns everything off except what you list: here no same-origin access, popups or top navigation -->
<!-- allow sets the permissions policy for the frame -->
<iframe src="https://widget.example.com" title="Widget"
        sandbox="allow-scripts allow-forms"
        allow="clipboard-write"
        referrerpolicy="no-referrer"></iframe>
<iframe srcdoc="<p>Inline HTML</p>" sandbox></iframe>
```
