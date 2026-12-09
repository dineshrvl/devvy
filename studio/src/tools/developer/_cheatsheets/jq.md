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
