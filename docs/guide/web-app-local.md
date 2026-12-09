# Use Devvy on this computer (from the web app)

[Back to the guide](README.md)

The web app at [app.thedevvy.com](https://app.thedevvy.com) runs browser tools inside your
browser. Some tools need more than a web page can do: native gRPC and server reflection, API
requests to `localhost` or to your company network, SSH, Docker, running shell and code, and the
heavy tools (video, OCR, Office to PDF). The desktop app and the VS Code extension run those on
your own computer, through the Devvy **engine**.

If you have the desktop app or the extension, the web app can use that engine too. You allow it
once, and from then on the web app works like the desktop app.

## Connect

1. Start the Devvy desktop app, or VS Code with the Devvy extension, on the same computer.
   (Not installed? [Download Devvy](https://thedevvy.com/download/).)
2. In the web app, choose **Use Devvy on this computer** in the status bar at the bottom (or the
   **Connect Devvy on this computer** link that tools needing your computer show). Choose
   **Connect**.
3. Your browser may ask whether this site may *access other apps and services on this device*
   (Chrome and Edge call it local network access). Choose **Allow**. The web app waits for your
   answer. In Brave, allow the site first (see [If it says Devvy is not running](#if-it-says-devvy-is-not-running)).
4. The web app shows a short code, such as `K7Q-4MD`. Devvy asks you, in a window of its own
   (or a VS Code notification when only the extension is running):
   *"app.thedevvy.com wants to use Devvy on this computer ... Code: K7Q-4MD"*.
   Check that the codes match, then choose **Allow**.
5. The page reloads. The status bar shows **This computer**: every tool, heavy ones included,
   now runs on your computer, and nothing is uploaded.

If Devvy is closed later, the status bar says **Devvy on this computer is not running**. Heavy
tools then use Devvy's public server again (as before you connected) and tools that need your
computer wait. Start Devvy and it connects again by itself.

## Disconnect

- In the web app: click **This computer** in the status bar, then **Disconnect**.
- In the desktop app or the extension's Settings page: **Connected websites**, then
  **Disconnect** next to the website. In VS Code you can also run **Devvy: Connected Websites…**.
- A connection that has not been used for 90 days ends by itself.

## Which browsers work

| Browser | Works | Notes |
|---|---|---|
| Chrome, Edge, Opera, Arc (Chromium 142 and later) | Yes | Asks once whether the site may reach apps on this device (*Local Network Access*). Choose **Allow**. Older versions send a private network preflight instead, which Devvy answers. |
| Brave | Yes, after you allow it | Brave blocks websites from reaching `127.0.0.1` and usually does not ask. Allow the site in `brave://settings/content/localhostAccess`. |
| Firefox | Yes | Firefox 151 and later ask once whether the site may access other apps and services on this device: choose **Allow**. Older versions allow it without asking. |
| Safari (macOS), any browser on iPhone or iPad | No | Safari blocks requests from an `https` page to `http://127.0.0.1`. The web app says so: use Chrome, Edge or Firefox, or Devvy in the desktop app or VS Code. |

## If it says Devvy is not running

The web app looks for Devvy on `http://127.0.0.1:47700` (then `47701`, `47702`). When nothing
answers, the usual reasons are, in order:

1. **Your browser blocked the site from reaching this computer.** Newer browsers ask before a
   website may talk to apps on your own computer; if the question was dismissed or answered
   **Block**, every request fails as if Devvy were not running. The web app says *Your browser
   blocked app.thedevvy.com from reaching apps on this computer* when the browser tells it so.
   To allow it:
   - **Chrome, Edge, Opera, Arc:** click the site icon at the left of the address bar, then
     **Site settings**, and set **Local network access** (newer versions split it into
     **Apps on this device** / **Loopback network** and **Local network**) to **Allow**. Back in
     the web app, choose **Check again**.
   - **Brave:** open `brave://settings/content/localhostAccess`, add `app.thedevvy.com` under
     **Allowed**, then choose **Check again**.
   - **Firefox:** click the permissions icon at the left of the address bar and remove the
     **Blocked** setting for accessing other apps and services on this device. Choose **Check
     again**, then **Allow** when Firefox asks.
   - **Managed computers:** your administrator may block local network access by policy.
2. **Devvy is not running.** Start the desktop app, or open VS Code with the Devvy extension and
   run any tool that needs the engine (or **Devvy: Engine status**), then choose **Check again**.
   When the extension's engine answers, the web app says *Found Devvy running in VS Code*.
3. **The discovery port is taken.** Ports `47700`-`47702` are all used by other programs. The
   engine log (VS Code: **Output**, then **Devvy engine**) says *Website pairing is off: port ... is in
   use*, and `engine.json` has `"pair_port": null`. Close the other program and restart the
   engine.
4. **An engine older than website connections.** Restart the engine (**Devvy: Restart the engine**)
   so it updates.

To check by hand, open `http://127.0.0.1:47700/api/pair/hello` in a new tab: Devvy answers
`{"devvy": true, ...}`.

## How it is kept safe

The engine can run commands and holds your accounts, so it does not trust a website just because
the website asks.

- **It still listens only on your computer** (`127.0.0.1`). Nothing on your network or the
  internet can reach it, and pages that try a different host name (DNS rebinding) are refused.
- **Only Devvy's own web app may ask.** The engine accepts pairing requests only from an
  allowlist of website origins (by default exactly `https://app.thedevvy.com`), and at most a few
  times a minute. Every other website is refused, and gets no permission from your browser to
  read anything from the engine either.
- **Nothing is granted without you.** The engine never decides on its own: the desktop app (or
  the extension) shows the website and a code, and only your **Allow** creates a connection. If
  neither app is running to ask you, the request is refused.
- **One key per browser, never your engine key.** On Allow the engine creates a random token,
  hands it once to the page that asked, and keeps only a fingerprint (SHA-256) of it in
  `paired.json` in Devvy's data folder, readable only by you. The page keeps the token in its own
  storage and sends it in a header (never a cookie) with each request.
- **The token only works for the site it was made for.** A request with the token must come from
  the same website (the browser's `Origin`); copied to another site, it is refused.
- **Same tools, same rules.** A connected website reaches the same tools as the desktop app, with
  the same Pro licence checks. It cannot manage connections (approve, list or remove them) and
  never sees the engine's own key or `engine.json`.
- **Public servers never have it.** Devvy's public server (`api.thedevvy.com`) and remote workflow
  runners do not offer pairing at all.

Good to know: allowing a website is like opening the desktop app for it. Tools that run shell
commands can read any file you can, so only allow the Devvy web app you opened yourself, and
disconnect browsers you no longer use.

## For developers and self-hosters

- **Discovery port.** Besides its own random port, the engine listens on the first free port of
  `47700`, `47701`, `47702` (on `127.0.0.1`), where the web app looks for it. `devvy-engine
  --pair-port <n>` picks one, `--pair-port 0` or `DEVVY_PAIR=0` turns pairing off. The port in
  use is in `engine.json` as `pair_port`.
- **Origins.** `DEVVY_PAIR_ORIGINS` (comma-separated exact origins, such as
  `https://staging.thedevvy.com,http://localhost:5175`) replaces the default allowlist. `*` and
  `null` are ignored. The web app's ports can be changed with `VITE_LOCAL_ENGINE_PORTS`.
- **Routes** (all on `/api/pair`): `GET hello` (says who started the engine, `desktop`, `vscode` or `manual`, to allowlisted origins only), `POST request`, `GET status/<id>` (Origin
  checked; no key); `GET me`, `DELETE me` (paired token); `GET admin/pending?owner=desktop|vscode&wait=<s>`,
  `POST admin/decide`, `GET admin/tokens`, `DELETE admin/tokens/<id>` (engine key only). The
  desktop app is asked first; the extension asks only when the desktop app has not checked in for
  40 seconds. See `backend/pairing.py` and `backend/engine_guard.py`.
