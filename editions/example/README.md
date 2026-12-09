# Example edition ("Toolbox")

The template for a company edition. Copy this folder to `editions/<your-id>/` and follow
[docs/guide/company-edition.md](../../docs/guide/company-edition.md).

## What is here

| File | Purpose |
|---|---|
| `edition.json` | Name, logo, theme (light and dark), menu groups, business functions (two-level grouping), hidden and pinned tools, home screen, toggles, desktop and VS Code packaging. Schema: `website/public/schemas/devvy-edition-v1.json`. |
| `logo.svg` | Placeholder logo. Replace with your own (square SVG or PNG). |
| `tools/<tool-id>/devvy-tool.json` | One company tool per folder, in the devvy-tool v1 format. The folder name is the tool's id. |
| `tools/<tool-id>/script.js` | Optional: a script tool's code, if you prefer it out of the JSON. |

## Day to day

```sh
cd studio
npm run edition:check -- example          # schema and catalogue checks
VITE_EDITION=example npm run dev           # try it
VITE_EDITION=example npm run build         # web build
npm run edition:tauri -- example           # desktop: then VITE_EDITION=example npx tauri build --config src-tauri/tauri.edition.conf.json
cd ../extension && npm run package:edition -- example   # devvy-example.vsix
```

## Keeping a fork

Only this folder differs from upstream. Merge upstream as usual (`git fetch upstream && git merge
upstream/main`); there are no conflicts because upstream never edits your edition folder. Then run
`npm run edition:check` and build.

- Add a tool: drop a folder in `tools/`, run the check, build.
- Change a public tool: add your own under a new id in `tools/` and list the public id in
  `hiddenTools`.
- Need something the format cannot express? Ask for a generic `edition.json` field upstream
  instead of patching shell code.
