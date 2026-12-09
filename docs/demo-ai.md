# Demo script: the AI in your editor uses Devvy's tools

A two-minute screen recording for the pitch **"The AI in your editor can use Devvy's 300 developer
tools."** Part 1 uses the tools (the MCP server from #23). Part 2 has the assistant build, run and
undo things in Devvy (#32); record it as a follow-up clip or append it to Part 1.

How it works and what each tool does: [AI assistants guide](guide/ai-assistants.md). The tools
themselves: `backend/mcp_server.py`.

## Before you record (not on camera)

1. **Editor.** VS Code 1.101 or later with GitHub Copilot signed in, and the Devvy extension
   installed. Use a clean profile: default dark theme, no other MCP servers, a large font
   (`editor.fontSize` 16, `chat.editor.fontSize` 15), window 1920×1080.
2. **Engine.** Run **Devvy: Set up the engine** once and wait for "ready". Run
   **Devvy: Backend Status** to be sure. (Without the engine Devvy has no tools to offer.)
3. **Turn the tools on.** **MCP: List Servers** → **Devvy** → **Start**. In the Chat view switch to
   **Agent** mode, open the tools button and check that the Devvy tools are ticked.
4. **Trust the calls**, so the video is not stopped by a confirmation for each one: when VS Code
   asks the first time, choose to allow Devvy's tools for this session (or run the script once
   beforehand and allow them for the workspace). Do not turn on `devvy_http_request` or
   `devvy_run_workflow`; the demo does not need them.
5. **Files.** In a folder `~/devvy-demo`, opened as the workspace:
   - `users.json`: three users on one line, for example
     `[{"id":1,"name":"Ada","role":"admin"},{"id":2,"name":"Linus","role":"dev"},{"id":3,"name":"Grace","role":"dev"}]`
   - `report.docx`: a one-page Word file with a heading and a table.
   - `shots/`: three PNG screenshots of 1 to 3 MB each.
6. **Clean state.** Delete earlier demo mocks (ask the assistant *"Delete all my Devvy mocks"*, or
   use the Mock API screen) and empty Devvy's `ai-output` folder, so the results are fresh.
7. **Rehearse once** with the same model you will record with. Models differ in which tool they pick
   first; keep the one that follows the script.

## Part 1: what ships today (about 2 minutes)

| Time | Say (voice-over) | Do / type | Show on screen |
|---|---|---|---|
| 0:00–0:10 | "This is Devvy: 300 developer tools. And the AI in your editor can use all of them." | Start on VS Code with the Chat view open in Agent mode, `users.json` open in the editor. | The tools button in Chat with the Devvy tools listed. |
| 0:10–0:20 | "In VS Code there's nothing to set up: Copilot finds Devvy by itself." | Run **MCP: List Servers**. | **Devvy** listed and running. Close the list. |
| 0:20–0:40 | "Let's ask for a job, not a tool." | Type prompt **1**. | The assistant calls `devvy_list_tools`, then `devvy_run_tool` (`json-formatter`, then `json-to-csv`). Expand one call to show its arguments. The CSV appears in the chat. |
| 0:40–1:00 | "Now I need an API for my front end, before the backend exists." | Type prompt **2**. | `devvy_mock_create` runs and returns a `http://127.0.0.1:…/api/studio/mock/…` URL. Open the URL + `/users` in the Simple Browser (or `curl` in the terminal): three users come back. |
| 1:00–1:20 | "Documents too: Word to PDF, on my own machine." | Type prompt **3**. | `devvy_convert_document` returns the PDF's path. Ctrl+click it: the PDF opens in Devvy's PDF viewer. |
| 1:20–1:35 | "And images." | Type prompt **4**. | `devvy_image_convert` runs once per file; the reply lists the sizes before and after. |
| 1:35–1:45 | "Not sure what's there? Ask." | Type prompt **5**. | A list of JWT tools (decode, sign, inspect…) from `devvy_list_tools`. |
| 1:45–2:00 | "It all runs on your computer, the network tools are off until you allow them, and it works in Cursor, Windsurf, Antigravity and Claude too." | Run **Devvy: Connect AI Assistants…**, tick Cursor, and show the confirmation with the exact entry it will write. Press **Cancel** (or Connect, if you also film Cursor). | End card: "Devvy Studio for VS Code. Free. thedevvy.com/ai" |

