# How we work: issues, fixes and releases

Two rules: anyone on the team fixes what they find, and nothing reaches users until the owner
approves it.

## Access

- Collaborators have the **Triage** role and work from their own fork. Triage can label, assign and
  close issues and review pull requests, but cannot push to this repository.
- Why a fork: the staging server runs this repository's workflows. A branch pushed here could
  carry a workflow that runs on it, so only the owner pushes here.

## Finding and fixing an issue

1. Open an issue (Bug report template): what you did, what you expected, what happened, and where
   (web, desktop app on Windows, macOS or Linux, or VS Code, Cursor or Antigravity, with the version).
   Assign it to yourself if you will fix it.
2. In your fork, branch from the latest `main`: `fix/<short-name>`.
3. Fix it, with a test that fails before the fix where the code can be tested.
4. Run the checks in the pull request template on your machine before pushing. On the pull
   request, the Checks workflow also runs the studio, extension and backend tests and type
   checks on GitHub's hosted machines, with no secrets.
5. Open a pull request to `main`, fill in the template, and link the issue (`Fixes #123`).
6. Keep one fix per pull request; small ones are reviewed the same day.

## Review and approval

- The owner reviews every pull request (`.github/CODEOWNERS`) and merges it. A change made after
  the approval needs a new approval.
- Workflows on pull requests from forks do not run until the owner approves them in the
  pull request; the deploy workflows never run on pull requests at all.

## What deploys, and when

| What | When | Who can start it |
|---|---|---|
| Staging (thedevvy.com, app.thedevvy.com, the backend) | Every push to `main`, so only after the owner merges | Owner |
| Desktop apps and engines (GitHub release) | Nightly when the app changed, or by hand | Owner |
| VS Code extension (Marketplace, Open VSX) | By hand, and with the nightly release | Owner |

Release notes are kept per line. The open-source VS Code extension's are `extension/WHATSNEW.md`
(also shown on its GitHub Pages site); the desktop app's and the website's are
`desktop/WHATSNEW.md` (the newest section goes into the release's `update.json`). A change that
reaches both gets a section in each, worded for that product.

Each user-visible release of the VS Code extension adds a section at the top of
`extension/WHATSNEW.md`: `## YYYY-MM-DD — Title`, 2 to 6 plain bullets, and an optional
"**Do this:**" line. Users who update see the title once, keyed by that date (versions are made at
publish time), so never reuse or change a released date. Fixes nobody would notice need no section.

Each deploy job checks that the owner started it (`github.triggering_actor`), so a collaborator
cannot start one even by hand.

## Settings the owner keeps

- Settings > Collaborators: collaborators have **Triage**.
- Settings > Rules > Rulesets: `main` requires a pull request with 1 approval from code owners,
  approval after the last push, and blocks force pushes and deletion; Repository admin may bypass
  (the owner's own direct pushes).
- Settings > Actions > General > "Approval for running fork pull request workflows from
  contributors": **Require approval for all external contributors**.
