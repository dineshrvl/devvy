# Marketplace security

The Marketplace lets people install tools written by strangers. A malicious plugin is the main
risk, and this page says what stops each attack, and, at the end, what nothing stops yet.
Format and publishing flow: [Publish a plugin](../guide/publish-a-plugin.md).

## The design in one paragraph

A plugin is data (devvy-tool v1 tools: sandboxed scripts, HTTP forms, framed web pages), never a
program that runs with the app's rights. It is listed by a public pull request that contains the
whole package, so the bytes that will be installed are reviewed and stay in this repository. The
deploy signs one list of plugins (`/marketplace/index.json`) with an Ed25519 key; each entry pins its
package's SHA-256 and size, and packages are served from the same site as the list. The app
verifies the signature, then the hash, then re-derives the permissions from the package itself,
shows them in plain words, and enforces them at run time. Nothing is installed or updated without
the person choosing it, and no server keeps anything about who installed what.

## What is checked, and where

| Step | Where | Checks |
|---|---|---|
| Pull request | `marketplace/build-index.mjs --check --online` in CI, no secrets (`.github/workflows/marketplace.yml`) | Entry and manifest schema; id equals the file's path; the release asset is under `github.com/<publisher>/…` and is byte-identical to the committed package; SHA-256 and size; every tool valid (v1 only, no unknown fields); declared permissions cover detected ones; id not confusable with an existing or removed plugin; published versions unchanged in content (hash pinned). |
| Review | A maintainer | Reads the committed package: what each tool does and what it sends to the declared hosts. |
| Deploy | `deploy/staging/deploy.sh` | Runs all offline checks again, then signs. The key is passed to one container that runs only `marketplace/build-index.mjs` (no npm packages). |
| App: list | `studio/src/marketplace/verify.ts`, `store.ts` | Signature over `devvy-studio-marketplace-v1.` + body with a trusted key; `typ`; shape; serial not older than the list the device already has. |
| App: install | `store.ts` `installPlugin` | Not revoked; free; app version; public-web refusal; consent; package address on the list's own origin; size and SHA-256; package valid; id, version and **permissions recomputed from the package** equal the signed listing. |
| App: run | `usertools/sandbox.ts`, `usertools/convert.ts` | Scripts: sandboxed frame + Worker, CSP `connect-src` limited to declared hosts, no secrets. HTTP tools: host checked after variables are filled in, redirects off, secrets only if declared. Web apps: locked frame on another origin, third-party notice, no secrets. |

## Threats and what stops each

### Malicious update

A publisher (or someone who took over their GitHub account) ships a harmful new version.

- A new version is a new pull request with the new package in it: it is reviewed like the first one.
  A publisher cannot change what users get without a merge here.
- Published versions are pinned by hash; changing the release asset afterwards changes nothing,
  because the app installs the committed copy and CI compares the two.
- The app never updates by itself. **Update** shows the new version, and when the update adds any
  permission (one more host counts) the person must agree again, with the additions listed.
- A bad version is withdrawn (`"yanked"`) or the plugin removed (`revoked.json`); apps turn the
  installed copy off at their next check (start, then at most every 6 hours while a plugin is installed).

### Typosquatting and impersonation

- The publisher part of an id is the GitHub owner of the plugin's repository, checked against the
  release address. Nobody can publish as `stripe/…` without controlling github.com/stripe.
- Ids that read like an existing or removed id (case, `-`/`_`, `0/o`, `1/l/i`, `rn/m`, `vv/w`
  folded) are refused; a removed id stays reserved for good.
- `devvy`, `official`, `verified` and similar publisher names are reserved; only plugins kept in
  this repository carry the `devvy` publisher.
- Every installed plugin tool carries a "Plugin" badge and its publisher's name in the tool header
  and description, so it cannot pass as a built-in tool.

### Hash swap, tampered list or package

- The list is signed; an attacker who can change files on the web server or on the way cannot make
  a list the app accepts. The signing context differs from tool packs, catalogs and policies, so a
  token of one kind can never be replayed as another.
- The package hash is inside the signed body. A swapped package fails the SHA-256 check and is not
  installed; the previous version stays.
- Rollback: the list carries a serial and the app refuses one older than it has seen, so a revoked
  plugin cannot be brought back by serving an old, validly signed list.
- Packages are only fetched from the list's own origin, and the path is in the signed body.

### Dependency on the publisher's server

- Installing never contacts the publisher: the package is mirrored at review time. A deleted
  repository or a dead release link breaks nothing for users.
- A plugin is one self-contained file; scripts cannot import code at run time from anywhere but the
  declared hosts (CSP `script-src` has no remote sources at all; `importScripts` of a remote file is blocked).
- Not covered: tools of kind `http` and `webapp` *are* the publisher's server. See the last section.

### Data exfiltration through the network permission

- Default is no network. A script's frame has `connect-src 'none'` unless hosts are declared, and
  then exactly those hosts over https. The sandbox has no DOM navigation, forms, images or storage
  to leak through (the code runs in a Worker under `default-src 'none'`).
