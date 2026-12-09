---
name: devvy-build
description: Build and change things in the user's Devvy app, saved API requests and folders, environments and variables, Collections, workflows and My tools, and undo those changes. Use when the user asks to create or update an API collection or saved request, set up an environment or base URL, save a workflow, add a tool to My tools, run a saved request, open something in a Devvy tab, or undo what the AI changed in Devvy, and the Devvy tools are connected.
---

# Building in Devvy

Devvy keeps the user's API requests, environments, Collections, workflows, mock APIs and own tools.
With the user's permission you can create and change them; every change is recorded and can be
undone with `devvy_undo_last`.

## Read first

Look at what exists before you add to it, so you reuse folders and variable names instead of making
duplicates: `devvy_requests` (saved API requests), `devvy_variables` (environments; secret values
are never shown), `devvy_collections`, `devvy_workflows`, `devvy_my_tools`.

## Change

| What | Tools |
|---|---|
| Saved API requests and folders | `devvy_request_save`, `devvy_request_delete` |
| Environments and variables | `devvy_variable_set`, `devvy_variable_delete` |
| Collections, folders, saved tool tabs | `devvy_collection_save`, `devvy_collection_delete` |
| Workflows | `devvy_workflow_save`, `devvy_workflow_delete` |
| My tools (Tool Builder) | `devvy_my_tool_save`, `devvy_my_tool_delete` |
| Mock APIs | see the devvy-mock-api skill |

- Put credentials and hosts in variables (`{{baseUrl}}`, `{{token}}`) rather than in requests.
- Never ask for or write a secret value. For a credential, add an empty secret variable and tell the
  user to fill it in in Devvy.
- Deletes are destructive and need `confirm: true`: ask the user first.
- Workflows are checked against Devvy's workflow format and marked for the user's review; say so.
- Saved requests, variables and My tools are written through VS Code with the Devvy extension. If
  the tool says VS Code is not open, tell the user to open it; Collections, workflows and mocks work
  without it.

## Use and show

- `devvy_run_request` sends a saved request with the environment's variables (opt-in: "Allow web
  requests" in Claude's Devvy settings). A long response body comes back as `body_file` (a path, a
  preview and a summary): read parts with `devvy_read_output` or pass the path as `input_path` to a
  Devvy tool (JSON to CSV, JSON path query) instead of reading it all.
- `devvy_open_tool`, `devvy_open_saved` and `devvy_show_result` open Devvy tabs in VS Code. They need
  VS Code with Devvy open; in Claude Desktop without it, show the result in the chat instead.

## Undo

`devvy_undo_last` undoes your last change (or the last few, newest first). Records the user changed
since are left alone, and the result says so. The user can also run "Devvy: Undo the AI's Last
Change" in VS Code.

## When a change is refused

A refused change says in one line what the user must allow. In Claude Desktop or Claude Code that is
the Devvy extension's or plugin's setting "Allow changes to your saved data" (or "Allow mock API
changes"); in VS Code, "Devvy: Let AI Make Changes…". Pass the line on; do not retry with another
tool to get around it.
