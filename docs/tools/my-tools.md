# My Tools

1 screens, 1 tools. [Back to the index](README.md)

- [Tool Builder](#tool-builder)

## Tool Builder

Make your own tools: a JavaScript script, a front for your own HTTP service, or a web app of your own in a tab. They appear alongside the built-in tools. Import and export them as devvy-tool files. Pro.

Make a tool of your own and it gets the same place as the built-in ones: search, tabs, favourites and My Tools. There are three kinds. A Script turns input text into output with a short piece of JavaScript that runs in a sandbox on this device. An HTTP service tool keeps its logic in your own backend: it sends the input to your service and shows the reply. A Web app tool onboards a standalone tool that has its own frontend and backend: its page opens in a tab, and can exchange input and output with Devvy. Making, editing and importing tools is part of Pro; tools you already have keep working on Free.

1. Choose New tool and pick the kind: Script, HTTP service or Web app. Then give it a name and a one-sentence description. These are what search finds.
2. Script: write the code in the middle pane. It is the body of a function, so finish with a return statement. Three values are ready to use: input, options and vars (see the notes). The test run on the right runs about a third of a second after you stop typing.
3. HTTP service: set the method, the URL, headers and, for POST, PUT and PATCH, a body template. Write {{input}} where the input goes, {{options.id}} for an option and {{name}} for a variable of the active environment. Add | json to write a value as a JSON string ({{input | json}}) or | url to encode it for a URL. Optionally pick part of the reply with a response path such as data.result, or post-process it with a few lines of JavaScript. Send test shows the reply and how it travelled.
4. Web app: enter the address of your app (https://, or http://localhost or http://127.0.0.1 for one running on this computer). Turn on Bridge if your page should receive the input and options and send output back; the snippet shown in the builder is all the page needs.
5. Add options if the tool needs settings. Each has an id (letters, digits, - and _), a label, a kind (Text, Number or Toggle) and a default.
6. Choose Open tool to use it in its own tab. Changes are saved as you type.
7. To share tools or move them to another device, use the buttons at the top of the Details pane: Export downloads the tool you are editing as a devvy-tool file, "Export all" downloads every tool in one devvy-tools file, and Import reads such a file. Format opens the description of the file format. Settings > My tools and the My tools pane in the sidebar have the same Import and Export.

- Where tools are stored: on this device, in the app's local store (the desktop engine's database, which the desktop app and VS Code share, or this browser's storage on the web). You can keep any number of tools. They are never sent to or stored on Devvy's servers. To share them with a team, export a file, or on Enterprise ship them as signed company tool packs (docs/tool-packs.md).
- A small script example with a Text option whose id is word: return input.split('\n').filter((line) => line.includes(options.word)).join('\n'); It keeps only the lines that contain that word.
- input is the text in the tool's input editor, as a string, with {{variables}} already replaced by their values.
- options is an object with the current value of each option you defined, by id. A Text option gives a string, a Number option a number, a Toggle option true or false. Toggle defaults are written as true or false. In the builder the test run always uses the defaults.
- vars is an object of the variables in the active environment, by name, for example vars.baseUrl. Variables marked secret are left out unless you turn on "Use secret variables" for this tool. An HTTP tool that uses a secret variable in its request needs the same permission; a web app page never gets secret variables.
- What a script may return: a string is shown as it is. Any other value (object, array, number, boolean) is shown as indented JSON. Returning nothing gives an empty output. The value must be convertible to JSON: a function, or an object that refers to itself, causes an error. You can use await and return a promise.
- console.log, console.info, console.warn and console.error are captured and shown in a Console part next to the result. A thrown error is shown as the tool's error message with the console lines under it.
- The code runs in a sandbox, separate from the app: it cannot read or change the app's pages, storage, other tabs, your files or any variable it was not given. There is no way to grant file access.
- Network access is blocked for a script unless you turn on "Network access" for the tool. With it on, fetch can call http and https addresses; the server must allow requests from web pages (CORS), and the request does not go through the Devvy backend.
- HTTP service tools go through the Devvy backend's HTTP proxy (the one the API Client uses) when the backend is running, so your service does not need to allow requests from web pages. Without the backend, and always on the web app, the request goes straight from the app, and then your service must allow CORS. An error status (400 and up) is shown as the tool's error. The reply is parsed as JSON when it is JSON.
- A web app tool's page runs in a sandboxed frame with its own origin: it cannot reach the app, its storage or your files. It is a third-party page, and the tab says so. With Bridge on, Devvy sends it { type: "devvy:init", input, options, vars, theme } when it loads, when it sends { type: "devvy:ready" } and when you press Send to page; it may answer { type: "devvy:output", text }. Some sites refuse to be shown inside another app.
- A script run is stopped after 5 seconds with the message "Stopped: the tool ran longer than 5 seconds". This includes time spent waiting for a network reply. An HTTP tool waits for its own timeout, 30 seconds unless you set another (up to 300).
- A tool with no options shows nothing until its input has text. A tool with options runs even on empty input.
- Export writes a devvy-tool file (format version 1, JSON, with a "$schema" line pointing at https://thedevvy.com/schemas/devvy-tool-v1.json): the kind, name, description, languages, options, and the code, request or address. The two permissions are never exported. Import gives every tool a new id and no permissions, even if a file claims them, so an imported tool is added beside your existing ones and never replaces one. After an import the builder opens the first imported tool with a "review before use" notice; when a file held several, pick the others in the list at the top of Details. Read the code, the request or the address of a tool from someone else before running it or turning a permission on.
- Import checks the file and lists every problem with where it is, for example tools[1].http.url. Files exported before the format had a version are still read; their tools become scripts. A file's code may be up to 200,000 characters.
- On Free, the builder shows your tools but does not change them; Export and Delete still work, and the tools keep running. Tools from an active company tool pack run on every plan.
- Delete cannot be undone, so export a tool you may want back.
