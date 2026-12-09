---
lang: shell
docs: Bash reference manual | https://www.gnu.org/software/bash/manual/bash.html
docs: ShellCheck | https://www.shellcheck.net/
---
Bash 5 scripting. Shell examples are for copying: they are never run from here. Check scripts with ShellCheck.

## Script basics

### A safe script header
```
#!/usr/bin/env bash
set -euo pipefail          # stop on errors, unset variables and failed pipes
IFS=$'\n\t'
cd "$(dirname "$0")"       # run from the script's folder
```

### Variables and quoting
Always quote expansions ("$var") unless you want word splitting.
```
name="Ada"                 # no spaces around =
echo "Hello, $name"        # double quotes expand
echo 'Literal $name'       # single quotes do not
readonly MAX=10
export API_URL="https://api.example.com"
files=$(ls *.txt)          # command substitution
today=$(date +%F)
```

### Arguments
```
echo "script: $0, first: $1, count: $#"
echo "all: $@"
for arg in "$@"; do echo "$arg"; done
shift                       # drop $1
name="${1:?usage: $0 NAME}" # fail with a message when missing
```

### Exit codes
```
command && echo "ok" || echo "failed"
if ! grep -q "error" log.txt; then echo "clean"; fi
echo "last exit code: $?"
exit 1
```

## Conditions and loops

### if and tests
```
if [[ -f "$file" ]]; then echo "file exists"
elif [[ -d "$file" ]]; then echo "directory"
else echo "missing"; fi

[[ -z "$s" ]]        # empty string     [[ -n "$s" ]]  # not empty
[[ "$a" == "$b" ]]   # equal strings    [[ "$s" == *.log ]]  # glob match
[[ "$s" =~ ^[0-9]+$ ]]                  # regex match
(( n > 5 ))          # arithmetic test
[[ -x "$f" ]] [[ -r "$f" ]] [[ -s "$f" ]]   # executable, readable, non-empty
```

### case
```
case "$1" in
  start|run) echo "starting" ;;
  stop)      echo "stopping" ;;
  *.json)    echo "a JSON file" ;;
  *)         echo "usage: $0 {start|stop}"; exit 1 ;;
esac
```

### Loops
```
for i in {1..5}; do echo "$i"; done
for ((i = 0; i < 3; i++)); do echo "$i"; done
for f in *.csv; do echo "processing $f"; done
while read -r line; do echo "> $line"; done < input.txt
until curl -sf http://localhost:8080/health; do sleep 2; done
```

## Strings and arrays

### Parameter expansion
```
file="/var/log/app.tar.gz"
echo "${file##*/}"          # app.tar.gz   (basename)
echo "${file%/*}"           # /var/log     (dirname)
echo "${file%%.*}"          # /var/log/app (strip all extensions)
echo "${file#*.}"           # tar.gz
echo "${#file}"             # length
echo "${file/log/tmp}"      # replace first; ${file//a/b} replaces all
echo "${name:-guest}"       # default when unset or empty
echo "${name,,} ${name^^}"  # lower case, upper case
echo "${name:0:3}"          # substring
```

### Arrays and associative arrays
```
fruits=(apple banana cherry)
fruits+=(date)
echo "${fruits[0]} ${#fruits[@]}"
for f in "${fruits[@]}"; do echo "$f"; done
declare -A port=([http]=80 [https]=443)
echo "${port[https]}"
for k in "${!port[@]}"; do echo "$k=${port[$k]}"; done
```

### Arithmetic
```
n=$((3 + 4 * 2))
((n++))
echo $(( n % 3 )) $(( 2 ** 10 ))
echo "scale=2; 10 / 3" | bc   # decimals need bc or awk
```

## Functions and I/O

### Functions
```
log() { printf '%s [%s] %s\n' "$(date +%T)" "${2:-INFO}" "$1" >&2; }
sum() { local total=0; for n in "$@"; do ((total += n)); done; echo "$total"; }
log "starting" WARN
result=$(sum 1 2 3)
```

### Redirection
```
cmd > out.txt          # stdout to file (overwrite)
cmd >> out.txt         # append
cmd 2> err.txt         # stderr
cmd &> all.txt         # stdout and stderr
cmd 2>&1 | tee log.txt # both to a pipe and the screen
cmd < input.txt
cmd > /dev/null 2>&1   # discard everything
```

### Here documents
```
cat <<EOF > config.ini
user=$USER
home=$HOME
EOF
cat <<'EOF'             # quoted: no expansion
$literal
EOF
```

### Read input
```
read -rp "Name: " name
read -rsp "Password: " pass; echo
mapfile -t lines < file.txt
IFS=, read -r col1 col2 <<< "a,b"
```

## Robust scripts

### Clean up on exit with trap
```
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
trap 'echo "failed on line $LINENO" >&2' ERR
```

### Options with getopts
```
verbose=0 out=""
while getopts ":vo:h" opt; do
  case $opt in
    v) verbose=1 ;;
    o) out=$OPTARG ;;
    h) echo "usage: $0 [-v] [-o file]"; exit 0 ;;
    \?) echo "unknown option -$OPTARG" >&2; exit 2 ;;
  esac
done
shift $((OPTIND - 1))
```

### Background jobs and waiting
```
long_task & pid=$!
other_task &
wait "$pid"             # wait for one; plain `wait` waits for all
jobs; fg %1; bg %1
nohup ./server.sh > server.log 2>&1 &
```

### Check a command exists
```
command -v jq >/dev/null || { echo "jq is required" >&2; exit 1; }
```

### Debug
```
bash -n script.sh       # syntax check only
bash -x script.sh       # print each command as it runs
set -x; risky_part; set +x
```
