# Design

7 screens, 65 tools. [Back to the index](README.md)

- [Backgrounds and Textures](#backgrounds-and-textures)
- [Colour Palettes](#colour-palettes)
- [Colour Picker](#colour-picker)
- [CSS Generators](#css-generators)
- [Design Studio](#design-studio)
- [SVG Tools](#svg-tools)
- [Typography and Layout](#typography-and-layout)

## Backgrounds and Textures

Generate pattern, noise and wallpaper images at any pixel size.

### Pattern image

Search name: `pattern-generator` · runs on the device · updates as you type

Draws a repeating geometric pattern, such as dots, stripes or hexagons, as a PNG image at the pixel size you choose. Use it for backgrounds, slides, packaging mock-ups or a website background.

1. Choose a pattern and its two colours.
2. Set the tile size (how big each repeat is) and the line or dot size.
3. Set the width and height of the finished image.
4. Download the Image, or open "Seamless tile" and CSS to use the pattern as a repeating background on a web page.

- The seamless tile is one repeat of the pattern. It joins up with itself on every side, so it can fill any area.
- The CSS tab carries the tile inside the stylesheet as a data URL, so no separate image file is needed.
- If the image width or height is not a multiple of the tile, the pattern is cut off at the right and bottom edges.
- The largest image is 8192 px on a side.

| Option | What it does | Default |
|---|---|---|
| Pattern | One of: Dots, Grid, Diagonal stripes, Checks, Waves, Zigzag, Triangles, Hexagons, Plus signs | Hexagons |
| Pattern colour | Colour | #38bdf8 |
| Background | Colour | #0f172a |
| Tile size | Slider from 8 to 240 px | 56 px |
| Line or dot size | Slider from 1 to 40 px | 3 px |
| Width | Number, from 1 to 8192 (px) | 1200 px |
| Height | Number, from 1 to 8192 (px) | 800 px |

### Noise texture

Search name: `noise-texture-generator` · runs on the device · updates as you type

Makes a noise texture as a PNG: fine grain like film or paper, smooth blotches, or cloud shapes. Use it to add texture to flat colours and gradients, or as a mask in an image editor.

1. Choose the kind of noise and, for Smooth and Clouds, the feature size.
2. Pick the dark and light colours the noise runs between, and adjust the contrast.
3. To lay the texture over something else, turn on "Transparent overlay" and set its strength.

- Variation changes the random pattern. The same number always gives the same texture.
- Grain repeats without visible seams when tiled. Smooth and Clouds do not tile cleanly, so make them the full size you need.
- A CSS tab with the image built in appears only for textures up to 512 × 512 px, because larger ones make the stylesheet very long.
- The largest texture is 4096 px on a side.

| Option | What it does | Default |
|---|---|---|
| Noise | One of: Grain, Smooth, Clouds | Grain |
| Feature size | Rough width of the blotches. Small values look like fine texture, large ones like soft clouds. Slider from 2 to 400 px | 80 px |
| Contrast | Slider from 10 to 400 % | 100 % |
| Variation | Each number gives a different random arrangement. The same number always gives the same result, so note it down to get a design back. Slider from 1 to 500 | 1 |
| Transparent overlay | Light colour only, with the noise as its opacity. Lay it over any background. On or off | Off |
| Dark colour | Colour | #111827 |
| Light colour | Colour | #f9fafb |
| Overlay strength | Slider from 1 to 100 % | 30 % |
| Width | Number, from 1 to 4096 (px) | 512 px |
| Height | Number, from 1 to 4096 (px) | 512 px |

### Wallpaper

Search name: `background-generator` · runs on the device · updates as you type

Generates an abstract wallpaper or background image at common screen sizes, in five styles: soft mesh blends, a straight gradient, layered waves, scattered shapes or a field of dots.

1. Choose a style and a size, or Custom size to type your own.
2. Set the base colour and the four colours.
3. Move Variation until you like the arrangement.
4. Choose the format and download.

- Mesh blend and Linear gradient also give CSS that draws the same background in a browser. The grain is only in the image, not in the CSS.
- PNG keeps every detail and gives the largest file. JPG and WebP are much smaller and are saved at 92 % quality.
- Large sizes such as 3840 × 2160 take a moment to draw. The limit is 8192 px on a side.

| Option | What it does | Default |
|---|---|---|
| Style | One of: Mesh blend, Linear gradient, Layered waves, Soft shapes, Dot field | Mesh blend |
| Size | One of: Desktop 1920 × 1080, Desktop 2560 × 1440, Desktop 3840 × 2160, Phone 1170 × 2532, Phone 1080 × 1920, Tablet 2048 × 2732, Square 2000 × 2000, Link preview 1200 × 630, Custom size | Desktop 1920 × 1080 |
| Width | Number, from 1 to 8192 (px) | 1600 px |
| Height | Number, from 1 to 8192 (px) | 900 px |
| Base colour | Colour | #0b1020 |
| Colour 1 | Colour | #6366f1 |
| Colour 2 | Colour | #ec4899 |
| Colour 3 | Colour | #22d3ee |
| Colour 4 | Colour | #f59e0b |
| Variation | Each number gives a different random arrangement. The same number always gives the same result, so note it down to get a design back. Slider from 1 to 500 | 12 |
| Angle | Slider from 0 to 360 ° | 135 ° |
| Blend size | How far each colour reaches before it fades out. Slider from 20 to 90 % | 60 % |
| Density | How many waves, shapes or dots are drawn. Slider from 2 to 40 | 8 |
| Grain | Adds fine speckle over the image, which hides the banding that smooth gradients can show. 0 turns it off. Slider from 0 to 40 % | 6 % |
| Format | One of: PNG, JPG, WebP | PNG |

## Colour Palettes

Generate harmonious palettes, extract colours from images and check palettes for colour blindness.

### Palette from a colour

Search name: `palette-generator` · runs on the device · updates as you type

Builds a colour palette from one base colour using a harmony rule from colour theory, and exports it ready for code and design tools. Use it to find colours that go with a brand colour.

1. Pick the base colour.
2. Choose a harmony. Analogous and Monochromatic also let you set how many colours.
3. Turn on "Add tints and shades" for a light-to-dark scale of every colour.
4. Copy the format you need from the tabs: CSS variables, Tailwind, SCSS, JSON or Figma tokens.

- Harmonies turn the hue by fixed angles: complementary by 180°, triadic by 120°, square by 90°, split complementary by 150° and 210°, tetradic by 60°, 180° and 240°, and analogous in steps of 30°.
- The colour wheel setting decides how hue is measured. HSL is the classic wheel; OKLCH is built around how the eye sees, so its colours look equally bright.
- Tints and shades run from 50 (lightest) to 950 (darkest), the numbering Tailwind uses. Your colour is kept as the main value and may not match any single step exactly.
- The Figma tokens tab is in the Design Tokens format ($type and $value), which Figma variables import, Tokens Studio and Style Dictionary can read.
- A harmony is a starting point. Check text and background pairs for contrast before using them.

| Option | What it does | Default |
|---|---|---|
| Base colour | Colour | #3b82f6 |
| Harmony | Where the other colours sit on the colour wheel relative to the base. Analogous colours are neighbours, complementary is the opposite colour, triadic and square are evenly spaced, and monochromatic keeps one hue at different lightness. One of: Analogous, Complementary, Split complementary, Triadic, Tetradic, Square, Monochromatic | Analogous |
| Colours | Slider from 2 to 9 | 5 |
| Colour wheel | OKLCH keeps perceived lightness even across hues. One of: HSL, OKLCH | HSL |
| Add tints and shades | A 50 to 950 scale for every colour. On or off | Off |
| Variable prefix | The start of each colour name. With "color" the names are color-1, color-2 and so on. Text. Accepts {{variables}}. | color |

### Colour blindness check

Search name: `color-blindness-simulator` · runs on the device · updates as you type

Shows how a set of colours looks to people with each type of colour vision deficiency (colour blindness). Use it to check that chart colours, status colours or a palette can still be told apart.

1. Enter the colours, one per line, as hex codes, rgb(), hsl() or CSS colour names.
2. Compare the rows in Preview. Colours that look the same in a row will be confused by people with that condition.
3. Open Values for the simulated hex codes.

- Protanopia and deuteranopia are the red-green types and are by far the most common. Tritanopia (blue-yellow) and achromatopsia (no colour at all) are rare.
- At 100 % severity a colour sense is treated as missing. Most affected people have a milder form, so lower the severity to see that.
- Any word that is a CSS colour name is picked up as a colour, including ordinary words such as "tan" or "red". Repeated colours are shown once.
- This is an approximation from a mathematical model. Do not rely on colour alone to carry meaning; add labels, icons or patterns.

Input:

- Colours: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Severity | 100% is full dichromacy. Lower values model the milder, more common forms. Slider from 10 to 100 % | 100 % |

### Palette from an image

Search name: `image-palette` · runs on the device · updates as you type

Reduces a photo or picture to a small palette of its main colours and exports it as CSS variables, Tailwind, SCSS, JSON and Figma tokens. Use it to build a colour scheme from a photo, logo or screenshot.

1. Drop or choose an image.
2. Set how many colours you want and the order to list them in.
3. Copy the format you need from the tabs.

- The colours are found by median cut: the image's colours are sorted into groups of similar shades and each group is averaged. A palette colour is therefore an average and may not match any single pixel exactly.
- The image is shrunk to 220 px on its longer side first, so small details have little effect.
- Transparent pixels are ignored.
- To see how much of the image each colour covers, use Dominant colours.

Input:

- File: one file (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Colours | Slider from 2 to 12 | 6 |
| Order | One of: Most used, Light to dark, By hue | Most used |
| Variable prefix | The start of each colour name. With "palette" the names are palette-1, palette-2 and so on. Text. Accepts {{variables}}. | palette |

### Dominant colours

Search name: `color-extractor` · runs on the device · updates as you type

Lists the dominant colours in an image with the share of the image each one covers, as hex, RGB and HSL. Use it to read brand colours from a logo or to see which colours make up a picture.

1. Drop or choose an image.
2. Set how many colours to find.
3. For a logo or product shot on a plain background, turn on "Ignore near-white and near-black".

- The colours are found by median cut: similar shades are grouped and each group is averaged, so a value may differ slightly from the exact brand colour. For one exact pixel, use the Colour Picker.
- Share % is the part of the visible pixels that fell into each group. The image is shrunk to 220 px on its longer side before counting.
- Transparent pixels are ignored.

Input:

- File: one file (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Colours | Slider from 1 to 16 | 8 |
| Ignore near-white and near-black | Useful for logos and product shots on plain backgrounds. On or off | Off |

## Colour Picker

Pick a colour from anywhere on the screen with the eyedropper, tune it in OKLCH, and copy it as hex, RGB, HSL, OKLCH, OKLAB, LAB, LCH or Display P3, with gamut warnings; build shades with Tailwind, SCSS and Figma token exports, and check WCAG 2 and APCA contrast.

Picks a colour and gives it in every common format. Take the colour from anywhere on the screen with the eyedropper, from a pixel of an image, from the system colour dialog or by typing it; fine-tune it with the Lightness, Chroma and Hue sliders; then copy it as hex, RGB, HSL, OKLCH and more.

1. Eyedropper: press "Pick from screen", then click any pixel on the screen, including other windows. Escape cancels. The hex code is copied automatically.
2. From an image: drop, paste or open a screenshot or photo on the right and click a pixel. The colour under the pointer is shown as you move.
3. By value: type any CSS colour in the box, such as #3b82f6, teal or oklch(62% 0.19 260), or click the small swatch for the system colour dialog.
4. OKLCH picker: drag Lightness, Chroma (how vivid) and Hue to adjust the colour. Each slider changes one quality and leaves the other two as they are.
5. Copy one format with the button on its row, or all of them with "Copy all".

- The screen eyedropper needs a browser that supports it (Chrome, Edge and Opera on a computer; not Safari or Firefox). Where it is missing the button is disabled; take a screenshot and use "Pick from an image" instead.
- OKLCH is a way of describing colour built around how the eye sees: equal steps in lightness look equal, and changing the hue does not change the apparent brightness.
- Screens differ in which colours they can show. sRGB is the standard range and Display P3 is the wider range of newer screens. When a colour is outside sRGB, a badge says so and the HEX and RGB values are the nearest colour sRGB can show. "Fit to sRGB" and "Fit to P3" lower the chroma until it fits.
- The contrast cards show the colour as text on white and on black. WCAG 2 is the accessibility ratio: 4.5:1 passes AA for normal text and 3:1 for large text. APCA is a newer measure given as an Lc value.
- CMYK is a plain conversion with no printer profile, so treat it as a rough guide for print.
- Images larger than 1600 px are scaled down for picking, which can blend neighbouring pixels slightly.
- Recent colours (up to 24) are kept on this device. Nothing is uploaded.

### Pick and convert

Search name: `pick-colour` · runs on the device · updates as you type

### Shades and tokens

Search name: `color-tools` · runs on the device · updates as you type

Takes one colour and shows it in every common notation (hex, RGB, HSL, OKLCH and more), then builds a scale of eleven lighter and darker shades and a set of matching colours from it. Use it to translate a colour between design tools and code, or to start a palette from a brand colour.

1. Pick a colour, or type any CSS colour such as #3b82f6, rgb(59 130 246), hsl(217 91% 60%) or teal.
2. Copy the notation you need from the Formats tab.
3. Open Shades for the scale from 50 (lightest) to 950 (darkest), and the tabs after it for the same scale as CSS variables and design-tool exports.
4. Open Harmonies for colours that go with it: complementary, analogous, triadic and others.

- The typed colour, when filled in, is used instead of the picker.
- Shades and harmonies are worked out in OKLCH, a colour model where equal steps look equally different to the eye. The scale is similar in spirit to Tailwind's 50 to 950 steps but is not a copy of any Tailwind palette, and your input colour may not appear in it exactly.
- Gamut says whether ordinary (sRGB) screens can show the colour. If it is outside, the hex and RGB values are the nearest colour that can be shown.
- CMYK is a simple calculation without a print profile. Do not use it for print work that needs exact colour.

| Option | What it does | Default |
|---|---|---|
| Colour | Colour | #3b82f6 |
| Or any CSS colour | When filled in, this is used instead of the picker. Text. Accepts {{variables}}. |  |
| Name for CSS variables | Used in the exports, for example --brand-500. Text. Accepts {{variables}}. | brand |

### Contrast checker

Search name: `contrast-checker` · runs on the device · updates as you type

Measures how readable text of one colour is on a background of another, and says whether the pair meets the WCAG accessibility guidelines. Use it before choosing text, button and link colours.

1. Choose the text colour and the background colour, or type any CSS colour for either.
2. Read the ratio and the pass or fail for each WCAG level. Preview shows real text in the two colours.
3. If it fails, the result suggests the nearest lighter or darker text colour that passes.

Example:

```
in:  Text #6b7280 on background #ffffff
out: Contrast ratio 4.83:1
Passes AA
```

- WCAG 2 ratios run from 1:1 (no contrast) to 21:1 (black on white). AA needs 4.5:1 for normal text and 3:1 for large text; AAA needs 7:1 and 4.5:1.
- APCA is a newer method proposed for WCAG 3 that models perception more closely. It is shown for guidance and does not count for WCAG 2 conformance. A negative Lc value means light text on a dark background.
- A partly transparent text colour is blended over the background first. Transparency in the background colour is ignored.
- The suggested fix changes lightness only and keeps the hue.
- A ratio does not cover font weight, very thin fonts or text over images. Check those by eye.

| Option | What it does | Default |
|---|---|---|
| Text colour | Colour | #6b7280 |
| Background colour | Colour | #ffffff |
| Or any CSS text colour | Used instead of the picker when filled in. A translucent colour is blended over the background. Text. Accepts {{variables}}. |  |
| Or any CSS background | Text. Accepts {{variables}}. |  |
| Swap the two colours | On or off | Off |

Also found by searching for: Colour picker (`color-picker`), Eyedropper (`eyedropper`), OKLCH picker (`oklch-picker`).

## CSS Generators

Build gradients, shadows, shapes, buttons, patterns and surface effects visually and copy the CSS.

### Gradient

Search name: `gradient-generator` · runs on the device · updates as you type

Builds a CSS gradient, a smooth blend between colours used as a background, and gives the code to paste into a stylesheet. It makes linear (in a straight line), radial (out from a centre) and conic (round a centre) gradients with two to five colours.

1. Choose the type, the number of colour stops and the colours.
2. Set the angle, or the centre point for radial and conic gradients.
3. Optional: turn on "Set stop positions" to move where each colour sits, choose a colour space to blend in, or add an easing curve.
4. Copy the CSS from the CSS tab.

Example:

```
in:  Linear, 3 stops, 135°, default colours
out: .gradient {
  background: #6366f1;
  background: linear-gradient(135deg, #6366f1, #ec4899, #f59e0b);
}
```

The first line is a plain colour for anything that cannot draw gradients.

- A colour space is the system used to work out the in-between colours. The classic sRGB blend can turn greyish in the middle; OKLab and OKLCH keep it even and vivid.
- With any colour space other than sRGB, or any easing, the CSS is written as many ordinary colour stops so it looks the same in every browser. With a colour space and no easing, a short exact version for newer browsers (Chrome 111, Safari 16.2, Firefox 127 and later) is added inside an @supports block.
- In those cases the preview shows your gradient above a thin strip of the classic sRGB blend, so you can compare them.
- Repeat tiles the gradient between the first and last stop positions, so move those positions inward to see more than one repeat.

| Option | What it does | Default |
|---|---|---|
| Type | One of: Linear, Radial, Conic | Linear |
| Colour stops | One of: 2, 3, 4, 5 | 3 |
| Angle | Slider from 0 to 360 ° | 135 ° |
| Shape | One of: Circle, Ellipse | Circle |
| Centre X | Slider from 0 to 100 % | 50 % |
| Centre Y | Slider from 0 to 100 % | 50 % |
| Stop 1 | Colour | #6366f1 |
| Stop 2 | Colour | #ec4899 |
| Stop 3 | Colour | #f59e0b |
| Stop 4 | Colour | #10b981 |
| Stop 5 | Colour | #0ea5e9 |
| Set stop positions | Off spaces the stops evenly. On or off | Off |
| Stop 1 position | Slider from 0 to 100 % | 0 % |
| Stop 2 position | Slider from 0 to 100 % | 25 % |
| Stop 3 position | Slider from 0 to 100 % | 50 % |
| Stop 4 position | Slider from 0 to 100 % | 75 % |
| Stop 5 position | Slider from 0 to 100 % | 100 % |
| Repeat | Tiles the gradient between the first and last stop position. On or off | Off |
| Blend colours in | sRGB is the classic browser blend and can look grey or muddy in the middle. OKLab and OKLCH keep the blend even and vivid. One of: sRGB (classic), OKLab (even, no grey middle), OKLCH (vivid, through the hue wheel), Linear light sRGB, CIE Lab, CIE LCH, HSL | sRGB (classic) |
| Hue direction | Which way round the colour wheel the blend travels from one colour to the next. One of: Shorter way round, Longer way round (rainbow), Increasing, Decreasing | Shorter way round |
| Easing | Changes how quickly one colour gives way to the next. Eased fades avoid the hard edge a straight fade to transparent or black shows. One of: Linear, Ease in and out, Ease in, Ease out, Sine, Smoothstep, Cubic in, Cubic out, Steps (hard bands) | Linear |
| Bands between stops | Slider from 2 to 12 | 5 |
| Fallback precision | How many in-between colours are written into the CSS between each pair of stops. More is smoother but makes the CSS longer. Slider from 4 to 32  samples | 12  samples |

### Mesh gradient

Search name: `mesh-gradient-generator` · runs on the device · updates as you type

Makes a soft, multi-colour "mesh" background, the blurred aurora look, out of several overlapping radial gradients on a base colour. It is plain CSS, so no image file is needed.

1. Pick the base colour and three to six colours.
2. Move Variation to rearrange where the colours sit, and Spread to set how far each one reaches.
3. Copy the CSS.

- The positions are random but repeatable: the same Variation number always gives the same layout.
- The CSS stretches with the element, so the blend looks different on wide and tall boxes.
- For a fixed-size image of the same look, use Wallpaper in Backgrounds and Textures.

| Option | What it does | Default |
|---|---|---|
| Base colour | Colour | #0f172a |
| Colours | One of: 3, 4, 5, 6 | 4 |
| Colour 1 | Colour | #6366f1 |
| Colour 2 | Colour | #ec4899 |
| Colour 3 | Colour | #22d3ee |
| Colour 4 | Colour | #f59e0b |
| Colour 5 | Colour | #10b981 |
| Colour 6 | Colour | #f43f5e |
| Spread | Slider from 20 to 90 % | 55 % |
| Variation | Each number gives a different random arrangement. The same number always gives the same result, so note it down to get a design back. Slider from 1 to 200 | 7 |

### Box shadow

Search name: `css-shadow` · runs on the device · updates as you type

Builds a CSS box-shadow, the shadow that makes a card or button look raised off the page. It stacks several shadows to give a softer, more realistic result than a single one, and also gives a five-step elevation scale as CSS variables.

1. Set the offset (which way the shadow falls), the blur and the opacity.
2. Choose Layered or Smooth and the number of layers.
3. Copy the CSS, or open "Elevation scale" for a matching set from --shadow-xs to --shadow-xl.

- Offset, Blur and Spread describe the largest layer. The other layers are scaled down from it.
- Layered halves the offset and blur for each layer nearer the box. Smooth spaces the layers along the fall-off curve you choose.
- The Box colour, Page colour and Corner radius are for the preview. Only the radius and box colour are written into the CSS alongside the shadow.
- Many large blurred shadows can slow down scrolling on long pages. Use fewer layers on elements that appear many times.

| Option | What it does | Default |
|---|---|---|
| Kind | Smooth spreads the layers along an easing curve for the most natural fall-off. One of: Layered (doubling), Smooth (eased layers) | Layered (doubling) |
| Offset X | Slider from -80 to 80 px | 0 px |
| Offset Y | Slider from -80 to 80 px | 24 px |
| Blur | Slider from 0 to 160 px | 48 px |
| Spread | Grows the shadow (positive) or shrinks it (negative) before it is blurred. A negative spread keeps the shadow tucked under the box. Slider from -60 to 60 px | -12 px |
| Opacity | Slider from 0 to 100 % | 25 % |
| Layers | Number of stacked shadows. Each extra layer is half the size of the one before, which gives a softer, more natural edge than one shadow. Slider from 1 to 6 | 3 |
| Layers | Slider from 2 to 10 | 6 |
| Fall-off curve | One of: Cubic (tight near, wide far), Quadratic, Even spacing, Ease in and out, Ease out | Cubic (tight near, wide far) |
| Strongest layer closest | Gives a darker contact shadow under the object. Off makes the widest layer the strongest. On or off | Off |
| Shadow colour | Colour | #0f172a |
| Inset | Draws the shadow inside the box, so it looks pressed in. On or off | Off |
| Box colour | Colour | #ffffff |
| Page colour | Colour | #f1f5f9 |
| Corner radius | Slider from 0 to 120 px | 16 px |

### Text shadow

Search name: `text-shadow-generator` · runs on the device · updates as you type

Builds a CSS text-shadow in four styles: a soft drop shadow, a neon-style glow, a long flat shadow, or an outline around the letters.

1. Type sample text and choose a style.
2. Adjust the sliders shown for that style, and the colours.
3. Copy the CSS.

- A long shadow needs an Offset X or Offset Y other than 0 to give it a direction. Only the direction is used; Depth sets its length.
- The outline is made from eight shadows placed around the text. It suits thin outlines; thick ones show gaps at sharp corners.
- The CSS also includes the colour, size and weight of the sample text. Delete those lines if you only want the shadow.

| Option | What it does | Default |
|---|---|---|
| Sample text | Text. Accepts {{variables}}. | Shadow |
| Style | One of: Drop shadow, Glow, Long shadow, Outline | Drop shadow |
| Offset X | Slider from -40 to 40 px | 4 px |
| Offset Y | Slider from -40 to 40 px | 4 px |
| Blur | Slider from 0 to 60 px | 8 px |
| Depth / width | The length of a long shadow, or the thickness of an outline. Slider from 1 to 40 px | 8 px |
| Opacity | Slider from 0 to 100 % | 60 % |
| Shadow colour | Colour | #1e1b4b |
| Text colour | Colour | #4f46e5 |
| Page colour | Colour | #eef2ff |
| Font size | Slider from 16 to 160 px | 88 px |
| Font weight | Slider from 100 to 900 | 800 |

### Border radius

Search name: `border-radius` · runs on the device · updates as you type

Builds a CSS border-radius, which rounds the corners of a box. Corners mode sets each corner separately; Organic mode makes an uneven, pebble-like shape using the eight-value form of the property.

Example:

```
in:  Corners: top left 32, top right 8, bottom right 32, bottom left 8, unit px
out: .shape {
  border-radius: 32px 8px 32px 8px;
}
```

- The four values go clockwise from the top left. When all four are equal, the short one-value form is written.
- With %, a radius is measured against the size of the box, so 50 % on a square makes a circle.
- The Organic shape stretches with the box. Use the preview width and height to see it at your proportions; they are not part of the CSS.

| Option | What it does | Default |
|---|---|---|
| Mode | Corners sets one radius for each corner. Organic sets where the curve meets each edge, which gives a pebble-like shape. One of: Corners, Organic | Corners |
| Unit | One of: px, %, rem | px |
| Top left | Slider from 0 to 120 | 32 |
| Top right | Slider from 0 to 120 | 8 |
| Bottom right | Slider from 0 to 120 | 32 |
| Bottom left | Slider from 0 to 120 | 8 |
| Top edge | Slider from 0 to 100 % | 34 % |
| Right edge | Slider from 0 to 100 % | 40 % |
| Bottom edge | Slider from 0 to 100 % | 62 % |
| Left edge | Slider from 0 to 100 % | 58 % |
| Preview width | Slider from 80 to 480 px | 260 px |
| Preview height | Slider from 80 to 480 px | 260 px |
| Fill | Colour | #6366f1 |

### Glassmorphism

Search name: `glassmorphism-generator` · runs on the device · updates as you type

Builds the CSS for a frosted-glass panel: a see-through, tinted box that blurs whatever is behind it. Used for cards and toolbars laid over photos or colourful backgrounds.

1. Set the blur and how strongly the panel is tinted.
2. Adjust the edge highlight, corner radius and shadow.
3. Copy the CSS and apply the class to an element that sits on top of other content.

- The effect comes from backdrop-filter, which blurs only what is behind the panel. On a plain background there is nothing to blur and the panel looks flat.
- A -webkit- copy of the property is included for Safari.
- Text on glass can be hard to read where the background changes. Raise the tint opacity or check the contrast over the busiest part of the background.
- Blurring is costly to draw. Many large glass panels can make scrolling less smooth on slower devices.

| Option | What it does | Default |
|---|---|---|
| Blur | Slider from 0 to 40 px | 14 px |
| Tint opacity | Slider from 0 to 100 % | 18 % |
| Saturation | Boosts the colours seen through the panel. 100% leaves them unchanged. Slider from 100 to 250 % | 160 % |
| Edge highlight | Opacity of the thin white border that makes the edge of the glass catch the light. Slider from 0 to 100 % | 35 % |
| Corner radius | Slider from 0 to 64 px | 20 px |
| Shadow strength | Slider from 0 to 60 % | 18 % |
| Tint | Colour | #ffffff |

### Neumorphism

Search name: `neumorphism-generator` · runs on the device · updates as you type

Builds the CSS for neumorphism ("soft UI"): elements that look pushed out of or pressed into the surface, made from one light and one dark shadow on opposite sides.

1. Pick the surface colour. A mid-light tone works best.
2. Choose a shape: Flat, Concave, Convex or Pressed.
3. Adjust distance, blur and intensity, then copy the CSS.

- The page behind the element must be the same colour as the surface, or the effect breaks. Pure white or black leaves no room for the lighter or darker shadow.
- Concave and Convex add a slight gradient across the surface. Pressed turns the shadows inward.
- These shapes have very low contrast with their surroundings, which makes them hard to see for many people. Do not rely on the effect alone to show that something is a button.

| Option | What it does | Default |
|---|---|---|
| Surface colour | Colour | #e0e5ec |
| Shape | One of: Flat, Concave, Convex, Pressed | Flat |
| Distance | Slider from 1 to 50 px | 12 px |
| Blur | Slider from 0 to 100 px | 24 px |
| Intensity | How much lighter and darker than the surface the two shadows are. Slider from 1 to 60 % | 16 % |
| Corner radius | Slider from 0 to 120 px | 32 px |

### Neo-brutalism

Search name: `neo-brutalism-generator` · runs on the device · updates as you type

Builds the CSS for the neo-brutalist style: a thick border, flat colour and a solid offset shadow with no blur, as a button or a card.

1. Choose Button or Card and the colours.
2. Set the border width and how far the shadow is offset.
3. Keep "Press effect on hover" on to have the element move into its shadow when pointed at and clicked.

- The text colour is chosen for you, black or white, whichever reads better on the fill.
- The press effect adds :hover and :active rules that shift the element by half and then all of the shadow offset.
- The page colour is for the preview only and is not in the CSS.

| Option | What it does | Default |
|---|---|---|
| Element | One of: Button, Card | Button |
| Fill | Colour | #facc15 |
| Border and shadow | Colour | #111111 |
| Page colour | Colour | #fef9c3 |
| Border width | Slider from 1 to 10 px | 3 px |
| Shadow X | Slider from -20 to 20 px | 6 px |
| Shadow Y | Slider from -20 to 20 px | 6 px |
| Corner radius | Slider from 0 to 40 px | 8 px |
| Press effect on hover | On or off | On |

### Button

Search name: `css-button-generator` · runs on the device · updates as you type

Designs a button and gives its CSS and HTML, including the hover, pressed and keyboard-focus states. Choose a solid, gradient, outline or soft-tint style.

1. Type the label and choose a style and main colour.
2. Adjust the font size, padding and corner radius.
3. Choose a hover effect, then copy the CSS and the HTML.

- A focus ring (:focus-visible) is always included so that people using a keyboard can see which button is selected. Keep it.
- The contrast between the text and the button colour is not checked. Aim for at least 4.5:1.
- The font family is not set, so the button takes the font of your page. The page colour is for the preview only.

| Option | What it does | Default |
|---|---|---|
| Label | Text. Accepts {{variables}}. | Get started |
| Style | One of: Solid, Gradient, Outline, Soft tint | Solid |
| Main colour | Colour | #4f46e5 |
| Gradient end | Colour | #db2777 |
| Text on solid | Colour | #ffffff |
| Font size | Slider from 10 to 32 px | 15 px |
| Font weight | Slider from 300 to 900 | 600 |
| Padding vertical | Slider from 2 to 32 px | 10 px |
| Padding horizontal | Slider from 4 to 64 px | 20 px |
| Corner radius | Slider from 0 to 60 px | 8 px |
| Border width | Slider from 0 to 6 px | 2 px |
| Shadow | On or off | On |
| Hover effect | One of: Lift, Darken, None | Lift |
| Page colour | Colour | #ffffff |

### Blob shape

Search name: `css-blob-generator` · runs on the device · updates as you type

Draws a random smooth blob, an irregular rounded shape used as a decorative background element, and gives it as an SVG file and as CSS.

1. Move Variation for a different shape.
2. Set the number of points and the irregularity.
3. Download the SVG, or copy the CSS.

- More points with high irregularity give a bumpier outline; few points give a smoother pebble.
- The clip-path version in the CSS is drawn at the fixed pixel size you set and does not scale with the element. Use the .blob-bg rule or the SVG file when it needs to resize.

| Option | What it does | Default |
|---|---|---|
| Variation | Each number gives a different random arrangement. The same number always gives the same result, so note it down to get a design back. Slider from 1 to 500 | 42 |
| Points | Slider from 3 to 14 | 7 |
| Irregularity | 0 gives a regular rounded shape. Higher values pull the points in by random amounts. Slider from 0 to 100 % | 55 % |
| Size | Slider from 100 to 800 px | 400 px |
| Fill | Colour | #8b5cf6 |

### CSS pattern

Search name: `css-pattern-generator` · runs on the device · updates as you type

Makes a repeating background pattern such as stripes, dots, a grid or a checkerboard using only CSS gradients. There is no image file to load, and it stays sharp at any zoom.

1. Choose a pattern and its two colours.
2. Set the tile size and, where shown, the line or dot size and the angle.
3. Copy the CSS.

- The line or dot size cannot exceed the tile size and is held just below it.
- Diamonds are squares standing on a corner, each as wide and as tall as the tile, in the two colours alternately. Checkerboard is the same squares lying flat, each half a tile wide.
- For a pattern as an image file, use Pattern image in Backgrounds and Textures.

| Option | What it does | Default |
|---|---|---|
| Pattern | One of: Stripes, Dots, Offset dots, Grid lines, Checkerboard, Diamonds, Cross-hatch, Triangles | Offset dots |
| Pattern colour | Colour | #6366f1 |
| Background | Colour | #eef2ff |
| Tile size | Slider from 4 to 200 px | 32 px |
| Line or dot size | Slider from 1 to 60 px | 4 px |
| Angle | Slider from 0 to 180 ° | 45 ° |

### CSS noise

Search name: `css-noise-generator` · runs on the device · updates as you type

Adds a film-grain texture to a flat colour using a tiny SVG built into the CSS. Grain makes flat colours and gradients look less artificial.

1. Pick the base colour and the grain strength.
2. Adjust the fineness and detail until the texture looks right.
3. Copy the CSS, or open SVG for the texture on its own.

- The grain is drawn by the browser from an SVG noise filter (feTurbulence), so it can look slightly different between browsers.
- The texture repeats every tile. A larger tile makes the repeat harder to spot.
- Blend mode decides how the grain mixes with the base colour. With "normal" it is laid on top.
- Monochrome grain is grey speckle. Turn it off for coloured speckle.

| Option | What it does | Default |
|---|---|---|
| Base colour | Colour | #4f46e5 |
| Grain strength | Slider from 0 to 100 % | 35 % |
| Grain fineness | Higher values give a finer grain. Slider from 0.1 to 1.5 | 0.8 |
| Detail | Layers of noise added together. More gives a richer texture but takes the browser longer to draw. Slider from 1 to 6 | 3 |
| Tile size | Slider from 64 to 512 px | 200 px |
| Variation | Each number gives a different random arrangement. The same number always gives the same result, so note it down to get a design back. Slider from 0 to 100 | 1 |
| Noise type | One of: Fine grain, Turbulence | Fine grain |
| Blend mode | One of: normal, multiply, overlay, soft-light, screen | normal |
| Monochrome grain | On or off | On |

## Design Studio

Make posters, flyers, social posts and stories, invitations, certificates, business cards, menus, thumbnails, slides, logos and resumes from 50 templates, with layers, brand kit, Magic resize, bulk create and print-ready PDF. Runs on this device.

A general design editor in the browser. Start from a template or a blank size, change the text, colours, fonts and pictures, and download a PNG, JPG, SVG, PDF for print, a GIF or an MP4. Designs are saved on this device and work offline.

1. On the home screen, pick a template (filter by kind: Instagram post, story, poster, invitation, certificate, business card, menu, thumbnail, slide, logo, resume, worksheet and more) or a blank size. Recent designs are listed underneath.
2. Click an element to select it; Shift-click or drag a box on empty space to select several. Drag to move, pull the corner handles to resize and the round handle to rotate. Elements snap to the page edges, its centre and each other, and pink guides show the match.
3. Double-click a text box to type in it. The panel on the right sets font, size, weight, colour, spacing, line height, alignment, curve, outline, shadow and highlight.
4. Add more from the left: text, shapes, lines and arrows, picture frames, icons (search the whole Tabler set), emoji, simple illustrations, QR codes and barcodes, tables and charts from pasted CSV, and your own pictures.
5. Pictures: drop one on a frame to fill it, then set the crop and zoom, the mask shape (circle, star, arch, blob…), filters, border and corner radius. Remove background cuts out a person or product.
6. Pages: add, duplicate, reorder and delete pages in the strip under the canvas. Each page can have its own duration for a GIF or video.
7. Brand kit: save your colours, heading and body fonts and logo. Apply brand recolours and refonts the whole design in one step.
8. Resize makes a copy at another size (post to story, thumbnail or A4) and moves everything to fit.
9. Bulk create: write {{Name}} in a text box (or bind a text box, picture frame or QR code to a column), choose a CSV or Excel sheet, and get one design per row as a ZIP of pictures or one PDF.
10. Download: PNG (1×, 2× or 3×, optionally transparent), JPG, SVG, PDF (with bleed and crop marks for print), GIF or MP4 slideshow of the pages, or every page in a ZIP. Save as .devvy-design to keep an editable copy or share it.

- Keyboard: Ctrl or ⌘ with Z / Shift+Z undo and redo, C / V / D copy, paste and duplicate, G / Shift+G group and ungroup, A selects all; Delete removes; arrow keys nudge (Shift for 10 px); [ and ] move back and forward; + and - zoom; hold Space and drag to pan.
- On a phone: tap to select, drag with one finger, pinch with two fingers to zoom the page, and the panels open as sheets from the bottom.
- Fonts: 32 free fonts under the SIL Open Font License are built in and download the first time a design uses them. Fonts on this device can be added where the browser allows it (Chrome and Edge, after asking).
- PDF: text in the built-in fonts stays real, selectable text. Text with effects (outline, curve, shadow, highlight, letter spacing or italic), text in fonts that are only on this device, and pictures are placed as high-resolution images. Bleed adds 3 mm on each side; crop marks go outside it.
- Platform limits: for a YouTube thumbnail, downloads are kept under 2 MB by lowering JPG quality and then size, and the note says so.
- MP4 needs a browser that can encode H.264 video (WebCodecs: recent Chrome, Edge and Safari). Elsewhere the GIF works everywhere. There are no per-element animations: each page is one frame or scene.
- Remove background uses the segmentation model of the Remove Background screen on the Devvy backend when it is running, and otherwise removes a plain background by colour on this device.
- Templates are original designs made only from shapes, text and Tabler icons (MIT). There are no stock photos: picture frames wait for your own pictures.
- Designs, pictures in them and the brand kit stay in this browser. Clearing site data removes them, so download important designs as .devvy-design files.
- Related tools: Collage Maker for photo grids, Meme Maker, Social Images for exact platform sizes with safe areas, Card Maker, Certificate Generator, Resume Builder, SVG Studio and Colour Palettes. Design Studio links to them from its home screen.

Also found by searching for: Canva alternative (`canva-alternative`), Design templates (`design-templates`), Poster maker (`poster-maker`), Flyer maker (`flyer-maker`), Invitation maker (`invitation-maker`), Logo maker (`logo-maker`), Instagram post maker (`instagram-post-maker`), Instagram story maker (`instagram-story-maker`), Business card maker (`business-card-maker`), Banner maker (`banner-maker`), Infographic maker (`infographic-maker`), Presentation maker (`presentation-maker`), Quote card maker (`quote-card-maker`).

## SVG Tools

Trace a picture into an SVG, and optimise, inspect, convert and rasterise SVG files.

### Image to SVG

Search name: `image-to-svg` · runs on the device · updates as you type

Traces a picture (PNG, JPG, WebP and other image formats) into an SVG made of filled shapes, so it can be scaled to any size, edited in a vector app or sent to a cutting machine. Presets suit logos, line art, photo posters and Cricut-style cut files. It runs on this device; the picture is not uploaded.

1. Choose or drop a picture.
2. Pick a preset: Logo or icon for flat artwork, Line art for drawings and signatures, Photo poster for photos, Cricut and cutting machines for one-colour cut files.
3. Adjust the number of colours, or for black and white the threshold, and leave out the background if you want it transparent.
4. Check the Compare tab: the trace is laid over the original so you can see what was kept.
5. Download the SVG (already optimised) or the PDF, or copy the code.

Example:

```
in:  logo.png, 600 × 400 px, a black wordmark and a red circle on white, preset Logo or icon
out: logo.svg with two filled paths (black and red), no background, viewBox 0 0 600 400 at the original size; logo.pdf with the same vector shapes.
```

- Tracing finds edges between areas of colour. It works best on flat artwork with clear edges. Photos come out as bands of flat colour (a poster look), never as a photo-realistic vector.
- Each colour becomes one compound path, so a cutting machine sees one layer per colour. The Cricut preset traces one colour only and drops small specks; in Design Space use Attach or Weld as usual.
- Detail traces a larger copy of the picture (up to 2000 px on the longest side) and follows smaller corners. More detail means bigger files and slower tracing.
- Remove specks drops shapes whose outline is shorter than the given length in pixels of the traced copy. Raise it for scanned or noisy pictures.
- Smoothing blurs the picture slightly before tracing, which removes JPEG noise and rounds jagged edges.
- "Close gaps between colours" paints a hairline of each colour around its own edge so no white seams show where colours meet. Turn it off for cutting or if you will recolour the shapes.
- The SVG is cleaned with SVGO, the same optimiser as the Optimise mode. Turn off Optimise to get the raw trace.
- The PDF holds the same paths as vectors, one page at the picture's size.
- Tracing uses imagetracerjs (public domain). Large pictures can take several seconds.

Input:

- Picture: one file (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Preset | One of: Logo or icon (colour), Line art or drawing (black and white), Photo poster (many colours), Cricut and cutting machines (one colour), Custom | Logo or icon (colour) |
| Colours or black and white | One of: Colour, Black and white | Colour |
| Number of colours | Counts the background colour too. Auto uses the preset: 4 for a logo, 12 for a poster, 8 for Custom. One of: Auto, 2, 3, 4, 5, 6, 8, 12, 16, 24, 32 | Auto |
| Threshold | Pixels darker than this are traced. Raise it to pick up lighter lines. Slider from 1 to 254 | 128 |
| Invert (trace the light parts) | On or off | Off |
| Shape colour | Colour | #000000 |
| Detail | Higher follows smaller corners and curves, and traces a larger copy. Slider from 1 to 100 | 50 |
| Smoothing | Blurs a little before tracing. Removes noise and jagged edges. Slider from 0 to 5 | 0 |
| Remove specks smaller than | Slider from 0 to 100  px | 8  px |
| Close gaps between colours | On or off | On |
| Leave out the background | Drops the colour around the edges (white paper in black and white), so the SVG is transparent. On or off | On |
| Optimise the SVG | On or off | On |

### Optimise

Search name: `svg-optimizer` · runs on the device · updates as you type

Makes an SVG file smaller without changing how it looks. SVG is a picture format written as text, and design apps leave in editor data, comments and over-precise numbers that can be removed. It uses SVGO, the standard optimiser for SVG.

1. Paste the SVG code, or drop an .svg file onto the input.
2. Check Preview to confirm the picture looks the same.
3. Open Savings to see how much smaller it is, then copy or download the result.

- Decimal places has the biggest effect. 3 is safe for most artwork; 1 or 0 can visibly bend curves in small icons.
- Ids are shortened or removed by default. Turn on "Keep ids as written" if CSS, scripts or links refer to them.
- "Replace width and height with viewBox" lets the image scale to fit its container, but an image with no set size can appear very large where nothing constrains it.
- Always compare the preview with the original. Rarely, an unusual file changes appearance; raise the decimal places if it does.

Input:

- SVG: text (xml). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Decimal places | Lower is smaller. Very low values can distort fine detail. Slider from 0 to 6 | 3 |
| Repeat until no further gain | Runs the optimiser again on its own output, which often finds a little more to remove. On or off | On |
| Replace width and height with viewBox | Makes the SVG scale to its container. On or off | Off |
| Remove title and description | These are read by screen readers. Keep them for meaningful images. On or off | Off |
| Keep ids as written | Turn on if CSS or scripts refer to ids in the SVG. On or off | Off |
| Readable output | Puts each element on its own indented line. Easier to read, slightly larger. On or off | Off |

### Inspect

Search name: `svg-inspector` · runs on the device · updates as you type

Reports what an SVG contains without changing it: its size and viewBox, how many elements of each kind, every colour and font used, and whether it holds scripts, embedded images or links to outside files.

1. Paste the SVG code, or drop an .svg file onto the input.
2. Read Summary, then open Colours and Elements for the detail.

- The viewBox is the SVG's own coordinate system. Size is taken from the width and height attributes, then from the viewBox, and is 300 × 150 (the browser default) when neither is set.
- "Active content" lists scripts, event handlers and external references. An SVG from an unknown source with any of these should be treated with care before it is put on a website.
- Fonts listed are only named in the file, not included in it. Text will look different on a device that lacks them.
- Colours are collected from attributes, inline styles and style blocks. Colours that come from an outside stylesheet or from currentColor are not listed.
- The preview is shown as an image, so scripts inside the SVG never run here.

Input:

- SVG: text (xml). Type, paste, drop a file or open one.

### SVG to PNG

Search name: `svg-to-png` · runs on the device · updates as you type

Turns an SVG into a pixel image (PNG, JPG or WebP) at the size you choose. Use it when a site or app will not accept SVG. Because SVG is drawn from shapes, it stays sharp at any output size.

1. Paste the SVG code, or drop an .svg file onto the input.
2. Set a scale, or type an exact width in pixels.
3. Choose the format and, if needed, a background colour.

- PNG and WebP keep transparent areas unless you fill the background. JPG cannot be transparent, so it is always filled.
- JPG and WebP are saved at 92 % quality.
- Text is drawn with the fonts on this device. If the SVG names a font you do not have, a substitute is used; convert text to outlines in your design app to avoid that.
- Images and stylesheets that the SVG links to on other sites are not loaded, so they are missing from the result.
- The output can be at most 16384 px on a side. An SVG with no size information is treated as 300 × 150.

Input:

- SVG: text (xml). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Scale | Multiplies the SVG's own size. 2× gives an image sharp enough for high-density screens. Slider from 0.5 to 10 × | 2 × |
| Exact width | Optional. Overrides the scale and keeps the proportions. Number, from 0 (px) |  |
| Format | One of: PNG, JPG, WebP | PNG |
| Fill the background | JPG has no transparency, so it is always filled. On or off | Off |
| Background colour | Colour | #ffffff |

### Convert

Search name: `svg-tools` · runs on the device · updates as you type

Converts SVG code into the forms needed in web projects: minified, neatly formatted, a data URI (the whole image written as one address), a CSS background, and a React component.

1. Paste the SVG code, or drop an .svg file onto the input.
2. Open the tab for the form you need.
3. For React, set the component name and turn on TypeScript if you use it.

- Minified here only strips comments, the XML header and extra spaces. For real size savings use Optimise.
- A data URI lets you put a small image straight into CSS or HTML with no separate file. The URL-encoded form is shorter; Base64 is for tools that require it.
- The CSS tab has two rules: one shows the image as a background, the other uses it as a mask so the icon takes the current text colour.
- The React component renames attributes to JSX form (class becomes className, stroke-width becomes strokeWidth), passes props to the <svg> element, and leaves out scripts and event handlers.
- The Formatted tab keeps comments inside the SVG but drops the XML header and anything outside the <svg> element.

Input:

- SVG: text (xml). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Indentation | Used in the Formatted tab. One of: 2 spaces, 4 spaces, Tab | 2 spaces |
| Base64 data URI | Off gives a shorter URL-encoded URI that works in CSS and HTML. On or off | Off |
| Component name | Must start with a capital letter and use only letters and digits. Anything else falls back to Icon. Text. Accepts {{variables}}. | Icon |
| TypeScript component | On or off | Off |

Also found by searching for: PNG to SVG (`png-to-svg`), JPG to SVG (`jpg-to-svg`), Vectorize image (`vectorize-image`), Logo to SVG (`logo-to-svg`), SVG for Cricut (`cricut-svg`).

## Typography and Layout

Type scales, fluid font sizes, spacing tokens, ratios, print and screen resolution, font pairing, font file details and text favicons.

### Type scale

Search name: `type-scale` · runs on the device · updates as you type

Builds a type scale: a set of font sizes for body text and headings in which each size is the one before multiplied by a fixed ratio. Sizes made this way look related, which gives a page a consistent hierarchy.

1. Set the base size, normally your body text size.
2. Choose a ratio. Small ratios give gentle steps; large ones give dramatic headings.
3. Check the sizes in Preview, then copy the CSS variables.

Example:

```
in:  Base 16 px, ratio 1.25
out: Step 0: 16px (1rem)
Step +1: 20px (1.25rem)
Step -1: 12.8px (0.8rem)
```

- Each size is base × ratio raised to the step number. Step 0 is the base, positive steps are larger and negative steps smaller.
- The ratio names (major third, perfect fourth and so on) come from musical intervals.
- rem is a unit relative to the root font size, so sizes in rem follow a reader's browser font setting. Sizes in px do not.
- Variables are named --font-size-0, --font-size-1 and so on; steps below the base are --font-size-minus-1.

| Option | What it does | Default |
|---|---|---|
| Base size | Number, from 1 (px) | 16 px |
| Ratio | One of: 1.067 · Minor second, 1.125 · Major second, 1.2 · Minor third, 1.25 · Major third, 1.333 · Perfect fourth, 1.414 · Augmented fourth, 1.5 · Perfect fifth, 1.618 · Golden ratio, Custom ratio | 1.25 · Major third |
| Custom ratio | Number, from 1.01 | 1.3 |
| Steps above base | How many larger sizes to make, for headings. Slider from 1 to 10 | 6 |
| Steps below base | How many smaller sizes to make, for captions and small print. Slider from 0 to 4 | 2 |
| Root font size | Used to convert px to rem. Number, from 1 (px) | 16 px |
| CSS unit | One of: px, rem | rem |
| Sample text | Text. Accepts {{variables}}. | The quick brown fox jumps |

### Fluid font size

Search name: `responsive-font-calculator` · runs on the device · updates as you type

Works out a CSS clamp() value that makes a font size grow smoothly with the width of the screen, from a smallest size on phones to a largest on wide screens, without media queries. The size follows a straight line between the two screen widths you give and is held at the smallest and largest outside them.

1. Enter the smallest and largest size you want.
2. Enter the two screen widths between which the size should grow.
3. Copy the declaration. Open "By viewport" to check the size at common widths.

Example:

```
in:  Smallest 18 px at 360 px wide, largest 40 px at 1280 px wide
out: font-size: clamp(1.125rem, 0.587rem + 2.3913vw, 2.5rem);
```

- clamp(minimum, preferred, maximum) uses the middle value but never goes below the first or above the last. The middle value mixes rem and vw (1vw is 1 % of the screen width) so it grows in a straight line between your two widths.
- Because rem is part of the middle value, the text still responds when a reader zooms or changes their browser font size.
- The preview pane acts as the screen. Resize it to watch the text change.
- The two viewport widths must be different.

| Option | What it does | Default |
|---|---|---|
| Smallest size | Number, from 0 (px) | 18 px |
| Largest size | Number, from 0 (px) | 40 px |
| Smallest viewport | The screen width at or below which the smallest size is used. Number, from 1 (px) | 360 px |
| Largest viewport | The screen width at or above which the largest size is used. Number, from 1 (px) | 1280 px |
| Root font size | The font size of the page, used to convert px to rem. Browsers use 16 unless the site changes it. Number, from 1 (px) | 16 px |
| CSS property | The property the value is for. Fluid values also work for padding, margin and gap. Text. Accepts {{variables}}. | font-size |

### Spacing scale

Search name: `spacing-calculator` · runs on the device · updates as you type

Converts between px and rem (rem = px ÷ root font size), and builds a spacing scale: a fixed set of sizes for margins, padding and gaps, given as CSS variables. Using one scale across a design keeps spacing consistent.

1. For a one-off conversion, type a px or rem value and read the Convert tab.
2. For a scale, choose its kind, the base unit and the number of steps.
3. Copy the variables from "CSS tokens".

Example:

```
in:  Convert 24 px with a root font size of 16
out: 24px in rem: 1.5rem
```

- The root font size is 16 px in browsers unless the site changes it.
- Multiples of base uses a fixed list of multipliers (0, 0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 16 and up), and names each variable after its multiplier: --space-4 is 4 × the base, and --space-0-5 is half of it.
- Geometric multiplies by the ratio at each step. Fibonacci multiplies the base by 1, 2, 3, 5, 8, 13 and so on. Both number their variables 1, 2, 3.

| Option | What it does | Default |
|---|---|---|
| Convert px | Number (px) | 24 px |
| Convert rem | Number (rem) | 1.5 rem |
| Root font size | The font size of the page, used to convert px to rem. Browsers use 16 unless the site changes it. Number, from 1 (px) | 16 px |
| Scale | One of: Multiples of base, Geometric (base × ratio), Fibonacci | Multiples of base |
| Base unit | The smallest step. Every value in the scale is built from it. Number, from 0.5 (px) | 4 px |
| Ratio | Number, from 1.01 | 1.5 |
| Steps | Slider from 3 to 19 | 13 |
| CSS unit | One of: px, rem | rem |
| Token prefix | Text. Accepts {{variables}}. | space |

### Aspect ratio

Search name: `aspect-ratio` · runs on the device · updates as you type

Finds the aspect ratio of a width and height (the shape, such as 16:9) by dividing both by their greatest common divisor, and works out a matching height or width for a new size so nothing is stretched. It also gives the CSS to hold an element at that ratio.

Example:

```
in:  Width 1920, height 1080, new width 1280
out: Aspect ratio 16:9
CSS aspect-ratio: 16 / 9;
Height at 1280px wide 720px
```

- New width and new height are separate: each gives the other dimension that keeps the shape. Set one to 0 to hide its row.
- Sizes that do not reduce to small numbers, such as 1366 × 768, show a large exact ratio and the nearest common one beside it.
- The padding fallback is the older way to hold a ratio in CSS, for browsers without the aspect-ratio property.

| Option | What it does | Default |
|---|---|---|
| Width | Number, from 0 (px) | 1920 px |
| Height | Number, from 0 (px) | 1080 px |
| New width | Gives the matching height. Number, from 0 (px) | 1280 px |
| New height | Gives the matching width. Number, from 0 (px) | 480 px |

### DPI and print size

Search name: `dpi-calculator` · runs on the device · updates as you type

Relates pixels, physical size and resolution. DPI (dots per inch) is how many pixels are printed in each inch: pixels = inches × DPI. Use it to find how large an image can be printed, how many pixels a print needs, or the pixel density of a screen.

1. Choose what to calculate.
2. Fill in the values shown for that choice.
3. Read the result and the print quality line.

Example:

```
in:  Print size from pixels: 3000 × 2000 px at 300 DPI
out: Print size 10 × 6.67 in
In centimetres 25.4 × 16.93 cm
```

- As a guide, 300 DPI or more is sharp at reading distance, 150 to 300 is fine for posters, and below 150 is likely to look soft.
- For "DPI of an image at a print size" only the print width is asked for. The height follows from the image's shape.
- Screen density (PPI, pixels per inch) is the diagonal in pixels ÷ the diagonal in inches.
- The DPI number stored inside an image file does not change its quality. Only the pixel count and the printed size matter.

| Option | What it does | Default |
|---|---|---|
| Calculate | One of: Print size from pixels, Pixels needed for a print size, DPI of an image at a print size, Screen density from diagonal | Print size from pixels |
| Width | Number, from 1 (px) | 3000 px |
| Height | Number, from 1 (px) | 2000 px |
| Print width | Number, from 0 | 10 |
| Print height | Number, from 0 | 8 |
| Print unit | One of: inches, cm, mm | inches |
| Resolution | 300 is the usual target for print held in the hand. 150 is enough for posters seen from further away. Number, from 1 (DPI) | 300 DPI |
| Screen diagonal | Number, from 0.1 (in) | 27 in |

### Font pairing

Search name: `font-pairing` · runs on the device · updates as you type

Previews twelve heading and body font combinations with your own text and gives the CSS for the one you choose. Every font is one already installed on phones and computers, so nothing has to be downloaded or licensed.

1. Choose a pairing and type your own heading and body text.
2. Adjust the sizes, heading weight and line height.
3. Open "All pairings" to compare them side by side, then copy the CSS.

- Each family is a font stack: a list of similar fonts in order of preference. The device uses the first one it has, so the result looks a little different on Windows, macOS, Android and Linux.
- The preview shows the fonts on this device. Check on other devices if the exact look matters.
- No web fonts are loaded, so pages using this CSS stay fast and make no requests to font services.

| Option | What it does | Default |
|---|---|---|
| Pairing | One of: Editorial: high-contrast serif + system sans, Bookish: old-style serif + humanist sans, Modern: geometric sans + screen serif, Product: system sans + system sans, News: screen serif + neo-grotesque, Technical: monospace + system sans, Poster: heavy display + transitional serif, Friendly: rounded sans + humanist sans, Magazine: condensed sans + old-style serif, Sturdy: slab serif + neo-grotesque, Classic: transitional serif + transitional serif, Reverse: humanist sans + high-contrast serif | Editorial: high-contrast serif + system sans |
| Heading text | Text. Accepts {{variables}}. | A quiet morning in the studio |
| Body text | Text. Accepts {{variables}}. | Good typography is mostly invisible. The heading sets a tone, the body carries the reader, and the space between them does the rest. Try your own copy to see how each pairing handles it. |
| Heading size | Slider from 18 to 96 px | 44 px |
| Body size | Slider from 12 to 28 px | 17 px |
| Heading weight | Slider from 300 to 900 | 700 |
| Body line height | Slider from 1.1 to 2 | 1.6 |
| Dark background | On or off | Off |

### Font inspector

Search name: `font-inspector` · runs on the device · updates as you type

Opens a font file and shows what is inside: its names, designer and licence text, the number of glyphs (characters), measurements, the axes of a variable font and its OpenType features. It also draws a sample using the file itself.

1. Drop or choose a TTF, OTF, WOFF or WOFF2 file, or a TTC collection.
2. Read Details for names and measurements.
3. Open Sample to see the font drawn, and Features for what it supports.

- The file is read on this device and is not installed or uploaded.
- Measurements are in font units. Units per em is how many units make up the font size, so a value divided by it gives a fraction of the font size.
- OpenType features are optional behaviours built into a font, such as ligatures (liga), small capitals (smcp) and tabular figures (tnum).
- A variable font holds a range of styles in one file. Each axis, such as wght for weight, is listed with its range and default.
- For a collection (TTC) the details and sample are for the first font in it; the other faces are listed by name.
- The licence shown is only what the font file states about itself. Check the terms with the foundry or seller before using a font commercially.

Input:

- File: one file (.ttf, .otf, .woff, .woff2, .ttc, .otc, font/ttf, font/otf, font/woff, font/woff2, font/collection). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Sample text | Text. Accepts {{variables}}. | Sphinx of black quartz, judge my vow 0123456789 |
| Sample size | Slider from 16 to 160 px | 64 px |
| Text colour | Colour | #111827 |
| Background | Colour | #ffffff |

### Text favicon

Search name: `text-favicon` · runs on the device · updates as you type

Makes a favicon, the small icon shown in a browser tab and in bookmarks, from one or two letters or an emoji. You get every size a website needs, a favicon.ico file and the HTML to add them.

1. Type the letters or an emoji, and choose the shape, colours and font.
2. Check the preview, then download the files.
3. Put the files in the top folder of your site and paste the HTML tab into the <head> of your pages.

- Files made: favicon.ico (16, 32 and 48 px together), PNGs at 16, 32 and 48 px, apple-touch-icon.png at 180 px for iPhone home screens, and 192 and 512 px icons for Android and installable web apps.
- One or two characters read best. At 16 px, longer text is too small to make out.
- Emoji are drawn with this device's emoji font, so the same emoji looks different when made on Windows, macOS or Android.
- "Manifest icons" is the icons section for a web app manifest file, if your site has one.
- Browsers cache favicons for a long time. If the old icon still shows, reload the page without the cache or open it in a private window.

| Option | What it does | Default |
|---|---|---|
| Letters or emoji | Text. Accepts {{variables}}. | Dv |
| Shape | One of: Square, Rounded, Circle | Rounded |
| Background | Colour | #4f46e5 |
| Text colour | Colour | #ffffff |
| Font | One of: Sans-serif, Serif, Monospace, Rounded, Heavy display | Sans-serif |
| Font weight | Slider from 100 to 900 | 700 |
| Text size | Size of the letters as a share of the icon. Slider from 20 to 110 % | 58 % |
| Transparent background | On or off | Off |

### Screen resolution

Search name: `resolution-calculator` · runs on the device · updates as you type

Describes a screen or image from its pixel size: the aspect ratio (its shape, such as 16 : 9), megapixels (width × height ÷ 1,000,000) and, when you give the diagonal, the pixel density in PPI (pixels per inch), which is the diagonal in pixels ÷ the diagonal in inches.

Example:

```
in:  Width 2560 px, height 1440 px, diagonal 27 in
out: Aspect ratio 16 : 9
Megapixels 3.686 MP
Pixel density 108.79 PPI
```

- The diagonal in pixels is √(width² + height²). Square pixels are assumed.
- The diagonal is the screen measured corner to corner, the size screens are sold by. Set it to 0 for an image, which has no physical size.
- Dot pitch is the distance between the centres of two pixels.

| Option | What it does | Default |
|---|---|---|
| Width | Number, from 1 (px) | 2560 px |
| Height | Number, from 1 (px) | 1440 px |
| Screen diagonal | Leave at 0 if you only need the ratio and megapixels. Number, from 0 (in) | 27 in |
| Resize to width | Shows the height that keeps the same shape at this width. Leave at 0 to skip. Number, from 0 (px) | 1280 px |
