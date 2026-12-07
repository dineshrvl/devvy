# Testing the desktop app: install journey (Windows and macOS)

What a new user does, step by step, and what should happen. Note anything that surprises you, with
a screenshot. Logs for every step: the engine log (below) and the app's own log.

| | Windows | macOS |
|---|---|---|
| Data and engine log | `%APPDATA%\Devvy Studio\logs\engine.log` | `~/Library/Application Support/Devvy Studio/logs/engine.log` |
| Engine file | `%APPDATA%\Devvy Studio\engine.json` | `~/Library/Application Support/Devvy Studio/engine.json` |

Set `DEVVY_ENGINE_TRACE=1` before starting the app to also log every request the engine accepts.

## 1. Get it

- **Windows:** download `Devvy-Studio_x64-setup.exe` from thedevvy.com → Download, or from the
  newest GitHub release.
- **macOS:** builds are not made in CI yet. On your Mac, run:

  ```bash
  git clone https://github.com/dineshrvl/devvy && cd devvy && deploy/build/build-mac.sh
  ```

  That makes `out/Devvy-Studio_aarch64.dmg` (Apple Silicon) or `_x64.dmg` (Intel).
  - **To test like a user who downloaded it:** mark it as downloaded first:

    ```bash
    xattr -w com.apple.quarantine "0081;$(printf %x $(date +%s));Safari;" out/Devvy-Studio_*.dmg
    ```

    Or upload it anywhere and download it in Safari.

## 2. Install

**Windows**
1. Double-click the installer.
2. SmartScreen says "Windows protected your PC" because the app is not signed yet. Click
   **More info**, then **Run anyway**.
3. The installer needs no admin rights: it installs for you only, under
   `%LOCALAPPDATA%\Programs\Devvy Studio`. Click Next and Install.
4. If WebView2 is missing (rare on Windows 10/11), the installer fetches it silently. This needs
   the internet.
5. Expected:
   - a Start menu entry "Devvy Studio";
   - the app opens at the end if you tick the box.

**macOS**
1. Open the .dmg and drag Devvy Studio to Applications.
2. Open it from Applications.
3. Gatekeeper says it "cannot be opened because Apple cannot check it" (it is not notarised yet).
   - On macOS 15+: open **System Settings → Privacy & Security**, scroll down, click
     **Open Anyway**, and confirm.
   - On macOS 14 and earlier: right-click the app, choose **Open**, then **Open**.
4. If it says the app **is damaged**: that is a signing problem. Tell me, and note your macOS
   version and Mac type. As a workaround, run `xattr -cr /Applications/Devvy\ Studio.app`.

## 3. First run

Check each of these:

- [ ] The window opens within a few seconds, with the tool explorer on the left.
- [ ] The status bar, bottom left, reads "Backend checking", then **"Backend connected"** within
      about 10 seconds. That is the engine starting by itself.
- [ ] No console or terminal window appears (Windows).
- [ ] `engine.json` exists in the data folder above, with `"owner": "desktop"`.
- [ ] Task Manager or Activity Monitor shows **devvy-engine** running.
- [ ] **A browser tool works offline:** turn the Wi-Fi off, then open JSON Formatter, Base64 or
      Merge PDFs.
- [ ] **A desktop-only tool:** open Docker or Shell. It runs if Docker is installed; otherwise it
      says Docker is not reachable. It must never show a Pro lock.
- [ ] **A heavy tool without a licence:** open OCR or Compress PDF. It runs, free, with no Pro lock.
      If a program it needs is missing (Tesseract for OCR), it says what to install.
- [ ] Settings → Backend shows the engine's address.

## 4. Life cycle

- [ ] **Quit the app:** within a few seconds devvy-engine is gone and `engine.json` is removed.
- [ ] **Open the app again:** it connects again.
- [ ] **Kill devvy-engine** in Task Manager or Activity Monitor while the app is open: the status
      bar goes offline briefly, then back to connected. The app restarts it, up to 3 times in 5
      minutes.
- [ ] **Kill it 4 times quickly:** the status bar offers **Restart engine**, and clicking it brings
      the engine back.
- [ ] **Two copies:** open the app twice. The second copy uses the same engine; there is still
      only one devvy-engine running.

## 5. With VS Code installed too

- [ ] With the desktop app open, run **Devvy: Show engine status** in VS Code. It shows the
      engine as **shared**, the desktop app's one.
- [ ] **Close the desktop app:** VS Code starts its own engine the next time a tool needs it.
- [ ] **Without the desktop app:** "Devvy: Set up the engine" downloads it once (about 100 MB),
      checks it and starts it.

## 6. Update and uninstall

- [ ] **Windows:** Settings → Apps → Devvy Studio → Uninstall removes the app. Your data in
      `%APPDATA%\Devvy Studio` stays, so a reinstall keeps your settings.
- [ ] **macOS:** drag the app to the Bin. The data folder stays.
- [ ] **Install a newer build over an older one:** settings and collections are kept.

## Known for this test build

- **Not signed:** SmartScreen on Windows, Gatekeeper on macOS. Signing is the next step: a Windows
  code-signing certificate, and an Apple Developer ID at $99/year.
- **Heavy tools need external programs:** ffmpeg (video and audio), Tesseract (OCR) and LibreOffice
  (Office to PDF) are not bundled yet. Without them those tools say what is missing.
- **Background removal:** its AI model is not in the engine yet.
