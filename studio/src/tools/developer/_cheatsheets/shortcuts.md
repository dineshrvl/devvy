---
lang: plaintext
docs: Mac keyboard shortcuts | https://support.apple.com/en-us/102650
docs: Windows keyboard shortcuts | https://support.microsoft.com/en-us/windows/keyboard-shortcuts-in-windows-dcc61a57-8ff0-cffe-9796-cb9706c75eec
docs: VS Code shortcuts | https://code.visualstudio.com/docs/getstarted/keybindings
docs: IntelliJ IDEA shortcuts | https://www.jetbrains.com/help/idea/mastering-keyboard-shortcuts.html
docs: Chrome shortcuts | https://support.google.com/chrome/answer/157179
docs: Slack shortcuts | https://slack.com/help/articles/201374536-Slack-keyboard-shortcuts-and-commands
---
The shortcuts worth learning first, by app. Where Mac and Windows differ the Mac key comes first (Cmd / Ctrl). Option is Alt on Windows. Apps can be remapped, so check the app's own list (shown in each section) if one does not work.

## macOS

### Everyday
```
Cmd+Space              Spotlight: open apps, files, calculator
Cmd+Tab                switch apps (Cmd+` switches windows of the same app)
Cmd+Q / Cmd+W          quit the app / close the window or tab
Cmd+H                  hide the app      Cmd+Option+H  hide all others
Cmd+M                  minimize
Cmd+, (comma)          app settings
Cmd+Option+Esc         Force Quit dialog
Ctrl+Cmd+Q             lock the screen
Cmd+Ctrl+Space         emoji and symbols
```

### Screenshots and recording
Files go to the Desktop unless changed in Cmd+Shift+5 > Options. Add Ctrl to copy to the clipboard instead.
```
Cmd+Shift+3            whole screen
Cmd+Shift+4            drag to select an area (then Space to pick a window)
Cmd+Shift+5            screenshot and screen recording toolbar
Cmd+Ctrl+Shift+4       area to the clipboard
```

### Text editing (works in most apps)
```
Cmd+Left / Cmd+Right   start / end of line
Option+Left / Right    previous / next word
Cmd+Up / Cmd+Down      start / end of document
Option+Delete          delete the previous word
Cmd+Delete             delete to the start of the line
Fn+Delete              forward delete
Ctrl+A / Ctrl+E        start / end of line (Emacs keys, also in Terminal)
Cmd+Shift+V            often: paste without formatting (Cmd+Option+Shift+V in some apps)
```

### Finder
```
Cmd+Shift+G            go to a folder by path
Cmd+Shift+.            show or hide hidden files
Cmd+Shift+H / D / A    Home / Desktop / Applications
Space                  Quick Look the selected file
Cmd+Delete             move to Trash     Cmd+Shift+Delete  empty Trash (permanent)
Cmd+Option+C           copy the selected item's path (also: right-click with Option > Copy as Pathname)
Cmd+I                  Get Info
Enter                  rename
```

### Windows and Spaces
macOS 15 Sequoia added window tiling with Fn+Ctrl and the arrow keys.
```
Ctrl+Up                Mission Control
Ctrl+Left / Right      previous / next Space
Fn+F                   full screen (Cmd+Ctrl+F in many apps)
Fn+Ctrl+F              fill the screen without going full screen (macOS 15+)
Fn+Ctrl+Left / Right   tile the window to the left / right half (macOS 15+)
Fn+Ctrl+R              return the window to its previous size (macOS 15+)
```

## Windows

### Everyday
```
Win                    Start and search
Win+E                  File Explorer
Win+D                  show the desktop
Win+L                  lock
Win+V                  clipboard history (turn it on the first time)
Win+. (period)         emoji and symbols
Alt+Tab                switch windows
Alt+F4                 close the window
Ctrl+Shift+Esc         Task Manager
Win+I                  Settings
Win+R                  Run box (cmd, regedit, services.msc)
Win+X                  power user menu (Terminal (Admin), Device Manager)
```

### Screenshots
```
Win+Shift+S            Snipping Tool: area, window or screen to the clipboard
PrtScn                 Snipping Tool (default on Windows 11) or whole screen
Win+PrtScn             save the screen to Pictures\Screenshots
Win+Alt+R              record the active game or app (Game Bar)
```

### Windows and desktops
```
Win+Left / Right       snap to half the screen
Win+Up / Down          maximize / restore or minimize
Win+Z                  snap layouts (Windows 11)
Win+Shift+Left/Right   move the window to the other monitor
Win+Tab                Task View
Win+Ctrl+D             new virtual desktop    Win+Ctrl+F4  close it
Win+Ctrl+Left / Right  switch virtual desktop
```

### Text editing
```
Ctrl+Left / Right      previous / next word
Ctrl+Backspace         delete the previous word
Home / End             start / end of line
Ctrl+Home / Ctrl+End   start / end of document
Shift+arrows           extend the selection
Ctrl+Shift+V           paste as plain text (in many apps; Win+Ctrl+Alt+V with PowerToys)
```

## VS Code

### Find anything
Mac keys first, then Windows/Linux.
```
Cmd+P / Ctrl+P                  go to file
Cmd+Shift+P / Ctrl+Shift+P      Command Palette (also F1)
Cmd+Shift+O / Ctrl+Shift+O      go to symbol in this file
Cmd+T / Ctrl+T                  go to symbol in the workspace
Ctrl+G                          go to line (both)
Cmd+Shift+F / Ctrl+Shift+F      search all files
Cmd+F / Ctrl+F                  find in file     Cmd+Option+F / Ctrl+H  replace
```

### Edit
```
Option+Up/Down / Alt+Up/Down           move line
Shift+Option+Down / Shift+Alt+Down     copy line down
Cmd+Shift+K / Ctrl+Shift+K             delete line
Cmd+/ / Ctrl+/                         toggle line comment
Cmd+D / Ctrl+D                         select the next match (multi-cursor)
Cmd+Shift+L / Ctrl+Shift+L             select every match
Option+Click / Alt+Click               add a cursor
Cmd+Option+Up/Down / Ctrl+Alt+Up/Down  add a cursor above / below
Shift+Option+F / Shift+Alt+F           format the document
Cmd+. / Ctrl+.                         quick fix
F2                                     rename symbol
```

### Navigate code
```
F12                                go to definition
Option+F12 / Alt+F12               peek definition
Shift+F12                          find all references
Ctrl+- / Alt+Left                  go back (Mac / Windows)
Ctrl+Shift+- / Alt+Right           go forward
Cmd+Shift+\ / Ctrl+Shift+\         jump to the matching bracket
F8 / Shift+F8                      next / previous problem
```

### Layout
```
Cmd+B / Ctrl+B              toggle the sidebar
Ctrl+` (backtick)           toggle the terminal (both)
Cmd+J / Ctrl+J              toggle the panel
Cmd+\ / Ctrl+\              split the editor
Cmd+1/2/3 / Ctrl+1/2/3      focus editor group
Cmd+K Z / Ctrl+K Z          Zen mode
Cmd+K Cmd+S / Ctrl+K Ctrl+S keyboard shortcuts editor
```

