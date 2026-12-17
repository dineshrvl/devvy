---
lang: shell
docs: GNU coreutils | https://www.gnu.org/software/coreutils/manual/coreutils.html
docs: man pages | https://man7.org/linux/man-pages/
---
Everyday Linux commands (most work on macOS too). For scripting syntax see the Bash sheet; for networking see ip, ss and curl. Commands are for copying.

## Files and folders

### Navigate and list
```
pwd; cd ~/projects; cd -          # where am I, go somewhere, go back
ls -lah                           # long, all, human sizes
ls -lt | head                     # newest first
tree -L 2                         # folder tree, two levels
```

### Create, copy, move, delete
rm -r deletes without a recycle bin.
```
mkdir -p src/components
touch notes.txt
cp -r src/ backup/
mv old.txt new.txt
rm file.txt; rm -r folder/
ln -s /opt/app/current app        # symbolic link
```

### Find files
```
find . -name "*.log" -mtime -1             # changed in the last day
find . -type f -size +100M                 # bigger than 100 MB
find . -name node_modules -type d -prune -exec rm -rf {} +
find . -type f -name "*.tmp" -delete
fd "\.tsx?$" src                           # fd: a faster, friendlier find
```

### Disk usage
```
df -h                             # free space per filesystem
du -sh * | sort -h                # size of each item here
du -h --max-depth=1 /var | sort -h
ncdu /                            # interactive
```

### Archives
```
tar czf backup.tgz folder/        # create gzip tar
tar xzf backup.tgz -C /tmp        # extract to /tmp
tar tf backup.tgz                 # list
zip -r site.zip public/; unzip site.zip -d out/
```

## Text

### View files
```
cat file.txt; less file.txt       # q quits, / searches
head -n 20 file.txt; tail -n 50 file.txt
tail -f /var/log/syslog           # follow new lines
wc -l file.txt                    # count lines
```

### grep and ripgrep
```
grep -rn "TODO" src/              # recursive with line numbers
grep -i "error" app.log | grep -v "timeout"
grep -E "^(GET|POST) " access.log
grep -c "404" access.log          # count matching lines
grep -o "user=[a-z]*" app.log     # only the match
rg "fn main" --type rust          # ripgrep: fast, respects .gitignore
```

### sed and awk
```
sed -i 's/foo/bar/g' file.txt              # replace in place (macOS: sed -i '')
sed -n '10,20p' file.txt                   # print lines 10-20
sed '/^#/d' config.ini                     # delete comment lines
awk '{print $1, $9}' access.log            # columns 1 and 9
awk -F, '$3 > 100 {sum += $3} END {print sum}' data.csv
awk '{count[$1]++} END {for (ip in count) print count[ip], ip}' access.log | sort -rn | head
```

### sort, uniq, cut, tr
```
sort -u names.txt                 # sort and de-duplicate
sort -t, -k3 -n data.csv          # by the 3rd comma field, numeric
uniq -c | sort -rn                # count repeats (input must be sorted)
cut -d: -f1 /etc/passwd           # first field
tr 'a-z' 'A-Z' < in.txt           # upper case
diff -u old.txt new.txt
```

### Pipes and xargs
```
cat urls.txt | xargs -n1 -P4 curl -sO      # 4 downloads in parallel
find . -name "*.png" -print0 | xargs -0 du -ch | tail -1
history | grep docker
command | tee output.log
```

## Processes

### See and stop processes
```
ps aux | grep node
pgrep -fl gunicorn
top; htop                          # live view
kill 1234; kill -9 1234            # ask nicely, then force
pkill -f "python app.py"
lsof -i :8080                      # what is using port 8080
```

### Run in the background
```
long_job &                         # background
nohup ./server > server.log 2>&1 &
jobs; fg %1
timeout 30s ./slow_command
watch -n 2 'df -h /'               # rerun every 2 seconds
```

## Permissions and users

### chmod and chown
```
chmod 644 file.txt                 # rw-r--r--
chmod 755 script.sh                # rwxr-xr-x
chmod +x script.sh; chmod -R g+w shared/
chown -R www-data:www-data /var/www
ls -l file.txt                     # -rw-r--r-- 1 owner group ...
```

### Users and sudo
```
whoami; id
sudo -i                            # root shell
sudo -u postgres psql
sudo useradd -m -s /bin/bash ada && sudo passwd ada
sudo usermod -aG docker ada        # add to a group (log in again)
```

## System

### Services with systemd
```
systemctl status nginx
sudo systemctl restart nginx
sudo systemctl enable --now nginx  # start now and at boot
systemctl list-units --type=service --state=failed
sudo systemctl daemon-reload       # after editing a unit file
```

