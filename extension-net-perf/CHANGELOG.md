# Changelog

## 0.5.1

- **How to use Dmeter**: a short guide in VS Code's Get Started (seven steps with examples and buttons: install k6, a first quick test, running your files, reading and comparing results, suites, load nodes, and more), from the side bar, the title bar and the first-run message.
- **Load nodes** opens its own page (the machines only, full width) instead of the Test Plan editor; **Open the Test Plan editor** shows the plan.
- The side bar's icons have colours by kind (run, quick test, results, install…), in light and dark themes.
- **k6 installs in one click.** A missing k6 is offered as **Install k6** (one time, about 30 MB) when you run a test, at the top of the side bar and in the Hub, and the test starts when it is ready. Nobody is sent to a settings page for a path; `netPerf.k6.path` is only for a k6 you already have elsewhere.
- README: the Commands and Settings tables list everything 0.5.0 added (Run This File, Quick Test, suites, Show Runs, modes, AI), distributed runs are described for scripts and suites too, and the tool count is current.

## 0.5.0

Suites, Simple and Advanced modes, run comparison and insights, Temporal clusters, and distributed runs for any k6 script.

- **k6 first**: the sidebar opens with Load & API tests and k6; Test Plans (.jmx) are last, for teams coming from JMeter. The first-run message, the README and the marketplace description lead with the form builder, imports and plain k6 scripts.
- **Distributed runs for any k6 script**: `dmeter run script.js --nodes nodes.json` uploads the script with the local modules it imports and the files it `open()`s (same folder layout), splits the load over the nodes and merges the results live. Variables with `-e NAME=value`; secrets from the environment.
- **Weights**: `--weights us-east=60,eu-west=40` gives each node name or label its share of the load (default: max VUs).
- **Step timings**: live results now show any k6 script's requests (HTTP, gRPC, WebSocket), `group()`s, custom `Trend` metrics (point-to-point timings such as "login to report"), check results and browser web vitals (k6 browser). The script's own thresholds are judged on the merged results of all nodes.
- **Test suites (QPT YAML)**: `dmeter run suite.yml` runs `k6_tests`, `jmeter_tests` (scenarios), `ui_tests`, `workflows` and `temporal` workflows as one run. Workflows are journeys of steps (`api_call`, `k6_test`, `k6_script_file`, `browser`, Python and shell code) with `iterations`, `threads`, parallel `group`s, tags from the workflow's line (`--tags`, `--exclude-tags`), and every step and journey timed. Steps run on the agents they name (load nodes by name or label) with weights or a `concurrency` per agent; Python steps find `def <step name>(context)` in performance_scripts.py and run on the nodes over SSH, the numbers they return becoming their own rows. Missing files are errors, and unused keys are listed.
- **Simple and Advanced**: Simple (the default) shows Run this file, Quick test (a URL), Paste a curl, Show runs and recent runs, and one ▶ Run button above k6 scripts and `.jmx` files. Advanced adds suites, load nodes and weights, the builder, the Test Plan editor and InfluxDB. Every run, `.jmx` included, opens on the Run page.
- **Short suites**: `users`, `repeat`, request lines (`- POST https://… {"user": "ann"}`), `parallel:` blocks, `run: file.k6.js | plan.jmx | step.py | step.sh`, `python: name`, `browser: url`, `on: us-east=60, eu-west=40`, and steps at the top level. Autocomplete and hover help for `*.suite.yml` (with the YAML extension), problems shown in the editor on save, and a New suite template. `.jmx` files run as suite steps.
- **Compare runs**: every finished run is compared with the previous run of the same test (or any earlier run you pick on the Compare tab): p95, average, errors and throughput per journey, step and request, with a verdict (slower, faster, more errors…) when a change is over 10 % and over 5 ms. Past runs stay in the run list across restarts. CLI: `--compare <earlier results folder>` exits 1 on a regression.
- **Insights**: the verdict, the slowest step and its share of the journey, error hot spots, long tails, saturation, a node that behaves differently, failing checks and regressions, in plain words, on the Run page, in the report and in the terminal.
- **New report** for suites and scripts: insights, journeys and steps with p95 bars, values returned by steps, step times over time, the comparison, requests, criteria, nodes and errors, in one offline HTML file.
- **AI (off by default, `dmeter.ai.enabled`)**: Write a Test Suite with AI… turns a description into a short-form suite (checked by the suite reader, repaired once), and ✨ Explain with AI on the Run page reads a finished run like a performance engineer, from its aggregate numbers, insights and comparison. Claude through the Anthropic API (`dmeter.ai.model`, default `claude-opus-5-5`; key via Dmeter: Set Claude API Key) or the editor's own language models. CLI: `dmeter ai write "…"` and `--explain`.
- **Temporal clusters**: a `temporal: host:7233` step (with `workflow`, `task_queue`, `namespace`, `input`) starts workflows through Temporal's gRPC API from k6, here or on load nodes, and times each one: start, end to end, and how long workflow and activity tasks wait for a worker (schedule-to-start, the usual sign of too few workers). Failed, timed-out and unstarted workflows count as errors; long polls do not count as requests. Server reflection by default; `protos:` for clusters without it.
- gRPC: k6's reflection call when a user connects is no longer counted as a request.
- A suite without pass/fail criteria now fails when a step fails (and says which); add thresholds to allow some errors.
- **Run in the Hub's builder** now runs on the same engine and shows results on the Run page (tests with proto files on disk keep the Hub's runner). Secrets saved in the builder are found without asking again.
- **In the editor**: ▶ Run suite and Run with options… (tags, load nodes, InfluxDB) above suite YAML files; Run on load nodes… (nodes and weights) above k6 scripts; a Suites & workflows group in the sidebar that lists the workspace's suites, with New suite… and Show runs.
- **Run page**: every suite and script run, live and finished: journeys and steps first (wall-clock percentiles, errors, a p95 bar), values Python steps return, web vitals, pass/fail criteria, where the load ran, errors; Requests (Aggregate Report), step and journey times over time, nodes, log; Run again and the HTML report.
- **More outputs**: `--also-out influxdb=http://host:8086/k6` on every node, for live Grafana dashboards.