## IntelliJ IDEA

### Find and navigate
The same keys work in PyCharm, WebStorm and the other JetBrains IDEs (default keymap).
```
Shift Shift                          Search Everywhere
Cmd+Shift+A / Ctrl+Shift+A           find an action
Cmd+O / Ctrl+N                       go to class
Cmd+Shift+O / Ctrl+Shift+N           go to file
Cmd+Option+O / Ctrl+Alt+Shift+N      go to symbol
Cmd+E / Ctrl+E                       recent files
Cmd+B / Ctrl+B                       go to declaration
Cmd+Option+B / Ctrl+Alt+B            go to implementation
Option+F7 / Alt+F7                   find usages
Cmd+F12 / Ctrl+F12                   file structure
Cmd+[ / Ctrl+Alt+Left                back
```

### Edit and refactor
```
Option+Enter / Alt+Enter             show intention actions and quick fixes
Cmd+N / Alt+Insert                   generate (constructor, getters, equals)
Ctrl+T / Ctrl+Alt+Shift+T            Refactor This menu
Shift+F6                             rename
Cmd+Option+M / Ctrl+Alt+M            extract method
Cmd+Option+V / Ctrl+Alt+V            extract variable
Cmd+Option+L / Ctrl+Alt+L            reformat code
Ctrl+Option+O / Ctrl+Alt+O           optimize imports
Cmd+D / Ctrl+D                       duplicate line
Cmd+Backspace / Ctrl+Y               delete line
Option+Up / Ctrl+W                   extend selection
Cmd+/ / Ctrl+/                       comment line
```

