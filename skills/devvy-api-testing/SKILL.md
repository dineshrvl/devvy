---
name: devvy-api-testing
description: Write and run API tests with Devvy Studio's git collections and the devvy command. Use when the user wants API or HTTP endpoint tests kept as files in a repository, asks to add a request, a check or an environment to a Devvy collection folder (devvy.yaml), wants to run a collection from a terminal or in CI (GitHub Actions or another pipeline), asks about devvy run options, exit codes, reports or DEVVY_VAR_ secrets, or wants a Postman or OpenAPI file turned into a Devvy collection.
license: AGPL-3.0-only
metadata:
  source: devvy
  owner: Devvy
  version: 1.0.0
  tags: devvy, api, testing, ci
  tools: rest-api-tester
---

# API tests with Devvy collections and the devvy command

A Devvy API Client collection can live in a repository as plain files: one YAML file per request,
one directory per folder, one file per environment. The `devvy` command runs it from a terminal or
a CI job and exits non-zero when a check fails. Secret values are never in the files.

The full references are `docs/guide/git-collections.md` (the file format) and `docs/guide/cli.md`
(the command) in the Devvy repository (https://github.com/dineshrvl/devvy). Read them when a field
or an option is not covered here.

## Steps

1. **Find the collection.** Look for a folder with a `devvy.yaml` whose first line is
   `devvy: collection` (by convention `devvy/` at the top of the repository). If there is none,
   start one (`devvy init devvy --name "Payments API"`) or convert what the user has
   (`devvy import postman_collection.json --out devvy`; it also reads OpenAPI 3, Swagger 2,
   Insomnia, HAR and curl).
2. **Get the command.** It needs Node 18 or later. Until the package is on npm, build it from a
   checkout of the Devvy repository:

   ```sh
   cd studio && npm ci && npm run build:cli      # writes cli/dist/devvy.cjs
   node ../cli/dist/devvy.cjs --help
   ```

   Below, `devvy` stands for `node <path>/cli/dist/devvy.cjs`.
3. **Write or change request files** in the format below. Keep the diff small: only the fields
   that differ from the defaults.
4. **Put every secret in a variable.** Declare it with `secret: true` and no value, and refer to
   it as `{{name}}`. Never write a token, password or key into a file.
5. **Run it** and read the output: `devvy run devvy --env local`.
6. **Fix what failed**, then run again until the exit code is 0. A failing check may be a wrong
   test or a real defect in the API: say which, and do not weaken a check to make it pass.
7. **Add it to CI** when the user asks (the example below).

## The folder

```text
devvy/
  devvy.yaml                  the manifest
  environments/
    local.yaml
    staging.yaml
  health.yaml                 a request outside folders
  users/
    _folder.yaml              the folder's name and request order (optional)
    create-user.yaml
    list-users.yaml
```

Files are named after the request: lower case, `-` for spaces. One level of folders only. Use
`.yaml`.

`devvy.yaml`:

```yaml
devvy: collection
version: 1
name: Payments API
order:                # top-level folders and requests, in order
  - users
  - health.yaml
variables:            # collection variables: below the environment in precedence
  - key: apiVersion
    value: v2
environments:
  - local
  - staging
```

`environments/staging.yaml`:

```yaml
name: Staging
variables:
  - key: baseUrl
    value: https://staging.example.com
  - key: token
    secret: true      # the name only, never the value
```

A request, `users/create-user.yaml`:

```yaml
name: Create user
method: POST
url: '{{baseUrl}}/users'
headers:
  - key: Accept
    value: application/json
auth:
  type: bearer
  token: '{{token}}'
body:
  type: json
  content: |
    { "name": "{{name}}", "role": "admin" }
tests:
  - type: status
    expected: '201'
  - type: jsonpath
    target: $.name
    expected: Ada
extract:
  - name: userId
    from: json
    expr: $.id
scripts:
  post: |
    pm.test('has an id', () => pm.expect(pm.response.json().id).to.be.a('string'));
```

- `method` defaults to `GET`; `body.type` is `none`, `json`, `text`, `xml`, `form`, `multipart`,
  `binary` or `graphql`.
- `tests` are the checks: `type` is `status`, `time`, `header`, `body`, `jsonpath` or
  `jsonpath-exists`, with `target` and `expected`.
- `extract` copies a value from the response into a variable for the requests that follow: `from`
  is `json`, `header`, `cookie`, `regex` or `status`.
- `scripts.pre` and `scripts.post` use the `pm` API (`pm.test`, `pm.expect`, `pm.response`,
  `pm.variables`, `pm.environment`). They run in a sandbox: no network, no files, no timers, 5
  seconds.
- `auth` secret fields (`token`, `password`, `apiKey`, `clientSecret`…) hold only a `{{variable}}`.
  A literal value there is ignored with a warning.
- Requests run folder by folder in `order`, then the requests outside folders.

## Run

```sh
devvy run devvy --env staging
devvy run devvy --env staging --reporter cli,junit --out-dir reports
devvy run devvy --folder Users --data users.csv --bail
```

| Option | What it does |
|---|---|
| `--env <name>` | An environment from `environments/` |
| `--env-file <file>` | An environment from another file (Devvy YAML or a Postman environment export) |
| `--var <name=value>` | Set a variable; repeat for more |
| `--data <file>` | A CSV with a header row, or a JSON array of objects: one iteration per row |
| `--iterations <n>` | Run the list n times |
| `--folder <name>` | Run one folder |
| `--bail` | Stop at the first request that fails |
| `--timeout <time>` | Per request: `10`, `10s`, `500ms` |
| `--delay <ms>` | Wait between requests |
| `--insecure` | Do not check TLS certificates (test servers only) |
| `--reporter <list>` | `cli`, `junit`, `json`, `html`, comma separated |
| `--out <file>`, `--out-dir <dir>` | Where reports go (`devvy-report.xml`, `.json`, `.html`) |
| `--quiet`, `--no-color` | Only problems; plain text |

Exit codes: **0** every check passed. **1** a check failed, a request got no response, or a script
failed. **2** the run could not start (no such folder, an error in a file, an unknown environment,
a bad option): fix the file or the command, not the API.

Variables, lowest to highest: collection variables, the environment, `DEVVY_VAR_*` and `--var`, the
current data row, values set by scripts.

## Secrets

Pass each secret as an environment variable named `DEVVY_VAR_<name>`:

```sh
DEVVY_VAR_token=... devvy run devvy --env staging
```

The name is the variable's name as written (`DEVVY_VAR_apiKey`), or in capitals with `_` for other
characters (`DEVVY_VAR_CLIENT_SECRET` for `client-secret`). A request that uses a variable with no
value is not sent, and the run says which variable is missing. Prefer environment variables to
`--var` for secrets: command lines end up in logs.

## CI: GitHub Actions

```yaml
name: API tests
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  api-tests:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - name: Get the devvy command
        run: |
          git clone --depth 1 https://github.com/dineshrvl/devvy "$RUNNER_TEMP/devvy-src"
          (cd "$RUNNER_TEMP/devvy-src/studio" && npm ci --no-audit --no-fund && npm run build:cli)
          echo "DEVVY=node $RUNNER_TEMP/devvy-src/cli/dist/devvy.cjs" >> "$GITHUB_ENV"
      - name: Run the API collection
        run: $DEVVY run devvy --env staging --reporter cli,junit --out-dir reports
        env:
          DEVVY_VAR_token: ${{ secrets.API_TOKEN }}
      - uses: actions/upload-artifact@v4
        if: always()
        with: { name: api-test-report, path: reports/ }
```

The values come from the repository's secrets (**Settings > Secrets and variables > Actions**),
which the user sets. A fuller workflow that shows each check as a test result is
`docs/examples/github-actions-api-tests.yml` in the Devvy repository. In another CI system the job
is the same two steps: get the command, then `devvy run` with the secrets as `DEVVY_VAR_*`.

## Rules

- No secret values in any file, in a command you write down, or in the conversation. Ask the user
  to set them where they keep secrets.
- Run against the environment the user names. Do not send requests that change data (POST, PUT,
  PATCH, DELETE) to a production address unless the user asked for exactly that.
- Do not delete or loosen a check to get a pass. Report a real failure as one.
- `--insecure` is for test servers with self-signed certificates only.
- Not run by the command: gRPC, WebSocket and SSE items; OAuth 2.0 grants that need a person;
  HTTP proxies; client certificates. Say so if the collection relies on them.

## Done means

- `devvy run` exits 0 for the collection (or the user has the list of checks that fail and why).
- New requests have at least one check each, and every secret is a `secret: true` variable.
- The user knows the command to run it, and which `DEVVY_VAR_*` values it needs.