- Hosts are exact names, shown before install ("Sends data to api.example.com"). No wildcards.
- Scripts and web apps never receive secret variables. HTTP tools get them only with the `secrets`
  permission, which needs explicit agreement, and the request is host-checked after substitution
  with redirects disabled, so a secret cannot be steered to another host.
- `device` (localhost) needs explicit agreement and is refused on the public web app.
- Not covered: what a declared host does with the data. See the last section.

### UI spoofing in web-app tools

- A web-app tool is a page on the publisher's origin in a sandboxed iframe: it cannot read or draw
  over the app, open the app's storage, or navigate the top window. It can never be on the app's own origin.
- A fixed notice above the frame says it is a third-party page and shows its address; the tab
  carries the Plugin badge and publisher. The frame gets only the input the person sends through
  the panel, never variables marked secret.
- Not covered: the page can still look like anything inside its own rectangle. See below.

### Other

- **Paid plugins**: a plugin whose `pricing.model` is not `free` is refused by the validator and by
  the app with "paid plugins are not available yet", so a later paid listing cannot be mis-sold by an old app.
- **Oversized or malformed packages**: 512 KB cap, strict field allowlists, limits on tools, code and hosts, checked in CI and again in the app before anything is stored.
- **Skills** (reserved content type): validated and listed, never installed or shown to an assistant, so a skill's text cannot instruct anything today.
- **Company marketplaces**: accepted only when signed by a company key already trusted on the device (Enterprise); a public id always wins over a company id, so a company list cannot shadow a public plugin.
- **Privacy**: the app makes two kinds of request, both plain GETs without cookies or referrer: the list, and a package on install or update ([privacy.md](../privacy.md)). The web server sees an IP address and a path, like any static file.

## The signing key

- Ed25519, made with `node marketplace/build-index.mjs --keygen <id>`. The public half goes in
  `studio/src/marketplace/keys.json`; the app also accepts Devvy's tool pack keys
  (`studio/src/toolpacks/keys.json`). The private half lives only on the deploy machine
  (`/etc/devvy/marketplace.env`, readable by root and the runner) and in the owner's offline backup.
- It is never in the repository, never in GitHub secrets, and pull requests never run on the
  machine that has it (the staging workflow runs only for the owner, on pushes to `main`).
- Rotation: add the new public key to `keys.json`, release the apps, switch the deploy to the new
  key, and remove the old key in a later release.

## Not mitigated: read this before trusting a plugin

1. **Review is by people, and by one or two of them.** CI proves a package is well-formed and
   honest about its permissions; it cannot prove the code is benign. A script that mangles output
   subtly, or sends your input to a declared host that the description made sound harmless, passes
   every automatic check.
2. **A declared host gets whatever the tool sends it.** Once you accept "Sends data to X", nothing
   limits which of the tool's inputs go to X, and nothing controls what X does with them. Treat the
   network line as "the publisher can see what I put into this plugin".
3. **HTTP and web-app tools change without an update.** Their behaviour lives on the publisher's
   server. The publisher (or whoever takes over that server or domain) can change responses or the
   page at any time, with no pull request and no review. A web-app page can also load anything
   from anywhere and navigate itself inside its frame.
4. **A web-app page can imitate any interface inside its frame**, including a Devvy-looking sign-in
   form. The notice above it and the badge are the only defence.
5. **Signing-key or deploy-machine compromise.** Whoever holds the key can sign any list, and the
   sandbox rules would then be the only limit. There is no second signature, transparency log or
   key revocation short of an app release.
6. **Maintainer or repository compromise.** A merged malicious pull request is signed at the next
   deploy like any other.
7. **Stale lists.** An attacker who can block the list (or a device that is offline) keeps the
   device on its last list: a revocation does not arrive until the next successful check, and
   installed plugins keep working meanwhile. The serial stops rollback, not freezing; lists do not expire.
8. **Revocation is not instant.** Up to 6 hours while the app is open, plus the site's 5-minute cache, and only after a deploy.
9. **Tampering on the device.** Installed plugins are kept in the app's local storage, like your own
   tools. Other software on the computer, or a browser extension, can change them; they are not re-verified on every start.
10. **GitHub account takeover of a publisher** is caught only by review of the next pull request.
    There is no publisher signature on packages.
11. **Permission detection is static.** The validator finds hosts written in code; a script that builds a host name at run time is not detected. It is still *blocked* at run time by the CSP, which is the real boundary, but the "declared covers detected" check should not be read as proof.
12. **Sandbox strength is the browser's.** The script sandbox relies on iframe sandboxing and CSP in the web view; a browser bug there is a bug here. Scripts can also use CPU for up to the run limit.
13. **Programs and containers** (devvy-tool v2) are not accepted, because none of the above would contain them. Company catalogs remain the way to ship those.
14. **Download counts and stars** come from GitHub and can be inflated; they are a hint, not a trust signal.
