---
lang: plaintext
run: jq
docs: jq manual | https://jqlang.org/manual/
---
jq 1.8 filters. Run applies the filter with jq (compiled to WebAssembly, inside the app) to the sample JSON below, or to the entry's own input; edit either. On the command line: jq 'FILTER' file.json.

```setup
{
  "store": "Devvy Coffee",
  "updated": "2026-03-14T09:30:00Z",
  "orders": [
    { "id": 1, "customer": "ada", "total": 120, "status": "paid", "items": [{ "sku": "BEANS", "qty": 2 }, { "sku": "MUG", "qty": 1 }] },
    { "id": 2, "customer": "lin", "total": 35.5, "status": "pending", "items": [{ "sku": "MUG", "qty": 3 }] },
    { "id": 3, "customer": "ada", "total": 80, "status": "refunded", "items": [] },
    { "id": 4, "customer": "grace", "total": 250, "status": "paid", "items": [{ "sku": "GRINDER", "qty": 1 }], "note": "gift" }
  ]
}
```

## Select

### Pretty-print and pick fields
```
.store, .orders[0].customer
```

### Arrays: index, slice, iterate
```
.orders[-1].id, (.orders[1:3] | length), [.orders[].id]
```

### Optional access and defaults
? suppresses errors; // gives a default for null or false.
```
.orders[] | {id, note: (.note // "none"), first_item: .items[0]?.sku}
```

### Keys, values and length
```
.orders[0] | keys, length, (to_entries | map(.key))
```

## Filter and transform

### select
```
.orders[] | select(.status == "paid" and .total > 100) | .id
```

### map and object construction
```
.orders | map({id, customer, total_with_vat: (.total * 1.2)})
```

### Collect into an array or object
```
[.orders[] | .customer] | unique
```

### Sort, group and count
```
.orders | group_by(.customer) | map({customer: .[0].customer, orders: length, spent: (map(.total) | add)}) | sort_by(-.spent)
```

### Sum, min, max, average
```
.orders | (map(.total) | add) as $sum | {sum: $sum, avg: ($sum / length), max: (max_by(.total).id), min: (min_by(.total).id)}
```

### Flatten nested arrays
```
[.orders[].items[]] | group_by(.sku) | map({sku: .[0].sku, qty: (map(.qty) | add)})
```

### Change values in place
```
.orders |= map(.status |= ascii_upcase) | .orders[0]
```

### Delete keys and paths
```
del(.orders[] | .items) | .orders[0]
```

### Add or merge objects
```
{a: 1, b: {x: 1}} * {b: {y: 2}, c: 3}
```

## Strings and types

### String interpolation and functions
```
.orders[] | "Order \(.id) for \(.customer | ascii_upcase): \(.total)"
```

### Test, match and split
```
.orders[] | select(.customer | test("^a")) | .customer, ("a,b,c" | split(",")), ("2026-03-14" | sub("-"; "/"; "g"))
```

### Types and conversion
```
.orders[0] | (.id | tostring), ("42" | tonumber), (.items | type), ([.total] | tojson)
```

### Dates
```
.updated | fromdateiso8601 | strftime("%d %b %Y"), (now | todate | .[0:4])
```

## Output

### CSV and TSV
On the command line add -r to print the text without quotes.
```
.orders[] | [.id, .customer, .total] | @csv
```

### Other formats
```
.orders[0] | @json, @base64, (.customer | @uri), ({q: "a b"} | @text)
```

### to_entries and from_entries
```
.orders[0] | to_entries | map(select(.value | type == "number")) | from_entries
```

## Advanced

### Variables and reduce
```
reduce .orders[] as $o ({}; .[$o.customer] += $o.total)
```

### Paths and recursion
```
[paths(type == "number")] | map(join(".")) | .[0:5]
```

### Find a key anywhere
```
.. | objects | select(has("sku")) | .sku
```

### Functions
```
def money: "€" + (. * 100 | round / 100 | tostring); .orders | map(.total | money)
```

### if, elif, else
```
.orders[] | {id, size: (if .total >= 200 then "large" elif .total >= 50 then "medium" else "small" end)}
```

### Limit and first
```
(first(.orders[] | select(.status == "paid")) | .id), ([limit(2; .orders[])] | length)
```

## Command line

### Useful flags
```shell norun
jq -r '.orders[].customer' data.json     # raw strings
jq -c '.orders[]' data.json              # one compact JSON per line
jq -s 'add' a.json b.json                # slurp several inputs into an array
jq -n '{now: now}'                       # no input
jq --arg name ada '.orders[] | select(.customer == $name)' data.json
jq --argjson min 100 '.orders[] | select(.total > $min)' data.json
jq -e '.ok' resp.json > /dev/null && echo ok   # exit code from the result
curl -s https://api.github.com/repos/jqlang/jq | jq '{stars: .stargazers_count}'
```

## Real-world JSON

### kubectl: pods that are not ready, with restarts
On the command line: kubectl get pods -o json | jq -r '...'
```
.items[] | select(any(.status.containerStatuses[]; .ready | not)) | "\(.metadata.name)\t\(.status.phase)\t\([.status.containerStatuses[].restartCount] | add)"
```
```input
{"items": [
  {"metadata": {"name": "web-1"}, "status": {"phase": "Running", "containerStatuses": [{"name": "web", "ready": true, "restartCount": 0}]}},
  {"metadata": {"name": "web-2"}, "status": {"phase": "Running", "containerStatuses": [{"name": "web", "ready": false, "restartCount": 7}]}},
  {"metadata": {"name": "api-1"}, "status": {"phase": "Pending", "containerStatuses": [{"name": "api", "ready": false, "restartCount": 0}]}}
]}
```

