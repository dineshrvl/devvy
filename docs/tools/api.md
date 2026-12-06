# API

5 screens, 5 tools. [Back to the index](README.md)

- [gRPC Tester](#grpc-tester)
- [OpenAPI to Test Cases](#openapi-to-test-cases)
- [REST API Tester](#rest-api-tester)
- [Swagger Payload Builder](#swagger-payload-builder)
- [UI Recorder](#ui-recorder)

## gRPC Tester

Call gRPC services from a .proto file: pick a service and method, send a JSON message with metadata, and read the status, messages and trailers. gRPC-Web and Connect calls are encoded on this device (unary and server streaming); native gRPC goes through the Devvy backend (unary, plaintext, needs protoc).

_Pro_

Call a method of a gRPC service and read the reply. gRPC is a way for programs to call each other using messages described in a .proto file (the service definition). You load that file, pick a service and method, write the request message as JSON and choose Invoke. Use it to try a method or check what a server returns without writing a client.

1. Load the service definition: choose "Load .proto", paste the text into the Proto tab, or choose "Use an example". The file is read on this device to list its services and methods.
2. Choose the transport (see the notes), enter the server address, and pick the service and the method.
3. Write the request in the Message tab as JSON. The button "Fill in an example message for this method" writes a message with every field of the request type for you to edit. Field names can be written as in the .proto file (user_id) or in camel case (userId).
4. Add metadata (the gRPC name for request headers, for example authorization) in the Metadata tab. Keys use lowercase letters, digits, "-", "_" and ".".
5. Choose Invoke, or press Ctrl/Cmd+Enter. The response shows the gRPC status code and message, the returned message or messages as JSON, and the headers and trailers the server sent.

- Transports. "gRPC (through the backend)" is native gRPC, the kind most servers speak: the address is host:port, such as localhost:50051. "gRPC-Web" is for servers or proxies that offer gRPC-Web (Envoy, tonic-web, ASP.NET Core gRPC-Web). "Connect (JSON)" is for Connect servers (connect-go, connect-es). For the last two the address is an http or https URL such as localhost:8080 or https://api.example.com.
- Native gRPC needs the Devvy backend running, and the backend needs the Protocol Buffers compiler, protoc, on its PATH (macOS: brew install protobuf; Debian or Ubuntu: apt install protobuf-compiler). It makes unary calls (one request, one reply) only, without TLS, with a fixed 30 second deadline, and does not return response headers or trailers.
- gRPC-Web and Connect calls are encoded on this device and work without protoc. They support unary and server-streaming methods; a stream is shown in full when it ends, not message by message. They are sent through the Devvy backend when it is running, otherwise from the browser, where the server must allow requests from web pages (CORS). The deadline is set in the Settings tab.
- Methods that take a stream of requests (client streaming and bidirectional) cannot be called with any transport here.
- Server reflection is not supported: the .proto file is always needed. Only the one file is read, so message types defined in files it imports are not available, apart from the Google well-known types (Timestamp, Duration, Empty, FieldMask, Any and the wrapper types). Paste the imported definitions into the same file to use them.
- With gRPC-Web, well-known types are written as plain messages, for example {"seconds": 1700000000, "nanos": 0} for a Timestamp, not as a date string. bytes fields take base64 text, and enum fields take the value name or its number.
- Compressed responses are not supported with gRPC-Web: remove any grpc-accept-encoding metadata.
- {{variables}} work in the server address, the message and metadata keys and values.
- Metadata values with names such as authorization or token stay in memory only and are not written to disk. Use a secret variable, such as {{token}}, to keep one across sessions. The last response is not kept when the app closes.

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

## REST API Tester

Full API client with a saved request collection: folders, history, Postman and cURL import and export, {{variables}}, auth (Bearer, Basic, API key, OAuth 2.0 client credentials, AWS Signature v4), JSON, form, multipart, file and GraphQL bodies, response tests, and code for cURL, fetch, Python and HTTPie. Sends through the Devvy backend (no CORS limits; shows cookies, redirects, timing and TLS) and falls back to the browser when the backend is off.

_Pro_

Send HTTP requests to an API and inspect what comes back: status, body, headers, cookies and timing. Requests can be named and kept in a collection, reuse values through {{variables}} that change with the environment, and carry checks that run on every response. Use it to try an endpoint, debug a failing call or keep a set of requests for a project.

1. Pick the method, type the URL and choose Send (Enter in the URL box, or Ctrl/Cmd+Enter anywhere). Query parameters typed in the URL appear in the Params tab and the other way round. Cancel stops a request that is waiting.
2. Fill in the request tabs as needed. Headers: one row each, or Bulk edit to paste "Name: value" lines. Auth: see the notes. Body: None, JSON, Text, XML, Form (URL-encoded), Multipart form (text and file fields), File (one file sent as the body) or GraphQL (a query and its variables as JSON).
3. Read the response on the right. Body has Pretty, Raw and, for HTML pages, Preview, with find, copy and download. Headers and Cookies list what the server sent. Timeline shows which engine sent the request, the final URL, each redirect, the time per phase, TLS details and the request as it was sent.
4. Keep a request: type a name at the top and choose Save. It goes into the Collection list on the left, where requests can be filtered, renamed, duplicated, deleted and moved into folders. "Save as new" stores a copy. History lists the last 100 requests sent; click one to load it again.
5. Add checks in the Tests tab: Status is (200, 2xx or 200-299), Time under (ms), Header contains, Body contains, JSONPath equals and JSONPath exists. JSONPath is a way to point at a value inside JSON, for example $.data.id. They run after every Send and the response shows a Tests tab with how many passed.

- Variables: write {{name}} in the URL, parameters, headers, auth fields, body or test values and it is replaced when the request is sent, for example {{baseUrl}}/users/{{id}}. Names that are not defined are listed under the URL with a link to the Variables pane.
- Environments: an environment is a named set of variables, such as "dev" and "prod" with a different baseUrl and token in each. Create and switch them in the Variables pane of the sidebar. The same saved request then goes to whichever environment is active. A variable can be marked secret there, which hides its value on screen.
- Auth types. Bearer token: sent as "Authorization: Bearer <token>". Basic auth: username and password. API key: a name and value added as a header or as a query parameter. OAuth 2.0: client-credentials grant only; enter the token URL, client ID, secret and optional scope and choose Get token. Sign-in flows that open a browser (authorization code, PKCE) are not offered: get that token elsewhere and paste it as the access token. AWS Signature v4: access key, secret key, region and service (for example execute-api or s3), plus a session token for temporary credentials; the request is signed on this device.
- Secrets typed into auth fields, and header or parameter values with names such as Authorization, Cookie, X-API-Key, token or password, stay in memory only. They are not written to disk, the collection, history or exports, and are gone when the tab or the app closes. To keep a credential, store it as a secret variable and write {{token}} in the field, or turn on "Remember on this device" in the Auth tab, which stores it in plain text.
- Import cURL: paste a curl command (for example one copied from browser developer tools or API documentation) and it replaces the current request with its method, URL, headers, body, form fields and basic auth. Files named in the command have to be chosen again in the Body tab.
- Import a Postman collection with the import icon above the Collection list. Collection v2.0 and v2.1 JSON files are read. The requests are added under a folder with the collection's name, nested folders become "Parent / Child", and secret values in the file are left out. Postman environments and scripts are not imported.
- Export with the export icon: the whole collection as a Postman v2.1 JSON file, without secret values. The Code tab shows the current request as cURL, JavaScript fetch, Python or HTTPie to copy or download; secrets are shown as placeholders unless "Include secret values" is on.
- Sending: with "Send with" on Automatic (Settings tab) requests go through the Devvy backend on this computer when it is running. That avoids browser CORS limits, reaches localhost and private addresses, and shows cookies, redirects, timing and TLS. When the backend is off the request is sent from the browser: the server must then allow requests from web pages (CORS), and cookies and some headers are hidden. A banner says when this happened.
- Settings tab: timeout in seconds, follow redirects, and verify TLS certificates (backend only). Turning verification off accepts self-signed, expired and wrong-host certificates; use it for test servers only.
- Chosen files are not kept after the app restarts: choose them again. A file sent through the backend can be up to 100 MB.
- The collection and history are stored in this browser's storage on this device, not on a server. History keeps no secret values and drops request bodies over 100,000 characters. The last response is not kept when the app closes.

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
- This screen does not send the request. Copy the body or the cURL command into the REST API Tester or a terminal to run it.
- Edits to the body are lost when you choose another operation or change an option; the specification and the chosen operation are kept with the tab.
- Specification files larger than 20 MB are refused. Pasted text and opened files stay on this device. "Load from a URL" fetches the address through the Devvy backend's local proxy when the backend is running, and directly from the app when it is not.

## UI Recorder

Record clicks, typing, choices and page changes on a web page and get Playwright, Cypress or Selenium code with test id, role, label and text locators. Pages of the app's own origin are recorded in a frame; other sites through a console snippet.

_Pro_

Watches what you do on a web page (clicks, typing, ticking boxes, choosing from lists, pressing Enter or Escape, moving to another page) and writes it as an automated browser test for Playwright, Cypress or Selenium. Use it to get the first draft of a UI test without writing each step by hand.

1. Enter the address of the page and choose Load, or choose Practice page to try the recorder on a bundled sample.
2. Choose Record, then use the page in the left pane. Each action appears under Steps and the code below is rewritten as you go.
3. Choose Stop. Remove unwanted steps with the cross on each row, pick the output (Playwright in TypeScript, JavaScript or Python, Cypress, or Selenium in Python), then copy or download the file.
4. If the page shows "cannot be watched from inside the app", choose Open window, open the developer console in that window, paste the snippet from Copy snippet, then choose Record here and use the page in that window.

- A browser only lets this app look inside pages served from the same origin (scheme, host and port) as the app itself. Every other site needs the window and snippet route, and many sites also refuse to be shown in a frame at all.
- The snippet is lost on every full page load: paste it again after each one. Some sites block pasted scripts or cut the link to the window that opened them and cannot be recorded here. For those, run Playwright's own recorder (npx playwright codegen), which the screen offers with the address filled in.
- A locator is how the test finds an element again. The recorder prefers a test id, then role and name, label, placeholder, visible text, and a CSS selector as the last resort. Steps marked "css" are the most likely to break when the page changes.
- Passwords are never recorded. The code reads the password from the TEST_PASSWORD environment variable instead; set it before running the test.
- Not recorded: hovering, dragging, scrolling, file uploads, keys other than Enter and Escape, and actions inside frames embedded in the page. The code contains no checks of what the page shows: add assertions yourself.
- Choosing Record clears the previous steps. Up to 500 steps are kept with the tab.
