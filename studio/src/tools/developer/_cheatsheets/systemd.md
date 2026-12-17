---
lang: shell
docs: systemctl manual | https://www.freedesktop.org/software/systemd/man/latest/systemctl.html
docs: journalctl manual | https://www.freedesktop.org/software/systemd/man/latest/journalctl.html
docs: Unit file options (systemd.unit) | https://www.freedesktop.org/software/systemd/man/latest/systemd.unit.html
docs: Timers (systemd.timer) | https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html
---
systemd starts and supervises services on almost every Linux distribution (Ubuntu, Debian, RHEL, Rocky, Amazon Linux, SUSE). systemctl controls units, journalctl reads their logs. Commands that change the system need sudo. Unit files are INI style (comments only on their own line, never after a value): your own go in /etc/systemd/system, packaged ones live in /usr/lib/systemd/system (or /lib/systemd/system).

## systemctl: services

### Status and logs at a glance
```
systemctl status nginx                     # state, main PID, memory, last log lines
systemctl is-active nginx                  # active / inactive / failed (exit code for scripts)
systemctl is-enabled nginx                 # starts at boot?
systemctl is-failed nginx
systemctl show nginx -p MainPID,ActiveState,NRestarts,ExecMainStartTimestamp
```

### Start, stop, restart, reload
```
sudo systemctl start nginx
sudo systemctl stop nginx
sudo systemctl restart nginx               # stop then start (drops connections)
sudo systemctl reload nginx                # re-read config, if the service supports it
sudo systemctl reload-or-restart nginx
sudo systemctl kill -s SIGUSR1 nginx       # send a signal to the service's processes
```

### Start at boot
```
sudo systemctl enable nginx                # start at boot
sudo systemctl enable --now nginx          # enable and start
sudo systemctl disable --now nginx         # stop and do not start at boot
sudo systemctl mask nginx                  # forbid starting at all (even by hand or as a dependency)
sudo systemctl unmask nginx
```

### List units
```
systemctl list-units --type=service                  # loaded and active
systemctl list-units --type=service --state=running
systemctl list-units --failed                        # what is broken
systemctl list-unit-files --type=service --state=enabled
systemctl list-dependencies myapp
systemctl list-timers --all
```

### After changing unit files
```
sudo systemctl daemon-reload               # re-read every unit file (needed after edits)
sudo systemctl restart myapp
sudo systemctl reset-failed myapp          # clear the failed state and restart counter
systemctl cat myapp                        # the unit file plus every drop-in, as loaded
```

## journalctl: logs

### Follow and filter by unit
```
journalctl -u myapp                        # all logs of a unit
journalctl -u myapp -f                     # follow (like tail -f)
journalctl -u myapp -n 200 --no-pager      # last 200 lines
journalctl -u myapp -u nginx --since "10 min ago"
journalctl -u myapp -b                     # since this boot
journalctl -u myapp -b -1                  # previous boot (needs persistent journal)
```

### Time ranges and priority
```
journalctl --since "2026-03-14 09:00" --until "2026-03-14 10:00"
journalctl --since yesterday --until today
journalctl -p err -b                       # error and worse since boot (emerg..err)
journalctl -p warning..err
journalctl -k                              # kernel messages (like dmesg)
journalctl _PID=4242
journalctl _SYSTEMD_UNIT=sshd.service + _SYSTEMD_UNIT=nginx.service   # OR
```

### Output formats
```
journalctl -u myapp -o short-iso           # ISO timestamps
journalctl -u myapp -o cat                 # message only
journalctl -u myapp -o json-pretty -n 1    # every field of an entry
journalctl -u myapp -o json | jq -r '.MESSAGE'
journalctl -u myapp -g "timeout|refused"   # grep the message (regex)
journalctl -u myapp -x                     # with explanations, where available
```

### Disk usage and cleanup
Vacuum permanently deletes old journal files.
```
journalctl --disk-usage
sudo journalctl --vacuum-size=500M         # keep at most 500 MB
sudo journalctl --vacuum-time=14d          # delete entries older than 14 days
sudo journalctl --rotate
# limits for good: /etc/systemd/journald.conf.d/size.conf
# [Journal]
# SystemMaxUse=1G
# Storage=persistent
```

## Unit files

### A service for your own app
Save as /etc/systemd/system/myapp.service, then daemon-reload and enable --now.
```ini
[Unit]
Description=My Spring Boot API
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=myapp
Group=myapp
WorkingDirectory=/opt/myapp
EnvironmentFile=-/etc/myapp/env
Environment=JAVA_OPTS=-Xmx1g
ExecStart=/usr/bin/java $JAVA_OPTS -jar /opt/myapp/app.jar
SuccessExitStatus=143
Restart=on-failure
RestartSec=5
TimeoutStopSec=30

[Install]
WantedBy=multi-user.target
```

