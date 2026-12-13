# Devvy Perf: load, API, gRPC, SOAP & network speed tests

Performance testing inside VS Code: load and API tests for REST, GraphQL, SOAP, gRPC and WebSocket services run with [k6](https://k6.io), a Perf Hub to keep collections, run them again and watch for regressions, reports for people and for CI, and quick network measurements (speed test, HTTP timing, DNS, TCP, TLS, WebSocket, gRPC, throughput). No telemetry, nothing to sign up for.

(Formerly *Devvy Net Perf*. The extension id, the `netPerf.*` commands and settings are unchanged.)

## Load and API tests (k6)

**Devvy Perf: New Load Test…** opens the test builder. It writes a plain k6 script you can read, edit, copy, open in an editor, save, and run anywhere with `k6 run`.

- **REST**: method, URL, query, headers, JSON / form / raw body, bearer, basic or API-key auth.
- **GraphQL**: query, variables, operation name, a "no errors" check.
- **SOAP**: load a WSDL (file or URL), pick an operation, get a SOAP 1.1 or 1.2 envelope with sample values; `SOAPAction` or the 1.2 `action` parameter set for you; checks for no SOAP fault and for an XPath value.
- **gRPC**: `.proto` files and import paths, or server reflection; pick a method, edit the JSON message (a sample is filled in), metadata, plaintext or TLS; status and message checks.
- **WebSocket**: messages sent in order, waiting for expected answers; round trips are recorded as `ws_rtt`.
- **Scenarios**: several steps, values taken from one response (JSON path, regex, XPath, header) and used in the next as `{{name}}`, groups, think time.
- **Load profiles**: smoke, average load, stress, spike, soak, breakpoint, constant request rate, per-VU iterations, shared iterations, or your own stages; thresholds (p95, error rate, checks, any metric, abort on fail) and checks (status, body, JSON path, XPath, header, response time).
- **Variables and secrets**: `{{NAME}}` in any field. Defaults are written in the script; secrets (tokens, passwords, API keys) are kept in VS Code's secret storage and handed to k6 in its environment, never written into the script.
- **Import** a test from a curl command, an OpenAPI 3 document (JSON or YAML: pick operations, `BASE_URL` and path parameters become variables, security schemes become auth), a Postman v2.1 collection, a HAR file (static files and cookies dropped, pauses become think time), or a k6 script.

**Run** a test from the builder, the side bar, the Perf Hub, **Devvy Perf: Run k6 Script** on any k6 file (also a CodeLens "Run with Devvy Perf" on files that import k6), or **Load Test this URL…** from the editor's context menu. While it runs you see virtual users, requests per second, latency (p50, p90, p95, p99, max), errors, checks and data over time, the HTTP timing phases, gRPC and WebSocket metrics, each request's numbers and status codes, and thresholds as they stand. Stop ends k6 gracefully (it still writes its summary), then for good after a grace period.

### k6

k6 is found in this order: the **Devvy Perf › k6: Path** setting, `k6` on the PATH, the copy downloaded by the extension. **Devvy Perf: Download k6** fetches k6 v2.4.0 from the k6 GitHub release page for your system (Linux x64/arm64, macOS x64/arm64, Windows x64), checks the archive against the sha256 written into the extension, and unpacks it into the extension's storage folder. It is not bundled in the extension. k6 is run without a shell, with an argument list, with its usage report turned off (`--no-usage-report`), and with only the environment it needs (paths, temp folders, locale, proxy and certificate settings, `K6_*` variables, and the test's secrets).

### Safety

Load testing a server you do not own can be an attack. Before a run bigger than a smoke test (more than 2 virtual users, 5 requests per second or 60 seconds) against a host that is not this computer or a private network, you are asked, once per host, to confirm you own it or may test it. Generated scripts cap virtual users and rates at **Devvy Perf › k6: Max VUs** (1000).

## Perf Hub

