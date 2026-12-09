---
description: Find the Devvy tool for a job, or list a category of Devvy tools
argument-hint: "[what you want to do, e.g. json to csv]"
---

Find Devvy tools for: $ARGUMENTS

Call `devvy_list_tools` with those words as `query` (if they name one of Devvy's categories, such as
pdf, data or security, pass it as `category` instead). If nothing was given, list a few useful tools
from the main categories.

Answer with a short list: each tool's id, what it does in one line, and its main inputs and options.
Then offer to run the best match with `devvy_run_tool` on the user's data or file. If nothing
matches, try once more with fewer or other words before saying so.

If only `devvy_setup_status` is available, call it and tell the user what it reports.
