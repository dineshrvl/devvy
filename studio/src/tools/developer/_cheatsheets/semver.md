---
lang: plaintext
docs: Semantic Versioning 2.0.0 | https://semver.org/
docs: npm semver ranges | https://github.com/npm/node-semver#ranges
---
Semantic versioning and the range syntax npm, pnpm, Cargo and Composer use. Semantic Versions tests ranges and works out the next version.

## Versions

### MAJOR.MINOR.PATCH
```
1.4.2
│ │ └─ PATCH: bug fixes, nothing else changes
│ └─── MINOR: new features, backwards compatible
└───── MAJOR: breaking changes
0.y.z: initial development, anything may change
```

### Pre-releases and build metadata
```
2.0.0-alpha < 2.0.0-alpha.1 < 2.0.0-beta < 2.0.0-beta.2 < 2.0.0-rc.1 < 2.0.0
1.4.2+build.57            build metadata: ignored for precedence
1.4.2-rc.1+sha.5114f85
```

### Precedence
```
1.0.0 < 1.0.1 < 1.1.0 < 2.0.0
1.10.0 > 1.9.0            numbers compare as numbers, not text
2.0.0-rc.1 < 2.0.0        a pre-release comes before its release
```

### Which number to bump
```
Fixed a bug, same API             1.4.2 -> 1.4.3
Added a feature or option         1.4.2 -> 1.5.0
Removed or changed behaviour      1.4.2 -> 2.0.0
Deprecated something (still works) -> MINOR
Conventional commits: fix -> patch, feat -> minor, feat! or BREAKING CHANGE -> major
```

## Ranges (npm)

### Caret and tilde
```
^1.4.2    >=1.4.2 <2.0.0      minor and patch updates (npm default)
^0.4.2    >=0.4.2 <0.5.0      below 1.0 the caret is stricter
^0.0.3    >=0.0.3 <0.0.4
~1.4.2    >=1.4.2 <1.5.0      patch updates only
~1.4      >=1.4.0 <1.5.0
```

### Comparators, hyphens and wildcards
```
>=1.2.0 <2.0.0          AND (space)
<1.0.0 || >=2.3.0       OR
1.2.3 - 2.3.4           >=1.2.3 <=2.3.4
1.x  or  1.*  or  1     >=1.0.0 <2.0.0
*  or  ""               any version
1.2.3                   exactly
```

### Pre-releases in ranges
```
^1.2.3-beta.2   matches 1.2.3-beta.4 and 1.4.0, but not 1.4.0-beta.1
                (pre-releases only match on the same MAJOR.MINOR.PATCH)
```

## Other ecosystems

### Cargo, Composer, pip and Go
```
Cargo:     "1.4"  = ^1.4 (caret is the default)   "=1.4.2" exact   "~1.4"
Composer:  "^1.4", "~1.4" (= >=1.4 <2.0!), "1.4.*"
pip:       ~=1.4.2 (>=1.4.2, ==1.4.*)   >=1.4,<2     (PEP 440, not semver)
Go:        v1.4.2, major 2+ in the module path: example.com/mod/v2
```

## Tools

### Command line
```shell
npx semver 1.4.2 -i minor                    # 1.5.0
npx semver -r '^1.2.0' 1.1.0 1.2.9 2.0.0     # versions that match
npm version prerelease --preid rc            # 1.4.3-rc.0
npm view react@'^18' version
git tag -a v1.5.0 -m "v1.5.0"
```

### In code (node-semver)
```javascript
import semver from 'semver';
semver.valid('1.4.2');                    // '1.4.2'
semver.satisfies('1.5.0', '^1.4.2');      // true
semver.gt('1.10.0', '1.9.0');             // true
semver.inc('1.4.2', 'major');             // '2.0.0'
semver.maxSatisfying(['1.2.0', '1.3.5', '2.0.0'], '~1.3');   // '1.3.5'
semver.coerce('v2.1').version;            // '2.1.0'
```

