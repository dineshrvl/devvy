# The open-source site

`https://dineshrvl.github.io/devvy/` — the home of the two VS Code extensions (Devvy Studio and Dmeter).
Plain HTML and CSS: no framework, no trackers, and no scripts except Razorpay's payment button on `sponsor.html`.

| Path | What it is |
|---|---|
| `index.html`, `style.css`, `assets/` | The page. |
| `sponsor.html` | Sponsoring the open-source edition. The commercial site only links here. |
| `packs/` | Signed tool packs (`*.devvypack`) and their `index.json`. The extension reads `packs/index.json` from the site and checks every pack's signature itself. |
| `schemas/` | The JSON Schemas tool and plugin files point at. |
| `build.mjs` | Builds `pages/_site/` (not committed). |
| `build.test.mjs` | `node --test pages/*.test.mjs` |

## Build

```sh
node pages/build.mjs          # writes pages/_site/
node --test pages/*.test.mjs
```

The build needs Node 22 and nothing else. It:

- puts the release notes from `extension/WHATSNEW.md` into the page,
- copies `packs/`, refusing any pack whose signature does not verify against the keys the app trusts
  (`studio/src/toolpacks/keys.json`) or that disagrees with `index.json`,
- copies `schemas/`,
- fails if anything in the result names a server of the commercial edition.

## Publishing a tool pack

Sign the pack as described in `docs/tool-packs.md`, put the `.devvypack` file in `pages/packs/`, add its
entry to `pages/packs/index.json` (`id`, `name`, `version`, `url` = the file name, `channel: "public"`),
and push. The build will not publish an unsigned or altered pack.

## Deploy

`.github/workflows/pages.yml` builds on every push to `main` that touches this folder, the release notes
or the trusted keys, and publishes with GitHub's Pages actions.

One-time set-up by the repository owner: **Settings > Pages > Build and deployment > Source: GitHub
Actions**. Until that is done the workflow builds and tests the site, skips the deploy with a notice, and
passes.