### Logs with journalctl
```
journalctl -u nginx -f             # follow one service
journalctl -u nginx --since "1 hour ago"
journalctl -p err -b               # errors since boot
journalctl --disk-usage
```

### System information
```
uname -a; cat /etc/os-release
uptime; free -h; nproc
lscpu; lsblk; lsusb
hostnamectl
env | sort; echo $PATH
```

### Packages
```
sudo apt update && sudo apt install -y curl     # Debian, Ubuntu
sudo dnf install -y curl                        # Fedora, RHEL
sudo pacman -S curl                             # Arch
apk add curl                                    # Alpine
brew install curl                               # macOS
```

### Scheduled jobs
```
crontab -e                          # edit your jobs
crontab -l
# m h dom mon dow command
*/15 * * * * /opt/app/sync.sh >> /var/log/sync.log 2>&1
systemctl list-timers               # systemd timers
```

## Shell productivity

### Keyboard shortcuts
```
Ctrl+R   search history          Ctrl+A / Ctrl+E   start / end of line
Ctrl+W   delete word back        Ctrl+U / Ctrl+K   delete to start / end
Ctrl+L   clear screen            Ctrl+C / Ctrl+D   cancel / exit
!!       repeat last command     !$                last argument
sudo !!  last command with sudo  cd -              previous folder
```

### Environment and aliases
```
export EDITOR=vim
alias ll='ls -lah'
echo 'alias gs="git status"' >> ~/.bashrc && source ~/.bashrc
which python; type ll
```

## Troubleshoot a slow or broken server

### First 60 seconds
A quick pass that finds most problems: load, memory, disk, errors, network.
```
uptime                             # load averages vs. nproc
dmesg -T | tail -20                # kernel: OOM kills, disk and NIC errors
vmstat 1 5                         # r=run queue, si/so=swapping, wa=IO wait
mpstat -P ALL 1 3                  # per-CPU use (sysstat)
pidstat 1 5                        # which processes use CPU
iostat -xz 1 3                     # disk: %util, await
free -m
sar -n DEV 1 3                     # network throughput per interface
top -o %MEM                        # or htop, btop
```

### CPU and processes
```
ps -eo pid,ppid,user,%cpu,%mem,etime,cmd --sort=-%cpu | head
ps -eLf | grep java | wc -l        # threads of a process
top -H -p 1234                     # threads inside one process
cat /proc/1234/status | grep -E 'State|Threads|VmRSS'
pstree -p 1234
strace -f -p 1234 -e trace=network # system calls a process makes (careful in prod)
perf top                           # where the CPU time goes
```

### Memory
available is what matters, not free: the kernel uses spare memory as cache.
```
free -h
cat /proc/meminfo | grep -E 'MemAvailable|SwapTotal|SwapFree|Dirty'
ps -eo pid,rss,cmd --sort=-rss | head
smem -tk                           # proportional memory per process
journalctl -k | grep -i 'out of memory\|oom-kill'   # who got OOM-killed
cat /sys/fs/cgroup/memory.max      # the container's memory limit (cgroup v2)
```

### Disk full or slow
A deleted file still held open keeps using space until the process closes it.
```
df -h; df -i                       # space and inodes
du -xh / --max-depth=2 2>/dev/null | sort -h | tail -20
lsof +L1                           # deleted but still open files
find /var/log -name "*.gz" -mtime +14 -delete   # old rotated logs (deletes)
journalctl --vacuum-size=500M      # shrink the journal
iotop -o                           # processes doing IO now
lsblk -f; findmnt                  # disks, filesystems, mounts
```

### Open files and ports
```
lsof -p 1234 | wc -l               # open files of a process
lsof -i :8080 -sTCP:LISTEN         # who listens on 8080
lsof -u deploy                     # files a user has open
ss -tlnp                           # listening TCP sockets with process
ss -s                              # socket summary
cat /proc/sys/fs/file-nr           # system-wide open files
ulimit -n                          # this shell's open-file limit
```

## Logs in depth

### journalctl filters
```
journalctl -u kafka --since "2025-06-01 10:00" --until "2025-06-01 11:00"
journalctl -u shop-api -n 200 --no-pager
journalctl -u shop-api -o json-pretty -n 1
journalctl -b -1 -p warning        # previous boot, warnings and worse
journalctl _PID=1234
journalctl -f -g 'timeout|refused' # grep while following
journalctl --list-boots
```

### Plain log files
```
tail -F /var/log/app/*.log         # follow across rotation
less +F app.log                    # follow; Ctrl+C to scroll, F to resume
zgrep "ERROR" app.log.*.gz
grep -B2 -A10 "Exception" app.log  # context around stack traces
awk '$9 >= 500' access.log | wc -l # count 5xx in an nginx log
```

## Text recipes