## Java and the JVM

### Maven version ranges
Brackets include the bound, parentheses exclude it. Ranges make builds unrepeatable; pin exact versions and use a BOM instead where you can.
```
1.4.2              "soft" requirement: 1.4.2 unless something else wins
[1.4.2]            exactly 1.4.2
[1.4,2.0)          >=1.4 <2.0
[1.4,)             >=1.4
(,2.0)             <2.0
[1.0,1.2),(1.2,)   anything but 1.2
```

### Maven version ordering
Maven does not follow semver precedence exactly: qualifiers have their own order.
```
1.0-alpha < 1.0-beta < 1.0-milestone < 1.0-rc < 1.0-SNAPSHOT < 1.0 = 1.0-ga = 1.0-final < 1.0-sp
1.0-SNAPSHOT       a moving development build, replaced on each deploy; never release one
1.0.0-RC1          Spring style release candidate
3.4.1              Spring Boot: patch releases are safe; minors may need migration notes
```

### Maven and Gradle commands
```shell
./mvnw versions:set -DnewVersion=1.5.0 -DgenerateBackupPoms=false
./mvnw versions:display-dependency-updates
./mvnw help:evaluate -Dexpression=project.version -q -DforceStdout
./mvnw release:prepare release:perform       # tag, bump to next SNAPSHOT
./gradlew dependencyUpdates                   # needs the ben-manes versions plugin
./gradlew dependencies --configuration runtimeClasspath | grep -- '->'   # resolved conflicts
```

### Gradle dynamic and rich versions
```
implementation("com.example:lib:1.4.+")              # newest 1.4.x (dynamic; avoid in releases)
implementation("com.example:lib:[1.4,2.0)")
implementation("com.example:lib") { version { strictly("1.4.2") } }
implementation(platform("org.springframework.boot:spring-boot-dependencies:3.4.1"))   # BOM
```

## Containers, charts and releases

### Docker image tags
Tags are names, not versions: they can be moved. Deploy by immutable tag or digest.
```
shop-api:1.5.0              immutable release tag
shop-api:1.5  shop-api:1     moving tags that follow the latest patch or minor
shop-api:1.5.0-3f2a9c1      version plus Git commit
shop-api:latest             never in production manifests
shop-api@sha256:4b1e...     exact content, cannot change
```

### Helm chart and app versions
```
Chart.yaml version      the chart's own SemVer: bump on any chart change
Chart.yaml appVersion   the application version shown to users (free text)
helm install web repo/chart --version "~1.4.0"     # ranges work for chart versions
```

### Calendar versioning (CalVer)
Some products version by date instead: no promise about breaking changes.
```
2025.06.1       YYYY.MM.MICRO
25.11           YY.MM, typical of release trains
24.04 LTS       Ubuntu
```

## Workflow

### Release checklist
```
1. Decide the bump from the changes since the last tag:  git log v1.4.2..HEAD --oneline
2. Update the version (package.json, pom.xml, Chart.yaml) and CHANGELOG
3. Commit "chore(release): 1.5.0", tag v1.5.0, push the tag
4. CI builds the artefacts from the tag; nobody rebuilds by hand
5. Never move or reuse a published version: release 1.5.1 instead
```

### Lock files pin the exact version
A range says what is allowed; the lock file says what was installed. Commit lock files for applications.
```
npm ci                 package-lock.json        pnpm i --frozen-lockfile   pnpm-lock.yaml
uv sync --locked       uv.lock                  pip install -r requirements.txt (pinned with ==)
cargo build --locked   Cargo.lock               go mod download           go.sum
```

### Deprecations and breaking changes
```
MINOR: add the new API, mark the old one deprecated, log a warning
MAJOR: remove the deprecated API; list it under BREAKING CHANGES with the migration
API versions in URLs (/v1, /v2) are a separate contract from the package version
```
