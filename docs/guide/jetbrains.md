# Using Devvy in JetBrains IDEs (preview)

[Back to the guide](README.md)

The Devvy Studio plugin brings the tools into IntelliJ IDEA, PyCharm, WebStorm, GoLand, PhpStorm,
Rider, CLion, RubyMine, DataGrip and Android Studio (2024.2 and later). The tools are listed in a
native tool tree, open in editor tabs, and run on your selection.

**It works offline.** The app is inside the plugin and runs in the IDE's built-in browser (JCEF).
The plugin makes no network calls of its own: no downloads, no update checks, no web fonts, no
usage data. The page it shows can only reach the plugin and the Devvy engine on your own computer.

This is a preview. The source is in [`jetbrains/`](../../jetbrains/).

## Install from disk (offline)

You need the plugin zip, for example `devvy-studio-0.1.0.zip` (or `devvy-studio-0.1.0-linux-x64.zip`,
which has the engine inside, see below). Copy it to the computer any way you like: a share, a USB
stick, an internal download page.

1. In the IDE, open **Settings** (**Preferences** on a Mac) > **Plugins**.
2. Click the gear icon at the top, then **Install Plugin from Disk…**.
3. Choose the zip and click **OK**. Restart the IDE if it asks.

To update, install the newer zip the same way. Nothing is checked or downloaded in the background.

To uninstall: **Settings > Plugins > Installed > Devvy Studio > Uninstall**.

### Which zip

| Zip | What is inside | For |
| --- | --- | --- |
| `devvy-studio-<version>.zip` | The app. No engine. | Text, data, PDF, image and office tools, which run in the page. Add the engine later with **Install Engine from File…**, or let the plugin use one already on the computer. |
| `devvy-studio-<version>-<platform>.zip` | The app and the engine for one platform (`linux-x64`, `macos-arm64`, `macos-x64`, `windows-x64`). | Everything, including the heavy tools (video, audio, OCR, conversions), with nothing else to install. |

## Where things are

- **Tools window** (right side, "Devvy Studio"): the tool tree, grouped like the app's menu
  (Category ▸ Studio ▸ Section; in an edition with business functions, Function ▸ Category ▸ Studio
  ▸ Section), with **Favourites** and **Recent** at the top. Type to search. Double-click or press
  **Enter** to open a tool; right-click for **Open**, **Open in New Tab**, **Add to Favourites** and
  **Copy Link**. Tools you add in the app (Tool Builder, a package added from a folder, a tool pack)
  appear here too, under their category; the tree remembers them, so they are there from the next
  start of the IDE before the app has loaded. In an edition, a category of the edition's own that
  has no tools yet shows *(none installed yet)*.
- **Editor tabs**: a tool opens in its studio's tab, on the section and item you picked, as in the
  app (the tab is named after the studio, for example *JSON Studio*); a tool no studio lists opens in
  its own tab. Split, pin, drag to another window and close it like any other tab. **Tools > Devvy
  Studio > Open Devvy Studio** opens the whole app in a tab.
- **Search Everywhere** (press Shift twice): the **Devvy Tools** tab finds tools by name, with where they
  are in the menu (for example *Data › JSON Studio › Compare*); choosing one opens it there, and the
  tab says the same. Two names for the same thing are listed once.
- **Status bar**: whether the engine is running. Click it to start or stop it.

## Run a tool on your selection

1. Select some text, for example a line of minified JSON.
2. Press **Ctrl+Alt+D** (**Cmd+Alt+D** on a Mac), or right-click and choose **Run Tool on Selection…**.
3. Pick a tool. It opens in a tab with your selection as its input; the result is there to copy.

The list puts the tools you ran on a selection last at the top, then the ones for the file's type
(for a JSON file: *JSON Formatter › Format*, Minify, Validate…), then the rest by name. Type to
filter: the tool's name, the mode's and where it lives all count, so *json format* finds
*JSON Formatter › Format*.

Nothing selected? The tool gets the whole file. **Ctrl+Alt+Shift+D** opens the last tool again with
the new selection. **Open Selection in Devvy Studio** opens the app's own tool search instead, with
the selection waiting for the tool you pick.

## Open files with a tool

Right-click a file in the Project view, an editor tab or the editor and choose **Open With Devvy
Tool…**:

- Spreadsheets (`.xlsx`, `.xls`, `.ods`, `.csv`, `.tsv`) open in the sheet editor, and **Save** writes
  back to the file.
- PDFs open in the PDF workspace; Word (`.docx`) and PowerPoint (`.pptx`) files in their viewers.
- Text files (JSON, YAML, XML, SQL, Markdown, CSV, HTML, CSS, JavaScript, TypeScript, shell, INI)
  get the text tools for their language.

## The engine (heavy tools)

Heavy tools (video, audio, OCR, some conversions) use the Devvy engine, a program that runs on your
computer. The plugin never downloads it. It uses, in this order:

1. **An engine already running**, started by the desktop app or the VS Code extension (it is shared,
   found through the engine file in Devvy's data folder).
2. **The engine inside the plugin**, in a platform zip (checked against its sha256 before it is
   unpacked).
3. **An engine you installed** with **Tools > Devvy Studio > Install Engine from File…**: choose the
   engine zip (for example `devvy-engine-linux-x64.zip`). The plugin checks it against the sha256
   next to it (`<zip>.sha256` or `SHA256SUMS` in the same folder) or one you paste, and refuses it if
   it does not match.
4. **The VS Code extension's copy** of the engine on the same computer (VS Code, VS Code Insiders,
   VSCodium, Cursor, Windsurf), if it has one installed.

