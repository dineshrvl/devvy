# DevOps

24 screens, 105 tools. [Back to the index](README.md)

- [Availability](#availability)
- [Code Executor](#code-executor)
- [Connections](#connections)
- [Cron Manager](#cron-manager)
- [Docker UI](#docker-ui)
- [Filebeat Viewer](#filebeat-viewer)
- [Kafka Topic Viewer](#kafka-topic-viewer)
- [Link & Transport Calculators](#link--transport-calculators)
- [Network Diagnostics](#network-diagnostics)
- [Network Simulators](#network-simulators)
- [Network Test Results](#network-test-results)
- [Packet & Checksum Tools](#packet--checksum-tools)
- [Packet Capture Viewer](#packet-capture-viewer)
- [RF & Satellite Link](#rf--satellite-link)
- [S3 Visualizer](#s3-visualizer)
- [Shell Script Executor](#shell-script-executor)
- [SSH Command Builder](#ssh-command-builder)
- [SSH Config Tools](#ssh-config-tools)
- [SSH Connection Test](#ssh-connection-test)
- [SSH File Browser](#ssh-file-browser)
- [SSH Host Files](#ssh-host-files)
- [SSH Key Inspector](#ssh-key-inspector)
- [SSH Multi-host Runner](#ssh-multi-host-runner)
- [Vector Viewer](#vector-viewer)

## Availability

Availability, nines and downtime budgets: from an outage list, from MTBF and MTTR, across parts in a chain or a fleet, and what an SLA credit comes to.

Everything that turns outages into a number and a number into an argument. Work out availability from a list of outages, see what downtime a target allows over any period, go between MTBF, MTTR and availability, put parts together in a chain or behind a spare, ask how much of a fleet is up at once, and work out the credit an SLA owes.

1. Pick the mode that matches what you already have: an outage list, a pair of MTBF and MTTR figures, a target, a set of parts, or a contract.
2. Type the figures in. Lengths of time are read as you would write them: 90m, 2h 15m, 1:30, 4h.
3. Read the downtime in hours and minutes next to the percentage. Nobody can feel the difference between 99.9% and 99.95%; everybody can feel the difference between 43 minutes and 21.

- Arithmetic on figures you already have. Nothing is measured, nothing is sent anywhere, and it works with no engine and no network.
- The sums are easy; the definitions are where SLA arguments come from. A month here is 30 days unless you type a number of hours instead, excluded time is taken out of the period rather than counted as uptime, and two outages that overlap in time count once.
- Availability is a share of time, not a promise about any particular hour. Five nines across a year still allows a five-minute outage in the middle of the one call that mattered.
- Every figure assumes the parts fail independently of each other. A shared teleport, a shared beam or one bad software release breaks that assumption, and the real figure is then worse than the arithmetic says. Anything shared belongs in the chain, not in the spares.

### From an outage list

Search name: `uptime-from-outages` · runs on the device · updates as you type

The month-end calculation. One outage a line, as a length or as a start and an end, and out comes the availability, how it sits against the target, how much of the downtime allowance is left, and the mean time to repair.

1. Paste the outages. A line is either a length (90m) or a start and an end (2026-01-03 14:00 to 2026-01-03 15:30). Anything after a # is a label.
2. Set the period, and put any agreed maintenance window in "Excluded" so it is taken out of the period rather than counted against you.
3. Set the target to whatever the contract says.

Example:

```
in:  2026-01-03 14:00 to 2026-01-03 15:30 # modem swap
45m # beam handover
2h
out: 99.41% over a 30-day month: 4h 15m down against a 3h 36m allowance, so a 99.5% target is missed by 39 minutes.
```

- Arithmetic on figures you already have. Nothing is measured, nothing is sent anywhere, and it works with no engine and no network.
- A line that cannot be read is listed rather than skipped quietly. A dropped row makes the availability look better than it was, which is the one error nobody catches.
- Outages written as a start and an end are merged where they overlap, so two systems failing in the same hour count as one hour. Rows written only as a length cannot be checked for overlap and are added as written.
- MTBF and MTTR from one period are rough. With three outages in a month the mean time between failures is an average of three numbers, and it will move a lot next month.

Input:

- Outages, one a line: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Over | One of: a day, a week, a month (30 days), a quarter (91 days), a year (365 days) | a month (30 days) |
| or this many hours | Use this for a period that is not on the list: a 31-day month, a maintenance window, or the hours actually flown rather than the hours on the calendar. Leave at 0 to use the choice above. Number, from 0 (h) | 0 h |
| Target | The availability the contract promises. 99.5% allows about 3 h 36 m a month; 99.9% allows about 43 minutes. Number, from 0 to 100 (%) | 99.5 % |
| Excluded from the period | Agreed maintenance windows and anything else the contract says does not count. It comes out of the period, so it is neither uptime nor downtime. Text. Accepts {{variables}}. |  |

### What a target allows

Search name: `downtime-budget` · runs on the device · updates as you type

The table everybody looks up, with the budget arithmetic attached. Gives the downtime a target allows over every period, how much of it is left after what has already gone wrong, and where the period lands if nothing else happens.

Example:

```
in:  99.9%, a month, 20m used
out: 43m 12s allowed, 23m 12s left — 46% of the budget gone.
```

- Arithmetic on figures you already have. Nothing is measured, nothing is sent anywhere, and it works with no engine and no network.
- A month is 30 days and a quarter is 91. A contract that says "calendar month" allows a few more minutes in a 31-day month: type the hours in to be exact.

| Option | What it does | Default |
|---|---|---|
| Target | The availability the contract promises. 99.5% allows about 3 h 36 m a month; 99.9% allows about 43 minutes. Number, from 0 to 100 (%) | 99.5 % |
| Over | One of: a day, a week, a month (30 days), a quarter (91 days), a year (365 days) | a month (30 days) |
| or this many hours | Use this for a period that is not on the list: a 31-day month, a maintenance window, or the hours actually flown rather than the hours on the calendar. Leave at 0 to use the choice above. Number, from 0 (h) | 0 h |
| Downtime already used | Optional. What has gone wrong so far this period, to see what is left. Text. Accepts {{variables}}. |  |

### From MTBF and MTTR

Search name: `mtbf-mttr` · runs on the device · updates as you type

For designing rather than reporting. Put in how long something runs between failures and how long a repair takes, and get the availability, the downtime a year and the number of failures to expect. It then says what you would have to change to reach a target: break less often, or repair faster.

Example:

```
in:  MTBF 2000h, MTTR 4h, target 99.9%
out: 99.80%, about 17h 29m down a year. To reach 99.9% either repair within 2 hours, or run 166 days between failures instead of 83.
```

- Arithmetic on figures you already have. Nothing is measured, nothing is sent anywhere, and it works with no engine and no network.
- Repair time means the whole outage, not the time with a spanner in hand: noticing, raising it, getting someone there, and the part arriving. On a vessel or an aircraft that last one is usually most of it, which is what makes a spare on board worth more than a more reliable box.
- A figure built from MTBF and MTTR is a long-run average. It says nothing about when the failures fall.

| Option | What it does | Default |
|---|---|---|
| Mean time between failures | How long it runs before it stops. Written as 2000h, 90d or 1y. Text. Accepts {{variables}}. | 2000h |
| Mean time to repair | How long an outage lasts, start to finish: noticing it, getting to it, and fixing it. Text. Accepts {{variables}}. | 4h |
| Target | The availability the contract promises. 99.5% allows about 3 h 36 m a month; 99.9% allows about 43 minutes. Number, from 0 to 100 (%) | 99.5 % |

### Parts in a chain, or a spare

Search name: `combine-parts` · runs on the device · updates as you type

What a whole path comes to. In a chain every part has to work at once, so the answer is always worse than the worst part — which is why an end-to-end figure disappoints people who only ever looked at the satellite. Behind a spare any one will do, so the answer is better than the best part, but only as far as the changeover is reliable.

1. One part a line: a name, a comma, then the availability. 99.9%, 0.999 and 2000h / 4h all work, the last meaning that MTBF and that repair time.
2. Choose whether they all have to work (a chain) or any one will do (a spare).
3. For a spare, set how often the changeover actually catches a failure. Leave it at 100% only if you have tested it.

Example:

```
in:  Antenna, 99.95%
Modem, 99.9%
Satellite, 99.99%
Teleport, 99.95%
Backhaul, 99.9%
out: Chained: 99.69%, about 27 hours a year. The two 99.9% parts account for most of it.
```

- Arithmetic on figures you already have. Nothing is measured, nothing is sent anywhere, and it works with no engine and no network.
- The changeover figure is an approximation, and it is stated as one: the gain a spare gives over the best single part is scaled by it. At 100% you get the textbook answer, at 0% the spare might as well not be there. A paper five nines becomes a real three nines on exactly this.
- Two parts that share a power supply, a beam or a software release do not fail independently, so a spare behind them buys less than this says. Put anything shared in the chain.

Input:

- Parts, one a line: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| How they are put together | One of: A chain: all of them have to work, A spare: any one of them will do | A chain: all of them have to work |
| Changeover catches | The share of failures the switch to the spare actually notices and handles. The failures it misses take everything down however many spares there are, which is why tested failover is worth more than another spare. Number, from 0 to 100 (%) | 95 % |

### How much of a fleet is up

Search name: `fleet-k-of-n` · runs on the device · updates as you type

A per-unit figure and a fleet figure sound nothing alike, and the gap catches people out. At 99.5% each, one aircraft is down about 44 hours a year — but across 50 aircraft, all 50 being up at once happens less than 78% of the time. This works out the whole distribution: how often at least k of n are working.

1. Put in the availability of one unit.
2. Put in how many there are, and how many have to be working.
3. Read the table for every other value of k.

Example:

```
in:  99.5% each, 50 units, at least 48 working
out: At least 48 of 50 up about 99.8% of the time; all 50 at once only about 78% of the time.
```

- Arithmetic on figures you already have. Nothing is measured, nothing is sent anywhere, and it works with no engine and no network.
- This assumes the units fail independently. A shared teleport, a shared beam, one bad software release or one weather system breaks that assumption badly, and the real figure is then much worse. Model the shared part as a chain in front of the fleet.
- Useful the other way round too: it says how many spares a quorum needs, and how many units can be in maintenance at once before the service promise breaks.

| Option | What it does | Default |
|---|---|---|
| Availability of one | 99.5%, 0.995, or a pair like 2000h / 4h. Text. Accepts {{variables}}. | 99.5% |
| How many there are | Number, from 1 to 200 | 50 |
| How many must be working | Number, from 0 to 200 | 48 |

### What the SLA owes

Search name: `sla-credit` · runs on the device · updates as you type

Put the contract's credit table in, put the measured availability in, and get the credit owed — with the money if you give the charge for the period. It also says how far off the next tier up you were, which is the number that decides whether an argument is worth having.

1. One tier a line: the availability, a comma, then the credit. "99.9, 10" reads as "below 99.9%, 10% of the fee back".
2. Put in the availability actually achieved, and the charge for the period if you want the money.

Example:

```
in:  99.9, 10
99.0, 25
95.0, 100
measured 99.4%
out: 10% credit: below the 99.9% tier but above 99.0%. On a 12,500 charge that is 1,250.
```

- Arithmetic on figures you already have. Nothing is measured, nothing is sent anywhere, and it works with no engine and no network.
- Where more than one tier applies the largest credit is the one owed. Adding them together is reading the table wrong, and it is a common mistake.
- Most contracts cap the credit at the charge for the period and require the customer to claim it within a set window. Neither is worked out here: check the wording.

Input:

- Credit tiers, one a line: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Availability achieved | Text. Accepts {{variables}}. | 99.4% |
| Charge for the period | Optional. Leave at 0 for the percentage alone. Number, from 0 | 0 |
| Currency | Text. Accepts {{variables}}. | USD |

## Code Executor

Run code with stdin, arguments and a time limit, and read stdout, stderr and the exit code. JavaScript runs inside the app; 15 languages run on this computer through the backend when their interpreter or compiler is installed; a Piston or Judge0 host from Connections runs whatever it has.

Runs a short program and shows what it printed, without setting up a project. Choose where it runs: inside the app (JavaScript, TypeScript, Python, Ruby, Lua and R), on this computer through the backend, or on a code execution server you have added in Connections.

1. Choose where to run in the first list: This app, This computer, or a host from Connections.
2. Choose the language. Languages the chosen place cannot run are marked "not available here".
3. Write the code. Under Input, add standard input, command line arguments and (for This computer) environment variables.
4. Set a time limit and choose Run, or press Ctrl/Cmd+Enter in the editor. The output shows stdout, stderr, the exit code (0 means success) and the time taken.

- This app: needs nothing. JavaScript runs in a Web Worker with the browser's JavaScript and network access, but no files and no Node.js modules. Read input with readline(); arguments are in the array args. TypeScript runs the same way once its types are removed (they are not checked).
- Python, Ruby, Lua and R also run inside the app, compiled to WebAssembly (Pyodide, ruby.wasm, wasmoon and webR) and downloaded from a CDN the first time; the browser keeps them. Python installs packages such as numpy and pandas when they are imported. Other languages (Go, Rust, C, C++, Java and the rest) run on this computer in the desktop app or VS Code, or on a Piston or Judge0 host.
- This computer: needs the Devvy backend running (by default at http://127.0.0.1:8001) and the language's command on the PATH of that machine: python3 or python; node, deno or bun; deno, bun, tsx or node for TypeScript; bash (on Windows: Git Bash, from Git for Windows); pwsh or powershell; go; rustc; cc; c++; java; ruby; php; perl; swift; lua; Rscript. The screen checks which are installed. Kotlin and C# run on a host only.
- This computer runs the code as your user with full access to your files and network. Only run code you trust. Other tools keep working while it runs; the time limit ends a program that runs too long.
- A host: add its API URL under Code execution hosts in Connections. It must be a Piston or Judge0 server (two open-source code-running services); the screen detects which and lists the languages it has. Your code, input and arguments are sent to that host.
- Host requests go through the Devvy backend's proxy when it runs, otherwise straight from the app, in which case the host must allow this app's origin (CORS).
- The time limit is 5 to 120 seconds. On This computer, Stop only stops waiting: a program that has started runs on until it ends or reaches the limit.
- Environment variables apply to This computer only, and are saved with the tab, so do not put secrets there.
- Each language keeps its own code in the tab. Starter replaces it with a hello-world example.

## Connections

Endpoints and credentials used by the DevOps, data and AI screens: LLM provider, Git repositories, Kafka, Filebeat, Vector, data sources, code execution hosts and S3 profiles. Tokens and passwords stay in memory unless you opt in or reference a secret variable; export and import leave secrets out.

The one place where you enter the addresses and credentials of the outside services other screens use. Add a connection here first; the Kafka, Filebeat, Vector, S3, Code Executor and Code Compare screens then offer it in their own lists. Data sources can be saved but no screen uses them in this build: Data Compare compares files and pasted tables only.

1. Choose a type on the left. The header says which screen uses it.
2. Choose Add connection (Add profile for S3), fill in the fields and choose Test to check it, then Save. The LLM provider is a single form with Save.
3. For a token, password or key, either type the value or enter a secret variable reference such as {{kafka_token}}.
4. Use "Open ..." in the header to go to the screen that uses the connection.

- What each type expects: Kafka, the URL of a Kafka REST Proxy (not a broker address); Filebeat, the Elasticsearch or OpenSearch URL; Vector, the address of Vector's API (api.enabled = true, port 8686 by default); Code execution hosts, a Piston or Judge0 server; S3 profiles, an access key ID, secret access key and region, plus an endpoint URL for LocalStack, MinIO or R2; Git repositories, the owner, repository name and API URL (https://api.github.com for GitHub) with a read token for private repositories; LLM provider, the API URL, model and API key.
- Token fields accept a bearer token, user:password for basic auth, or a value starting with "Bearer", "Basic" or "ApiKey", which is sent as written.
- Secrets you type are kept in memory and are gone when the app closes. To keep one, store it as a secret variable and enter {{name}} here, or turn on "Remember secrets on this device", which keeps typed secrets in the system keychain in the desktop app and the VS Code extension (on the web, in plain text in the storage of this browser).
- Any field accepts {{variables}}, filled in from the active environment when the connection is used. This lets one connection point at different servers per environment.
- Test sends one read-only request (for an LLM it lists models and sends no prompt). For most types it goes straight from the app with an 8-second limit, so it can fail because of CORS even though the screen itself works through the backend. The S3 test goes through the backend and needs it running.
- Export writes devvy-connections.json without typed secrets ({{variable}} references are kept). Import replaces all saved connections of each type found in the file and leaves other types alone.
- Connections are saved on this device and are shared by every tab.

Also found by searching for: AI Assistant (`ai-assistant`).

## Cron Manager

Write and check cron schedules: live validation, a plain-language description, the next run times in any time zone and presets. Keeps a list of jobs, which the Devvy engine runs on schedule on this computer (desktop app and VS Code) and keeps across restarts. Exports them as a crontab file to run them elsewhere.

Helps you write cron schedules and keep a list of jobs. Cron is the Unix scheduler; a cron expression such as "*/5 * * * *" says when a command should run. The screen checks the expression, says in words what it means and shows the next run times. With the Devvy engine (desktop app, VS Code) the jobs are saved by the engine and run on schedule; the list can also be exported as a crontab file.

1. Choose New job and give it a name.
2. Type the schedule, or pick one from Presets. The boxes under it show each field, and Next runs lists the next 8 times in the time zone chosen in the toolbar.
3. Enter the command the job should run, then choose Create job.
4. With the Devvy engine the job runs on schedule while Devvy is running; Run now starts it at once. To run the jobs on another machine instead, copy or download the list as crontab (top right) and install it there with crontab -e.

- "Next run" is when the schedule fires. The time zone in the toolbar only changes how times are displayed; a crontab installed elsewhere runs in the time zone of its machine.
- Where jobs are kept and run: the Devvy engine (desktop app, VS Code, or this website connected to Devvy on this computer) saves them in its SQLite database, so they survive restarts, and its scheduler runs them while Devvy is running: commands in a shell, workflows with Node.js. A run missed while the computer was off or asleep is made up once if it is within the grace window (an hour by default), otherwise it is recorded as missed. Scheduled, webhook and manual runs are all free. A backend that does not run schedules keeps the definitions only, and the screen says so. Without a backend, jobs are kept in this tab, marked "this tab only", and can be sent later.
- Five fields are minute, hour, day of month, month, day of week. Supported: * (any), lists with commas, ranges with -, steps with /, names such as MON or JAN, and @hourly, @daily, @weekly, @monthly, @yearly.
- Six fields (seconds first) and the Quartz extensions L, W, # and ? are understood and described, but standard crontab does not accept them, so such jobs are exported as comments.
- Disabled jobs are exported commented out.
- Deleting a job removes it from this tab and from the backend and cannot be undone.

## Docker UI

Manage the Docker daemon on this machine through the local backend: filter containers by state, start, stop, restart and remove them, read and search their logs, list, pull and remove images, and build an image from a Dockerfile.

_needs the backend_

Lists the containers and images of the Docker installation on the machine that runs the Devvy backend, and lets you start, stop and remove them, read container logs, pull images and build an image from a Dockerfile. Use it instead of typing docker commands for everyday checks.

1. Start the Devvy backend (by default at http://127.0.0.1:8001) and Docker itself (Docker Desktop, or the docker service on Linux). The screen opens on the Containers tab.
2. Filter by All, Running or Stopped, or type part of a name, image, ID or state. Use the row buttons to Start, Stop, Restart or Remove a container.
3. Click a container to open its logs beside the list. Turn on Follow to reload them every 3 seconds.
4. On the Images tab, type an image reference such as nginx:1.27 and choose Pull, or remove an image you no longer need.
5. On the Build tab, write a Dockerfile, set a name:tag and choose Build.

- What must be running: the Devvy backend, with the "docker" Python package installed in its environment, and a Docker daemon the backend can reach. If Docker uses a non-default socket (Colima, Rancher Desktop, Podman), start the backend with DOCKER_HOST pointing at it. On Linux the user that runs the backend must be in the docker group. The screen tells you which of these is missing.
- It manages the Docker of the backend's machine only. There is no field for a remote Docker host.
- Logs show the last 1,000 lines of a container. Follow reloads those lines; it is not a continuous stream.
- Pull and Build show nothing until they have finished, because the backend reports only at the end.
- Build sends the Dockerfile text alone, with no build context, so COPY and ADD of local files cannot work.
- Restart is a stop followed by a start. Remove kills a running container, and data that is not in a volume is lost. Removing an image is forced: all its tags go even when a container still uses it. Both ask for confirmation and cannot be undone.
- Auto-refresh reloads the lists every 5 seconds while the app is visible.
- Containers cannot be created or run from here; create them with docker run and refresh.

## Filebeat Viewer

Search Filebeat logs in Elasticsearch or OpenSearch from Connections: Lucene query, time range, field filters, histogram, columns, paging and export to NDJSON or CSV. Requests go through the local backend proxy when it runs, otherwise straight from the browser.

Searches logs stored in Elasticsearch or OpenSearch, which is where Filebeat (a log shipper) usually sends them. Use it to find log lines by text, time and field values when you do not have Kibana to hand.

1. Open Connections, choose Filebeat and add a connection with the Elasticsearch or OpenSearch URL, for example http://localhost:9200, and a token if security is on.
2. Pick the connection here. Check the index pattern (filebeat-* by default) and choose a time range.
3. Type a query and press Enter or Search. The query uses Lucene syntax: plain words, field:value, quotes for phrases, AND, OR and NOT, for example error AND host.name:"web-1".
4. Add field filters (is, is not, exists, does not exist), or open a row and use the magnifier buttons to filter on a value. Click a name in the Fields list to show it as a column.
5. Choose Load more for the next page, and download the loaded rows as NDJSON or CSV.

- What must be configured: the URL of the Elasticsearch or OpenSearch HTTP API (not Kibana, and not Filebeat itself), and an index pattern that matches your indices. It works with any index that has a time field, not only Filebeat's.
- Token forms: user:password for basic auth, "ApiKey <base64 key>" for an Elasticsearch API key, anything else is sent as a bearer token. Leave it empty when security is off.
- When the Devvy backend is running, requests go through its local proxy. When it is not, they go straight from the app, and the server must allow this app's origin (http.cors.enabled and http.cors.allow-origin in Elasticsearch).
- The time field is @timestamp. Indices without it cause shard failures and incomplete results; the screen warns when that happens.
- A page is 50 to 1,000 rows, and Load more stops at 10,000 loaded rows. Narrow the query or time range to reach older lines.
- The Fields list is built from the rows that are loaded, not from the index mapping, so a rare field may be missing until a row that has it is loaded.
- CSV export contains the time and the chosen columns (the message when none is chosen). NDJSON contains the full documents.
- Refresh repeats the search every 5 seconds to 1 minute and resets the list to the first page.
- The screen only reads. It never changes or deletes documents.

## Kafka Topic Viewer

Browse Kafka through a Confluent REST Proxy from Connections: topics, partitions with offsets, topic configuration and consumer groups; read messages from the newest, the beginning or an offset, follow a topic live, filter by text or JSONPath and export JSON, NDJSON or CSV. Can also produce (write) a record to a topic, after a confirmation that names the topic. Requests go through the local backend proxy when it runs, otherwise straight from the browser.

Looks inside a Kafka cluster (a system that stores streams of messages in named topics) without a command-line client. You can list topics, see their partitions and settings, read or follow messages, and check consumer groups (the applications reading a topic, and how far each has got). It is not read-only: Produce writes a record to the chosen topic.

1. Open Connections, choose Kafka and add a connection whose REST proxy URL points at a Confluent Kafka REST Proxy, for example http://localhost:8082. Add a token only if the proxy needs one.
2. Back here, pick the connection in the toolbar, then a topic on the left.
3. On Messages, choose where to start (Newest messages, Beginning or an Offset), a partition and a limit, then choose Read to fetch that many and stop, or Live tail to keep following until you stop it.
4. Narrow what is shown with Contains (text in the key, the value or both) or a JSONPath on the value. Click a row to see the whole key, value and headers.
5. Download what is shown as JSON, NDJSON or CSV from the header. Partitions, Config and Consumer groups are the other tabs.
6. To write a record, choose Produce on the Messages tab, enter an optional key and a value (JSON, or plain text), and choose "Produce 1 record to <topic>". A dialog names the topic, the partition and the connection and shows the record; nothing is sent until you confirm.

- What must be running: a Kafka REST Proxy (Confluent REST Proxy, or a compatible one such as Redpanda's) in front of the cluster. A broker address such as localhost:9092 does not work, because a browser cannot speak the Kafka protocol.
- When the Devvy backend is running, requests go through its local proxy. When it is not, they go straight from the app, and the REST Proxy must then allow this app's origin with CORS headers. If it does not, the screen cannot tell that apart from the proxy being down.
- The token field accepts a bearer token, user:password for basic auth, or a {{variable}}.
- Reading uses a temporary consumer that is removed afterwards. It commits no offsets, so it does not disturb real consumers.
- Limits: Read fetches at most 5,000 messages; the newest 5,000 are kept in memory during a live tail; the table lists the newest 500 of them, while exports include all that are loaded.
- Timestamps and headers appear only if the proxy returns them; many v2 proxies do not.
- Messages written with a Schema Registry (Avro, Protobuf, JSON Schema) are detected but not decoded: the raw bytes are shown as hex.
- Consumer groups need the proxy's v3 API. Lag (how many messages a group is behind) is available on Confluent Server only.
- Produce writes to the cluster. It adds one record to the topic, to the partition chosen in the toolbar or, with "all", to one Kafka picks. Every consumer of the topic receives the record and it cannot be removed afterwards, so check the connection and topic named in the confirmation, above all on a production cluster. Everything else on this screen only reads.
- Filters apply to the messages already loaded; they do not search the whole topic.

## Link & Transport Calculators

Bandwidth-delay product, TCP throughput (window, link and loss limits), window sizing, delay budgets, transfer times, protocol overhead per stack and IP fragmentation.

Calculators for sizing links and predicting what TCP and UDP will get out of them. Every formula is cited in the result hints and in the notes of each mode.

- Rates are in bits per second with decimal prefixes (1 Mbit/s = 1,000,000 bit/s). Sizes in bytes; kB and MB are decimal, KiB and MiB binary.
- For plain unit conversion between bit/s and byte/s use the Data rate mode of the Unit Converter.

### Bandwidth-delay product

Search name: `bandwidth-delay-product` · runs on the device · updates as you type

The bandwidth-delay product (BDP) is the amount of data a link holds in flight: rate × round-trip time. A TCP window (and the socket buffers behind it) smaller than the BDP cannot fill the link. It also gives the window scale shift needed (RFC 7323).

Example:

```
in:  44.21 Mbit/s (T3), 25 ms
out: BDP: 1,105,250 bits = 138,156 bytes
```

RFC 6349 Table 3.3.1.

- BDP = RTT × bottleneck bandwidth; minimum window = BDP / 8 (RFC 6349 3.3.1).
- Use the round trip including queuing delay under load if you know it, not only the idle ping time.

| Option | What it does | Default |
|---|---|---|
| Link rate | Number, from 0 | 1000 |
| Rate unit | One of: bit/s, kbit/s, Mbit/s, Gbit/s | Mbit/s |
| Round-trip time | Number, from 0 (ms) | 40 ms |

### TCP throughput

Search name: `tcp-throughput` · runs on the device · updates as you type

Predicts the throughput of one TCP connection as the smallest of three limits: the link (full-size segments after header overhead, RFC 6349 4.1.1), the window (window × 8 / RTT) and packet loss. Loss is shown with two published models: Mathis et al. 1997 (congestion avoidance only) and Padhye et al. 1998 (adds retransmission timeouts).

Example:

```
in:  100 Mbit/s Ethernet, MTU 1500, no loss, large window
out: Link limit: 94.9 Mbit/s (8,127 frames/s × 1,460 bytes)
```

RFC 6349 4.1.1.

- Mathis: BW = (MSS / RTT) × C / √p, with C = √(3/2) ≈ 1.22, or √(3/4) ≈ 0.87 with delayed ACKs. It models Reno-style congestion avoidance with random loss; it overestimates when timeouts are common.
- Padhye (PFTK) adds timeouts: B = min(Wmax/RTT, 1 / (RTT√(2bp/3) + T0·min(1, 3√(3bp/8))·p·(1 + 32p²))).
- Both models describe loss-based Reno/NewReno. CUBIC is faster on high-BDP paths at low loss, and BBR does not react to random loss the same way, so treat the loss limits as conservative for those.
- The link limit counts 38 bytes of Ethernet per frame (header, FCS, preamble, gap); choose No layer 2 for a link that is rated at layer 3.

| Option | What it does | Default |
|---|---|---|
| Link rate | Number, from 0 | 100 |
| Rate unit | One of: bit/s, kbit/s, Mbit/s, Gbit/s | Mbit/s |
| Round-trip time | Number, from 0 (ms) | 50 ms |
| Packet loss | Number, from 0 to 100 (%) | 0.1 % |
| MTU | Number, from 68 (bytes) | 1500 bytes |
| Receive window | Number, from 0 | 4 |
| Window unit | One of: bytes, KiB, MiB, kB, MB | MiB |
| IP version | One of: IPv4, IPv6 | IPv4 |
| TCP timestamps (12 more bytes per segment) | On or off | Off |
| Delayed ACKs (b = 2) | On or off | Off |
| Retransmission timeout T0 | RFC 6298 sets a minimum of 1 s; Linux uses 200 ms. Number, from 1 (ms) | 1000 ms |
| Layer 2 | One of: Ethernet (38 bytes per frame on the wire), No layer 2 (rate is at layer 3) | Ethernet (38 bytes per frame on the wire) |

### Window for a target rate

Search name: `tcp-window-size` · runs on the device · updates as you type

Works out the TCP window (and so the socket buffer) one connection needs to reach a target rate at a given round-trip time, the window scale shift, and the highest loss rate at which a Reno-style connection could still reach it (Mathis).

Example:

```
in:  100 Mbit/s target, 600 ms (geostationary satellite)
out: Window needed: 7.5 MB
```

- Window = rate × RTT / 8 (RFC 6349 3.3.1).
- Both ends must allow the window: the receiver advertises it, the sender needs as much send buffer.

| Option | What it does | Default |
|---|---|---|
| Target rate | Number, from 0 | 100 |
| Rate unit | One of: bit/s, kbit/s, Mbit/s, Gbit/s | Mbit/s |
| Round-trip time | Number, from 0 (ms) | 600 ms |
| MSS | Number, from 1 (bytes) | 1460 bytes |

### Delay budget

Search name: `network-delay` · runs on the device · updates as you type

Adds up the parts of one-way delay: serialisation (putting the bits on each link), propagation (distance at the speed of the medium), queuing (bytes waiting ahead) and processing per hop.

Example:

```
in:  1500 bytes, 10 Mbit/s, 1000 km of fibre
out: Serialisation 1.2 ms, propagation 4.9 ms
```

- Serialisation = size × 8 / rate; propagation = distance / (velocity factor × c); queuing = bytes ahead × 8 / rate.
- Each link is store-and-forward, so serialisation is counted once per link. All links are taken at the same rate.
- Light in standard single-mode fibre travels at about c / 1.468, close to 4.9 µs per km.

| Option | What it does | Default |
|---|---|---|
| Packet size | Number, from 1 (bytes) | 1500 bytes |
| Link rate | Number, from 0 | 10 |
| Rate unit | One of: bit/s, kbit/s, Mbit/s, Gbit/s | Mbit/s |
| Distance | Number, from 0 (km) | 1000 km |
| Medium | One of: Optical fibre (c / 1.468), Twisted pair (0.64 c), Coax (0.66 c), Radio or free space (c), Custom velocity factor | Optical fibre (c / 1.468) |
| Velocity factor | Number, from 0.01 to 1 | 0.67 |
| Bytes queued ahead | Number, from 0 (bytes) | 0 bytes |
| Links (store-and-forward) | Number, from 1 | 1 |
| Processing per hop | Number, from 0 (µs) | 0 µs |

### Transfer time

Search name: `transfer-time` · runs on the device · updates as you type

Estimates how long a file takes to transfer: the time at the steady rate (link rate × protocol efficiency, or the window limit), plus connection set-up round trips and TCP slow start from an initial window of 10 segments. It assumes no loss.

Example:

```
in:  100 MB at 94.9 Mbit/s goodput
out: About 8.4 s at the steady rate
```

RFC 6349 4.1.2 uses the same "ideal transfer time".

- Efficiency is the share of the link rate that carries your data. Full-size TCP/IPv4 over Ethernet is 94.9 % (1460 / 1538); work out other stacks with Protocol overhead.
- Slow start adds about log2(BDP / initial window) round trips; on long paths it dominates small transfers.
- Loss slows TCP further; use TCP throughput for a loss-limited rate and put it in as the link rate with 100 % efficiency.

| Option | What it does | Default |
|---|---|---|
| File size | Number, from 0 | 1 |
| Size unit | One of: bytes, kB, MB, GB, TB, KiB, MiB, GiB, TiB | GB |
| Link rate | Number, from 0 | 100 |
| Rate unit | One of: bit/s, kbit/s, Mbit/s, Gbit/s | Mbit/s |
| Round-trip time | Number, from 0 (ms) | 50 ms |
| Protocol efficiency | Number, from 1 to 100 (%) | 94.9 % |
| Window limit (0 for none) | Number, from 0 (KiB) | 0 KiB |
| Connection set-up | One of: None (already connected), TCP handshake (1 RTT), TCP + TLS 1.3 (2 RTT), TCP + TLS 1.2 (3 RTT) | TCP + TLS 1.3 (2 RTT) |

### Protocol overhead and MTU

Search name: `protocol-overhead` · runs on the device · updates as you type

Builds a packet through a stack of protocols, outermost first, and shows what each layer adds, the largest payload (the MSS to clamp to) that fits the link MTU, the tunnel MTU, and the efficiency and goodput at full size and for a payload size you choose. IPsec and WireGuard padding is worked out per packet.

1. Pick a preset, or Custom and type the layers outermost first: eth vlan ipv4 udp gtpu ipv4 tcp.
2. Set the MTU of the outer link (1500 for standard Ethernet) and its rate.
3. Read the largest payload (MSS), the inner MTU and the efficiency.

Example:

```
in:  eth ipv4 udp vxlan ethi ipv4 tcp, MTU 1500
out: Largest payload: 1410 bytes; inner MTU 1450 (VXLAN adds 50 bytes, RFC 7348)
```

- Layers: eth, vlan, qinq, mpls, pppoe, ipv4, ipv6, udp, tcp, tcpts, gre, grekey, vxlan, ethi (inner Ethernet without FCS), gtpu, gtpu5g, esp-gcm, esp-cbc-sha1, esp-cbc-sha256, wireguard.
- The MTU counts from the first layer inside the Ethernet header: VLAN tags make the frame longer, MPLS labels and PPPoE eat into the 1500 bytes.
- IPsec tunnel mode is "ipv4 esp-gcm ipv4": put the outer IP header in the stack yourself. Add "udp" before ESP for NAT traversal (RFC 3948).
- IP options, IPv6 extension headers and TCP options other than timestamps are not counted.

| Option | What it does | Default |
|---|---|---|
| Stack | One of: TCP / IPv4 / Ethernet, TCP with timestamps / IPv4 / Ethernet, TCP / IPv6 / Ethernet, UDP / IPv4 / VLAN / Ethernet, GTP-U tunnel (4G S1-U, S5), GTP-U tunnel (5G N3) with PDU session container, VXLAN, IPsec tunnel, AES-GCM, IPsec tunnel with NAT traversal, IPsec tunnel, AES-CBC + SHA-1, GRE, WireGuard, MPLS L3VPN (two labels), PPPoE, Custom | GTP-U tunnel (4G S1-U, S5) |
| Layers, outermost first | Text. Accepts {{variables}}. | eth vlan ipv4 udp gtpu ipv4 tcp |
| Link MTU | Number, from 68 (bytes) | 1500 bytes |
| Link rate | Number, from 0 | 1 |
| Rate unit | One of: bit/s, kbit/s, Mbit/s, Gbit/s | Gbit/s |
| Also show for payload size | Number, from 0 (bytes) | 200 bytes |
| Count Ethernet preamble and gap (20 bytes) | On or off | On |

### IP fragmentation

Search name: `ip-fragmentation` · runs on the device · updates as you type

Splits a packet into the fragments a router (IPv4) or the sender (IPv6) would make for a smaller MTU, with the fragment offset in 8-byte units, each length and the More Fragments flag.

Example:

```
in:  IPv4, 4000-byte packet (20-byte header), MTU 1500
out: 3 fragments: 1500 (offset 0), 1500 (offset 185), 1040 (offset 370)
```

- Every fragment but the last carries a multiple of 8 data bytes (RFC 791 3.2; RFC 8200 4.5).
- IPv4 with Don't Fragment set is dropped and the sender is told the next-hop MTU (RFC 1191).
- IPv6 fragments carry an 8-byte Fragment header; routers never fragment IPv6.
- IPv4 options are assumed to be copied into every fragment.

| Option | What it does | Default |
|---|---|---|
| IP version | One of: IPv4, IPv6 | IPv4 |
| Packet total length | Number, from 21 (bytes) | 4000 bytes |
| MTU | Number, from 68 (bytes) | 1500 bytes |
| IPv4 header length | Number, from 20 to 60 (bytes) | 20 bytes |
| Unfragmentable extension headers | Number, from 0 (bytes) | 0 bytes |
| Don't Fragment set | On or off | Off |

## Network Diagnostics

Ping, traceroute, DNS lookup, TCP port check, TLS certificate check and the network interfaces of this computer.

_needs the backend_

Everyday network checks run from your own computer, with the results parsed into tables and charts: reachability and latency, the path, name resolution, whether a port is open, and what certificate a server presents.

- Runs from this computer through the Devvy engine, in the desktop app or VS Code. It is never available on the public website, nor to websites connected to the engine.
- Host names are checked before anything runs (letters, digits, dashes and dots, or an IP address), and the programs are started without a shell, so nothing typed here can run as a command.
- Checks are rate limited (for example 20 pings and 6 traceroutes a minute) and every check has a time limit.
- ping and traceroute use the programs installed on this computer (on Linux, traceroute may need installing).

### Ping

Search name: `ping-host` · runs on the Devvy engine · press Run

Runs the system ping and parses its output: round-trip time per reply, jitter and loss, as in Ping Output Parser.

- Runs from this computer through the Devvy engine, in the desktop app or VS Code. It is never available on the public website, nor to websites connected to the engine.
- Some hosts and firewalls drop ICMP echo: no reply is not proof that a host is down. Try the TCP port check.

| Option | What it does | Default |
|---|---|---|
| Host | Text. Accepts {{variables}}. | example.com |
| Pings | Number, from 1 to 50 | 10 |
| IP version | One of: Either, IPv4, IPv6 | Either |

### Traceroute

Search name: `traceroute-host` · runs on the Devvy engine · press Run

Runs traceroute (tracert on Windows) and parses it into a table and chart of hops.

- Runs from this computer through the Devvy engine, in the desktop app or VS Code. It is never available on the public website, nor to websites connected to the engine.
- Routers often rate-limit or drop the replies traceroute relies on; a "*" hop, or a slow hop followed by fast ones, usually is not a problem on the path.

| Option | What it does | Default |
|---|---|---|
| Host | Text. Accepts {{variables}}. | example.com |
| Maximum hops | Number, from 1 to 64 | 30 |
| IP version | One of: Either, IPv4, IPv6 | Either |

### DNS lookup

Search name: `dns-lookup` · runs on the Devvy engine · press Run

Asks DNS for records of one type, like dig. Choose a server to compare what different resolvers answer. PTR takes an IP address and looks up its reverse name.

- Runs from this computer through the Devvy engine, in the desktop app or VS Code. It is never available on the public website, nor to websites connected to the engine.

| Option | What it does | Default |
|---|---|---|
| Name | Text. Accepts {{variables}}. | example.com |
| Record type | One of: A, AAAA, CNAME, MX, NS, TXT, SOA, PTR, SRV, CAA, DS, DNSKEY, HTTPS, SVCB, TLSA, NAPTR | A |
| DNS server (optional IP address) | Text. Accepts {{variables}}. |  |

### TCP port check

Search name: `tcp-port-check` · runs on the Devvy engine · press Run

Opens one TCP connection and closes it. "Refused" means the host answered but nothing listens; "timed out" usually means a firewall drops the packets.

- Runs from this computer through the Devvy engine, in the desktop app or VS Code. It is never available on the public website, nor to websites connected to the engine.
- One port per check: this is not a port scanner.

| Option | What it does | Default |
|---|---|---|
| Host | Text. Accepts {{variables}}. | example.com |
| Port | Number, from 1 to 65535 | 443 |
| Time limit | Number, from 0.5 to 30 (s) | 5 s |

### TLS certificate check

Search name: `tls-certificate-check` · runs on the Devvy engine · press Run

Connects with TLS, checks the certificate against this computer's trusted roots and the host name, and shows it even when it is not trusted, with the reason.

- Runs from this computer through the Devvy engine, in the desktop app or VS Code. It is never available on the public website, nor to websites connected to the engine.
- Server name (SNI) lets you ask for another name's certificate on the same address.

| Option | What it does | Default |
|---|---|---|
| Host | Text. Accepts {{variables}}. | example.com |
| Port | Number, from 1 to 65535 | 443 |
| Server name (SNI, optional) | Text. Accepts {{variables}}. |  |

### Network interfaces

Search name: `network-interfaces` · runs on the Devvy engine · press Run

Lists the interfaces of this computer, like ip address, ifconfig or ipconfig.

- Runs from this computer through the Devvy engine, in the desktop app or VS Code. It is never available on the public website, nor to websites connected to the engine.
- Speed and state need the psutil package in the engine; without it on Linux the list comes from "ip -j address".

## Network Simulators

Queueing delay at a link (M/M/1, M/D/1, M/M/1/K), a time-step simulation of TCP or UDP through a bottleneck, and tc/netem impairment commands.

Model a link before you build or test it: what queuing adds at a given load, how TCP behaves through a bottleneck with a given buffer, loss and delay, and the commands to reproduce those conditions on a test machine.

- Results here are models, not measurements. Each mode states its assumptions.
- The impairment builder only writes commands for you to review and run; nothing is executed.

### Queueing delay

Search name: `queue-calculator` · runs on the device · updates as you type

Treats a link as a single server queue: packets arrive at random (Poisson) and are sent one at a time. M/M/1 assumes random packet sizes, M/D/1 fixed sizes (it halves the queue wait), and M/M/1/K adds a buffer of K packets to give the loss rate.

Example:

```
in:  λ = 8 packets/s, μ = 10 packets/s
out: ρ = 0.8; M/M/1: W = 0.5 s, Lq = 3.2; M/D/1: Wq = 0.2 s, Lq = 1.6
```

Kleinrock, Queueing Systems Vol. 1 (1975), ch. 3; Pollaczek-Khinchine mean-value formula.

- M/M/1: W = 1/(μ − λ), Wq = ρ/(μ − λ), Lq = ρ²/(1 − ρ).
- M/D/1 (Pollaczek-Khinchine, zero service variance): Wq = ρ/(2μ(1 − ρ)), Lq = ρ²/(2(1 − ρ)).
- M/M/1/K blocking: P_K = (1 − ρ)ρ^K / (1 − ρ^(K+1)), with K counting the packet being sent.
- Real traffic is burstier than Poisson (self-similar), so these are lower bounds for delay at a given average load.

| Option | What it does | Default |
|---|---|---|
| Link rate | Number, from 0 | 10 |
| Rate unit | One of: kbit/s, Mbit/s, Gbit/s | Mbit/s |
| Mean packet size | Number, from 1 (bytes) | 1000 bytes |
| Load given as | One of: Offered rate, Packets per second | Offered rate |
| Offered load | Number, from 0 | 8 |
| Rate unit | One of: kbit/s, Mbit/s, Gbit/s | Mbit/s |
| Arrival rate | Number, from 0 (packets/s) | 1000 packets/s |
| Buffer (for M/M/1/K) | Number, from 1 (packets) | 50 packets |

### Bottleneck simulation

Search name: `bottleneck-simulator` · runs on the device · press Run

A discrete-event simulation of traffic through one bottleneck: a FIFO buffer drained at the link rate, a fixed base round-trip time, random loss and jitter after the queue. TCP flows use Reno-style congestion control (slow start, halving on loss, timeouts per RFC 6298). It shows bufferbloat, the effect of loss on long paths and how buffer size trades delay for throughput.

Example:

```
in:  20 Mbit/s, 600 ms RTT, 0.1 % loss, 1 flow
out: Goodput well below 20 Mbit/s, limited by loss (compare the Mathis line)
```

- The model: 1500-byte packets (1460 bytes of payload), drop-tail buffer, loss detected when three later packets are acknowledged (like SACK), RTO with a 200 ms floor. No delayed ACKs, no pacing.
- It is Reno-like, not CUBIC or BBR, so it is pessimistic on high-BDP paths. Use it to compare settings, not to predict a figure.
- The run is repeatable: the same seed gives the same result. Change the seed to see the spread.
- Runs are capped at about 3 million packets.

| Option | What it does | Default |
|---|---|---|
| Bottleneck rate | Number, from 0 | 20 |
| Rate unit | One of: kbit/s, Mbit/s, Gbit/s | Mbit/s |
| Base round-trip time | Number, from 0 (ms) | 600 ms |
| Random loss | Number, from 0 to 100 (%) | 0.1 % |
| Jitter (σ, one way) | Number, from 0 (ms) | 0 ms |
| Buffer | Number, from 0 | 100 |
| Buffer unit | One of: packets, ms at the link rate | packets |
| Traffic | One of: TCP (Reno-style), UDP at a fixed rate | TCP (Reno-style) |
| TCP flows | Number, from 1 to 16 | 1 |
| Receive window (0 = unlimited) | Number, from 0 (KiB) | 0 KiB |
| UDP send rate | Number, from 0 | 25 |
| Rate unit | One of: kbit/s, Mbit/s, Gbit/s | Mbit/s |
| Duration | Number, from 0.1 (s) | 60 s |
| Let jitter reorder packets | On or off | Off |
| Random seed | Number, from 1 | 1 |

### Impairment profile (tc/netem)

Search name: `netem-builder` · runs on the device · updates as you type

Writes the tc commands to make a Linux interface behave like a slower or worse link, optionally only for traffic to one address or port, in either direction (ingress goes through an ifb device). Also gives the nearest macOS dummynet commands and settings for clumsy and NetLimiter on Windows. The commands are text for you to review: nothing is run.

Example:

```
in:  eth0, 300 ms ± 10 ms, 0.5 % loss, 10 Mbit/s
out: tc qdisc replace dev eth0 root netem delay 300ms 10ms distribution normal loss random 0.5% rate 10000kbit limit …
```

- Syntax per tc-netem(8). netem delays only outgoing packets; for incoming traffic the commands redirect it through ifb0.
- netem's queue limit defaults to 1000 packets, which drops traffic once rate × delay needs more; the limit here is worked out from the line rate.
- Correlation in netem is a simple autocorrelation and does not give a true burst-loss model; for Gilbert-Elliott loss use "loss gemodel" by hand.
- Typical figures for satellite and cellular paths vary widely by system and load; enter your own measurements.

| Option | What it does | Default |
|---|---|---|
| Interface | Text. Accepts {{variables}}. | eth0 |
| Direction | One of: Outgoing, Incoming (via ifb), Both | Outgoing |
| Only traffic to (address or prefix, optional) | Text. Accepts {{variables}}. |  |
| Only this destination port (optional) | Number, from 0 to 65535 | 0 |
| Delay | Number, from 0 (ms) | 300 ms |
| Jitter | Number, from 0 (ms) | 10 ms |
| Delay correlation | Number, from 0 to 100 (%) | 0 % |
| Jitter distribution | One of: Normal, Pareto, Pareto-normal, Uniform | Normal |
| Loss | Number, from 0 to 100 (%) | 0.5 % |
| Loss correlation | Number, from 0 to 100 (%) | 0 % |
| Duplication | Number, from 0 to 100 (%) | 0 % |
| Reordering | Number, from 0 to 100 (%) | 0 % |
| Reorder correlation | Number, from 0 to 100 (%) | 0 % |
| Corruption | Number, from 0 to 100 (%) | 0 % |
| Rate limit (0 = none) | Number, from 0 (Mbit/s) | 10 Mbit/s |
| Interface line rate (for the queue limit) | Number, from 1 (Mbit/s) | 1000 Mbit/s |

## Network Test Results

Turn ping, traceroute, tracert, mtr and iperf3 output into latency, jitter, loss and throughput statistics with charts.

### Ping output

Search name: `ping-output-parser` · runs on the device · updates as you type

Reads the output of ping as printed by Linux, macOS or Windows and works out loss, the longest run of losses, minimum, average, maximum, standard deviation, percentiles and two kinds of jitter, with a chart of every probe. Losses are found from gaps in the sequence numbers too, so plain Linux output (which prints nothing for a lost reply) works.

- Jitter (mean delay variation) is the mean absolute difference between consecutive replies (RFC 3393 delay variation between neighbours). The RFC 3550 figure is the smoothed estimator RTP receivers report: J += (|D| − J)/16.
- Standard deviation is the population form, which is what ping's mdev and stddev report, so the numbers can be compared.
- Windows prints "time<1ms" for fast replies; those count as 0.5 ms.
- Linux -D timestamps and -O "no answer yet" lines are understood. English output only.

Input:

- Output of ping: text. Type, paste, drop a file or open one.

### Traceroute output

Search name: `traceroute-parser` · runs on the device · updates as you type

Reads traceroute (Linux, macOS) or tracert (Windows) output into a table of hops with each hop's addresses, lost probes and delays, a chart of delay by hop, the biggest step in delay along the path, and a warning for loss that does not continue to later hops.

- A hop that loses probes while later hops do not is usually a router that limits the ICMP replies it sends, not a problem on the path.
- When different routers answer at one hop (load balancing), all are listed.
- !H, !N, !X and similar marks are kept in Notes.

Input:

- Output of traceroute or tracert: text. Type, paste, drop a file or open one.

### mtr report

Search name: `mtr-parser` · runs on the device · updates as you type

Reads an mtr report (mtr -r or -rw), mtr --csv or mtr --json and shows the loss and delay to the destination, where persistent loss starts, hops whose loss does not carry on (ICMP rate limiting), and charts of delay and loss by hop.

- Only loss that continues to the last hop affects traffic. Loss at one middle hop alone is that router deprioritising replies to probes.
- WinMTR and pathping output are not read.

Input:

- mtr output: text. Type, paste, drop a file or open one.

### iperf3 results

Search name: `iperf3-reader` · runs on the device · updates as you type

Reads the JSON that iperf3 writes with -J (or --json-stream) and shows the sent and received rates, retransmissions or UDP loss and jitter, CPU use, how steady the rate was, and charts per interval: throughput per stream, TCP retransmissions, the sender's smoothed RTT and congestion window, or UDP jitter and loss.

1. Run the test with -J, for example: iperf3 -c server -t 30 -J > result.json
2. Paste the file's contents.

- The received rate is what arrived; on TCP it is the one to quote. On long-delay links the received figure covers a slightly longer time than the sent one.
- Omitted (warm-up, -O) intervals are listed but left out of the statistics.
- RTT and congestion window come from the sender's TCP_INFO: they are only present when the sending side ran on Linux (or another OS that reports them).

Input:

- iperf3 JSON: text (json). Type, paste, drop a file or open one.

## Packet & Checksum Tools

Decode packet headers from hex (Ethernet, VLAN, MPLS, IPv4, IPv6, TCP, UDP, ICMP, GRE, GTP-U, VXLAN, DNS), Internet checksums, CRC-8/16/32 variants and MAC address formatting.

### Packet header decoder

Search name: `packet-decoder` · runs on the device · updates as you type

Decodes a packet pasted as hex, layer by layer: Ethernet, 802.1Q/802.1ad VLAN tags, MPLS, PPPoE, ARP, IPv4, IPv6 with extension headers, ICMP, ICMPv6, TCP with options, UDP, GRE, GTP-U (with extension headers such as the 5G PDU session container), VXLAN, DNS, and the first line of HTTP or a TLS ClientHello server name. IPv4, TCP, UDP and ICMP checksums are verified.

1. Paste the bytes: plain hex, 0x lists, or a Wireshark, xxd or tcpdump -X dump (offsets and the ASCII column are ignored).
2. Leave "Starts with" on Detect, or say whether the bytes start at Ethernet or IP.
3. Read the fields; a value marked "(check)" is unusual or wrong.

- Tunnels are followed: UDP 2152 is read as GTP-U, UDP 4789 and 8472 as VXLAN, and GRE by its protocol type.
- Packets captured on the sending host often have wrong TCP and UDP checksums: the network card fills them in later (checksum offload).
- Decoding is by the field layouts in the RFCs and 3GPP TS 29.281; it does not need the rest of the conversation.

Input:

- Packet bytes in hex: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Starts with | One of: Detect, Ethernet, IP (v4 or v6), Linux cooked capture | Detect |

### Internet checksum

Search name: `internet-checksum` · runs on the device · updates as you type

Computes the 16-bit Internet checksum (RFC 1071) that IPv4, ICMP, TCP and UDP use, over the bytes you paste. If the bytes are a whole packet, every checksum in it is verified too, TCP and UDP with their pseudo-headers.

Example:

```
in:  45 00 00 73 00 00 40 00 40 11 00 00 c0 a8 00 01 c0 a8 00 c7
out: Checksum: 0xb861
```

- To compute a header's checksum, paste it with the checksum field set to 00 00. Pasting a header with its checksum in gives a sum of 0xFFFF when it is correct.
- An odd number of bytes is padded with a zero byte, as the RFC says.

Input:

- Bytes in hex: text. Type, paste, drop a file or open one.

### CRC calculator

Search name: `crc-calculator` · runs on the device · updates as you type

Computes cyclic redundancy checks of text or hex bytes with the named algorithms of the reveng CRC catalogue (CRC-32 as in Ethernet, CRC-32C, the CRC-16 family including CCITT, Modbus and X.25, several CRC-8s), or with your own width, polynomial, initial value, reflection and final XOR.

Example:

```
in:  123456789
out: CRC-32 0xCBF43926, CRC-16/MODBUS 0x4B37, CRC-16/IBM-3740 0x29B1
```

- Every algorithm's check value (its CRC of the text 123456789) matches the catalogue; the tests confirm each one.
- Many algorithms share a name: "CRC-16-CCITT" may mean IBM-3740 (init FFFF), XMODEM (init 0) or KERMIT (reflected). Compare check values to be sure.
- Text is read as UTF-8. Choose "Hex bytes" for binary data.

Input:

- Data: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Data is | One of: Text (UTF-8), Hex bytes | Text (UTF-8) |
| Algorithm | One of: All of the list, CRC-32 (Ethernet, zip), CRC-32C (SCTP, iSCSI), CRC-32/BZIP2, CRC-32/MPEG-2, CRC-32/CKSUM (POSIX), CRC-24/OPENPGP, CRC-16/IBM-3740 (CCITT-FALSE), CRC-16/XMODEM, CRC-16/KERMIT, CRC-16/IBM-SDLC (X-25, HDLC), CRC-16/ARC, CRC-16/MODBUS, CRC-16/USB, CRC-16/DNP, CRC-8/SMBUS, CRC-8/I-432-1 (ATM HEC), CRC-8/MAXIM-DOW, CRC-8/AUTOSAR, Custom parameters | All of the list |
| Width | Number, from 1 to 32 (bits) | 16 bits |
| Polynomial (hex) | Text. Accepts {{variables}}. | 1021 |
| Initial value (hex) | Text. Accepts {{variables}}. | FFFF |
| Final XOR (hex) | Text. Accepts {{variables}}. | 0 |
| Reflect input | On or off | Off |
| Reflect output | On or off | Off |

### MAC address formatter

Search name: `mac-address-tools` · runs on the device · updates as you type

Reads MAC addresses in any common notation, one per line, and writes them in the form you choose (colons, hyphens, Cisco dots or bare hex). For each it says whether it is unicast or multicast, universally or locally administered (randomised addresses on phones and laptops are local), which reserved block it is in, its OUI, and its IPv6 EUI-64 link-local address.

- No vendor lookup: the IEEE OUI registry is published without a licence that allows bundling it here, so the OUI is shown but not named. Look it up at the IEEE registry search.
- The I/G bit (multicast) and U/L bit (local) are the two low bits of the first byte (IEEE Std 802-2014).

Input:

- MAC addresses, one per line: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Write as | One of: 00:1a:2b:3c:4d:5e, 00-1a-2b-3c-4d-5e, 001a.2b3c.4d5e (Cisco), 001a2b3c4d5e | 00:1a:2b:3c:4d:5e |
| Upper case | On or off | Off |

## Packet Capture Viewer

Open a pcap or pcapng capture in the browser: packet list, conversations, protocol breakdown, throughput over time and TCP retransmission hints, with CSV export.

Search name: `pcap-viewer` · runs on the device · updates as you type

Reads a capture made with tcpdump, Wireshark, dumpcap or tshark, on this device: nothing is uploaded and nothing is captured. It lists the packets with their decoded headers, the conversations with bytes and rates each way, the protocol mix, the throughput of the largest conversations over time, and TCP hints: retransmissions, out-of-order segments, gaps, duplicate ACKs and zero windows.

1. Choose a .pcap, .pcapng or .cap file.
2. Narrow it with a filter if you like, such as: tcp port 443, host 10.0.0.5, udp not dns, gtp.
3. Use the tabs; each table exports to CSV.

- Reads Ethernet, raw IP, Linux cooked (v1 and v2) and loopback captures; decodes VLAN, MPLS, PPPoE, IPv4, IPv6, TCP, UDP, ICMP, GRE, GTP-U, VXLAN, DNS, HTTP request lines and TLS server names. Tunnelled traffic is grouped by its inner addresses.
- Up to 512 MB and 2 million packets; the packet table shows the first 2,000 rows on screen and exports up to 200,000.
- The filter is a small subset of capture-filter words, all of which must match: tcp, udp, icmp, icmpv6, arp, dns, http, tls, gre, esp, gtp, vxlan, vlan, mpls, ipv4, ipv6, host X, src X, dst X, port N, net A.B.C.D/N, and "not" before any of them. It is not the full Wireshark display filter language.
- TCP hints are heuristics like Wireshark's: a segment below the highest sequence seen is a retransmission, unless it fills a gap within the handshake RTT (or 3 ms), when it is out of order. Where the capture was taken matters: a gap means data was lost before the capture point, or the capture itself dropped packets.
- Checksums wrong only on one host's outgoing packets are usually checksum offload, not a fault.

Input:

- File: one file (.pcap, .pcapng, .cap, .dmp, application/vnd.tcpdump.pcap). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Filter | Words that must all match: tcp, udp, dns, gtp, host X, port N, net 10.0.0.0/8, not arp. Text. Accepts {{variables}}. |  |
| Throughput bin | One of: Automatic, 1 ms, 10 ms, 100 ms, 1 s, 10 s | Automatic |

## RF & Satellite Link

Free-space path loss, satellite link budgets (EIRP, G/T, C/N0, Eb/N0, margin), slant range and delay for GEO, MEO and LEO, LEO Doppler, and dB / dBm arithmetic.

Radio and satellite link basics for planning connectivity. Each mode names its formula. Geometry uses a spherical Earth of radius 6378.137 km (WGS 84 equatorial) and circular orbits.

- Rain fade is not modelled: an exact ITU-R P.618 / P.837 / P.838 calculation needs rain-rate maps and coefficient tables that are not bundled. Enter the rain attenuation for your site and availability target as a loss in the link budget.
- Atmospheric gas absorption (ITU-R P.676) is likewise an input, not a model.

### Free-space path loss

Search name: `free-space-path-loss` · runs on the device · updates as you type

Free-space path loss (FSPL) is the spreading loss between two isotropic antennas with nothing in the way: 20·log10(4π·d·f / c). Every radio and satellite budget starts from it.

Example:

```
in:  2.4 GHz, 1 km
out: 100.05 dB
```

- ITU-R P.525 gives it as 32.45 + 20·log10(f MHz) + 20·log10(d km); this uses the exact constant.
- Real paths add terrain, clutter, gases and rain; FSPL is the floor, not the answer.

| Option | What it does | Default |
|---|---|---|
| Frequency | Number, from 0 | 2.4 |
| Frequency unit | One of: kHz, MHz, GHz | GHz |
| Distance | Number, from 0 | 1 |
| Distance unit | One of: m, km, miles, nautical miles | km |

### Link budget

Search name: `satellite-link-budget` · runs on the device · updates as you type

A link budget adds up the gains and losses from transmitter to receiver to see whether a link closes: C/N0 = EIRP − path loss − other losses + G/T − k, then Eb/N0 = C/N0 − 10·log10(bit rate) and margin = Eb/N0 − the Eb/N0 your modulation and coding need.

1. Give the frequency and the path: a distance, or an orbit and elevation.
2. Give the EIRP, or the transmit power and antenna.
3. Give the receive G/T, or the antenna and system noise temperature.
4. Enter the data rate and the Eb/N0 your modem needs (from its datasheet, for the target error rate).

- k = 1.380649e-23 J/K is −228.6 dBW/K/Hz.
- Dish gain = η·(π·D·f / c)², with η the aperture efficiency (0.55 to 0.7 is typical).
- Rain is an input: no ITU-R P.618 rain model is included. Use the attenuation for your site, frequency and availability target.
- This is one hop. For a bent-pipe transponder, work out uplink and downlink C/N0 separately and combine them as 1/(C/N0)total = 1/(C/N0)up + 1/(C/N0)down (in linear units).

| Option | What it does | Default |
|---|---|---|
| Frequency | Number, from 0 | 12 |
| Frequency unit | One of: kHz, MHz, GHz | GHz |
| Path | One of: Orbit and elevation, Distance | Orbit and elevation |
| Orbit | One of: Geostationary (35,786 km), GNSS MEO (20,200 km), Equatorial MEO (8,062 km), LEO 1,200 km, LEO 550 km, LEO 400 km (space station height), Custom altitude | Geostationary (35,786 km) |
| Altitude | Number, from 100 (km) | 700 km |
| Elevation angle | Slider from 0 to 90 ° | 30 ° |
| Distance | Number, from 0 (km) | 38000 km |
| Transmit side | One of: EIRP, Power and antenna | EIRP |
| EIRP | Number (dBW) | 52 dBW |
| Transmit power | Number, from 0 (W) | 10 W |
| Transmit antenna | One of: Parabolic dish, Gain in dBi | Parabolic dish |
| Transmit dish diameter | Number, from 0 (m) | 1.2 m |
| Transmit dish efficiency | Number, from 1 to 100 (%) | 65 % |
| Transmit antenna gain | Number (dBi) | 40 dBi |
| Feeder and line loss | Number, from 0 (dB) | 1 dB |
| Atmospheric loss | Number, from 0 (dB) | 0.3 dB |
| Rain attenuation | Not modelled: enter it from an ITU-R P.618 calculation for your site. Number, from 0 (dB) | 0 dB |
| Pointing loss | Number, from 0 (dB) | 0.5 dB |
| Polarisation loss | Number, from 0 (dB) | 0.2 dB |
| Other losses | Number, from 0 (dB) | 0 dB |
| Receive side | One of: G/T, Antenna and noise temperature | Antenna and noise temperature |
| G/T | Number (dB/K) | 20 dB/K |
| Receive antenna | One of: Parabolic dish, Gain in dBi | Parabolic dish |
| Receive dish diameter | Number, from 0 (m) | 1.2 m |
| Receive dish efficiency | Number, from 1 to 100 (%) | 65 % |
| Receive antenna gain | Number (dBi) | 40 dBi |
| System noise temperature | Number, from 1 (K) | 150 K |
| Data rate | Number, from 0 | 50 |
| Rate unit | One of: kbit/s, Mbit/s, Gbit/s | Mbit/s |
| Occupied bandwidth (0 to skip) | Number, from 0 (MHz) | 36 MHz |
| Required Eb/N0 | From the modem datasheet for your modulation, coding and target error rate. Number (dB) | 4.5 dB |

### Slant range and delay

Search name: `satellite-slant-range` · runs on the device · updates as you type

Works out how far a satellite is from a ground station at a given elevation angle, the one-way propagation delay, and the ground-to-ground and round-trip delay through a bent-pipe satellite. A table and chart show how they change with elevation.

Example:

```
in:  Geostationary, 0° elevation
out: Slant range 41,679 km; at 90° it is 35,786 km (119.4 ms one way)
```

- d = R·[√(((R + h)/R)² − cos²ε) − sin ε] with R = 6378.137 km, a spherical Earth.
- Delays are propagation only. Real round trips add modem framing, scheduling (often tens of ms on shared LEO and GEO systems), queuing and the terrestrial path behind the gateway.

| Option | What it does | Default |
|---|---|---|
| Orbit | One of: Geostationary (35,786 km), GNSS MEO (20,200 km), Equatorial MEO (8,062 km), LEO 1,200 km, LEO 550 km, LEO 400 km (space station height), Custom altitude | Geostationary (35,786 km) |
| Altitude | Number, from 100 (km) | 700 km |
| Elevation angle | Slider from 0 to 90 ° | 30 ° |
| Elevation at the far station (bent pipe) | Slider from 0 to 90 ° | 30 ° |

### LEO Doppler

Search name: `satellite-doppler` · runs on the device · updates as you type

Doppler shift of a satellite in a circular orbit as seen from the ground, for a pass straight overhead: the shift at a given elevation, the largest shift (at the horizon) and the largest rate of change (at the zenith), which receivers must track.

Example:

```
in:  550 km, 2 GHz
out: About ±46.6 kHz at the horizon
```

- Range rate = v·R·cos ε / (R + h) for a pass through the zenith, from the law of sines on the Earth-centre, station, satellite triangle; Doppler = f · range rate / c.
- Earth's rotation (up to about 0.46 km/s at the equator) and passes that do not go overhead are not included; for those the shift is smaller.

| Option | What it does | Default |
|---|---|---|
| Orbit | One of: GNSS MEO (20,200 km), Equatorial MEO (8,062 km), LEO 1,200 km, LEO 550 km, LEO 400 km (space station height), Custom altitude | LEO 550 km |
| Altitude | Number, from 100 (km) | 700 km |
| Frequency | Number, from 0 | 2 |
| Frequency unit | One of: kHz, MHz, GHz | GHz |
| Elevation angle | Slider from 0 to 90 ° | 10 ° |

### dB and dBm

Search name: `db-calculator` · runs on the device · updates as you type

dB arithmetic for link work: convert between dBm, dBW, milliwatts and watts (and the voltage across a load), add several signal powers correctly, turn power or voltage ratios into dB, and work out a receiver's thermal noise floor.

Example:

```
in:  30 dBm
out: 0 dBW, 1 W
```

- dBm = 10·log10(P / 1 mW); dBW = dBm − 30.
- Uncorrelated powers add in milliwatts, not in dB: 10 dBm + 10 dBm = 13.01 dBm.
- Noise floor = −174 dBm/Hz (k·T at 290 K) + 10·log10(bandwidth) + noise figure.

| Option | What it does | Default |
|---|---|---|
| Calculate | One of: Convert a power, Add powers, Ratio to dB, Noise floor | Convert a power |
| Power | Number | 30 |
| Unit | One of: dBm, dBW, µW, mW, W | dBm |
| Load impedance | Number, from 1 (Ω) | 50 Ω |
| Powers in dBm | Text. Accepts {{variables}}. | -70, -72.5, -75 |
| First value (P1 or V1) | Number | 2 |
| Second value (P2 or V2) | Number | 1 |
| Bandwidth | Number, from 1 (Hz) | 20000000 Hz |
| Noise figure | Number, from 0 (dB) | 5 dB |
| Temperature | Number, from 1 (K) | 290 K |

## S3 Visualizer

Browse Amazon S3 and S3-compatible stores (LocalStack, MinIO, Cloudflare R2) with saved credential profiles: navigate prefixes, sort and filter, preview text, JSON, CSV and images, download, upload by drag and drop, delete, and copy s3:// URIs and presigned URLs. Requests are signed by the local backend; secret keys stay in memory or come from secret variables.

_needs the backend_

A file browser for Amazon S3 and stores that speak the same API (LocalStack, MinIO, Cloudflare R2). S3 keeps files, called objects, in buckets; this screen lets you look through them, preview, download, upload and delete without the AWS command line.

1. Choose Add profile and enter an access key ID, a secret access key and a region. For LocalStack, MinIO or R2 also set the endpoint URL; the "Start from" buttons fill in the usual values (LocalStack: http://localhost:4566 with keys test / test).
2. Choose Test connection, then Save profile. Pick the profile in the toolbar and a bucket on the left.
3. Click folders to go deeper, or use the pencil to type a prefix (the start of an object name). Click an object to preview it.
4. Use the row buttons to download, copy the s3:// URI, copy a presigned URL or delete. Tick several objects to delete them together.
5. Drop files onto the listing, or choose Upload, to put them in the current location.

- What must be running: the Devvy backend (by default at http://127.0.0.1:8001). It signs and sends every request, so the store must be reachable from the backend's machine. An endpoint of http://localhost:4566 means localhost of that machine.
- Leave the endpoint empty for Amazon S3. Stores with an endpoint are addressed path-style. Cloudflare R2 uses the region "auto".
- Temporary credentials with a session token (STS, SSO) are not supported. Use a long-lived access key.
- A secret access key typed into a profile is kept in memory until the app closes, unless you turn on remembering secrets. To keep it across restarts, store it as a secret variable and enter {{aws_secret_access_key}} in the profile.
- If the credentials may not list buckets, type a bucket name (and optional prefix) to open it directly.
- A listing shows the first 1,000 entries of a location. Type a longer prefix to narrow it. The filter box filters only what is listed.
- Preview: text, JSON, CSV and TSV (first 500 rows as a table) and images. Objects over 5 MB show only the beginning of their text, and images over 5 MB are not previewed. PDF, audio, video and other binary files are download only.
- A presigned URL is a link that lets anyone who has it download the object without credentials. The ones made here expire after 1 hour.
- Delete removes objects from the bucket and cannot be undone unless the bucket has versioning. Folders themselves cannot be deleted; delete the objects inside them. Uploading a file with the name of an existing object replaces it, after a confirmation.
- Credentials are sent to the backend in the request body only, never in the request URL, so they do not appear in access logs or history: as JSON for listing, preview, download, delete and presigned URLs, and as form fields next to the file for upload. The backend refuses an upload request that carries credentials in its URL.
- If the running backend is an older version whose upload route reads credentials from the URL, the screen does not upload and says so. Restart the backend to get the current route; everything else keeps working meanwhile.

## Shell Script Executor

Write and run scripts on this machine through the local backend: bash, sh, zsh, python3 or node, with a working directory, environment variables, standard input and {{variables}}. Shows stdout and stderr separately with the exit code and duration, and keeps a run history for the session.

_needs the backend_

Runs a script on the machine where the Devvy backend runs and shows what it printed. Use it for small automation and checks you would otherwise run in a terminal, with the script, its settings and saved variants kept in the tab.

1. Choose the interpreter (bash, sh, zsh, python3 or node) and write the script, or choose Open file.
2. Optionally set a working directory, add environment variables (Paste .env takes NAME=value lines) and text for standard input.
3. Choose Run or press Ctrl/Cmd+Enter. Read stdout and stderr on their own tabs, with the exit code (0 means success) and the duration.
4. Choose Save to keep the script with its settings under a name in this tab. History lists the runs of this session.

- What must be running: the Devvy backend (by default at http://127.0.0.1:8001), and the chosen interpreter must be installed on that machine. Without the backend you can edit but not run.
- Scripts run as the user that started the backend, with no sandbox: they can read, change and delete anything that user can. Only run scripts you understand. Shell scripts that look destructive (for example a recursive delete) ask for confirmation first.
- Output appears only when the script has finished; it is not streamed. A script that waits for keyboard input will hang, so give its input under Stdin.
- A script is stopped by the backend after 5 minutes. "Stop waiting" only stops the app waiting: the backend has no stop route, so the process may run on until it ends or reaches that limit.
- {{variables}} in the script, working directory, environment values and stdin are filled in before running. A run is refused if one is not defined.
- The working directory must be an absolute path that exists on the backend's machine. Empty means the backend's own directory.
- Values of variables named like a secret (TOKEN, PASSWORD, KEY) are kept in memory only and are not saved with the tab or with saved scripts, unless you turn on remembering them. A {{variable}} reference is saved as written.
- History holds the last 30 runs in memory and is gone when the app closes. Open file accepts files up to 2 MB.

## SSH Command Builder

Paste any ssh, scp, rsync, sftp, sshfs, ssh-keygen or autossh command to have it explained flag by flag, or build one from a form: tunnels with a live diagram, jump hosts, keys, certificates, agents and known hosts, for Linux, macOS and Windows.

A catalogue of everyday SSH commands with a form for each, and a box that reads any pasted SSH-family command. The command is built as you type, for Linux, macOS or Windows PowerShell, with every flag explained and warnings for risky combinations. Nothing is run and nothing leaves this device.

1. To understand a command, paste it in "Paste a command" at the top. Each flag is explained, unknown flags are listed (not dropped), risky or deprecated options are flagged, and the command is loaded into its form below.
2. Or pick a task in the catalogue on the left (search it by name, flag or problem, such as "frozen" or "fingerprint") and fill in the form. "More options" shows the advanced flags.
3. Choose Linux, macOS or Windows above the command: quoting, paths and Windows-only steps change to match.
4. Use Convert to switch between equivalent forms: short flags or -o options, -J or ProxyCommand, plain ssh or autossh, scp or rsync.
5. Copy the command, or save it as a snippet to find it again in the catalogue.

Example:

```
in:  ssh -J admin@bastion -L 8080:localhost:80 -fN deploy@app
out: A diagram of the two hops and the forward, "Open http://localhost:8080 on this computer: it reaches localhost:80 as seen from app", and one line per flag.
```

- Tunnels show a diagram of where each port listens and where traffic goes, and a plain sentence per forward.
- rsync warns about --delete with a trailing-slash mismatch (which can empty the wrong folder) and suggests --dry-run; scp warns when it would overwrite files without asking.
- Windows output is PowerShell: OpenSSH ships with Windows 10 and 11. ssh-copy-id, sshfs and autossh do not exist there; their Windows equivalents are shown instead.
- Passphrases typed in a form end up in your shell history and the process list: the builder warns where that happens.
- Snippets are kept in this browser only.

Also found by searching for: Explain an SSH command (`explain-ssh-command`), SSH command parser (`ssh-command-parser`), rsync command explainer (`rsync-command-explainer`), SSH command builder (`ssh-command-builder`), SSH command generator (`ssh-command-generator`), SSH jump host command (`ssh-jump-host-command`), SSH tunnel builder (`ssh-tunnel-builder`), SSH port forwarding (`ssh-port-forwarding`), SSH SOCKS proxy (`ssh-socks-proxy`), autossh command (`autossh-command`), scp command generator (`scp-command-generator`), rsync command generator (`rsync-command-generator`), SFTP batch script (`sftp-batch-script`), sshfs mount command (`sshfs-mount-command`), ssh-keygen command (`ssh-keygen-command`), SSH certificate signing (`ssh-certificate-signing`), ssh-copy-id command (`ssh-copy-id-command`), ssh-agent and ssh-add (`ssh-agent-command`), ssh-keyscan command (`ssh-keyscan-command`), Remove a host from known_hosts (`ssh-keygen-remove-host`), SSH ControlMaster (`ssh-controlmaster`), SSH escape sequences (`ssh-escape-sequences`).

## SSH Config Tools

Check ~/.ssh/config and see which settings win for a host (like ssh -G), add or edit Host blocks cleanly, audit sshd_config with a score and fixes, and rate SSH algorithms.

Tools for SSH configuration files, on this device: a linter and visualiser for the client config, a Host block builder, a hardening audit for the server config and an algorithm explainer.

- Nothing is sent anywhere. Include lines are not followed: paste the included files too.

### Check ~/.ssh/config

Search name: `ssh-config-lint` · runs on the device · updates as you type

Reads the file the way ssh does: for every setting the first value found wins, so the order of blocks matters. Shows the result for a host name, every Host block in a table, and a tidied copy.

1. Paste your ~/.ssh/config.
2. Type a host name under "Test a host name" to see the settings ssh would use for it and where each one comes from.
3. Read the findings, then copy the tidied file if you want consistent indentation and keyword names.

- Warns about Host * before specific blocks (its settings then override them), settings that never take effect, blocks that never match, ForwardAgent yes for every host, StrictHostKeyChecking no, UserKnownHostsFile /dev/null, unknown or deprecated keywords and weak algorithms.
- Match blocks with host, originalhost, user, localuser and all are evaluated; exec, localnetwork and others depend on your computer and are treated as not matching (a note says so).
- The tidied copy drops comments.

Input:

- ~/.ssh/config: text (properties). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Test a host name | Shows the settings that win for it, like ssh -G, and which blocks apply. Text. Accepts {{variables}}. | app-db |
| User on the command line (optional) | For Match user blocks. Text. Accepts {{variables}}. |  |

### Add a Host block

Search name: `ssh-config-host` · runs on the device · updates as you type

Writes a clean Host block and puts it in your config: a new block goes before any Host * block so nothing shadows it, and a block with the same name is replaced. The rest of the file is kept as it is. The result is checked by the linter.

- Save the result as ~/.ssh/config (on Windows %USERPROFILE%\.ssh\config). On Linux and macOS it must not be writable by others: chmod 600 ~/.ssh/config.

Input:

- Your ~/.ssh/config (optional): text (properties). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Host (the short name) | Text. Accepts {{variables}}. | web |
| HostName (real address) | Text. Accepts {{variables}}. | web.example.com |
| User | Text. Accepts {{variables}}. | deploy |
| Port | Number, from 1 to 65535 | 22 |
| IdentityFile | Text. Accepts {{variables}}. | ~/.ssh/id_ed25519 |
| Only offer this key (IdentitiesOnly) | On or off | On |
| ProxyJump (through these hosts) | Text. Accepts {{variables}}. |  |
| ForwardAgent | Only for servers you trust: root there can use your keys while you are connected. On or off | Off |
| ServerAliveInterval (s) | Number, from 0 to 3600 | 0 |
| Share connections (ControlMaster) | On or off | Off |
| LocalForward | One per line: local-port host:port. Text. Accepts {{variables}}. |  |
| More settings | One Keyword value per line. Text. Accepts {{variables}}. |  |

### Audit sshd_config

Search name: `sshd-audit` · runs on the device · updates as you type

Reads the server's config with OpenSSH's defaults for anything not set, gives a score out of 100, lists the findings from most to least serious and writes a snippet with the recommended lines.

1. Paste /etc/ssh/sshd_config, or better the output of sudo sshd -T (which includes the defaults and the files in sshd_config.d).
2. Read the findings and the recommended snippet.
3. Put the snippet in /etc/ssh/sshd_config.d/00-hardening.conf, test with sudo sshd -t and reload sshd while keeping your current session open.

- The first value of a setting wins, as in sshd. Match blocks are listed and checked for settings that weaken the rest.
- Turning passwords off locks out anyone without a working key: check yours first.

Input:

- sshd_config, or the output of sudo sshd -T: text (properties). Type, paste, drop a file or open one.

### Algorithm explainer

Search name: `ssh-algorithms` · runs on the device · updates as you type

Finds the algorithm names in whatever you paste and says how each one stands today (good, acceptable, weak or broken) and why, from OpenSSH's deprecations and the usual hardening guides. Leave the box empty to list every algorithm it knows.

Input:

- ssh -Q output, ssh-audit output or a comma list (empty: all known): text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Show | One of: Every kind, Key exchange, Ciphers, MACs, Host key / signature | Every kind |

Also found by searching for: SSH config validator (`ssh-config-validator`), SSH config visualiser (`ssh-config-visualizer`), SSH config generator (`ssh-config-generator`), sshd_config audit (`sshd-config-audit`), ssh-audit explainer (`ssh-audit-explainer`).

## SSH Connection Test

Test an SSH server step by step: TCP port, banner and version, host key fingerprint against known_hosts, login methods offered, algorithms and latency, with fixes for common failures.

_needs the backend_

Search name: `ssh-connection-check` · runs on the Devvy engine · press Run

Runs the checks ssh -v would show you, one by one, and stops at the first that fails with what usually causes it: nothing listening, a firewall, a name that does not resolve, a changed host key, a server that does not accept your login method or has no algorithm in common.

1. Enter the server and run: the port, handshake, host key and login methods are checked without logging in.
2. If the server is new, compare its fingerprint with the one from its administrator.
3. To test your login, turn on "Also try to log in", choose how to sign in and paste the checked fingerprint under "Trust this fingerprint".

- Runs from this computer through the Devvy engine, in the desktop app or VS Code. It is never available on the public website.
- Host keys are checked before any password or key is sent. A new server shows its fingerprint and is trusted only after you confirm it; a server whose key has changed is refused.
- Without "Also try to log in" the test does not log in: the server is told only the user name, to list the login methods it accepts.

| Option | What it does | Default |
|---|---|---|
| Server | Text. Accepts {{variables}}. |  |
| User | Text. Accepts {{variables}}. |  |
| Port | Number, from 1 to 65535 | 22 |
| Also try to log in | On or off | Off |
| Sign in with | One of: ssh-agent and ~/.ssh, Key file, Password | ssh-agent and ~/.ssh |
| Key file | Text. Accepts {{variables}}. |  |
| Password | Text. Accepts {{variables}}. |  |
| Key passphrase | Text. Accepts {{variables}}. |  |
| Trust this fingerprint | For a new server: paste the fingerprint shown by the first test once you have checked it. Login is refused if the key differs. Text. Accepts {{variables}}. |  |
| Time limit | Number, from 1 to 60 (s) | 10 s |

Also found by searching for: SSH connection test (`ssh-connection-test`).

## SSH File Browser

Browse a server's files over SFTP: open folders, upload by drag and drop, download, rename, delete, create folders, change permissions and edit text files.

_needs the backend_

A file manager for a server you reach over SSH. Choose a saved server or type user@host, connect, and work with its files.

1. Choose a server (or type user@host:port and how to sign in) and Connect. You start in your home folder.
2. Click a folder to open it, or type a path and press Enter.
3. Drop files onto the list (or use Upload) to put them in the open folder.
4. Click a text file to edit it; Save writes it back.

- Runs from this computer through the Devvy engine, in the desktop app or VS Code. It is never available on the public website.
- Host keys are checked before any password or key is sent. A new server shows its fingerprint and is trusted only after you confirm it; a server whose key has changed is refused.
- Uploads and downloads go up to 200 MB a file; the editor opens text files up to 1 MB.
- Delete removes files and empty folders only, after a confirmation, and never the root or home folder.
- Renaming onto a name that exists is refused rather than overwriting it.

Also found by searching for: SFTP client (`sftp-client`).

## SSH Host Files

Edit and lint authorized_keys (options, restrictions, duplicates, weak keys) and inspect known_hosts: find a host even in hashed lines, spot duplicates and conflicts, and get the removal commands.

The two files that decide who may log in to a server (authorized_keys) and which servers you trust (known_hosts).

- Everything runs on this device; nothing is uploaded.

### authorized_keys

Search name: `authorized-keys` · runs on the device · updates as you type

Reads ~/.ssh/authorized_keys from a server: one row per key with its type, size, comment, SHA256 fingerprint and options. Findings cover duplicates, weak keys (RSA below 3072 bits, DSA), unknown or malformed options, expired keys and command= without restrict.

1. Paste the file.
2. Check the findings.
3. To lock keys down, choose the lines and the restrictions: the edited file appears first, ready to copy.

- Everything runs on this device; nothing is uploaded.
- restrict is written first, so options after it (such as port-forwarding) re-allow a single thing.
- The edited file keeps comments and every line you did not choose exactly as they were.

Input:

- authorized_keys: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Restrict these lines | Lines the restrictions below are added to (empty: all). Text. Accepts {{variables}}. |  |
| restrict (turn off forwarding, pty, X11, agent) | On or off | Off |
| from= (only from these addresses) | Text. Accepts {{variables}}. |  |
| command= (always run this) | Text. Accepts {{variables}}. |  |
| expiry-time= (stop working after) | Date |  |
| permitopen= (allowed -L targets) | Text. Accepts {{variables}}. |  |
| no-port-forwarding | On or off | Off |
| no-agent-forwarding | On or off | Off |
| no-X11-forwarding | On or off | Off |
| no-pty | On or off | Off |

### known_hosts

Search name: `known-hosts` · runs on the device · updates as you type

Shows which lines name a host, including hashed |1| lines (which cannot be read, only tested), wildcard and negated patterns and [host]:port entries, with the commands that remove them on Linux, macOS and Windows.

- Everything runs on this device; nothing is uploaded.
- Two lines with different keys of the same type for one host are reported as a conflict: ssh then refuses with "REMOTE HOST IDENTIFICATION HAS CHANGED".
- Hashing hides host names from anyone who reads the file; ssh still finds them.

Input:

- known_hosts: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Find host | Text. Accepts {{variables}}. | github.com |
| Port | Number, from 1 to 65535 | 22 |
| Hash the file (ssh-keygen -H) | On or off | Off |

Also found by searching for: authorized_keys editor (`authorized-keys-editor`), known_hosts checker (`known-hosts-checker`).

## SSH Key Inspector

Inspect any SSH key (OpenSSH, PEM, PKCS#8, PuTTY .ppk, RFC 4716, certificates): type, size, fingerprints, randomart, encryption. Convert between OpenSSH, PEM and PuTTY.

Read and convert SSH keys in the browser, the way ssh-keygen and PuTTYgen do.

- Keys are read and converted on this device only: they are never uploaded. Encrypted keys need their passphrase, which stays in memory with the tab.

### Inspect a key

Search name: `ssh-key-inspect` · runs on the device · updates as you type

Paste a public key line, a private key, a PuTTY .ppk file, an RFC 4716 key or a certificate (-cert.pub). Shows what ssh-keygen -lv would, plus the MD5 fingerprint, whether a private key is protected by a passphrase and how strong the key is.

- Keys are read and converted on this device only: they are never uploaded. Encrypted keys need their passphrase, which stays in memory with the tab.
- Fingerprints of an encrypted OpenSSH key are shown without the passphrase (the file carries the public key); PEM and .ppk files need it.
- RSA below 3072 bits is flagged as weak for new keys and DSA as broken.

Input:

- Public or private key: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Passphrase (if the key has one) | Used only on this device to decrypt the key. It is never saved or sent. Text. Accepts {{variables}}. |  |

### Convert a key

Search name: `ssh-key-convert` · runs on the device · updates as you type

Reads the key in any supported format and writes it in another, like ssh-keygen -e/-i/-p -m and PuTTYgen's import and export.

- Keys are read and converted on this device only: they are never uploaded. Encrypted keys need their passphrase, which stays in memory with the tab.
- Converted private keys are written without a passphrase: add one before storing them (ssh-keygen -p, or Key passphrase in PuTTYgen).
- Ed25519 keys have no PKCS#1 form: PEM output for them is PKCS#8.

Input:

- Key to convert: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Convert to | One of: OpenSSH public key (.pub), RFC 4716 / SSH2 public key, PEM public key (SPKI), PEM RSA public key (PKCS#1), OpenSSH private key, PEM private key (PKCS#1 / SEC1), PEM private key (PKCS#8), PuTTY .ppk version 3, PuTTY .ppk version 2 | RFC 4716 / SSH2 public key |
| Passphrase (if the key has one) | Used only on this device to decrypt the key. It is never saved or sent. Text. Accepts {{variables}}. |  |

Also found by searching for: SSH key fingerprint (`ssh-key-fingerprint`), PPK to OpenSSH (`ppk-to-openssh`), OpenSSH to PPK (`openssh-to-ppk`), PEM to OpenSSH key (`pem-to-openssh`).

## SSH Multi-host Runner

Run one command on many servers at once over SSH, with a concurrency and time limit, results side by side, identical outputs grouped, CSV and JSON export, and re-run of the failures.

_needs the backend_

Pick servers saved in Connections, or paste a list (user@host:port per line, or CSV with a host column), type a command and run it everywhere. Each server's exit code, time and output appear as they finish.

1. Tick saved servers, or paste more in the box (with a default user and sign-in method).
2. Type the command and set how many servers run at once and the time limit.
3. Run. Click a row to see its full output, or switch to Grouped to see which servers printed the same thing.
4. Re-run the failed ones, or export the results as CSV or JSON.

- Runs from this computer through the Devvy engine, in the desktop app or VS Code. It is never available on the public website.
- Host keys are checked before any password or key is sent. A new server shows its fingerprint and is trusted only after you confirm it; a server whose key has changed is refused.
- Passwords typed here stay in memory and are never saved. Saved servers can use {{variables}} for secrets.
- Output is capped at 5 MB per stream per server.
- For runs on a schedule, use the SSH command step in Workflows.

Also found by searching for: Parallel SSH (`parallel-ssh`).

## Vector Viewer

Watch a running Vector instance through its own API from Connections: health, sources, transforms and sinks with event counters and rates, and a live tap of the events flowing through them.

Shows what a running Vector instance is doing. Vector is a tool that collects logs and metrics from sources, changes them in transforms and delivers them to sinks. This screen lists those components with their event counts and rates, and can show a live sample of the events passing through.

1. Turn on Vector's API in its configuration: api.enabled = true. It listens on 127.0.0.1:8686 by default; set api.address = "0.0.0.0:8686" to reach it from another machine.
2. Open Connections, choose Vector and add a connection with that address as the API URL, for example http://127.0.0.1:8686.
3. Pick the connection here. Components lists every source, transform and sink, refreshed at the Poll interval.
4. Open Live events, enter component ids (globs such as * or my_source*, separated by commas) and choose Start tap. Click an event to see it in full.

- What must be running: Vector itself, with its API enabled. Vector's API has no authentication; leave the token empty unless a proxy in front of it needs one.
- The component list goes through the Devvy backend's proxy when it runs, otherwise straight from the app. The live tap always opens a WebSocket straight from the app to Vector, so Vector must be reachable from this device even when the backend is used for the rest.
- Counters are totals since Vector started. Rates are worked out between two polls, so they are empty after the first poll and when polling is Off.
- The tap is a sample, up to 100 events every 500 ms, the same as the vector tap command. It is not a complete record. The newest 2,000 events are kept and the newest 500 are listed; the NDJSON download includes all that are kept and match the Contains filter.
- The screen only reads. It cannot change Vector's configuration.
