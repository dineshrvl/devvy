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

## Strict mode in depth

### What each option does, and the traps
set -e does not stop inside if conditions, && / || lists, or functions called from them, and command substitution in local var=$(...) hides the exit code.
```
set -e            # exit when a command fails
set -u            # unset variable is an error
set -o pipefail   # a pipe fails if any part fails
shopt -s inherit_errexit   # $(...) inherits set -e (Bash 4.4+)
local out; out=$(cmd)      # split, so a failure of cmd is seen
grep -q x file || true     # allow one command to fail
count=$(grep -c x file || true)
```

### A reusable script template
```
#!/usr/bin/env bash
set -Eeuo pipefail
shopt -s inherit_errexit nullglob

readonly SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
log()  { printf '%s %s\n' "$(date +%FT%T)" "$*" >&2; }
die()  { log "ERROR: $*"; exit 1; }
cleanup() { rm -rf "${tmp:-}"; }
trap cleanup EXIT
trap 'die "line $LINENO: $BASH_COMMAND"' ERR

main() {
  [[ $# -ge 1 ]] || die "usage: ${0##*/} ENV"
  tmp=$(mktemp -d)
  log "deploying to $1"
}
main "$@"
```

### Traps and signals
```
trap 'echo "interrupted"; exit 130' INT TERM
trap - INT                    # reset to the default
trap '' HUP                   # ignore a signal
trap 'kill $(jobs -p) 2>/dev/null' EXIT   # stop background jobs with the script
kill -l                       # list signal names
```

## Parameter expansion in depth

### Defaults and errors
```
${var:-default}    # use default if unset or empty
${var-default}     # use default only if unset
${var:=default}    # set var to default if unset or empty
${var:?message}    # exit with message if unset or empty
${var:+other}      # other if var is set and not empty, else nothing
${!prefix@}        # names of variables starting with prefix
${!name}           # indirect: value of the variable named in $name
```

### Patterns, case and slices
```
${s#pattern}   ${s##pattern}   # strip shortest / longest from the start
${s%pattern}   ${s%%pattern}   # strip shortest / longest from the end
${s/pat/rep}   ${s//pat/rep}   # replace first / all
${s/#pat/rep}  ${s/%pat/rep}   # replace at start / at end
${s^}  ${s^^}  ${s,}  ${s,,}   # upper first / all, lower first / all
${s:2:5}  ${s: -3}             # substring; note the space before -3
${arr[@]:1:2}                  # array slice
${s@Q}                         # quoted, safe to reuse as shell input
```

### Common recipes
```
ext="${file##*.}"; base="${file%.*}"
version="v1.4.2"; echo "${version#v}"         # 1.4.2
IFS=. read -r major minor patch <<< "${version#v}"
url="https://github.com/example/widgets.git"; repo="${url##*/}"; echo "${repo%.git}"
path="${PATH//:/$'\n'}"; echo "$path"         # one PATH entry per line
trimmed="${s#"${s%%[![:space:]]*}"}"         # strip leading spaces
```

## Arrays in depth

### Build and use safely
```
files=()
while IFS= read -r -d '' f; do files+=("$f"); done < <(find . -name '*.log' -print0)
printf '%s\n' "${files[@]}"
echo "count: ${#files[@]}"
args=(-v --timeout 30); [[ $debug == 1 ]] && args+=(--debug)
curl "${args[@]}" "$url"                        # each item stays one argument
unset 'files[0]'; files=("${files[@]}")         # remove and re-index
```

### Join, split and check membership
```
joined=$(IFS=,; echo "${arr[*]}")               # join with commas
IFS=, read -ra parts <<< "a,b,c"                 # split into an array
mapfile -t lines < <(kubectl get pods -o name)
[[ " ${arr[*]} " == *" $x "* ]] && echo "contains $x"
declare -A seen; for x in "${arr[@]}"; do seen[$x]=1; done; [[ -v seen[b] ]] && echo yes
```

## Options parsing

### getopts with required options
```
usage() { echo "usage: ${0##*/} -e ENV [-n] [-t TAG] FILE..." >&2; exit 2; }
env="" tag=latest dry=0
while getopts ":e:t:nh" o; do
  case $o in
    e) env=$OPTARG ;;
    t) tag=$OPTARG ;;
    n) dry=1 ;;
    h) usage ;;
    :) echo "-$OPTARG needs a value" >&2; usage ;;
    *) usage ;;
  esac
done
shift $((OPTIND - 1))
[[ -n $env && $# -gt 0 ]] || usage
```

### Long options with a while loop
getopts only does short options; this handles --name value and --name=value.
```
while [[ $# -gt 0 ]]; do
  case $1 in
    -e|--env)   env=$2; shift 2 ;;
    --env=*)    env=${1#*=}; shift ;;
    -n|--dry-run) dry=1; shift ;;
    --)         shift; break ;;
    -*)         echo "unknown option $1" >&2; exit 2 ;;
    *)          break ;;
  esac
done
```

## Patterns that come up often

### Retry with backoff
```
retry() {
  local n=0 max=5 delay=1
  until "$@"; do
    (( ++n >= max )) && { echo "failed after $n tries: $*" >&2; return 1; }
    sleep "$delay"; delay=$((delay * 2))
  done
}
retry curl -sf http://localhost:8080/actuator/health
```

### Run things in parallel, limit how many
```
for host in "${hosts[@]}"; do
  ssh "$host" uptime &
  (( $(jobs -rp | wc -l) >= 8 )) && wait -n    # at most 8 at once (Bash 4.3+)
done
wait
xargs -P 8 -I{} ssh {} uptime < hosts.txt      # the same with xargs
```

### Lock so only one copy runs
```
exec 9>/var/lock/nightly.lock
flock -n 9 || { echo "already running" >&2; exit 1; }
```

### Process substitution and command grouping
```
diff <(sort a.txt) <(sort b.txt)
while read -r pod; do echo "$pod"; done < <(kubectl get pods -o name)   # loop keeps its variables
{ echo "header"; cat body.txt; } > out.txt
( cd /tmp && do_something )                   # subshell: cd does not leak
```

### Confirm before doing something destructive
```
read -rp "Delete ${#files[@]} files in $dir? [y/N] " ans
[[ ${ans,,} == y* ]] || exit 1
```

### Colours and terminal checks
```
if [[ -t 1 ]]; then red=$'\e[31m' green=$'\e[32m' reset=$'\e[0m'; else red="" green="" reset=""; fi
echo "${green}ok${reset}"
printf '%-20s %8.2f\n' "$name" "$value"        # aligned output
```

### Dates and times in scripts
```
date +%F                     # 2025-06-01
date -u +%Y%m%dT%H%M%SZ      # UTC timestamp for file names
date -d '7 days ago' +%F     # GNU; macOS: date -v-7d +%F
start=$SECONDS; work; echo "took $((SECONDS - start)) s"
printf '%(%F %T)T\n' -1      # current time without calling date
```

## Check and lint

### ShellCheck and shfmt
```
shellcheck -x script.sh                 # follow sourced files
shellcheck -S warning scripts/*.sh
# shellcheck disable=SC2086              # silence one warning on the next line
shfmt -i 2 -ci -w script.sh             # format in place
bash --version
```

### Debug output that helps
```
export PS4='+ ${BASH_SOURCE##*/}:${LINENO}:${FUNCNAME[0]:-main}: '
bash -x script.sh
exec 7>trace.log; BASH_XTRACEFD=7; set -x    # send the trace to a file
```
