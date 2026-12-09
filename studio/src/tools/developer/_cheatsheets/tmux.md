---
lang: shell
docs: tmux wiki | https://github.com/tmux/tmux/wiki
docs: tmux manual | https://man7.org/linux/man-pages/man1/tmux.1.html
---
tmux 3.x. Key bindings start with the prefix, Ctrl+b by default (written C-b): press it, let go, then press the key.

## Sessions

### Start, attach and list
```
tmux                          # new session
tmux new -s work              # named session
tmux ls                       # list sessions
tmux attach -t work           # attach (tmux a -t work)
tmux new -A -s work           # attach, or create if missing
tmux kill-session -t work
tmux kill-server              # end everything
```

### Session keys
```
C-b d        detach (the session keeps running)
C-b s        choose a session from a list
C-b $        rename session
C-b ( )      previous / next session
```

## Windows

### Window keys
```
C-b c        new window
C-b ,        rename window
C-b n  p     next / previous window
C-b 0..9     go to window number
C-b w        choose window from a tree
C-b &        close window
C-b .        move window to another number
```

## Panes

### Split and move
```
C-b %        split left / right
C-b "        split top / bottom
C-b arrows   move to the pane in that direction
C-b o        next pane
C-b q        show pane numbers (press a number to jump)
C-b x        close pane
C-b z        zoom a pane to full window and back
C-b !        turn the pane into its own window
C-b space    cycle layouts
C-b {  }     swap pane with previous / next
C-b C-arrows resize
```

## Copy mode

### Scroll and copy
```
C-b [        enter copy mode (scroll with arrows, PgUp, PgDn)
q            leave copy mode
space        start selection (vi keys: v)
enter        copy selection (vi keys: y)
C-b ]        paste
/  ?         search forward / back (vi keys)
```

## Commands

### Command prompt and scripting
```
C-b :        command prompt
C-b ?        list key bindings
tmux new -d -s jobs 'npm run dev'           # start detached
tmux send-keys -t jobs 'npm test' Enter     # type into a session
tmux split-window -h -t jobs 'htop'
tmux capture-pane -pt jobs > screen.txt     # save what is shown
:setw synchronize-panes on                  # type into all panes at once
```

## Configuration

### ~/.tmux.conf
```
set -g prefix C-a                 # Ctrl+a instead of Ctrl+b
unbind C-b
bind C-a send-prefix
set -g mouse on                   # click, resize and scroll with the mouse
set -g base-index 1               # windows start at 1
setw -g pane-base-index 1
set -g history-limit 50000
setw -g mode-keys vi              # vi keys in copy mode
bind | split-window -h -c "#{pane_current_path}"
bind - split-window -v -c "#{pane_current_path}"
bind r source-file ~/.tmux.conf \; display "Reloaded"
set -g default-terminal "tmux-256color"
```

### Reload the configuration
```
tmux source-file ~/.tmux.conf
```
