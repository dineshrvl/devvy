# Social

2 screens, 23 tools. [Back to the index](README.md)

- [Social Images](#social-images)
- [Social Text](#social-text)

## Social Images

Compose post images, banners, thumbnails and profile pictures from templates with draggable text, shape and sticker layers, text effects and undo, at the exact size each platform expects. Or resize one image for all of them.

Makes images for social media at the exact pixel size each platform expects. Compose builds an image from a template with your own text, shapes, stickers, photo and logo. "Resize for every platform" takes one finished image and crops or fits it to many sizes at once.

1. In Compose, choose a size. There are sizes for an Instagram post and story, a LinkedIn post and profile banner, an X post and header, a YouTube thumbnail and channel banner, a profile picture, and a general link preview, among others.
2. Pick a template, then set the background: a colour, a gradient or your own photo.
3. Add text, shapes or stickers. Click a layer to edit it, and drag it on the preview to move it.
4. Keep important content inside the blue safe-area guide and away from the red areas, which the platform covers with its own buttons or a profile photo.
5. Press Download, and choose PNG, JPG or WebP.
6. To resize an existing image instead, switch to "Resize for every platform", choose the image, tick the sizes you want and download them one at a time or together as a ZIP.

- Profile picture maker: choose the Profile picture size. A circle preview shows how the round crop most platforms apply will look, and the Initials template starts you with letters on a colour.
- Resizing: "Fill and crop" fills the whole frame and trims what does not fit, and the position sliders choose which part is kept. "Fit inside" shows the whole image and fills the leftover space with a colour or, for PNG and WebP, leaves it transparent.
- Guides and the circle preview are aids only and are never part of the exported image.
- Dragged layers snap to the centre. Hold Alt to turn snapping off, or Shift to move along one axis. Arrow keys nudge the selected layer and Delete removes it. Ctrl or ⌘ with Z undoes, and with Shift redoes.
- Your design is saved on this device and comes back next time, but the background photo and logo are not saved and need choosing again.
- Fonts are ones already on this device, so the same design can look a little different when made on another computer.
- Sizes and safe areas follow each platform's published guidance as checked in December 2026. Platforms change them from time to time. Custom size takes any size from 16 to 8000 px.
- Everything is drawn on this device. Images are not uploaded.

Also found by searching for: Social image maker (`social-image-maker`), Social image resizer (`social-image-resizer`), Instagram post image (`instagram-post-image`), Instagram story image (`instagram-story-image`), LinkedIn post image (`linkedin-post-image`), LinkedIn banner image (`linkedin-banner-image`), X post image (`x-post-image`), X header image (`x-header-image`), YouTube thumbnail (`youtube-thumbnail-image`), YouTube banner (`youtube-banner-image`), Profile picture maker (`profile-picture-maker`), Quote card maker (`quote-card-maker`), Poster maker (`poster-maker`), WhatsApp status image (`whatsapp-status-image`), Reel cover (`reel-cover-image`).

## Social Text

Check post lengths, format captions and hashtags, keep line breaks and split long text into threads.

### Character limits

Search name: `social-character-counter` · runs on the device · updates as you type

Checks a post against the length limits of the major platforms at once, counting the way each platform does. Use it before posting the same text in several places.

1. Type or paste the post.
2. Read the Platforms table: Status says whether it fits, and Remaining how many characters are left.
3. Open "Text stats" for words, hashtags, links, emoji and SMS parts.

Example:

```
in:  We just shipped dark mode 🌙 Read how we built it in a weekend: https://example.com/blog/dark-mode #buildinpublic #design
out: Characters 120
Length on X 110
X post: Fits, 170 remaining
```

X counts the link as 23 characters whatever its real length, and the emoji as 2.

- Platforms count differently. X counts every link as 23 and each emoji or Chinese, Japanese or Korean character as 2. Mastodon counts links as 23. Most others count each visible character once, so an emoji is one.
- "In the feed" says whether the post is cut off behind a "more" link: after about 125 characters on Instagram, 210 on LinkedIn and 280 for long X posts.
- An SMS holds 160 characters in the basic alphabet, or 70 once it contains an emoji or non-Latin letters. Longer messages are sent in parts of 153 or 67.
- The limits are built into the app and were last checked in December 2026. Platforms change them, so confirm on the platform if a post is close to the limit.
- Spaces and blank lines at the very start and end of the text are not counted.

Input:

- Post text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Show | Filters the table to the platforms where the text is too long, or to those where it fits. One of: All platforms, Over the limit, Fits | All platforms |

### Caption formatter

Search name: `caption-formatter` · runs on the device · updates as you type

Cleans up a caption for Instagram and similar apps: fixes stray spaces, keeps your blank lines from being removed when you post, and gathers the hashtags at the end or takes them out for the first comment.

1. Paste the caption, with hashtags on their own lines.
2. Choose what to do with the hashtag lines.
3. Copy the Caption tab into the app. If you took the hashtags out, copy "First comment" and post it as a comment.
4. Open Check for the length and the part shown before "more".

- Only lines made up entirely of hashtags are moved. Hashtags inside a sentence stay where they are.
- Among the hashtags that are moved, repeats are removed (ignoring capitals) and any beyond "Most hashtags to keep" are dropped. Check reports how many were dropped.
- Blank lines are kept by putting an invisible character on each one. It adds one character per line to the length. If an app shows it as a box or strips it, choose a visible dot or dash.
- Tidy spacing removes double spaces, spaces before punctuation, and runs of more than one blank line.
- The length is checked against Instagram's 2,200-character caption limit.

Input:

- Caption: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Tidy spacing | Removes double spaces, stray spaces before punctuation and extra blank lines. On or off | On |
| Keep blank lines | Puts an invisible character on empty lines so apps do not collapse them. On or off | On |
| Blank line character | One of: Invisible blank (U+2800), Zero-width space (U+200B), Visible dot, Visible dash | Invisible blank (U+2800) |
| Hashtag lines | Only lines made up entirely of hashtags are moved. Hashtags inside sentences stay put. One of: Leave where they are, Group at the end, Take out for the first comment | Group at the end |
| Dot lines before hashtags | 1 leaves a single blank line. More adds a column of dots to push the hashtags down. Slider from 1 to 6 | 1 |
| Most hashtags to keep | Instagram has allowed 5 per post since December 2025 (it was 30). Use 0 for no cap. Number, from 0 | 5 |

### Line break keeper

Search name: `line-break-formatter` · runs on the device · updates as you type

Keeps the blank lines in a post on apps that remove them, such as Instagram captions and bios. It puts an invisible character on each empty line so the app treats the line as not empty.

1. Paste the post with the blank lines where you want them.
2. Copy the Formatted tab and paste it into the app.

Example:

```
in:  First paragraph.

Second paragraph.
out: First paragraph.
⠀
Second paragraph.
```

The middle line holds an invisible blank character (U+2800), so it only looks empty.

- Spaces at the ends of lines are removed too, because a space before a line break makes some apps drop the break.
- Blank lines at the very start and end of the text are removed.
- Each protected line adds one character to the length of the post.
- If an app strips the invisible character or shows it as a box, choose the visible dot or dash.
- Screen readers may announce the invisible character. For the most accessible post, use a visible dot or fewer blank lines.

Input:

- Post text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Blank line character | The invisible blank works in Instagram captions and bios. Use a visible mark if an app strips it. One of: Invisible blank (U+2800), Zero-width space (U+200B), Visible dot, Visible dash | Invisible blank (U+2800) |
| Most blank lines in a row | 0 keeps as many as you typed. Slider from 0 to 5 | 0 |

### Hashtag formatter

Search name: `hashtag-formatter` · runs on the device · updates as you type

Turns a list of words and phrases into clean hashtags: spaces and punctuation are removed, each word gets a capital letter, and duplicates are dropped.

1. Type the phrases, one per line or separated by commas.
2. Choose the capitals style, the layout and the order.
3. Copy the Hashtags tab.

Example:

```
in:  content marketing, small business
behind the scenes
#Content Marketing
UX design
don't quit, 2025 goals
out: #ContentMarketing #SmallBusiness #BehindTheScenes #UXDesign #DontQuit #2025Goals
```

The second "Content Marketing" is a duplicate and is left out.

- If the text has no commas, semicolons or line breaks, every word becomes its own hashtag.
- Letters and digits from any language and underscores are kept; everything else is removed. A phrase made only of digits is skipped, because a hashtag needs a letter.
- Short all-capital words such as UX stay as typed. Longer all-capital words inside a phrase are lowered after the first letter.
- This formats the words you give it. It does not suggest hashtags or check how popular they are.

Input:

- Words or phrases: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Capitals | CamelCase hashtags are easier to read and work better with screen readers. One of: CamelCase, lowercase, As typed | CamelCase |
| Layout | One line is ready to paste into a post. One per line is easier to review or keep in a list. One of: One line, One per line | One line |
| Order | One of: As entered, A to Z, Shortest first | As entered |
| Most hashtags | 0 means no cap. Instagram has allowed 5 per post since December 2025 (it was 30); TikTok and LinkedIn have no fixed cap. Number, from 0 | 0 |

### Caption and hashtag helper

Search name: `hashtag-helper` · runs on the device · updates as you type

Reads your caption and suggests hashtags from its own words and from a built-in list of common topics (food, travel, small business, students and more), then checks the caption and hashtags against the platform's limits and puts them together ready to copy.

1. Write or paste the caption.
2. Pick the platform; add any words the post is about but does not say.
3. Copy the Ready to post tab, or pick tags from Suggestions.

- Everything happens on this device. It does not look anything up, so it cannot tell which hashtags are trending or how many posts use them.
- Specific tags (#PuneCafe) usually do better than very broad ones (#Food). Edit the suggestions to fit.

Input:

- Caption: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Platform | One of: Instagram, LinkedIn, X, TikTok, YouTube, Facebook | Instagram |
| Also about | Words the post is about but the caption does not say. Text. Accepts {{variables}}. |  |
| Hashtags to add | 0 uses the platform's usual number. Number, from 0 to 30 | 0 |

### Thread splitter

Search name: `thread-splitter` · runs on the device · updates as you type

Splits long text into a numbered series of posts (a thread) that each fit a platform's character limit, cutting at paragraph, sentence or word boundaries so that no word is broken.

1. Paste the full text.
2. Choose the platform, or Custom limit to type your own.
3. Choose the numbering style and where the number goes.
4. Copy each post from the Posts tab, where they are separated by lines of ---. Open Lengths to check each one.

- Room for the counter (such as 3/12) is set aside in every post, so posts are a little shorter than the limit.
- Lengths are counted the way the platform counts: on X a link is 23 and an emoji 2, and on Mastodon a link is 23.
- A cut is made at a paragraph break when one falls reasonably late in the post, otherwise at the end of a sentence, otherwise between words. A single word or link longer than a whole post is cut by characters.
- Text that already fits in one post is returned unchanged, with no number.
- The posts are not published for you. Paste them into the app one by one.

Input:

- Long text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Platform | One of: X · 280, Bluesky · 300, Threads · 500, Mastodon · 500, LinkedIn · 3,000, Custom limit | X · 280 |
| Character limit | Number, from 10 | 280 |
| Numbering | The counter added to each post, so readers can follow the order. Its length is taken off the room for text. One of: 1/5, (1/5), 1., None | 1/5 |
| Number position | One of: End of post, Start of post | End of post |
