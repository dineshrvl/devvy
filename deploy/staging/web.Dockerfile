# Caddy with the website and the hosted app inside. Build deploy/staging/web first (build-web.sh).
# Shipping the files in the image makes each deploy an atomic swap: no half-copied site.
FROM caddy:2.11.9-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY web/site /srv/site
COPY web/app /srv/app
