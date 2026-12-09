# First steps

[Back to the guide](README.md)

This page walks you around the app. Ten minutes here will save you a lot of hunting later.

On Windows and Linux, use **Ctrl** wherever this guide says **Cmd**. The app shows Mac symbols
(⌘) in a few places; Ctrl does the same thing.

## The layout

- **Top bar:** the search box in the middle, the environment picker and buttons for variables,
  theme and **Settings** on the right. Next to the name **Devvy Studio** is a small badge showing
  your plan (**Free**, **Pro** or **Enterprise**).
- **Left rail:** icons for **Tools**, **Favourites**, **Recent**, **Collections**, **Variables**,
  **My tools** and **Workflows**. Click one to open its pane; click it again to hide it.
  **Cmd+B** hides or shows the sidebar.
- **Tabs:** every tool you open gets a tab, like a browser.
- **Status bar** (bottom): whether the backend is connected, where the current tool runs, your
  active environment and how many variables it has, the number of open tabs, your plan and the
  app version.

## Find a tool

Press **Cmd+K** (or click the search box at the top) and type what you want to do. Search finds
the exact tool, not just a category: `camel case`, `merge pdf`, `jwt`, `emi`, `csv to json` all
take you straight to the right screen with the right mode selected. Use the arrow keys and
**Enter**.

With nothing typed, the search box lists your favourites and recent tools.

Can't find it? The last row is **Request a tool**. It sends your request to the public roadmap,
where people vote.

You can also browse: open **Tools** on the left rail and expand a category, or type in
**Filter tools** at the top of that pane.

## Tabs

- Opening a tool you already have open switches to its tab. Hold **Cmd** (or **Ctrl**) when you
  click a tool in the sidebar to open a second copy in a new tab.
- Drag tabs to reorder them. Double-click a tab to rename it. Middle-click closes it.
- Right-click a tab for **Rename**, **Duplicate**, **Close**, **Close others**, **Close tabs to the left**, **Close tabs to the right** and **Close all**. Each acts on the tab you right-clicked; the active tab stays active if it is still open, otherwise the tab you right-clicked becomes active.
- **Alt+W** closes the current tab. The **+** at the right of the tab bar opens search.
- Tabs and what you typed in them are remembered when you close the app. Two exceptions: files
  you added are kept only while the app is open, and very long inputs (over 200,000 characters)
  are not saved.

## Favourites and recent

- Click the **star** next to a tool's name (in its header, or on hover in the sidebar) to add it
  to **Favourites**. Click it again to remove it.
- **Recent** lists the tools you opened most recently.
- Both appear on the home screen under **Jump back in**, and in search before you type.

## The workbench: input, options, output

Almost every tool has the same layout:

- **Input** on the left. Type, paste, drop a file onto it, or use the buttons at the top of the
  pane: **Paste from clipboard**, **Open a file** and **Copy input**. Tools that work on files
  show a drop area instead: drop files there or click to browse.
- **Output** in the middle. At the top of the pane are **Copy output** and **Download**. If the
  result has several parts (for example **Summary**, **Payload** and **Header** for a JWT), they
  appear as tabs.
- **Options** on the right, when the tool has settings.

Above the panes:

- A mode picker, when one screen holds several related tools (for example Format, Minify,
  Validate in JSON Formatter).
- **Sample** fills in an example, so you can see what the tool expects.
- **Clear** empties the inputs.
- **Run**, for tools that do not update as you type. **Cmd+Enter** runs too.
- The **i** icon (**About this tool**, or **F1**) shows the tool's help: steps, notes and
  examples. It is the same text as the [tool reference](../tools/README.md).
- **Fullscreen** (**Cmd+Shift+F**) gives the tool the whole window. **Esc** leaves it.

Drag the dividers between the panes to resize them.

If a tool cannot produce a result, the output pane says **Could not produce a result** and
explains why in plain words.

## Variables and environments

Write `{{name}}` in any tool input, or in an option marked "Accepts {{variables}}", and Devvy
replaces it with the value from your active environment before running the tool.

