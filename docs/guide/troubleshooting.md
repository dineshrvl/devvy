# Troubleshooting

[Back to the guide](README.md)

Something got in your way. Find the symptom below; most have a quick fix. If yours is not here, or
the fix does not work, please [tell us](#report-a-bug). A report from you is how these get fixed
for everyone.

- [The installer is blocked](#the-installer-is-blocked)
- [The status bar says "Backend offline"](#the-status-bar-says-backend-offline)
- [A heavy tool says the engine is missing](#a-heavy-tool-says-the-engine-is-missing)
- [macOS keeps asking for my password for "devvy-engine"](#macos-keeps-asking-for-my-password-for-devvy-engine)
- [A tool says a program "is not installed on this computer"](#a-tool-says-a-program-is-not-installed-on-this-computer)
- [Nothing happens when I convert a video](#nothing-happens-when-i-convert-a-video)
- [The app is slow with big files](#the-app-is-slow-with-big-files)
- [I lost my tabs](#i-lost-my-tabs)
- [My licence key is not accepted](#my-licence-key-is-not-accepted)
- [An API request fails in the web app but works elsewhere](#an-api-request-fails-in-the-web-app-but-works-elsewhere)
- [A workflow step says it has no API key](#a-workflow-step-says-it-has-no-api-key)
- [Report a bug](#report-a-bug)

## The installer is blocked

**On Windows: "Windows protected your PC".** If this happens, it's not you, and the file is not
broken. Devvy's installer is not code-signed yet, and Windows SmartScreen warns about unsigned apps
it has not seen often. Click **More info**, then **Run anyway**.

If you want to be sure the file is genuine, compare its SHA-256 checksum with `SHA256SUMS.txt` on
the [release page](https://github.com/dineshrvl/devvy/releases/latest). The
[Install page](install.md#why-does-windows-say-windows-protected-your-pc) shows how.

**On a work computer**, your IT department may block unsigned software entirely. In that case the
[web app](https://app.thedevvy.com) needs no install, and the
[VS Code extension](install.md#vs-code-extension) may be allowed where apps are not.

**On a Mac: "cannot be opened because Apple cannot check it".** The app is not notarised yet. On
macOS 15 and later, go to **System Settings → Privacy & Security**, scroll down and click
**Open Anyway**. On macOS 14 and earlier, right-click the app, choose **Open**, then **Open**. If
macOS says the app **is damaged**, see [Install](install.md#macos).

## The status bar says "Backend offline"

The backend is the Devvy engine, a helper program that runs on your own computer for the heavy
tools. Most tools do not need it, so you can keep working.

- **In the web app**, this is normal: the engine comes with the desktop app and the VS Code
  extension.
- **In the desktop app**, it usually reconnects within a few seconds by itself; the app restarts
  the engine if it stops. If it stays offline, click **Restart engine** in the status bar (also in
  **Settings → Backend**).
- If the engine still does not start, its log explains why. It is at `logs/engine.log` in the
  [data folder](install.md#where-your-data-lives). Please include it in a bug report.

## A heavy tool says the engine is missing

**In the desktop app**, a message such as "The Devvy engine is not installed with this app"
means the engine that ships inside the app was not found. Reinstall the app over the top; your
settings are kept.

**In VS Code**, the engine is downloaded the first time you need it. If you clicked **Not now**,
or the download was interrupted, run **Devvy: Set up the engine** from the Command Palette. It
needs the internet once (about 100 MB). If you are behind a company proxy that blocks the download,
install the desktop app instead: the extension uses its engine when it is running.

If you set `devvy.backendUrl` yourself and that backend is not running, the extension says so.
Start it, or clear the setting so the extension manages its own engine.

**In the web app**, heavy tools say they run free in the desktop app or VS Code. That is expected:
a web page cannot run them.

## macOS keeps asking for my password for "devvy-engine"

From this version, Devvy never asks for your Mac password on its own: not when it starts, not when
you open a screen, and not after an update.

Your secret variables, database passwords and cloud sign-ins are encrypted on your computer. On a
Mac, the key of that encryption is a file in your user folder
(`~/Library/Application Support/Devvy Studio/keys/vault.key`, readable only by you), not the
keychain. Older versions kept the key in the keychain, and macOS asked again after every update
because Devvy's builds are not yet signed with an Apple developer certificate ("devvy-engine wants to
use your confidential information stored in … in your keychain").

**Secrets saved by an older version** are still in the keychain. Devvy does not read them by itself.
Variables, Connections and Database Studio's connection dialog say so, with two buttons:

- **Unlock:** Devvy reads them from the keychain once (macOS asks for your Mac password; for
  secrets from much older versions it may ask once per secret), encrypts them again with the key
  file, and never asks the keychain again. One Unlock covers variables, database passwords and
  cloud sign-ins together. If you cancel the prompt, nothing changes and you can press Unlock again.
- **Start fresh:** Devvy leaves them and you enter them again where needed. The old encrypted files
  are kept, renamed with `.old`, and nothing is deleted from the keychain.

Until you choose, everything else works: new secrets are saved as usual, and a secret you change or
delete meanwhile is not overwritten by the old one when you unlock.

**Prefer the keychain?** Start Devvy with the environment variable `DEVVY_SECRETS_BACKEND=keychain`.
The key is then kept in your login keychain through Apple's own `security` tool, so macOS asks at
most once (choose **Always Allow**), not after each update. Secrets saved with the key file move into
the keychain vault the first time they are used. On Windows and Linux the keychain is always used;
it does not ask there.

**Prompts stuck on screen** after pressing Unlock: quit the engine and let the app start it again.
Quit Devvy from its tray or menu-bar icon (or the app menu), or open Activity Monitor, find
**devvy-engine**, and click Quit (the ✕ button). Then open Devvy again.

## A tool says a program "is not installed on this computer"

Some heavy tools use well-known open-source programs that are not bundled yet: FFmpeg for video and
audio, Tesseract for OCR, and LibreOffice for Office to PDF. The message tells you the exact command
to install the one you need, for example on Windows `winget install Gyan.FFmpeg`, on a Mac
`brew install ffmpeg`, on Linux `sudo apt install ffmpeg`. The full table is on the
[Install page](install.md#extra-programs-for-some-heavy-tools).

After installing, try the tool again. If it still says the program is missing, quit and reopen the
app so it picks up the new program.

## Nothing happens when I convert a video

Video tools do not start on their own: add the file, then press **Run**. A progress notice should
appear. If it does not, or it stops:

1. **Check the Engine option.** On **Automatic**, Devvy uses your device's own video encoders when it
   can and the file is under 1 GB, and FFmpeg through the engine otherwise.
2. **On-device encoding reads only MP4, MOV, MKV, WebM and MPEG-TS**, and only the codecs your
   system supports. For other files (AVI, WMV, FLV and so on) set **Engine** to
   **Backend (ffmpeg)**. That needs the desktop app or VS Code, with FFmpeg installed.
3. **Big files take a while.** A long 4K video can take many minutes, especially with H.265 or AV1,
   or with **Encoder effort** on a slow setting. Try **Very fast**, or H.264.
4. **If you see an error**, the output pane explains it. "Backend not connected" means the tool
   needs the engine; see [Backend offline](#the-status-bar-says-backend-offline).

The result's **Details** tab always says which engine did the work and why. Please include it if
you report a problem.

## The app is slow with big files

Everything runs on your own computer, so very large inputs use its memory and processor. Some
things that help:

- **Use a file input instead of pasting.** Tools that take files (checksums, PDFs, images, video)
  read them in pieces. Pasting tens of megabytes of text into an editor pane is much slower.
- **Close tabs you are not using.** Each open tab keeps its input in memory.
- **Let the engine do the heavy lifting.** In the desktop app, PDF compression and video tools can
  use the engine, which is faster than the in-app path for big files.
- **Compare in parts.** Diffs of very large texts run in the background and stop after 30 seconds
  if the two sides have little in common.
- **Very long inputs are not saved with the tab.** Inputs over 200,000 characters are kept only
  while the app is open, so they do not slow down every start.

If one particular tool freezes on a file that is not huge, that is a bug: please report it, with the
file's size and type (not the file itself if it is private).

## I lost my tabs

Your tabs are saved on this device as you work. If they are gone:

- **Files are not saved with tabs.** Text you typed comes back; files you added must be added again
  after the app restarts.
- **Very long inputs** (over 200,000 characters) are not saved.
- **Settings → Reset workspace** closes all tabs and clears recent tools (favourites, variables
  and your own tools are kept). If someone pressed it, the tabs cannot be brought back.
- **In the web app**, tabs live in your browser's storage for app.thedevvy.com. Clearing your
  browsing data, using a private window, or using another browser or computer gives you a fresh
  start. The web app, the desktop app and VS Code each keep their own tabs.

For work you want to keep for sure, save it to a [collection](first-steps.md#collections), export
your own tools and workflows (**Export all**, **Export as a file**), or download the result.

## My licence key is not accepted

Keys look like `DVY-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX`. The box fills in the dashes as you type, so
paste the key exactly as it is in your email. Then read the message under the box:

| Message | What to do |
|---|---|
| "The Devvy backend is not running, so the licence cannot be checked or activated." | Activate in the desktop app or VS Code, where the engine runs. Wait for **Backend connected**, then try again. |
| "That key is not valid…" or "That key was not found. Check it for typos." | Copy the key again from your email. Look for a mix-up between 0 and O, or 1 and I. |
| "The licence server could not be reached…" | Activation needs the internet once. Check your connection or proxy, then try again. After that, it works offline. |
| "This licence is already active on 3 of 3 devices (…)" | Open **Settings** on one of the computers listed and choose **Release this device**, then try again. Lost that computer? Email us. |
| "This subscription ended on …" | Your monthly subscription has lapsed. Everything else stays free; renew it, or talk to us about Enterprise, to keep the AI features. |
| "Too many attempts. Wait a few minutes and try again." | Exactly that. |

Still stuck? Email [admin@thedevvy.com](mailto:admin@thedevvy.com) from the address you bought
with. Do not send your full key in a public GitHub issue.

## An API request fails in the web app but works elsewhere

Browsers only let a web page call servers that allow it (this is called CORS). Without the engine,
requests are sent straight from your browser, so some APIs refuse them. The desktop app and VS Code
send requests through the engine on your computer, without that limit. Use one of them, or test against an API that allows browser
requests.

## A workflow step says it has no API key

The message "No API key. Create a secret variable named ANTHROPIC_API_KEY in your environment, then
turn on Use secret variables for this workflow." means exactly that. Add the variable in
**Variables**, mark it secret with the key icon, make sure that environment is the active one in
the top bar, and turn on **Use secret variables** in **Workflow settings**. See
[Workflows](workflows.md#keys-and-passwords-secrets).

## Report a bug

Thank you for taking the time. The quickest way: **Report an issue**, at the bottom right of every
tool. Say what went wrong, and tick **Include error details** (the last error the tool showed, with
paths, addresses and keys taken out) or **Include a screenshot of this tool**. It opens a new GitHub
issue in your browser with the tool, the version and where Devvy runs filled in; nothing is sent
until you submit it there. A screenshot cannot travel in a link, so it is copied to your clipboard:
paste it into the issue with Ctrl+V (Cmd+V on a Mac), or use **Save image** and drag the file in.
Screenshots can show your data, so look at it before you submit.

You can also open an issue on
[GitHub](https://github.com/dineshrvl/devvy/issues), or email
[admin@thedevvy.com](mailto:admin@thedevvy.com) if you would rather not post publicly.

**Please include:**

- what you did, step by step, what you expected, and what happened instead;
- the tool's name and mode;
- the app version (bottom right of the status bar, or **Settings → About**) and whether you use the
  web app, the desktop app or VS Code;
- your operating system and version (and Mac type, for macOS install problems);
- the exact error message, or a screenshot;
- for engine problems in the desktop app, `logs/engine.log` from the
  [data folder](install.md#where-your-data-lives);
- in VS Code, the output of **Devvy: Diagnostics**;
- for video tools, the **Details** tab of the result.

**Please do not share:**

- API keys, tokens, passwords, or anything you marked as a secret variable. Check screenshots and
  logs for them, and replace them with `***`;
- your full licence key (the last few characters are enough for us to find it);
- the file `engine.json` from your data folder: it holds your engine's private key;
- private files or real customer data. A small made-up example that shows the same problem is
  much more useful, and safe.

Want a tool that is not there? Use **Request a tool** in the app's search, or
**Devvy: Request a Tool…** in VS Code. Requests go to the
[public roadmap](https://github.com/dineshrvl/devvy/discussions/categories/ideas), where people vote.
