# Design: a hosted Devvy connector for Claude

Status: **phase 1 built** (December 2026): `backend/mcp_public.py`, tests in
`backend/tests/test_mcp_public.py`, deployed by `deploy/staging/` as the `mcp` service behind
`https://mcp.thedevvy.com/mcp` once its DNS record exists. Not yet done: testing it as a custom
connector in claude.ai, Desktop and Claude Code (§5 step 2), the portal submission (listing copy in
`docs/claude-directory-listing.md`), and phase 2 (OAuth, file tools). What was built, against this
design:

- Tools: `devvy_list_tools`, `devvy_run_tool` (the 136 or so modes whose inputs are all text and that
  need no engine, derived from the catalogue at start-up) and `devvy_status` (§1's suggestion: the
  server version, the tool count and the limits). All three are annotated read-only, not
  destructive, closed world.
- Runner: Node's permission model with read access to the runner and the request file only, no
  writes, processes, workers or add-ons, and a new `--no-files` runner mode that writes nothing; the
  container's only network is internal (Caddy), so nothing can reach out.
- Limits as in §3, configurable with `DEVVY_MCP_*`; the session key is an `Mcp-Session-Id` the server
  issues at `initialize` (stateless: any id is accepted, nothing is stored under it). The daily CPU
  ceiling counts the runners' CPU time (4 hours by default).
- Logs: one line per call (tool, duration, byte and character counts, outcome); uvicorn's and
  Caddy's access logs are off for this host. `website/public/privacy.html` has a section on it.
- The image is the backend image plus Node.js and the runner (`deploy/staging/mcp.Dockerfile`).

