# Let your AI use Devvy

The AI assistant in your editor can call about 300 of Devvy's tools over MCP, on your own computer.

**Try asking it:**

- *Format this JSON and convert it to CSV.*
- *Make a mock API for /users that returns 3 users.*
- *Convert ~/Documents/report.docx to PDF.*
- *Compress these screenshots to WebP, under 200 KB each.*
- *What tools do you have for JWTs?*

**Turn it on:**

- **VS Code (Copilot agent mode, 1.101+):** nothing to do. **Devvy** is in **MCP: List Servers** and in the tools button of the Chat view.
- **Cursor, Windsurf, Antigravity, Claude Desktop, Claude Code:** run **Devvy: Connect AI Assistants…**, tick the editors, check the entry it will add, press **Connect**, then restart that editor. **Undo** takes it back.

**Safe by default:** the tools are served only on this computer and need the engine's key; web pages are refused. Sending web requests and running workflows stay off until you allow them with **Devvy: Choose Which AI Tools May Reach the Network or Run Code…**. Secrets in your Collections are hidden.

The tools run in Devvy's engine, so set it up first (the step above).
