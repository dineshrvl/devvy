---
description: Build a local mock API with Devvy, with response rules for the error cases, from a description, an OpenAPI file or sample responses
argument-hint: "[what the API should do, or a path to an OpenAPI file]"
---

Build a local mock API with Devvy for: $ARGUMENTS

1. Work out the endpoints. If an OpenAPI or JSON file path was given, read it; if the project has an
   API client, types or fixtures for this API, base the paths and bodies on them. Otherwise design a
   small, realistic set from the description.
2. Use `routes` with `mode: "rules"` wherever a path has more than one outcome: the success response
   as `default: true`, plus rule-matched error responses (400 when a required body field is
   `missing`, 404 for an unknown id via a `param` rule, 401 when the `Authorization` header is
   `missing`). Echo the request with `{{params.*}}`, `{{query.*}}` and `{{body.*}}` where it helps.
3. Call `devvy_mock_create` (follow the devvy-mock-api skill). If Devvy says mock changes are off,
   pass on its one line about the setting to turn on, and stop.
4. Reply with the base URL, a table of the endpoints and their rules, and one `curl` example per
   outcome. If the project has a setting for the API's base URL (an `.env` file, a config), say
   which value to change; do not change it unless asked. Mention that `devvy_undo_last` removes the
   mock again.