An **environment** is a named set of variables, such as "dev" and "prod". Switch between them
with the picker in the top bar; everything that uses `{{baseUrl}}` then follows.

To set them up:

1. Click **Variables** on the left rail (or the variables icon in the top bar).
2. There is one environment to start with, called **Default**. Use **New environment**,
   **Rename environment** and **Delete environment** at the top of the pane to manage them.
3. Click **Add variable**, then type a name (for example `baseUrl`) and a value.
4. For a password, token or key, click the key icon (**Mark as secret**). The value is hidden,
   and workflows and your own tools cannot read it unless you allow it.
5. The copy icon copies `{{name}}` ready to paste.

If you use a name that does not exist, the output pane warns you: **Unknown variable:
{{name}}**.

Variables are stored on this device only.

## Collections

Collections let you save a tab with everything in it (for example an API request, or a
spreadsheet you set up in SheetVue) and reopen it later.

1. Open **Collections** on the left rail and click **New collection**.
2. Open the tab you want to keep. Hover over the collection and click the bookmark icon to save
   the tab there. Use **New folder** to organise.
3. Click a saved item to open it again. When it is open, the save icon on its row (**Update with
   the tab's current contents**) saves your changes.

Collections work for the bigger screens carried over from Devvy's first version, such as
**REST API Tester**, **gRPC Tester**, **SheetVue**, **JSON Compare** and **Data Compare**, for
every tool on the standard workbench, and for **Mock API**, **Cron Helper**, **Scientific
Calculator** and **Clocks and Timers**. For other tools, the bookmark icon explains that the tab
cannot be saved yet. Collections are saved
on this device.

## Settings

Open **Settings** with the gear icon at the top right, or **Cmd+,**. In it:

- your plan and licence (see [Pro and licences](pro-and-licences.md));
- **Theme**: Dark or Light (the sun or moon icon in the top bar also switches it);
- **Backend**: its address and whether it is connected, with **Restart engine** in the desktop
  app when it is offline;
- **Connections**: Google Drive and Sheets, OneDrive, SharePoint and Dropbox accounts;
- **Saved data**: **Reset workspace** closes all tabs and clears recent tools, but keeps
  favourites, variables and your own tools;
- **About**: the version and **Open-source licences**;
- the keyboard shortcuts.

## Privacy: what runs where

The status bar tells you, for the tool in front of you, and the same words appear under the file
drop area and in the tool's help (F1):

- **Runs on this device, nothing uploaded**: most tools. The work happens in the app itself. You
  can turn off your Wi-Fi and they keep working.
- **Runs on your computer, through your Devvy engine**: heavy tools such as video, OCR and
  Office to PDF. The engine is a helper program running on your own computer. Your files go to
  it and come back; they do not leave your machine.
- **Runs on this device, or on your Devvy engine when it is running**: tools that can do the job
  either way and pick the better one. Either way the file stays on your computer.

In the web app without Devvy on this computer connected, the engine is Devvy's server instead, and
the status bar says so:

- **Runs on Devvy's server: files are processed, not kept**: heavy tools, for a signed-in account.
- **Runs in your browser; some inputs go to Devvy's server, not kept**: the tools that can do the
  job either way. To keep every file on your machine, use the desktop app or VS Code, or connect
  Devvy on this computer ([Use Devvy on this computer](web-app-local.md)).
- **Desktop app and VS Code only: free there**: tools that work with your own computer and
  accounts, such as Docker and the shell. They never run on a shared server.

A few tools talk to the internet because that is their job: the API client calls the address you
give it, cloud tools talk to the account you connect, and OCR can download a language pack when
you ask it to. Nothing is sent to Devvy's servers. There is no account and no tracking of what you
process.

## Keyboard shortcuts

| Shortcut | What it does |
|---|---|
| Cmd+K | Search tools |
| Cmd+Enter | Run the current tool |
| Cmd+Shift+F | Fullscreen (Esc to leave) |
| Cmd+B | Show or hide the sidebar |
| Alt+W | Close the tab |
| Cmd+, | Settings |
| F1 | Help for the current tool |

Next: try some [examples](examples.md).
