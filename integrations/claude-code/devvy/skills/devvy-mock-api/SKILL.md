---
name: devvy-mock-api
description: Create, list and remove local mock APIs with Devvy, fake HTTP endpoints on 127.0.0.1 that answer with the status and body you choose. Use when the user wants to build or test a frontend, client or integration before the real API exists, stub a third-party service, reproduce an error response or a slow endpoint, or asks for a mock, stub or fake server, and the Devvy tools are connected.
---

# Mock APIs with Devvy

A Devvy mock is a set of endpoints served on the user's computer (127.0.0.1 only). It keeps running
while Devvy's engine runs and shows in Devvy's Mock API screen.

## Create one

Call `devvy_mock_create` with:
- `name`: short and specific ("Orders API for checkout tests").
- `endpoints`: a list, each with
  - `path`: `/orders`, `/orders/:id` (a parameter) or `/files/*` (a wildcard)
  - `method`: GET, POST, PUT, PATCH, DELETE or ANY (default GET)
  - `status`: 200 to 599 (default 200)
  - `content_type`: json, text or xml (default json)
  - `body`: the response, as text. Templates fill in from the request: `{{params.id}}`,
    `{{query.page}}`, `{{body.name}}`, `{{method}}`
  - `headers`, `delay_ms` (up to 30000, for slow responses), `note`
- `expires_in_hours` (optional): stop answering after this long.

The result has the mock's base URL; the endpoints answer at `<base url><path>`. Give the user that
URL and an example call, for example `curl <base url>/orders/42`.

## Make it realistic

- Base the bodies on the real API when the user has its docs, an OpenAPI file or a sample response:
  same field names, types and nesting. Keep the JSON valid (check it with a Devvy JSON validator from
  `devvy_list_tools` if it is long).
- Add the error cases the client must handle: 400 with a validation message, 401, 404 for an unknown
  id, 500, and a slow endpoint with `delay_ms` when timeouts matter.
- Use templates so one endpoint answers for every id (`"id": "{{params.id}}"`).

## Change or remove

- `devvy_mock_list` shows every mock with its id, base URL and endpoints.
- To change a mock, create the new version, then remove the old one with `devvy_mock_delete` (it is
  destructive: programs calling it get 404 afterwards, so confirm with the user first).

If no `devvy_*` tools are connected, see the devvy-tools skill for how to add them.
