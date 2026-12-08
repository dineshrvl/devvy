# DevOps

9 screens, 9 tools. [Back to the index](README.md)

- [Code Executor](#code-executor)
- [Connections](#connections)
- [Cron Manager](#cron-manager)
- [Docker UI](#docker-ui)
- [Filebeat Viewer](#filebeat-viewer)
- [Kafka Topic Viewer](#kafka-topic-viewer)
- [S3 Visualizer](#s3-visualizer)
- [Shell Script Executor](#shell-script-executor)
- [Vector Viewer](#vector-viewer)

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

## Cron Manager

Write and check cron schedules: live validation, a plain-language description, the next run times in any time zone and presets. Keeps a list of jobs, which the Devvy engine runs on schedule on this computer (desktop app and VS Code) and keeps across restarts. Exports them as a crontab file to run them elsewhere.

Helps you write cron schedules and keep a list of jobs. Cron is the Unix scheduler; a cron expression such as "*/5 * * * *" says when a command should run. The screen checks the expression, says in words what it means and shows the next run times. With the Devvy engine (desktop app, VS Code) the jobs are saved by the engine and run on schedule; the list can also be exported as a crontab file.

1. Choose New job and give it a name.
2. Type the schedule, or pick one from Presets. The boxes under it show each field, and Next runs lists the next 8 times in the time zone chosen in the toolbar.
3. Enter the command the job should run, then choose Create job.
4. With the Devvy engine the job runs on schedule while Devvy is running; Run now starts it at once. To run the jobs on another machine instead, copy or download the list as crontab (top right) and install it there with crontab -e.

- "Next run" is when the schedule fires. The time zone in the toolbar only changes how times are displayed; a crontab installed elsewhere runs in the time zone of its machine.
- Where jobs are kept and run: the Devvy engine (desktop app, VS Code, or this website connected to Devvy on this computer) saves them in its SQLite database, so they survive restarts, and its scheduler runs them while Devvy is running: commands in a shell, workflows with Node.js. A run missed while the computer was off or asleep is made up once if it is within the grace window (an hour by default), otherwise it is recorded as missed. Automatic runs are part of Pro; Run now is free. A backend that does not run schedules keeps the definitions only, and the screen says so. Without a backend, jobs are kept in this tab, marked "this tab only", and can be sent later.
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
