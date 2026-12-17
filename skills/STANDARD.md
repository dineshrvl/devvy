# The skill standard

Every skill in this catalogue, Devvy's own and the ones imported from other publishers, follows the
same shape, so people can find it, trust it and install it the same way. `node skills/skills.mjs
check` tests every rule marked **(checked)**; CI runs it on every pull request that touches
`skills/`.

## Shape

```text
skills/<name>/
  SKILL.md          the skill: front matter, then the instructions (required)
  LICENSE           its licence text (required for an imported skill; LICENSE.txt and LICENSE.md also count)
  references/       optional: longer documents the skill reads only when it needs them
  scripts/          optional: scripts the skill runs
  assets/           optional: templates, examples, images it uses
```

This is the open Agent Skills format (`SKILL.md` with YAML front matter), so a skill installs into
Claude Code or the Claude apps as it is. Assistants without skills are given the `SKILL.md` to read.

## Front matter

```yaml
---
name: fleet-report-review                     # (checked) lower case and dashes, ≤ 64, the folder's name
description: Review a fleet export with Devvy's CSV tools and explain anomalies. Use when someone
  shares a fleet CSV, asks why vehicle counts differ, or says "check this fleet export".
license: AGPL-3.0-only                        # Devvy's own; an imported skill keeps its own (MIT, Apache-2.0, …)
metadata:
  source: devvy                               # (checked) devvy, or the publisher: anthropic, mattpocock, …
  owner: Devvy                                # (checked) who looks after it here
  version: 1.0.0                              # (checked) x.y.z: raise it with every change
  tags: fleet, reports, csv                   # comma-separated: what it is about
  tools: csv-tools, json-tools                # (checked) Devvy tool ids it works with; leave out if none
  upstream: https://github.com/<owner>/<repo>/tree/<commit>/<path>   # (checked for imported skills)
---
```

- **description** (checked: present, ≤ 1024 characters). What it does *and when to use it*, with
  the words people actually say. The assistant decides whether to use a skill from this line alone.
- **tools** (checked: every id exists). The ids of the Devvy tools the skill is about: a screen,
  one of its tools, or another name search finds it by, all listed in
  [docs/tools/ids.json](../docs/tools/ids.json) (written by `npm run docs` in `studio/`). They put
  the skill under those tools in the index. A skill with no tools is a **standalone** skill.
- **tags**: a few plain words; they group skills in the index.
- **upstream** (checked for imported skills): the publisher's address with the full 40-character
  commit, so anyone can compare the copy here with the original.

## The instructions

Write for the assistant, in plain words, in this order (headings may vary):

1. **What it is for**, in a sentence or two.
2. **Steps**: what to do, in order, with exact commands, file names and tool names.
3. **Rules**: what never to do (credentials, the internet, files outside the task, pushing).
4. **Done means**: how the assistant knows it has finished, and what it tells the person.

Keep `SKILL.md` under 500 lines **(checked: warning)**; put long material in `references/` and say
when to read it.

## Rules for every skill

- **No credentials** in any file **(checked)**. A skill that needs one says where the person keeps it.
- **Only its own files**: no links to files outside the skill's folder **(checked)**.
- **Offline**: it does not send anything to the internet unless that is its plain purpose, and then
  says so in its description.
- **Imported skills** keep their licence file **(checked)** and their upstream address **(checked)**.
  Change them only by running `skills.mjs import` again, so the copy stays the publisher's. Only
  skills under a permissive licence (MIT, Apache-2.0, BSD, CC-BY) are imported.
- **Devvy's own skills** have `source: devvy` and are under the repository's licence (AGPL-3.0).
- **The index is generated** **(checked: `INDEX.md` and `index.json` match the skills)**: run
  `node skills/skills.mjs index` after any change to a skill's front matter.
