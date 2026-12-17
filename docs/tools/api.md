# API

9 screens, 16 tools. [Back to the index](README.md)

- [API Client](#api-client)
- [gRPC Tester](#grpc-tester)
- [HAR Viewer](#har-viewer)
- [HTTP Timing (curl)](#http-timing-curl)
- [Mail Catcher](#mail-catcher)
- [Mock API](#mock-api)
- [OpenAPI to Test Cases](#openapi-to-test-cases)
- [Swagger Payload Builder](#swagger-payload-builder)
- [UI Recorder](#ui-recorder)

## API Client

Postman-style API client with a saved collection for REST, GraphQL, gRPC, WebSocket and SSE: folders, history, {{variables}} and environments, auth (Bearer, Basic, Digest, API key, OAuth 2.0 with authorization code and PKCE, device code, password, refresh token and client credentials, AWS Signature v4), pre-request and post-response scripts with tests, values extracted from responses into variables, code in nine languages, a collection runner with data files and JSON, JUnit and HTML reports, a cookie jar per environment, a GraphQL editor with schema completion, and import and export for OpenAPI, Swagger, Postman, Insomnia, HAR and cURL. Sends through the Devvy backend (no CORS limits; cookies, redirects, timing and TLS) and falls back to the browser when the backend is off.

Send requests to an API and inspect what comes back: status, body, headers, cookies and timing. Requests are kept in a collection, reuse values through {{variables}} that change with the environment, and can carry checks and scripts that run on every response. The same collection holds REST and GraphQL requests, gRPC calls, and WebSocket and Server-Sent Events connections, and the Runner runs a folder of them in order. Use it to try an endpoint, debug a failing call, or keep and re-run a set of requests for a project.

1. Pick the method, type the URL and choose Send (Enter in the URL box, or Ctrl/Cmd+Enter anywhere). Query parameters typed in the URL appear in the Params tab and the other way round. Cancel stops a request that is waiting.
2. Fill in the request tabs as needed. Headers: one row each, or Bulk edit to paste "Name: value" lines. Auth: see the notes. Body: None, JSON, Text, XML, Form (URL-encoded), Multipart form (text and file fields), File (one file sent as the body) or GraphQL.
3. Read the response below the request. Body has Pretty, Raw and, for HTML pages, Preview, with find, copy and download; a JSON body can be filtered with a JSON path such as $.items[*].id. Headers and Cookies list what the server sent. Tests shows each check and script test. Console shows what scripts logged. Timeline shows which engine sent the request, the protocol, the final URL, each redirect, the time per phase (DNS lookup, connect, TLS, sending, waiting for the first byte, download), TLS details and the request as it was sent.
4. Keep a request: type a name at the top and choose Save. It goes into the Collection list on the left, where requests can be filtered, renamed, duplicated, deleted and moved into folders. History lists the last 100 requests sent.
5. Add checks in the Tests tab (Status is, Time under, Header contains, Body contains, JSONPath equals, JSONPath exists), or write scripts in the Scripts tab for anything more.
6. Reuse a value from a response in the next request: in the Extract tab, name a variable and say where its value comes from (a JSON path, a header, a cookie, a regex on the body, or the status code). After each response it is set in the active environment, so a login request can store the token and the next request can use {{token}}.
7. Run several requests: choose Runner (or the play icon on a folder), pick the folder, an optional data file, a delay and whether to stop at the first failure, then Run. Export the result as JSON, JUnit XML or HTML.
8. Keep the collection in a git repository: the folder icon above the Collection list has Open folder and Save collection to folder (desktop app and VS Code). Each request becomes a YAML file, reviewed in pull requests like code; changes in the app are written to the files, and files changed on disk (a git pull, a branch switch) load into the app. Secret values are never written to the files. The web app exports and imports the same files as a .zip. The devvy command runs the folder in CI (docs/guide/cli.md).
9. For a WebSocket or an event stream, switch from HTTP to "WebSocket / SSE" at the top of the request.

- Variables: write {{name}} in the URL, parameters, headers, auth fields, body, test values, messages or scripts and it is replaced when the request is sent, for example {{baseUrl}}/users/{{id}}. A name is looked up in the current data-file row first, then the environment, then the collection variables. Names that are not defined are listed under the URL with a link to the Variables pane. An environment is a named set of variables, such as "dev" and "prod"; create and switch them in the Variables pane of the sidebar.
- Auth types. Bearer token, Basic (username and password), API key (header or query parameter) and AWS Signature v4 (signed on this device) add their header when the request is sent. Digest answers the server's challenge: the request is sent once, the 401 answer carries the challenge, and it is sent again with the answer (MD5, MD5-sess, SHA-256 and SHA-256-sess; needs the Devvy backend). NTLM is listed but not supported: the screen says so and sends nothing.
- OAuth 2.0 offers five grants. Authorization code opens the provider's sign-in page in a new window and uses PKCE (S256) unless you turn it off; the Redirect URI shown in the Auth tab is a page of this app and must be registered exactly as shown as an allowed redirect (callback) URI for the client at your provider. If the window is blocked, or sign-in happens in another browser (the desktop app), copy the sign-in address, finish there and paste the address it ended on. Device code shows a short code and an address to open on any device, then waits for approval. Password and Client credentials ask the token endpoint directly. Refresh token exchanges a refresh token you paste. "Discover" fills in the endpoints from an issuer URL (its /.well-known/openid-configuration document). The implicit grant is not offered.
- Tokens are held in memory together with their expiry, which the Auth tab shows. Within 30 seconds of expiry a token is renewed before the request is sent: with the refresh token when there is one, otherwise by asking again (client credentials and password grants). A sign-in grant without a refresh token cannot be renewed without you.
- Secrets (auth fields, tokens, and header or parameter values with names such as Authorization, Cookie, X-API-Key, token or password) stay in memory only. They are not written to disk, the collection, history or exports, and are gone when the tab or the app closes. To keep a credential, store it as a secret variable and write {{token}} in the field: a field that holds only a {{variable}} reference is saved with the request, which is also how a saved request authenticates in the Runner. "Remember on this device" in the Auth tab stores this tab's secrets in plain text.
- Scripts are JavaScript, one before the request and one after the response. They run in a sandbox with no network access and no access to the app, and are stopped after 5 seconds. The API follows Postman's names (pm, also available as devvy): pm.request (method, url, body and headers; a pre-request script may change them), pm.response (code, status, headers.get, text(), json(), responseTime), pm.environment and pm.collectionVariables (get, set, unset, has), pm.variables (get, set for this run only, replaceIn), pm.iterationData, pm.test(name, fn) with pm.expect(value) assertions (equal, eql, a, above, below, include, match, property, lengthOf, keys, oneOf, ok, true, false, null, empty, exist, and not), pm.execution.setNextRequest(name or null) and skipRequest(), and console.log. The "Script API" button in the Scripts tab lists all of it. Not available: pm.sendRequest, require and cookie access.
- Variables that scripts set last until the app closes, because a script often stores a token. Turn on "Write variables set by scripts into the environment" in the Settings tab to store them in the active environment instead (names that look like credentials become secret variables, kept in the system keychain in the desktop app and the VS Code extension). Collection variables are stored on this device, except names that look like credentials (token, secret, password, key and similar), which stay in memory.
- Runner: runs the chosen items in the order shown, once per iteration. A data file is CSV with a header row or a JSON array of objects; each row is one iteration and its columns are variables. Each step runs its scripts and checks. setNextRequest jumps to a named request and null ends the run; a run that keeps jumping back is stopped. Requests whose body needs a file report an error, because files are not kept with saved requests, and WebSocket and SSE items are skipped. An OAuth 2.0 client-credentials token is fetched once and reused during a run.
- Cookies: each environment has its own cookie jar, kept by the Devvy backend. Cookies that responses set, including on redirects, are stored and sent with later matching requests under browser rules for domain, path, Secure and expiry. A Cookie header you set yourself wins over the jar for the same name. The Cookies button opens a manager to view, add, edit and delete cookies or clear the jar; "Use the cookie jar" in the Settings tab turns it off for one request. Cookies are held in the backend's memory only, never written to this device, and are gone when the backend restarts. SameSite is stored and shown but does not limit requests.
- GraphQL: choose GraphQL as the body, then Fetch schema: one introspection query is sent with this request's auth and headers, and the schema is kept in memory per endpoint until the app closes. With a schema the editor completes fields, arguments, enum values, variables, types, directives and fragments, shows types on hover, marks errors and deprecated fields, and the explorer lists every type with its fields, arguments and documentation. A {{variable}} is only understood inside a string or in the Variables JSON. If the document has several operations, choose the one to send. Queries and mutations are sent with Send and support auth, scripts, tests and the Runner like any request. Subscriptions run from Subscribe over a WebSocket (graphql-transport-ws protocol) straight from the app, so auth is sent as connection parameters, not headers; they do not reconnect. Prettify removes comments.
- WebSocket and SSE: connect to a ws:// or wss:// address or an event stream and watch every message in a timestamped log. With no headers set the connection goes straight from the app; when a header is turned on it goes through the Devvy backend, because browsers cannot set headers on a WebSocket. Subprotocols are set in the Settings tab of that view. Messages can be text, JSON (checked before sending) or binary typed as hex or base64, and often-used messages can be saved as templates. Auto-reconnect retries with a doubling delay up to 30 seconds; event streams honour the server's retry value and resume with Last-Event-ID. The log keeps the last 5,000 entries and can be filtered, copied and exported as JSON or text. Socket.IO and MQTT are not supported.
- gRPC calls are made in the gRPC Tester. Its "Save as collection step" button puts a call into this collection; choosing the step here opens it there, and the Runner runs it with the other steps (native gRPC through the backend) and applies the script from its Tests tab.
- Import (the upload icon above the collection, or the paste icon for text) reads OpenAPI 3 and Swagger 2 (JSON or YAML), Postman collections and environments, Insomnia exports, HAR files and one or more curl commands; the format is detected from the content. OpenAPI becomes one folder per tag with example bodies and a {{baseUrl}} environment. Folders, requests, scripts and variables are carried over, nested folders are named "Parent / Child", and imported environments are added to the Variables pane. Passwords, tokens, cookies and API keys in the file are never imported: they are counted, and you enter them again or use variables. "Import cURL" at the top replaces the current request instead, and so does pasting a curl command into the URL box, as in Postman.
- Export (the download icon) writes a Postman v2.1 collection, Postman environment files, or an OpenAPI 3.0.3 outline (YAML or JSON) whose responses are placeholders. In the Postman file, the checks of the Tests tab and the Extract rules become pm.test and pm.environment.set lines at the start of the test script, so they run in Postman too; importing that file here gives them back as rows. Exports never contain secret values. The Code tab shows the current request as cURL, JavaScript (fetch or axios), Python, Go, Java, C#, PHP or HTTPie; secrets are shown as placeholders unless "Include secret values" is on.
- Extract: rules run after the checks and before the post-response script, in the Runner too. A value is set like pm.environment.set in a script: it lasts until the app closes unless "Write variables set by scripts into the environment" is on in the Settings tab. A rule that finds nothing leaves the variable as it was and says so in the Console.
- This screen replaces the HTTP Client. Requests saved there, its history and the request that was open are added here the first time this screen opens: each HTTP Client collection becomes a folder. Credentials that were typed in are not carried over; enter them again or use {{variables}}. Files exported from the HTTP Client can be imported with the Import button.
- Sending: with "Send with" on Automatic (Settings tab) requests go through the Devvy backend on this computer when it is running. That avoids browser CORS limits, reaches localhost and private addresses, and gives cookies, redirects, timing and TLS details. When the backend is off the request is sent from the browser: the server must then allow requests from web pages (CORS), and the cookie jar, Digest auth, timing phases and some headers are not available. A banner says when this happened.
- Settings tab: timeout in seconds, follow redirects, verify TLS certificates, use the cookie jar, and ask for HTTP/2 (all but the first two need the backend). HTTP/2 is used only when the backend has the h2 Python package installed; without it the request goes over HTTP/1.1 and a note under the response says so. Turning certificate verification off accepts self-signed, expired and wrong-host certificates; use it for test servers only.
- The cookie jar, HTTP/2 option, WebSocket and SSE relay and gRPC steps need a current Devvy backend. If one of them says "Restart the Devvy backend", the backend that is running was started before the feature was installed.
- Chosen files are not kept after the app restarts: choose them again. A file sent through the backend can be up to 100 MB. Response bodies over 5 MB are not handed to scripts.
- The collection and history are stored in this browser's storage on this device, not on a server. History keeps no secret values and drops request bodies over 100,000 characters. The last response is not kept when the app closes.
- Mock: once a response has arrived, the Mock button opens the Mock API screen with a new route that answers like it (same method, path, status, content type and body). Run the mock on this computer, or publish it as a shareable link that expires after 1 hour to 30 days. Then point this tester, or your app, at the mock's address.

Also found by searching for: HTTP API client (`api-client`), HTTP client (`http-client`).

## gRPC Tester

Call gRPC services from .proto files or from server reflection: pick a service and method, send JSON messages with metadata, and read the status, replies, headers and trailers. Native gRPC goes through the Devvy backend: unary, server, client and bidirectional streams, a deadline, TLS and client certificates. gRPC-Web and Connect calls are encoded on this device (unary and server streaming). Stream replies are shown as they arrive.

Call a method of a gRPC service and read what comes back. gRPC is a way for programs to call each other using messages described in a .proto file (the service definition). You load that file, or ask the server for its services (reflection), pick a service and method, write the request as JSON and choose Invoke. All four kinds of method work with native gRPC: unary (one request, one reply), server stream (one request, many replies), client stream (many requests, one reply) and bidirectional stream. Use it to try a method or check what a server returns without writing a client.

1. Choose the transport (see the notes) and enter the server address. Turn on the TLS switch if the server uses TLS.
2. Give the service definition in the Definition tab. Either ".proto files": choose "Load .proto" (select several files at once if the file imports others), paste the text, or choose "Use an example". Or "Server reflection": choose "Load services from the server" and the server lists its services, methods and message types; no file is needed.
3. Pick the service and the method. The method list says which ones are streams.
4. Write the request in the Message tab as JSON. The button "Fill in an example message for this method" writes a message with every field of the request type for you to edit. Field names can be written as in the .proto file (user_id) or in camel case (userId). For a method that takes a stream of requests, write a JSON array: each element is sent as one message, in order.
5. Add metadata (the gRPC name for request headers, for example authorization) in the Metadata tab, and set the deadline and TLS options in the Settings tab if needed.
6. Choose Invoke, or press Ctrl/Cmd+Enter. The response shows the gRPC status code and message, the replies as JSON, and the headers and trailers the server sent. The replies of a stream are listed one by one as they arrive, each with the time since the call started. Cancel stops the call.

- Transports. "gRPC (through the backend)" is native gRPC, the kind most servers speak: the address is host:port, such as localhost:50051. "gRPC-Web" is for servers or proxies that offer gRPC-Web (Envoy, tonic-web, ASP.NET Core gRPC-Web). "Connect (JSON)" is for Connect servers (connect-go, connect-es). For the last two the address is an http or https URL such as localhost:8080 or https://api.example.com.
- Native gRPC needs the Devvy backend running. The backend compiles the .proto files itself, so the protoc compiler does not need to be installed. Request messages follow the protobuf JSON rules: a Timestamp is a date string such as "2025-01-01T00:00:00Z", a Duration is "1.5s", bytes are base64, enums take the value name or number. Replies use the field names of the .proto file, include fields that hold their default value, and show 64-bit integers as strings. One message can be up to 64 MB.
- Request streams (client and bidirectional methods, native gRPC only). By default the messages in the JSON array are sent in order and the request side is then closed. In Settings you can add a pause between them. With "Keep the request stream open" turned on, the stream stays open after the queued messages: Send message sends what is in the Message editor at that moment (one object, or an array for several) and End stream closes the request side so the server can finish. The deadline still applies to an open stream.
- gRPC-Web and Connect cannot call methods that take a stream of requests. The gRPC-Web protocol has no request streaming, and a browser cannot send a request in pieces while it reads the response. Use native gRPC for those methods. Both support unary and server-streaming methods.
- gRPC-Web and Connect calls are encoded on this device. They are sent through the Devvy backend when it is running, otherwise from the browser, where the server must allow requests from web pages (CORS). Stream replies are shown as they arrive either way. Server certificates are checked; client certificates are not available for these two transports.
- Server reflection is asked by the backend over native gRPC (reflection v1, then v1alpha), using the address, TLS settings and metadata of the tab. The server must have reflection turned on; many production servers do not. The result can also be used with the gRPC-Web transport. It is kept with the tab; a very large one is kept only until the tab closes. Choose "Load again" after the server changes.
- Imports. Load imported .proto files together with the main file, or add them with "Add imported files". A file is matched to an import by its file name, so the folder layout does not have to be recreated. The Google well-known types (Timestamp, Duration, Empty, FieldMask, Any and the wrapper types) are built in. Native gRPC needs every imported file; gRPC-Web only needs the types the chosen method uses.
- Metadata. Keys use lowercase letters, digits, "-", "_" and ".". A key ending in -bin carries bytes: write the value as base64, and such values in response headers and trailers are shown as base64. With native gRPC, keys starting with grpc- are reserved and other values must be printable ASCII.
- Deadline. The time the whole call may take, 30 seconds unless changed in Settings (up to 3600 with native gRPC, 295 with gRPC-Web and Connect). When it passes the call ends with DEADLINE_EXCEEDED. Raise it for long streams.
- TLS with native gRPC. With TLS on, the server certificate is checked against the public certificate authorities shipped with the gRPC library, or against a CA certificate you paste (PEM text). A client certificate and private key (PEM) can be given for servers that require them (mutual TLS); keys protected by a passphrase are not supported. "Server name" checks the certificate against that name instead of the host in the address. Certificate checking cannot be switched off, because the gRPC library has no such option: for a self-signed server, paste its certificate as the CA certificate.
- A status of UNAVAILABLE usually means a wrong address, a server that is not running, or a TLS mismatch (TLS on for a plaintext port, an untrusted certificate, or a certificate for another name).
- If the backend was started before these features were added, the screen says "Restart the Devvy backend to load this feature". Until it is restarted, native gRPC can only make unary calls without TLS from one .proto file, through an older route that needs the protoc compiler, has a fixed 30 second deadline and returns no headers or trailers; and gRPC-Web or Connect streams sent through the backend are shown when they end.
- With gRPC-Web, well-known types are written as plain messages, for example {"seconds": 1700000000, "nanos": 0} for a Timestamp, not as a date string, and compressed responses are not supported: remove any grpc-accept-encoding metadata.
- A long stream shows its last 300 messages; Copy and Download give every reply. Cancelling keeps the replies that already arrived.
- {{variables}} work in the server address, the message and metadata keys and values.
- Collection steps: "Save as collection step" puts the call (native transport only) into the API Client's collection, where the Runner can run it with REST and GraphQL requests. Every step checks that the gRPC status is OK. The Tests tab holds a script that runs after the reply in a run, with the same API as REST scripts: pm.response.code is the gRPC status code (0 is OK), pm.response.status its name, pm.response.json() the reply (an array for a stream) and pm.response.headers.get(name) reads headers and trailers. Scripts do not run when you choose Invoke on this screen. Metadata values with sensitive names and the client private key are not saved with a step: use {{variables}}, and note that a step cannot use a client certificate.
- Metadata values with names such as authorization or token, and the client private key, stay in memory only and are not written to disk unless you turn on "Remember on this device". The key is sent to the local backend for each call and is not stored there. Use a secret variable, such as {{token}}, to keep a metadata value across sessions. The last response is not kept when the app closes.

## HAR Viewer

Open a HAR file from the browser's developer tools: every request with status, size and timing, a waterfall, and a sanitiser that strips cookies, auth headers and tokens before you share it. Runs on this device.

### HAR viewer

Search name: `har-viewer` · runs on the device · updates as you type

Shows what a HAR file recorded: each request with its method, status, type, size and time, a waterfall of when they ran, and totals. Use it to find the slow or failing request in a recording someone sent you.

1. In Chrome or Edge: Developer tools, Network, then the download arrow (Export HAR). In Firefox: Network, the gear, Save All As HAR.
2. Drop the file here or paste its JSON.
3. Sort the Requests table by Time or Status to find the problem.

- The summary says how many cookies, auth headers and tokens the file holds. HAR files carry live session tokens: sanitise one before sending it to anyone, including a vendor's support team.
- Size is the bytes transferred over the network where the browser recorded it, otherwise the body size.
- Wait is the time to the first byte of the response.

Input:

- HAR (JSON): text (json). Type, paste, drop a file or open one.
- Or a .har file: one file (.har, .json, application/json). Drop, browse or paste.

### HAR sanitiser

Search name: `har-sanitizer` · runs on the device · updates as you type

Makes a copy of a HAR file that is safe to share: cookies, authorization headers, API keys, tokens in URLs and bodies, passwords and other secret fields are replaced with [REDACTED]. In 2023, session tokens taken from HAR files uploaded to a support portal were used to break into customer accounts; sanitising first prevents that.

1. Drop the .har file here or paste it.
2. Keep the defaults, or also remove whole request and response bodies when they may hold personal data.
3. Download the sanitised file and check the summary of what was removed.

- Redacted: Cookie and Set-Cookie headers and the cookie lists; Authorization and any header whose name contains token, auth, secret, session, key or password; query parameters such as access_token, code, state, key and signature; JSON and form fields named like password, token, secret or session; and any JSON Web Token or Bearer value found in other text.
- Names and structure are kept, so the file still opens in browser developer tools and HAR viewers, and the request that failed can still be found.
- Personal data such as names and email addresses in bodies is not detected. Remove the bodies if the file goes outside your company.
- Nothing is sent anywhere: the file is read and rewritten on this device.

Input:

- HAR (JSON): text (json). Type, paste, drop a file or open one.
- Or a .har file: one file (.har, .json, application/json). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Cookies | On or off | On |
| Auth and API key headers | On or off | On |
| Tokens in URLs | On or off | On |
| Secret fields and tokens in bodies | On or off | On |
| Remove all response bodies | On or off | Off |
| Remove all request bodies | On or off | Off |
| Also redact these names | Header, parameter or field names, separated by commas. Text. Accepts {{variables}}. |  |

## HTTP Timing (curl)

Time HTTP requests the way curl measures them: DNS lookup, TCP connect, TLS handshake, time to first byte, content transfer and total, over many runs, with statistics, jitter and a waterfall.

Uses curl's own -w (write-out) variables (time_namelookup, time_connect, time_appconnect, time_pretransfer, time_starttransfer, time_total and more) for DNS lookup, TCP connect, TLS handshake, time to first byte, content transfer and total, and works out min, average, median, 95th percentile, max, standard deviation and jitter (mean |difference| between consecutive runs).

### Time URLs

Search name: `http-timing-run` · runs on the Devvy engine · press Run

Runs the curl installed on this computer once per run (a new connection each time), reads its -w output, and shows statistics, a waterfall and every run.

- Runs from this computer through the Devvy engine (desktop app or VS Code), never on the public website.
- Only http and https URLs. curl is started without a shell and with -q, so a .curlrc cannot change the measurement; proxy settings in the environment apply, as they would to curl.
- At most 5 URLs and 50 runs each, with a time limit per run.

| Option | What it does | Default |
|---|---|---|
| URLs (one per line, up to 5 to compare) | Text. Accepts {{variables}}. | https://example.com |
| Runs per URL | Number, from 1 to 50 | 10 |
| Method | One of: GET, HEAD | GET |
| Follow redirects | On or off | On |
| HTTP version | One of: curl's default, HTTP/1.1, HTTP/2, HTTP/3 (if curl has it) | curl's default |
| Time limit per run | Number, from 1 to 120 (s) | 30 s |

### Build the curl command

Search name: `curl-timing-command` · runs on the device · updates as you type

Writes the command to run in a terminal; paste what it prints into "Paste curl output".

- On Windows use curl.exe: in Windows PowerShell 5.1, curl is another name for Invoke-WebRequest.
- The %{json} format needs curl 7.70 or later; the line format works with older curl.

| Option | What it does | Default |
|---|---|---|
| URLs (one per line, up to 5 to compare) | Text. Accepts {{variables}}. | https://example.com |
| Runs per URL | Number, from 1 to 50 | 10 |
| Shell | One of: Linux / macOS (bash, zsh), Windows (PowerShell, curl.exe) | Linux / macOS (bash, zsh) |
| Output format | One of: name=value lines (any curl), %{json} (curl 7.70+) | name=value lines (any curl) |
| Method | One of: GET, HEAD | GET |
| Follow redirects | On or off | On |
| HTTP version | One of: curl's default, HTTP/1.1, HTTP/2, HTTP/3 (if curl has it) | curl's default |

### Paste curl output

Search name: `curl-timing-parser` · runs on the device · updates as you type

Reads curl -w output (from "Build the curl command", %{json}, or a curl-format.txt with labels) and shows min, average, median, 95th percentile, max, standard deviation and jitter (mean |difference| between consecutive runs) for each URL.

- A new run starts where a variable name comes again. Failed runs (HTTP code 000) are listed but left out of the statistics.

Input:

- curl -w output: text. Type, paste, drop a file or open one.

## Mail Catcher

An SMTP server on this computer that catches every message instead of delivering it, so the mail a product sends can be read while you test it. Point it at 127.0.0.1:1025: every sender, every recipient and any login is accepted, TLS is offered but never required, nothing is ever forwarded, and no message leaves this computer. Each message opens with the links and codes in it, the HTML and text parts, the headers and the attachments, and can be downloaded as an .eml.

A local mail server that accepts everything and sends nothing on. Set the product you are testing to send through 127.0.0.1 port 1025, and its signup, password reset and invoice mail arrives here instead of in someone's inbox. Each message shows the links and codes it contains, so a flow can be followed in seconds.

1. Press Start. The listener binds 127.0.0.1 only; change the port first if something else already has 1025.
2. Set the product under test to SMTP_HOST=127.0.0.1, SMTP_PORT=1025. No TLS and no authentication are needed; the copy button next to the settings line copies those lines.
3. If the product cannot send without TLS — one configured for Amazon SES or another provider usually cannot — leave its settings as they are and turn certificate checking off at that end. STARTTLS is offered here with a certificate this computer made for itself, which nothing can verify.
4. Make it send: sign up, ask for a password reset, create an invoice.
5. The message appears in the list. Open it: Links and codes gives you the address to open and the code to type, each one clickable or copyable.
6. The other tabs show the HTML part as the recipient would see it, the plain text, every header and the attachments. Download .eml saves the message as it arrived.
7. "Check the headers" opens the message's headers in Email Tools, which reads the Received chain and the SPF, DKIM and DMARC results.
8. Press Stop when you are done. What was caught stays until you delete it.

- Nothing is ever relayed. There is no outbound mail code in the engine at all: a message that arrives is written to this computer and goes no further, which is also why the catcher is never served when the engine runs in public or hosted mode.
- Everything is accepted on purpose: any sender, any recipient (no account has to exist anywhere), and any user name and password if the product insists on authenticating — the credentials are thrown away unread, never checked, stored or logged. The listener answers on 127.0.0.1.
- TLS: STARTTLS is offered but never required, so a plain client works unchanged and a client that requires TLS still gets an answer instead of a dead connection. The certificate is made once on this computer and kept in the app data folder; it is self-signed, so the sending end must not verify it.
- The inbox keeps the last 200 messages or 50 MB, whichever comes first, oldest dropped. A single message larger than 10 MB is refused by the server rather than stored, and the sender is told so.
- The HTML part is shown with scripts removed and nothing loaded from the network, so remote images and tracking pixels stay blank. Pictures attached to the message itself are shown.
- Codes are the digits or capitals standing on their own in the subject or body: a four-character one counts only where the words around it are about a code, so phone numbers and years in a footer are left out.
- Messages are kept in the app data folder, readable only by you, and stay there when the listener stops. Clear inbox deletes them all.
- It needs the engine, so the desktop app or the VS Code extension has to be running. The web app cannot listen for SMTP.

## Mock API

A workspace of fake APIs to build or test against. Each mock has routes (any method, paths such as /users/:id or /files/*) with one or more responses chosen by rules on the request, in turn or at random. Responses have a status, headers, a JSON, text or empty body, a delay and templates such as {{request.params.id}} or {{uuid}}. See every request in Logs, import OpenAPI 3, export as JSON, and run mocks on this computer or as a shareable link that expires.

Make fake APIs that answer the way you define, so a front end, a test or a demo can run before the real API exists. The left pane lists your mock servers, in folders if you like; open several at once in tabs. Each mock has Routes, Environment, Logs and Settings. A route answers a method and path; it can have several responses, and rules on the request decide which one answers.

1. Choose New mock (+) in the list, or "Start from an example" for a small users API. The mock opens in a tab. Rename, duplicate, export, move to a folder or delete a mock from its ... menu in the list.
2. In Routes, choose Add route. Set the method (ANY answers every method) and the path. Turn a route off with its switch, move it up or down, duplicate it or delete it.
3. Each route has one or more responses. Set the status, a delay, headers (one "Name: value" per line) and the body: JSON (checked as you type; Format tidies it), plain text or empty. Use Add response for another one.
4. Choose how the route picks a response. Rules: the first response whose rules match answers, otherwise the default response (the one with the star). Sequential: each call gets the next response in turn. Random: any response.
5. Add rules to a response: what to look at (query, header, cookie, path parameter, body or method), its name, an operator (equals, not equals, contains, regex, exists, missing) and a value. "All rules" (AND) or "Any rule" (OR) decides how several combine.
6. In Environment, add variables such as COMPANY and use them as {{env.COMPANY}} in bodies and headers.
7. A mock on this computer saves itself as you type. A draft is created with Publish (a shareable link) or Create (this computer); later changes to a shareable mock go live when you choose Publish changes.
8. Call the address shown at the top, plus a route path, for example <address>/users/1. Logs lists every call with the route and response that answered and why; "Try it" calls the mock from here.
9. In Settings: the name, where it runs (move between this computer and a shareable link), a base path, a delay for every response, CORS, turning the mock off, its expiry, Export as JSON and Delete mock.
10. Import (the arrow in the list) takes a Devvy mock file or an OpenAPI 3 (or Swagger 2) document in JSON or YAML. From the API Client, the Mock button turns the response you are looking at into a new mock.

- Paths: /users is a fixed path, /users/:id matches any value in that place, and a * at the end matches the rest of the path (/files/*). Routes are tried from the top of the list down and the first one that is turned on and matches answers, so put specific paths above general ones; the screen warns when a route can never answer. HEAD uses a GET route when there is no HEAD one.
- Templates fill parts of the body and header values from the request: {{request.params.id}}, {{request.query.page}}, {{request.headers.x-user}}, {{request.cookies.sid}}, {{request.body}} (all of it), {{request.body.user.name}} (a field of a JSON body; items.0.id works too), {{request.method}}, {{request.path}}, {{env.NAME}}, {{uuid}}, {{now}} (ISO time, UTC), {{timestamp}} (Unix seconds) and {{randomInt 1 100}}. A name that is not there becomes empty. Templates are plain lookups: they cannot run code. The short forms of the previous version ({{params.id}}, {{query.page}} and so on) still work.
- A body rule with no name compares the whole request body as text; with a name such as user.id or $.items[0].id it looks at that field of a JSON body. Regex rules use a safe subset: no back-references or look-arounds, and at most three open-ended repeats (two on a shareable link).
- On this computer: the Devvy backend in the desktop app or the VS Code extension serves the mock at http://127.0.0.1:<port>/api/studio/mock/<id>/ (plus the base path, if any). It answers only on this computer and needs no key. The port can change when the app restarts; the screen always shows the current address. Mocks are kept in the app data folder; the request log is kept in memory, up to 300 calls per mock, and is cleared when the app restarts. A port of its own for each mock is planned.
- Shareable link: the mock runs on api.thedevvy.com at https://api.thedevvy.com/mock/<id>/ and anyone with the link can call it, from anywhere, including from web pages (CORS is always on). Do not put real customer data, passwords or keys in it. It is deleted when it expires. The server keeps no log of calls, so Logs shows only the calls made with Try it.
- Shareable mocks are free and need no account. Limits: 20 routes, 10 responses per route, 30 environment variables, 5 regex rules, 64 KB per body, 256 KB per mock, a delay of up to 3 seconds, 120 calls a minute per mock, and 10 new mocks an hour from one internet address. They cannot set cookies or redirect, and never answer as a web page.
- Whoever creates a shareable mock gets its manage token, kept in this browser or app on this device. It is what lets you change or delete the mock, so clearing this app's storage leaves the mock running until it expires.
- On the web version of Devvy only shareable links are available. Mocks on this computer need the desktop app or the VS Code extension. Until a shareable mock is created it is a draft kept on this device.
- A path that no route matches answers 404; a path that matches with another method answers 405. Ask with the header x-devvy-explain: 1 and the answer carries x-devvy-mock-match, which says which route and response answered and why.
- Export writes a versioned Devvy mock file (JSON) that Import reads back. Postman and HAR files cannot be imported yet. Mocks saved by the previous version of this screen are converted when they are opened; their endpoints become routes in the same order of precedence.

## OpenAPI to Test Cases

Turn an OpenAPI 3 or Swagger 2 document into tests on the device: success, missing required field, wrong type, out-of-range and missing-credentials cases for pytest, Jest or Vitest, Postman, k6, REST Assured or a cURL script.

Writes a ready-to-run test file from an API description. OpenAPI (earlier called Swagger) is a JSON or YAML document that lists an API's addresses, inputs and responses; this screen reads it and produces tests that call each operation with valid and deliberately invalid input.

1. Put the specification in the left pane: paste it, drop or open a file, load it from a URL, or load the sample.
2. Choose the Output: pytest, Jest or Vitest, a Postman collection, a k6 script, REST Assured (Java) or a shell script that uses cURL.
3. Set the Base URL of the server to test. When left empty, the first server in the specification is used, or http://localhost:8000 if it names none.
4. Use the Tag list and the four switches to choose which operations and which kinds of case to include, then copy or download the file.
5. Run the file with its own tool. Supply credentials as the environment variables API_TOKEN, API_KEY, or API_USER and API_PASSWORD (in Postman: the collection variables).

- Cases per operation: one success case; for a JSON body, one case per missing required field, one wrong-type value and out-of-range values; for query parameters, missing required ones and out-of-range values; and, where the operation needs credentials, one request without them.
- Expected results: a success status documented for the operation (200, 201, 202 or 204 when none is documented), and 401 or 403 without credentials. For invalid input, the 4xx statuses the specification declares for that operation are expected (for example 400, 409 or 422; 401, 403 and 404 are not counted). When it declares none, or declares the range 4XX, any status from 400 to 499 is accepted.
- Every invalid-input test carries a comment saying where its expected status comes from. Those that fell back to "any 4xx" start with FALLBACK: search the file for that word, then declare the error response in the specification or set the exact status by hand. In a Postman collection the comment is in the request description and the test script.
- Request values come from the examples and defaults in the specification, or are made up from the schema. Path values such as ids are examples and may not exist on your server, so success cases can fail until you replace them with real data.
- Nothing is sent to the API from this screen; it only writes the file. Success cases for POST, PUT and DELETE change data when you run them: point the tests at a test server.
- "Check response fields" adds a check that the required top-level fields of the documented response are present. It does not validate the whole response against the schema.
- Specification files larger than 20 MB are refused. Pasted text and opened files stay on this device. "Load from a URL" is the one thing that uses the Devvy backend: when it is running, the address is fetched through its local proxy (browsers block such requests unless the site allows them); when it is not, the app fetches it directly.

## Swagger Payload Builder

Open an OpenAPI 3 or Swagger 2 document (JSON or YAML), pick an operation and get its parameters, an example request body that is checked against the schema as you edit it, a cURL command and a response example.

Builds an example request for one operation of an API from its OpenAPI or Swagger document (a JSON or YAML description of the API's addresses, inputs and responses). Use it to get a valid request body to start from, to check a body you have edited, or to get a cURL command.

1. Put the specification in the left pane: paste it, drop or open a file, load it from a URL, or load the sample.
2. Pick an operation in the middle list. The filter matches path, method, tag, summary and operation id.
3. On Body, edit the generated JSON. A line above the editor says whether it matches the schema and lists each problem with its location. The arrow button returns to the generated body.
4. Open Parameters for the path, query and header inputs with example values, cURL for a command line, and Response example for a sample of the documented response.

- Values are examples, not real data. With "Use examples and defaults from the spec" on they come from the document; otherwise, and where the document gives none, they are made up from each field's type and format.
- "Required fields only" leaves optional body fields out, and also optional parameters in the cURL command.
- Only JSON bodies are checked against the schema. Other content types can be edited but are not checked.
- The cURL command is written with {{baseUrl}}, and {{token}}, {{apiKey}} or {{basicAuth}} where the operation needs credentials, and these are filled in from the variables of the active environment (the Variables pane of the sidebar). The line above the command lists the names that were filled in and the names that are not defined. An undefined name stays in the command as {{name}} and the shell would send it as written: define it, or replace it by hand. The server named by the specification is shown there too.
- Variables marked secret are not written into the command unless "Include secret values" is on; until then they stay as {{name}}. Only the URL and the headers are filled in; a {{name}} inside the request body is left as written.
- This screen does not send the request. Copy the body or the cURL command into the API Client or a terminal to run it.
- Edits to the body are lost when you choose another operation or change an option; the specification and the chosen operation are kept with the tab.
- Specification files larger than 20 MB are refused. Pasted text and opened files stay on this device. "Load from a URL" fetches the address through the Devvy backend's local proxy when the backend is running, and directly from the app when it is not.

## UI Recorder

Record clicks, typing, choices and page changes on a web page and get Playwright, Cypress or Selenium code with test id, id, role, label and text locators. In the desktop app any site is recorded in a recorder window; Playwright's own recorder can also be started from here.

Watches what you do on a web page (clicks, typing, ticking boxes, choosing from lists, pressing Enter or Escape, sending forms, moving to another page) and writes it as an automated browser test for Playwright, Cypress or Selenium. Use it to get the first draft of a UI test without writing each step by hand.

1. Enter the address of the page and choose Load, or choose Practice page to try the recorder on a bundled sample.
2. Choose Record, then use the page. Each action appears under Steps and the code below is rewritten as you go.
3. Choose Stop. Remove unwanted steps with the cross on each row, pick the output (Playwright in TypeScript, JavaScript or Python, Cypress, or Selenium in Python), then copy or download the file.
4. A page on another site cannot be watched inside the app's frame. In the desktop app choose Record in a recorder window: the page opens in a window of its own with a recording bar (Pause, Assert text, Assert visible, Stop). Use the page there, and close the window or choose Stop when done.
5. Or choose Record with Playwright (desktop app, VS Code, or any app with the local engine running): Playwright opens the page in its own browser. Close that browser when done, and the script it wrote comes back here as steps.

- The recorder window keeps recording across page loads, redirects and sign-ins, including on sites that block pasted scripts. Assert text and Assert visible: choose one, then click the element on the page to check; that click is not passed to the page.
- The recorded page can send the app nothing but steps: the window may call one command of the app, and only that window may call it. Closing the window ends the recording.
- Record with Playwright needs Node.js (nodejs.org). npx downloads Playwright the first time. If its browsers are missing, the screen says to run: npx playwright install chromium. Lines of the script the recorder does not understand are left out of the steps; choose "Playwright script (as recorded)" as the output to get the script exactly as Playwright wrote it.
- In a browser (the web app) a page on another site is recorded in a browser window: choose Open window, paste the snippet from Copy snippet into that window's developer console, then choose Record here. The snippet is lost on every full page load: paste it again after each one. Some sites block pasted scripts. In VS Code and JetBrains the page opens in your browser; when done, run copy(JSON.stringify(__devvySteps)) in its console and choose Paste steps.
- A locator is how the test finds an element again. The recorder prefers a test id, then the element's id (when it does not look generated), role and name, label, placeholder, visible text, and a CSS selector as the last resort. Steps marked "css" are the most likely to break when the page changes.
- Passwords are never recorded: not from password fields, nor from fields marked as holding a password (autocomplete). The code reads the password from the TEST_PASSWORD environment variable instead; set it before running the test.
- Not recorded: hovering, dragging, scrolling, file uploads, keys other than Enter and Escape, and actions inside frames embedded in the page.
- Choosing Record clears the previous steps. Up to 500 steps are kept with the tab.
