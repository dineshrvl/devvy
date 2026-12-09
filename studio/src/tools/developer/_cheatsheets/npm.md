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
