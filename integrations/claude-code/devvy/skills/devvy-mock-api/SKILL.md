---
name: devvy-mock-api
description: Create, change and remove local mock APIs with Devvy, fake HTTP endpoints on 127.0.0.1 that answer with the status and body you choose, with rules that pick the response from the request. Use when the user wants to build or test a frontend, client or integration before the real API exists, stub a third-party service, reproduce an error response or a slow endpoint, or asks for a mock, stub or fake server, and the Devvy tools are connected.
---

# Mock APIs with Devvy

A Devvy mock is a set of endpoints served on the user's computer (127.0.0.1 only). It keeps running
while Devvy's engine runs and shows in Devvy's Mock API screen.

## Create one

Call `devvy_mock_create` with a short, specific `name` ("Orders API for checkout tests") and either:

- `endpoints`, one response each: `path` (`/orders`, `/orders/:id`, `/files/*`), `method` (GET,
  POST, PUT, PATCH, DELETE or ANY), `status`, `content_type` (json, text, xml), `body`, `headers`,
  `delay_ms` (up to 30000), `note`; or
- `routes`, several responses per path, chosen by rules: `{method, path, mode, responses}`.
  - `mode`: `rules` (the first response whose rules match; else the one with `default: true`),
    `sequential` (in turn) or `random`.
  - Each response: `name`, `status`, `content_type` (json, text, xml, csv, empty), `body`,
    `headers`, `delay_ms`, `default`, `logic` (`and` or `or`) and `rules`.
  - Each rule: `target` (query, header, cookie, param, body, method), `key` (a name, or for body a
    JSON path such as `items` or `items[0].id`), `op` (equals, not_equals, contains, regex, exists,
    missing) and `value`.

Bodies can echo the request: `{{params.id}}`, `{{query.page}}`, `{{body.name}}`, `{{method}}`.
`expires_in_hours` stops the mock after a while.

Example: a 400 when an order has no items, else 201:

```json
{"name": "Orders", "routes": [{"method": "POST", "path": "/orders", "mode": "rules", "responses": [
  {"name": "no items", "status": 400, "body": "{\"error\": \"items is required\"}",
   "rules": [{"target": "body", "key": "items", "op": "missing"}]},
  {"name": "created", "status": 201, "default": true, "body": "{\"id\": \"ord_1\", \"customer\": \"{{body.customer}}\"}"}]}]}
```

The result has the mock's base URL; the endpoints answer at `<base url><path>`. Give the user that
URL and an example call, for example `curl <base url>/orders/42`.

## Make it realistic

- Base the bodies on the real API when the user has its docs, an OpenAPI file, client types or a
  sample response: same field names, types and nesting. Keep JSON valid.
- Add the error cases the client must handle (400 with a validation message, 401, 404 for an
  unknown id, 500) as rules, and a slow response with `delay_ms` when timeouts matter.

## Change, remove, undo

- `devvy_mock_list` shows every mock with its id, base URL and endpoints.
- `devvy_mock_update` changes a mock in place (name, endpoints or routes, on or off).
- `devvy_mock_delete` removes one. It is destructive and needs `confirm: true`: ask the user first.
- `devvy_undo_last` undoes your last change if the user did not want it.

If a change is refused as "off until the user allows it", tell the user the one line it gives: in
Claude, the Devvy extension's or plugin's setting "Allow mock API changes"; in VS Code, "Devvy: Let
AI Make Changes…". If no `devvy_*` tools are connected, see the devvy-tools skill.
