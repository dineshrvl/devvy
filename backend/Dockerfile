# syntax=docker/dockerfile:1
# Devvy backend for a public server: the file tools only (see public_guard.py).
# Public mode is switched on by the deployment (DEVVY_PUBLIC=1 in deploy/staging/compose.yml), not here:
# the licence service runs from this image too. scripts/docker_start.sh refuses to start without it set.
# Build from the backend folder:  docker build -t devvy-backend backend
# Versions are pinned: the base image here, Python packages in requirements.lock. Upgrade on purpose.
FROM python:3.11.18-slim-bookworm

# The engines the tool routes drive. Each one missing only switches its tools off.
# html (Chrome) and latex (Tectonic) are left out: public mode does not serve them.
# Ghostscript (AGPL) is left out too: PDF compression uses its own engine (pypdf, Pillow, qpdf).
RUN apt-get update && apt-get install -y --no-install-recommends \
        ffmpeg \
        tesseract-ocr tesseract-ocr-eng \
        qpdf libheif-examples \
        libreoffice-writer-nogui libreoffice-calc-nogui libreoffice-impress-nogui \
        fonts-dejavu-core fonts-liberation2 fonts-crosextra-carlito fonts-crosextra-caladea \
        tini curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.lock .
# extra_ca: only for building behind a TLS-inspecting proxy (docker build --secret id=extra_ca,src=ca.crt).
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -f /run/secrets/extra_ca ]; then export PIP_CERT=/run/secrets/extra_ca; fi; \
    pip install --no-cache-dir -r requirements.lock

COPY . .

# Never root. Everything the server writes goes to /data (a volume).
RUN useradd --create-home --uid 10001 devvy && mkdir -p /data && chown devvy:devvy /data
USER devvy

ENV APP_MODE=web \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app \
    DEVVY_TRUST_PROXY=1 \
    DEVVY_DATA_DIR=/data \
    U2NET_HOME=/data/models \
    HOME=/data/home \
    DATABASE_URL=sqlite+aiosqlite:////data/devvy.db \
    TMPDIR=/data/tmp

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 CMD curl -fsS http://127.0.0.1:8000/api/ || exit 1

ENTRYPOINT ["/usr/bin/tini", "--", "/app/scripts/docker_start.sh"]