### The prompts, in order

Type them exactly; short and concrete works best.

1. `Format users.json and convert it to CSV.`
2. `Make a mock API for /users that returns those 3 users.`
3. `Convert report.docx in this folder to PDF.`
4. `Compress the screenshots in shots/ to WebP, under 200 KB each.`
5. `What tools do you have for JWTs?`

The assistant needs absolute paths for files. If it asks, answer with the full path
(`~/devvy-demo/report.docx` expanded), or include it in the prompt from the start.

### If the model picks the wrong tool

| Step | What goes wrong | Fallback prompt |
|---|---|---|
| 1 | It converts the JSON itself, without Devvy. | `Use Devvy's json-to-csv tool on users.json.` |
| 1 | It only formats, or only converts. | `Now run Devvy's json-to-csv on the formatted JSON.` |
| 2 | It writes an Express or Flask server instead. | `Use devvy_mock_create to make a local mock named Users with GET /users returning the 3 users as JSON.` |
| 3 | It suggests installing LibreOffice or pandoc. | `Use devvy_convert_document on /home/<you>/devvy-demo/report.docx.` |
| 4 | It writes a script with sharp or Pillow. | `Use devvy_image_convert on each PNG in /home/<you>/devvy-demo/shots with format webp and target_kb 200.` |
| 5 | It answers from memory. | `Search Devvy's tools for jwt with devvy_list_tools.` |
| any | "Devvy's engine is not running". | Run **Devvy: Set up the engine**, wait for ready, then **MCP: List Servers** → Devvy → **Restart**, and ask again. |

Naming the tool (`devvy_…`) almost always works; save it for retakes so the main take looks
natural.

## Part 2: build, run and undo (about 1 minute)

The same flow as "Try it" in the [AI assistants guide](guide/ai-assistants.md#try-it).

**Before you record:** run **Devvy: Let AI Make Changes…** once and tick *API Collections*,
*Environments and variables*, *Mock APIs* and *Run your saved API requests*. Keep the **API
Collections** view open in the sidebar. Delete any earlier `Orders` collection and `local`
environment.

| Step | Prompt | Tools | Show on screen |
|---|---|---|---|
| 1. Collection | `Create an API collection "Orders" with GET /orders and POST /orders against {{baseUrl}}, and an environment "local" with baseUrl=http://localhost:4000.` | `devvy_collection_save`, `devvy_request_save`, `devvy_variable_set` | The folder and both requests appear in **API Collections** as they are saved. |
| 2. Mock with a rule | `Create a mock for it returning 3 sample orders, and a 400 when the body has no items.` | `devvy_mock_create` | The returned `http://127.0.0.1:…/api/studio/mock/…` URL; open the Mock API screen to show the 400 rule. |
| 3. Run | `Run GET /orders against the mock.` | `devvy_run_request` | The response with the three orders in the chat. |
| 4. Open in a tool | `Open the JSON formatter with that response.` | `devvy_open_tool` | A Devvy **JSON Formatter** tab opens with the response already in it. |
| 5. Undo | `Undo the last change.` | `devvy_undo_last` | The last change is gone again (or run **Devvy: Undo the AI's Last Change** yourself). |

If a change is refused with a line naming **Devvy: Let AI Make Changes…**, the step zero above was
skipped: run it, tick what the line says and ask again. The 400 rule in step 2 needs an engine
whose Mock API has response rules; with an older engine the tool says so.

Voice-over to close: "Your AI doesn't just use the tools. It sets up your workspace, and you can
take it back with one word."

## After recording

- Delete the demo mocks, the `Orders` collection and the `local` environment.
- If you connected Cursor or another editor for the video, run
  **Devvy: Undo Connecting AI Assistants**.
- Check the video for anything personal: paths with your user name, the engine's key (it is never
  shown in the chat, but check terminal output), notifications.
