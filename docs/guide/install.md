# Install Devvy Studio

[Back to the guide](README.md)

Devvy Studio comes in three forms. They share the same tools and the same workbench, so you can
start with one and add another later.

| | Install? | Best for |
|---|---|---|
| **Web app** | No | Trying it out, or a computer where you cannot install software |
| **Desktop app** (Windows, macOS, Linux) | Yes | Everyday use, working offline, and the heavy tools (video, OCR, Office to PDF and more) |
| **VS Code extension** | Yes, inside your editor | Running tools on code you have selected, and opening spreadsheets and PDFs in your editor |

All three are free. Downloads are on [thedevvy.com](https://thedevvy.com) and on the
[latest GitHub release](https://github.com/dineshrvl/devvy/releases/latest).

## The web app

Open [app.thedevvy.com](https://app.thedevvy.com). That is all.

- No account, no download. Browser tools read and write files on your own device.
- A tab that is already open keeps working without a connection for the browser tools. The web
  app does not install itself for offline use, so opening it or reloading the page needs a
  connection. For real offline use, install the desktop app or the VS Code extension.
- A few tools need the Devvy engine (video and audio, OCR, Office to PDF and similar). In the web
  app they run free in the desktop app or VS Code, or with Devvy on this computer connected; signed
  in, some can also run on Devvy's server, which processes the file and does not keep it. A few
  browser tools can also send some files to that server for a better result. Each tool says
  where its input goes, under the file drop area and in its help (F1).
- Your tabs, favourites and variables are kept in your browser's storage for this site. Clearing
  your browser's site data, or using a private window, starts you fresh.

## Windows

You need 64-bit Windows 10 or 11.

1. Download **Devvy-Studio_x64-setup.exe** from [thedevvy.com](https://thedevvy.com) or the
   [latest release](https://github.com/dineshrvl/devvy/releases/latest).
2. Double-click it.
3. Windows may show a blue box: **"Windows protected your PC"**. Click **More info**, then
   **Run anyway**. (Why? See below.)
4. Click **Next** and **Install**. You do not need administrator rights: Devvy installs for your
   user only, in `%LOCALAPPDATA%\Programs\Devvy Studio`.
5. Open **Devvy Studio** from the Start menu.

If WebView2 (the part of Windows that draws the app) is missing, the installer fetches it for you.
That needs an internet connection. It is rare on Windows 10 and 11.

### Why does Windows say "Windows protected your PC"?

It is not you, and it does not mean something is wrong with the file. Devvy's installer is not
code-signed yet. Code signing needs a paid certificate, and that is the next step for the
project. Until then, Windows SmartScreen shows this warning for any unsigned app it has not seen
many times before.

If you would like to check that the file you downloaded is exactly the one that was published,
compare its checksum with the one in **SHA256SUMS.txt**, which is attached to every release:

1. Download `SHA256SUMS.txt` from the same release page.
2. In PowerShell, in your Downloads folder, run:

   ```powershell
   certutil -hashfile Devvy-Studio_x64-setup.exe SHA256
   ```

3. The long hex string it prints should match the line for `Devvy-Studio_x64-setup.exe` in
   `SHA256SUMS.txt`.

You can also do this inside Devvy itself, with the **File checksum** tool (see
[Examples](examples.md#6-check-a-download-with-a-checksum)), for example in the web app before you
install.

## macOS

You need macOS 11 or later. There are builds for Apple Silicon (M1 and later) and for Intel Macs.

The macOS app is built on a Mac rather than by the automatic release builds, so a `.dmg` may not
be attached to every release yet. Look on the
[releases page](https://github.com/dineshrvl/devvy/releases/latest). If you are comfortable with
a terminal, you can also build it yourself on your Mac:

```bash
git clone https://github.com/dineshrvl/devvy && cd devvy && deploy/build/build-mac.sh
```

That makes `out/Devvy-Studio_aarch64.dmg` (Apple Silicon) or `out/Devvy-Studio_x64.dmg` (Intel).

To install:

1. Open the `.dmg` and drag **Devvy Studio** to **Applications**.
2. Open it from Applications.
3. The app is not notarised by Apple yet, so Gatekeeper may say it "cannot be opened because
   Apple cannot check it". This is expected:
   - **macOS 15 and later:** open **System Settings → Privacy & Security**, scroll down, click
     **Open Anyway**, and confirm.
   - **macOS 14 and earlier:** right-click (or Control-click) the app, choose **Open**, then
     **Open** again.

   You only need to do this once.
4. If macOS says the app **"is damaged"**, that is a signing problem, not a broken download. Run
   this once in Terminal, then open the app again:

   ```bash
   xattr -cr /Applications/Devvy\ Studio.app
   ```

   Please also [tell us](troubleshooting.md#report-a-bug) your macOS version and Mac type, so we
   can fix it properly.

## Linux (Debian, Ubuntu and derivatives)

1. Download **Devvy-Studio_amd64.deb** from the
   [latest release](https://github.com/dineshrvl/devvy/releases/latest).
2. Install it:

   ```bash
   sudo apt install ./Devvy-Studio_amd64.deb
   ```

3. Open **Devvy Studio** from your applications menu.

To check the download first: `sha256sum Devvy-Studio_amd64.deb`, and compare with the line in
`SHA256SUMS.txt` from the same release.

If you want scheduled workflows to keep running with the window closed, the system tray needs
`libayatana-appindicator3-1` (`sudo apt install libayatana-appindicator3-1`).

## The first time you open the desktop app

- The window opens with the tool list on the left.
- The status bar at the bottom left reads **Backend checking**, then **Backend connected**
  within about ten seconds. That is the Devvy engine starting by itself. You never start a server.
- Browser tools work straight away, even with no internet.

### Extra programs for some heavy tools

The engine does the heavy work on your computer, but a few tools also use well-known open-source
programs that are not bundled yet. If one is missing, the tool tells you what to install. You
only need the ones for the tools you use:

| Program | Used by | Windows | macOS | Linux |
|---|---|---|---|---|
| FFmpeg | Video and audio tools on the engine | `winget install Gyan.FFmpeg` | `brew install ffmpeg` | `sudo apt install ffmpeg` |
| Tesseract | OCR (reading text from scans) | `winget install UB-Mannheim.TesseractOCR` | `brew install tesseract` | `sudo apt install tesseract-ocr` |
| LibreOffice | Word, Excel and PowerPoint to PDF | `winget install TheDocumentFoundation.LibreOffice` | `brew install --cask libreoffice` | `sudo apt install libreoffice` |
| Node.js 20+ | Scheduled workflows (not needed to run a workflow by hand) | [nodejs.org](https://nodejs.org) | [nodejs.org](https://nodejs.org) | [nodejs.org](https://nodejs.org) |

Many video tools can also run inside the app without FFmpeg, using your system's own video
encoders. See [Troubleshooting](troubleshooting.md#nothing-happens-when-i-convert-a-video).

## Updates

The desktop app checks for a new version when it starts and then once a day. When one is out, it
is downloaded in the background into your Downloads folder and checked against the checksum
published with the release (a download that does not match is deleted and nothing is installed).
The status bar shows the download, and then **Restart to update** with the version number. Click
it to see what's new, then **Restart to update** to install it. The app never restarts by itself,
and your settings, tabs and collections are kept. If installing fails, the download is kept, so
trying again does not fetch it a second time.

Prefer to decide before anything is downloaded? In **Settings, About**, set **New versions** to
**Ask first**: the status bar then shows **Update now**, which downloads, checks and installs in
one go (you can cancel while it downloads).

- **Windows:** the app closes, the installer updates it and opens it again. Quitting does not
  install a downloaded version: the installer shows its own window and opens the app again, so it
  only runs when you choose **Restart to update**.
- **macOS:** the app puts the new version in place of the old one and opens it again. If it cannot
  (for example when it was never moved to Applications), it opens the disk image instead: quit the
  app, drag Devvy Studio onto Applications and choose Replace. If macOS then says it cannot check
  the app, right-click it and choose Open, as for the first install. With **Automatic**, quitting
  the app also installs a version that is already downloaded and in place, without opening it again.
- **Linux:** the button reads **Install update**: the downloaded .deb opens in your software
  installer; choose Install, then restart the app. Without a software installer, run the
  `sudo apt install` command the app shows.

**Settings, About** shows your version and when updates were last checked; **Check for updates**
checks now. To skip the notice for one version, click the small **x** beside it.

Each build has its own version number (2.0.24, 2.0.25, ...), and the same number is on the
release page (tag v2.0.24). Versions from before this all said 2.0.0: they show **Update to** and
open the release page, where you download and run the installer once; from then on updates install
in the app.

The web app is always the latest version.

## VS Code extension

The extension works in VS Code, Cursor, Windsurf, VSCodium and other editors built on VS Code.

**Install from the .vsix file:**

1. Download **devvy.vsix** from the
   [latest release](https://github.com/dineshrvl/devvy/releases/latest/download/devvy.vsix).
2. In your editor, open the Extensions view, click the **…** menu at its top, and choose
   **Install from VSIX…**. Pick the file you downloaded.

   Or from a terminal: `code --install-extension devvy.vsix`

If you find Devvy Studio listed in the VS Code Marketplace or on Open VSX (where Cursor,
Windsurf and VSCodium install from), you can install it from there instead and get updates
automatically.

**The engine for heavy tools.** Most tools run in the editor straight away. The first time you
use one that needs the engine (video, OCR, Office to PDF and similar), the extension asks:
"Devvy needs its engine for this tool (about 100 MB, runs only on this computer). Set it up?"
Choose **Set up**. It downloads once, is checked against its published checksum, and from then on
starts and stops with your editor. You can also run **Devvy: Set up the engine** from the Command
Palette at any time. If the desktop app is already running, the extension uses its engine
instead of downloading its own.

More in [Using Devvy in VS Code](vscode.md).

## Uninstall

- **Windows:** **Settings → Apps → Devvy Studio → Uninstall**.
- **macOS:** drag **Devvy Studio** from Applications to the Bin.
- **Linux:** `sudo apt remove devvy-studio`. (If the name differs on your system,
  `apt list --installed | grep -i devvy` shows it.)
- **VS Code:** in the Extensions view, find Devvy Studio and choose **Uninstall**.

Uninstalling leaves your data folder in place, so a reinstall picks up where you left off. Delete
the folder yourself if you want a clean slate.

## Where your data lives

The desktop app and the engine keep their files in one data folder:

| System | Data folder |
|---|---|
| Windows | `%APPDATA%\Devvy Studio` |
| macOS | `~/Library/Application Support/Devvy Studio` |
| Linux | `~/.local/share/devvy-studio` (or `$XDG_DATA_HOME/devvy-studio`) |

In it you will find, among other things:

- `logs/engine.log`: the engine's log, useful for bug reports;
- `engine.json`: the address of the running engine and its private key (do not share this file);
- your licence activation, if you have one;
- `devvy.db`: your saved data (see below), and workflow schedules with their run history;
- OCR languages you have downloaded.

### Where your data is saved

In the desktop app and VS Code, your data is saved in `devvy.db` in that folder, like Postman or
Insomnia keep theirs: API collections, environments and history, workflows with their versions and
runs, tabs, favourites, recent tools, variables, your own tools and each tool's last state. The
window keeps a fast copy and every change is written to the database straight away.

- The desktop app and VS Code on the same computer share it, so you see the same collections and
  workflows in both.
- Clearing the app's storage, reinstalling or uninstalling does not remove it: the folder is kept.
  To start over, close Devvy and delete `devvy.db`. To back it up, copy the file.
- If the engine is not running when the app starts, the app works from its own copy and catches
  up with the database once the engine is back.

Passwords, tokens and API keys you type into a request in the API client are not written to the
database or to the app's storage: they stay in memory until you close the app. To keep a credential,
save it as a secret variable in an environment and write `{{token}}` in the field. In the desktop app
and the VS Code extension, the values of secret variables are kept by the engine in an encrypted
file. On macOS its key is a file in your user folder and Devvy never asks for your Mac password; on
Windows and Linux the key is one item in Credential Manager or the Secret Service / KWallet, which do
not ask (see [Troubleshooting](troubleshooting.md#macos-keeps-asking-for-my-password-for-devvy-engine),
also for secrets an older version kept in the macOS keychain); the database and the app's storage
keep only the variable's name. While the engine is not running, the
VS Code extension keeps them in VS Code's own secret storage (also the system keychain) and moves them
to the engine's store once it starts. Values that an older version saved in plain text are moved
to that store the first time the new version starts, and the database file is compacted so no copy
is left in it. If no keychain can be used on the computer (some Linux setups without a Secret
Service), the app says so on the Variables page and keeps secret values saved with your environments,
as before, so keep the data folder private. "Remember secrets on this device" in Connections uses
the keychain the same way.

On the web app, secret values are kept in your browser's storage for the site; the Variables page
says so, and can keep them in memory only instead (they are then gone when you reload).

The web app (app.thedevvy.com) keeps your data in your browser's storage for that site, on your
device only. Nothing is kept on our servers. Use Export in the API client and in Workflows to keep
a copy as a file.
