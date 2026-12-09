---
lang: css
run: css
docs: MDN CSS reference | https://developer.mozilla.org/en-US/docs/Web/CSS/Reference
docs: Flexbox guide | https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/CSS_layout/Flexbox
docs: Grid guide | https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/CSS_layout/Grids
---
Modern CSS (Baseline 2025). Preview applies the CSS to the sample HTML under it in a sandboxed frame; edit either one.

## Selectors

### Basic selectors and combinators
```
.card { border: 1px solid #ccc; padding: 8px; }    /* class */
#main h2 { color: teal; }                           /* descendant */
ul > li { list-style: square; }                     /* direct child */
h2 + p { font-weight: bold; }                       /* next sibling */
a[href^="https"] { color: green; }                  /* attribute starts with */
```
```input
<div id="main"><h2>Title</h2><p>First paragraph</p><p>Second</p></div>
<ul><li>One</li><li>Two</li></ul>
<a href="https://example.com">secure</a> <a href="/local">local</a>
<div class="card">Card</div>
```

### Pseudo-classes
```
li:first-child { color: crimson; }
li:nth-child(even) { background: #eef; }
li:not(.done):hover { text-decoration: underline; }
input:focus-visible { outline: 2px solid royalblue; }
input:invalid { border-color: red; }
```
```input
<ul><li>First</li><li class="done">Done</li><li>Third</li><li>Fourth</li></ul>
<input type="email" value="not-an-email">
```

### :is, :where and :has
:has selects a parent by what it contains.
```
:is(h1, h2, h3):hover { color: purple; }
.card:has(img) { border: 2px solid orange; }
form:has(input:invalid) button { opacity: .4; }
:where(.btn) { padding: 4px 10px; }   /* zero specificity */
```
```input
<h2>Hover me</h2>
<div class="card">No image</div>
<div class="card"><img src="https://picsum.photos/40" alt=""> With image</div>
<form><input type="email" value="bad" required><button class="btn">Send</button></form>
```

### Pseudo-elements
```
.quote::before { content: "“"; font-size: 2em; color: #999; }
p::first-line { font-weight: bold; }
::selection { background: gold; }
input::placeholder { color: #aaa; }
```
```input
<p class="quote">Simplicity is prerequisite for reliability. This sentence wraps onto a second line when the frame is narrow.</p>
<input placeholder="Placeholder">
```

## Box and text

### Box model
```
*, *::before, *::after { box-sizing: border-box; }
.box {
  width: 200px; padding: 16px; margin: 8px auto;
  border: 2px solid #334155; border-radius: 12px;
  box-shadow: 0 4px 12px rgb(0 0 0 / .15);
}
```
```input
<div class="box">200px wide including padding and border</div>
```

### Typography
```
body { font: 16px/1.5 system-ui, sans-serif; }
h1 { font-size: clamp(1.5rem, 4vw + 1rem, 3rem); letter-spacing: -.02em; text-wrap: balance; }
p { max-width: 60ch; text-wrap: pretty; }
.clip { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; width: 160px; }
.clamp { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; width: 200px; }
```
```input
<h1>A balanced heading that wraps nicely</h1>
<p class="clip">This line is too long and ends with an ellipsis</p>
<p class="clamp">This paragraph is clamped to two lines no matter how much text it contains, which is handy for cards and previews.</p>
```

### Colours and units
```
:root { --brand: oklch(62% 0.19 255); }
.a { color: var(--brand); background: color-mix(in oklch, var(--brand) 15%, white); padding: 1rem; }
.b { color: rgb(30 41 59 / 80%); width: 50%; margin-top: 1em; }
.c { height: 4dvh; background: hsl(150 60% 45%); }
```
```input
<div class="a">oklch brand colour with a mixed tint</div>
<div class="b">rgb with alpha, 50% wide</div>
<div class="c"></div>
```

## Flexbox

### Row with space between, centred vertically
```
.bar { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 8px; background: #eef; }
```
```input
<div class="bar"><strong>Logo</strong><span>Menu</span><button>Sign in</button></div>
```

### Centre anything
```
.center { display: flex; justify-content: center; align-items: center; height: 120px; background: #f1f5f9; }
```
```input
<div class="center"><div>Centred</div></div>
```

### Grow, shrink and wrap
flex: 1 means grow to fill; flex-wrap lets items move to the next line.
```
.row { display: flex; flex-wrap: wrap; gap: 8px; }
.row > div { flex: 1 1 120px; padding: 8px; background: #dbeafe; }
.row > .fixed { flex: 0 0 80px; background: #fde68a; }
```
```input
<div class="row"><div class="fixed">80px</div><div>grows</div><div>grows</div><div>grows</div></div>
```

