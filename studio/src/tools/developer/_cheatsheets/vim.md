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