## 0.4.1

Dmeter is now described for what it does: **distributed load testing for APIs**.

- New marketplace name and description: load test HTTP, gRPC, SOAP and WebSocket APIs from your laptop or a fleet of your own machines, powered by k6. Opening and saving `.jmx` files is unchanged and listed as a feature.
- The sidebar group is now **Test Plans**, and the command on `.jmx` files is **Run this Test Plan (.jmx)**. The first-run message and the CLI help use the same wording.
- No change to features, commands, settings or the extension id (`Devvy.devvy-net-perf`).

## 0.4.0

Devvy Perf is now **Dmeter: JMeter-style load testing on k6**. The extension id (`Devvy.devvy-net-perf`), the `netPerf.*` commands and settings are unchanged. Dmeter is not affiliated with the Apache Software Foundation; Apache JMeter is a trademark of the ASF.

- **Test Plan editor**: JMeter's model (Thread Groups, Samplers, Logic Controllers, Config Elements, Pre/Post-processors, Assertions, Timers, Listeners) as a tree with drag and drop, enable/disable, copy/paste, duplicate, keyboard shortcuts, a property form per element, `${var}`, properties and functions; the generated k6 script to view, edit and run.
- **JMX import and export**: open `.jmx` files and save plans JMeter 5.6 opens. Unsupported elements are kept as disabled nodes, written back verbatim and listed in an import report. Save writes the `.jmx` and the generated `.k6.js` next to it. Secrets found in plans move to the secret storage (`${__env(NAME)}`).
- **Runs**: Start, Shutdown, Stop; live Summary and Aggregate reports, graphs, View Results Tree (bounded, recorded in the script), log, HTML report, run history; a status bar item while a test runs.
- **Distributed runs over SSH**: load nodes with secrets in the secret storage, Test connection, Install k6 (sha256 checked on the node), host-key pinning, jump hosts, reverse tunnels, load split with k6 execution segments, SFTP upload, synchronized start, results streamed back and merged live, stop/shutdown fan-out, a failing node marked while the others go on, cleanup.
- **Headless CLI** (`node dist/cli.js run plan.jmx [--nodes nodes.json]`) for CI, from the same core.
- **Footprint and lifecycle**: no activation at startup and no idle timers; heavy parts load on first use; fixed-memory streaming aggregation; raw results capped on disk; at most one update per second to the page; memory watchdog; process-group stops with SIGINT → SIGTERM → SIGKILL; every run stopped on deactivate; run locks and crash recovery (orphaned k6 found and stopped, partial results kept as Interrupted); k6 exit codes in plain words.
- The editor-free core (`src/core/`) is shared by the extension and the CLI; the Test Plan page talks to its host only through a typed message protocol.
- Scheduled re-runs of the Hub now need the editor to have used Dmeter once in the session (there is no startup activation any more).

