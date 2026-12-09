---
name: devvy-data
description: Convert, format and validate structured data with Devvy's local tools. Use when the user wants JSON, CSV, TSV, YAML, XML, TOML, SQL, Excel or Markdown tables converted from one to another, pretty-printed or minified, validated against a schema, queried, flattened, sorted, de-duplicated, or turned into types or code, and the Devvy tools are connected.
---

# Data conversion with Devvy

Devvy's data tools are exact and run offline on the user's computer. Use them for anything bigger
than a few lines, or when the result must be correct to the character (CSV quoting, YAML anchors,
XML namespaces, Excel sheets).

## Steps

1. Find the tool: `devvy_list_tools` with words for the source and the target, for example
   `"json to csv"`, `"csv to json"`, `"yaml to json"`, `"xml to json"`, `"excel to csv"`,
   `"json schema"`, `"format sql"`, `"json to typescript"`. Use `category: "data"` to browse.
2. Read the match's `inputs` and `options` (delimiter, header row, indentation, sheet name…).
3. Run it with `devvy_run_tool`:
   - Data the user pasted goes in `inputs` as text.
   - A text file on disk (JSON, CSV, YAML…) goes in `input_path` (or `input_paths` by input id) as an
     absolute path; a binary one (Excel) in `files`. Do not read a big file into the conversation
     just to pass it back as text.
4. Show the result. A long result comes back as a `path` with a `preview` and a summary (rows,
   lines, size): show the preview, give the path, and report the counts. Read more of it only if
   the user needs it, with `devvy_read_output` (`first_row`/`last_row` for rows).

## Good habits

- Keep the user's choices: if they did not ask for a delimiter or an indentation, leave the option
  out so the tool's default applies, and say which default was used when it matters.
- Validate before converting when the input may be broken (a "validate" or "lint" tool for that
  format); report the line and column of the first error rather than guessing a fix.
- For a chain (Excel to CSV, then CSV to JSON, then validate), run the tools one after another and
  pass each result's `path` to the next as `input_path`. The data stays in files on the user's
  computer and never fills the conversation.
- When the conversion loses information (nested JSON to flat CSV, comments in YAML), say what was
  lost.

If no `devvy_*` tools are connected, see the devvy-tools skill for how to add them, or do the
conversion yourself and say it was not checked by a tool.
