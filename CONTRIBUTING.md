# Contributing to Devvy Studio

Contributions to the Community Edition are welcome.

## How we work

Issues, fixes, reviews and releases: `docs/contributing-process.md`. In short: open an issue,
fix it on a branch of your fork, open a pull request; the owner approves and merges, and only
then does anything deploy.

## Before your first pull request

Devvy Studio is offered under the AGPL v3 and under a commercial licence (see
`LICENSING.md`). That is only possible if the project can license every
contribution both ways, so each contributor must agree to the Contributor
Licence Agreement in `CLA.md`. Add the signing line from that file to your
pull request description. Pull requests without it cannot be merged.

## Ground rules

- Do not copy code from other projects unless its licence is MIT, BSD,
  Apache-2.0, ISC or similarly permissive, and say where it came from in the
  pull request. No GPL, LGPL or AGPL code and no code of unknown origin.
- New dependencies must pass the licence check:
  `node studio/scripts/notices.mjs` and
  `backend/venv/bin/python backend/scripts/notices.py`.
- New tools follow `studio/TOOL_GUIDE.md`.
- Run `npm test` and `npm run build` in `studio/` before opening a pull
  request.