### Column layout and alignment of one item
```
.col { display: flex; flex-direction: column; gap: 6px; height: 160px; border: 1px dashed #999; }
.col > .push { margin-top: auto; }      /* pushes to the end */
.col > .self { align-self: flex-end; }
```
```input
<div class="col"><div>Top</div><div class="self">Right-aligned</div><div class="push">Bottom</div></div>
```

## Grid

### Responsive card grid without media queries
```
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 12px; }
.grid > div { padding: 16px; background: #e0e7ff; border-radius: 8px; }
```
```input
<div class="grid"><div>1</div><div>2</div><div>3</div><div>4</div><div>5</div></div>
```

### Named template areas
```
.page {
  display: grid; gap: 6px; min-height: 200px;
  grid-template: "head head" auto "side main" 1fr "foot foot" auto / 120px 1fr;
}
header { grid-area: head; } aside { grid-area: side; } main { grid-area: main; } footer { grid-area: foot; }
.page > * { background: #f1f5f9; padding: 6px; }
```
```input
<div class="page"><header>Header</header><aside>Sidebar</aside><main>Main</main><footer>Footer</footer></div>
```

### Spanning and placing
```
.g { display: grid; grid-template-columns: repeat(4, 1fr); grid-auto-rows: 50px; gap: 4px; }
.g > div { background: #fecaca; }
.wide { grid-column: span 2; }
.tall { grid-row: 1 / 3; grid-column: 4; background: #bbf7d0 !important; }
```
```input
<div class="g"><div class="wide">span 2</div><div>b</div><div class="tall">rows 1-2</div><div>c</div><div>d</div><div>e</div></div>
```

### Centre with grid
```
.wrap { display: grid; place-items: center; height: 120px; background: #fef3c7; }
```
```input
<div class="wrap"><span>Centred with place-items</span></div>
```

## Responsive

### Media queries
```
.cols { display: grid; gap: 8px; }
@media (min-width: 600px) { .cols { grid-template-columns: 1fr 1fr; } }
@media (prefers-color-scheme: dark) { body { background: #0f172a; color: #e2e8f0; } }
@media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
.cols > div { background: #e2e8f0; padding: 8px; color: #0f172a; }
```
```input
<div class="cols"><div>Stacked below 600px</div><div>Side by side above</div></div>
```

### Container queries
```
.card-wrap { container-type: inline-size; resize: horizontal; overflow: auto; border: 1px dashed #999; width: 300px; }
.card { display: grid; gap: 8px; }
@container (min-width: 400px) { .card { grid-template-columns: 100px 1fr; } }
```
```input
<div class="card-wrap"><div class="card"><img src="https://picsum.photos/100/70" alt=""><p>Drag the corner to widen the container past 400px.</p></div></div>
```

## Modern CSS

### Custom properties and nesting
```
.btn {
  --bg: #2563eb;
  background: var(--bg); color: white; border: 0; padding: 8px 14px; border-radius: 8px;
  &:hover { --bg: #1d4ed8; }
  &.danger { --bg: #dc2626; }
  & + & { margin-left: 8px; }
}
```
```input
<button class="btn">Save</button><button class="btn danger">Delete</button>
```

### Transitions and animations
```
.pulse { width: 40px; height: 40px; border-radius: 50%; background: #10b981; animation: pulse 1.2s ease-in-out infinite; }
@keyframes pulse { 50% { transform: scale(1.3); opacity: .6; } }
.hover { transition: transform .2s ease, background-color .2s; padding: 8px; background: #e5e7eb; }
.hover:hover { transform: translateY(-3px); background: #c7d2fe; }
```
```input
<div class="pulse"></div><p class="hover">Hover me</p>
```

### Positioning and sticky headers
```
.scroller { height: 120px; overflow: auto; border: 1px solid #ccc; }
.sticky { position: sticky; top: 0; background: #fde68a; }
.badge-host { position: relative; display: inline-block; padding: 12px; background: #e5e7eb; }
.badge { position: absolute; top: -6px; right: -6px; background: red; color: white; border-radius: 999px; padding: 0 6px; }
```
```input
<div class="badge-host">Inbox<span class="badge">3</span></div>
<div class="scroller"><div class="sticky">Sticky header</div><p>1</p><p>2</p><p>3</p><p>4</p><p>5</p></div>
```

### aspect-ratio, object-fit and inset
```
.thumb { width: 200px; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 8px; }
.overlay-host { position: relative; width: 200px; }
.overlay { position: absolute; inset: 0; background: rgb(0 0 0 / .4); color: white; display: grid; place-items: center; }
```
```input
<div class="overlay-host"><img class="thumb" src="https://picsum.photos/400/400" alt=""><div class="overlay">Overlay</div></div>
```

### Cascade layers
Later layers win, whatever the specificity inside earlier ones.
```
@layer reset, base, components;
@layer base { p { color: gray; } }
@layer components { .note { color: darkgreen; } }
```
```input
<p>Base paragraph</p><p class="note">Component wins</p>
```
