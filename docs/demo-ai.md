# Demo script: the AI in your editor uses Devvy's tools

A two-minute screen recording for the pitch **"The AI in your editor can use Devvy's 300 developer
tools."** Part 1 uses only what ships today (the MCP server from #23). Part 2 needs #32 and is for a
later recording.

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

## Part 2: build, run and undo (after #32 ships)

> **Not available yet.** Authoring collections, saved requests, workflows, mock rules, variables
> and My tools, opening a tool in a tab with its inputs filled in, and undo are in progress in #32.
> Record this part only once #32 is merged, and check each tool name against
> `backend/mcp_server.py` first; the names below are placeholders.

About one minute, recorded as a follow-up clip or appended to Part 1.

| Step | Prompt | Show on screen |
|---|---|---|
| 1. Collection | `Create a Devvy collection "Users API" with a saved GET request to the users mock.` | The new collection in the **Collections** view in the sidebar. |
| 2. Mock with a rule | `Add a rule to the users mock: when the query has ?role=admin, return only admins.` | The Mock API screen with the rule; call `/users?role=admin` and get Ada only. |
| 3. Run | `Run the saved request in Users API.` | The response with the three users. |
| 4. Open in a tool | `Open that response in Devvy's JSON formatter.` | A **JSON Formatter** tab opens with the response already filled in. |
| 5. Undo | `Undo what you just changed in Devvy.` | The rule (and the collection, if asked) is gone again; show the Mock API screen and the Collections view. |

Voice-over to close: "Your AI doesn't just use the tools. It sets up your workspace, and you can
take it back with one word."

## After recording

- Delete the demo mocks and the `Users API` collection.
- If you connected Cursor or another editor for the video, run
  **Devvy: Undo Connecting AI Assistants**.
- Check the video for anything personal: paths with your user name, the engine's key (it is never
  shown in the chat, but check terminal output), notifications.
