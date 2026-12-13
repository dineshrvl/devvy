# Changelog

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
