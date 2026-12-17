---
lang: plaintext
run: cron
docs: crontab(5) | https://man7.org/linux/man-pages/man5/crontab.5.html
docs: Quartz cron | https://www.quartz-scheduler.org/documentation/quartz-2.3.0/tutorials/crontab.html
---
Run explains the schedule and lists its next run times in this device's time zone. Cron Helper builds and tests schedules, including Quartz and AWS EventBridge syntax.

## Syntax

### The five fields
```norun
┌───────────── minute (0-59)
│ ┌─────────── hour (0-23)
│ │ ┌───────── day of month (1-31)
│ │ │ ┌─────── month (1-12 or JAN-DEC)
│ │ │ │ ┌───── day of week (0-6, Sunday = 0 or 7, or SUN-SAT)
│ │ │ │ │
* * * * *  command to run
```

### Special characters
```norun
*      every value
,      list: 1,15,30
-      range: 9-17
/      step: */15 (every 15), 5-59/10
L W #  last, nearest weekday, nth weekday (Quartz and some cron versions)
?      no specific value (Quartz, AWS: day of month or day of week)
```

### Shortcuts
```norun
@reboot    once, at start-up
@yearly    0 0 1 1 *
@monthly   0 0 1 * *
@weekly    0 0 * * 0
@daily     0 0 * * *
@hourly    0 * * * *
```

## Common schedules

### Every minute
```
* * * * *
```

### Every 5 minutes
```
*/5 * * * *
```

### Every 15 minutes during working hours on weekdays
```
*/15 9-17 * * 1-5
```

### Every hour at minute 30
```
30 * * * *
```

### Every day at 02:30
```
30 2 * * *
```

### Twice a day at 08:00 and 20:00
```
0 8,20 * * *
```

### Every Monday at 09:00
```
0 9 * * 1
```

### Weekdays at 18:00
```
0 18 * * MON-FRI
```

### First day of every month at midnight
```
0 0 1 * *
```

### Every quarter (1 Jan, Apr, Jul, Oct) at 06:00
```
0 6 1 1,4,7,10 *
```

### Last day of every month at 23:00 (Quartz-style L)
```
0 23 L * *
```

### Second Tuesday of the month at 10:00 (Quartz-style #)
```
0 10 * * 2#2
```

### Every 10 seconds (seconds-first: Quartz, Spring, node-cron)
```
*/10 * * * * *
```

## Use

### crontab
```shell norun
crontab -e          # edit your jobs
crontab -l          # list
sudo crontab -u www-data -e
# Log output, and set PATH: cron runs with a minimal environment
PATH=/usr/local/bin:/usr/bin:/bin
*/5 * * * * /opt/app/sync.sh >> /var/log/sync.log 2>&1
```

### Kubernetes CronJob
```yaml norun
apiVersion: batch/v1
kind: CronJob
metadata: { name: nightly-report }
spec:
  schedule: "30 2 * * *"
  timeZone: "Europe/London"
  concurrencyPolicy: Forbid
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: OnFailure
          containers: [{ name: report, image: acme/report:1.0 }]
```

### GitHub Actions schedule
Times are in UTC; scheduled runs can start several minutes late.
```yaml norun
on:
  schedule:
    - cron: "17 3 * * 1-5"
```

### Gotchas
```norun
Day of month AND day of week both set: the job runs when EITHER matches.
Cron uses the server's time zone (often UTC): CRON_TZ= or TZ= sets it in some crons.
Around daylight-saving changes, jobs between 01:00 and 03:00 can run twice or not at all.
% is special in crontab commands: escape it as \%.
Avoid :00 for big fleets: pick an odd minute so jobs do not all start at once.
```

## More schedules

### Every 2 hours on the hour
```
0 */2 * * *
```

### Every 30 minutes between 08:00 and 18:59
```
*/30 8-18 * * *
```

### Weekends at 04:00 (maintenance window)
```
0 4 * * 6,0
```

### Every 6 hours, offset to minute 7
```
7 0,6,12,18 * * *
```

### The 1st and 15th of the month at 06:00
```
0 6 1,15 * *
```

### Last weekday of the month at 17:00 (Quartz LW)
```
0 0 17 LW * ?
```

### Every weekday at 09:00 (Spring @Scheduled, seconds first)
Spring uses six fields: second, minute, hour, day of month, month, day of week.
```
0 0 9 * * MON-FRI
```

### Every 5 minutes in AWS EventBridge
EventBridge has six fields (with year) and needs ? in day of month or day of week.
```
cron(0/5 * * * ? *)
```

### 08:00 UTC on weekdays in AWS EventBridge
```
cron(0 8 ? * MON-FRI *)
```

## Use in code and platforms

### Spring Boot @Scheduled
```java norun
@EnableScheduling
@SpringBootApplication
public class App {}

@Component
class Jobs {
  @Scheduled(cron = "0 */15 * * * *", zone = "UTC")       // every 15 minutes
  void refreshCache() { }

  @Scheduled(cron = "${jobs.report.cron:0 30 2 * * *}")   // from configuration
  void nightlyReport() { }

  @Scheduled(fixedDelayString = "PT30S", initialDelayString = "PT10S")
  void poll() { }
}
```
With several replicas every pod runs the job: use a lock (ShedLock) or a Kubernetes CronJob.

### systemd timer equivalents
```shell norun
OnCalendar=*-*-* 02:30:00            # 30 2 * * *
OnCalendar=Mon..Fri 09:00            # 0 9 * * 1-5
OnCalendar=*:0/15                    # */15 * * * *
OnCalendar=hourly
RandomizedDelaySec=300               # spread a fleet
systemd-analyze calendar --iterations=3 "Mon..Fri 09:00"
```

### AWS EventBridge Scheduler
```shell norun
aws scheduler create-schedule --name nightly-report \
  --schedule-expression "cron(30 2 * * ? *)" --schedule-expression-timezone "Europe/London" \
  --flexible-time-window Mode=OFF \
  --target '{"Arn":"arn:aws:lambda:us-east-1:111122223333:function:report","RoleArn":"arn:aws:iam::111122223333:role/scheduler"}'
aws scheduler list-schedules --query 'Schedules[].[Name,State]' -o table
```

### Make cron jobs reliable
```shell norun
# one copy at a time, a time limit, logs with timestamps
*/10 * * * * flock -n /tmp/sync.lock timeout 9m /opt/app/sync.sh 2>&1 | ts >> /var/log/sync.log
# mail on failure goes to MAILTO; send it somewhere useful or nowhere
MAILTO=""
CRON_TZ=UTC
# check that cron ran it
grep CRON /var/log/syslog | tail          # Debian, Ubuntu
journalctl -u cron --since today          # or -u crond on RHEL
```

### Kubernetes CronJob fields worth knowing
```yaml norun
spec:
  schedule: "*/30 * * * *"
  timeZone: "UTC"
  concurrencyPolicy: Forbid          # Allow, Forbid or Replace
  startingDeadlineSeconds: 300       # skip a run that could not start in 5 min
  successfulJobsHistoryLimit: 3
  failedJobsHistoryLimit: 5
  suspend: false
  jobTemplate:
    spec:
      backoffLimit: 2
      activeDeadlineSeconds: 1800    # kill a run after 30 min
```