Issue #40, part 5. Today Devvy reaches Claude through the
local engine (the Claude Desktop extension `devvy.mcpb`, the Claude Code plugin, or the VS Code
extension's launcher). Those need Devvy on the person's computer and do not work in claude.ai on
the web or on mobile. A hosted connector, a remote MCP server on `mcp.thedevvy.com`, would close
that gap for the tools that need nothing from the person's computer.

Sources (read December 2026; these pages change, so check them again before building):

- Building a connector, limits and transports: <https://claude.com/docs/connectors/building/index.md>
- Authentication: <https://claude.com/docs/connectors/building/authentication.md>, lazy
  authentication: <https://claude.com/docs/connectors/building/lazy-authentication.md>
- Review criteria: <https://claude.com/docs/connectors/building/review-criteria.md>
- Submission: <https://claude.com/docs/connectors/building/submission.md>, the directory overall:
  <https://claude.com/docs/directory/publish.md>
- Troubleshooting (rate limiters, WAFs): <https://claude.com/docs/connectors/building/troubleshooting.md>
- File transfers: <https://claude.com/docs/connectors/building/files.md>
- Anthropic's egress IP ranges: <https://platform.claude.com/docs/en/api/ip-addresses>

## 1. Which tools can run on the public server

The rule is the one `backend/public_guard.py` already applies to the hosted app: **the public
server keeps no one's data and runs nothing that reaches other machines or runs the caller's
code.** A tool qualifies only if its answer depends on its arguments alone, it writes nothing that
outlives the call, and it needs no file from the person's computer.

| Tool (local name) | Hosted? | Why |
|---|---|---|
| `devvy_list_tools` | **Yes** | Reads the catalogue. Same answer for everyone. |
| `devvy_run_tool`, text modes only | **Yes** | Catalogue tools run in the Node runner (`studio/src/runner/tools.ts`), which already blocks all network and WebSocket access (`guardNetwork`) and runs under Node's permission model with no child processes. Text in, text out. The hosted version refuses modes whose inputs are files and returns results inline, with no output folder. Most of the ~300 modes qualify (JSON, CSV, YAML, XML, SQL, text, encoders, hashes, JWT decode, regex, diff, case, timestamps and others); the exact list comes from the catalogue’s input types. |
| `devvy_convert_document`, `devvy_pdf_text`, `devvy_image_convert` | **Later** | Today they take a path on the person's computer. With the MCP file-transfer extension (`io.modelcontextprotocol/files`, see files.md) Claude can upload the file to the tool. The public server already converts Office, PDF and image uploads for the hosted app (`office`, `pdf`, `image` in `DEFAULT_ALLOW`). The file is processed in a per-call temp folder and deleted before the reply. Phase 2, behind sign-in because it costs CPU. |
| `devvy_mock_*` | No | Mocks are stored and served from an address; `mock` is in `NEVER_PUBLIC` (anyone could host content on our domain). Shareable mocks belong to the licence server and need an account. |
| `devvy_collections`, `devvy_requests`, `devvy_variables`, `devvy_workflows`, `devvy_my_tools` and every `*_save`, `*_set`, `*_delete` | No | They are the person's saved data on their computer (`store`, `secrets`). The public server keeps no one's data. |
| `devvy_undo_last`, `devvy_open_tool`, `devvy_open_saved`, `devvy_show_result` | No | They act on the person's Devvy or VS Code window. |
| `devvy_http_request`, `devvy_run_request`, `devvy_run_workflow` | No | Network or code on the caller's behalf: an open proxy and SSRF from our server (`http`, `exec` in `NEVER_PUBLIC`). |
| `devvy_engine_status` | No | It describes the local engine. A hosted `devvy_status` could report the server version instead. |

So the hosted connector starts with **two tools, both read-only**: `devvy_list_tools` and
`devvy_run_tool`, restricted to text modes. It shares the catalogue code with the local server.

### How it would run

- A separate small process (`backend/mcp_public.py`) that reuses `mcp_server.py`'s tool table,
  schema and catalogue code but registers only the two tools. It should **not** mount the local
  `/mcp` on the public app: `mcp_server.py` refuses public mode on purpose (`mounted()`), and that
  should stay true.
- Transport: Streamable HTTP (Claude also accepts the legacy HTTP+SSE transport, which is being
  deprecated; index.md). Stateless: no server-side session state beyond the rate limiter's
  counters. `Mcp-Session-Id` is used only as a rate-limit key.
- Each call runs the runner with `--allow-fs-read` limited to the runner's own files, no
  `--allow-fs-write`, no child processes, a 30 s timeout, at most 1 MB of input text, and at most
  150,000 characters of output. That is Claude's limit for claude.ai and Desktop; Claude Code's is
  25,000 tokens by default. Longer output is cut, with a line saying so. Claude's own per-call
  timeout is 240 s (index.md).
- Annotations: every tool has `title`, `readOnlyHint: true`, `destructiveHint: false` and
  `openWorldHint: false`. The local server already sets these (the `@tool` decorator in `mcp_server.py`). The
  directory requires `title` and `readOnlyHint` or `destructiveHint` on every tool (submission.md).
- Logging: no tool arguments or results are logged. Only the tool name, mode, duration, byte
  counts and outcome are kept, for the rate limiter and for usage stats.

## 2. Authentication (OAuth)

**Phase 1 needs none.** Claude supports authless servers (`none`) for public data, and the
submission checklist says "OAuth 2.0 if your tools act on a user's account, or no authentication
for public data" (submission.md, authentication.md). Two read-only text tools that store nothing
are public data in that sense.

**Phase 2 (file tools, or anything tied to a Devvy account) needs OAuth 2.0.** We already have
accounts (Supabase, `docs/hosting.md` §4) and a monthly allowance of server runs that is not yet
enforced. What Claude requires (authentication.md):

- **Discovery.** An unauthenticated call to a protected tool answers `401` with
  `WWW-Authenticate: Bearer resource_metadata="https://mcp.thedevvy.com/.well-known/oauth-protected-resource"`
  (RFC 9728). That document names the authorization server, which serves RFC 8414 or OpenID
  Connect discovery metadata. A `WWW-Authenticate` on a `200` is ignored.
- **Lazy authentication**: the text tools stay open, and only the file tools answer `401`. In the
  portal this is "Required when the server asks" (lazy-authentication.md).
- **Client registration.** Prefer a Client ID Metadata Document (CIMD): advertise
  `"client_id_metadata_document_supported": true` and `"none"` in
  `token_endpoint_auth_methods_supported`. Dynamic Client Registration also works, but on
  directory traffic it registers a new client per connection. Alternatively, Anthropic can hold a
  confidential client we create, entered in the portal.
- **PKCE S256** on every authorization request; advertise `code_challenge_methods_supported: ["S256"]`.
- **Redirect URIs:** `https://claude.ai/api/mcp/auth_callback` for claude.ai, Desktop, mobile and
  Cowork. For Claude Code, loopback redirects `http://localhost/callback` and
  `http://127.0.0.1/callback` on **any port** (RFC 8252; Claude Code's CIMD is at
  <https://claude.ai/oauth/claude-code-client-metadata>). Show the redirect host on the consent
  screen.
- **Audience:** Claude sends the RFC 8707 `resource` parameter set to the canonical server URL.
  Issue tokens for that audience and check `aud` against the canonical form.
- **Token endpoint** answers within 10 s (troubleshooting.md). Support refresh tokens:
  `offline_access` in `scopes_supported` makes Claude ask for one.
- **Tokens only in the `Authorization` header**, never in the URL.
- The authorization server (and its `/.well-known/` paths) must be reachable from Anthropic's
  egress range, so a WAF or bot rule in front of it must let those addresses through.

Open question for the owner: whether Supabase Auth can serve as the OAuth 2.1 authorization server
(CIMD or DCR, PKCE, RFC 8707 audience), or whether the licence server (`licensing/`) should issue
the tokens after a Supabase sign-in. Decide before phase 2.

## 3. Rate limits

There is nothing to copy from Claude here: Claude documents its own limits (result size, timeout),
not ours. We set them, with one important difference from the hosted app.

**Every call comes from Anthropic's servers, not the person's computer.** The client address is
one of Anthropic's published egress addresses, so the per-IP limiter in `backend/ratelimit.py`
would put every Claude user in one bucket. Key the limits on something else:

| Phase | Key | Limit (start here, tune from usage) |
|---|---|---|
| 1 (authless) | `Mcp-Session-Id` | 60 tool calls a minute, 1,000 a day per session |
| 1 | the whole server | at most 4 runner processes at once (a queue of 32 with a 10 s wait), and a daily ceiling on total runner CPU time |
| 2 (signed in) | the account | the monthly allowance of server runs from `docs/hosting.md`, plus 20 file conversions an hour |

Rules:

- **Do not rate-limit the handshake.** `initialize`, `tools/list` and `ping` are never limited, and
  no CDN or WAF rule may answer `403` or `429` to Anthropic's addresses. A blocked handshake shows
  up as "Couldn't reach the MCP server" (troubleshooting.md).
- **Over the limit, answer a tool error, not an HTTP error.** For example `isError: true`, "Devvy's
  hosted tools are busy; try again in a minute". Claude can then tell the person what happened.
  Keep `429` for clients that ignore the error.
- A new session ID per call gets around the per-session limit; the global cap is the backstop. If
  that happens a lot, phase 2's sign-in is the answer, not tighter global limits.
- The limiter is in memory. That is fine for one server (hosting.md: grow by moving to a bigger
  server), but it needs a shared store before adding a second.

## 4. Getting listed in the directory

Prerequisites (submission.md, review-criteria.md):

1. The server runs at a stable `https://` URL (`https://mcp.thedevvy.com/mcp`) on Streamable HTTP
   and is reachable from Anthropic's egress range.
2. Every tool has `title` and `readOnlyHint` or `destructiveHint`. Read and write operations are in
   separate tools (both hosted tools are read-only, so this holds). Descriptions are narrow and
   accurate, and say nothing that steers the model beyond the tool's job (the review checks for
   prompt-injection patterns).
3. Tested as a **custom connector** in Claude (Settings, Connectors, Add custom connector), calling
   each tool from a conversation, and in MCP Inspector.
4. Listing materials: documentation URL (`docs/guide/ai-assistants.md` or a page under
   thedevvy.com/ai/), privacy policy URL (<https://thedevvy.com/privacy.html>, updated to cover the
   hosted connector: what is processed, that arguments are not stored or logged, retention, contact),
   support contact (admin@thedevvy.com) and the icon.

Steps in the developer portal at <https://claude.ai/directory/manage> (any paid Claude plan can
submit; the owner does this, not an agent):

