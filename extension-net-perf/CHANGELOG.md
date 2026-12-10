# Changelog

## 0.1.0

- First release: internet speed test (download, upload, idle and loaded latency, jitter, bufferbloat grade, failed requests) against Cloudflare's public endpoints or your own server, with a live gauge, a graph, a shareable text and PNG summary, history and CSV export, and the last result in the status bar.
- HTTP timing with curl's write-out variables (the system curl, or Node's client): DNS, connect, TLS, time to first byte, transfer and total over many runs, min/avg/median/p95/max, standard deviation and jitter, a waterfall, several URLs compared, CSV export. Time a URL, or the URL under the cursor.