## 0.3.0

Devvy Net Perf is now **Devvy Perf**: load, API, gRPC, SOAP and network speed tests. The extension id, commands and settings are unchanged.

- **Load and API tests with k6**: a test builder for REST, GraphQL, SOAP (from a WSDL, SOAP 1.1 and 1.2), gRPC (`.proto` files or server reflection) and WebSocket, multi-step scenarios with values passed between steps, load profiles (smoke, average, stress, spike, soak, breakpoint, constant rate, iterations, custom stages), thresholds and checks. It writes a plain k6 script.
- **Imports**: curl, OpenAPI 3 (JSON or YAML), Postman v2.1, HAR, k6 scripts.
- **Secrets** in VS Code's secret storage, passed to k6 in its environment, never written into scripts.
- **k6**: found in the settings or on the PATH, or downloaded on request (v2.4.0, checked by sha256, not bundled). Usage reports off.
- **Live results**: virtual users, requests per second, latency percentiles, errors, checks, data, timing phases, gRPC and WebSocket metrics, per-request table, status codes, thresholds. Stop gracefully.
- **Perf Hub**: collections with folders, scenarios and environments, stored as files in `.devvy/perf/`; a run queue (one at a time or several), rerun, rerun failed, tags and notes; history with retention; a dashboard with sparklines, baselines and regression flags; optional scheduled re-runs (off by default).
- **Reports**: self-contained HTML (inline SVG charts), Markdown, JSON, CSV, JUnit XML; comparisons of two runs or against the baseline.
- **CI**: export a collection and scenario as k6 scripts, a runner script and GitHub Actions / GitLab CI jobs; import the results back.
- **Safety**: a one-time confirmation per public host before anything bigger than a smoke test; a cap on virtual users.
- **Network measurements**: DNS (system, direct, a server you name, DNS-over-HTTPS), TCP connect, TLS handshake and certificate, WebSocket round trips, a quick gRPC call, download/upload throughput; HTTP timing compares several URLs side by side and can turn a URL into a load test.
- A CodeLens "Run with Devvy Perf" on k6 scripts, "Load Test this URL…" in the editor's context menu, and a reorganised side bar.

## 0.2.0

- A Net Perf icon in the Activity Bar with Run speed test, Time a URL and your recent results.
- A one-time hint after installing that says where to find it.

## 0.1.0

- First release: internet speed test (download, upload, idle and loaded latency, jitter, bufferbloat grade, failed requests) against Cloudflare's public endpoints or your own server, with a live gauge, a graph, a shareable text and PNG summary, history and CSV export, and the last result in the status bar.
- HTTP timing with curl's write-out variables (the system curl, or Node's client): DNS, connect, TLS, time to first byte, transfer and total over many runs, min/avg/median/p95/max, standard deviation and jitter, a waterfall, several URLs compared, CSV export. Time a URL, or the URL under the cursor.