### find and xargs
```
find . -type f -name "*.java" -newer pom.xml          # changed after pom.xml
find /data -type f -mtime +30 -print -delete          # delete files older than 30 days
find . -type f -exec grep -l "TODO" {} +
find . -type f -perm -o+w                             # world-writable files
find . -name "*.log" -print0 | xargs -0 -r gzip
ls *.csv | xargs -I{} sh -c 'wc -l {} | tee -a counts.txt'
```

### More sed
```
sed -i.bak 's/old/new/g' file.conf         # keep a backup
sed -n '/START/,/END/p' file.txt           # print a block
sed -E 's/([0-9]+)ms/\1 ms/g' log.txt      # extended regex with groups
sed '5i\new line before 5' file.txt
sed -i '/^$/d' file.txt                    # delete empty lines
sed 's/\r$//' windows.txt > unix.txt       # strip CRLF
```

### More awk
```
awk 'NR==1 || $3 > 1000' data.tsv          # header plus matching rows
awk -F'\t' -v OFS=',' '{print $2, $1}' in.tsv
awk '{s+=$NF} END {printf "%.2f\n", s/NR}' latency.txt   # average of the last column
awk '!seen[$0]++' file.txt                 # de-duplicate, keep order
awk '/ERROR/ {c[$4]++} END {for (k in c) print c[k], k}' app.log | sort -rn
```

### Compare, join and columns
```
comm -12 <(sort a.txt) <(sort b.txt)       # lines in both
comm -23 <(sort a.txt) <(sort b.txt)       # only in a
join -t, <(sort a.csv) <(sort b.csv)
paste -d, names.txt ages.txt
column -t -s, data.csv | less -S           # align a CSV for reading
```

## Permissions in depth

### Special bits and umask
```
chmod u+s /usr/local/bin/tool      # setuid: runs as the owner
chmod g+s /srv/shared              # new files inherit the folder's group
chmod +t /srv/drop                 # sticky: only owners delete their files
umask 027                          # new files rw-r----- , folders rwxr-x---
stat -c '%a %U:%G %n' file.txt     # numeric mode and owner
namei -l /srv/app/config/app.yml   # permissions of every folder on the path
```

### ACLs
Give one more user or group access without changing the owner.
```
getfacl /srv/shared
setfacl -m u:ada:rwx /srv/shared
setfacl -R -m g:devs:rX /srv/shared          # X: execute only on folders
setfacl -d -m g:devs:rwX /srv/shared         # default for new files
setfacl -b /srv/shared                       # remove all ACLs
```

### sudo safely
```
sudo visudo                                  # edit sudoers with a syntax check
sudo visudo -f /etc/sudoers.d/deploy
# deploy ALL=(root) NOPASSWD: /bin/systemctl restart shop-api
sudo -l                                      # what may I run?
sudo -E ./script.sh                          # keep my environment
```

## systemd in depth

### Write a service
```
# /etc/systemd/system/shop-api.service
[Unit]
Description=Shop API
After=network-online.target
Wants=network-online.target

[Service]
User=shop
WorkingDirectory=/opt/shop-api
EnvironmentFile=/etc/shop-api.env
ExecStart=/usr/bin/java -jar /opt/shop-api/app.jar
Restart=on-failure
RestartSec=5
LimitNOFILE=65536

[Install]
WantedBy=multi-user.target
```

### Manage units
```
sudo systemctl daemon-reload && sudo systemctl enable --now shop-api
systemctl cat shop-api                        # the unit and its drop-ins
sudo systemctl edit shop-api                  # add an override drop-in
systemctl show shop-api -p MainPID,ActiveState,NRestarts
systemd-analyze blame                        # slow boot units
systemctl list-timers --all
```

### A timer instead of cron
```
# /etc/systemd/system/cleanup.timer  (runs cleanup.service)
[Timer]
OnCalendar=*-*-* 02:30:00
Persistent=true                              # catch up after downtime
[Install]
WantedBy=timers.target
# check a calendar expression
systemd-analyze calendar "Mon..Fri 09:00"
```

## Kernel and limits

### sysctl and limits
```
sysctl net.core.somaxconn
sudo sysctl -w vm.max_map_count=262144                     # until reboot
echo 'vm.max_map_count=262144' | sudo tee /etc/sysctl.d/99-app.conf && sudo sysctl --system
cat /etc/security/limits.d/*.conf                          # per-user ulimits
cat /proc/1234/limits                                      # a running process's limits
```

### Time and clocks
```
timedatectl                                  # time zone, NTP sync
sudo timedatectl set-timezone UTC
chronyc tracking                             # clock offset
date -u +%Y-%m-%dT%H:%M:%SZ
date -d @1735689600                          # epoch to date (macOS: date -r)
```
