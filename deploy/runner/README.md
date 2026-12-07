# Devvy remote workflow runner

Runs your scheduled workflows on a server, so they keep running when your computer is off. It is the
Devvy engine in server mode with Node.js and the workflow runner (`runner.mjs`), the scheduler on,
and a token required on every request. Full guide: [docs/workflows-scheduling.md](../../docs/workflows-scheduling.md).

## Build and start

From the repository root:

```sh
docker build -f deploy/runner/Dockerfile -t devvy-runner .

TOKEN="$(openssl rand -base64 32)"   # keep it: the app needs it
docker run -d --name devvy-runner --restart unless-stopped \
  -p 127.0.0.1:8080:8080 -v devvy-runner:/data \
  -e DEVVY_RUNNER_TOKEN="$TOKEN" \
  devvy-runner
```

Put HTTPS in front of it (Caddy, nginx, a cloud load balancer) and publish only that. For example,
with Caddy: `runner.example.com { reverse_proxy 127.0.0.1:8080 }`.

Then in the app: Workflows, open a workflow, **Schedule**, **Remote runner**, enter
`https://runner.example.com` and the token, **Connect**. Schedules you save there are kept and run
on the runner.

## Settings

| Variable | |
| --- | --- |
| `DEVVY_RUNNER_TOKEN` | Required, at least 24 characters. Sent by the app as `Authorization: Bearer <token>` (or `X-Devvy-Key`). |
| `DEVVY_SECRET_<NAME>` | Secret variables for workflows (`{{env.NAME}}`), for workflows that allow secrets. |
| `DEVVY_VAR_<NAME>` | Plain variables, when you do not want them stored with the schedule. |
| `TZ` | Not needed: each schedule has its own time zone. |

Data (schedules, run history) is in the `/data` volume.

## Security

- Every request needs the token, the health check included. Anyone with the token can run commands
  and workflows on the server: treat it like an SSH key, and rotate it by restarting with a new one.
- Webhooks (`POST /api/hooks/<id>/<token>`) do not need the runner token: each has its own random
  32-byte token in its address. Make a new address from the Schedule panel if one leaks.
- Public mode (the hosted file tools) is never on here, and nothing here is reachable without a token.
- The container runs as a non-root user. Give it only the network access your workflows need.

## Check it

```sh
curl -H "Authorization: Bearer $TOKEN" https://runner.example.com/api/cron/status
```

`"executes": true` and `"workflows": true` mean schedules and workflows will run.
