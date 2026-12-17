---
lang: plaintext
docs: Vim help (online) | https://vimhelp.org/
docs: Neovim documentation | https://neovim.io/doc/
---
Vim and Neovim. Keys are case-sensitive; <C-r> means Ctrl+R and <Esc> returns to Normal mode. Run :help <topic> in Vim for more.

## Modes and files

### Modes
```
i  insert before cursor     a  append after cursor
I  insert at line start     A  append at line end
o  new line below           O  new line above
v  visual (characters)      V  visual (lines)       <C-v>  visual block
:  command line             <Esc>  back to Normal
```

### Save and quit
```
:w            save              :w new.txt   save as
:q            quit              :q!          quit without saving
:wq  or  :x   save and quit     ZZ           save and quit
:wa           save all          :qa!         quit all, discard changes
:e file.txt   open a file       :e!          reload, discard changes
```

## Move

### Characters, words and lines
```
h j k l       left down up right
w  b  e       next word, back a word, end of word (W B E: by spaces only)
0  ^  $       line start, first non-blank, line end
f x  t x      to / before next x on the line   ;  ,   repeat forward / back
```

### Screen and file
```
gg  G         first line, last line        42G  or  :42   line 42
<C-d> <C-u>   half page down / up          <C-f> <C-b>  page down / up
H  M  L       top, middle, bottom of screen
zz            centre the cursor line
%             matching bracket
{  }          previous / next paragraph
<C-o> <C-i>   back / forward through jump list
```

## Edit

### Operators and text objects
Operator + motion: d delete, c change, y yank (copy). Double it for a whole line.
```
dw   delete word            dd   delete line         D   delete to line end
cw   change word            cc   change line         C   change to line end
yy   copy line              p    paste after         P   paste before
diw  delete inner word      ci"  change inside "..."  da(  delete around (...)
dit  delete inside tag      yi{  copy inside {...}    ct,  change up to ,
3dd  delete 3 lines         d}   delete to paragraph end
```

### Small edits
```
x     delete character       r x   replace with x      ~   toggle case
J     join lines             >>  <<  indent / outdent    =   re-indent (gg=G: whole file)
.     repeat last change     u   undo                    <C-r>  redo
<C-a> <C-x>   increment / decrement a number
```

### Visual mode
```
v / V / <C-v>  then move, then:  d y c > < ~ u U
<C-v> select a column, I type text, <Esc>    insert on every line
gv            reselect last selection
```

## Search and replace

### Search
```
/pattern      search forward       ?pattern   backward
n  N          next / previous      *  #       word under cursor
:noh          clear highlight
```

### Substitute
```
:s/old/new/          first on this line
:%s/old/new/g        whole file
:%s/old/new/gc       ask each time
:5,20s/^/# /         lines 5-20: add "# "
:'<,'>s/a/b/g        in the visual selection
:%s/\s\+$//e         remove trailing spaces
:g/pattern/d         delete lines that match
:v/pattern/d         delete lines that do not match
```

## Buffers, windows and tabs

### Buffers and windows
```
:ls           list buffers        :b 2  or  :b name   switch
:bn  :bp      next / previous     :bd                 close buffer
:sp file      split horizontally  :vsp file           split vertically
<C-w> h j k l move between splits <C-w> w             next split
<C-w> =       equal sizes         <C-w> q             close split
```

### Tabs
```
:tabnew file   gt  gT   :tabclose
```

## Registers, macros and marks

### Registers
```
"ayy   copy line into register a      "ap   paste register a
"+y    copy to the system clipboard   "+p   paste from it
:reg   show registers                 "0p   last yank (not delete)
```

### Macros
```
qa     start recording into a     q    stop
@a     play a                     @@   repeat last macro
10@a   play 10 times
:%norm @a     run macro a on every line
```

