# Workflows

[Back to the guide](README.md)

A workflow chains steps together on a canvas: fetch something from an API, clean it with a tool,
run a bit of JavaScript or Python, ask an AI model, and save the result. Build it once and run it
whenever you need it.

Building and running workflows is free. So is running them automatically on a schedule; only AI steps need Enterprise.

The full reference, including every step type and the template language, is in the
[Workflows tool reference](../tools/workflows.md).

## Where things are

Open **Workflows** on the left rail. The pane lists your saved workflows, with **Filter
workflows** and **New workflow** (the **+**) at the top and **Templates** underneath. Clicking a
workflow, or a template, opens the Workflows screen.

On the Workflows screen:

- **The canvas** in the middle. Each box is a step. Arrows carry results from one step to the
  next.
- **The panel on the right** shows the settings of the step you selected.
- **The toolbar** at the top: the workflow's name, **Add a step**, **Add a note**, **Undo**,
  **Redo**, **Tidy up (auto layout)**, **Export as a file**, **Versions**, **Workflow settings**,
  **Schedule** and **Run**.
- **The tabs at the bottom**: **Run log**, **Outputs**, **Problems** and **History**.

## Build your first workflow

1. Click **+** in the Workflows pane for an empty workflow, or start from a template (below).
2. Add steps with **Add a step**, the **/** key, or a right-click on the canvas. Built-in steps
   (inputs, outputs, API request, JavaScript, Python, AI, filters, If / else, For each and more)
   come first; every workbench tool follows, by category.
3. Add a **Workflow input** step for each value you want to be asked for when it runs, and a
   **Workflow output** step for each result.
4. Join steps: drag from a dot on the right of one step to a dot on the left of another. Dot
   colours show the kind of data: text blue, JSON amber, table green, files purple, number pink,
   yes/no cyan.
5. Select a step to set it up on the right. Any field can take a fixed value or a template, for
   example `{{inputs.city}}`, `{{steps.fetch.output.body.items[0].id}}` or `{{env.API_KEY}}`. Type
   `{{` to see what you can use.
6. Press **Run** (or **Cmd+Enter**). If the workflow has inputs, a form asks for them. Each step
   shows its status and time on the canvas; **Stop** cancels.

To try a change without starting over, select a step and use **Run from this step** or **Run only
this step**. On a step's last-run view, **Pin output** keeps its result fixed for later runs, which
is handy while you work on the steps after a slow API call.

Your work is saved as you go. **Cmd+S** saves a version; **Versions** lists the last 30 so
you can go back.

## The example templates

Click any template under **Templates** to make your own copy, ready to run. Each one has a note on
the canvas explaining the idea.

What they need:

| Template | Needs |
|---|---|
| Fetch from one API: a weather forecast table | Internet |
| Combine several APIs: weather, country facts and exchange rates | Internet |
| API -> Python -> CSV file | Internet, and the desktop app or VS Code (Python runs on your computer) |
| API -> AI summary of Hacker News | Internet, and an AI key (or Ollama on your computer) |
| API -> JavaScript -> AI -> Python | Internet, the desktop app or VS Code, and an AI key (or Ollama) |
| SSH health check: alert when a disk is nearly full | The desktop app or VS Code, and SSH access to a server |

The other templates (clean a CSV, Markdown to PDF, resize images into a ZIP, check a JWT's expiry,
and more) run entirely on your device.

### Check a GitHub project before you depend on it

A complete example of calling an API, taking what you need from the answer and checking it on the way.

1. **Get the repository** calls `https://api.github.com/repos/<owner>/<name>` (no key needed).
2. **Expect a repository** checks the answer: status 200, a name and a last-push date. If any check
   fails, the run stops here with the check that failed.
3. **Keep the useful fields** (JavaScript) keeps stars, forks, open issues, language, licence,
   archived, the last push date, and works out the days since the last push.
4. **Good signs (report only)** checks a licence, at least 100 stars and fewer than 2,000 open
   issues. It is set to "Report it and carry on", so a failed check is shown in **Checks** but the
   run goes on.
5. **Inactive?** (If / else) sends the facts down one of two paths, and the run ends with a
   **Verdict**: "Looks healthy" or "Think twice: it looks inactive".

Change **Repository** when you run it, for example `facebook/react`, and **Inactive after (days)**.

### The Expect step

Put an **Expect** step anywhere between two steps to check the data at that point. Write one
condition per line, where `value` is what comes in, for example `value.status == 200` or
`value.body.items | length > 0`. Lines starting with `#` are notes. The value is passed on unchanged.
**When a check fails** either stops the run, or reports it and carries on; the **All passed** and
**Results** ports tell later steps what happened.

### Fetch from one API: a weather forecast table

The simplest API example. It uses Open-Meteo, a free weather API that needs no key.

1. **Latitude** and **Longitude** (inputs) default to Berlin: `52.52` and `13.41`.
2. **Get forecast** (API request) calls `https://api.open-meteo.com/v1/forecast` for the daily
   maximum and minimum temperature and rain. It retries up to 3 times if the network hiccups, and
   checks that the status is 200.
3. **One row per day** turns the API's separate lists (dates, maximums, minimums) into one record
   per day.
4. **Make table** and **Forecast** (output) show a table with the columns `date`, `max_c`,
   `min_c` and `rain_mm`, one row per day.

Press **Run**, enter your own city's coordinates, and you get its forecast.

### Combine several APIs

Three free APIs called at the same time: Open-Meteo for the weather now, REST Countries for facts
about a country, and open.er-api.com for exchange rates against the US dollar. They do not depend
on each other, so they run in parallel.

Run it with the defaults (**Country** `Japan`, Tokyo's coordinates) and the **Summary** output is
one record with the country, capital, region, population, currency, how many of that currency one
US dollar buys, when the rates were updated, and the current temperature and wind speed.

The **Combine** step is a good one to study: it reads all three responses with templates such as
`{{steps.facts.body[0].capital | first}}`.

### API -> Python -> CSV file

1. **Get posts** fetches 100 sample posts from JSONPlaceholder.
2. **Stats per user** is a Python step. It counts each user's posts and works out the average and
   longest post length, using Python's `csv` and `statistics` modules. In a Python step, `input`
   is the value arriving on the step, and whatever you assign to `output` is passed on.
3. **stats.csv** downloads the result as a file, and **Read CSV** shows it as a **Table**: ten rows
   (one per user) with the columns `user`, `posts`, `avg_length` and `longest`. The script also
   prints a one-line summary, `10 users, 100 posts`, which you can read in the step's printed
   output.

The Python step uses `python3` (or `python`) on your computer, so packages you installed with pip,
such as pandas, work too. You can point it at a different Python or a virtual environment with
**Python to use**. If there is no Python on your computer, the engine's built-in Python runs the
code, with the standard library only.

### API -> AI summary of Hacker News

AI steps are an Enterprise feature (an older Pro licence keeps them too). Without one the templates that use one still open, so you
can see how they work, but the AI step will not run.

1. **Top stories** fetches the list of top Hacker News story ids.
2. **For each story** takes the first 10 (change **How many stories** when you run it) and fetches
   each one, 8 at a time, keeping its title, score, comment count and link. A story that fails is
   skipped rather than stopping the run.
3. **Summarise** (AI) asks the model for the five main themes in short bullet points, and the one
   story most worth reading.
4. Outputs: **Summary** (the AI's text) and **Stories** (the list it was given).

Before you run it, give it an AI key (see [Keys and passwords: secrets](#keys-and-passwords-secrets)
below): a secret variable named `ANTHROPIC_API_KEY`, and **Use secret variables** turned on in
this workflow's settings. Or select the **Summarise** step and set **Provider** to **Ollama (on
this computer)** to use a local model with no key. The AI step can also use OpenAI or any
OpenAI-compatible server (OpenRouter, Groq, LM Studio and others).

### API -> JavaScript -> AI -> Python

A longer chain that shows code and AI working together.

1. **Post number** (input, default `1`).
2. **Get comments** fetches that post's comments from JSONPlaceholder (5 comments for post 1).
3. **Tidy (JavaScript)** keeps only what the AI needs: each comment's id, sender and text on one
   line. JavaScript steps run in a sandbox with no network and a 5 second time limit.
4. **Label (AI)** asks the model to label each comment with a sentiment (positive, neutral or
   negative) and a short topic, and to reply as JSON. **Reply as JSON** is on, so the next step
   gets data rather than text.
5. **Report (Python)** joins the labels back onto the comments and counts them. It also receives
   the tidied comments as a named input, `inputs["comments"]`.
6. **Report** (output) shows `total` (5), a count per sentiment, and one row per comment with its
   id, sender, sentiment and topic.

Exactly what the AI says will vary from run to run; the shape of the report stays the same. It
needs the same AI key setup as the Hacker News template.

### SSH health check: alert when a disk is nearly full

1. **Server** (required), **User**, and **Alert above (%)** (default `90`).
2. **uptime and df** connects over SSH and runs `uptime && df -hP`.
3. **Parse** (JavaScript) reads the disks and finds the fullest one, ignoring temporary
   filesystems.
4. **Disk too full?** (If / else) checks whether the fullest disk is above your limit.
5. One of two outputs is filled in:
   - **Alert**, for example
     `ALERT: / on web-1 is 93% full (2.1G free). …load average…`
   - **Status**, for example
     `OK: every disk on web-1 is below 90% (fullest: / at 41%).`

Sign-in uses your ssh-agent and the keys in `~/.ssh`, exactly as the `ssh` command would. To use a
password or a key stored in a secret variable instead, select the SSH step and change
**Sign in with**. The first time you connect to a server its key is remembered; if it changes
later, the step stops, because that can mean someone is listening in.

## Keys and passwords: secrets

Never type an API key or password straight into a step. Store it as a secret variable and refer
to it:

1. Open **Variables** on the left rail and add a variable, for example `ANTHROPIC_API_KEY`, with
   your key as the value.
2. Click the key icon (**Mark as secret**). The value is hidden.
3. In the step, write `{{env.ANTHROPIC_API_KEY}}`. (The AI step reads `ANTHROPIC_API_KEY` or
   `OPENAI_API_KEY` by itself if you leave its **API key** field empty.)
4. Open **Workflow settings** (the sliders icon in the toolbar) and turn on **Use secret
   variables**. Workflows cannot read secret variables until you do this, one workflow at a time.

When you **Export** a workflow to share it, secret values are never included: password, token and
key fields are blanked unless they are a `{{env.NAME}}` reference. When you **Import** a workflow
from someone else, it cannot run until you have read it and chosen **I have reviewed it**, and its
secret-variable permission starts off. Only run workflows you trust.

## Running locally, and on a schedule

**By hand (free, everywhere).** Press **Run**. Workflows run on your device. Steps that need the
engine (Python, shell commands, SSH, and tools that use the engine) need the desktop app or VS
Code; in the web app they stop with a clear message. API request steps go through the engine when
it is running, which avoids browser restrictions; in the web app without an engine, only APIs that
allow requests from web pages will answer.

**On a schedule.** Click **Schedule** in the toolbar. You can:

- choose where it runs: **This computer** or a **Remote runner** (a small server you run with
  Docker, so workflows run while your computer is off);
- choose when: every so many **Minutes** or **Hours**, **Daily**, **Weekly**, a **Cron**
  expression, or a **Webhook** (a private web address that starts the workflow when called);
- set the inputs, the time zone, and what to do about runs missed while the computer was off;
- see the history and log of each run.

Schedules, **Run now** and webhooks are free. If Devvy says the engine is older and refused, update
the desktop app or the extension.

Things to know about schedules on this computer:

- They run while the desktop app is open. In the Schedule panel, turn on **Keep running in the
  background for scheduled workflows**: closing the window then keeps Devvy in the system tray
  (the menu bar on a Mac) while a schedule is on. Quit from the tray icon.
- They need Node.js 20 or newer installed ([nodejs.org](https://nodejs.org)). Running by hand does
  not.
- A schedule keeps a copy of the workflow. After you change the workflow, save the schedule again.
- Secret variables are never sent with a schedule. Set them where the schedule runs as environment
  variables named `DEVVY_SECRET_<NAME>` (for example `DEVVY_SECRET_ANTHROPIC_API_KEY`).
- If the computer was asleep, a missed run is caught up once if it is within the grace period
  (60 minutes by default); otherwise it is recorded as missed.

**No runner? Export it.** The Schedule panel can also export the workflow for **GitHub Actions**,
or give you a ready **crontab line** for a Linux server with Node.js. These run the same workflow
file with Devvy's small workflow runner. Steps that need the engine (Python, shell, SSH, AI) need a
remote runner instead.

Details for administrators: [Scheduled and deployed workflows](../workflows-scheduling.md).

## Coming soon

These are on the way, and not in the app yet:

- **Batch over whole folders and watch folders**: run a tool or workflow on every file in a
  folder, or on each new file that appears.
- **Start at login** for the desktop app, so schedules run without opening it first.
- **Node.js bundled with the engine**, so schedules work without installing it.

## Limits worth knowing

- Workflows, their last 30 versions and the last 25 runs of each are stored on this device.
- Run history keeps shortened values and only the names of files, so to repeat a run with a file
  input, choose the file again.
- **Delete** removes a workflow and its history for good. Export it first if you might want it
  back.
