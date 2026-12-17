# Skills for AI assistants

[Back to the guide](README.md)

A **skill** is a short set of instructions an AI assistant reads when a job calls for it: what to
do, in what order, and what never to do. Each one is a folder with a `SKILL.md` file, in the open
Agent Skills format that Claude Code and the Claude apps load by themselves. Other assistants
(Codex, Copilot, Cursor) can be told to read the file.

Devvy keeps a catalogue of skills in the [`skills/`](../../skills/README.md) folder of its
repository:

- **Devvy's own**, which teach an assistant to work with Devvy:
  - `devvy-mcp`: find and run Devvy's tools over MCP, and connect an assistant to Devvy.
  - `devvy-api-testing`: write and run API tests with [collections in git](git-collections.md) and
    the [`devvy` command](cli.md).
  - `devvy-make-a-tool`: make a [custom tool](custom-tools.md), in the Tool Builder or
    [from a repository](onboard-a-tool.md).
- **Skills from other publishers** that are useful with any project: design, planning, debugging,
  test-driven development, code review, building MCP servers and more. Each keeps its own licence
  (MIT or Apache-2.0) and records exactly where it came from.

The whole list, by Devvy tool, by tag and by publisher, is in
[skills/INDEX.md](../../skills/INDEX.md).

A skill only guides the assistant. The Devvy skills name Devvy's tools, which run when Devvy is
connected to the assistant: see [AI assistants](ai-assistants.md).

## Install a skill

Skills are installed with a small command in the repository. It needs
[Node.js](https://nodejs.org) 18 or later and nothing else.

```sh
git clone --depth 1 https://github.com/dineshrvl/devvy
cd devvy
node skills/skills.mjs list
```

`list` shows every skill. Narrow it with `--source devvy`, `--tag testing` or
`--tool rest-api-tester` (a Devvy tool id).

### Into Claude Code, for every project

```sh
node skills/skills.mjs install devvy-mcp
node skills/skills.mjs install devvy-api-testing systematic-debugging
node skills/skills.mjs install --source devvy      # all three of Devvy's own
node skills/skills.mjs install --all               # everything in the catalogue
```

The skills are copied to `~/.claude/skills/<name>/`. Claude Code finds them in its next session and
uses one when a request matches its description; you can also call one by name, for example
`/devvy-api-testing`.

### Into one project

```sh
node skills/skills.mjs install devvy-api-testing --to project ~/work/my-repo
```

This copies the skill to `<project>/.claude/skills/`, so it applies in that project only. Commit
the folder and everyone who works on the project with Claude Code gets the skill.

### Into Claude chat (the Claude apps and claude.ai)

```sh
node skills/skills.mjs install devvy-mcp --to zip
```

This writes `skills/dist/devvy-mcp.zip` (add `--out <folder>` to put it somewhere else). In the
Claude app or on claude.ai, open **Customize > Skills > Add > Upload skill** and choose the zip.
Skills there need code execution turned on, in **Settings > Capabilities**.

### Another assistant

Point it at the file: *"Read skills/devvy-mcp/SKILL.md and follow it."*

### Updating and removing

- **Update:** pull the repository and run the same `install` command again. Each skill has a
  version in its `SKILL.md`.
- **Your own skills are safe.** `install` marks the folders it makes with a small file,
  `.devvy-skill.json`. If a folder of the same name is already there and was not made by this
  command, it is left alone and the command says so. Add `--force` to replace it.
- **Remove:** delete the skill's folder from `~/.claude/skills/` or the project's `.claude/skills/`.

## Add a skill

Skills are added by pull request, like any change to Devvy.

```sh
node skills/skills.mjs new my-skill      # starts skills/my-skill/SKILL.md from the template
# write it: skills/STANDARD.md says what goes where
node skills/skills.mjs index             # rebuilds skills/INDEX.md and skills/index.json
node skills/skills.mjs check             # every skill against the standard
```

`check` also runs on every pull request. It makes sure each skill has a name, a description that
says when to use it, an owner and a version, that the Devvy tool ids it names exist, that no file
holds anything that looks like a credential, and that the index is up to date.

To bring in a skill another publisher wrote, use `import`, which fetches one commit of their
repository, keeps their licence file and records the exact commit:

```sh
node skills/skills.mjs import https://github.com/<owner>/<repo> <folder in it> --tags planning
```

Only skills with a clear permissive licence (MIT, Apache-2.0, BSD, CC-BY) are accepted, and every
file is read before it goes in. The steps are in [skills/README.md](../../skills/README.md), which
also lists the skills that were left out and why.

## Coming later

Two things are planned and **not in the app yet**:

- **A Skills screen in the app**, to browse the catalogue, read a skill and install, update or
  remove it with one click.
- **Skills through the marketplace**, so a skill can arrive and update the way tools do, without
  cloning the repository.

Until then, the command above is the way to install a skill. Devvy's Claude Code plugin also brings
its own small set of skills for the Devvy tools ([AI assistants](ai-assistants.md#claude-code-plugin)).
