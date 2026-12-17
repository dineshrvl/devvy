---
lang: plaintext
docs: JQL reference (Jira Cloud) | https://support.atlassian.com/jira-software-cloud/docs/use-advanced-search-with-jira-query-language-jql/
docs: JQL functions | https://support.atlassian.com/jira-software-cloud/docs/jql-functions/
docs: Confluence CQL | https://developer.atlassian.com/cloud/confluence/advanced-searching-using-cql/
docs: Jira automation smart values | https://support.atlassian.com/cloud-automation/docs/what-are-smart-values/
---
JQL finds Jira issues (Filters > Advanced issue search, boards, dashboards, the REST API and automation). CQL does the same for Confluence pages. Smart values are the {{...}} placeholders in Jira automation rules. Field names with spaces need quotes, and text values with spaces need quotes too.

## JQL basics

### Shape of a query
field operator value, joined with AND / OR, grouped with parentheses, then an optional ORDER BY.
```
project = Shop AND status = "In Progress" ORDER BY priority DESC, updated DESC
project in (Shop, PORTAL) AND issuetype = Bug
(priority = Highest OR labels = hotfix) AND resolution = Unresolved
```

### Operators
```
=  !=  >  >=  <  <=
IN (a, b)          NOT IN (a, b)
~  !~              contains text (word search, not exact)
IS EMPTY           IS NOT EMPTY      (same as IS null / IS NOT null)
WAS  WAS IN  WAS NOT  CHANGED        history operators (see below)
```

### Me, my team and assignment
```
assignee = currentUser()
reporter = currentUser() AND resolution = Unresolved
assignee IS EMPTY AND project = Shop                  unassigned
assignee in membersOf("shop-developers")
watcher = currentUser()
assignee was currentUser() AND assignee != currentUser()   things you handed over
```

### Status and resolution
statusCategory has three values (To Do, In Progress, Done) and works across workflows with different status names.
```
resolution = Unresolved                         open work (better than status != Done)
statusCategory != Done
statusCategory = "In Progress"
status in ("Code Review", "QA")
status changed to Done during (startOfWeek(), now())
```

### Types, priority, labels and components
```
issuetype = Bug AND priority in (Highest, High)
issuetype in standardIssueTypes()        no sub-tasks
issuetype in subTaskIssueTypes()
labels = aviation AND labels != wontfix
labels IS EMPTY
component = "Grid Config"
fixVersion = "26.11"
fixVersion in unreleasedVersions()
affectedVersion = earliestUnreleasedVersion(Shop)
```

## Dates

### Absolute and relative dates
Relative offsets use w, d, h and m (weeks, days, hours, minutes), for example -4w 2d. For months and years use the date functions below.
```
created >= "2026-01-01"
created >= "2026-01-01" AND created < "2026-02-01"
updated >= -7d                           last 7 days
updated <= -30d                          not touched in 30 days (stale)
duedate < now() AND resolution = Unresolved   overdue
resolved >= -2w
created > "2026-03-14 09:00"
```

### Date functions
Pass an offset to shift: startOfWeek(-1) is the start of last week; startOfMonth(-1M) also works.
```
created >= startOfDay()                  today
created >= startOfWeek() AND created <= endOfWeek()
resolved >= startOfMonth(-1) AND resolved < startOfMonth()   last month
updated >= startOfYear()
duedate <= endOfWeek()
created >= startOfDay(-1d) AND created < startOfDay()        yesterday
```

## Text, history and links

### Text search
~ matches words and stems, not substrings. Use quotes for a phrase and * at the end of a word for a prefix.
```
text ~ "timeout"                          summary, description, comments
summary ~ "login failed"
summary ~ "\"exact phrase\""
description ~ "kafka*"
comment ~ "rollback"
summary !~ "test"
```

### History (WAS and CHANGED)
Works on status, assignee, priority, reporter, resolution and fix version.
```
status WAS "In Progress"
status WAS "Done" BEFORE "2026-03-01"
status CHANGED FROM "QA" TO "In Progress"            bounced back from QA
status CHANGED TO Done BY currentUser() DURING (startOfMonth(), now())
assignee CHANGED AFTER -1w
priority CHANGED TO Highest AFTER startOfWeek()
```

### Epics, parents and links
Jira Cloud now uses parent for epics in every project type (Epic Link is retired).
```
parent = Shop-120                          children of an epic or sub-tasks of a story
parent in (Shop-120, Shop-121)
issue in linkedIssues(Shop-500)            anything linked to Shop-500
issue in linkedIssues(Shop-500, "is blocked by")
issueLinkType = "is blocked by"
issue in portfolioChildIssuesOf(Shop-1)    whole tree (Advanced Roadmaps / Premium)
```

