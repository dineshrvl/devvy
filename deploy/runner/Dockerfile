# syntax=docker/dockerfile:1
# Devvy remote workflow runner: the engine in server mode, Node.js and runner.mjs, with the
# scheduler on. Every request needs DEVVY_RUNNER_TOKEN. See README.md here and
# docs/workflows-scheduling.md.
#
# Build from the repository root:
#   docker build -f deploy/runner/Dockerfile -t devvy-runner .
# Run:
#   docker run -d --name devvy-runner -p 8080:8080 -v devvy-runner:/data \
#     -e DEVVY_RUNNER_TOKEN="$(openssl rand -base64 32)" devvy-runner

# ---- the workflow runner (runner.mjs), built from the app's sources ----
FROM node:22.12-bookworm-slim AS runner
WORKDIR /src/studio
COPY studio/package.json studio/package-lock.json ./
RUN npm ci --no-audit --no-fund --loglevel=error
COPY studio/ ./
RUN npm run build:runner

# ---- the engine ----
FROM python:3.13.9-slim-bookworm
# Node.js runs scheduled workflows (one binary, no npm needed at run time).
COPY --from=node:22.12-bookworm-slim /usr/local/bin/node /usr/local/bin/node
RUN apt-get update && apt-get install -y --no-install-recommends tini ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY backend/requirements-engine.lock .
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -f /run/secrets/extra_ca ]; then export PIP_CERT=/run/secrets/extra_ca; fi; \
    pip install --no-cache-dir -r requirements-engine.lock
COPY backend/ .
COPY --from=runner /src/studio/dist-runner/runner.mjs /app/runner.mjs

# Never root. Schedules, run history and the licence live in /data (a volume).
RUN useradd --create-home --uid 10001 devvy && mkdir -p /data && chown devvy:devvy /data
USER devvy
ENV DEVVY_DATA_DIR=/data \
    DEVVY_RUNNER_JS=/app/runner.mjs \
    PYTHONUNBUFFERED=1
VOLUME /data
EXPOSE 8080

# The health check needs the token too: nothing on the runner answers without it.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD python -c "import os,urllib.request as u; u.urlopen(u.Request('http://127.0.0.1:8080/api/', headers={'Authorization': 'Bearer ' + os.environ['DEVVY_RUNNER_TOKEN']}), timeout=5)"

ENTRYPOINT ["tini", "--"]
# --remote: listen on all addresses, Host check off, token required on every request, public mode
# never on. engine.py refuses to start without a token of 24 characters or more.
CMD ["python", "engine.py", "--remote", "--port", "8080"]
