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
