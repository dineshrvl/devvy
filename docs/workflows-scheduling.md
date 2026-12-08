# Scheduled and deployed workflows

Workflows run in the app when you press Run. They can also run on their own:

- **On this computer**, on a schedule or a webhook, while the desktop app is running (it can keep
  running in the tray with the window closed).
- **On a remote runner**, a small server you deploy with Docker, so they run when your computer is off.
- **Anywhere with Node.js**, by exporting the workflow and running `node runner.mjs`: GitHub Actions,
  a crontab line on a Linux server, or by hand.

Automatic runs need Pro (feature `batch`: "Run a tool or workflow on a whole folder, watch folders
and schedules"): anything that starts by itself (a schedule, an interval, a catch-up, a webhook).
Running a workflow by hand, and **Run now** on a schedule, stay free. See [Pro](#pro) for the exact rule.

## Pieces

| Piece | Where | What it does |
| --- | --- | --- |
| Workflow runner | `studio/src/runner`, built into one file `runner.mjs` by `npm run build:runner` | Runs a workflow JSON with Node.js, using the same engine and steps as the app. |
| Scheduler | `backend/scheduling` in the engine | Keeps schedules and run history in SQLite, fires them, starts the runner. |
| API | `/api/cron/*`, `/api/hooks/*` | The Cron Manager's API, extended for workflows, webhooks and history. |
| Schedule panel | Workflows, **Schedule** button | Trigger, inputs, on/off, history and logs, Run now, webhook address, export. |
| Cron Manager | DevOps, Cron Manager | Command jobs and workflow schedules side by side. |
| Tray icon | `studio/src-tauri/src/tray.rs` | Keeps the app (and so the engine) running with the window closed. |
| Remote runner | `deploy/runner` | The engine in server mode with Node.js, behind a token. |

## The workflow runner

```
node runner.mjs run <workflow.json> [--input name=value ...] [--engine URL] [--json]
```

The file can be a workflow, a file exported from the app (`*.devvy-workflow.json`; the first workflow
runs, or the one named with `--workflow`; the others are available to Run workflow steps), or the run
bundle the scheduler writes (`{workflow, workflows, inputs, vars}`).

| Option | |
| --- | --- |
| `--input name=value` | A workflow input, by its step id. `name:=<json>` for a JSON value, `name=@file` for a file's contents (a file input gets the file). |
| `--inputs file.json` | Inputs from a JSON object. |
| `--var NAME=value` | A variable for `{{env.NAME}}`. |
| `--allow-secrets` | Let the workflow read secret variables. Also on when the workflow has "Use secret variables" on. |
| `--engine URL` | The Devvy engine for steps that need it (backend tools, Python, shell, SSH, AI). Default `DEVVY_ENGINE_URL`. The key comes from `DEVVY_ENGINE_KEY` (or `--key`, which the process list shows). |
| `--out dir` | Where Output steps save files (default `./devvy-output`). |
| `--log file` | Also write the run log to a file. |
| `--timeout seconds` | Stop the run after this long. |
| `--json` | Print the result as one line of JSON: `{status, error, ms, outputs, steps, files}`. |

Exit codes: `0` done, `1` the workflow failed, `2` bad arguments or file, `3` cancelled or timed out.
Progress lines go to stderr.

How steps run without the app:

- **Tool steps** use the same tool registry. Tools that run on the backend call the engine (with
  `--engine`); without an engine they fail with "Backend not connected".
- **API request steps** go through the engine's HTTP proxy when there is an engine, otherwise
  straight from Node (then "Check TLS certificates: off" has no effect).
- **JavaScript steps** run in their own worker thread, started with an empty environment and a
  memory limit, inside a fresh `node:vm` context. The context holds only `input`, `options` and
  `vars` (copied in as JSON, so they are plain data) and `console` (`log`, `info`, `warn`, `error`,
  as in the app). There is no `require`, `process`, timers, network, `eval` or `new Function`, and
  the `DEVVY_SECRET_*` variables are not in the worker's environment. The result comes back as JSON
  (a string stays text). The time limit applies; a step that waits on a promise that never settles
  fails. This is a best-effort isolation of plain JavaScript, not a hardened sandbox like a separate
  OS process or container: still run only workflows you trust, which is also what the app asks of
  imported workflows.
- **Python, shell, SSH and AI steps** call the engine, like in the app.
- **Output steps** that download or save a file write it to `--out`.
- **Saved API request steps** need the API client's saved requests, which live in the app: they do
  not run headless.

### Variables and secrets

Workflows read variables with `{{env.NAME}}`. In the app they come from the active environment.
Headless there is no such store (it is in the app's local storage, not in a documented file), so:

- `DEVVY_VAR_<NAME>=value` in the environment becomes a plain variable `NAME`.
- `DEVVY_SECRET_<NAME>=value` becomes a secret variable `NAME`, visible only with `--allow-secrets`
  or when the workflow allows secrets.
- A schedule carries the plain variables of the active environment when you save it. Secret ones
  are never sent: set them as `DEVVY_SECRET_<NAME>` where the schedule runs (the engine passes its
  environment to the runner; for the desktop app, set them in the environment the app starts in).

## Schedules

A schedule is a row in the engine's database (`<data dir>/devvy.db`, tables `devvy_schedules` and
`devvy_schedule_runs`). A workflow schedule holds a **copy** of the workflow (and of the workflows
it calls), since workflows live in the app: save the schedule again after you change the workflow.
Pinned data is not sent.

Fields (all of `/api/cron/create` and `PUT /api/cron/<id>`):

| Field | |
| --- | --- |
| `name`, `description`, `enabled` | As in the Cron Manager. |
| `kind` | `command` (a shell command, the Cron Manager's jobs) or `workflow` (when `workflow` is sent). |
| `trigger` | `cron`, `interval` or `webhook`. |
| `expression` | Cron, 5 fields, or 6 with seconds first, or `@daily` style (not `@reboot`). |
| `intervalMinutes` | For `interval`: every N minutes, counted from the last planned run. |
| `timezone` | IANA name for cron schedules (default UTC); daylight saving is handled. |
| `workflow`, `workflows`, `workflowId`, `workflowName` | The workflow to run, its sub-workflows, and the app's id to find its schedules. |
| `inputs` | Values for the workflow's input steps. |
| `vars` | Plain variables `[{key, value}]` (anything marked secret is dropped). |
| `graceMinutes` | Missed runs: see below. Default 60. |
| `timeoutMinutes` | Stop a run after this long. Default 30. |

Answers add `nextRun`, `lastRun`, `lastStatus`, `lastError`, `running`, and `webhookUrl` (a path)
for webhook schedules.

Other routes:

| Route | |
| --- | --- |
| `GET /api/cron/status` | `{executes, scheduler, remote, pro, node, runner, workflows, enabled, total, message}`: whether this backend runs schedules, and with which Node.js and runner. |
| `GET /api/cron/list?workflowId=` | All schedules, or those of one workflow. |
| `PATCH /api/cron/<id>/toggle` | On or off. |
| `POST /api/cron/<id>/run` | Run once now (free). Body `{"inputs": {...}}` optional. |
| `GET /api/cron/<id>/runs`, `GET /api/cron/<id>/runs/<run>` | History (last 20 runs: status, trigger, start, duration, summary, error) and one run with its log. |
| `POST /api/cron/<id>/webhook/rotate` | A new webhook address; the old one stops working. |
| `POST /api/cron/preview` | Next run times for `{trigger, expression, intervalMinutes, timezone, count}`. |
| `POST /api/hooks/<id>/<token>` | Start a webhook schedule. A JSON object body fills the workflow inputs by name; any other body goes to an input called `body`. Answers 202 with the run id. |

### When schedules run

- The scheduler runs only in the **local engine started by a Devvy app** (it has a key) or a
  **remote runner** (it has a token). Never in public mode (`DEVVY_PUBLIC=1`), and never in a
  backend without a key, which only keeps definitions (the Cron Manager says so).
- It checks every 5 seconds. A run due while the previous one of the same schedule still runs is
  recorded as skipped. At most 4 runs at a time.
- **Missed runs** (the computer was off or asleep, or the app was closed): when the engine starts,
  or a run is found more than a minute late, the schedule runs **once** if the planned time is
  within `graceMinutes` (default 60), recorded as `catch-up`; otherwise the run is recorded as
  `missed` and skipped. Either way the next run is planned from now.
- **Commands** run in a shell from your home folder, with the engine's environment minus its key.
- **Workflows** run with `node runner.mjs`, with the engine's address and key in the environment (never
  in the arguments). The runner's stdout (JSON result) and stderr (log) are kept with the run.

### Node.js

Workflows need Node.js 20 or newer. The engine uses `DEVVY_NODE` if set, else `node` on PATH (the
engine adds the usual install folders to PATH, so an app opened from Finder or the Start menu finds
it). Without it, runs fail with "Scheduled workflows need Node.js 20+ installed (nodejs.org)".
Command jobs do not need Node.js.

`runner.mjs` ships inside the engine folder (the desktop app's `engine/` resource and the engine zip
the VS Code extension downloads), so the engine finds it next to its executable. `DEVVY_RUNNER_JS`
overrides; a source checkout uses `studio/dist-runner/runner.mjs`.

Known limitation: Node.js is not bundled. A later version could ship a Node.js binary with the
engine (about 40 MB per platform) or compile the runner into a single executable (Node's SEA).

### Keeping the app running

Schedules fire only while the engine runs, and the desktop app's engine lives as long as the app.
In the Schedule panel (this computer), turn on **Keep running in the background for scheduled
workflows**: closing the window then hides it to the system tray (menu bar on a Mac) while at least
one schedule is on. The tray icon has **Open** and **Quit**. The setting is kept in
`<data dir>/desktop.json`. On Linux the tray needs `libayatana-appindicator3-1`.

Follow-up: **Start at login** (tauri-plugin-autostart) is not in this build; the panel hides the option.

### Pro

One rule, `needs_pro` in `backend/scheduling/scheduler.py`, used both when a schedule is saved and
when it runs. It is the same for every kind of schedule (a workflow or a plain command) and every
trigger (cron, interval, webhook):

| What | Needs Pro (feature `batch`)? |
| --- | --- |
| **Run now** (`POST /api/cron/<id>/run`, trigger `manual`) | No. Free, on any schedule, switched on or off. |
| Running a workflow by hand in the app, or with `node runner.mjs` | No. |
| An **automatic** run: schedule, interval, catch-up after a missed run, webhook | Yes. Checked when it fires; without Pro the run is recorded as `skipped` with "Scheduled runs are part of Devvy Studio Pro". |
| Saving a schedule that is **switched on** (create, update, or turning it on with toggle) | Yes, because it would run by itself: 402 `pro_required` otherwise. |
| Saving a schedule that is **switched off** | No. It can be kept and run with Run now. |

- A remote runner has no licence of its own: it treats every run as allowed, and the app checks Pro
  before it saves a schedule there.

## Webhooks

A webhook schedule has an address `/api/hooks/<id>/<token>`, with 32 random bytes as its token,
compared in constant time. The token is the only credential, so the engine's key (or the runner's
token) is not needed for this one route; every other route still needs it. On this computer the
address works only on 127.0.0.1, while the app runs; on a remote runner it is reachable through the
runner's address. Make a new address from the Schedule panel if one leaks.

```sh
curl -X POST -H 'Content-Type: application/json' -d '{"city": "Oslo"}' \
  https://runner.example.com/api/hooks/<id>/<token>
```

## Remote runner

`deploy/runner/Dockerfile` (see its README): the engine started with `engine.py --remote --port 8080`,
Node.js 22 and `runner.mjs`, with the scheduler on.

- `DEVVY_RUNNER_TOKEN` (24 characters or more) is required to start, and on **every** request, the
  health check included, as `Authorization: Bearer <token>` or `X-Devvy-Key`. The Host check of
  the local engine is off (the runner is reached by its own name); webhooks carry their own token.
- Public mode is never on. Run it behind HTTPS.
- In the app: Schedule, **Remote runner**, address and token, **Connect**. The schedule is pushed with
  the same `/api/cron` API. The address and token are kept on this device (local storage).

## Export, for people without a runner

In the Schedule panel, **No runner? Export it**:

- **GitHub Actions**: downloads the workflow file and a `.yml` for `.github/workflows/`. Put
  `runner.mjs` and the workflow file in a `devvy/` folder of the repository. It runs
  `node devvy/runner.mjs run devvy/<file> --json` on `schedule:` (UTC; GitHub may start late) and
  on demand, passes plain variables as `DEVVY_VAR_*` and secrets from repository secrets as
  `DEVVY_SECRET_*`, and uploads `devvy-output` as an artifact. Webhook schedules become
  `repository_dispatch`.
- **Crontab line** for a Linux server with Node.js 20+: copies
  `30 2 * * * node /opt/devvy/runner.mjs run /opt/devvy/<file> --json >> /var/log/devvy-<name>.log 2>&1`.
  Crontab uses the server's time zone.
- An "every N minutes" schedule is written as cron only when it is exact, counted from midnight:
  `*/15 * * * *`, `0 */2 * * *`, or several lines when the minutes past the hour change (every 90
  minutes is `0 */3 * * *` and `30 1,4,7,… * * *`). An interval that does not divide a day (such as 7
  or 100 minutes) cannot repeat in cron: the export says so instead of approximating it. GitHub runs
  schedules at most every 5 minutes, so shorter intervals are not scheduled there either.

Without an engine, steps that need one (backend tools, Python, shell, SSH, AI) fail; use a remote
runner for those.

## Security notes

- Nothing runs without a key or token: the scheduler, Run now and webhooks are refused (404/409) in
  a backend that has neither, and public mode refuses every `/api/cron` and `/api/hooks` path
  (`public_guard.py` is an allowlist; see `tests/test_scheduling.py`).
- Webhook tokens: `secrets.token_urlsafe(32)`. The token only appears in its schedule's `webhookUrl`, which itself needs the key (or runner token) to read.
- The runner gets the engine key in its environment, never in its arguments; temporary run files
  are private to the user and removed after the run. Command jobs do not get the key.
- Run logs are capped at 200 KB and history at 20 runs per schedule.

## Tests

- `backend/tests/test_scheduling.py`: persistence, next runs and time zones, missed runs and the
  grace window, one run at a time, history cap, webhook tokens, the Pro gate, nothing running
  without a key, the scheduler never starting in public mode, the public guard, the remote guard.
- `studio/src/runner/runner.test.ts`: arguments and inputs, variables, the JavaScript step sandbox
  (console, results, time limit, cancelling, and that no value reaches Node's `process`), a value,
  API request (mocked), JavaScript and output chain, exit codes.
- `studio/src/workflows/ui/schedule.test.tsx`: trigger forms, payload, exports, the panel and its
  cron preview. `studio/src/tools/devvy/devops-screens.test.tsx`: the Cron Manager with workflow schedules.
- `studio/src-tauri/src/tray.rs`: settings and status parsing.