### Sprints and boards
```
sprint in openSprints() AND assignee = currentUser()
sprint in closedSprints() AND resolution = Unresolved   carried over
sprint = "Shop Sprint 42"
sprint IS EMPTY AND project = Shop AND resolution = Unresolved   backlog
issue in updatedBy(currentUser(), -7d)    what you touched this week
```

## Handy saved filters

### Daily filters
Save each as a filter (Save as) and use it in a dashboard gadget or a board quick filter.
```
My open work:
assignee = currentUser() AND resolution = Unresolved ORDER BY priority DESC, duedate ASC

Bugs reported this week:
issuetype = Bug AND created >= startOfWeek() ORDER BY priority DESC

Stale in progress:
statusCategory = "In Progress" AND updated <= -5d ORDER BY updated ASC

Release blockers:
fixVersion = "26.11" AND priority in (Highest, High) AND resolution = Unresolved

Waiting for me to review:
status = "Code Review" AND Reviewer = currentUser()
```

### Custom fields
Use the field's name in quotes, or cf[12345] with its id (stable when names change). The REST API returns customfield_12345. When two fields share a name, add the type in brackets.
```
"Story Points" >= 5
"Story Points" IS EMPTY AND issuetype = Story
cf[10016] > 3
"Customer" ~ "Acme"
"Environment[Dropdown]" = Production
```

### Jira REST API search
Jira Cloud's current search endpoint is /rest/api/3/search/jql (the older /search is being removed). Authenticate with an email and API token.
```
curl -s -u you@example.com:$JIRA_TOKEN -G \
  "https://your-site.atlassian.net/rest/api/3/search/jql" \
  --data-urlencode 'jql=project = Shop AND resolution = Unresolved' \
  --data-urlencode 'fields=summary,status,assignee' \
  --data-urlencode 'maxResults=100'
```

## Confluence CQL

### Basic searches
CQL is used in Confluence advanced search, the search macro, and the REST API (/wiki/rest/api/search?cql=...).
```
type = page AND space = ENG AND title ~ "runbook"
text ~ "kafka consumer lag" AND type = page
space in (ENG, OPS) AND label = "postmortem"
creator = currentUser() ORDER BY lastmodified DESC
contributor = currentUser() AND lastmodified >= now("-30d")
type = blogpost AND created >= "2026-01-01"
```

### More CQL
```
ancestor = 123456789               everything under a page (by page id)
parent = 123456789                 direct children only
title = "Release 26.11"            exact title
label in ("how-to", "runbook") AND space = OPS
type = attachment AND title ~ "invoice"
mention = currentUser()
favourite = currentUser()
```

## Jira automation smart values

### The issue and its fields
```
{{issue.key}}  {{issue.summary}}  {{issue.url}}
{{issue.status.name}}  {{issue.priority.name}}  {{issue.issueType.name}}
{{issue.assignee.displayName}}  {{issue.reporter.emailAddress}}
{{issue.fixVersions.name}}         list, joined with commas
{{issue.labels}}
{{issue.Story Points}}             custom field by name (or {{issue.customfield_10016}})
{{issue.parent.key}}  {{issue.parent.summary}}
{{issue.description.abbreviate(200)}}
```

### Who and what triggered the rule
```
{{initiator.displayName}}          the user who caused the event
{{triggerIssue.key}}               the issue that started the rule (after a branch)
{{comment.body}}                   new comment (comment trigger)
{{fieldChange.field}} {{fieldChange.fromString}} {{fieldChange.toString}}
{{changelog.status.fromString}}    previous status
{{sprint.name}}  {{version.name}}  for sprint and version triggers
```

### Dates
```
{{now}}                                     current date-time
{{now.plusBusinessDays(3)}}
{{now.plusDays(7).format("yyyy-MM-dd")}}
{{issue.created.diff(now).days}}            age in days
{{issue.duedate.isBefore(now)}}
{{now.startOfMonth}}  {{now.withDayOfMonth(1)}}
{{issue.updated.jiraDate}}  {{now.shortDate}}
```

### Text and lists
```
{{issue.summary.toUpperCase()}}
{{issue.summary.replace("WIP", "")}}
{{issue.summary.substringBefore(":")}}
{{issue.description.match(".*(Shop-\d+).*")}}
{{issue.labels.join(", ")}}
{{issue.subtasks.size}}
{{#issue.subtasks}}{{key}} {{status.name}}
{{/}}                                        loop over a list
{{#if(issue.assignee)}}Assigned{{/}}
{{issue.assignee.displayName|Unassigned}}    default when empty
```

### Lookup issues and web requests
The Lookup issues action runs a JQL query; the Send web request action can read the response.
```
{{lookupIssues.size}}
{{#lookupIssues}}- {{key}}: {{summary}}
{{/}}
{{lookupIssues.Story Points.sum}}
{{webResponse.status}}  {{webResponse.body.id}}
{{issues.size}}                   in a scheduled rule with a JQL
```
