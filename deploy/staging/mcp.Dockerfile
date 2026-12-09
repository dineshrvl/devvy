# syntax=docker/dockerfile:1
# The hosted Claude connector (backend/mcp_public.py, docs/design/claude-connector.md): the backend
# image as it is, plus Node.js and the workflow runner (runner.mjs), which runs the catalogue's text
# tools. The backend image has neither (its file tools do not need them). compose.yml runs this with
# a different command; nothing else changes.
# Built by deploy.sh from the repository root, after the backend image:
#   docker build -f deploy/staging/mcp.Dockerfile --build-arg BACKEND_IMAGE=devvy-backend:staging -t devvy-mcp:staging .
# The context is cut down by mcp.Dockerfile.dockerignore to the app's sources.
ARG BACKEND_IMAGE=devvy-backend:staging
# The same Node.js image deploy.sh builds the website with (already on the VM).
ARG NODE_IMAGE=node:22.23.5-bookworm

# ---- the runner (runner.mjs), built from the app's sources: one file, no node_modules ----
FROM ${NODE_IMAGE} AS runner
WORKDIR /src/studio
COPY studio/package.json studio/package-lock.json ./
RUN npm ci --no-audit --no-fund --loglevel=error
COPY studio/ ./
RUN npm run build:runner

FROM ${NODE_IMAGE} AS node

# ---- the backend image, with Node.js (one binary) and the runner ----
FROM ${BACKEND_IMAGE}
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=runner /src/studio/dist-runner/runner.mjs /app/runner.mjs
ENV DEVVY_RUNNER_JS=/app/runner.mjs \
    DEVVY_NODE=/usr/local/bin/node
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD curl -fsS http://127.0.0.1:8002/health || exit 1
