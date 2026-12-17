---
lang: shell
docs: npm CLI | https://docs.npmjs.com/cli/
docs: pnpm | https://pnpm.io/cli/add
---
npm 10+ and pnpm 9+. Commands are for copying. The Semantic versions sheet explains the version ranges.

## Install

### Install dependencies
```
npm install                  # from package.json, updates the lock file
npm ci                       # exactly the lock file (CI, Docker)
pnpm install
pnpm install --frozen-lockfile
```

### Add and remove packages
```
npm install zod              # npm i zod
npm install -D vitest        # dev dependency
npm install lodash@4.17.21   # exact version
npm install -g serve         # global tool
npm uninstall zod
pnpm add zod
pnpm add -D vitest
pnpm remove zod
```

### Run a package without installing
```
npx create-vite@latest my-app
npx -y prettier --check .
pnpm dlx create-vite my-app
pnpm create vite my-app
```

## Scripts

### package.json scripts
```json
{
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "test": "vitest run",
    "lint": "eslint .",
    "prepare": "husky"
  }
}
```

### Run scripts
```
npm run build
npm test                         # test, start and stop need no "run"
npm run test -- --watch          # pass arguments after --
npm run --workspaces build
pnpm build                       # pnpm runs scripts without "run"
pnpm -r build                    # in every workspace package
pnpm --filter web dev
```

## Versions

### Inspect and update
```
npm outdated
npm update                       # within the ranges in package.json
npx npm-check-updates -u         # raise the ranges themselves
npm ls react                     # who depends on it
npm explain react
npm view react versions --json
pnpm outdated; pnpm update --latest
pnpm why react
```

### Security audit
```
npm audit
npm audit --omit=dev
npm audit fix
pnpm audit
```

### Pin or force a transitive version
```json
{
  "overrides": { "semver": "^7.6.3" },
  "pnpm": { "overrides": { "semver": "^7.6.3" } }
}
```

## package.json

### Essentials
```json
{
  "name": "@acme/web",
  "version": "1.4.2",
  "type": "module",
  "private": true,
  "engines": { "node": ">=22" },
  "packageManager": "pnpm@9.15.0",
  "exports": {
    ".": { "types": "./dist/index.d.ts", "import": "./dist/index.js" }
  },
  "files": ["dist"],
  "dependencies": { "zod": "^3.24.0" },
  "devDependencies": { "typescript": "~5.7.0" }
}
```

### pnpm workspaces
```yaml
# pnpm-workspace.yaml
packages:
  - "apps/*"
  - "packages/*"
```

### npm workspaces
In the root package.json.

```json
{ "workspaces": ["apps/*", "packages/*"] }
```

## Publish and config

### Version and publish
```
npm version patch               # 1.4.2 -> 1.4.3, commits and tags
npm version minor -m "Release %s"
npm pack --dry-run              # what would be published
npm publish --access public
npm publish --tag next          # pre-release channel
npm deprecate pkg@1.0.0 "Use 2.x"
```

### Registries and config
```
npm config get registry
npm config set registry https://registry.npmjs.org/
npm login --registry https://npm.pkg.github.com
# .npmrc in the project
@acme:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

### Node version and Corepack
```
node -v; npm -v
nvm install 22 && nvm use 22      # or fnm, volta
corepack enable                   # use the packageManager from package.json
corepack use pnpm@latest
```

### Clean reinstall
```
rm -rf node_modules package-lock.json && npm install
npm cache verify
pnpm store prune
```

## CI and reproducibility

### Install in CI
```
npm ci                              # exact lock file, removes node_modules first
npm ci --omit=dev                   # production dependencies only
npm ci --ignore-scripts             # skip install scripts (supply-chain safety)
pnpm install --frozen-lockfile
yarn install --immutable            # Yarn 4
npm config set fund false; npm config set audit false   # quieter CI logs
```

### Cache in CI
```
~/.npm                       # npm cache: key on package-lock.json
$(pnpm store path)           # pnpm store
.yarn/cache                  # Yarn 4
actions/setup-node with cache: npm | pnpm | yarn
```

## Dependencies in depth

### Why is this installed?
```
npm explain lodash                  # the chain of packages that need it
npm ls lodash --all
pnpm why lodash
npm query ':root > .prod'           # CSS-like queries over the tree
npm outdated --long
npx npm-check-updates -i            # interactive major upgrades
```

### Link a local package while developing
```
cd ../shared-ui && npm link         # register globally
cd ../app && npm link shared-ui     # use it here
npm unlink shared-ui && npm install
npm install ../shared-ui            # or a file: dependency
```

### Patch a dependency
```
npx patch-package some-lib          # after editing node_modules/some-lib
pnpm patch some-lib@1.2.3 && pnpm patch-commit <dir>
```

## Security

### Audit and supply chain
```
npm audit --omit=dev
npm audit fix                       # non-breaking fixes
npm audit signatures                # verify registry signatures and provenance
npm publish --provenance            # from CI with OIDC (GitHub Actions, GitLab)
npm config set ignore-scripts true  # no install scripts unless you allow them
```
npm audit fix --force can install breaking major versions; review the diff.

### Tokens
```
npm token list
npm token create --read-only
echo "//registry.npmjs.org/:_authToken=${NPM_TOKEN}" > .npmrc   # CI only; never commit a real token
npm whoami
```

## Node versions in depth

### Pin the Node version for a project
```
echo "24" > .nvmrc && nvm use               # nvm and fnm read .nvmrc
"engines": { "node": ">=22" }               # package.json; npm warns, engine-strict=true enforces
"packageManager": "pnpm@10.12.1"            # package.json, read by Corepack
node --version; npx --version
```
Node 24 is the Active LTS in 2026 and Node 22 is in maintenance. Corepack is no longer bundled from Node 25: install it with npm i -g corepack.

### Built-in Node tools (no packages needed)
```
node --watch server.js                      # restart on change
node --env-file=.env server.js              # load a .env file
node --test                                 # built-in test runner
node --run build                            # run a package.json script quickly
node --inspect-brk app.js                   # debug in Chrome DevTools
node -p "process.versions"
```

## Scripts in depth

### Arguments, pre/post and environment
```
npm run test -- --watch             # pass flags after --
npm run lint --workspaces --if-present
"pretest": "npm run lint"           # runs before test
"build": "tsc -p . && vite build"
npm_package_version                 # variables available inside scripts
npx cross-env NODE_ENV=production node build.js   # set env on Windows and Unix
```