1. **Connection**: the server URL.
2. **Tools**: synced from the server; fix any flagged missing annotations on the server.
3. **Listing**: name (up to 100 characters), one-liner (up to 200), description (up to 2,000), 1–5
   categories, documentation URL, privacy policy URL, support contact, icon, and the URL slug
   (permanent once published).
4. **Use cases**: what people need first (nothing in phase 1), and that it reads data only.
5. **Company**: name, website, primary contact.
6. **Authentication**: none (phase 1); "Required when the server asks" with the OAuth client (phase 2).
7. **Data handling**: our own API; no health data or sponsored content.
8. **Test & launch**: confirm every tool was run. No credentials in the portal.
9. **Compliance**: the seven acknowledgments.
10. **Review and submit.**

After submission there is an automated policy scan, and by default the connector is listed as a
Community connector; some submissions also get a person's review. Status and feedback appear in
the portal; escalations go to `mcp-review@anthropic.com`.

### The local pieces and the directory

Separately from the hosted connector:

- **The Claude Desktop extension (`devvy.mcpb`) cannot be listed.** The directory no longer accepts
  desktop-extension (MCPB) listings (directory/publish.md,
  <https://claude.com/docs/connectors/building/mcpb.md>). It stays a download from our releases.
- **The Claude Code plugin can be submitted** through the same portal, as a plugin. It already
  passes `claude plugin validate --strict --profile directory`. The checklist is at
  <https://claude.com/docs/plugins/pre-submission-checklist.md>. Note that local MCP servers in a
  plugin load in Claude Code and Cowork but not in claude.ai chat
  (<https://claude.com/docs/plugins/platform-support.md>). A plugin that also pointed at the hosted
  connector would work in claude.ai too.

## 5. Plan

1. `backend/mcp_public.py` with the two tools, the runner limits and the session limiter; tests in
   the style of `backend/tests/test_mcp_server.py`. Deploy behind Caddy as `mcp.thedevvy.com`, with
   no WAF rules on `/mcp` beyond size limits.
2. Update the privacy policy, then test it as a custom connector in claude.ai, Desktop and Claude
   Code.
3. The owner submits it in the portal.
4. Phase 2: OAuth with lazy authentication, then the file tools with uploads.