**Devvy Perf: Open Perf Hub** (also in the side bar's title) is one place for your performance tests.

- **Collections**: tests in folders, each with named **scenarios** (a load profile, thresholds and variables: e.g. Smoke, Average, Stress) and **environments** (dev, staging, production: variables, and secrets in secret storage). Stored as files you can commit: `.devvy/perf/collections/*.json` and the tests' `.k6.js` scripts (or in VS Code's storage when **Devvy Perf › Perf: Storage** is `global`). Export or import a collection as one file.
- **Runs**: run a test, a folder or a whole collection with a scenario and an environment, one after another or several at once (**Runs: Concurrency**). A queue with live status (queued, running, passed, failed, stopped); cancel, stop, run again with the same or another scenario, run again only what failed. Tags and notes on runs. History is kept compact (a summary and a downsampled time series, not the raw metrics), with retention by count and age (**Runs: Keep**, **Runs: Keep Days**); baselines are always kept.
- **Dashboard**: every test's latest status, sparklines of p95, error rate and throughput, threshold history, and **regressions**: p95 up more than 20 %, error rate up more than 1 point, or throughput down more than 20 % against the test's baseline (or the median of its recent runs); set or clear a baseline per test and scenario. Optional scheduled re-runs of a collection while VS Code is open (off by default, **Schedule: Enabled**), with a notification on a regression.
- **Reports**: for a run, a collection run, or a comparison of two runs (or a run against its baseline): self-contained HTML (summary, thresholds, percentiles, requests, timing phases, charts as inline SVG, errors grouped, environment and k6 version, comparison with the baseline; no scripts, opens offline), Markdown (for a pull request), JSON, CSV and JUnit XML.
- **CI**: **Export for CI** writes, for a collection and a scenario, wrapper scripts, a `run-perf.sh` that runs them with plain k6 and keeps JSON summaries, and a GitHub Actions workflow and a GitLab CI job (k6 pinned and checked by sha256). **Import Run Results** reads that results folder (or any k6 `--summary-export` files) back into the Hub's history, so CI runs appear next to yours.

## Network measurements

**Devvy Perf: Network Measurement…** opens the network panel:

- **DNS**: lookup time with the system resolver, the system's DNS servers queried directly, a DNS server you name, or DNS-over-HTTPS resolvers (a few public ones by default, or your own in **Dns: Doh Resolvers**); repeated, with min, median, p95, p99, jitter and failures, the DoH connection setup shown apart.
- **TCP connect**: connect latency to host:port, repeated, with jitter and loss.
- **TLS**: handshake time (full and resumed), protocol, cipher, ALPN, key exchange, and the certificate chain (subject, issuer, SAN, validity, days left, key, fingerprint) and whether it is trusted.
- **WebSocket**: connect and upgrade time, round trips by ping or by echo.
- **gRPC**: a quick unary call (health check, reflection, or a method from `.proto` files) through k6.
- **Throughput**: download or upload speed against a URL you give, with parallel streams.

### Internet speed test

**Devvy Perf: Run Speed Test** (or click the status bar item) measures, from this computer:

- **Download and upload** speed, with several parallel streams that start one after another. The first part of each transfer (at least 1 s) is discarded as warm-up, and the speed is the 90th percentile of one-second windows, the way common speed tests report it.
- **Latency at idle** and **jitter** (the mean difference between consecutive small requests).
- **Latency under load** while downloading and while uploading, with a **bufferbloat grade** (A+ to F, by how much latency rises).
- **Failed requests**: small requests that failed or timed out, a rough sign of loss (not a packet-loss measurement).

A live gauge and a graph of speed over time, a result card to copy as text or save as a PNG, and a history kept in VS Code on this computer, with CSV export. The status bar shows the last result.

**Test server.** By default, Cloudflare's public speed test endpoints (`speed.cloudflare.com/__down` and `/__up`). Data goes directly between this computer and that server; it uses your VS Code proxy settings like any extension. A test moves a lot of data (hundreds of MB on a fast line).

To test against your own machine (a LAN, a VPN, a server in another region), set **Devvy Perf › Speed: Server** to *custom* and give a download URL that sends N bytes for a GET (`{bytes}` is replaced by the size) and an upload URL that accepts a POST. A server in a few lines of Node.js with no packages is in the Devvy app (Speed Test, "Run your own test server"), and in `studio/src/tools/network/_speed.ts` (`SELF_HOST_NODE`) in the repository.

### HTTP timing

