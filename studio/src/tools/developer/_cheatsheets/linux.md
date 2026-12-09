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