### Service types
```ini
# default: the process in ExecStart is the service
Type=simple
# like simple, but start fails if the binary cannot be run
Type=exec
# classic daemon that forks; set PIDFile=
Type=forking
# runs to completion (scripts); add RemainAfterExit=yes to stay "active"
Type=oneshot
# the app tells systemd it is ready (sd_notify)
Type=notify
```

### Restart policy and limits
```ini
[Unit]
StartLimitIntervalSec=300
# give up after 5 starts in 5 minutes
StartLimitBurst=5

[Service]
# on-failure, on-abnormal, always, no
Restart=always
RestartSec=10
# open files (ulimit -n)
LimitNOFILE=65536
# cgroup memory limit (killed above it)
MemoryMax=2G
# at most 1.5 CPUs
CPUQuota=150%
```

### Change a packaged unit with a drop-in
Never edit files in /usr/lib/systemd/system: updates overwrite them. A drop-in adds or overrides settings.
```
sudo systemctl edit nginx                  # opens /etc/systemd/system/nginx.service.d/override.conf
sudo systemctl edit --full nginx           # copy the whole unit to /etc and edit it
sudo systemctl revert nginx                # remove your drop-ins and copies
# To replace a list setting such as ExecStart, empty it first:
# [Service]
# ExecStart=
# ExecStart=/usr/sbin/nginx -g 'daemon off;'
```

### Hardening options
Check the effect with systemd-analyze security myapp.
```ini
[Service]
NoNewPrivileges=yes
# /usr, /etc read-only
ProtectSystem=strict
ReadWritePaths=/var/lib/myapp /var/log/myapp
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
# bind ports below 1024 without root
AmbientCapabilities=CAP_NET_BIND_SERVICE
# throwaway user, no useradd needed
DynamicUser=yes
```

## Timers (cron replacement)

### A timer and its service
Two files with the same name: backup.service does the work, backup.timer says when. Enable the timer, not the service.
```ini
# /etc/systemd/system/backup.service
[Unit]
Description=Nightly backup

[Service]
Type=oneshot
ExecStart=/opt/scripts/backup.sh

# /etc/systemd/system/backup.timer
[Unit]
Description=Run backup nightly

[Timer]
OnCalendar=*-*-* 02:30:00
# run at boot if the machine was off at 02:30
Persistent=true
RandomizedDelaySec=10m

[Install]
WantedBy=timers.target
```

### Enable and check a timer
```
sudo systemctl daemon-reload
sudo systemctl enable --now backup.timer
systemctl list-timers backup.timer         # next and last run
sudo systemctl start backup.service        # run it now, by hand
journalctl -u backup.service -n 50
```

### OnCalendar expressions
Check any expression with systemd-analyze calendar.
```
# *-*-* *:00:00
OnCalendar=hourly
# *-*-* 00:00:00
OnCalendar=daily
OnCalendar=Mon..Fri 09:00
# every 15 minutes
OnCalendar=*-*-* *:0/15
# first of each month
OnCalendar=*-*-01 03:00
# with a time zone
OnCalendar=Sat *-*-* 23:00 Europe/London
# 5 minutes after boot (monotonic)
OnBootSec=5min
# 1 hour after it last ran
OnUnitActiveSec=1h
systemd-analyze calendar "Mon..Fri 09:00" --iterations=3
```

## Debugging and boot

### Why did it fail?
```
systemctl status myapp -l --no-pager
journalctl -u myapp -b -e                  # jump to the end
systemctl show myapp -p Result,ExecMainStatus,ExecMainCode
systemd-analyze verify /etc/systemd/system/myapp.service   # lint a unit file
sudo -u myapp /usr/bin/java -jar /opt/myapp/app.jar        # run it as the service user
```

### Boot time and targets
```
systemd-analyze                            # total boot time
systemd-analyze blame | head               # slowest units
systemd-analyze critical-chain
systemctl get-default                      # graphical.target or multi-user.target
sudo systemctl set-default multi-user.target   # boot without a desktop
sudo systemctl isolate rescue.target       # single-user mode now (stops most services)
```

### Power and host
```
sudo systemctl reboot
sudo systemctl poweroff
hostnamectl                                # hostname, OS, kernel
sudo hostnamectl set-hostname edge-01
timedatectl                                # clock, time zone, NTP sync
sudo timedatectl set-timezone UTC
localectl
loginctl list-sessions
```

### User services (no sudo)
Units in ~/.config/systemd/user run as you. Enable lingering so they keep running after logout.
```
systemctl --user daemon-reload
systemctl --user enable --now syncer.service
journalctl --user -u syncer -f
sudo loginctl enable-linger $USER
```
