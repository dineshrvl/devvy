# Tool packs

New tools reach Devvy Studio (web, desktop and VS Code) as signed **tool packs**, without a
reinstall. A pack is a set of tools in the same sandboxed format as My tools: their code runs in
the origin-less iframe worker (`studio/src/usertools/sandbox.ts`), never in the app itself. The
signature means only Devvy can publish a public pack, and only a company's own key can publish its
private pack.

Tools from other people reach the app through the **Marketplace** instead: plugins that anyone can
publish, in the same sandboxed format and with the same kind of signature under its own context
(`devvy-studio-marketplace-v1.`), but installed one by one by choice, with permissions shown first.
See [Publish a plugin](guide/publish-a-plugin.md) and [Marketplace security](design/marketplace-security.md).

Code: `studio/src/toolpacks/` (verification, plan rules, delivery, Settings section),
`backend/scripts/sign_toolpack.py` (signing).

## Format

A pack is a token: `base64url(body).base64url(signature)`. The signature is Ed25519 over
`"devvy-studio-toolpack-v1." + body`, the same shape as licence tokens with its own context, so a
licence can never pass as a pack. The body is JSON:

```jsonc
{
  "kid": "k1",                     // signing key id (added by the script)
  "typ": "toolpack",               // added by the script
  "id": "csv-extras",              // lowercase slug, stable across versions
  "name": "CSV extras",
  "version": "1.2.0",              // semver; an update must be newer than what is installed
  "released": "2026-12-06",
  "channel": "public",             // or "org"
  "org": "Acme",                   // org packs only, shown in Settings
  "minPlan": "pro",                // community | pro | enterprise
  "freeFrom": "2027-03-01",        // optional: the date the tools join Free
  "category": "data",              // optional sidebar category (default utilities); a tool may set its own
  "summary": "…",
  "permissions": { "network": true },  // optional; shown in Settings
  "tools": [ /* UserToolDef: id, name, description, inputLanguage, outputLanguage, options, code */ ]
}
```

Rules the app (and the signing script) enforce: tools may never have `allowSecrets`; a tool may have
`allowNetwork` only when the pack declares `permissions.network`. Tool ids become
`pack-<packId>-<toolId>` in the app, so keep both stable. Pack tools get the user's non-secret
variables, like My tools.

## Signing

Public packs use Devvy's licence signing key (the private half of a key in
`backend/licensing/public_keys.json`; the app embeds a copy in `studio/src/toolpacks/keys.json`
and a test keeps them equal):

```sh
cd backend
DEVVY_LICENSE_PRIVATE_KEY=… DEVVY_LICENSE_KEY_ID=k1 \
  python scripts/sign_toolpack.py scripts/toolpack_example.json -o ../website/public/packs/example-1.0.0.devvypack
```

The script validates the pack, adds `typ` and `kid` (and `released` if missing) and refuses to sign
an org pack with Devvy's key.

## Publishing

1. Put the token under `website/public/packs/`.
2. Add it to `website/public/packs/index.json`:

```json
{ "version": 1, "packs": [
  { "id": "example", "name": "Example pack", "version": "1.0.0", "url": "example-1.0.0.devvypack",
    "summary": "A tiny example.", "minPlan": "pro", "freeFrom": "2027-03-01", "channel": "public" }
] }
```

`url` may be relative to `index.json`. The index is only a hint; everything the app relies on comes
from the signed token. `website/public/_headers` already serves `/packs/*` with CORS for the web
app. The app reads `${VITE_SITE_URL}/packs/index.json` at start (at most every 6 hours) and from
Settings > Tool packs > Check for new tools. It downloads only packs that are new or have a newer
version, verifies them, and keeps the tokens in localStorage so they work offline. Stored packs are
verified again on every start. Network failures are silent except for a status line in Settings.

The open-source VS Code extension reads a different index: `https://dineshrvl.github.io/devvy/packs/index.json`,
built from `pages/packs/` (see `pages/README.md`). The format, the signature and the checks are the
same; the Pages build refuses a pack whose signature does not verify, and the extension verifies it
again. A pack meant for both lines goes in both folders.

## Plan rules

A public pack is active, and its tools are registered, when any of these holds:

- `minPlan` is not `enterprise` (every public pack is free as soon as it ships; there is no early
  access);
- the device has Enterprise (`custom-tools`);
- `freeFrom` is today or earlier.

Otherwise (a `minPlan: enterprise` pack without Enterprise) it is listed in Settings as
"Enterprise", with a button that opens the Enterprise note, and its tools are not registered.

## Org packs (Enterprise)

Custom tools for one company ship as private packs signed with that company's key.

```sh
python scripts/sign_toolpack.py --keygen acme-1        # prints acme-1:<public key> and the private key
DEVVY_ORG_PACK_PRIVATE_KEY=… DEVVY_ORG_PACK_KEY_ID=acme-1 \
  python scripts/sign_toolpack.py --org-key acme-pack.json -o acme-tools.devvypack
```

The pack must have `"channel": "org"`. Users add `acme-1:<public key>` in Settings > Tool packs >
Add company pack key, then import the file or a URL. Org packs verify only against added org keys
(never Devvy's), and are accepted and active only on Enterprise (`custom-tools`). Removing a key
removes the packs it signed. Org packs are not auto-updated yet: import a newer version.

## Signed tool policies (Enterprise)

The same company key signs **tool policies**: which tools each role may use on a device (Settings >
Tool access). A signed policy is applied locked and only a newer edition signed with the same key
replaces it. See [Tool access](guide/tool-access.md) and `backend/scripts/sign_toolpolicy.py`; the
signature uses its own context, `devvy-studio-toolpolicy-v1.`, so a policy can never pass as a pack.

Custom tools that people make themselves in the Tool Builder use a different, unsigned file format
(devvy-tool, [Custom tools](guide/custom-tools.md)); a company that wants to give everyone the same
tools, without each person importing a file, ships them as an org pack instead.

## Tool catalogs (Enterprise)

Tools with their own code base, in any language (a `devvy-tool.json`, manifest version 2), ship
through a **tool catalog** instead of a pack: a signed list of tool packages, usually served by the
company's own hosted Devvy, that apps subscribe to (Settings > Tool catalogs) and update from by
themselves. It is signed with the same company key, under its own context
(`devvy-studio-toolcatalog-v1.`), so a catalog can never pass as a pack or a policy. See
[Onboard a tool](guide/onboard-a-tool.md#your-organisations-catalog) and
[`deploy/org-hosted`](../deploy/org-hosted/README.md).

## Development

`VITE_TOOLPACK_DEV_KEYS='{"kid":"<public key>"}'` adds trusted keys in a dev server (ignored by
production builds); unit tests use `setTestKeys()`. Tests: `studio/src/toolpacks/toolpacks.test.ts`
and `backend/tests/test_sign_toolpack.py` (the vitest also verifies a token signed by the Python
script, `studio/src/toolpacks/fixtures/python-signed.json`).
