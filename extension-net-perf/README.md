# Devvy Net Perf: speed test & HTTP timing

An internet speed test and curl-style HTTP timing, inside VS Code. Small, no telemetry, nothing to sign up for.

## Speed test

**Net Perf: Run Speed Test** (or click the status bar item) measures, from this computer:

- **Download and upload** speed, with several parallel streams that start one after another. The first part of each transfer (at least 1 s) is discarded as warm-up, and the speed is the 90th percentile of one-second windows, the way common speed tests report it.
- **Latency at idle** and **jitter** (the mean difference between consecutive small requests).
- **Latency under load** while downloading and while uploading, with a **bufferbloat grade** (A+ to F, by how much latency rises).
- **Failed requests**: small requests that failed or timed out, a rough sign of loss (not a packet-loss measurement).

A live gauge and a graph of speed over time, a result card to copy as text or save as a PNG, and a history kept in VS Code on this computer, with CSV export. The status bar shows the last result.

**Test server.** By default, Cloudflare's public speed test endpoints (`speed.cloudflare.com/__down` and `/__up`). Data goes directly between this computer and that server; it uses your VS Code proxy settings like any extension. A test moves a lot of data (hundreds of MB on a fast line).

To test against your own machine (a LAN, a VPN, a server in another region), set **Net Perf › Speed: Server** to *custom* and give a download URL that sends N bytes for a GET (`{bytes}` is replaced by the size) and an upload URL that accepts a POST. A server in a few lines of Node.js with no packages is in the Devvy app (Speed Test, "Run your own test server"), and in `studio/src/tools/network/_speed.ts` (`SELF_HOST_NODE`) in the repository.

## HTTP timing

**Net Perf: Time a URL…** and **Net Perf: Time the URL under the Cursor** (also in the editor's context menu) time a URL many times, a new connection each run, and show:

- curl's own measurements: `time_namelookup`, `time_connect`, `time_appconnect`, `time_pretransfer`, `time_starttransfer`, `time_redirect`, `time_total`, `size_download`, `speed_download`, `http_version`, `remote_ip`, `num_connects`, `num_redirects` and more;
- per phase (DNS lookup, TCP connect, TLS handshake, request, waiting for the first byte, content transfer): min, average, median, 95th percentile, max, standard deviation and **jitter** (mean absolute difference between consecutive runs);
- a **waterfall** of the median run, and every run in a table (CSV export).

Put several URLs on separate lines to compare them; they take turns, so each sees the same conditions.

**What does the timing.** With **Net Perf › Http Timing: Engine** on *auto*, the system `curl` is used when it is installed (exact curl numbers; started without a shell, with `-q` so a `.curlrc` cannot change the measurement, http and https only), otherwise Node's own HTTP client, timed phase by phase (HTTP/1.1). curl follows your `http_proxy`/`https_proxy` environment as it does in a terminal.

## Commands

| Command | |
|---|---|
| Net Perf: Run Speed Test | Open the panel and start a test |
| Net Perf: Time a URL… | Ask for a URL and time it |
| Net Perf: Time the URL under the Cursor | Time the http(s) URL at the cursor or in the selection |
| Net Perf: Open | Open the panel |

## Settings

| Setting | Default | |
|---|---|---|
| `netPerf.speed.server` | `cloudflare` | `cloudflare` or `custom` |
| `netPerf.speed.downloadUrl`, `netPerf.speed.uploadUrl` | | Your own server (custom) |
| `netPerf.speed.streams` | 6 | Parallel streams |
| `netPerf.speed.durationSeconds` | 10 | Length of the download part and of the upload part |
| `netPerf.speed.upload` | true | Test upload too |
| `netPerf.httpTiming.repeats` | 10 | Runs per URL |
| `netPerf.httpTiming.engine` | `auto` | `auto`, `curl` or `node` |
| `netPerf.httpTiming.followRedirects` | true | Follow up to 10 redirects |
| `netPerf.httpTiming.timeoutSeconds` | 30 | Time limit per run |
| `netPerf.statusBar.enabled` | true | Show the last result in the status bar |

## Privacy

No telemetry and no accounts. The extension talks only to the test server you choose and the URLs you time. Results stay in VS Code's storage on this computer until you clear them.

## Part of Devvy

The same speed test and HTTP timing (with a "build the curl command" helper and a reader for pasted curl output) are in [Devvy Studio](https://thedevvy.com), with 800+ other developer tools, in the browser, the desktop app and the Devvy VS Code extension. Source: [github.com/dineshrvl/devvy](https://github.com/dineshrvl/devvy) (`extension-net-perf/`). Licence: GNU AGPL v3.