### kubectl: image per deployment
```
.items[] | {name: .metadata.name, images: [.spec.template.spec.containers[].image]}
```
```input
{"items": [
  {"metadata": {"name": "shop-api"}, "spec": {"template": {"spec": {"containers": [{"image": "registry.example.com/shop-api:1.5.0"}, {"image": "fluent-bit:3.1"}]}}}},
  {"metadata": {"name": "reporter"}, "spec": {"template": {"spec": {"containers": [{"image": "registry.example.com/reporter:2.0.1"}]}}}}
]}
```

### AWS: instances as a table with their Name tag
On the command line: aws ec2 describe-instances | jq -r '...'
```
.Reservations[].Instances[] | [.InstanceId, (.Tags // [] | from_entries | .Name // "-"), .State.Name, .PrivateIpAddress] | @tsv
```
```input
{"Reservations": [{"Instances": [
  {"InstanceId": "i-0a1", "State": {"Name": "running"}, "PrivateIpAddress": "10.0.1.5", "Tags": [{"Key": "Name", "Value": "shop-api-1"}, {"Key": "team", "Value": "shop"}]},
  {"InstanceId": "i-0b2", "State": {"Name": "stopped"}, "PrivateIpAddress": "10.0.1.6"}
]}]}
```

### docker inspect: environment as an object
```
.[0].Config.Env | map(split("=") | {key: .[0], value: (.[1:] | join("="))}) | from_entries
```
```input
[{"Config": {"Env": ["SPRING_PROFILES_ACTIVE=prod", "JAVA_TOOL_OPTIONS=-XX:MaxRAMPercentage=75", "DB_URL=jdbc:postgresql://db:5432/shop?ssl=true"]}}]
```

### iperf3: throughput and retransmits
```
{sent_mbps: (.end.sum_sent.bits_per_second / 1e6 | round), received_mbps: (.end.sum_received.bits_per_second / 1e6 | round), retransmits: .end.sum_sent.retransmits}
```
```input
{"end": {"sum_sent": {"bits_per_second": 94123456.7, "retransmits": 12}, "sum_received": {"bits_per_second": 93877001.2}}}
```

### Count JSON log lines by level
On the command line, use -s to read many lines as one array, or -n with reduce inputs.
```
group_by(.level) | map({level: .[0].level, count: length, last: (max_by(.ts).msg)})
```
```input
[
  {"ts": "2026-03-14T09:00:01Z", "level": "INFO", "msg": "started"},
  {"ts": "2026-03-14T09:00:05Z", "level": "ERROR", "msg": "kafka timeout"},
  {"ts": "2026-03-14T09:01:00Z", "level": "ERROR", "msg": "clickhouse refused"},
  {"ts": "2026-03-14T09:02:00Z", "level": "INFO", "msg": "recovered"}
]
```

## More techniques

### Pick, unique and index
```
(.orders | map(pick(.id, .status))), (.orders | unique_by(.customer) | map(.customer)), (INDEX(.orders[]; .id) | keys)
```

### any, all and IN
```
{any_refund: any(.orders[]; .status == "refunded"), all_have_items: all(.orders[]; .items | length > 0), paid_or_pending: [.orders[] | select(.status | IN("paid", "pending")) | .id]}
```

### Join two arrays by key
```
INDEX(.customers[]; .id) as $c | .orders[] | {id, customer: $c[.customer_id | tostring].name}
```
```input
{"customers": [{"id": 1, "name": "Ada"}, {"id": 2, "name": "Lin"}], "orders": [{"id": 10, "customer_id": 2}, {"id": 11, "customer_id": 1}]}
```

### Rename keys and change only some values
```
.orders |= map(with_entries(if .key == "total" then .key = "amount" else . end)) | .orders[0]
```

### Diff two objects (changed keys)
```
.before as $a | .after as $b | [($a + $b) | keys[] | select($a[.] != $b[.]) | {key: ., from: $a[.], to: $b[.]}]
```
```input
{"before": {"replicas": 2, "image": "api:1.4.2", "cpu": "250m"}, "after": {"replicas": 3, "image": "api:1.5.0", "cpu": "250m"}}
```

### Base64 and URI
```
("user:secret" | @base64), ("dXNlcjpzZWNyZXQ=" | @base64d), ("a b&c" | @uri)
```

### Decode a JWT payload (no verification)
```
split(".")[1] | gsub("-"; "+") | gsub("_"; "/") | . + ("=" * ((4 - length % 4) % 4)) | @base64d | fromjson
```
```input
"eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhZGEiLCJyb2xlIjoiYWRtaW4iLCJleHAiOjE3NzM0ODA2MDB9.sig"
```

## Command line in depth

### More flags and patterns
```shell norun
jq -n '[inputs | select(.level == "ERROR")] | length' app.jsonl   # stream many documents
jq --slurpfile cfg config.json '.env = $cfg[0].env' deploy.json
jq --rawfile tpl email.txt '.body = $tpl' msg.json
jq -r '.[] | @sh "kubectl delete pod \(.name)"' pods.json         # safely quoted shell
jq '.version = $ENV.VERSION' package.json                        # read an environment variable
jq --indent 4 . file.json; jq -S . file.json                      # indent, sort keys
tmp=$(mktemp) && jq '.replicas = 3' f.json > "$tmp" && mv "$tmp" f.json   # edit a file in place
jq --seq . file.json; jq --stream -c . huge.json | head          # streaming for huge files
```
