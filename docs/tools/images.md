# Images

18 screens, 98 tools. [Back to the index](README.md)

- [Batch Images](#batch-images)
- [Caption and Metadata](#caption-and-metadata)
- [Colour Key and Signature](#colour-key-and-signature)
- [Combine and Split](#combine-and-split)
- [Crop, Redact, Text and Watermark](#crop-redact-text-and-watermark)
- [GIF Maker](#gif-maker)
- [Image Compare](#image-compare)
- [Image Compressor](#image-compressor)
- [Image Converter](#image-converter)
- [Image Filters](#image-filters)
- [Mockups and Frames](#mockups-and-frames)
- [Passport Photo Maker](#passport-photo-maker)
- [Photo Editor](#photo-editor)
- [Pixel Art Maker](#pixel-art-maker)
- [Remove Background](#remove-background)
- [Resize and Rotate](#resize-and-rotate)
- [Screenshot Studio](#screenshot-studio)
- [Webcam Photo](#webcam-photo)

## Batch Images

Compress, convert, resize, crop or rotate many images with one set of settings. The work runs in background workers with the Squoosh encoders (MozJPEG, OxiPNG, libwebp, libavif, libjxl), several files at a time. Each file shows its own progress and result, the screen stays usable, and Stop ends the run at once. Results download one by one or as a ZIP.

Apply one operation with one set of settings to many images at once: compress, convert, resize, crop or rotate. Each file shows its own progress and result, and the results download one at a time or together as a ZIP.

1. Drop images on the screen or click to choose them. Any number can be added.
2. Pick the operation at the top: Compress, Convert, Resize, Crop or Rotate.
3. Set the options on the right. They apply to every file.
4. Press Start. Several files are processed at once, each showing what it is doing and how far along it is. Press Stop to end early; the files in progress stop immediately.
5. Download single files from their rows, or everything that finished as a ZIP.

- Batch compress: the same engine and settings as the Image Compressor, including the JPG, WebP, AVIF, JPEG XL and PNG encoder settings. Keep each format compresses every file in its own format, or choose one format for all. A target size applies to each file separately.
- Batch convert: every format of the Image Converter, JPEG XL included, with Lossless and Effort for WebP, AVIF and JPEG XL. ICO files always hold 16, 32, 48 and 256 px sizes here.
- JPG is written by MozJPEG, the encoder behind Squoosh. It makes files around 5 to 15% smaller than a browser or a camera at the same visible quality, using progressive scans (the picture sharpens as it loads) and a search called trellis quantisation. Best for photos that must open everywhere.
- PNG is written by OxiPNG, a lossless optimiser: it tries different ways of packing the same pixels and keeps the smallest, so nothing about the picture changes. With Reduce to a colour palette on, the picture is first cut to at most 256 colours (the step TinyPNG is known for, and the only lossy one), then packed by OxiPNG. Best for screenshots, logos, diagrams and anything with transparency.
- WebP is written by libwebp, Google's own encoder, in three modes: lossy (small, like JPG but with transparency), near-lossless (pixels are nudged slightly so they pack better, then stored exactly) and lossless (an exact copy, usually smaller than PNG). Best for web pages.
- AVIF is written by libavif with the AV1 encoder. It gives the smallest files for photos, often half the size of JPG, and supports transparency. It is by far the slowest encoder here: a large photo can take many seconds. Every current browser opens AVIF; older programs may not.
- JPEG XL (.jxl) is written by libjxl. It is as small as AVIF for photos, faster to encode, and has a strong lossless mode. Safari opens it; Chrome and Firefox do not yet without a setting, so use it for archives and for programs you know can read it. This app opens .jxl files itself with its own decoder.
- How it runs: decoding, scaling, cropping, turning and encoding all happen in background workers, up to four at once depending on the processor, so the screen stays responsive. The status column names the encoder that wrote each file. On a browser without workers or OffscreenCanvas the same work runs on the page, one file at a time, and Stop takes effect between steps.
- AVIF is slow to encode: allow several seconds per large photo, and much longer with Effort set to Smallest.
- Colour profiles: with Keep, a file with an embedded profile other than sRGB keeps its colour values and its profile in JPG, PNG and WebP results. Convert to sRGB changes the colours instead, which is the safe choice for the web. AVIF and JPEG XL results, and Resize, Crop and Rotate, always convert to sRGB. The conversion is the browser's, at 8 bits per channel; colours outside sRGB are clipped.
- Batch compress: when a result comes out larger than its file (common when changing format, for example AVIF to WebP), the original file is kept and its row says so. TIFF and HEIC, which most programs cannot open, are still converted, with a note that the result is larger.
- Batch resize: by longest side (the default, 1280 px), exact pixels, a preset or a percentage. Never enlarge is on by default, so images already smaller are left at their size.
- Batch crop: draw the frame on the preview of one file; click a row to preview a different one. The frame is stored as a share of the picture, not in pixels, so it adapts to images of different sizes. With a fixed shape such as 1:1, each image keeps the largest area of that shape around the same relative point.
- Batch rotate: a quarter or half turn, a mirror, or both, for every file.
- Formats for resize, crop and rotate: JPG, WebP, AVIF and JPEG XL stay in their format, TIFF and HEIC become JPG, and everything else is saved as PNG. Resize also keeps GIF as GIF, animation included.
- Changing any setting clears the results, because they belong to the settings that made them. Run again after a change.
- A file that fails is marked with the reason and the rest carry on. After Stop, unfinished files stay as Waiting.
- The ZIP stores the images without further compression and is named after the operation, for example images-resize.zip. If two results have the same name, -1, -2 and so on are added.
- All results are held in memory until you download them. A very large batch of big images can run the browser out of memory; split it into smaller runs.
- Device or backend: Crop and Rotate always run on this device, and so does all encoding to JPG, PNG, WebP, AVIF and JPEG XL. Compress, Convert and Resize use the Devvy backend when it is running only for what this device cannot do: compressed TIFF, re-compressing GIF, keeping animations, keeping metadata, lossless JPG re-packing, and opening TIFF or HEIC. Those files are uploaded to your backend, which makes each one slower than on-device work. There is no This device only switch on this screen.
- Backend offline: files that need the backend are handled one by one. TIFF or HEIC input is marked as failed with a message, a GIF sent to Compress is returned unchanged, and an animated WebP or PNG keeps only its first frame, with a note on its row. The other files finish as normal. A note in the settings panel shows whether the backend is available, with a button to check again.

Also found by searching for: Batch compress (`batch-compress`), Batch convert (`batch-convert`), Batch resize (`batch-resize`), Batch crop (`batch-crop`), Batch rotate (`batch-rotate`).

## Caption and Metadata

Add a caption bar above or below an image, and strip EXIF, GPS and other metadata. Text, watermarks, memes and redaction are on the Crop, Redact, Text and Watermark screen.

- TIFF and HEIC are the only inputs that need the Devvy backend: the browser cannot open them, so the file is sent to the backend to be decoded and the work then runs on this device, with the same result as for any other format. With the backend offline these two formats stop with a message asking you to start it.

### Add caption

Search name: `add-caption` · runs on the device, or on the Devvy engine when it is running · updates as you type

Add a strip of colour above or below an image with a line or two of text in it. The picture itself is not covered, so nothing is hidden. Use it for credits, figure captions and labelled screenshots.

1. Add an image.
2. Type the caption. Press Enter for a new line; long lines wrap to the image width.
3. Choose the place, font, size and colours.
4. Download the result.

- The image gets taller by the height of the caption bar. Its width does not change.
- Text size is a share of the image width, so the same setting looks alike on small and large pictures.
- An empty caption adds no bar.
- PNG, JPG and WebP files keep their format; other inputs are saved as PNG.
- To write on top of the picture instead, use the Crop, Redact, Text and Watermark screen.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Caption | Text. Accepts {{variables}}. | A short caption for this image |
| Place | One of: Below, Above | Below |
| Font | One of: Sans serif, Serif, Monospace, Impact, Handwriting | Sans serif |
| Text size | Share of the image width. Slider from 1 to 15 % | 3.5 % |
| Align | One of: Left, Centre, Right | Centre |
| Bold | On or off | Off |
| Text colour | Colour | #111111 |
| Bar colour | Colour | #ffffff |
| Padding | Share of the text size. Slider from 20 to 300 % | 90 % |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Remove metadata

Search name: `remove-metadata` · runs on the device, or on the Devvy engine when it is running · updates as you type

Remove the hidden information stored inside an image before you share it: GPS location, date and time, camera and phone model, editing software, comments and embedded captions.

1. Add an image.
2. Open the What was removed tab to see what the file contained.
3. Download the clean image. The original file on disk is not changed.

- EXIF is the block a camera or phone writes (settings, date, location). XMP and IPTC hold captions, credits and editing history.
- JPEG, PNG and WebP files are cleaned by cutting the metadata out of the file. The picture data is not touched, so there is no quality loss and the Quality setting is ignored.
- A JPEG that stores its rotation in EXIF (common for phone photos taken upright) is re-encoded so it still appears the right way up. This costs a little quality; raise Quality to limit it.
- Other formats (GIF, AVIF, BMP, TIFF, HEIC) are redrawn and saved as PNG, which drops all metadata. An animated file keeps only its first frame.
- The colour profile (ICC) is kept when the file is cleaned without re-encoding, because removing it would change how the colours look.
- Only data stored inside the file is removed. Anything visible in the picture, and the file name, are not changed.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Quality | Only used when the image has to be re-encoded (formats other than JPEG, PNG and WebP, or a JPEG with stored rotation). Slider from 1 to 100 % | 95 % |

## Colour Key and Signature

Make one colour transparent, key out a green screen and lift signatures off paper. Colour-based, on the device. For photos, use Remove Background, which finds the subject with a segmentation model.

- These modes decide what to remove from the colour or brightness of each pixel. They do not recognise people or objects. For a photo with a busy background, use Remove Background.
- Results with transparent areas are saved as PNG or WebP. A JPG is saved as PNG, because JPG cannot store transparency.
- TIFF and HEIC are the only inputs that need the Devvy backend: the browser cannot open them, so the file is sent to the backend to be decoded and the work then runs on this device, with the same result as for any other format. With the backend offline these two formats stop with a message asking you to start it.

### Remove white background

Search name: `remove-white-background` · runs on the device, or on the Devvy engine when it is running · updates as you type

Make one colour transparent, white by default. Use it for logos, icons, product shots and scans that sit on a plain, evenly coloured background.

1. Add an image.
2. Pick the colour to remove if it is not white.
3. Raise Tolerance until the background has gone, then adjust Edge softness until no pale fringe is left.
4. If white parts inside the subject have vanished too, turn on Only where it touches the edges.
5. Download the PNG.

- Without Only where it touches the edges, every pixel of that colour is removed wherever it is, including highlights, eyes and white lettering inside the subject.
- With it on, removal starts from the four corners and spreads through connected background. The corners must show the background for this to work.
- Shadows and gradients in the background are a different colour and will remain unless the tolerance is high enough to include them.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Colour to remove | Colour | #ffffff |
| Tolerance | How different a pixel may be from the chosen colour and still be removed. Raise it for off-white or unevenly lit backgrounds; lower it if pale parts of the subject disappear. Slider from 0 to 200 | 18 |
| Edge softness | Colours a little beyond the tolerance become partly transparent instead of staying solid. This removes the pale fringe around the subject. Slider from 0 to 120 | 30 |
| Only where it touches the edges | Keeps white areas that are enclosed by the subject, such as eyes or paper inside a logo. On or off | Off |
| Trim empty edges | Crop the result to what is left. On or off | Off |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Green screen

Search name: `green-screen-remover` · runs on the device, or on the Devvy engine when it is running · updates as you type

Remove a green or blue studio screen from behind a subject (chroma key). It matches on colour tone and ignores brightness, so shadows and uneven lighting on the screen are removed too.

1. Add a photo taken in front of a green or blue screen.
2. Leave the automatic screen colour on, or turn it off and pick the colour yourself.
3. Adjust Tolerance and Edge softness until the screen has gone and the subject is intact.
4. Keep the result transparent or choose a new background colour.

- The automatic setting uses the most common colour along the border of the image. If the subject fills the frame edge, pick the colour by hand.
- Anything in the subject that is close to the screen colour, such as a green shirt, becomes transparent as well.
- Remove colour spill takes the green or blue cast off hair and edges, where light has bounced off the screen.
- With a new background colour the result has no transparency, so a JPG stays a JPG.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Pick the screen colour from the edges | On or off | On |
| Screen colour | Colour | #00b140 |
| Tolerance | How far a colour may be from the screen colour and still be removed. Raise it if patches of screen remain; lower it if parts of the subject go see-through. Slider from 1 to 120 | 40 |
| Edge softness | Width of the band of partly transparent colours between removed and kept. Higher values give softer edges around hair. Slider from 0 to 80 | 20 |
| Remove colour spill | Takes the green cast off hair and edges. On or off | On |
| Trim empty edges | Crop the result to what is left. On or off | Off |
| New background | One of: Transparent, Colour | Transparent |
| Background colour | Colour | #ffffff |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Signature extractor

Search name: `signature-extractor` · runs on the device, or on the Devvy engine when it is running · updates as you type

Turn a photo or scan of a signature on paper into ink on a transparent background, ready to place on a PDF or document.

1. Sign on plain white paper with a dark pen and photograph or scan it in even light.
2. Add the image. If you can, crop it to the signature first.
3. If paper texture or shadow remains, turn off the automatic ink level and lower Ink level by hand.
4. Choose the ink colour and download the PNG.

- Ink is found by darkness alone: anything darker than the ink level is kept. Ruled lines, printed text, folds and deep shadows are kept too, so crop them out.
- The automatic level uses Otsu's method, which looks at the spread of brightness in the image and picks the level that best separates the dark group (ink) from the light group (paper).
- Black, Blue and Custom replace the pen colour with one flat colour. As scanned keeps the original pen colour.
- Trim empty edges is on by default, so the result is cropped tightly around the ink.
- Everything is done on this device and the signature is not uploaded, unless the file is a TIFF or HEIC: the browser cannot open those, so they are sent to the Devvy backend to be decoded when it is running.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Find the ink level automatically | Uses Otsu's method to separate ink from paper. On or off | On |
| Ink level | Pixels darker than this count as ink. Slider from 1 to 255 | 140 |
| Edge softness | How gradually ink fades into paper. Higher values keep faint strokes but also keep more paper shadow. Slider from 1 to 120 | 40 |
| Ink colour | One of: As scanned, Black, Blue, Custom | Black |
| Custom ink colour | Colour | #0b3d91 |
| Trim empty edges | Crop the result to what is left. On or off | On |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

## Combine and Split

Join several images into one, stitch screenshots, or cut one image into a grid of files.

- TIFF and HEIC input always needs the Devvy backend, because the browser cannot open these formats. With the backend offline they stop with a message asking you to start it.

### Combine

Search name: `image-combine` · runs on the device, or on the Devvy engine when it is running · updates as you type

Join several images into one picture: side by side, stacked, or in a grid. Use it for before-and-after pairs, contact sheets and simple collages.

1. Add two or more images in the order you want them.
2. Choose the layout, and the number of columns for a grid.
3. Set the gap between images, the outer margin and the background.
4. Choose the format and download.

Example:

```
in:  Two images of 800 x 600 px and 400 x 300 px, Side by side, gap 16 px, outer margin 16 px
out: combined-2.png, 1648 x 632 px. The smaller image is enlarged to 800 x 600 to match.
```

- Scale to the same size makes every image as tall as the tallest (side by side) or as wide as the widest (stacked). Smaller images are enlarged, which softens them. Turn it off to keep each image at its own size.
- In a grid every column is as wide as the widest image, each row is as tall as its tallest image, and images are not rescaled. Narrower ones are centred across their column, and shorter ones are placed in their row by the Align setting.
- Images are joined in the order they are listed. Remove and re-add files to change the order.
- The joined image can be at most 32,767 px on either side and about 268 million pixels in total. Very long stitches of full-size screenshots can reach this; use fewer or smaller images.
- JPG cannot store transparency, so a transparent background is saved as the background colour (white if none is set) when the format is JPG.

Input:

- Images: one or more files (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Layout | One of: Side by side, Stacked, Grid | Side by side |
| Columns | Number, from 1 | 2 |
| Scale to the same size | Smaller images are enlarged to line up with the largest. On or off | On |
| Gap | Space between neighbouring images, filled with the background. Number, from 0 (px) | 16 px |
| Outer margin | Number, from 0 (px) | 16 px |
| Align | Where a smaller image sits when the images differ in size: Start is the top (in a row) or the left (in a column), End is the bottom or the right. One of: Start, Centre, End | Centre |
| Background | One of: Colour, Transparent | Colour |
| Background colour | Colour | #ffffff |
| Format | Written on this device by OxiPNG (PNG), MozJPEG (JPG), libwebp (WebP), libavif (AVIF) or libjxl (JPEG XL). JPEG XL opens in Safari and many image programs but not yet in Chrome or Firefox. One of: PNG, JPG, WebP, AVIF, JPEG XL | PNG |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Stitch horizontally

Search name: `screenshot-stitch-horizontal` · runs on the device, or on the Devvy engine when it is running · updates as you type

Join screenshots left to right into one wide image, with no gap by default. Use it to show several screens of an app in one picture.

Example:

```
in:  Two screenshots of 800 x 600 px
out: stitched-2.png, 1600 x 600 px
```

- The images are placed edge to edge. Overlapping content is not detected or removed, so capture screenshots that do not overlap.
- Scale to the same height enlarges shorter images to the height of the tallest.
- Images are joined in the order they are listed. Remove and re-add files to change the order.
- The joined image can be at most 32,767 px on either side and about 268 million pixels in total. Very long stitches of full-size screenshots can reach this; use fewer or smaller images.
- JPG cannot store transparency, so a transparent background is saved as the background colour (white if none is set) when the format is JPG.

Input:

- Images: one or more files (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Scale to the same height | Smaller images are enlarged to line up with the largest. On or off | On |
| Gap | Space between neighbouring images, filled with the background. Number, from 0 (px) | 0 px |
| Outer margin | Number, from 0 (px) | 0 px |
| Align | Where a smaller image sits when the images differ in size: Start is the top (in a row) or the left (in a column), End is the bottom or the right. One of: Start, Centre, End | Centre |
| Background | One of: Colour, Transparent | Colour |
| Background colour | Colour | #ffffff |
| Format | Written on this device by OxiPNG (PNG), MozJPEG (JPG), libwebp (WebP), libavif (AVIF) or libjxl (JPEG XL). JPEG XL opens in Safari and many image programs but not yet in Chrome or Firefox. One of: PNG, JPG, WebP, AVIF, JPEG XL | PNG |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Stitch vertically

Search name: `screenshot-stitch-vertical` · runs on the device, or on the Devvy engine when it is running · updates as you type

Join screenshots top to bottom into one long image, with no gap by default. Use it to rebuild a long page or chat from several screen captures.

- The images are placed edge to edge. Overlapping content is not detected or removed: if two captures share some lines, those lines appear twice. Crop the overlap off first.
- Scale to the same width enlarges narrower images to the width of the widest.
- Images are joined in the order they are listed. Remove and re-add files to change the order.
- The joined image can be at most 32,767 px on either side and about 268 million pixels in total. Very long stitches of full-size screenshots can reach this; use fewer or smaller images.
- JPG cannot store transparency, so a transparent background is saved as the background colour (white if none is set) when the format is JPG.

Input:

- Images: one or more files (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Scale to the same width | Smaller images are enlarged to line up with the largest. On or off | On |
| Gap | Space between neighbouring images, filled with the background. Number, from 0 (px) | 0 px |
| Outer margin | Number, from 0 (px) | 0 px |
| Align | Where a smaller image sits when the images differ in size: Start is the top (in a row) or the left (in a column), End is the bottom or the right. One of: Start, Centre, End | Centre |
| Background | One of: Colour, Transparent | Colour |
| Background colour | Colour | #ffffff |
| Format | Written on this device by OxiPNG (PNG), MozJPEG (JPG), libwebp (WebP), libavif (AVIF) or libjxl (JPEG XL). JPEG XL opens in Safari and many image programs but not yet in Chrome or Firefox. One of: PNG, JPG, WebP, AVIF, JPEG XL | PNG |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Split into grid

Search name: `image-split` · runs on the device, or on the Devvy engine when it is running · updates as you type

Cut one image into a grid of equal pieces and get each piece as its own file. Use it for multi-post grids on social media, map tiles and sprite sheets.

Example:

```
in:  photo.png, 1000 x 1000 px, 3 columns and 3 rows
out: Nine files from photo-r1-c1.png to photo-r3-c3.png, each 333 or 334 px wide and tall
```

- File names give the row and column, counted from the top left.
- When the size does not divide evenly, some pieces are one pixel larger than others so that every pixel of the original is used.
- Pieces keep the format of the original for PNG, JPG and WebP. Other inputs give PNG pieces.
- Up to 50 rows and 50 columns.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Columns | Number, from 1 to 50 | 3 |
| Rows | Number, from 1 to 50 | 3 |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

## Crop, Redact, Text and Watermark

Work directly on the picture: drag a crop frame, draw redaction boxes, draw rectangles, ellipses, arrows, lines and freehand strokes, place, resize and turn text, meme captions and a watermark, with your own font file if you like. Number fields stay in step with what you drag. Everything is applied together on export, on the device, as PNG, JPG, WebP, AVIF or JPEG XL.

Edit a picture by working directly on it. Five tabs: Crop cuts the picture down to a frame, Redact hides parts of it, Shapes draws rectangles, ellipses, arrows, lines and freehand strokes to point things out, Text writes on it (including meme captions), and Watermark stamps a name or logo on it. All of them are applied together when you export.

1. Drop, choose or paste an image.
2. Pick a tab: Crop, Redact, Shapes, Text or Watermark. You can use several; switching tabs keeps what you did on the others.
3. Work on the picture: drag to draw or move, drag a handle to resize. The number fields on the right show the same values in pixels and can be typed into.
4. Under Export choose PNG, JPG, WebP, AVIF or JPEG XL, then download or copy the result. The original file is not changed.

- Crop image: drag on the picture to draw the frame, or choose a Shape such as 1:1 or 16:9 to lock its proportions (Custom takes any ratio, for example 5:4). Largest that fits and Centre place the frame for you. Arrow keys nudge the frame by 1 px, or 10 px with Shift. Scale result to width resizes the cropped picture as it is saved.
- Redact image: drag a box over each area to hide, then choose Solid box, Pixelate or Blur. The style applies to every area. Only a solid box is safe for sensitive content such as names, numbers and faces: pixelated or blurred text can sometimes be reconstructed. Copy puts the coordinates of the areas on the clipboard as text.
- Shapes: choose Rectangle, Ellipse, Arrow, Line or Freehand and drag on the picture. The tool stays on so you can draw several; an arrow points to where the drag ends. Hold Shift while drawing a line or arrow to keep it level, upright or at 45°. Colour, Stroke width and Opacity apply to the next shape and to the selected one; rectangles and ellipses can be Filled, and a filled shape at low opacity works as a highlighter. To change a shape afterwards choose the pointer tool, click the shape, then drag it, drag a handle, or press Delete. Bring to the front in the list moves a shape above the others.
- Shapes are drawn over redactions and under text and the watermark. Stroke width is in pixels of the full image. Shapes cannot be rotated, and a freehand stroke cannot be edited point by point: delete it and draw it again.
- Add text to image: press Add text, type in the box on the right and drag the block into place. Drag its side handles to change where the lines wrap, and the round handle above it to turn it (hold Shift for steps of 15°; it settles on level and upright when close). Each block has its own font, size, colour, outline, background box, opacity and rotation. A turned block can be moved but not resized until it is level again; use the Width field instead.
- Your own font: Load a font file takes a TTF, OTF, WOFF or WOFF2 file and adds it to the Font list for text and for the watermark. The file is read on this device and is not uploaded. It stays available until you close or reload the app, and is not remembered after that. Bold and italic are simulated by the browser unless the file you loaded is itself the bold or italic cut.
- Meme generator: on the Text tab press Meme layout for outlined capital letters at the top and bottom, then replace the two example lines. This replaces any text blocks already on the picture.
- Watermark image: turn on Show a watermark, then use text or choose a logo image (a PNG with a transparent background works best). Set opacity and size, drag it or pick one of the nine positions, and turn it with the round handle above it or the Rotate slider. Repeat across the whole image tiles it so it cannot be cropped out. A visible watermark discourages reuse but a determined person can still remove it.
- Redaction is permanent in the exported file: the hidden pixels are replaced, not covered by a removable layer. The exported file also carries none of the original's metadata. Share the exported file, not the original.
- Undo and redo cover the last 80 changes (Ctrl or Cmd+Z, with Shift to redo). Edits are not saved between visits.
- Large images are previewed at reduced size; the export uses the full resolution. JPG has no transparency, so see-through areas are saved as white.
- Export: the picture is drawn on the page, because it needs the fonts, and then encoded in a background worker. A line under Export names the encoder that wrote the last file.
- JPG is written by MozJPEG, the encoder behind Squoosh. It makes files around 5 to 15% smaller than a browser or a camera at the same visible quality, using progressive scans (the picture sharpens as it loads) and a search called trellis quantisation. Best for photos that must open everywhere.
- PNG is written by OxiPNG, a lossless optimiser: it tries different ways of packing the same pixels and keeps the smallest, so nothing about the picture changes. With Reduce to a colour palette on, the picture is first cut to at most 256 colours (the step TinyPNG is known for, and the only lossy one), then packed by OxiPNG. Best for screenshots, logos, diagrams and anything with transparency.
- WebP is written by libwebp, Google's own encoder, in three modes: lossy (small, like JPG but with transparency), near-lossless (pixels are nudged slightly so they pack better, then stored exactly) and lossless (an exact copy, usually smaller than PNG). Best for web pages.
- AVIF is written by libavif with the AV1 encoder. It gives the smallest files for photos, often half the size of JPG, and supports transparency. It is by far the slowest encoder here: a large photo can take many seconds. Every current browser opens AVIF; older programs may not.
- JPEG XL (.jxl) is written by libjxl. It is as small as AVIF for photos, faster to encode, and has a strong lossless mode. Safari opens it; Chrome and Firefox do not yet without a setting, so use it for archives and for programs you know can read it. This app opens .jxl files itself with its own decoder.
- Colour profiles: a picture with an embedded profile such as Display P3 is converted to sRGB by the browser when it is opened, and the export is sRGB with no profile. Colours outside sRGB are clipped. To keep a profile use the Image Compressor or the Image Converter.
- Everything happens on this device. TIFF and HEIC files are the exception: the browser cannot open them, so they are sent to the Devvy backend to be decoded, and cannot be opened while it is offline.

Also found by searching for: Crop image (`image-crop`), Redact image (`image-redact`), Add text to image (`add-text-to-image`), Watermark image (`image-watermark`), Meme generator (`meme-generator`).

## GIF Maker

Build an animated GIF from images, or take an animated GIF, WebP or PNG apart into its frames.

- GIF is an old format: each frame holds at most 256 colours and files grow quickly with size and frame count. For anything longer than a few seconds a video file is far smaller.
- TIFF and HEIC input always needs the Devvy backend, because the browser cannot open these formats. With the backend offline they stop with a message asking you to start it.

### Images to GIF

Search name: `gif-maker` · runs on the device, or on the Devvy engine when it is running · updates as you type

Turn a set of still images into one animated GIF that plays them in order, like a flip book. Use it for short demos, slideshows and stop-motion.

1. Add two or more images. They play in the order they are listed.
2. Set the time each frame stays on screen. 100 ms is 10 frames per second; 400 ms is a slow slideshow.
3. Set the width. The height follows the shape of the first image.
4. Download animation.gif.

Example:

```
in:  Four images, Play forwards then backwards on
out: A six-frame GIF that plays images 1, 2, 3, 4, 3, 2 and repeats
```

- The first image sets the shape of the animation. Other images are fitted to it using the Other image sizes setting.
- The result has no transparency. See-through areas are filled with the background colour.
- Every frame is shown for the same time, and the shortest allowed is 20 ms.
- Photos and gradients show banding at 256 colours. Dithering hides it with a fine dot pattern, at the cost of a larger file.
- To make the file smaller, reduce the width first, then the number of colours, then the number of frames.
- A frame can be at most 16 million pixels (for example 4000 x 4000).
- If you add an animated file as a frame, only its first frame is used.
- Play forwards then backwards needs at least three images.

Input:

- Frames: one or more files (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Time per frame | Number, from 20 (ms) | 400 ms |
| Width | 0 uses the width of the first image. The height follows the first image. Number, from 0 (px) | 480 px |
| Other image sizes | What to do with images whose shape differs from the first one. Fit inside shows the whole image with the background colour around it, Fill and crop cuts off the overflow, Stretch distorts. One of: Fit inside, Fill and crop, Stretch | Fit inside |
| Background | Shown behind images that do not fill the frame, and behind transparency. Colour | #ffffff |
| Colours per frame | A GIF frame can hold at most 256 colours. Fewer colours make a smaller file with coarser shading. Slider from 2 to 256 | 256 |
| Dithering | Hides banding in photos and gradients. Use 0 for flat graphics and the smallest file. Slider from 0 to 100 % | 60 % |
| Loop forever | On or off | On |
| Play forwards then backwards | On or off | Off |

### Animation to frames

Search name: `gif-frames` · runs on the device, or on the Devvy engine when it is running · updates as you type

Take an animated GIF, WebP, PNG or AVIF apart and get every frame as a separate PNG, together with how long each frame is shown. Use it to pick one frame out of an animation or to edit frames and rebuild it.

1. Add the animation.
2. Open the Frames tab to download single frames or all of them.
3. Open the Timing tab for a table of frame durations, which can be saved as CSV.

- Each frame is drawn complete, as it appears on screen. Many animations store only the part that changed since the previous frame; this mode fills in the rest.
- Device or backend: a GIF is always read on this device. Animated WebP, PNG and AVIF are read by the browser's own decoder where it has one, also on this device. Where it has none (which depends on the browser), the file is sent to the Devvy backend, which is slower because of the upload. The frames are the same either way. The Details tab names what read the file under Read by.
- Backend offline: GIF is unaffected. Other formats still work in a browser with its own decoder; in a browser without one they stop with a message asking you to start the backend.
- A duration of 0 ms means the file does not state one. Browsers usually play such frames at about 100 ms.
- A long or large animation produces many large PNG files and can use a lot of memory.

Input:

- Animation: one file (image/gif, image/webp, image/png, image/apng, image/avif, .gif, .webp, .png, .apng, .avif). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Background | What goes behind see-through parts of each frame. Choose white or black if the frames will be used somewhere that does not support transparency. One of: Transparent, White, Black | Transparent |

## Image Compare

Compare two images with a draggable before/after slider, side by side, or as a pixel difference map.

Look at two versions of the same picture together, for example before and after an edit, or an original and its compressed copy. There are three views: a divider you drag across the picture, the two images side by side, and a difference map that lights up every pixel that changed.

1. Add the first image on the left (Before) and the second on the right (After). Drop a file on each half or click to choose.
2. In Slider view, drag the divider left and right. Before is shown to its left and After to its right.
3. Switch to Difference to see what changed. Identical pixels are black; the brighter a pixel, the more it differs. The share of pixels that differ is shown below.
4. Download or copy the difference map as a PNG if you need to keep it.

- The two images should have the same pixel dimensions. If they do not, the second is stretched to the size of the first, and the difference map then shows changes almost everywhere. Resize or crop them to match first.
- Brightness of differences multiplies the difference so that faint changes become visible. It does not change the percentage.
- Ignore differences up to sets how far a pixel may differ, on a scale of 0 to 255 per colour, before it counts towards the percentage. Raise it to ignore the faint noise that JPG compression adds. The map still shows every difference, however small.
- The percentage counts pixels, not how much they changed: a slight overall brightness shift reads as close to 100%.
- Pasting from the clipboard is not available here, because there are two places an image could go.
- Both images stay on this device. TIFF and HEIC files are the exception: the browser cannot open them, so they are sent to the Devvy backend to be decoded, and with the backend offline they cannot be loaded.

Also found by searching for: Compare images (`image-compare`).

## Image Compressor

Make image files smaller with the Squoosh encoders, on this device: MozJPEG for JPG, OxiPNG and a colour palette for PNG, libwebp (lossy, near-lossless, lossless), libavif for AVIF and libjxl for JPEG XL. Compare the result with the original under a slider. Quality or target file size, metadata removal, colour profile kept or converted to sRGB. The backend adds animations, GIF and lossless JPG re-packing.

Make an image file smaller, and check the result against the original under a slider before you download it. Use Compress image to shrink a file for email or an upload limit, and Optimize image for web to prepare pictures for a website. The file is encoded on this device and is not uploaded, except for the few jobs listed below that need the backend. With Encoder set to This device only, nothing is ever uploaded.

1. Drop, choose or paste an image. Compression starts at once and runs again each time you change a setting.
2. Choose the format under Save as, or leave Keep original.
3. For JPG, WebP, AVIF and JPEG XL, lower Quality until the file is small enough, or type a Target file size in KB and let the tool find the highest quality that fits.
4. For PNG, leave Reduce to a colour palette on and lower Colours for a smaller file, or turn it off to re-pack the file without changing a pixel.
5. Drag the slider across the picture to compare, and set the zoom to 100% or more to judge fine detail. The bar underneath shows both sizes, the saving, and the encoder that wrote the result.
6. Download the result or copy it.

- Optimize image for web is the same screen with different starting settings: WebP, quality 80 and a longest side of at most 1920 px. Compress image starts at quality 75 in the original format. Each entry remembers its own settings in this browser.
- JPG is written by MozJPEG, the encoder behind Squoosh. It makes files around 5 to 15% smaller than a browser or a camera at the same visible quality, using progressive scans (the picture sharpens as it loads) and a search called trellis quantisation. Best for photos that must open everywhere.
- PNG is written by OxiPNG, a lossless optimiser: it tries different ways of packing the same pixels and keeps the smallest, so nothing about the picture changes. With Reduce to a colour palette on, the picture is first cut to at most 256 colours (the step TinyPNG is known for, and the only lossy one), then packed by OxiPNG. Best for screenshots, logos, diagrams and anything with transparency.
- WebP is written by libwebp, Google's own encoder, in three modes: lossy (small, like JPG but with transparency), near-lossless (pixels are nudged slightly so they pack better, then stored exactly) and lossless (an exact copy, usually smaller than PNG). Best for web pages.
- AVIF is written by libavif with the AV1 encoder. It gives the smallest files for photos, often half the size of JPG, and supports transparency. It is by far the slowest encoder here: a large photo can take many seconds. Every current browser opens AVIF; older programs may not.
- JPEG XL (.jxl) is written by libjxl. It is as small as AVIF for photos, faster to encode, and has a strong lossless mode. Safari opens it; Chrome and Firefox do not yet without a setting, so use it for archives and for programs you know can read it. This app opens .jxl files itself with its own decoder.
- JPG settings: Progressive stores the picture in passes from blurred to sharp. Colour detail chooses chroma subsampling: Half (4:2:0) stores colour at half resolution, which photos hide well; Full (4:4:4) keeps coloured text and thin lines clean; Automatic lets MozJPEG decide from the quality. Extra size search runs more trellis passes for a file typically 1 to 3% smaller.
- Re-pack only (lossless), shown for JPG files: the picture is not decoded and encoded again. MozJPEG rewrites only how the existing data is packed, so not one pixel changes and the file is usually 2 to 10% smaller. This is done by the backend. It is skipped when Longest side at most also shrinks the picture.
- WebP modes: Lossy discards detail like JPG. Near-lossless nudges pixels slightly so they pack better and then stores them exactly; Closeness 100 changes nothing and lower values are smaller. Lossless is an exact copy. AVIF and JPEG XL have a Lossless switch of their own.
- Effort (WebP, AVIF, JPEG XL) and Packing effort (PNG) change how long the encoder searches, not how the picture looks. AVIF is slow: a 12-megapixel photo takes several seconds on Balanced and can take a minute on Smallest. Changing a setting stops the run in progress.
- Reduce to a colour palette is lossy: the PNG is limited to at most 256 colours, which is where most PNG savings come from. Dithering hides the banding this causes in gradients with a fine dot pattern; turn it down for flat graphics, where it adds noise and bytes. With the palette off, a PNG is only re-packed by OxiPNG and looks identical.
- Longest side at most shrinks large images before compressing and is often the biggest saving. Images are never enlarged.
- If a target size cannot be reached, the smallest result found is shown with a message. Lower the longest side and try again.
- If the result would be no smaller than the original (same format, same dimensions), the original file is returned unchanged.
- Keep original keeps PNG, JPG, WebP, AVIF, JPEG XL and GIF as they are. TIFF and HEIC become JPG, and other formats such as BMP and SVG become PNG.
- Colour profiles: a file with an embedded profile other than sRGB (for example Display P3 from a phone, or Adobe RGB from a camera) shows a Colour profile group. Keep the profile leaves the colour values alone and stores the profile in the result. Convert to sRGB changes the colours to the standard every screen assumes. Limits: the conversion is done by the browser as it opens the file, at 8 bits per channel, and colours outside sRGB are clipped; a profile can be kept in JPG, PNG and WebP results only, so AVIF and JPEG XL results are always converted; CMYK files are always converted; and keeping needs a browser that can open a picture without converting its colours. The app tests for that and, where it is missing, converts to sRGB and says so in a note.
- Which encoder wrote the result is shown at the bottom right. If a bundled encoder cannot be loaded, the browser's own encoder is used instead and a note says so; that file is larger. JPEG XL has no such fallback, and AVIF only in some browsers.
- Device or backend: with Encoder set to Device, backend if needed, the file is sent to the Devvy backend only for what this device cannot do: keeping every frame of an animated GIF, WebP or PNG, re-compressing GIF, keeping metadata when Remove metadata is off, and Re-pack only for JPG. The backend writes with Pillow and then passes JPG through MozJPEG and PNG through OxiPNG without loss.
- Backend offline, or Encoder set to This device only: every format is still encoded here. A GIF is returned unchanged, an animated WebP or PNG keeps only its first frame, metadata is always removed, Re-pack only returns the original, and TIFF and HEIC files are refused with a message unless this browser can open them itself (they are never sent to the backend under This device only). A note under Encoder explains any of these when it happens.
- JPEG XL results cannot be shown by most browsers, so the preview of a JPEG XL result is decoded by this app's own decoder. What you see is the real result.

Also found by searching for: Compress image (`image-compress`), Optimize image for web (`image-optimizer`).

## Image Converter

Convert between PNG, JPG, WebP, AVIF, JPEG XL, GIF, TIFF, BMP and ICO, and open HEIC, TIFF and SVG. PNG, JPG, WebP, AVIF, JPEG XL, GIF, BMP, ICO and uncompressed TIFF are written on the device, the first five by the Squoosh encoders (OxiPNG, MozJPEG, libwebp, libavif, libjxl). Compressed TIFF, animations and HEIC or TIFF input use the backend (Pillow).

- Converting never improves a picture. Saving a JPG as PNG keeps the JPG's existing compression marks and makes a larger file; it only stops further loss.
- The Details tab of every result shows the size change, the encoder that wrote the file, and whether that was this device or the backend.
- JPG is written by MozJPEG, the encoder behind Squoosh. It makes files around 5 to 15% smaller than a browser or a camera at the same visible quality, using progressive scans (the picture sharpens as it loads) and a search called trellis quantisation. Best for photos that must open everywhere.
- PNG is written by OxiPNG, a lossless optimiser: it tries different ways of packing the same pixels and keeps the smallest, so nothing about the picture changes. With Reduce to a colour palette on, the picture is first cut to at most 256 colours (the step TinyPNG is known for, and the only lossy one), then packed by OxiPNG. Best for screenshots, logos, diagrams and anything with transparency.
- WebP is written by libwebp, Google's own encoder, in three modes: lossy (small, like JPG but with transparency), near-lossless (pixels are nudged slightly so they pack better, then stored exactly) and lossless (an exact copy, usually smaller than PNG). Best for web pages.
- AVIF is written by libavif with the AV1 encoder. It gives the smallest files for photos, often half the size of JPG, and supports transparency. It is by far the slowest encoder here: a large photo can take many seconds. Every current browser opens AVIF; older programs may not.
- JPEG XL (.jxl) is written by libjxl. It is as small as AVIF for photos, faster to encode, and has a strong lossless mode. Safari opens it; Chrome and Firefox do not yet without a setting, so use it for archives and for programs you know can read it. This app opens .jxl files itself with its own decoder.
- If one of these encoders cannot be loaded, the browser's own encoder writes the file instead and the Details tab says so; that file is larger. JPEG XL has no such fallback. AVIF falls back to the backend when it is running.

### Any format

Search name: `image-convert` · runs on the device, or on the Devvy engine when it is running · updates as you type

Change an image from one file format to another. It opens PNG, JPG, WebP, AVIF, JPEG XL, GIF, BMP, SVG, TIFF and HEIC (the format iPhones use) and saves PNG, JPG, WebP, AVIF, JPEG XL, GIF, TIFF, BMP or ICO. Use it when a site or program will not accept the format you have.

1. Add an image.
2. Choose the format under Convert to.
3. For JPG, WebP, AVIF or JPEG XL set the quality, or turn on Lossless for WebP, AVIF and JPEG XL. For JPG or BMP choose the colour that replaces transparent areas.
4. Download the result from the Image tab. The Details tab names the encoder that wrote it.

- Which to choose: JPG for photos that must open everywhere; PNG for screenshots, logos and anything with transparency; WebP for small files on the web; AVIF for the smallest files where it is supported; JPEG XL for archives and for programs you know can read it.
- On this device: PNG, JPG, WebP, AVIF, JPEG XL, GIF, BMP, ICO and uncompressed TIFF are written here, in a background worker, and the file is not uploaded. JPG is written by MozJPEG, PNG by OxiPNG, WebP by libwebp, AVIF by libavif and JPEG XL by libjxl. GIF is limited to 256 colours with on-or-off transparency, and BMP is 24-bit with no transparency.
- On the backend: keeping an animation, compressed TIFF, and HEIC or TIFF input. The file is sent to your Devvy backend and the result comes back, which takes longer than the on-device path, mostly for large files. The backend also keeps the metadata of the original, while files written on this device carry none apart from a kept colour profile. The backend cannot write JPEG XL, so that is always done here.
- TIFF output differs by engine: the backend writes a lossless LZW-compressed file, this device writes an uncompressed one that is several times larger. The pixels are identical.
- Backend offline: HEIC or TIFF input stops with a message asking you to start the backend. An animation is reduced to its first frame and a TIFF is written uncompressed; in both cases the Details tab carries a note saying so.
- JPEG XL (.jxl) input is opened by the decoder built into this app, because most browsers cannot open it. An animated JPEG XL gives its first frame.
- AVIF is slow to write: a large photo takes several seconds, and a minute or more with Encoder effort set to Smallest file.
- Colour profile: a file with an embedded profile other than sRGB (Display P3 from a phone, Adobe RGB from a camera) is kept as it is by default: the colour values are left alone and the profile is stored in the JPG, PNG or WebP result. Choose Convert to sRGB for the web or for programs that ignore profiles. Limits: the conversion is the browser's, at 8 bits per channel, and colours outside sRGB are clipped; AVIF, JPEG XL, GIF, BMP, ICO and TIFF results written on this device are always converted, because this app cannot store a profile in them; CMYK files are always converted; and a browser that cannot open a picture without converting its colours converts too. The Details tab says what happened.
- An animated GIF, WebP or PNG stays animated when the target is GIF, WebP, PNG or AVIF and Animated input is set to Keep every frame. Other targets hold one picture and get the first frame.
- SVG is always drawn on this device, at the size the file declares unless you set Width for SVG input, and then encoded here. Only if the AVIF encoder cannot be loaded is the drawing (a PNG, not the SVG file) sent to the backend to be encoded. For ICO the SVG is drawn separately at each icon size.
- For ICO, see the Image to ICO mode for what the size switches mean.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Convert to | One of: PNG, JPG, WebP, AVIF, JPEG XL, GIF, TIFF, BMP, ICO | PNG |
| Quality | For JPG, WebP, AVIF and JPEG XL. Lower values give a smaller file with more visible loss of detail. 80 to 90 suits most photos; AVIF and JPEG XL look good from about 60. Slider from 1 to 100 % | 90 % |
| Lossless | Stores every pixel exactly, as PNG does, instead of discarding detail. The file is larger than a lossy one but usually smaller than a PNG. Quality is not used. On or off | Off |
| Encoder effort | How long the encoder searches for a smaller file. The picture quality is the same; only the time and the size change. Smallest can take a minute or more for a large AVIF. One of: Fast, Balanced, Smallest file (slow) | Balanced |
| Progressive JPG | The picture appears blurred at once and sharpens as it loads, and the file is usually a little smaller. Turn it off only for old devices that cannot read progressive files. On or off | On |
| Colour detail | JPG can store colour at half the resolution of brightness (called chroma subsampling), which the eye rarely notices in photos. Choose full resolution for red text, thin coloured lines and screenshots, where half resolution smears edges. One of: Automatic, Half resolution (4:2:0, smaller), Full resolution (4:4:4) | Automatic |
| Extra size search | Turns on MozJPEG's multipass trellis search. Encoding takes longer and the file is typically 1 to 3% smaller at the same quality. On or off | Off |
| PNG packing effort | How hard OxiPNG tries to pack the pixels. The picture is identical at every level. 2 is quick; 4 and above are slow on large images and gain a few percent more. Slider from 1 to 6 | 2 |
| Colour profile | Only matters for a file with an embedded colour profile other than sRGB, for example a Display P3 photo from a phone or an Adobe RGB photo from a camera. Keep leaves the colour values alone and stores the profile in the result (JPG, PNG and WebP only). Convert to sRGB changes the colours to the standard every screen and program assumes, which is the safe choice for the web. One of: Keep the embedded profile, Convert to sRGB | Keep the embedded profile |
| Background for transparent areas | This format has no transparency, so see-through pixels are filled with this colour. Colour | #ffffff |
| 16 x 16 px | On or off | On |
| 24 x 24 px | On or off | Off |
| 32 x 32 px | On or off | On |
| 48 x 48 px | On or off | On |
| 64 x 64 px | On or off | Off |
| 128 x 128 px | On or off | Off |
| 256 x 256 px | On or off | On |
| Animated input | An animated GIF, WebP or PNG stays animated in GIF, WebP, PNG (APNG) and AVIF. This needs the backend. One of: Keep every frame, First frame only | Keep every frame |
| Width for SVG input | SVG is vector, so it can be drawn at any size. 0 uses the size the file declares. Not used for ICO, where the SVG is drawn at each icon size. Number, from 0 (px) | 0 px |

### PNG to JPG

Search name: `png-to-jpg` · runs on the device, or on the Devvy engine when it is running · updates as you type

Save a PNG as a JPG, which is much smaller for photos and accepted almost everywhere. Use it when an upload form rejects PNG or the file is too large.

- JPG has no transparency. See-through areas are filled with the background colour you choose, white by default.
- JPG is lossy: fine detail is simplified to save space. Sharp text and flat colour in screenshots show faint smudges at lower quality; 90 or more keeps them clean, and so does setting Colour detail to Full resolution.
- Encoder: the JPG is written on this device by MozJPEG, the encoder Squoosh uses. It is smaller than a browser or camera JPG at the same quality. Progressive JPG, Colour detail and Extra size search are its settings; the defaults suit photos.
- An animated PNG gives its first frame.
- Colour profile: a file with an embedded profile other than sRGB (Display P3 from a phone, Adobe RGB from a camera) is kept as it is by default: the colour values are left alone and the profile is stored in the JPG, PNG or WebP result. Choose Convert to sRGB for the web or for programs that ignore profiles. Limits: the conversion is the browser's, at 8 bits per channel, and colours outside sRGB are clipped; AVIF, JPEG XL, GIF, BMP, ICO and TIFF results written on this device are always converted, because this app cannot store a profile in them; CMYK files are always converted; and a browser that cannot open a picture without converting its colours converts too. The Details tab says what happened.
- A file the browser can open is converted on this device and is not uploaded. Only a file it cannot open (for example a TIFF or HEIC given to this mode by mistake) is sent to the Devvy backend to be decoded, when the backend is running.

Input:

- Image: one file (image/png, .png). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Quality | For JPG, WebP, AVIF and JPEG XL. Lower values give a smaller file with more visible loss of detail. 80 to 90 suits most photos; AVIF and JPEG XL look good from about 60. Slider from 1 to 100 % | 90 % |
| Progressive JPG | The picture appears blurred at once and sharpens as it loads, and the file is usually a little smaller. Turn it off only for old devices that cannot read progressive files. On or off | On |
| Colour detail | JPG can store colour at half the resolution of brightness (called chroma subsampling), which the eye rarely notices in photos. Choose full resolution for red text, thin coloured lines and screenshots, where half resolution smears edges. One of: Automatic, Half resolution (4:2:0, smaller), Full resolution (4:4:4) | Automatic |
| Extra size search | Turns on MozJPEG's multipass trellis search. Encoding takes longer and the file is typically 1 to 3% smaller at the same quality. On or off | Off |
| Colour profile | Only matters for a file with an embedded colour profile other than sRGB, for example a Display P3 photo from a phone or an Adobe RGB photo from a camera. Keep leaves the colour values alone and stores the profile in the result (JPG, PNG and WebP only). Convert to sRGB changes the colours to the standard every screen and program assumes, which is the safe choice for the web. One of: Keep the embedded profile, Convert to sRGB | Keep the embedded profile |
| Background for transparent areas | This format has no transparency, so see-through pixels are filled with this colour. Colour | #ffffff |

### JPG to PNG

Search name: `jpg-to-png` · runs on the device, or on the Devvy engine when it is running · updates as you type

Save a JPG as a PNG. PNG is lossless, so the picture will not degrade further when edited and saved again. Use it before repeated editing, or when a program requires PNG.

- The PNG is usually several times larger than the JPG and looks the same: compression marks already in the JPG are kept.
- Encoder: the PNG is written on this device by OxiPNG, a lossless optimiser. It tries different ways to pack the same pixels and keeps the smallest, so the picture is exact. PNG packing effort trades time for a few percent.
- The result has no transparent areas. To make a background transparent use Remove Background or Colour Key and Signature.
- Colour profile: a file with an embedded profile other than sRGB (Display P3 from a phone, Adobe RGB from a camera) is kept as it is by default: the colour values are left alone and the profile is stored in the JPG, PNG or WebP result. Choose Convert to sRGB for the web or for programs that ignore profiles. Limits: the conversion is the browser's, at 8 bits per channel, and colours outside sRGB are clipped; AVIF, JPEG XL, GIF, BMP, ICO and TIFF results written on this device are always converted, because this app cannot store a profile in them; CMYK files are always converted; and a browser that cannot open a picture without converting its colours converts too. The Details tab says what happened.
- A file the browser can open is converted on this device and is not uploaded. Only a file it cannot open (for example a TIFF or HEIC given to this mode by mistake) is sent to the Devvy backend to be decoded, when the backend is running.

Input:

- Image: one file (image/jpeg, .jpg, .jpeg, image/heic, image/heif, .heic, .heif, .hif). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| PNG packing effort | How hard OxiPNG tries to pack the pixels. The picture is identical at every level. 2 is quick; 4 and above are slow on large images and gain a few percent more. Slider from 1 to 6 | 2 |
| Colour profile | Only matters for a file with an embedded colour profile other than sRGB, for example a Display P3 photo from a phone or an Adobe RGB photo from a camera. Keep leaves the colour values alone and stores the profile in the result (JPG, PNG and WebP only). Convert to sRGB changes the colours to the standard every screen and program assumes, which is the safe choice for the web. One of: Keep the embedded profile, Convert to sRGB | Keep the embedded profile |
| Animated input | An animated GIF, WebP or PNG stays animated in GIF, WebP, PNG (APNG) and AVIF. This needs the backend. One of: Keep every frame, First frame only | Keep every frame |

### PNG to WebP

Search name: `png-to-webp` · runs on the device, or on the Devvy engine when it is running · updates as you type

Save a PNG as WebP, a newer format that is usually much smaller and still supports transparency. Use it to speed up web pages.

- WebP is lossy by default. At 90% the difference is hard to see; lower the quality for smaller files, or turn on Lossless for an exact copy that is still usually smaller than the PNG.
- Encoder: the WebP is written on this device by libwebp, Google's own encoder. Encoder effort changes how long it searches for a smaller file, not how the picture looks.
- Device or backend: a still PNG is converted on this device. An animated PNG is sent to the Devvy backend, which writes an animated WebP with every frame.
- Backend offline: an animated PNG gives only its first frame, with a note in the Details tab. Still PNGs are unaffected.
- Very old browsers and some desktop programs cannot open WebP.

Input:

- Image: one file (image/png, image/apng, .png, .apng). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Quality | For JPG, WebP, AVIF and JPEG XL. Lower values give a smaller file with more visible loss of detail. 80 to 90 suits most photos; AVIF and JPEG XL look good from about 60. Slider from 1 to 100 % | 90 % |
| Lossless | Stores every pixel exactly, as PNG does, instead of discarding detail. The file is larger than a lossy one but usually smaller than a PNG. Quality is not used. On or off | Off |
| Encoder effort | How long the encoder searches for a smaller file. The picture quality is the same; only the time and the size change. Smallest can take a minute or more for a large AVIF. One of: Fast, Balanced, Smallest file (slow) | Balanced |
| Colour profile | Only matters for a file with an embedded colour profile other than sRGB, for example a Display P3 photo from a phone or an Adobe RGB photo from a camera. Keep leaves the colour values alone and stores the profile in the result (JPG, PNG and WebP only). Convert to sRGB changes the colours to the standard every screen and program assumes, which is the safe choice for the web. One of: Keep the embedded profile, Convert to sRGB | Keep the embedded profile |
| Animated input | An animated GIF, WebP or PNG stays animated in GIF, WebP, PNG (APNG) and AVIF. This needs the backend. One of: Keep every frame, First frame only | Keep every frame |

### JPG to WebP

Search name: `jpg-to-webp` · runs on the device, or on the Devvy engine when it is running · updates as you type

Save a JPG as WebP, which is usually smaller than JPG at the same visual quality. Use it to speed up web pages.

- Both formats are lossy, so each conversion loses a little. Convert from the best original you have and avoid very low quality settings. Lossless keeps the JPG exactly as it now looks but makes a much larger file.
- Encoder: the WebP is written on this device by libwebp, Google's own encoder. Encoder effort changes how long it searches for a smaller file, not how the picture looks.
- Very old browsers and some desktop programs cannot open WebP.
- Colour profile: a file with an embedded profile other than sRGB (Display P3 from a phone, Adobe RGB from a camera) is kept as it is by default: the colour values are left alone and the profile is stored in the JPG, PNG or WebP result. Choose Convert to sRGB for the web or for programs that ignore profiles. Limits: the conversion is the browser's, at 8 bits per channel, and colours outside sRGB are clipped; AVIF, JPEG XL, GIF, BMP, ICO and TIFF results written on this device are always converted, because this app cannot store a profile in them; CMYK files are always converted; and a browser that cannot open a picture without converting its colours converts too. The Details tab says what happened.
- A file the browser can open is converted on this device and is not uploaded. Only a file it cannot open (for example a TIFF or HEIC given to this mode by mistake) is sent to the Devvy backend to be decoded, when the backend is running.

Input:

- Image: one file (image/jpeg, .jpg, .jpeg, image/heic, image/heif, .heic, .heif, .hif). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Quality | For JPG, WebP, AVIF and JPEG XL. Lower values give a smaller file with more visible loss of detail. 80 to 90 suits most photos; AVIF and JPEG XL look good from about 60. Slider from 1 to 100 % | 90 % |
| Lossless | Stores every pixel exactly, as PNG does, instead of discarding detail. The file is larger than a lossy one but usually smaller than a PNG. Quality is not used. On or off | Off |
| Encoder effort | How long the encoder searches for a smaller file. The picture quality is the same; only the time and the size change. Smallest can take a minute or more for a large AVIF. One of: Fast, Balanced, Smallest file (slow) | Balanced |
| Colour profile | Only matters for a file with an embedded colour profile other than sRGB, for example a Display P3 photo from a phone or an Adobe RGB photo from a camera. Keep leaves the colour values alone and stores the profile in the result (JPG, PNG and WebP only). Convert to sRGB changes the colours to the standard every screen and program assumes, which is the safe choice for the web. One of: Keep the embedded profile, Convert to sRGB | Keep the embedded profile |
| Animated input | An animated GIF, WebP or PNG stays animated in GIF, WebP, PNG (APNG) and AVIF. This needs the backend. One of: Keep every frame, First frame only | Keep every frame |

### WebP to PNG

Search name: `webp-to-png` · runs on the device, or on the Devvy engine when it is running · updates as you type

Save a WebP image as PNG, which every image program can open. Use it when a WebP downloaded from the web will not open or upload elsewhere.

- Transparency is kept. The PNG is usually much larger than the WebP.
- Encoder: the PNG is written on this device by OxiPNG, a lossless optimiser. It tries different ways to pack the same pixels and keeps the smallest, so the picture is exact. PNG packing effort trades time for a few percent.
- Device or backend: a still WebP is converted on this device. An animated WebP is sent to the Devvy backend, which writes an animated PNG (APNG, one PNG file that holds every frame). Browsers play APNG; many other programs show only its first frame.
- Backend offline: an animated WebP gives only its first frame, with a note in the Details tab. Still images are unaffected.
- Set Animated input to First frame only to get a plain still PNG from an animation.

Input:

- Image: one file (image/webp, .webp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| PNG packing effort | How hard OxiPNG tries to pack the pixels. The picture is identical at every level. 2 is quick; 4 and above are slow on large images and gain a few percent more. Slider from 1 to 6 | 2 |
| Colour profile | Only matters for a file with an embedded colour profile other than sRGB, for example a Display P3 photo from a phone or an Adobe RGB photo from a camera. Keep leaves the colour values alone and stores the profile in the result (JPG, PNG and WebP only). Convert to sRGB changes the colours to the standard every screen and program assumes, which is the safe choice for the web. One of: Keep the embedded profile, Convert to sRGB | Keep the embedded profile |
| Animated input | An animated GIF, WebP or PNG stays animated in GIF, WebP, PNG (APNG) and AVIF. This needs the backend. One of: Keep every frame, First frame only | Keep every frame |

### WebP to JPG

Search name: `webp-to-jpg` · runs on the device, or on the Devvy engine when it is running · updates as you type

Save a WebP image as JPG, which opens everywhere. Use it when a program or site does not accept WebP.

- JPG has no transparency. See-through areas are filled with the background colour you choose.
- Encoder: the JPG is written on this device by MozJPEG, the encoder Squoosh uses. It is smaller than a browser or camera JPG at the same quality. Progressive JPG, Colour detail and Extra size search are its settings; the defaults suit photos.
- JPG holds a single picture, so an animated WebP gives its first frame.
- A file the browser can open is converted on this device and is not uploaded. Only a file it cannot open (for example a TIFF or HEIC given to this mode by mistake) is sent to the Devvy backend to be decoded, when the backend is running.

Input:

- Image: one file (image/webp, .webp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Quality | For JPG, WebP, AVIF and JPEG XL. Lower values give a smaller file with more visible loss of detail. 80 to 90 suits most photos; AVIF and JPEG XL look good from about 60. Slider from 1 to 100 % | 90 % |
| Progressive JPG | The picture appears blurred at once and sharpens as it loads, and the file is usually a little smaller. Turn it off only for old devices that cannot read progressive files. On or off | On |
| Colour detail | JPG can store colour at half the resolution of brightness (called chroma subsampling), which the eye rarely notices in photos. Choose full resolution for red text, thin coloured lines and screenshots, where half resolution smears edges. One of: Automatic, Half resolution (4:2:0, smaller), Full resolution (4:4:4) | Automatic |
| Extra size search | Turns on MozJPEG's multipass trellis search. Encoding takes longer and the file is typically 1 to 3% smaller at the same quality. On or off | Off |
| Colour profile | Only matters for a file with an embedded colour profile other than sRGB, for example a Display P3 photo from a phone or an Adobe RGB photo from a camera. Keep leaves the colour values alone and stores the profile in the result (JPG, PNG and WebP only). Convert to sRGB changes the colours to the standard every screen and program assumes, which is the safe choice for the web. One of: Keep the embedded profile, Convert to sRGB | Keep the embedded profile |
| Background for transparent areas | This format has no transparency, so see-through pixels are filled with this colour. Colour | #ffffff |

### AVIF to PNG

Search name: `avif-to-png` · runs on the device, or on the Devvy engine when it is running · updates as you type

Save an AVIF image as PNG, which every image program can open. Use it when an AVIF downloaded from the web will not open or upload elsewhere.

- The AVIF is opened on this device: by the browser, or by the AVIF decoder built into this app when the browser is too old to have one.
- A file the browser can open is converted on this device and is not uploaded. Only a file it cannot open (for example a TIFF or HEIC given to this mode by mistake) is sent to the Devvy backend to be decoded, when the backend is running.
- Transparency is kept. The PNG is usually many times larger than the AVIF.
- Encoder: the PNG is written on this device by OxiPNG, a lossless optimiser. It tries different ways to pack the same pixels and keeps the smallest, so the picture is exact. PNG packing effort trades time for a few percent.
- An animated AVIF gives its first frame.

Input:

- Image: one file (image/avif, .avif). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| PNG packing effort | How hard OxiPNG tries to pack the pixels. The picture is identical at every level. 2 is quick; 4 and above are slow on large images and gain a few percent more. Slider from 1 to 6 | 2 |
| Colour profile | Only matters for a file with an embedded colour profile other than sRGB, for example a Display P3 photo from a phone or an Adobe RGB photo from a camera. Keep leaves the colour values alone and stores the profile in the result (JPG, PNG and WebP only). Convert to sRGB changes the colours to the standard every screen and program assumes, which is the safe choice for the web. One of: Keep the embedded profile, Convert to sRGB | Keep the embedded profile |
| Animated input | An animated GIF, WebP or PNG stays animated in GIF, WebP, PNG (APNG) and AVIF. This needs the backend. One of: Keep every frame, First frame only | Keep every frame |

### AVIF to JPG

Search name: `avif-to-jpg` · runs on the device, or on the Devvy engine when it is running · updates as you type

Save an AVIF image as JPG, which opens everywhere. Use it when a program or site does not accept AVIF.

- The AVIF is opened on this device: by the browser, or by the AVIF decoder built into this app when the browser is too old to have one.
- A file the browser can open is converted on this device and is not uploaded. Only a file it cannot open (for example a TIFF or HEIC given to this mode by mistake) is sent to the Devvy backend to be decoded, when the backend is running.
- Encoder: the JPG is written on this device by MozJPEG, the encoder Squoosh uses. It is smaller than a browser or camera JPG at the same quality. Progressive JPG, Colour detail and Extra size search are its settings; the defaults suit photos.
- JPG has no transparency. See-through areas are filled with the background colour you choose.

Input:

- Image: one file (image/avif, .avif). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Quality | For JPG, WebP, AVIF and JPEG XL. Lower values give a smaller file with more visible loss of detail. 80 to 90 suits most photos; AVIF and JPEG XL look good from about 60. Slider from 1 to 100 % | 90 % |
| Progressive JPG | The picture appears blurred at once and sharpens as it loads, and the file is usually a little smaller. Turn it off only for old devices that cannot read progressive files. On or off | On |
| Colour detail | JPG can store colour at half the resolution of brightness (called chroma subsampling), which the eye rarely notices in photos. Choose full resolution for red text, thin coloured lines and screenshots, where half resolution smears edges. One of: Automatic, Half resolution (4:2:0, smaller), Full resolution (4:4:4) | Automatic |
| Extra size search | Turns on MozJPEG's multipass trellis search. Encoding takes longer and the file is typically 1 to 3% smaller at the same quality. On or off | Off |
| Colour profile | Only matters for a file with an embedded colour profile other than sRGB, for example a Display P3 photo from a phone or an Adobe RGB photo from a camera. Keep leaves the colour values alone and stores the profile in the result (JPG, PNG and WebP only). Convert to sRGB changes the colours to the standard every screen and program assumes, which is the safe choice for the web. One of: Keep the embedded profile, Convert to sRGB | Keep the embedded profile |
| Background for transparent areas | This format has no transparency, so see-through pixels are filled with this colour. Colour | #ffffff |

### BMP to PNG

Search name: `bmp-to-png` · runs on the device, or on the Devvy engine when it is running · updates as you type

Save a BMP (Windows bitmap) as PNG. Both are lossless, so the picture is identical, but the PNG is far smaller and opens in more places.

- Encoder: the PNG is written on this device by OxiPNG, a lossless optimiser. It tries different ways to pack the same pixels and keeps the smallest, so the picture is exact. PNG packing effort trades time for a few percent.
- A file the browser can open is converted on this device and is not uploaded. Only a file it cannot open (for example a TIFF or HEIC given to this mode by mistake) is sent to the Devvy backend to be decoded, when the backend is running.

Input:

- Image: one file (image/bmp, image/x-ms-bmp, .bmp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| PNG packing effort | How hard OxiPNG tries to pack the pixels. The picture is identical at every level. 2 is quick; 4 and above are slow on large images and gain a few percent more. Slider from 1 to 6 | 2 |
| Colour profile | Only matters for a file with an embedded colour profile other than sRGB, for example a Display P3 photo from a phone or an Adobe RGB photo from a camera. Keep leaves the colour values alone and stores the profile in the result (JPG, PNG and WebP only). Convert to sRGB changes the colours to the standard every screen and program assumes, which is the safe choice for the web. One of: Keep the embedded profile, Convert to sRGB | Keep the embedded profile |
| Animated input | An animated GIF, WebP or PNG stays animated in GIF, WebP, PNG (APNG) and AVIF. This needs the backend. One of: Keep every frame, First frame only | Keep every frame |

### GIF to PNG

Search name: `gif-to-png` · runs on the device, or on the Devvy engine when it is running · updates as you type

Turn a GIF into PNG: every frame as its own file, the first frame only, or one animated PNG that keeps the motion. Use it to pull a still out of a GIF or to move an animation to a format with full colour and smooth transparency.

- Each frame is drawn complete, as it appears on screen, and saved with a transparent background where the GIF has one. Files are numbered, for example name-frame-01.png.
- Device or backend: Every frame as a PNG file and First frame only run on this device. One animated PNG is written by the Devvy backend, so the GIF is uploaded to it.
- Backend offline: the animated PNG option stops with a message; the other two options work as normal.
- Converting does not add colours. Each GIF frame had at most 256 and the PNG shows the same picture.
- Encoder: the frames are written as plain PNG by the browser. They are not passed through OxiPNG; send them to the Image Compressor if size matters.
- For frame timings as well, use Animation to frames on the GIF Maker screen.

Input:

- GIF: one file (image/gif, .gif). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Save | An animated PNG (APNG) is one PNG file that holds every frame and plays like a GIF. It needs the backend. One of: Every frame as a PNG file, First frame only, One animated PNG (backend) | Every frame as a PNG file |

### Image to ICO

Search name: `image-to-ico` · runs on the device, or on the Devvy engine when it is running · updates as you type

Make an ICO file from an image. An ICO holds the same picture at several sizes in one file and is used for website favicons (the small icon in a browser tab) and Windows program icons.

1. Add a square image, ideally 256 px or larger. A simple logo works best.
2. Turn on the sizes you need. 16, 32 and 48 px cover favicons; add 256 px for Windows.
3. Download the result and, for a website, save it as favicon.ico.

- An image that is not square is centred on a transparent square, not stretched or cropped.
- For PNG, JPG and other pixel images each size is scaled from your image, so sizes larger than the image are blurred. Fine detail disappears at 16 px, so check the small sizes.
- The sizes are stored as PNG inside the ICO, which Windows Vista and later and every browser can read. Some very old software cannot.
- Encoder: each size is stored as a plain PNG written by the browser. Icon files are a few kilobytes, so the PNG optimiser is not used here.
- An SVG is drawn separately at each icon size straight from the vector file, so every size is sharp. Other inputs are scaled from the one picture, as described above.
- This runs on this device for every input except TIFF and HEIC, which the Devvy backend opens and converts. With the backend offline those two formats stop with a message asking you to start it.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| 16 x 16 px | On or off | On |
| 24 x 24 px | On or off | Off |
| 32 x 32 px | On or off | On |
| 48 x 48 px | On or off | On |
| 64 x 64 px | On or off | Off |
| 128 x 128 px | On or off | Off |
| 256 x 256 px | On or off | On |

## Image Filters

Colour filters, blur, sharpen, edge and stylised effects. Runs on the device and previews as you adjust.

- PNG, JPG and WebP files are saved in the format they came in. Any other input (GIF, AVIF, BMP, SVG, TIFF, HEIC) is saved as PNG.
- The filter runs on the full-size image each time a setting changes, so very large photos update with a short delay.
- For an animated GIF, WebP or PNG only the first frame is processed.
- Metadata such as EXIF and GPS location is not carried into the result.
- TIFF and HEIC are the only inputs that need the Devvy backend: the browser cannot open them, so the file is sent to the backend to be decoded and the filter then runs on this device. The result is the same as for any other format. With the backend offline these two formats stop with a message asking you to start it; every other format is unaffected.

### Filters

Search name: `image-filters` · runs on the device, or on the Devvy engine when it is running · updates as you type

Give a photo a ready-made look such as Vivid, Warm, Noir or Vintage, then fine-tune brightness, contrast, saturation and warmth. Use it for a quick colour treatment without opening the full Photo Editor.

1. Add an image.
2. Pick a Look. Lower Look strength to blend it with the original.
3. Adjust the four sliders if needed. They are applied on top of the look.
4. Download the result.

- Set Look to None to use only the sliders.
- Warmth shifts colours towards orange (positive) or blue (negative).

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Look | One of: None, Vivid, Warm, Cool, Fade, Noir, Vintage, Dramatic, Matte, Sunset | Vivid |
| Look strength | Slider from 0 to 100 % | 100 % |
| Brightness | Slider from -100 to 100 | 0 |
| Contrast | Slider from -100 to 100 | 0 |
| Saturation | Slider from -100 to 100 | 0 |
| Warmth | Slider from -100 to 100 | 0 |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Effects

Search name: `image-effects` · runs on the device, or on the Devvy engine when it is running · updates as you type

Twelve stylised effects with one strength slider: pencil sketch, emboss, edges, neon edges, pixelate, posterize, solarize, halftone, film grain, vignette, soft glow and thermal. Use it to try effects quickly.

- Most of these effects also have their own mode on this screen with more settings, for example Halftone, Vignette and Photo to sketch.
- Pixelate and Halftone scale their block and dot size to the image, so the same strength looks similar on small and large pictures.
- Film grain here always uses the same pattern. Use the Film grain mode to change it.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Effect | One of: Pencil sketch, Emboss, Edges, Neon edges, Pixelate, Posterize, Solarize, Halftone, Film grain, Vignette, Soft glow, Thermal | Pencil sketch |
| Strength | Slider from 0 to 100 % | 50 % |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Grayscale

Search name: `grayscale-image` · runs on the device, or on the Devvy engine when it is running · updates as you type

Remove colour and leave shades of grey. Brightness is weighted the way the eye sees it (green counts most, blue least), so the result looks natural rather than flat.

- Amounts below 100% keep some of the original colour.
- The file is still stored as a colour image, so the file size does not drop much.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Amount | Slider from 0 to 100 % | 100 % |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Sepia

Search name: `sepia-filter` · runs on the device, or on the Devvy engine when it is running · updates as you type

Give the image the warm brown tone of an old photograph. Lower the amount for a subtler tint.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Amount | Slider from 0 to 100 % | 100 % |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Invert

Search name: `invert-image` · runs on the device, or on the Devvy engine when it is running · updates as you type

Swap every colour for its opposite, like a photographic negative: black becomes white, blue becomes yellow. Useful for turning a dark screenshot light, or for viewing scanned film negatives.

- Transparency is left as it is unless you turn on Invert transparency too, which makes solid areas see-through and see-through areas solid.
- A JPG cannot store transparency. If you invert transparency on a JPG the areas that become see-through are saved as black; convert the image to PNG first.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Invert transparency too | On or off | Off |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Blur

Search name: `blur-image` · runs on the device, or on the Devvy engine when it is running · updates as you type

Soften the whole image with a Gaussian blur, the smooth blur that looks like an out-of-focus lens. Use it for backgrounds, or to hide fine detail.

- The whole picture is blurred. To blur one area only, use Redact on the Crop, Redact, Text and Watermark screen.
- Blurred text can sometimes be recovered. Use a solid redaction box to hide anything sensitive.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Radius | How far each pixel is spread. Larger is blurrier. 0 leaves the image unchanged. Slider from 0 to 100 px | 8 px |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Sharpen

Search name: `sharpen-image` · runs on the device, or on the Devvy engine when it is running · updates as you type

Make edges and fine detail crisper. Unsharp mask compares the image with a blurred copy of itself and strengthens the differences, which suits photos. The 3x3 kernel looks only at each pixel's immediate neighbours and gives a harder result that suits screenshots and line art.

- Sharpening cannot recover detail that was never captured. It makes a slightly soft image look crisper; it does not fix a badly out-of-focus one.
- High amounts create bright halos along edges and make noise more visible.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Method | One of: Unsharp mask, 3x3 kernel | Unsharp mask |
| Amount | How strongly edges are emphasised. Above about 150% halos and noise start to show. Slider from 0 to 300 % | 100 % |
| Radius | Width of the edges that are sharpened. 1 to 2 px suits most photos; larger values add local contrast instead of fine detail. Slider from 0.5 to 10 px | 1.5 px |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Emboss

Search name: `emboss-image` · runs on the device, or on the Devvy engine when it is running · updates as you type

Turn the image into a raised relief, as if pressed into grey metal or paper and lit from one side. Flat areas become mid-grey and edges become highlights and shadows.

- Light from sets which side of each edge is bright.
- Turn Grey relief off to keep a trace of the original colours.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Strength | Slider from 10 to 300 % | 100 % |
| Light from | One of: Top left, Top, Top right, Right, Bottom right, Bottom, Bottom left, Left | Top left |
| Grey relief | Off keeps a trace of the original colours. On or off | On |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Edge detection

Search name: `edge-detection` · runs on the device, or on the Devvy engine when it is running · updates as you type

Draw only the outlines in an image: bright lines where brightness changes sharply, black elsewhere. Use it to make line art from a photo or to check where an image has real detail.

- Turn on Dark lines on white for a result that looks like a drawing.
- Noisy or textured photos produce many small speckles. Raise Smooth first to remove them.
- The result is always grey: colour is ignored.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Operator | The formula used to find edges. Sobel is a good default. Scharr is more even across directions, Prewitt is slightly softer, and Laplacian gives thin lines and picks up more noise. One of: Sobel, Prewitt, Scharr, Laplacian | Sobel |
| Strength | Brightness of the lines. Raise it to bring out faint edges. Slider from 10 to 500 % | 100 % |
| Smooth first | A little blur before detection hides noise and texture. Slider from 0 to 5 px | 0 px |
| Dark lines on white | On or off | Off |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Posterize

Search name: `posterize-image` · runs on the device, or on the Devvy engine when it is running · updates as you type

Reduce the number of shades in the image so smooth gradients become flat bands of colour, like a screen-printed poster.

- This changes how the picture looks, not how it is stored. To make a PNG smaller by limiting its colours, use the Image Compressor with the palette option.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Levels per channel | How many shades of red, green and blue are kept. 2 gives at most 8 colours, 4 gives at most 64. Slider from 2 to 16 | 4 |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Solarize

Search name: `solarize-image` · runs on the device, or on the Devvy engine when it is running · updates as you type

Invert only the bright parts of the image and leave the dark parts alone. This imitates a darkroom effect where over-exposed areas flip to dark, giving a surreal, partly negative look.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Threshold | Tones at or above this brightness (0 is black, 255 is white) are inverted. Lower values invert more of the image. Slider from 0 to 255 | 128 |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Threshold

Search name: `threshold-image` · runs on the device, or on the Devvy engine when it is running · updates as you type

Reduce the image to two colours: every pixel brighter than a chosen level becomes the light colour and the rest become the dark colour. Use it to clean up scans of text, signatures and line drawings.

- Pick the level automatically uses Otsu's method, which examines the spread of brightness in the image and chooses the level that best separates the dark group from the light group. It works well when the image has two clear groups, such as ink and paper.
- Uneven lighting, such as a shadow across a page, cannot be fixed with one level. Part of the page will turn dark.
- Transparency is kept as it is.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Pick the level automatically | Uses Otsu's method. On or off | Off |
| Level | Brightness from 0 (black) to 255 (white). Raise it to turn more of the image dark. Slider from 0 to 255 | 128 |
| Dark colour | Colour | #000000 |
| Light colour | Colour | #ffffff |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Pixelate

Search name: `image-pixelate` · runs on the device, or on the Devvy engine when it is running · updates as you type

Replace the image with large square blocks, each filled with the average colour of the pixels it covers. Use it for a mosaic look or to make a face or detail unrecognisable.

- The whole picture is pixelated. To cover one area only, use Redact on the Crop, Redact, Text and Watermark screen.
- Pixelated text and numbers can sometimes be reconstructed. Use a solid redaction box for anything sensitive.
- The image keeps its pixel dimensions; only the detail is removed.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Block size | Slider from 2 to 200 px | 12 px |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Hue shift

Search name: `hue-shift` · runs on the device, or on the Devvy engine when it is running · updates as you type

Rotate every colour around the colour wheel by the same angle, so reds become greens, greens become blues and so on. Use it to recolour an icon or illustration without redrawing it.

- Greys, black and white have no hue and do not change.
- 180° gives the opposite colours without inverting brightness.
- Brightness can shift slightly for strongly saturated colours, as it does with the CSS hue-rotate filter, which uses the same calculation.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Hue | Slider from -180 to 180 ° | 90 ° |
| Saturation | Slider from -100 to 100 | 0 |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Gamma

Search name: `gamma-correction` · runs on the device, or on the Devvy engine when it is running · updates as you type

Brighten or darken the mid-tones while pure black and pure white stay where they are. Use it when a photo looks too dark or washed out overall but brightness would clip the highlights or shadows.

Example:

```
in:  Gamma 1.6
out: A mid-grey of 128 becomes about 166. Black (0) and white (255) are unchanged.
```

- 1 leaves the image unchanged.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Gamma | Above 1 brightens, below 1 darkens. Slider from 0.1 to 4 | 1.6 |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Colorize

Search name: `colorize-image` · runs on the device, or on the Devvy engine when it is running · updates as you type

Tint the whole image with one colour while keeping its light and shade. Dark areas go towards black, mid-tones take the chosen colour and highlights go towards white.

- Lower Strength to mix the tint with the original colours.
- For two colours instead of one, use Duotone.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Colour | Colour | #2f80ed |
| Strength | Slider from 0 to 100 % | 100 % |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Duotone

Search name: `duotone-generator` · runs on the device, or on the Devvy engine when it is running · updates as you type

Redraw the image using only two colours: one for the shadows and one for the highlights, with a smooth blend between them. This is the bold two-colour look used on posters and album covers.

- Pick a dark colour for Shadows and a light one for Highlights to keep the picture readable. Swapping them gives a negative.
- The original colours are discarded; only brightness is used.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Shadows | Colour | #1b0b6e |
| Highlights | Colour | #ffd166 |
| Contrast | Pushes mid-tones towards one of the two colours. 0 gives the smoothest blend. Slider from 0 to 100 % | 20 % |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Halftone

Search name: `halftone-generator` · runs on the device, or on the Devvy engine when it is running · updates as you type

Redraw the image as a pattern of dots whose size follows how dark the picture is, the way newspapers and comics print photographs with one ink.

- One colour draws ink-coloured dots on the paper colour. Image colours gives each dot the colour of the picture underneath it.
- Detail smaller than the dot spacing is lost. Use a small spacing for small images.
- Transparent areas of the original stay transparent.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Dot spacing | Distance between dot centres. Larger spacing gives bigger, coarser dots. Slider from 3 to 60 px | 10 px |
| Screen angle | Rotation of the grid of dots. 45° is the usual choice in print because the pattern is least noticeable. Slider from 0 to 90 ° | 45 ° |
| Shape | One of: Dots, Squares, Lines | Dots |
| Ink | One of: One colour, Image colours | One colour |
| Ink colour | Colour | #111111 |
| Paper colour | Colour | #ffffff |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Film grain

Search name: `film-grain` · runs on the device, or on the Devvy engine when it is running · updates as you type

Add fine random speckle like the grain of photographic film. It gives digital photos texture and helps hide banding in smooth gradients.

- The same Pattern number always gives the same grain, so a result can be reproduced.
- Grain makes JPG and WebP files larger, because noise does not compress well.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Amount | Slider from 0 to 100 % | 25 % |
| Coloured grain | On or off | Off |
| Pattern | Change the number for a different grain pattern. Number, from 1 | 1 |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Vignette

Search name: `vignette-effect` · runs on the device, or on the Devvy engine when it is running · updates as you type

Darken (or tint) the corners and edges so the eye is drawn to the centre of the picture.

- The effect is centred on the middle of the image and cannot be moved.
- Choose white as the colour for a faded, light-edged look.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Strength | Slider from 0 to 100 % | 60 % |
| Clear centre | How far from the centre the image stays untouched, as a share of the distance to the corners. Slider from 0 to 100 % | 35 % |
| Softness | Width of the fade from clear to full strength. Low values give a hard-edged oval. Slider from 1 to 100 % | 65 % |
| Colour | Colour | #000000 |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Photo to sketch

Search name: `photo-to-sketch` · runs on the device, or on the Devvy engine when it is running · updates as you type

Turn a photo into something that looks like a pencil drawing: dark lines along edges on white paper.

- Works best on photos with clear outlines and good contrast. Busy textures such as grass or hair turn into dense scribble.
- Coloured pencil keeps a tint of the original colours.
- Raise Darkness if the lines look too faint.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Line weight | Low values give thin outlines only. High values add broad shading. Slider from 1 to 40 px | 8 px |
| Darkness | Slider from 50 to 400 % | 150 % |
| Coloured pencil | On or off | Off |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Colour blindness simulator

Search name: `image-color-blindness` · runs on the device, or on the Devvy engine when it is running · updates as you type

Show roughly how the image looks to someone with a colour vision deficiency (colour blindness). Use it to check that charts, maps and interface designs do not rely on colours that some people cannot tell apart.

- Protanopia and deuteranopia are the two forms of red-green colour blindness and are by far the most common. Tritanopia (blue-yellow) and achromatopsia (no colour at all) are rare.
- Severity below 100% imitates the milder, more common forms, in which the colours are weakened rather than missing.
- This is a standard published model (Machado, Oliveira and Fernandes, 2009), not an exact reproduction of any one person's vision. Screens and individuals vary.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Type | One of: Protanopia (no red cones), Deuteranopia (no green cones), Tritanopia (no blue cones), Achromatopsia (no colour) | Deuteranopia (no green cones) |
| Severity | Below 100% approximates the milder anomalous forms by blending with normal vision. Slider from 0 to 100 % | 100 % |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

## Mockups and Frames

Put a screenshot inside a browser, desktop window, phone or laptop frame on a clean background.

- The result is always a PNG. The screenshot is kept at its full pixel size and the frame, padding and background are added around it, so the result is larger than the screenshot.
- Set Background to None for a transparent surround, to place the framed screenshot on your own background later.
- The frames are generic drawings, not exact copies of any product.
- For more control (canvas shape, gradient presets, corner radius) use Screenshot Studio.
- TIFF and HEIC input always needs the Devvy backend, because the browser cannot open these formats. With the backend offline they stop with a message asking you to start it.

### Browser window

Search name: `browser-mockup` · runs on the device, or on the Devvy engine when it is running · updates as you type

Put a screenshot of a web page inside a browser window with three round buttons and an address bar, on a coloured background. Use it to present a website in a slide, post or portfolio.

- Crop the real browser bars off the screenshot first, or the result shows two address bars.
- An address too long for the bar is cut short with three dots. Clear the Address field for an empty bar.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Address | Text. Accepts {{variables}}. | example.com |
| Window theme | One of: Light, Dark | Light |
| Background | One of: Gradient, Solid, None | Gradient |
| Background colour | Colour | #6366f1 |
| Second colour | Colour | #ec4899 |
| Gradient angle | Slider from 0 to 360 ° | 135 ° |
| Padding | Space around the frame, as a share of its width. Slider from 0 to 30 % | 8 % |
| Shadow | Strength of the soft shadow under the frame. 0 removes it. Slider from 0 to 100 % | 60 % |

### macOS window

Search name: `macos-window-frame` · runs on the device, or on the Devvy engine when it is running · updates as you type

Put a screenshot inside a macOS-style window with the red, yellow and green buttons and an optional title. Use it to present an app or a code screenshot.

- Capture only the content of the window. If the screenshot already includes a title bar, the result shows two.
- A title too long for the bar is cut short with three dots.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Window title | Text. Accepts {{variables}}. |  |
| Window theme | One of: Light, Dark | Light |
| Background | One of: Gradient, Solid, None | Gradient |
| Background colour | Colour | #0ea5e9 |
| Second colour | Colour | #6366f1 |
| Gradient angle | Slider from 0 to 360 ° | 135 ° |
| Padding | Space around the frame, as a share of its width. Slider from 0 to 30 % | 8 % |
| Shadow | Strength of the soft shadow under the frame. 0 removes it. Slider from 0 to 100 % | 60 % |

### Windows window

Search name: `windows-window-frame` · runs on the device, or on the Devvy engine when it is running · updates as you type

Put a screenshot inside a Windows-style window with a title on the left and minimise, maximise and close buttons on the right.

- Capture only the content of the window. If the screenshot already includes a title bar, the result shows two.
- Clear the Window title field for a bar with no title.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Window title | Text. Accepts {{variables}}. | Untitled |
| Window theme | One of: Light, Dark | Light |
| Background | One of: Gradient, Solid, None | Gradient |
| Background colour | Colour | #0078d4 |
| Second colour | Colour | #50e6ff |
| Gradient angle | Slider from 0 to 360 ° | 135 ° |
| Padding | Space around the frame, as a share of its width. Slider from 0 to 30 % | 8 % |
| Shadow | Strength of the soft shadow under the frame. 0 removes it. Slider from 0 to 100 % | 60 % |

### Phone

Search name: `phone-mockup` · runs on the device, or on the Devvy engine when it is running · updates as you type

Put a portrait screenshot inside the body of a modern phone with rounded screen corners and a camera cut-out. Use it to present a mobile app or a mobile web page.

- Use a screenshot taken on a phone. The frame follows the shape of the screenshot, so a wide desktop screenshot gives a strangely wide phone.
- The screen corners are rounded and a pill-shaped camera cut-out is drawn over the top centre, so anything in those spots of the screenshot is covered.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Device colour | One of: Black, Silver | Black |
| Background | One of: Gradient, Solid, None | Gradient |
| Background colour | Colour | #f97316 |
| Second colour | Colour | #db2777 |
| Gradient angle | Slider from 0 to 360 ° | 135 ° |
| Padding | Space around the frame, as a share of its width. Slider from 0 to 30 % | 8 % |
| Shadow | Strength of the soft shadow under the frame. 0 removes it. Slider from 0 to 100 % | 60 % |

### Laptop

Search name: `laptop-mockup` · runs on the device, or on the Devvy engine when it is running · updates as you type

Put a screenshot on the screen of a laptop, with the lid, camera and base drawn around it. Use it to present a desktop app or website.

- The screen takes the shape of the screenshot. A 16:10 screenshot (for example 1440 x 900 or 2560 x 1600) gives the most natural laptop.
- The screenshot fills the screen edge to edge and is not cropped.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Device colour | One of: Black, Silver | Black |
| Background | One of: Gradient, Solid, None | Gradient |
| Background colour | Colour | #14b8a6 |
| Second colour | Colour | #3b82f6 |
| Gradient angle | Slider from 0 to 360 ° | 135 ° |
| Padding | Space around the frame, as a share of its width. Slider from 0 to 30 % | 8 % |
| Shadow | Strength of the soft shadow under the frame. 0 removes it. Slider from 0 to 100 % | 60 % |

## Passport Photo Maker

Make a passport, visa or ID photo to a country's size (India 35 x 45 mm, US 2 x 2 in, Schengen and more) with a face guide, a clean white background and a 4 x 6 in print sheet of copies.

Turns an ordinary photo of a face into a passport, visa or ID photo of the exact size a country asks for, with the head the right size and position, the light background turned pure white, and a sheet of copies to print on 4 x 6 in photo paper or A4.

1. Take a photo facing the camera against a plain white or light wall, in even light, then open it.
2. Choose the document, such as India passport (35 x 45 mm) or US passport (2 x 2 in).
3. Drag the frame to move it and drag its corner (or use Zoom) to size it, until the top of the hair sits between the two upper yellow lines and the chin between the two lower ones. Straighten tilts it if the head leans.
4. Check the Result. Download the photo as a JPEG for online forms; set Largest file if the form has a KB limit.
5. For prints, choose the paper and download the sheet as JPEG or PDF. Print it at 100 % (Actual size), with any fit-to-page or enlarge setting turned off.

- The yellow lines show the smallest and largest head the rules allow, from chin to the top of the hair. The blue oval is a middle size and the dotted blue line is roughly where the eyes should fall.
- Make a light background pure white looks at the colour along the top and sides of the photo and turns that colour, and anything close to it that touches it, white. It does not cut out a person from a busy or dark background: for that, use Background Remover first and open its result here. Tolerance sets how close a colour must be; raise it for a shaded wall, lower it if pale hair or a white shirt starts to disappear.
- Sizes and head heights follow each authority's published rules (ICAO 9303 based) as of 2026. Rules also cover expression, glasses, lighting and how recent the photo is, which this tool cannot check. Read the current rules of the office you apply to.
- Online forms often limit the file size, such as 50 KB for PAN or 240 KB for a US visa. Largest file lowers the JPEG quality step by step until the photo fits.
- The 4 x 6 in sheet fits 8 photos of 35 x 45 mm, or 6 of 2 x 2 in placed edge to edge (photo paper prints to the edge), turned whichever way holds more. A4 and Letter keep a margin for the printer. Copies can be fewer. Cut lines are thin grey borders to cut along.
- Everything is done on this device. Saving the tab to a collection keeps the settings and the frame, not the photo.

Also found by searching for: Visa photo maker (`visa-photo`), ID photo maker (`id-photo`).

## Photo Editor

Non-destructive photo editing on the device: exposure, contrast, highlights and shadows, temperature, tint, vibrance, a tone curve with levels and histogram, sharpen and clarity, blur, vignette and grain. Each group can be switched off or reset on its own. Crop with aspect presets, straighten, rotate and flip; hold a button to see the photo before your changes; undo and redo. Export runs in a background worker with a progress bar and a Stop button, and writes PNG, JPG, WebP, AVIF or JPEG XL with the Squoosh encoders.

Adjust a photo: light, colour, a tone curve with levels, sharpness, blur, vignette and grain, plus crop, straighten, rotate and flip. Nothing is applied to the photo until you export, so every setting can be changed, switched off or reset at any time.

1. Drop, choose or paste a photo.
2. Start with Light (exposure, contrast, highlights, shadows), then Colour (temperature, tint, saturation, vibrance).
3. Use Crop and straighten to level the horizon and cut the photo to shape. Press Apply crop to confirm the frame.
4. Hold the Hold for before button, or the backslash key, to compare with the unadjusted photo.
5. Under Export choose PNG, JPG, WebP, AVIF or JPEG XL, then download or copy. A bar shows the progress; Stop export ends it at once.

- Light: Exposure brightens or darkens the whole photo as if more or less light had reached the camera. Highlights and Shadows change only the bright or only the dark areas, to recover a pale sky or lift a dark corner.
- Colour: Temperature moves colours between blue (cool) and orange (warm), and Tint between green and magenta; together they correct a colour cast. Vibrance strengthens weak colours more than strong ones, so it is gentler on skin than Saturation.
- Curve and levels: the grey shape is the histogram, a chart of how many pixels there are at each brightness from black (left) to white (right). The curve remaps brightness: pull it up to brighten those tones, down to darken them. Click the line to add a point, drag to move it, double-click to remove it. Black point and White point set which tones become pure black and pure white, and Auto levels sets them from the histogram.
- Detail and Effects: Sharpen crisps fine edges. Clarity adds or removes contrast in mid-sized detail. Vignette darkens the corners. Grain adds film-like speckle.
- Each group has an eye button that switches it off without losing its settings, and a Reset link.
- Straighten turns the photo by up to 45° either way and trims the empty corners automatically, so the result is slightly smaller. Rotating by a quarter turn or flipping removes the current crop.
- Hold for before hides the adjustments only. Crop, straighten, rotation and flips stay in place.
- Undo and redo cover the last 80 changes (Ctrl or Cmd+Z, with Shift to redo).
- Large photos are previewed at reduced size so the sliders stay responsive. Export works on the full resolution in a background worker: turning and cropping, each adjustment, then encoding, with the step shown above a progress bar. The app stays usable meanwhile, and Stop export ends the work immediately. On a browser without background workers or OffscreenCanvas the same steps run on the page; the screen is then busy during each step and Stop takes effect between steps.
- JPG is written by MozJPEG, the encoder behind Squoosh. It makes files around 5 to 15% smaller than a browser or a camera at the same visible quality, using progressive scans (the picture sharpens as it loads) and a search called trellis quantisation. Best for photos that must open everywhere.
- PNG is written by OxiPNG, a lossless optimiser: it tries different ways of packing the same pixels and keeps the smallest, so nothing about the picture changes. With Reduce to a colour palette on, the picture is first cut to at most 256 colours (the step TinyPNG is known for, and the only lossy one), then packed by OxiPNG. Best for screenshots, logos, diagrams and anything with transparency.
- WebP is written by libwebp, Google's own encoder, in three modes: lossy (small, like JPG but with transparency), near-lossless (pixels are nudged slightly so they pack better, then stored exactly) and lossless (an exact copy, usually smaller than PNG). Best for web pages.
- AVIF is written by libavif with the AV1 encoder. It gives the smallest files for photos, often half the size of JPG, and supports transparency. It is by far the slowest encoder here: a large photo can take many seconds. Every current browser opens AVIF; older programs may not.
- JPEG XL (.jxl) is written by libjxl. It is as small as AVIF for photos, faster to encode, and has a strong lossless mode. Safari opens it; Chrome and Firefox do not yet without a setting, so use it for archives and for programs you know can read it. This app opens .jxl files itself with its own decoder.
- A line under Export names the encoder that wrote the last file. Copy always puts a PNG on the clipboard, written quickly and not optimised. AVIF export of a large photo can take many seconds.
- Colour profiles: a photo with an embedded profile such as Display P3 or Adobe RGB is converted to sRGB by the browser when it is opened, so the preview shows the right colours, and the export is sRGB with no profile. A note under Export names the profile when this applies. Limits: the conversion is at 8 bits per channel and colours outside sRGB are clipped; the editor cannot keep the original profile. To compress or convert a file and keep its profile, use the Image Compressor or the Image Converter.
- Adjustments apply to the whole photo. There are no layers, selections, brushes or retouching tools.
- Edits are not saved. Opening another photo or closing the tool discards them, so export first. The exported file carries no metadata (EXIF, GPS) from the original, and JPG saves see-through areas as white.
- Everything happens on this device. TIFF and HEIC files are the exception: the browser cannot open them, so they are sent to the Devvy backend to be decoded, and cannot be opened while it is offline.

Also found by searching for: Photo editor (`photo-editor`).

## Pixel Art Maker

Draw pixel art on a grid with pencil, eraser, fill and colour picker, then export a crisp scaled PNG.

Draw pixel art one square at a time on a small grid, as used for game sprites and icons, and export it as a PNG enlarged with hard edges so it stays crisp.

1. Choose a grid size from 8 x 8 to 64 x 64.
2. Pick a colour from the palette, or any colour with Custom colour.
3. Draw with the pencil. Use the fill tool to colour a whole connected area, the eraser to clear cells, and the picker to reuse a colour already on the canvas.
4. Choose an export scale and download or copy the PNG. Original size saves one pixel per cell.

- Keyboard: B pencil, E eraser, G fill, I pick colour. Right-click erases a cell with any tool. Ctrl or Cmd+Z undoes, with Shift to redo, for up to 60 steps.
- The drawing is saved automatically in this browser and is there when you come back. There is one drawing at a time; clearing the canvas or the browser's site data removes it.
- Changing to a smaller grid keeps the top-left part of the drawing and discards the rest. Undo brings it back.
- Export scale multiplies each cell: a 16 x 16 drawing at 16x is a 256 x 256 px PNG. No smoothing is applied, so edges stay sharp.
- Empty cells are transparent in the exported file. The grey chequered pattern on the canvas is only a guide.
- The grid is always square, and an existing image cannot be imported.
- Everything is drawn on this device.

Also found by searching for: Pixel art maker (`pixel-art-maker`).

## Remove Background

Cut the subject out of a photo. Automatic mode runs a segmentation model on the backend (IS-Net by default, with U2-Net, people, anime and BiRefNet models to choose from, and alpha matting for hair); the model file is downloaded once on first use. The colour method runs on the device for plain backgrounds and is used when the backend is offline. Then keep it transparent, or put a colour, the blurred original or another picture behind.

Cut the subject out of a photo (a person, product, animal or object) and remove what is behind it. Then keep the background transparent, or replace it with a colour, a blurred copy of the original or another picture.

1. Drop, choose or paste a photo. The cut-out starts at once.
2. Leave Method on Automatic for ordinary photos. Choose Plain background only when the subject sits on an even, single-colour background.
3. Check the edges with the slider. For hair or fur turn on Alpha matting; for stray specks turn on Clean up the mask; or try another model.
4. Under New background choose transparent, a colour, the blurred original or another image. Changing this is instant and does not run the model again.
5. Choose PNG or WebP to keep transparency, then download or copy.

- Automatic uses a segmentation model: a program trained to tell which pixels belong to the main subject, whatever is behind it. It runs on your Devvy backend, so the photo is uploaded to that backend and to nowhere else.
- The first time a model is used the backend downloads it (about 170 MB for the default, and from 43 MB to 930 MB for the others; the size of each is shown in the list). This happens once, can take a few minutes, and shows a progress bar. After that a photo takes a few seconds. The first photo after the backend starts is slower while the model loads.
- Models: General (IS-Net) is the default and suits most photos. The list also has an older general model (U2-Net), one trained on people only, a small fast one (Silueta), one for illustration and anime, and two BiRefNet models that keep finer detail such as hair but are larger and slower. If one model leaves gaps or keeps background, try another.
- Alpha matting works out soft, partly transparent edges for hair and fur. It is slower, and is calculated at up to 1024 px and then scaled to the photo. Its three sliders set which pixels are surely subject, which are surely background, and how wide the uncertain band between them is.
- Plain background runs on this device. It reads the colour at the four corners and removes everything connected to the edges that looks like it. Raise Tolerance until the background has gone and lower it if the subject is eaten into. It does not work on busy or gradient backgrounds, and it leaves enclosed patches of background (for example between an arm and the body).
- Device or backend: the model gives far better results on real photos and handles any background, but needs the backend, a one-off download and a few seconds per photo. The colour method is instant and private to this device, but only suits plain, evenly lit backgrounds and gives harder edges.
- Backend offline: Automatic cannot run, so the screen switches to the on-device colour method and says so in a warning with a Retry the backend button. The same happens if the backend is an older version without the image routes. Results then follow the limits of the colour method above.
- JPG is offered only when a new background is chosen, because JPG cannot store transparency. Trim empty edges crops a transparent result to the subject.
- No cut-out is perfect. Fine hair, glass, shadows and subjects coloured like their background are the usual trouble spots.

Also found by searching for: Remove background (`remove-background`).

## Resize and Rotate

Resize with presets, fit modes and a choice of filter; rotate, flip, round and frame an image; read its size and metadata. Crop has its own screen with a frame you drag on the picture.

- Unless a mode says otherwise, PNG, JPG and WebP files are saved in the format they came in and any other input is saved as PNG. A JPG is saved as PNG when the result has transparent areas, because JPG cannot store transparency.
- Saving a JPG or WebP again always re-compresses it at the Quality setting, which costs a little quality each time. PNG is lossless.
- Metadata such as EXIF and GPS location is not carried into the result. The one exception is Rotate with the lossless JPG method, which keeps the file and all its metadata and changes only the orientation flag.
- TIFF and HEIC are the only inputs that always need the Devvy backend: the browser cannot open them, so the file is sent to the backend to be decoded and the work then runs on this device, with the same result as for any other format. With the backend offline these two formats stop with a message asking you to start it.

### Resize

Search name: `image-resize` · runs on the device, or on the Devvy engine when it is running · updates as you type

Change how many pixels an image has: to an exact width and height, a percentage, a longest side or a common preset such as Full HD or an Instagram square. Use it to make a file small enough to upload or the exact size a website asks for.

1. Add an image.
2. Choose Size by. For Pixels, enter a width and leave the height at 0 (or the other way round) to keep the proportions.
3. If you give both a width and a height, or pick a preset, choose what happens when the shape differs: fit inside, fill and crop, pad or stretch.
4. Download the result. The new size is added to the file name.

Example:

```
in:  photo.jpg, 4000 x 3000 px. Size by: Longest side, 1280 px.
out: photo-1280x960.jpg, 1280 x 960 px
```

- Enlarging does not add detail; the picture only gets softer. Turn on Never enlarge to leave small images alone. Fill and crop ignores that option, because it must reach the exact size.
- Still PNG, JPG, WebP, AVIF and JPEG XL images are resized on this device and keep their format. BMP and SVG are saved as PNG, and TIFF and HEIC as JPG. SVG is redrawn from the vector, so it stays sharp when enlarged.
- Encoders: the result is written on this device by MozJPEG (JPG), OxiPNG (PNG, lossless), libwebp (WebP), libavif (AVIF) or libjxl (JPEG XL), the same encoders Squoosh uses, so it is smaller than a browser would make it at the same quality. Scaling and encoding run in a background worker. The Details tab names the encoder that wrote the file.
- Device or backend: GIF files, and animated WebP and PNG, are sent to the Devvy backend when it is running. It resizes every frame, keeps the format and the animation, and uses the Lanczos filter when Resampling is set to Automatic. It is slower than the on-device path because the file is uploaded and sent back. A Details tab shows which engine was used.
- Backend offline: a GIF is still resized on this device, animation included, but each frame is reduced to 256 colours again, so colours can shift slightly and the file may be larger than the backend would make it. An animated WebP or PNG keeps only its first frame. The Details tab says when this has happened.
- The largest result is about 268 million pixels (for example 16,000 x 16,000).

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Size by | One of: Pixels, Preset, Percent, Longest side | Pixels |
| Preset | One of: HD 1280 x 720, Full HD 1920 x 1080, QHD 2560 x 1440, 4K UHD 3840 x 2160, Instagram square 1080 x 1080, Instagram portrait 1080 x 1350, Story or Reel 1080 x 1920, Link preview (Open Graph) 1200 x 630, X post 1600 x 900, X header 1500 x 500, YouTube thumbnail 1280 x 720, YouTube banner 2560 x 1440, LinkedIn banner 1584 x 396, Facebook cover 1640 x 624, Profile picture 400 x 400, App icon 512 x 512, Email width 600, A4 at 300 dpi 2480 x 3508, US Letter at 300 dpi 2550 x 3300, Passport 2 x 2 in at 300 dpi | Full HD 1920 x 1080 |
| Width | 0 works the width out from the height. Number, from 0 (px) | 800 px |
| Height | 0 works the height out from the width. Number, from 0 (px) | 0 px |
| When the shape differs | Fit inside gives a smaller side. Fill crops the overflow from the centre. Pad adds bars. Stretch distorts. One of: Fit inside (keep proportions), Fill and crop to the exact size, Fit inside and pad to the exact size, Stretch to the exact size | Fit inside (keep proportions) |
| Padding | One of: Colour, Transparent | Colour |
| Padding colour | Colour | #ffffff |
| Scale | Number, from 1 (%) | 50 % |
| Longest side | Number, from 1 (px) | 1280 px |
| Resampling | Automatic uses the graphics card and is right for most pictures. Lanczos keeps the most detail when shrinking photos. Nearest keeps pixel art, QR codes and screenshots of text crisp when enlarging by whole multiples. One of: Automatic (fast, smooth), Lanczos (sharpest, best for photos), Bicubic (smooth), Bilinear (soft), Box (area average), Nearest (hard pixels) | Automatic (fast, smooth) |
| Never enlarge | An image already smaller than the target keeps its size. On or off | Off |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Circle crop

Search name: `circle-crop` · runs on the device, or on the Devvy engine when it is running · updates as you type

Cut a circle out of an image and make everything outside it transparent. Use it for avatars and profile pictures.

1. Add an image.
2. Lower Circle size to zoom in, then use the two position sliders to move the circle over the part you want.
3. Set Output size if the site asks for an exact size, for example 400 px.
4. Download the result.

- The result is always square. A JPG is saved as PNG because JPG cannot store the transparent corners.
- At 100% the circle is as wide as the shorter side of the image. On a square image at 100% the position sliders have no effect, because there is no room to move.
- Many sites cut the circle themselves and only need a square upload. Use this mode when you need the circle in the file itself.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Circle size | Share of the shorter side. Slider from 10 to 100 % | 100 % |
| Horizontal position | Slider from 0 to 100 % | 50 % |
| Vertical position | Slider from 0 to 100 % | 50 % |
| Ring width | A coloured outline drawn just inside the edge of the circle. 0 means no ring. Number, from 0 (px) | 0 px |
| Ring colour | Colour | #ffffff |
| Output size | 0 keeps the cropped size. Number, from 0 (px) | 0 px |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Rounded corners

Search name: `rounded-corners` · runs on the device, or on the Devvy engine when it is running · updates as you type

Round the four corners of an image, leaving them transparent or filling them with a colour. Use it for app icons, thumbnails and screenshots.

- With transparent corners a JPG is saved as PNG. Choose Colour for the corners to keep it a JPG.
- The radius is a share of the shorter side, so 50% turns a square into a circle and a rectangle into a pill.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Radius | Share of the shorter side. 50% makes a pill or circle. Slider from 0 to 50 % | 12 % |
| Corners | One of: Transparent, Colour | Transparent |
| Corner colour | Colour | #ffffff |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Rotate

Search name: `image-rotate` · runs on the device, or on the Devvy engine when it is running · updates as you type

Turn an image by a quarter turn, a half turn or any angle. Use it to fix a sideways photo or to level a slightly tilted one.

Example:

```
in:  1000 x 1000 px image, Custom angle 45°
out: 1414 x 1414 px image with the picture turned and empty corners
```

- JPG, quarter or half turn, "Lossless (orientation flag)": the file is not re-compressed. Only the EXIF orientation flag is rewritten (or added), so the picture data is byte-for-byte the same and all other metadata is kept. Browsers and photo programs apply the flag when they show the file; the few programs that ignore it show the picture unturned, and a thumbnail stored inside the file is not turned.
- JPG with "Rotate the pixels", and every WebP: the pixels are moved exactly for a quarter or half turn, but the file is then compressed again at the Quality setting, which loses a little quality. This is not lossless.
- PNG, and every other input (GIF, BMP, AVIF, SVG, TIFF, HEIC), is saved as PNG. A quarter or half turn is then exact: PNG is lossless.
- The Details tab of the result says which method was used and whether any quality was lost.
- A custom angle makes the canvas larger so nothing is cut off, and leaves empty triangles in the corners. Choose a fill colour for them, or leave them transparent (a JPG is then saved as PNG).
- A custom angle also redraws every pixel, which softens the picture very slightly.
- To level a photo and trim the empty corners in one step, use Straighten in the Photo Editor.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Rotation | One of: 90° clockwise, 180°, 90° anticlockwise, Custom angle | 90° clockwise |
| JPG method | Only for JPG input. Lossless rewrites the orientation flag in the file and leaves the compressed picture untouched; every current browser and photo program applies the flag. Rotate the pixels redraws the picture and saves it again at the Quality setting, for software that ignores the flag. Other formats always have their pixels rotated. One of: Lossless (orientation flag), Rotate the pixels (re-compressed) | Lossless (orientation flag) |
| Angle | Slider from -180 to 180 ° | 15 ° |
| Empty areas | One of: Transparent, Colour | Transparent |
| Fill colour | Colour | #ffffff |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Flip

Search name: `image-flip` · runs on the device, or on the Devvy engine when it is running · updates as you type

Mirror an image left to right, top to bottom, or both. Use it to undo a mirrored selfie or scan.

- Both is the same as a 180° rotation.
- Text in the picture will read backwards after a horizontal flip.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Direction | One of: Horizontal, Vertical, Both | Horizontal |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Free transform

Search name: `image-transform` · runs on the device, or on the Devvy engine when it is running · updates as you type

Stretch, slant, rotate and mirror an image in one step. Use it for effects such as a slanted banner, or to squash or widen a picture without keeping its proportions.

- The changes are applied in a fixed order: scale and mirror first, then skew, then rotation.
- The canvas grows to fit the result. Empty areas are transparent (a JPG is then saved as PNG) or filled with the colour you choose.
- This is a flat transform. It cannot correct perspective, such as a photo of a document taken at an angle.
- The largest result is about 268 million pixels.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Width scale | Slider from 10 to 300 % | 100 % |
| Height scale | Slider from 10 to 300 % | 100 % |
| Skew horizontally | Slants the image sideways, turning the rectangle into a parallelogram. Slider from -60 to 60 ° | 12 ° |
| Skew vertically | Slider from -60 to 60 ° | 0 ° |
| Rotate | Slider from -180 to 180 ° | 0 ° |
| Mirror left to right | On or off | Off |
| Mirror top to bottom | On or off | Off |
| Empty areas | One of: Transparent, Colour | Transparent |
| Fill colour | Colour | #ffffff |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Border

Search name: `image-border` · runs on the device, or on the Devvy engine when it is running · updates as you type

Add a border around an image: a plain coloured band, a band with a thin inner line, or an instant-print style frame with a deeper strip at the bottom.

Example:

```
in:  1000 x 800 px image, Instant print, Width 24 px
out: 1048 x 920 px image: 24 px on the top and sides, 96 px at the bottom
```

- The border is added outside the picture, so the image gets larger and nothing is covered.
- Instant print makes the bottom strip four times the width.
- The inner line of Double line is only drawn when the width is 3 px or more.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Style | One of: Solid, Double line, Instant print | Solid |
| Width | Number, from 0 (px) | 24 px |
| Colour | Colour | #ffffff |
| Inner line colour | Colour | #111111 |
| Outer corner radius | Rounds the outside corners of the border. The corners become transparent, so a JPG is saved as PNG. Number, from 0 (px) | 0 px |
| Quality | For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this. Slider from 1 to 100 % | 92 % |

### Dimensions

Search name: `image-dimensions` · runs on the device, or on the Devvy engine when it is running · updates as you type

Show the size of an image: width and height in pixels, aspect ratio, megapixels, file size and how large it would print. Use it to check whether a picture is big enough before printing or uploading.

Example:

```
in:  1920 x 1080 px image, Print resolution 300 dpi
out: Aspect ratio 16:9, 2.07 MP, print size 6.40 x 3.60 in (16.3 x 9.1 cm)
```

- A megapixel (MP) is one million pixels.
- The print size is calculated from the pixel count and the resolution you enter. The resolution stored inside the file is not read.
- Uncompressed size is the memory the picture needs once opened (4 bytes per pixel), which is why a small file can still be slow to edit.
- For an SVG the size comes from the width and height the file declares, or from its viewBox. A file with neither is measured at 1024 px wide.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Print resolution | Dots per inch: how many pixels are printed along each inch of paper. 300 is the usual standard for photos and documents; 150 is enough for posters viewed from a distance. Number, from 1 (dpi) | 300 dpi |

### Metadata

Search name: `image-metadata` · runs on the device · updates as you type

Read the hidden information stored inside a photo: camera and lens, exposure settings, date taken, GPS location, caption and copyright. Use it to check what a photo reveals before you share it.

- EXIF is the block a camera or phone writes (settings, date, location). IPTC holds caption, credit and copyright fields used by publishers. XMP is a newer format that editing software uses for the same kinds of information.
- If the photo records where it was taken, a Location row with the coordinates appears at the top.
- This mode only reads. To remove the data, use Remove metadata on the Caption and Metadata screen.
- Screenshots, images saved from messaging apps and most downloaded pictures have little or no metadata, because it was never written or has already been removed.
- Long values are cut at 400 characters and binary blocks are shown as a byte count. Dates are shown in this device's time zone.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

### Viewer

Search name: `image-viewer` · runs on the device, or on the Devvy engine when it is running · updates as you type

Open an image to inspect it. Look at the red, green or blue channel on its own, see which parts are transparent, and check how the image sits on a white, black, grey or magenta backdrop.

- A channel is shown as a grey picture: white where that colour is strong, black where it is absent.
- Transparency mask shows solid areas as white and see-through areas as black. Use it to find stray semi-transparent pixels left after removing a background.
- Luminance is the perceived brightness of each pixel, ignoring colour.
- With Full colour and no backdrop the original file is shown untouched. Any other setting shows a redrawn copy, and that copy is what Download saves.

Input:

- Image: one file (image/*, .heic, .heif, .tif, .tiff, .svg, .avif, .jxl). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Show | One of: Full colour, Red channel, Green channel, Blue channel, Transparency mask, Luminance | Full colour |
| Backdrop | A colour placed behind the image so you can check how its transparent areas and edges look against it. One of: None (checkerboard), White, Black, Mid grey, Magenta | None (checkerboard) |

## Screenshot Studio

Dress up a screenshot for sharing: gradient background, padding, rounded corners, shadow and an optional window or device frame.

Make a plain screenshot presentable for a post, slide or README. It places the screenshot on a gradient or solid background with padding, rounded corners and a shadow, and can put it inside a window, phone or laptop frame.

1. Drop, choose or paste a screenshot.
2. Pick a frame: none, a macOS, browser or Windows window, a phone or a laptop. Window frames take a title or an address.
3. Choose the background: one of the gradient presets, your own two colours and angle, a solid colour, or none for a transparent surround.
4. Adjust padding and shadow, and set Canvas shape if the result must be a set ratio such as 16:9 or 1:1.
5. Download the PNG or copy it to the clipboard.

- The screenshot is kept at its full pixel size and everything else is added around it, so the result is larger than the original. The size is shown above the preview.
- Canvas shape adds more background to reach the ratio. It never crops the screenshot.
- Corner radius is only available with No frame; the frames have their own corners.
- Capture only the content of a window. If the screenshot already includes a title bar or browser bar, the result shows two.
- The result is always a PNG. Your style settings are remembered in this browser for next time; the screenshot is not.
- Everything is drawn on this device. TIFF and HEIC files are the exception: they are sent to the Devvy backend to be decoded, and cannot be opened while it is offline.

Also found by searching for: Screenshot studio (`screenshot-studio`).

## Webcam Photo

Take photos with the camera of this device and download them. The video never leaves the device.

Take still photos with the camera of this device and save them as files. Use it for a quick profile photo, a picture of a document or object, or to test that a camera works.

1. Press Start camera and allow camera access when the browser or system asks.
2. If there is more than one camera, pick one under Camera.
3. Press Take photo. Set the timer to 3 or 10 seconds first if you need time to get into position.
4. Click a photo in the list to view it, then download or copy it.

- Photos are kept only in memory. They are lost when you close this tool, so download the ones you want.
- With Mirror like a selfie on, the preview and the saved photo are both flipped, like a mirror. Turn it off when photographing text or anything that must read the right way round.
- The camera is asked for up to 1920 x 1080 px. The actual size depends on the camera and is shown above the preview.
- JPG gives smaller files; PNG is lossless and larger.
- Only pictures are captured: no video is recorded and the microphone is not used. To record video, use the Recorders screen under Audio & Video.
- The camera is released when you press Stop camera or close the tool.
- If access was blocked, allow the camera for this app in the browser or system privacy settings and press Try again. If the camera is busy, close other apps that use it.
- Nothing is uploaded. The video and the photos stay on this device.

Also found by searching for: Webcam photo (`webcam-photo`).
