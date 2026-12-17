# devvy-cli

The `devvy` command runs Devvy API Client collections kept as files (see
[docs/guide/git-collections.md](../docs/guide/git-collections.md)) from a terminal or a CI job, and
converts Postman, OpenAPI, Insomnia, HAR and curl files into that format.

```sh
devvy run devvy --env staging --reporter cli,junit --out-dir reports
devvy import postman_collection.json --out devvy
```

Full guide: [docs/guide/cli.md](../docs/guide/cli.md). A GitHub Actions example:
[docs/examples/github-actions-api-tests.yml](../docs/examples/github-actions-api-tests.yml).

## Building

The command is built from the app's own code (the request engine, the run loop, the reporters),
so it is built from the `studio` folder:

```sh
cd studio && npm ci && npm run build:cli   # writes cli/dist/devvy.cjs
node ../cli/dist/devvy.cjs --help
```

`npm pack` in this folder builds and packs it; `npx ./devvy-cli-0.1.0.tgz --help` runs the packed copy.
The package is not published to npm yet.

## Licences

AGPL-3.0-only, like Devvy Studio. `dist/devvy.cjs` bundles these MIT-licensed packages: js-yaml,
jsonpath-plus, papaparse, quickjs-emscripten-core and @jitl/quickjs-singlefile-cjs-release-sync
(QuickJS itself is MIT-licensed too).
