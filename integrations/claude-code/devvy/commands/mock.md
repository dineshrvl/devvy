---
description: Create a local mock API with Devvy from a description, an OpenAPI file or sample responses
argument-hint: "[what the API should do, or a path to an OpenAPI file]"
---

Create a local mock API with Devvy for: $ARGUMENTS

1. Work out the endpoints. If an OpenAPI or JSON file path was given, read it; if the project has an
   API client, types or fixtures for this API, base the paths and bodies on them. Otherwise design a
   small, realistic set from the description.
2. Include the success responses and the main error cases (404 for an unknown id, 400 for bad input),
   with `{{params.*}}`, `{{query.*}}` and `{{body.*}}` templates where a response should echo the
   request.
3. Call `devvy_mock_create` (follow the devvy-mock-api skill).
4. Reply with the base URL, a table of the endpoints, and one `curl` example. If the project has a
   setting for the API's base URL (an `.env` file, a config), say which value to change; do not
   change it unless asked.