### Run and debug
```
Ctrl+R / Shift+F10                   run
Ctrl+D / Shift+F9                    debug
Cmd+F8 / Ctrl+F8                     toggle breakpoint
F8 / F7                              step over / step into
Cmd+Option+R / F9                    resume
Option+F8 / Alt+F8                   evaluate expression
Cmd+Shift+T / Ctrl+Shift+T           go to test / create test
Cmd+K / Ctrl+K                       commit
```

## Chrome and Edge

### Tabs and windows
```
Cmd+T / Ctrl+T              new tab
Cmd+Shift+T / Ctrl+Shift+T  reopen the last closed tab
Cmd+W / Ctrl+W              close tab
Cmd+1..8 / Ctrl+1..8        go to tab 1 to 8     Cmd+9 / Ctrl+9  last tab
Cmd+Option+Right / Ctrl+Tab next tab
Cmd+Shift+N / Ctrl+Shift+N  incognito window (Edge: InPrivate)
Cmd+L / Ctrl+L              focus the address bar
Cmd+Shift+B / Ctrl+Shift+B  bookmarks bar
```

### Developer tools
```
Cmd+Option+I / F12            DevTools
Cmd+Option+J / Ctrl+Shift+J   Console
Cmd+Shift+C / Ctrl+Shift+C    inspect an element
Cmd+Shift+P / Ctrl+Shift+P    (in DevTools) command menu: screenshot, disable JavaScript
Cmd+Shift+R / Ctrl+Shift+R    hard reload (skip cache)
Cmd+Shift+M / Ctrl+Shift+M    (in DevTools) device toolbar
```

## Slack and Teams

### Slack
```
Cmd+K / Ctrl+K              jump to a conversation
Cmd+Shift+A / Ctrl+Shift+A  all unreads
Cmd+Shift+K / Ctrl+Shift+K  direct messages
Cmd+G / Ctrl+G              search
Up arrow                    edit your last message
Shift+Enter                 new line without sending
Esc                         mark the channel as read
Shift+Esc                   mark everything as read
Cmd+Shift+\ / Ctrl+Shift+\  react to the last message
Cmd+/ / Ctrl+/              list of shortcuts
/remind me "check deploy" in 30 minutes
/status, /away, /dnd 1h
```

### Microsoft Teams
```
Cmd+E / Ctrl+E                     search
Cmd+. / Ctrl+.                     list of shortcuts
Cmd+Shift+M / Ctrl+Shift+M         mute or unmute in a meeting
Cmd+Shift+O / Ctrl+Shift+O         camera on or off
Cmd+Shift+K / Ctrl+Shift+K         raise or lower your hand
Cmd+Shift+E / Ctrl+Shift+E         share screen
Option+Shift+R / Alt+Shift+R       reply in the thread
Shift+Enter                        new line without sending
Cmd+N / Ctrl+N                     new chat
Cmd+1..6 / Ctrl+1..6               Activity, Chat, Teams, Calendar ...
```

### Zoom
```
Cmd+Shift+A / Alt+A          mute or unmute
Space (hold)                 push to talk while muted
Cmd+Shift+V / Alt+V          video on or off
Cmd+Shift+S / Alt+S          share screen
Option+Y / Alt+Y             raise or lower hand
```
