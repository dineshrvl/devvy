# Your organisation's own Devvy, with its tool catalog

One host runs the Devvy web app and backend for your organisation, deployed by your CI/CD from your
repository. The same backend is your **tool catalog**: tool repositories publish to it, and every
employee's desktop app (and editor extension) subscribes to it and receives new and updated tools in
the app. The whole flow is described in [docs/guide/onboard-a-tool.md](../../docs/guide/onboard-a-tool.md#your-organisations-catalog).

```
tool repo ──CI: devvy-tool publish --to──▶  https://devvy.example.com/api/catalog/publish
                                                      │ checks the package, re-signs catalog.json
desktop apps ◀── catalog.json (signed) + zips ────────┘ every 6 hours, and on "Check now"
```

## Set up (once)

1. **A key pair** for signing the catalog (the same kind of key as company tool packs):
   ```bash
   node tools/devvy-tool/devvy-tool.mjs keygen acme-1
   ```
   Keep the private key secret (CI secret or the host's env file). The public key `acme-1:…` goes to
   every app: Settings > Tool packs > **Add company pack key** (or ship it in your signed company policy).
2. **A publish token**: any long random string, e.g. `openssl rand -hex 32`. Tool repositories
   send it as `DEVVY_CATALOG_TOKEN`.
3. **DNS**: point `devvy.example.com` at the host. Caddy gets the certificate.
4. **Deploy**: copy [`ci-deploy.yml`](ci-deploy.yml) to `.github/workflows/` in your repository and set
   the variables and secrets it lists. Or by hand on the host:
   ```bash
   # /etc/devvy/org.env: DEVVY_HOST, DEVVY_CATALOG_KEY_ID, DEVVY_CATALOG_PRIVATE_KEY, DEVVY_CATALOG_PUBLISH_TOKEN
   (cd studio && npm ci && VITE_HOSTED=1 VITE_BACKEND_URL=https://devvy.example.com npx vite build)
   mkdir -p deploy/org-hosted/web && cp -r studio/dist deploy/org-hosted/web/app
   docker compose -f deploy/org-hosted/compose.yml --env-file /etc/devvy/org.env up -d --build
   ```
5. **Check**: `curl https://devvy.example.com/api/catalog/` shows the catalog's name, its key
   (`trustKey`) and how many tools it has.

## Publish tools to it

From a tool's repository (made with `devvy-tool init`), the generated workflow
`.github/workflows/devvy-tool.yml` validates, tests and packs the tool on every push, and publishes it
on every release when the repository has the variable `DEVVY_CATALOG_URL=https://devvy.example.com`
and the secret `DEVVY_CATALOG_TOKEN`. By hand:

```bash
DEVVY_CATALOG_TOKEN=… node .devvy-tool/devvy-tool.mjs publish --to https://devvy.example.com
```

The server refuses a package whose checksums do not match, an invalid manifest, and a version that
is not newer than the one listed (set `DEVVY_CATALOG_ALLOW_REPUBLISH=1` to allow replacing one).

## Subscribe the apps

In each app: Settings > Tool catalogs > `https://devvy.example.com` > Subscribe (Enterprise). The app
checks the catalog's signature with your key, installs its tools (turn **New tools** off to install
only the ones you pick), and updates them when a newer version is published. Each package's sha256 is
checked against the signed catalog before it is installed, and tools that run a program or a service
still ask each person for their trust before their first run.

## Company server (optional)

The same host can also be your **company server**: people sign in with your identity provider
(Google Workspace, Microsoft Entra, Okta, Keycloak, or a sign-in proxy), onboarded tools run here
for them ("Where tools run: Company server" in the apps), and each person's favourites, collections
and settings follow them between devices. Turn it on in `/etc/devvy/org.env`:

```bash
DEVVY_PUBLIC=0
DEVVY_COMPANY_SERVER=1
DEVVY_COMPANY_SECRET_KEY=…          # openssl rand -base64 48; keep a copy with your backups
DEVVY_COMPANY_AUTH=oidc
DEVVY_OIDC_ISSUER=https://accounts.google.com
DEVVY_OIDC_CLIENT_ID=…  DEVVY_OIDC_CLIENT_SECRET=…
DEVVY_COMPANY_ADMINS=it@example.com
```

and build the web app with `VITE_COMPANY_SERVER=1` as well. The backend refuses to start in company
mode without sign-in configured. Roles (`company/roles.example.json`), proxy sign-in, backups and the
security model: [docs/guide/company-server.md](../../docs/guide/company-server.md).

## What the hosted instance does not do (public mode)

Without the company server, it runs in public mode (`DEVVY_PUBLIC=1`): it never runs tools' programs, containers or services, and
its tool host is off. Tools with a `command`, `container` or local `http` backend run in each person's
desktop app or editor extension, on their own computer. In the hosted web app, people can use the
client-side tools and the tools that call a remote https service.