### Marks
```
ma     set mark a          'a   jump to its line     `a   to its exact spot
''     back to where you jumped from
```

## Settings

### Useful settings (~/.vimrc or init.vim)
```
set number relativenumber
set expandtab shiftwidth=2 tabstop=2
set ignorecase smartcase incsearch hlsearch
set clipboard=unnamedplus
set undofile
syntax on
filetype plugin indent on
let mapleader = " "
nnoremap <leader>w :w<CR>
```

### Neovim (init.lua)
```lua
vim.opt.number = true
vim.opt.relativenumber = true
vim.opt.expandtab = true
vim.opt.shiftwidth = 2
vim.g.mapleader = " "
vim.keymap.set("n", "<leader>w", "<cmd>w<CR>", { desc = "Save" })
```

## Editing power tools

### The global command
```
:g/DEBUG/d                    delete every line containing DEBUG
:v/ERROR/d                    keep only lines containing ERROR (:g! also works)
:g/^$/d                       delete empty lines
:g/TODO/normal A  // check    run normal-mode keys on matching lines
:g/pattern/m$                 move matching lines to the end
:g/^/m0                       reverse the file
```

### Normal commands on a range
```
:%norm A;                     append ; to every line
:'<,'>norm I#          comment the selected lines
:'<,'>norm @q                 run macro q on each selected line
:10,20s/^/  /                 indent lines 10-20
```

### Increment, case and formatting
```
C-a  C-x                      add / subtract 1 from the number under the cursor
g C-a                         in visual block: make a sequence 1, 2, 3...
~  gUiw  guiw  g~~            toggle case, upper word, lower word, toggle line
gq}  gqq                      re-wrap a paragraph / line
=ip  gg=G                     re-indent paragraph / file
J  gJ                         join lines with / without a space
```

### Run shell commands on text
```
:!ls                          run a command
:r !date                      insert its output
:%!jq .                       format the whole buffer as JSON
:'<,'>!sort -u                sort the selection
:w !sudo tee %                save a file you opened without sudo
```

## Navigate code

### Search across files with the quickfix list
```
:vimgrep /TODO/ **/*.java     search, results in quickfix
:grep -r "timeout" src/       uses grepprg (set it to rg --vimgrep)
:copen  :cclose               open / close the list
:cn  :cp                      next / previous match
:cdo s/foo/bar/g | update     replace in every match and save
:make                         build; errors go to quickfix
```

### Jumps and tags
```
C-o  C-i                      back / forward through the jump list
``                            back to where you jumped from
gd  gf                        go to local definition / file under cursor
%                             matching bracket
C-]  C-t                      jump to tag / back (ctags or LSP)
g;  g,                        back / forward through change positions
```

### Folding
```
zf}  zd  zE                   create fold / delete / delete all
za  zo  zc                    toggle / open / close
zR  zM                        open all / close all
:set foldmethod=indent        or syntax, marker, expr
```

## Compare and check

### Diff mode
```
vimdiff a.yaml b.yaml         or: nvim -d a.yaml b.yaml
]c  [c                        next / previous change
do  dp                        get / put the change from / to the other side
:diffupdate                   recompute
git difftool -t vimdiff
```

### Spelling and encoding
```
:set spell spelllang=en_gb
]s  [s  z=  zg                next / previous error, suggestions, add word
:set fileformat=unix          convert CRLF to LF on save
:set list                     show tabs and trailing spaces
:%s/\s\+$//e                  strip trailing spaces
:e ++enc=latin1               reopen with another encoding
```

## Neovim in depth

### LSP keys (Neovim 0.11 defaults)
```
K                             hover documentation
grn                           rename symbol
gra                           code action
grr                           references
gri                           implementation
gO                            document symbols
C-s (insert)                  signature help
[d  ]d                        previous / next diagnostic
:checkhealth                  find setup problems
:lua vim.lsp.enable('jdtls')  enable a configured server (0.11+)
```

### Quick edits on a server without a config
```
vim -u NONE file              no plugins or vimrc (fast on big files)
vim +42 file                  open at line 42
vim -R file                   read-only
view file                     the same
vim scp://host//etc/app.conf  edit a remote file over SSH
```
