# Devvy on phones (mobile edition)

The mobile edition is the same Devvy Studio code, shown through a phone shell and with the tools that
make no sense on a phone turned off. It ships three ways from one build:

| Package | What it is | Built with |
|---|---|---|
| **PWA** (installable web app) | Add to Home screen from the browser; works offline; other apps can share files into it | `npm run build:mobile` → `studio/dist-mobile/` |
| **Android app** | Tauri 2 Android (WebView) | `npx tauri android build` |
| **iOS app** | Tauri 2 iOS (WKWebView) | `npx tauri ios build` (on a Mac) |

In the installable edition, everything runs on the device. There is no engine on a phone and no
server: files are never uploaded.
The public website at [app.thedevvy.com](https://app.thedevvy.com) also uses this phone layout
automatically in a small browser or on a touch device in landscape. Unlike the installable edition,
the website keeps the full catalogue and its usual server/desktop gates; each tool says where its input
goes. Use **More → Use the full app** to keep the desktop layout on a phone, and the phone icon in
that layout's top bar to return to automatic selection. Variables and collections remain available
from Settings and More respectively.

## Trying it

- **In a browser:** open [app.thedevvy.com](https://app.thedevvy.com) on a phone, or use your browser's
  device toolbar. `?surface=mobile` explicitly previews the curated mobile edition even on a wide
  screen; `?surface=desktop` keeps the full layout, and `?surface=auto` clears either choice.
  The choice is remembered in that browser.
- **The real mobile build:** `cd studio && npm run build:mobile && npx vite preview --outDir dist-mobile`,
  then open it on a phone on the same network (`--host`) or in a phone-sized window.
- **Dev server:** `VITE_SURFACE=mobile npm run dev` (no service worker in dev).

## How it works

| Piece | File |
|---|---|
| Which surface this is (phone viewport, `VITE_SURFACE=mobile`, or an explicit `?surface=` choice) | `studio/src/platform/surface.ts` |
| **On/off for every tool, with a reason** (the one file to review) | `studio/src/core/mobile.ts` |
| The test that every tool has a decision | `studio/src/core/mobile.test.ts` |
| Filtering the catalogue, search and navigation by surface | `setSurfaceFilter` in `studio/src/core/registry.ts` |
| Phone shell: Home, Search, Saved, Files, More tabs | `studio/src/mobile/MobileApp.tsx` |
| Share / Save sheet that every download goes to | `studio/src/mobile/exportSheet.tsx` |
| Files kept on the phone (IndexedDB), "Open with" another tool | `studio/src/mobile/files.ts`, `openWith.ts` |
| PWA: install prompt, offline, share target | `studio/src/mobile/pwa.ts`, `studio/scripts/pwa.mjs` |
| The plan line (always free) | `studio/src/mobile/plan.ts` |

The phone shell is loaded lazily (`import('./mobile/boot')`), so the desktop and wide web app's start-up
code does not grow. Tools are not forked: the shared workbench (`workbench/Workbench.tsx`,
`ToolFrame.tsx`, `FileDrop.tsx`, `OutputView.tsx`) has a phone layout: one scrolling column, a plain
text box instead of the code editor, options in a bottom sheet, a big Run button, Choose file and
Camera buttons (`<input capture>`), and safe-area insets for notches and home bars. The phone layout
also opens direct tool and shared-result links; shared inputs are held until the person presses Run.

Downloads: on a phone every file a tool makes opens the export sheet: **Share** (the Web Share API with
files, so WhatsApp, Gmail, Drive…), **Save** (a download in the browser; the native save picker in the
Tauri app), or **Do more** (open it in another tool). A copy is kept in **Files** (up to 200 files or
300 MB, oldest dropped first), which never leaves the phone.

## What is on, what is off, and why

The rule (from the owner): **on by default**. A tool is off only if it is infrastructure or DevOps that
makes no sense on a phone, or if it needs the local engine, which phones do not have.

Count when this was written (December 2026, after the tool quality pass): **186 tools, 158 on, 28 off.**
Search entries (tools, modes and aliases): 1,081 on the desktop, 993 on the phone; the difference is the off tools plus single modes that need
the engine (PDF passwords and certificate signing, a few video and audio modes that need ffmpeg on
the engine, removing an Excel open-password).

**Primary focus** (Home's first groups): PDF (read, sign, fill, merge, split, compress, scan to PDF,
convert), the offline office (Word, Excel, PowerPoint viewing and editing, sheet editing), then images,
media, the résumé builder, the business kit, the creator kit, everyday utilities and handy developer
tools (JSON/YAML, Base64/URL, JWT, hashes, UUIDs, regex, diff, colours, timestamps, cheatsheets).

**SSH (December 2026):** the SSH helpers that run on the device are on (command builder and
explainer, ssh_config and sshd_config checks, key inspector and converter, authorized_keys and
known_hosts); the runner, file browser and connection test need the engine and are off.

**Off (33):**

| Why | Tools |
|---|---|
| Infrastructure / DevOps: needs servers, a terminal or a network the phone is not on | Kafka viewer, gRPC tester, Docker, shell and code executors, cron manager, Filebeat and vector viewers, S3 visualiser, connections, network simulators, diagnostics, packet tools, PCAP viewer, RF link and link calculators, network test results, mock API server, UI recorder |
| Workflows and schedulers; building your own tools | Workflows, Tool builder |
| Needs the local engine | Database studio, OCR tools and languages, auto captions, auto clips, cloud files, Google Sheets, SSH multi-host runner, SSH file browser, SSH connection test |
| A phone cannot hand a folder to an app | Batch file tools, Folder analysis |

The exact list, each with its reason, is `studio/src/core/mobile.ts`. A new tool must be added there:
`core/mobile.test.ts` fails until it is. Your own tools and tool packs are off on the phone (they may
need the engine or a network).

## Mobile-first additions

All in the browser, offline, on every surface (desktop too):

- **Résumé and CV builder** (`tools/office/resume-builder.ts`): four templates, A4 or US Letter, PDF
  export, plus a cover letter drafted from the résumé. Aliases: CV maker, cover letter.
- **Document scanner** (`tools/pdf/doc-scanner.ts`): camera or photos, automatic edge detection,
  corner adjustment, perspective correction, colour / grey / black-and-white clean-up, one PDF.
- **Card maker** (`tools/business/card-maker.ts`): visiting cards (with a QR vCard) and menu cards /
  price lists, as images or print sheets.
- **Creator kit**: quote card / poster, WhatsApp status and reel cover entries on Social Images, and a
  hashtag helper on Social Text.
- **Business kit**: invoices, quotes, receipts, GST/VAT, UPI and Wi-Fi QR, visiting and menu cards are
  grouped on Home.

Known gaps on the phone: OCR (needs the engine), PDF passwords and certificate signing (engine), the
automatic background-removal model (the on-device colour method is on).

## Building

### PWA

```sh
cd studio
npm run build:mobile          # VITE_SURFACE=mobile vite build --base ./ --outDir dist-mobile, then the load budget
```

`dist-mobile/` is a static site: host it on any HTTPS static host. The build adds
`manifest.webmanifest`, `icons/`, `sw.js` (service worker) and `offline-manifest.json`
(`scripts/pwa.mjs`). The service worker keeps the start-up files at install and every file the app
fetches after that; **More → Keep every tool for offline use** fetches all of them at once. Shared files
(Android "Share → Devvy" when installed) arrive in **Files**.

The load budget (`scripts/perf/budget.mjs`) runs on the mobile build too. The phone shell is a lazy
chunk, so the public budget applies unchanged.

### Android (Tauri 2)

Needs Android Studio (SDK, NDK, a JDK 17) and Rust targets:

```sh
rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
export ANDROID_HOME=$HOME/Android/Sdk NDK_HOME=$ANDROID_HOME/ndk/<version> JAVA_HOME=<jdk 17>
cd studio
npx tauri android init        # once: writes src-tauri/gen/android
npx tauri icon pwa/icon-512.png   # once: Android and iOS launcher icons from the app icon
npx tauri android dev         # on a device or emulator
npx tauri android build --apk # or --aab for Play
```

`src-tauri/tauri.android.conf.json` is merged over `tauri.conf.json`: the app is **Devvy**
(`com.devvy.mobile`), built from `dist-mobile` by `npm run build:mobile`, without the engine. Rust code
for the engine, tray and updater is desktop-only (`#[cfg(desktop)]` in `src-tauri/src/lib.rs`);
`capabilities/mobile.json` allows only the open/save pickers and the files picked there.

**Signing (Android):** create an upload key once
(`keytool -genkey -v -keystore devvy-upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload`),
keep it out of the repository, and point `src-tauri/gen/android/keystore.properties` at it
(`storeFile`, `storePassword`, `keyAlias`, `keyPassword`), with the `signingConfigs` block from the
Tauri Android signing guide in `gen/android/app/build.gradle.kts`. Use Play App Signing; upload the
`.aab`.

### iOS (Tauri 2, on a Mac)

Needs Xcode, CocoaPods and `rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios`.

```sh
cd studio
npx tauri ios init            # once: writes src-tauri/gen/apple
npx tauri ios dev
npx tauri ios build --export-method app-store-connect
```

**Signing (iOS):** set your Apple Developer team (`bundle.iOS.developmentTeam` in
`tauri.ios.conf.json`, or `APPLE_DEVELOPMENT_TEAM`), create the `com.devvy.mobile` App ID, and let
Xcode manage signing, or provide a distribution certificate and provisioning profile in CI
(`IOS_CERTIFICATE`, `IOS_CERTIFICATE_PASSWORD`, `IOS_MOBILE_PROVISION`). Upload with Transporter or
`xcrun altool`.

Not done yet in this repository: the Android and iOS projects (`gen/`) have not been generated or
built here; run the `init` commands above on a machine with the SDKs.

## Store listing (draft)

- **Name:** Devvy: PDF, Office & Scanner
- **Short description (80):** Scan, sign and merge PDFs, edit Office files, make CVs and invoices. Offline.
- **Full description:**
  Devvy puts 150+ everyday tools on your phone, and none of them upload your files.
  - PDF: read, sign, fill forms, merge, split, compress, add page numbers, photos to PDF, PDF to images.
  - Scan documents with the camera: edges found and straightened automatically, one clean PDF.
  - Office, offline: open and edit Word, Excel and PowerPoint files; convert them to PDF.
  - Résumé and CV builder with cover letters; invoices, quotations and receipts; visiting and menu cards.
  - For creators: post, story, thumbnail and quote images, captions and hashtags, video trimming and compression.
  - Everyday: QR codes (UPI, Wi-Fi), bill splitting, discounts, units, currency, EMIs, GPA, timers.
  - Handy developer tools: JSON, Base64, JWT, hashes, UUIDs, regex, diff, timestamps.
  Works offline. No account. No ads. Your files stay on your phone.
- **Category:** Productivity. **Content rating:** Everyone.
- **Screenshots:** Home, Scan document, Merge PDFs, Résumé builder, Invoice, Excel viewer (phone and tablet sizes).

## Privacy statement (draft)

Devvy does not collect, upload or share your files or your data. Every tool runs on your device; files
you open, scan or make stay in the app's storage on your device until you delete them (the Files tab) or
share them yourself. The app has no account and no advertising. It needs the camera only when you use
a camera feature (document scanner, passport photo, QR reader), and it uses it only on the device.
Network use: downloading the app's own files (and, if you choose "Keep every tool for offline use", all of
them) from the site you installed it from. *Data safety (Play) / App Privacy (App Store): no data
collected.*

## Always free

Every tool on the phone is free, and nothing on the phone is locked or sold; `studio/src/mobile/plan.ts`
holds the one line the More tab shows. The More tab and an empty search both offer **Request a tool**
(the same dialog as the desktop app): need a tool we don't have? Ask, and we build it free.
