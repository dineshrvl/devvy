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

## Sessions in depth

### Pair or share a session
Two clients on one session see the same window; grouped sessions can look at different windows.
```
tmux new -s pair                         # you
tmux attach -t pair                      # a colleague on the same host and user
tmux new -t pair -s pair-view            # grouped: same windows, own current window
tmux -S /tmp/shared new -s pair && chmod 770 /tmp/shared   # socket another user can join
tmux -S /tmp/shared attach -r            # read-only
```

### Survive disconnects on remote hosts
```
ssh -t shop-edge-1 tmux new -A -s main    # reattach on every login
C-b d                                     # detach before closing the laptop
tmux attach -d -t main                    # attach and kick other clients (fixes size)
```

### Run something long and come back
```
tmux new -d -s backfill './backfill.sh 2025-01-01 2025-06-30 |& tee backfill.log'
tmux ls
tmux attach -t backfill
tmux set -t backfill remain-on-exit on    # keep the pane after the command ends
```

## Windows and panes in depth

### Commands for layout
```
:swap-window -t 1                 # move this window to position 1
:move-window -r                   # renumber windows without gaps
:join-pane -s 2                   # bring window 2 in as a pane here
:break-pane                       # same as C-b !
:select-layout even-horizontal    # also even-vertical, main-vertical, tiled
:resize-pane -D 10                # 10 rows down (-U -L -R)
:respawn-pane -k                  # restart a dead or stuck pane
```

### Watch several servers at once
```
tmux new -d -s logs
for h in shop-api-1 shop-api-2 shop-api-3; do
  tmux split-window -t logs "ssh $h 'journalctl -u shop-api -f'"
  tmux select-layout -t logs tiled
done
tmux kill-pane -t logs.0
tmux attach -t logs
```

## Copy mode in depth

### vi copy keys (mode-keys vi)
```
C-b [          enter;  C-u / C-d half page up / down;  g / G top / bottom
v  V  C-v      select chars / lines / block
y              copy and leave
/  ?  n  N     search, next, previous
w  b  e        word moves;  0  $  line start / end
```

### Copy to the system clipboard
Recent terminals accept OSC 52, so set-clipboard works even over SSH.
```
set -g set-clipboard on
bind -T copy-mode-vi v send -X begin-selection
bind -T copy-mode-vi y send -X copy-pipe-and-cancel "pbcopy"   # macOS; Linux: wl-copy or xclip -sel clip
tmux save-buffer - | pbcopy
tmux capture-pane -p -S -3000 > scrollback.txt   # last 3000 lines of a pane
```

## Configuration in depth

### More ~/.tmux.conf settings
```
set -sg escape-time 10                # no Esc delay in vim
set -g focus-events on
set -ga terminal-overrides ",*256col*:Tc"   # true colour
set -g renumber-windows on
set -g status-right '#H %H:%M'
setw -g monitor-activity on
bind h select-pane -L; bind j select-pane -D; bind k select-pane -U; bind l select-pane -R
bind c new-window -c "#{pane_current_path}"
```

### Plugins with tpm
```
git clone https://github.com/tmux-plugins/tpm ~/.tmux/plugins/tpm
# ~/.tmux.conf
set -g @plugin 'tmux-plugins/tpm'
set -g @plugin 'tmux-plugins/tmux-resurrect'   # save and restore sessions
set -g @plugin 'tmux-plugins/tmux-continuum'   # save automatically
run '~/.tmux/plugins/tpm/tpm'
# inside tmux: C-b I installs, C-b U updates
```

### Formats and inspection
```
tmux display -p '#{session_name}:#{window_index}.#{pane_index} #{pane_current_path}'
tmux list-panes -a -F '#{session_name} #{pane_pid} #{pane_current_command}'
tmux show -g | grep history
tmux list-keys | grep copy-pipe
```
