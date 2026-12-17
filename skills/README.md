# Skills

AI skills for people who use Devvy Studio: **Devvy's own** (how an assistant runs Devvy's tools,
writes API tests with Devvy, makes a Devvy tool) and **good public skills from other publishers**,
each with its licence, all in one standard shape and linked to the Devvy tools they help with.

**The catalogue: [INDEX.md](INDEX.md)**: by Devvy tool, standalone, by tag, and by source.

A skill is a folder with a `SKILL.md`: a short description that tells the assistant *when* to use
it, and instructions that tell it *how*. This is the open Agent Skills format. Claude loads a skill
by itself when a request matches its description; other assistants are given the file to read.

The guide for people is [docs/guide/skills.md](../docs/guide/skills.md).

## Use a skill

The command needs Node 18 or later and nothing else.

```sh
node skills/skills.mjs list                          # every skill (--tool <id>, --tag <t>, --source <s>)
node skills/skills.mjs install devvy-mcp             # into Claude Code, for every project (~/.claude/skills)
node skills/skills.mjs install --tool rest-api-tester   # every skill for a Devvy tool
node skills/skills.mjs install --all --to project ~/work/my-repo   # into one repository's .claude/skills
node skills/skills.mjs install devvy-mcp --to zip    # skills/dist/devvy-mcp.zip, to upload in the Claude apps
```

| Assistant | How |
|---|---|
| Claude Code | `install` (above); it is used from the next session. |
| Claude Desktop, claude.ai | `install … --to zip`, then upload the zip under **Customize > Skills > Add > Upload skill**. |
| Codex, Copilot, Cursor, others | Point the assistant at the skill: *"Read skills/devvy-mcp/SKILL.md and follow it."* |

`install` puts a small file, `.devvy-skill.json`, in each folder it makes. Installing again updates
that folder. A folder of the same name that it did not make (your own skill) is left alone unless
you pass `--force`.

The Devvy skills only guide the assistant; the Devvy tools they name run when Devvy is connected to
it ([AI assistants](../docs/guide/ai-assistants.md)).

## Add a skill

**One of Devvy's own:**

```sh
node skills/skills.mjs new fleet-report-review       # from skills/_template
#   write it: skills/STANDARD.md says what goes where
node skills/skills.mjs index                         # the catalogue, from the skills
node skills/skills.mjs check                         # the standard; CI runs this too
```

Then a pull request, like any change. Name the Devvy tools it is about in `metadata.tools` (the ids
in [docs/tools/ids.json](../docs/tools/ids.json)) so it appears under them; a skill with none is
listed as standalone.

**Another publisher's:** take it in with its licence and where it came from, never by copying by hand:

```sh
node skills/skills.mjs import https://github.com/anthropics/skills.git skills/<folder> --tags documents
```

`import` fetches one commit and runs nothing from the repository. The skill keeps the publisher's
text and licence; the catalogue adds its metadata (`source`, the upstream address at the exact
commit, the owner here). To update it, import it again. Before the pull request:

1. **Licence.** Only MIT, Apache-2.0, BSD or CC-BY, with a licence file that names the copyright
   holder. No licence file, or "published to read but not to copy": do not import it.
2. **Read every file.** Do not run its scripts to find out what they do. Leave out a skill that
   sends data somewhere, fetches instructions from the internet, installs other skills without
   asking, needs a paid key, or tells the assistant to skip permission checks.
3. **Name clash** with a skill here or a built-in command of the assistant: import it with
   `--name <publisher>-<name>`.
4. Add the publisher to `licenses/bundled.json` and run `npm run notices` in `studio/`, so
   `THIRD_PARTY_NOTICES.md` lists it.

## Imported skills

| Publisher | Skills | Licence |
|---|---|---|
| [anthropics/skills](https://github.com/anthropics/skills) | frontend-design, internal-comms, mcp-builder, skill-creator, theme-factory, webapp-testing | Apache-2.0 |
| [mattpocock/skills](https://github.com/mattpocock/skills) | codebase-design, domain-modeling, grill-me, grill-with-docs, grilling, handoff, mattpocock-code-review (upstream name: code-review), prototype, teach | MIT |
| [obra/superpowers](https://github.com/obra/superpowers) | systematic-debugging, test-driven-development, verification-before-completion, writing-plans | MIT |

Each folder holds the licence file and, in `SKILL.md`, the exact upstream commit. The files are the
publisher's, unchanged apart from the `metadata` block (and the `name` of a renamed skill).

**Not included: licence to be confirmed.**

| Skill | Publisher | Why not yet |
|---|---|---|
| docx, pdf, pptx, xlsx | anthropics/skills | Their licence terms need confirming before they can be copied here |
| canvas-design | anthropics/skills | It ships font files whose licences have not been checked one by one |
| web-artifacts-builder | anthropics/skills | Its set-up script needs an archive of third-party components whose licences have not been checked |
| vercel-react-best-practices, web-design-guidelines | vercel-labs/agent-skills | No licence file upstream |

## Why one folder, with tags

A skill often helps with several tools, and the tools it relates to change. So every skill has one
folder here (`skills/<name>/`), and its `metadata.tools` and `metadata.tags` place it in the index:
under each tool it names, under its tags, and as standalone when it names no tool. Nothing moves
when a skill's tools change, and every skill installs the same way.

## Files

| | |
|---|---|
| [INDEX.md](INDEX.md), `index.json` | The catalogue (generated by `skills.mjs index`) |
| [STANDARD.md](STANDARD.md) | What every skill must have |
| `_template/` | The starting point for a new skill |
| `skills.mjs` | check, index, list, new, install, import |
| `skills.test.mjs` | Tests for `skills.mjs` (`node --test skills/skills.test.mjs`) |