**Devvy Perf: Time a URL…** and **Devvy Perf: Time the URL under the Cursor** (also in the editor's context menu) time a URL many times, a new connection each run, and show:

- curl's own measurements: `time_namelookup`, `time_connect`, `time_appconnect`, `time_pretransfer`, `time_starttransfer`, `time_redirect`, `time_total`, `size_download`, `speed_download`, `http_version`, `remote_ip`, `num_connects`, `num_redirects` and more;
- per phase (DNS lookup, TCP connect, TLS handshake, request, waiting for the first byte, content transfer): min, average, median, 95th percentile, max, standard deviation and **jitter** (mean absolute difference between consecutive runs);
- a **waterfall** of the median run, and every run in a table (CSV export).

Put several URLs on separate lines to compare them; they take turns, so each sees the same conditions.

**What does the timing.** With **Devvy Perf › Http Timing: Engine** on *auto*, the system `curl` is used when it is installed (exact curl numbers; started without a shell, with `-q` so a `.curlrc` cannot change the measurement, http and https only), otherwise Node's own HTTP client, timed phase by phase (HTTP/1.1). curl follows your `http_proxy`/`https_proxy` environment as it does in a terminal.

## Commands

All under **Devvy Perf** in the Command Palette.

| Command | |
|---|---|
| Open Perf Hub | Collections, runs, dashboard, reports, CI |
| New Load Test… | The test builder (REST, GraphQL, SOAP, gRPC, WebSocket, scenario) |
| Import a Test (curl, OpenAPI, Postman, HAR, k6)… | Make a test from what you have |
| Run k6 Script | Run the k6 script in the editor |
| Open k6 Script in the Test Builder | Edit a script the builder made |
| Run a Collection… | Pick a collection, scenario and environment |
| Import Run Results (CI)… | Bring CI results into the history |
| Load Test this URL… | A test for the URL at the cursor |
| Download k6 | Get the pinned, checked k6 |
| Network Measurement (DNS, TCP, TLS, WebSocket, gRPC, Throughput)… | The network panel |
| Run Speed Test | Internet speed test |
| Time a URL… / Time the URL under the Cursor | curl-style HTTP timing |
| Open Network Tools | The network panel |

## Settings

| Setting | Default | |
|---|---|---|
| `netPerf.k6.path` | | The k6 program (empty: PATH, then the downloaded copy) |
| `netPerf.k6.maxVUs` | 1000 | Cap on virtual users and rates in generated scripts |
| `netPerf.runs.concurrency` | 1 | Runs at once from the queue |
| `netPerf.runs.keep` / `netPerf.runs.keepDays` | 200 / 90 | Run history retention (0 = no limit) |
| `netPerf.regression.p95Percent` | 20 | Regression: p95 up by more than this % |
| `netPerf.regression.errorRatePoints` | 1 | Regression: error rate up by more than this many points |
| `netPerf.regression.rpsDropPercent` | 20 | Regression: throughput down by more than this % |
| `netPerf.regression.notify` | true | Notify on a regression |
| `netPerf.schedule.enabled` | false | Let collections with a schedule re-run while VS Code is open |
| `netPerf.perf.storage` | `workspace` | `workspace` (`.devvy/perf/`) or `global` |
| `netPerf.dns.dohResolvers` | | DoH resolver URLs for the DNS tab |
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

## Examples

Public test services are good for trying things out at smoke size: a REST test against `https://httpbin.org/get`, a gRPC call to `grpcb.in:9000` (plaintext, reflection), a WebSocket echo. Point load at your own servers.

```sh
# Any saved test runs with plain k6:
k6 run -e BASE_URL=https://api.example.com .devvy/perf/tests/my-api.k6.js
```

## Privacy

No telemetry and no accounts. The extension talks only to what you test, the DNS resolvers you pick, and, when you ask for it, the k6 release download. k6's own usage report is turned off. Results stay on this computer (VS Code's storage, or `.devvy/perf/` in your workspace) until you clear them.

## Part of Devvy

The speed test and HTTP timing (with a "build the curl command" helper and a reader for pasted curl output) are in [Devvy Studio](https://thedevvy.com), with 800+ other developer tools, in the browser, the desktop app and the Devvy VS Code extension. Source: [github.com/dineshrvl/devvy](https://github.com/dineshrvl/devvy) (`extension-net-perf/`). Licence: GNU AGPL v3.
