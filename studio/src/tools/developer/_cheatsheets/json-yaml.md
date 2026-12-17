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

### More yq recipes
yq edits YAML in place and keeps comments; handy for CI version bumps.
```shell norun
yq -i '.image.tag = "1.5.0"' values.yaml
yq -i '.spec.replicas = 3' deploy.yaml
TAG=1.5.0 yq -i '.image.tag = strenv(TAG)' values.yaml
yq '.spec.template.spec.containers[].image' deploy.yaml
yq 'select(.kind == "Deployment") | .metadata.name' all.yaml      # multi-document files
yq ea '. as $item ireduce ({}; . * $item)' base.yaml prod.yaml    # deep-merge two files
yq -p=json -o=yaml . data.json                                     # JSON to YAML
yq -o=props application.yml                                        # YAML to .properties
```

### Validate files in CI
```shell norun
yamllint -d relaxed .
kubeconform -strict -summary k8s/*.yaml
check-jsonschema --schemafile schema.json config.json
npx ajv-cli validate -s schema.json -d config.json
docker compose config -q                                    # Compose file is valid
```

## Real-world YAML for Java and Kubernetes

### Spring Boot application.yml
Profiles in one file are separated by --- with spring.config.activate.on-profile.
```
server:
  port: 8080
  shutdown: graceful
spring:
  application:
    name: shop-api
  kafka:
    bootstrap-servers: ${KAFKA_BOOTSTRAP:localhost:9092}
    consumer:
      group-id: shop-api
      auto-offset-reset: earliest
  datasource:
    url: jdbc:clickhouse://${CH_HOST:localhost}:8123/shop
management:
  endpoints:
    web:
      exposure:
        include: health,info,prometheus
  endpoint:
    health:
      probes:
        enabled: true
logging:
  level:
    root: INFO
    com.example.shop: DEBUG
---
spring:
  config:
    activate:
      on-profile: prod
logging:
  level:
    com.example.shop: INFO
```

### Kubernetes ConfigMap holding a file
A | block keeps the embedded file exactly; mind the indentation.
```
apiVersion: v1
kind: ConfigMap
metadata:
  name: shop-api-config
data:
  LOG_LEVEL: "info"
  FEATURE_X: "true"
  application.yml: |
    spring:
      kafka:
        bootstrap-servers: kafka:9092
```

### Environment variables: quote everything
Kubernetes env values must be strings; an unquoted true, 8080 or 1.10 fails or changes.
```
env:
  - name: FEATURE_ENABLED
    value: "true"
  - name: PORT
    value: "8080"
  - name: VERSION
    value: "1.10"
  - name: POD_IP
    valueFrom:
      fieldRef:
        fieldPath: status.podIP
```

### Helm values file
```
replicaCount: 2
image:
  repository: registry.example.com/shop/api
  tag: ""            # empty: the chart uses appVersion
resources:
  requests: { cpu: 250m, memory: 512Mi }
  limits: { memory: 1Gi }
ingress:
  enabled: true
  hosts:
    - host: shop.example.com
      paths: [{ path: /, pathType: Prefix }]
nodeSelector: {}
tolerations: []
```

### Bitbucket Pipelines
```
image: maven:3.9-eclipse-temurin-21
definitions:
  caches:
    m2: ~/.m2/repository
pipelines:
  pull-requests:
    '**':
      - step:
          name: Build and test
          caches: [maven]
          script:
            - mvn -B verify
  branches:
    main:
      - step:
          name: Build image
          services: [docker]
          script:
            - docker build -t shop-api:$BITBUCKET_COMMIT .
```

## YAML pitfalls

### Indentation and lists of maps
A dash starts a list item; keys of the same item line up under the first key.
```
containers:
  - name: api
    image: api:1.5.0
    ports:
      - containerPort: 8080
  - name: sidecar
    image: fluent-bit:3.1
```

### Values that are not what they look like
Under YAML 1.2 these are strings or numbers; many older tools (YAML 1.1, PyYAML, SnakeYAML in some modes) read them differently, so quote them.
```
version: 1.10          # number 1.1, not "1.10"
zip: 01234             # number 1234 (lost leading zero)
id: 1e3                # number 1000
on: yes                # string in 1.2, true in 1.1
sha: 12e45             # a git SHA that becomes a number
safe_version: "1.10"
safe_zip: "01234"
```

### Long strings without line breaks
```
command: >-
  java -XX:MaxRAMPercentage=75
  -jar /app/app.jar
  --spring.profiles.active=prod
message: "a quoted string can also
  continue on the next line"
```

## JSON in practice

### API error body (RFC 9457 problem details)
```json run=json
{
  "type": "https://api.example.com/problems/quota-exceeded",
  "title": "Data quota exceeded",
  "status": 429,
  "detail": "Tail N123AB used 98% of its monthly allowance.",
  "instance": "/v1/flights/QV123/usage"
}
```

### JSON Patch operations (RFC 6902)
```json run=json
[
  { "op": "replace", "path": "/spec/replicas", "value": 3 },
  { "op": "add", "path": "/metadata/labels/team", "value": "shop" },
  { "op": "remove", "path": "/metadata/annotations/old" },
  { "op": "test", "path": "/kind", "value": "Deployment" }
]
```

### Escapes inside strings
```json run=json
{
  "quote": "she said \"hi\"",
  "path": "C:\\temp\\file.txt",
  "newline": "line 1\nline 2",
  "tab": "a\tb",
  "unicode": "\u00e9 \u2713",
  "emoji_surrogates": "\ud83d\ude80"
}
```