The plugin's own engine listens only on `127.0.0.1`, with a key only the plugin's pages get. It stops
after 15 minutes without use (setting) and when the IDE closes.

## Settings

**Settings > Tools > Devvy Studio**:

| Setting | Default | |
| --- | --- | --- |
| App | Bundled in the plugin | Or **Hosted**: your company's Devvy server (an `https://` address). The plugin still provides files, the editor and the clipboard. Hosted pages are online by definition: use it only if your company runs one. An edition can set the address. |
| Theme | auto (follow the IDE) | Or always light or dark. With auto, the app switches when the IDE's theme does. |
| Start the engine when a tool needs it | On | |
| Stop the engine after | 15 minutes | 0 keeps it running until the IDE closes. |

Buttons there install, start and stop the engine. Keyboard shortcuts are in **Settings > Keymap**
under *Plugins > Devvy Studio*.

## A private plugin repository (optional)

Install from disk is enough for most teams. A company with an intranet web server can serve the zip
and an `updatePlugins.xml` so the IDE offers updates:

```sh
cd jetbrains
./gradlew updatePluginsXml -PrepositoryUrl=https://plugins.intranet.example/devvy
# build/distributions/: the zip and updatePlugins.xml; put both at that address
```

Then in the IDE: **Settings > Plugins** > gear > **Manage Plugin Repositories…** > add
`https://plugins.intranet.example/devvy/updatePlugins.xml`. The IDE checks that address only because
you added it.

## Building the plugin

Needs JDK 21 (the build's toolchain; Gradle itself runs on 17 or later), Node and the studio's
packages (`cd studio && npm ci`).

```sh
cd jetbrains
./gradlew buildPlugin                       # build/distributions/devvy-studio-<version>.zip
./gradlew buildPlugin -Pplatform=linux-x64 \
  -PengineZip=/path/devvy-engine-linux-x64.zip -PengineSha256=<sha256>   # with the engine inside
./gradlew buildPlugin -Pedition=<id>        # a company edition, see below
./gradlew test verifyPlugin                 # unit tests, and the IDE's Plugin Verifier
```

The first build downloads Gradle, the IntelliJ Platform and the build's libraries; after that it
builds without a network. `buildPlugin` runs the **offline check**
([`jetbrains/scripts/offline-check.mjs`](../../jetbrains/scripts/offline-check.mjs)): it fails when
the plugin, or the app it bundles, holds an address it would call at run time (a tracker, a web
font, a CDN, a literal outside address in a fetch or import). Only format identifiers (XML
namespaces, schema ids) and this computer are allowed; the few library defaults that name a CDN are
listed there with the reason they are not used.

### Company editions

`-Pedition=<id>` builds the plugin from `editions/<id>/edition.json` (see
[Company editions](company-edition.md)): the app is built with `VITE_EDITION=<id>`, and the optional
`jetbrains` block sets the plugin:

```json
"jetbrains": {
  "id": "io.toolbox.studio",
  "name": "Toolbox",
  "vendor": "Example Org",
  "description": "The team's internal tools inside JetBrains IDEs.",
  "icon": "jetbrains-icon.svg",
  "toolWindowIcon": "jetbrains-toolwindow.svg",
  "hostedUrl": "https://toolbox.intranet.example",
  "repositoryUrl": "https://plugins.intranet.example/toolbox"
}
```

Without it, the plugin takes the edition's name. The wording people read (the menu, actions,
settings page, notifications) says the edition's name; action ids stay `Devvy.*`, so keymaps carry
over. The build fails if the plugin still says "Devvy" anywhere people read it. The zip is
`<id>-studio-<version>.zip`. `hostedUrl` fills in the hosted address (the bundled app stays the
default).

Icons: `icon` is the plugin's icon in **Settings > Plugins** (a 40×40 SVG). `toolWindowIcon` is the
small icon of the tool window's stripe button, the tool tree's toolbar and the **Tools** menu: a 13×13
SVG in one colour, drawn in `#6E6E6E` for light themes. For dark themes the build recolours it to
`#AFB1B3`, or takes `toolWindowIconDark` if you give one. Whatever the edition leaves out is a neutral
toolbox glyph, never the Devvy logo, and the build fails if a Devvy icon would end up in the plugin.

## Same as VS Code, and different

The same: the app, its tools and their results; the messages between the app and the editor; files
opened with a tool; saved data, favourites, recent tools, secrets (in the IDE's password safe); the
engine and its sharing with the desktop app and the VS Code extension.

Different:

- **The tool tree, search and menus are the IDE's own** (Swing tree, Search Everywhere, the Tools
  menu, Keymap), not the app's sidebar.
- **Results stay in the tool tab.** The VS Code extension can replace the selection with a text
  tool's result without opening anything; here you copy it from the tab.
- **Files open with a tool when you ask** (Open With Devvy Tool…); the plugin does not take over the
  default editor for spreadsheets and PDFs.
- **Not yet**: collections, backups, and the AI assistant (MCP) connection, which VS Code has.
- **Data is the IDE's own.** Saved app data lives in the plugin's data folder, separate from VS Code's.

## JCEF limits

The plugin needs JCEF, the IDE's built-in browser. JetBrains Runtime has it in every current IDE,
but it can be missing:

- **A custom or older runtime without JCEF** (**Help > Find Action > Choose Boot Java Runtime for the
  IDE** to switch to a JetBrains Runtime with JCEF). The plugin shows a panel saying so; in hosted
  mode it offers to open the app in your browser instead.
- **Remote development** (Gateway, Code With Me guests): the client shows no JCEF pages. Use the
  IDE on the host.

Inside the IDE the page cannot reach the internet: features that call an outside service (exchange
rates, the REST client, AI connections, code playground runtimes) report an error instead.
