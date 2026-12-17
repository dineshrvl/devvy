# Publish a plugin to the Marketplace

The Marketplace is where anyone can share tools for Devvy Studio. A **plugin** is one or more
[custom tools](custom-tools.md) (a script, a front for your HTTP service, or your web app) with a
manifest, `devvy-plugin.json`, that says who made it and what it may do. People find it on the
**Marketplace** screen of the app (web, desktop and VS Code) and on
[thedevvy.com/marketplace](https://thedevvy.com/marketplace/), and install it with one click.

- **No account, no fee.** Your plugin lives in your own GitHub repository. You list it by opening a
  pull request here; nothing about you or the people who install it is stored on a server.
- **Free plugins only, for now.** Paid plugins will come later; the manifest already has the field
  (`pricing`), and today its only value is `{"model": "free"}`.
- **Publishing and installing are free for everyone.** Free and Enterprise are as they were.

How it is kept safe, and what it does not protect against: [Marketplace security](../design/marketplace-security.md).

## 1. Make the tool

Build it in the app's **Tool Builder** and use **Export**, or write the file by hand: it is the
devvy-tool format, version 1, described in [Custom tools](custom-tools.md). Three kinds:

| Kind | What it is | In a plugin |
|---|---|---|
| `script` | JavaScript that turns the input into the output | Runs in the sandbox on the person's device. It can reach the network only at the hosts the plugin declares, and never sees secret variables. |
| `http` | A form in front of your HTTP service | The address must have its host written out (`https://api.example.com/...`, no `{{variable}}` in the scheme or host). Redirects are not followed. |
| `webapp` | Your web app, shown in a tab | A third-party page in a locked frame, marked as such. It gets the input only if you turn on the bridge, and never secret variables. |

Tools with their own program or container ([Onboard a tool](onboard-a-tool.md), manifest version 2)
cannot be published to the Marketplace yet: they run code outside the sandbox, which needs a review
process this version does not have. A plugin *can* talk to a program the person already runs on
their computer, at a `localhost` address; that is the `device` permission below.

A script may return a table or a list of facts instead of text, and the app shows it properly:

```js
return { $output: 'table', columns: ['Field', 'Value'], rows: [['PID-5', 'DOE^JOHN']], filename: 'fields' };
return { $output: 'kv', rows: [{ label: 'Chargeable weight', value: '167 kg', hint: 'volumetric' }] };
```

## 2. Add `devvy-plugin.json`

Start from [`marketplace/template/`](../../marketplace/template/). A plugin folder looks like this:

```
my-plugin/
  devvy-plugin.json
  tools/filter.json     the devvy-tool file
  tools/filter.js       optional: the script's code in its own file (easier to read and review)
```

```json
{
  "$schema": "https://thedevvy.com/schemas/devvy-plugin-v1.json",
  "manifestVersion": 1,
  "id": "your-github-name/keep-matching-lines",
  "name": "Keep matching lines",
  "summary": "Keeps only the lines of a text that contain a word.",
  "description": "A longer description, in plain text.",
  "version": "1.0.0",
  "publisher": { "name": "Your name or company", "github": "your-github-name" },
  "license": "MIT",
  "categories": ["text"],
  "keywords": ["filter", "lines"],
  "icon": "Filter",
  "minAppVersion": "2.0.0",
  "pricing": { "model": "free" },
  "links": { "repository": "https://github.com/your-github-name/devvy-keep-matching-lines" },
  "permissions": { "network": [], "device": false, "secrets": false, "webApp": false },
  "tools": [{ "id": "filter", "file": "tools/filter.json", "code": "tools/filter.js" }]
}
```

| Field | Rules |
|---|---|
| `id` | `publisher/name`, each part 3 to 40 lower case letters, digits or `-`. The publisher part **is your GitHub user or organisation name**: it is how people know whose plugin it is. |
| `name`, `summary`, `description` | Up to 60, 140 and 4000 characters. Plain text. |
| `version` | Semver (`1.0.0`). A published version never changes; publish a new one instead. |
| `publisher` | `name` (shown to people), `github` (must match the id), optional `url` (https). |
| `license` | An open-source licence: MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, MPL-2.0, 0BSD, Unlicense, CC0-1.0, GPL-3.0, AGPL-3.0 or LGPL-3.0 (`-only` or `-or-later`). The package is copied into this repository and served from the Marketplace, so the licence must allow that. |
| `categories` | 1 to 3 of: developer, data, text, api, devops, office, security, images, pdf, media, files, design, utilities, business, social. The first is where the tools appear in the app (a tool entry may give its own `category`). |
| `keywords` | Up to 12, for search. |
| `icon` | A [Lucide](https://lucide.dev/icons/) icon name, such as `Truck`. |
| `minAppVersion` | The oldest app version the plugin works in. Older apps say so instead of installing. |
| `pricing` | `{"model": "free"}`. Anything else is refused by the validator and by the app ("paid plugins are not available yet"). |
| `links` | Optional `homepage`, `repository`, `issues` (https). |
| `permissions` | What the tools may do; see below. |
| `tools` | 1 to 20 entries: `id`, `file` (the devvy-tool file), optional `code` (a `.js` file used as the script's code) and `category`. |
| `skills` | Planned; see [Skills](#skills-planned). |

### Permissions

You declare what the plugin may do; the validator works out what its tools actually need and refuses
a plugin that declares less. People see the result in plain words before they install.

| Permission | Meaning | What people are told |
|---|---|---|
| `network: ["api.example.com"]` | The exact hosts (no wildcards) its tools may send data to. A script can reach only these, over https; an http tool's request must go to one of them. Empty means no network at all. | "Sends data to api.example.com" or "No network access" |
| `webApp: true` | A tool opens your web page in a tab. | "Opens a web page from its publisher inside a tab" |
| `secrets: true` | Its http tools may fill in variables the person marked secret (an API key in a header, say). They are only ever sent to the declared hosts. Scripts and web apps never get them. | "Can use your secret variables". **Needs a tick in a box to agree.** |
| `device: true` | A tool calls a program on the person's own computer (`http://localhost` or `http://127.0.0.1`). | "Talks to a program running on this computer". **Needs a tick in a box to agree, and is refused in the public web app.** |

An update that adds any permission (even one more host) asks the person again and says what is new.
Updates are never installed without the person choosing **Update**.

## 3. Check it and pack it

Clone this repository (the validator needs only Node.js 18 or newer, nothing to install):

```sh
node marketplace/validate.mjs ../my-plugin            # check it; prints what people will be told it can do
node marketplace/validate.mjs ../my-plugin --pack     # writes keep-matching-lines-1.0.0.devvyplugin
```

The `.devvyplugin` file is the whole plugin as one JSON file (at most 512 KB), packed the same way
every time: the same folder always gives the same bytes. Create a **GitHub release** in your
repository (tag `v1.0.0`) and attach the file.

## 4. Open the pull request

```sh
node marketplace/validate.mjs ../my-plugin --register --repo your-github-name/devvy-keep-matching-lines --tag v1.0.0
```

This writes two files; commit both and open a pull request:

- `marketplace/registry/your-github-name/keep-matching-lines.json`, the registry entry:

  ```json
  {
    "id": "your-github-name/keep-matching-lines",
    "repo": "your-github-name/devvy-keep-matching-lines",
    "versions": [
      { "version": "1.0.0", "released": "2026-12-17",
        "url": "https://github.com/your-github-name/devvy-keep-matching-lines/releases/download/v1.0.0/keep-matching-lines-1.0.0.devvyplugin",
        "sha256": "…64 hex digits…", "size": 1830 }
    ]
  }
  ```

- `marketplace/packages/your-github-name/keep-matching-lines-1.0.0.devvyplugin`, a copy of the
  package. The reviewer reads exactly what will be installed, and the Marketplace serves this copy,
  so an install never depends on your repository or any server of yours staying up.

The checks run by themselves on the pull request, without any secret
([`.github/workflows/marketplace.yml`](../../.github/workflows/marketplace.yml)): the entry and the
manifest are valid, the id matches the file's path, the release is in a repository of the GitHub
owner the id names, the release file is byte for byte the committed package, its SHA-256 and size
match, the tools are valid, the declared permissions cover what the tools do, and the name is not a
look-alike of an existing plugin. A maintainer then reads the plugin and merges. It is in the
Marketplace after the next deploy, when the list of plugins is signed.

**A new version:** change `version`, make a new release, run `--register` again (it adds the version
to the entry) and open a pull request. Old versions stay in the entry.

**Withdrawing a version** (a bad release): set `"yanked": "why"` on it in the entry. Apps with that
version installed turn the plugin off at their next check and offer the newer version if there is
one. **Removing a plugin:** a maintainer adds its id to `marketplace/registry/revoked.json`; apps
turn it off at their next check, and the id cannot be registered again.

Popularity is shown without tracking anyone: the stars of your repository and the download count of
your release files, read from GitHub when the list is built. There are no ratings or reviews.

## Skills (planned)

A plugin will also be able to carry **skills**: instructions for AI assistants in the open
[Agent Skills](https://agentskills.io) format, which use the plugin's tools. The shape is reserved
and checked today, so a plugin can already declare them; this version of the app lists them
("Includes 1 skill: coming soon") and does **not** install or serve them to any assistant.

```json
"skills": [{ "id": "triage-hl7", "path": "skills/triage-hl7", "tools": ["viewer", "devvy:json-formatter"] }]
```

- `path` is a folder in the plugin with a `SKILL.md`: YAML front matter with `name` and
  `description`, then the instructions (at most 64 KB).
- `tools` lists the Devvy tools the skill uses: the id of a tool in this plugin, or
  `devvy:<id>` for a built-in tool. The validator checks that each exists.
- Only `SKILL.md` is carried in this version; scripts and other files in the folder are not packed.

How skills will be installed, and which permissions they will need, is not decided yet, and the
shape may gain fields. Nothing a skill says is acted on by the app today.

## A company's own marketplace (Enterprise)

A company can run a private marketplace in exactly the same format, for plugins that should not be
public. Keep a folder with the same layout (`registry/`, `packages/`, optionally `plugins/`), sign
its list with the **company key** (the one used for [org packs and catalogs](../tool-packs.md#org-packs-enterprise)),
and serve the result from any https address:

```sh
DEVVY_ORG_PACK_KEY_ID=acme1 DEVVY_ORG_PACK_PRIVATE_KEY=… \
  node marketplace/build-index.mjs --root ./our-marketplace --name "Acme plugins" --out ./public/marketplace
```

In the app, an Enterprise user adds the address under **Marketplace > Installed > Company
marketplace**; the app accepts the list only if it is signed by a company key the device already
trusts. Company plugins show their source, follow the same permission and consent rules, and a
public plugin always wins over a company plugin with the same id. Tools with their own program or
container keep going through the company's [tool catalog](onboard-a-tool.md#your-organisations-catalog).

## For maintainers

- Review the committed `.devvyplugin` as code: it is what runs. Look at the hosts in
  `permissions.network` and at what each tool sends there.
- First-party plugins live in `marketplace/plugins/devvy/<name>/` and go through the same registry:
  their entry has `"path"` instead of `"repo"`, and the check also requires the folder to pack to
  exactly the committed package. `devvy` is the only publisher allowed to do this.
- `node marketplace/build-index.mjs --check` checks everything offline; the deploy signs
  (`deploy/staging/deploy.sh`, key in `/etc/devvy/marketplace.env`). See
  [Marketplace security](../design/marketplace-security.md#the-signing-key).
- After changing `marketplace/lib/plugin.mjs`, copy it to `studio/src/marketplace/plugin.mjs`
  (the app uses the same rules; a test and CI fail when the two differ). The website's pages are written from the registry at every build.
