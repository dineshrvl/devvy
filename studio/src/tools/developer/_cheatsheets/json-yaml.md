---
lang: yaml
run: yaml
docs: JSON (RFC 8259) | https://www.rfc-editor.org/rfc/rfc8259
docs: YAML 1.2 specification | https://yaml.org/spec/1.2.2/
docs: JSON Schema | https://json-schema.org/learn
---
Run checks the example and shows what a parser reads: JSON is validated and formatted, YAML is shown as the JSON it means (with the YAML 1.2 rules most modern parsers use).

## JSON

### All the JSON types
```json run=json
{
  "string": "text with \"quotes\" and é",
  "number": -12.5e3,
  "integer": 42,
  "boolean": true,
  "null": null,
  "array": [1, "two", false],
  "object": { "nested": { "deep": [] } }
}
```

### What JSON does not allow
No comments, no trailing commas, no single quotes, no undefined, NaN or Infinity, keys must be quoted. JSONC and JSON5 allow some of these; standard parsers do not.
```json run=json
{
  "ok": "fix the lines below to see the errors",
  "list": [1, 2, 3]
}
```

### Big numbers lose precision
JavaScript reads numbers as 64-bit floats: integers above 2^53 change. Send big IDs as strings.
```json run=json
{ "id_as_number": 9007199254740993, "id_as_string": "9007199254740993" }
```

### JSON Lines (NDJSON)
One JSON value per line: easy to stream and append. Use for logs and exports.
```json norun
{"ts": "2026-03-14T09:30:00Z", "level": "info", "msg": "started"}
{"ts": "2026-03-14T09:30:02Z", "level": "error", "msg": "db timeout"}
```

### JSON Schema
```json run=json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "required": ["id", "email"],
  "properties": {
    "id": { "type": "integer", "minimum": 1 },
    "email": { "type": "string", "format": "email" },
    "tags": { "type": "array", "items": { "type": "string" }, "uniqueItems": true },
    "role": { "enum": ["admin", "user"] }
  },
  "additionalProperties": false
}
```

## YAML basics

### Maps, lists and scalars
Indent with spaces, never tabs. A space after the colon is required.
```
name: devvy
version: 2
enabled: true
ratio: 0.75
nothing: null
tags:
  - web
  - api
owner:
  name: Ada
  email: ada@example.com
```

### Inline (flow) style
YAML 1.2 is a superset of JSON, so any JSON is valid YAML.
```
ports: [80, 443]
env: { NODE_ENV: production, DEBUG: false }
matrix: [{ os: linux, node: 22 }, { os: windows, node: 24 }]
```

### Quoting and types
Quote strings that look like other types: versions, leading zeros, yes/no (YAML 1.1 parsers read those as booleans), colons and #.
```
version_number: 1.10       # the number 1.1
version_string: "1.10"     # the text 1.10
zip: "01234"               # without quotes some parsers drop the 0
country: "NO"              # YAML 1.1 parsers read NO as false
time: "12:30"              # YAML 1.1 parsers read 12:30 as 750
url: "http://x.io/#top"    # unquoted # starts a comment after a space
octal: 0o755
empty_string: ""
```

### Multi-line strings
| keeps line breaks, > folds them into spaces; add - to drop the final newline.
```
script: |
  npm ci
  npm test
description: >
  This long text
  becomes one line.
no_trailing_newline: |-
  last line
```

## YAML advanced

### Anchors, aliases and merge keys
Merge keys (<<) are a YAML 1.1 feature that most tools, including Docker Compose and GitLab CI, still support.
```
defaults: &defaults
  retries: 3
  timeout: 30
service_a:
  <<: *defaults
  timeout: 60
service_b: *defaults
```

### Several documents in one file
```
---
kind: Service
name: web
---
kind: Deployment
name: web
```

### Comments and keys
```
# a whole-line comment
key: value   # a trailing comment
"key with spaces": 1
? complex key
: value
```

## Real-world YAML

### GitHub Actions workflow
```
name: CI
on:
  push: { branches: [main] }
  pull_request:
jobs:
  test:
    runs-on: ubuntu-latest
    strategy:
      matrix: { node: [22, 24] }
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: "${{ matrix.node }}", cache: npm }
      - run: npm ci
      - run: npm test
```

### Docker Compose
```
services:
  web:
    build: .
    ports: ["8080:80"]
    environment:
      DATABASE_URL: postgres://app:secret@db:5432/app
    depends_on:
      db: { condition: service_healthy }
  db:
    image: postgres:17
    volumes: [pgdata:/var/lib/postgresql/data]
    healthcheck:
      test: ["CMD", "pg_isready", "-U", "app"]
volumes:
  pgdata:
```

## Tools

### Convert and query on the command line
```shell norun
jq . data.json                       # pretty-print and validate JSON
yq -o=json config.yaml               # YAML to JSON (mikefarah/yq)
yq '.services.web.ports' compose.yaml
python -m json.tool data.json
python -c 'import sys,yaml,json; print(json.dumps(yaml.safe_load(sys.stdin), indent=2))' < config.yaml
```
