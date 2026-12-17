# The devvy command (CI runner)

[Back to the guide](README.md)

`devvy` runs an API Client collection kept as files ([API collections in git](git-collections.md))
from a terminal or a CI job: every request in order, with its checks, Extract rules and scripts,
once or once per row of a data file. It prints what happened, writes JUnit, JSON or HTML reports,
and exits non-zero when a check fails, so a pipeline stops on a broken API.

It is the app's own Runner: the same request engine, the same checks, the same `pm` script API and
the same report formats. Only sending (Node's HTTP client) and the script sandbox (see below) are
its own.

## Install

Node 18 or later. The package is not on npm yet; build it from this repository:

```sh
cd studio && npm ci && npm run build:cli      # writes cli/dist/devvy.cjs
node ../cli/dist/devvy.cjs --help
```

or pack it and run the packed copy with npx:

```sh
cd cli && npm pack && npx ./devvy-cli-0.1.0.tgz --help
```

Once it is published, `npx devvy-cli run ...` will work without the build.

## Run a collection

```sh
devvy run devvy --env staging
devvy run devvy --env staging --reporter cli,junit --out-dir reports
devvy run devvy --folder Users --data users.csv --bail
```

| Option | What it does |
|---|---|
| `--env <name>` | Use an environment from the folder's `environments/` (its name, or its file name). |
| `--env-file <file>` | Use an environment from another file: a Devvy environment (YAML) or a Postman environment export (JSON). |
| `--var <name=value>` | Set a variable; repeat for more. Overrides the environment. |
| `--data <file>` | A CSV file with a header row, or a JSON array of objects: one iteration per row. Each column is a `{{variable}}` and `pm.iterationData`. |
| `--iterations <n>` | Run the list n times (when there is no data file). |
| `--folder <name>` | Run one folder of the collection. |
| `--bail` | Stop at the first request that fails (a failed check, or no response). |
| `--timeout <time>` | Time limit for each request: `10` or `10s` seconds, `500ms`. Default: each request's own (30 s unless set). |
| `--delay <ms>` | Wait between requests. |
| `--insecure` | Do not check TLS certificates (test servers with self-signed certificates only). |
| `--reporter <list>` | `cli` (the console), `junit`, `json`, `html`; comma separated. Default `cli`. |
| `--out <file>` | The file for the one file reporter. |
| `--out-dir <dir>` | Where file reporters write `devvy-report.xml`, `.json`, `.html`. Default: the current folder. |
| `--quiet` | Print only problems. `--no-color` (or `NO_COLOR`) for plain text. |

Exit codes: **0** every check passed; **1** a check failed, a request got no response, or a script
failed; **2** the run could not start (no such folder, an error in a collection file, an unknown
environment, a bad option).

The console shows each request with its status, size and time, every check (`ok` or `FAIL` with
the reason), what scripts logged, and a summary. The JUnit report has one test suite per request
and one test case per check (a request with no response is an error), which CI systems show as
test results.

Variables, from lowest to highest precedence: collection variables (`devvy.yaml`), the environment,
`DEVVY_VAR_*` environment variables and `--var`, the current data row, and values scripts set with
`pm.variables.set`. Extract rules and `pm.environment.set` change the environment for the rest of the run.

Cookies a server sets are sent back to it for the rest of the run (per host).

## Secrets

The files never hold secret values (see [Secrets](git-collections.md#secrets)). In CI, keep them in
the CI system's secret store and pass them as environment variables named `DEVVY_VAR_<name>`:

```sh
DEVVY_VAR_token=... devvy run devvy --env staging
```

The name is the variable's name as written (`DEVVY_VAR_apiKey`), or in capitals with `_` for any
other character (`DEVVY_VAR_APIKEY`, `DEVVY_VAR_CLIENT_SECRET` for `client-secret`). `--var name=value`
works too, but command lines can end up in logs; prefer environment variables. A request that uses a
variable with no value is not sent, and the run says which variable and how to pass it.

## Convert existing collections

```sh
devvy import postman_collection.json --out devvy
devvy import openapi.yaml --out devvy
devvy import staging.postman_environment.json --out devvy --force
devvy init devvy --name "Payments API"
```

`import` reads what the app's Import reads: Postman collections (v2.0, v2.1) and environments,
OpenAPI 3 and Swagger 2 (JSON or YAML), Insomnia exports, HAR files and curl commands. Secret values
in the source are left out and counted; enter them as secret variables. Postman test scripts are
kept as post-response scripts. `--force` replaces the files of a collection already in the folder.
`init` starts an empty collection.

## GitHub Actions

A ready workflow is in [docs/examples/github-actions-api-tests.yml](../examples/github-actions-api-tests.yml):
copy it to `.github/workflows/` of your repository, set the secrets it names, and every pull request
runs the collection and shows the results as test reports.

## Scripts and the sandbox

Pre-request and post-response scripts run as they do in the app: the same `pm` API (`pm.test`,
`pm.expect`, `pm.response`, `pm.environment`, `pm.variables`, `pm.iterationData`,
`pm.execution.setNextRequest` ...), the same 5-second limit, no network and no files.

In the app, scripts run in a Worker inside a sandboxed frame whose content security policy blocks
the network. In Node there is no such frame, and Node's own `vm` module is not a security boundary
(code can reach Node through the constructors of objects it is given). So the CLI runs each script
in [QuickJS](https://bellard.org/quickjs/), a separate JavaScript engine compiled to WebAssembly
(the `quickjs-emscripten` package): the script has its own memory and globals and nothing of Node:
no `require`, `process`, `fetch`, timers or files. All it receives is its input as text and a
console that collects lines. The time limit is checked while the script runs, so an endless loop
is stopped; memory (64 MB) and stack size are limited too. QuickJS ships inside the CLI as
WebAssembly, so there is nothing to compile on install (unlike native modules such as isolated-vm).

Differences from the app: there are no timers (`setTimeout`) in scripts, `btoa` and `atob` are
provided, and `TextEncoder`, `URL` and `crypto` are not.

## Not supported yet

- gRPC items are skipped (they need the Devvy engine); WebSocket and SSE items are skipped, as in the app's Runner.
- OAuth 2.0 grants that need a person (authorization code, device code) cannot run; client
  credentials, password and refresh-token grants fetch their token as in the app.
- HTTP proxies (`HTTPS_PROXY`) are not used; requests go straight to the server.
- Client certificates (mutual TLS).
