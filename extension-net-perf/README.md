# Dmeter: distributed load testing for APIs

Load test HTTP, gRPC, SOAP and WebSocket APIs and Temporal clusters with [k6](https://k6.io). Press ▶ Run above any k6 script, `.jmx` plan or test suite and see the numbers; or start a quick test from a URL or a pasted curl. When you need more: suites of journeys with timed steps, Python steps, and load spread over your own machines over SSH by weight. Coming from JMeter? Open and save `.jmx` files. Plus network speed tools. No telemetry, nothing to sign up for.

> **Dmeter is not affiliated with, endorsed by or sponsored by the Apache Software Foundation or the Apache JMeter project.** Apache JMeter and JMeter are trademarks of the Apache Software Foundation. Dmeter reads and writes the JMX file format so you can move plans between the two tools; it does not contain or run JMeter code and uses no JMeter logos.

(Formerly *Devvy Perf* and *Devvy Net Perf*. The extension id `Devvy.devvy-net-perf`, the `netPerf.*` commands and settings are unchanged.)

## Simple and Advanced

Dmeter starts in **Simple** mode: the sidebar has **Run this file**, **Quick test…** (a URL, 5 users, 30 seconds), **Paste a curl…**, **Show runs** and your recent runs, and the only button above a k6 script or a `.jmx` is **▶ Run**. A quick test is a short k6 script you can read and change: edit a line, press Run again.

**Advanced** mode (the gear in the sidebar title, or the `dmeter.mode` setting) adds test suites, load nodes (SSH) with weights, the test builder and collections, the Test Plan editor and InfluxDB output. Both modes run on the same engine and show results on the same **Run page**: journeys and steps first (wall-clock percentiles, errors), then requests, step times over time, nodes and the log, with Run again and an HTML report.

## Test suites

A suite is a YAML file (name it `*.suite.yml` for autocomplete) with ▶ **Run suite** above it. The short form:

```yaml
name: Shop
users: 10          # people at the same time
repeat: 5          # journeys per person
steps:
  - POST https://shop.test/login {"user": "ann"}
  - GET https://shop.test/cart
  - parallel:                    # at the same time
      - GET https://shop.test/products
      - GET https://shop.test/recommendations
  - run: checkout.k6.js          # a k6 script, a .jmx plan, a .py or .sh file
  - python: warm_cache           # def warm_cache(context) in performance_scripts.py
  - request: GET https://shop.test/search?q=shoes
    users: 100
    on: us-east=60, eu-west=40   # load nodes by name or label, with shares
thresholds:
  "step{step:POST /login}": ["p(95)<800"]
```

Every step and every journey is timed. Several journeys go under `workflows:` (tags in a comment on the workflow's line: `checkout: # smoke, load`). QPT files (`k6_tests`, `jmeter_tests`, `ui_tests`, `workflows`, `temporal`, `agents`) run as they are. Problems show in the editor when you save. From a terminal or CI: `node dist/cli.js run shop.suite.yml --nodes nodes.json`.

### Temporal clusters

```yaml
name: Orders on Temporal
users: 20
repeat: 50
steps:
  - temporal: temporal.internal:7233
    workflow: OrderWorkflow       # a type your workers run
    task_queue: orders
    namespace: default
    input: {"items": 3}
thresholds:
  "step{step:OrderWorkflow · end to end}": ["p(95)<2000"]
  "step{step:OrderWorkflow · workflow task schedule-to-start}": ["p(95)<50"]
```

Each workflow is timed from start to close; the history gives how long tasks waited for a worker (schedule-to-start: if it grows with the load, add workers or task queue partitions). Run it from load nodes with `on:` to put the load on the cluster from several places. The cluster's own metrics (persistence latency, shard locks, state transitions per second) are in its Prometheus endpoint: send Dmeter's numbers to the same Grafana with `influxdb=…` to see both on one timeline.

## AI (optional)

Off until you turn on `dmeter.ai.enabled`. Then **Dmeter: Write a Test Suite with AI…** writes a suite from a description, and **✨ Explain with AI** on the Run page explains a finished run. The model is Claude through the Anthropic API (`dmeter.ai.model`; **Dmeter: Set Claude API Key**) or one of the editor's language models (`dmeter.ai.provider: vscode`). Only your description, or the run's aggregate numbers (names, percentiles, errors), are sent: never secrets, request bodies or responses. Insights (the verdict, slowest step, errors, long tails, saturation, regressions) work without AI.

## Load and API tests (k6)

**Dmeter: New Load Test…** opens the test builder. It writes a plain k6 script you can read, edit, copy, open in an editor, save, and run anywhere with `k6 run`.

- **REST**: method, URL, query, headers, JSON / form / raw body, bearer, basic or API-key auth.
- **GraphQL**: query, variables, operation name, a "no errors" check.
- **SOAP**: load a WSDL (file or URL), pick an operation, get a SOAP 1.1 or 1.2 envelope with sample values; `SOAPAction` or the 1.2 `action` parameter set for you; checks for no SOAP fault and for an XPath value.
- **gRPC**: `.proto` files and import paths, or server reflection; pick a method, edit the JSON message (a sample is filled in), metadata, plaintext or TLS; status and message checks.
- **WebSocket**: messages sent in order, waiting for expected answers; round trips are recorded as `ws_rtt`.
- **Scenarios**: several steps, values taken from one response (JSON path, regex, XPath, header) and used in the next as `{{name}}`, groups, think time.
- **Load profiles**: smoke, average load, stress, spike, soak, breakpoint, constant request rate, per-VU iterations, shared iterations, or your own stages; thresholds (p95, error rate, checks, any metric, abort on fail) and checks (status, body, JSON path, XPath, header, response time).
- **Variables and secrets**: `{{NAME}}` in any field. Defaults are written in the script; secrets (tokens, passwords, API keys) are kept in VS Code's secret storage and handed to k6 in its environment, never written into the script.
- **Import** a test from a curl command, an OpenAPI 3 document (JSON or YAML: pick operations, `BASE_URL` and path parameters become variables, security schemes become auth), a Postman v2.1 collection, a HAR file (static files and cookies dropped, pauses become think time), or a k6 script.

**Run** a test from the builder, the side bar, the Hub, **Dmeter: Run k6 Script** on any k6 file (also a CodeLens "Run with Dmeter" on files that import k6), or **Load Test this URL…** from the editor's context menu. While it runs you see virtual users, requests per second, latency (p50, p90, p95, p99, max), errors, checks and data over time, the HTTP timing phases, gRPC and WebSocket metrics, each request's numbers and status codes, and thresholds as they stand. Stop ends k6 gracefully (it still writes its summary), then for good after a grace period.

### k6

You don't need to install anything first. The first time you run a test, Dmeter offers **Install k6** (one click, about 30 MB, also in the side bar): it fetches k6 v2.4.0 from the k6 GitHub release page for your system (Linux x64/arm64, macOS x64/arm64, Windows x64), checks the archive against the sha256 written into the extension, and unpacks it into the extension's storage folder. It is not bundled in the extension. k6 is run without a shell, with an argument list, with its usage report turned off (`--no-usage-report`), and with only the environment it needs (paths, temp folders, locale, proxy and certificate settings, `K6_*` variables, and the test's secrets). If `k6` is already on your PATH, Dmeter uses that instead; the `netPerf.k6.path` setting is only for a k6 somewhere else.

### Safety

Load testing a server you do not own can be an attack. Before a run bigger than a smoke test (more than 2 virtual users, 5 requests per second or 60 seconds) against a host that is not this computer or a private network, you are asked, once per host, to confirm you own it or may test it. Generated scripts cap virtual users and rates at **Dmeter › k6: Max VUs** (1000).

## Hub (k6 test builder, collections, runs)

**Dmeter: Open Hub** (also in the side bar's title) is one place for your performance tests.

- **Collections**: tests in folders, each with named **scenarios** (a load profile, thresholds and variables: e.g. Smoke, Average, Stress) and **environments** (dev, staging, production: variables, and secrets in secret storage). Stored as files you can commit: `.devvy/perf/collections/*.json` and the tests' `.k6.js` scripts (or in VS Code's storage when **Dmeter › Perf: Storage** is `global`). Export or import a collection as one file.
- **Runs**: run a test, a folder or a whole collection with a scenario and an environment, one after another or several at once (**Runs: Concurrency**). A queue with live status (queued, running, passed, failed, stopped); cancel, stop, run again with the same or another scenario, run again only what failed. Tags and notes on runs. History is kept compact (a summary and a downsampled time series, not the raw metrics), with retention by count and age (**Runs: Keep**, **Runs: Keep Days**); baselines are always kept.
- **Dashboard**: every test's latest status, sparklines of p95, error rate and throughput, threshold history, and **regressions**: p95 up more than 20 %, error rate up more than 1 point, or throughput down more than 20 % against the test's baseline (or the median of its recent runs); set or clear a baseline per test and scenario. Optional scheduled re-runs of a collection while VS Code is open (off by default, **Schedule: Enabled**), with a notification on a regression.
- **Reports**: for a run, a collection run, or a comparison of two runs (or a run against its baseline): self-contained HTML (summary, thresholds, percentiles, requests, timing phases, charts as inline SVG, errors grouped, environment and k6 version, comparison with the baseline; no scripts, opens offline), Markdown (for a pull request), JSON, CSV and JUnit XML.
- **CI**: **Export for CI** writes, for a collection and a scenario, wrapper scripts, a `run-perf.sh` that runs them with plain k6 and keeps JSON summaries, and a GitHub Actions workflow and a GitLab CI job (k6 pinned and checked by sha256). **Import Run Results** reads that results folder (or any k6 `--summary-export` files) back into the Hub's history, so CI runs appear next to yours.

## Distributed runs (load nodes over SSH)

Any k6 script, suite or Test Plan can run on load nodes: **Run on load nodes…** above a k6 script (pick the nodes and their shares), a suite step's `on:` (node names or labels with weights), the Test Plan editor's Start, or `--nodes` on the CLI. A script's local modules and the files it opens go with it.

Add machines on the **Nodes** tab (or **Dmeter: Manage Load Nodes (SSH)…**): host, port, user, authentication (SSH agent, key file, password), labels, a Max VUs weight, an optional k6 path and an optional jump host (bastion). Passwords and key passphrases go to VS Code's secret storage only. **Test connection** reports latency, OS, CPUs, memory, k6 version and clock offset; **Install k6** puts the pinned k6 into `~/.dmeter/bin` on the node, downloaded by the node or uploaded from here, and the node itself checks the archive's sha256 before unpacking it.

How a distributed run works:

1. **Connect** to every node (directly or through the jump host, SSH forwarding). Host keys are pinned on first use after you compare the fingerprint; a changed key is refused.
2. **Split** the load with k6 execution segments, weighted by Max VUs (`0:1/4`, `1/4:1`, …): VUs, iterations and arrival rates are divided exactly, CSV lines interleave instead of repeating.
3. **Upload** (SFTP) the script, the data files and a small launcher to `~/.dmeter/runs/<run id>` (mode 700).
4. Optional **reverse tunnels** let nodes reach a target only this computer can see (`nodePort:host:port`).
5. **Start** k6 paused on every node (secrets go through the launcher's standard input, never a command line or a file), wait until every node is ready, then resume them all at once (k6 REST API over the SSH connection): a synchronized start.
6. **Stream** each node's results back as NDJSON over the same connection; they are aggregated live, per node and merged (clock offsets corrected), and kept as `raw-<node>.ndjson.gz`.
7. **Stop / Shutdown** fan out to every node. A node that fails mid-run (lost connection, k6 crash) is marked failed and the others go on; the results include what they measured.
8. **Clean up**: k6 is stopped by the run's pid file (checked against the run id), the run folder is removed, connections closed.

Security: every value sent to a node's shell is validated and single-quoted (run ids, file names, segments, variable names, paths); secrets never appear in a command line or on disk; the webview has no network access (all SSH runs in the extension host); public target hosts need the same one-time confirmation as local runs.

## Coming from JMeter? Test Plans and .jmx files

If your team already has JMeter test plans, open the `.jmx` files in Dmeter: they become Test Plans you can edit as a tree, run on k6 and save back as `.jmx`. New tests are easier to write with the test builder or as a plain k6 script (above).

### Test Plans

**Dmeter: Open the Test Plan Editor** (or right-click a `.jmx` file › **Open in Dmeter**) opens the editor:

- **The tree**: add elements by category (only what JMeter allows under the selected element is offered), drag and drop to move (onto an element that can hold it: inside; otherwise: before it; hold Alt to force "before"), enable/disable (checkbox or Space), copy/paste (Ctrl+C / Ctrl+V), duplicate (Ctrl+D), delete, move up/down (Alt+↑/↓). Disabled elements stay in the plan and in the `.jmx`.
- **Properties**: a form per element, with the same fields as JMeter's. `${var}`, `${__P(name,default)}`, `${__env(NAME)}` and functions (`__Random`, `__RandomString`, `__UUID`, `__time`, `__counter`, `__threadNum`, `__V`, `__eval`, `__intSum`, `__urlencode`, `__base64Encode`, `__chooseRandom`, `__isVarDefined`, `__log`, `__groovy`/`__javaScript` as JavaScript, …) work in every text field.
- **k6 script**: the script generated from the tree, to read, edit (Start then runs your edit until the plan changes) or open in an editor.
- **Save** writes the `.jmx` (the plan) and, next to it, the generated `.k6.js` (`plan.k6.js` for `plan.jmx`), so the test also runs with plain `k6 run`.
- **Secrets**: passwords in HTTP Authorization Managers and `Authorization` / API-key headers found in an imported or edited plan are moved to VS Code's secret storage and replaced by `${__env(NAME)}`. They are handed to k6 in its environment and never written to the `.jmx` or the k6 script.

#### Running

**Start** (Ctrl+R), **Shutdown** (let iterations finish, run teardown, write the summary) and **Stop** (end now). While it runs:

- **Summary Report** and **Aggregate Report**: one row per sampler and transaction, updated once a second (samples, average, median, 90/95/99 % lines, min, max, std. dev., error %, throughput, KB/s), pass/fail criteria (k6 thresholds) and an error table.
- **Graphs**: active threads, throughput, response time (average and 95th percentile), errors.
- **View Results Tree** (when the plan has that listener): full request and response of sampled requests, assertion results and variables. Recorded in the script itself and bounded (200 samples, bodies cut at 64 KB, 8 MB in all); a sample's full content is only fetched when you click it.
- **Log**, **Nodes** (per-node status and numbers of a distributed run), and **Save the HTML report…** at the end. Every run also lands in the Hub's run history.

A status bar item shows a running test (elapsed time, threads, throughput, error %); click it to stop. Closing the editor tab does not stop a run: reopen it and it reattaches.

### From JMeter to Dmeter

| JMeter | Dmeter / k6 |
|---|---|
| Test Plan, User Defined Variables | Test Plan; variables set at the start of each virtual user |
| Thread Group (threads, ramp-up, loops, duration, delay) | a k6 scenario: `per-vu-iterations` (fixed loops, ramp-up staggers the starts) or `ramping-vus` (forever / duration) |
| setUp / tearDown Thread Group | run in k6 `setup()` / `teardown()`; properties set there reach the other groups |
| Open Model Thread Group | `ramping-arrival-rate` (rate, random_arrivals, pause from its schedule) |
| Thread (user) | k6 virtual user (VU) |
| Sampler | a request, timed as the `dmeter_sample` metric tagged with its label |
| Transaction Controller | `dmeter_sample` with `proto=tx`, timers excluded from its time |
| Logic Controllers | plain JavaScript control flow in the generated script |
| Config Elements (Defaults, Header / Cookie Manager, CSV, Counter, Random Variable, Auth Manager) | applied by scope, as in JMeter; CSV files in a k6 `SharedArray` |
| Pre / Post-processors, extractors | run around each sampler in scope; extracted values in the thread's variables |
| Assertions | mark the sample failed (and count as k6 checks) |
| Timers | `sleep()` before each sampler in scope; Constant Throughput Timer paces per node |
| Listeners | the live views of the run (Summary, Aggregate, Results Tree, Graphs) and the HTML report |
| `jmeter -n -t plan.jmx -J name=value` | `node dist/cli.js run plan.jmx -J name=value` |
| Remote engines (`jmeter-server`, `-R`) | load nodes over SSH; the load is split with k6 execution segments |
| Backend Listener, JDBC, Java/BeanShell/Groovy elements | kept in the plan (disabled) and in the `.jmx`, not run |
| `${__P(x)}`, `${__property(x)}`, `-J` | properties: Test Plan › Properties, or `-J` on the CLI |

### JMX support

Dmeter reads JMeter 5.x `.jmx` files and writes files that JMeter 5.6 opens (checked by the test suite with JMeter 5.6.3's own loader). Anything it does not run is **kept**: imported as a disabled element, written back verbatim on save, and listed in the **Import report** (with notes for kept Groovy/BeanShell scripts and moved secrets). Properties of supported elements that Dmeter does not edit are written back as they were.

| Category | Run by Dmeter (read, edited, written) |
|---|---|
| Thread groups | Thread Group (loops, forever, duration/delay, same user on each iteration, action on error), setUp Thread Group, tearDown Thread Group, Open Model Thread Group |
| Samplers | HTTP Request (all methods, parameters, raw body, files to upload, redirects, timeouts), GraphQL HTTP Request, SOAP/XML-RPC request, JSR223 Sampler (JavaScript), Debug Sampler, Flow Control Action; gRPC (the jmeter-grpc-request plugin's sampler) and WebSocket request-response (the WebSocket Samplers plugin) |
| Logic controllers | Simple, Loop, If, While, Transaction, Random, Random Order, Interleave, Throughput, Once Only, Switch, ForEach, Module, Include; Test Fragment |
| Config elements | HTTP Request Defaults, HTTP Header Manager, HTTP Cookie Manager, CSV Data Set Config (sharing modes, recycle, stop thread on EOF, quoted data), User Defined Variables, Counter, Random Variable, HTTP Authorization Manager (Basic, Digest) |
| Pre / post-processors | JSR223 PreProcessor and PostProcessor (JavaScript), JSON Extractor, Regular Expression Extractor, XPath (2) Extractor, Boundary Extractor |
| Assertions | Response Assertion, JSON Assertion, XPath (2) Assertion, Duration Assertion, Size Assertion, JSR223 Assertion (JavaScript) |
| Timers | Constant, Uniform Random, Gaussian Random, Poisson Random, Constant Throughput |
| Listeners | View Results Tree, Summary Report, Aggregate Report, Response Time Graph (as the run's live views) |
| Kept, not run | everything else, e.g. JDBC, JMS, FTP, LDAP, TCP, OS Process, Java and BeanShell samplers, Backend Listener, Groovy/BeanShell JSR223 code (kept for JMeter, not run by k6), third-party plugins other than those above |

## Headless CLI (CI, unattended runs)

The extension ships `dist/cli.js`, built from the same core:

```sh
node dist/cli.js run plan.jmx --out results/ -J users=50          # on this computer
node dist/cli.js run plan.jmx --nodes nodes.json --labels eu --yes  # on SSH nodes
node dist/cli.js convert plan.jmx -o plan.k6.js                     # the k6 script
node dist/cli.js nodes test --nodes nodes.json                      # latency, system, k6
node dist/cli.js nodes install-k6 --nodes nodes.json --upload
```

`nodes.json` is a list of nodes (`{"name","host","port","user","auth","keyPath","labels","maxVUs","jump"}`); passwords come from environment variables (`DMETER_NODE_<ID>_PASSWORD`, `_PASSPHRASE`), the plan's `${__env(NAME)}` values from the environment. Host keys are pinned in `~/.dmeter/known_hosts.json` (`--accept-new-host-keys` to pin unknown ones; changed keys are always refused). Results: `report.html`, `summary.json`, `samples.json`, the raw NDJSON (gzipped). Exit code 0 passed, 1 pass/fail criteria not met, 2 error or stopped. Ctrl+C once shuts down gracefully, twice stops.

## Footprint, stopping and recovery

- **Idle cost: none.** Dmeter activates only when you use one of its commands, views or panels (never at startup); no timer, file watcher or SSH connection runs until you use a feature; SSH, the JMX reader and k6 generation load from their own file on first use. A hidden editor tab is not kept in memory.
- **Bounded memory.** k6 always runs as a separate process. Its results stream through a fixed-memory aggregator (counters and a histogram per sampler, a time series of at most 3600 buckets that coarsens for long runs), so memory does not grow with the number of requests; 5 million samples add about 8 MB. Raw results go to disk up to `dmeter.run.rawMaxMB`. The page gets at most one aggregated update per second, nothing while hidden. A memory watchdog drops the results tree if the editor's memory still grows.
- **Stop** sends SIGINT (k6 finishes and writes its summary), then SIGTERM, then SIGKILL to k6's whole process group (Windows: `taskkill /T /F`). One run per plan at a time unless you ask for another.
- **Closing the editor** (window close, reload, update, disable) stops every run within VS Code's deactivate budget: local k6 processes, remote k6 by run id, SSH connections and tunnels, temporary files.
- **Crashes**: a run lock is written at start. If the editor dies mid-run, local k6 ends by itself (it loses its output pipe) and remote k6 stops when the SSH connection drops; at the next start Dmeter finds the run, offers to stop any k6 still running (checking that the process is k6 and belongs to that run), tells nodes to stop it on the next connect, and keeps the partial results as an **Interrupted** run with its report. k6 exit codes are shown in plain words (99 thresholds failed, 107 script error, 108 aborted by the script, …) with the end of k6's log.

## Network measurements

**Dmeter: Network Measurement…** opens the network panel:

- **DNS**: lookup time with the system resolver, the system's DNS servers queried directly, a DNS server you name, or DNS-over-HTTPS resolvers (a few public ones by default, or your own in **Dns: Doh Resolvers**); repeated, with min, median, p95, p99, jitter and failures, the DoH connection setup shown apart.
- **TCP connect**: connect latency to host:port, repeated, with jitter and loss.
- **TLS**: handshake time (full and resumed), protocol, cipher, ALPN, key exchange, and the certificate chain (subject, issuer, SAN, validity, days left, key, fingerprint) and whether it is trusted.
- **WebSocket**: connect and upgrade time, round trips by ping or by echo.
- **gRPC**: a quick unary call (health check, reflection, or a method from `.proto` files) through k6.
- **Throughput**: download or upload speed against a URL you give, with parallel streams.

### Internet speed test

**Dmeter: Run Speed Test** (or click the status bar item) measures, from this computer:

- **Download and upload** speed, with several parallel streams that start one after another. The first part of each transfer (at least 1 s) is discarded as warm-up, and the speed is the 90th percentile of one-second windows, the way common speed tests report it.
- **Latency at idle** and **jitter** (the mean difference between consecutive small requests).
- **Latency under load** while downloading and while uploading, with a **bufferbloat grade** (A+ to F, by how much latency rises).
- **Failed requests**: small requests that failed or timed out, a rough sign of loss (not a packet-loss measurement).

A live gauge and a graph of speed over time, a result card to copy as text or save as a PNG, and a history kept in VS Code on this computer, with CSV export. The status bar shows the last result.

**Test server.** By default, Cloudflare's public speed test endpoints (`speed.cloudflare.com/__down` and `/__up`). Data goes directly between this computer and that server; it uses your VS Code proxy settings like any extension. A test moves a lot of data (hundreds of MB on a fast line).

To test against your own machine (a LAN, a VPN, a server in another region), set **Dmeter › Speed: Server** to *custom* and give a download URL that sends N bytes for a GET (`{bytes}` is replaced by the size) and an upload URL that accepts a POST. A server in a few lines of Node.js with no packages is in the Devvy app (Speed Test, "Run your own test server"), and in `studio/src/tools/network/_speed.ts` (`SELF_HOST_NODE`) in the repository.

### HTTP timing

**Dmeter: Time a URL…** and **Dmeter: Time the URL under the Cursor** (also in the editor's context menu) time a URL many times, a new connection each run, and show:

- curl's own measurements: `time_namelookup`, `time_connect`, `time_appconnect`, `time_pretransfer`, `time_starttransfer`, `time_redirect`, `time_total`, `size_download`, `speed_download`, `http_version`, `remote_ip`, `num_connects`, `num_redirects` and more;
- per phase (DNS lookup, TCP connect, TLS handshake, request, waiting for the first byte, content transfer): min, average, median, 95th percentile, max, standard deviation and **jitter** (mean absolute difference between consecutive runs);
- a **waterfall** of the median run, and every run in a table (CSV export).

Put several URLs on separate lines to compare them; they take turns, so each sees the same conditions.

**What does the timing.** With **Dmeter › Http Timing: Engine** on *auto*, the system `curl` is used when it is installed (exact curl numbers; started without a shell, with `-q` so a `.curlrc` cannot change the measurement, http and https only), otherwise Node's own HTTP client, timed phase by phase (HTTP/1.1). curl follows your `http_proxy`/`https_proxy` environment as it does in a terminal.

## Commands

All under **Dmeter** in the Command Palette.

| Command | |
|---|---|
| Run This File | Runs the k6 script, `.jmx` plan or test suite in the editor (▶ in the editor title) |
| Quick Test of a URL | A short k6 test of a URL (5 users, 30 s), opened as a script and run |
| Quick Test from a curl Command | The same from a pasted curl command; header secrets go to secret storage |
| Run Suite / Run Suite with Options… | Run a test suite; options: tags, load nodes, InfluxDB |
| Run k6 Script on Load Nodes… | Pick the nodes and their shares |
| Show Runs | The Run page: live and past runs, Compare, reports |
| New Test Suite | A commented suite to start from |
| Switch to Advanced Mode / Switch to Simple Mode | What the side bar and the buttons above files offer |
| Write a Test Suite with AI… / Set Claude API Key | When `dmeter.ai.enabled` is on |
| Open the Test Plan Editor | The Test Plan tree editor and run view |
| Open in Dmeter / Run this Test Plan (.jmx) | On a `.jmx` file (Explorer context menu, editor title) |
| Stop the Running Test Plan | Shutdown or stop (also the status bar item) |
| Manage Load Nodes (SSH)… | The Nodes tab |
| Open the Hub (k6 tests, runs, reports) | Collections, runs, dashboard, reports, CI |
| New Load Test… | The test builder (REST, GraphQL, SOAP, gRPC, WebSocket, scenario) |
| Import a Test (curl, OpenAPI, Postman, HAR, k6)… | Make a test from what you have |
| Run k6 Script | Run the k6 script in the editor |
| Open k6 Script in the Test Builder | Edit a script the builder made |
| Run a Collection… | Pick a collection, scenario and environment |
| Import Run Results (CI)… | Bring CI results into the history |
| Load Test this URL… | A test for the URL at the cursor |
| Install k6 | Install the pinned, checked k6 (also offered on your first run) |
| Network Measurement (DNS, TCP, TLS, WebSocket, gRPC, Throughput)… | The network panel |
| Run Speed Test | Internet speed test |
| Time a URL… / Time the URL under the Cursor | curl-style HTTP timing |
| Open Network Tools | The network panel |

## Settings

| Setting | Default | |
|---|---|---|
| `dmeter.mode` | `simple` | `simple` (run what is open, quick tests, runs) or `advanced` (also suites, load nodes, Test Plans, InfluxDB) |
| `dmeter.ai.enabled` | `false` | Write a Test Suite with AI and Explain with AI; sends only your description or a run's aggregate numbers |
| `dmeter.ai.provider` | `claude` | `claude` (Anthropic API) or `vscode` (the editor's language models) |
| `dmeter.ai.model` | `claude-opus-5-5` | The Claude model |
| `dmeter.run.rawMaxMB` | 1024 | Raw k6 results written to disk per run at most (MB); the live statistics go on beyond it |
| `dmeter.run.resultsTreeMax` | 200 | View Results Tree samples kept per run (bodies cut at 64 KB, 8 MB in all) |
| `dmeter.run.heapWatchdogMB` | 512 | Editor memory growth during a run that makes Dmeter stop recording the results tree |

The settings of the k6 test builder, the Hub and the network tools keep their `netPerf.*` ids:

| Setting | Default | |
|---|---|---|
| `netPerf.k6.path` | | Optional, normally empty: a k6 you already have elsewhere (otherwise the PATH, then the copy Dmeter installs) |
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

The speed test and HTTP timing (with a "build the curl command" helper and a reader for pasted curl output) are in [Devvy Studio](https://thedevvy.com), with 1,369 tools, all free, in the browser, the desktop app and the Devvy VS Code extension. Source: [github.com/dineshrvl/devvy](https://github.com/dineshrvl/devvy) (`extension-net-perf/`). Licence: GNU AGPL v3.
