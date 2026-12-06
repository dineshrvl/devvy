# Licensing

Devvy Studio is offered in two editions under two different licences.

| | Community Edition | Commercial Edition |
|---|---|---|
| Licence | GNU AGPL v3 (`LICENSE`) | Devvy Commercial Licence (`LICENSE-COMMERCIAL.md`) |
| Source | Public | Community source plus commercial modules |
| Cost | Free | Paid |
| You may modify it | Yes | Yes, for internal use |
| You must publish your changes | Yes, if you distribute it or let others use it over a network | No |
| Support and warranty | None | As agreed in the order |

## Plans: Free, Pro, Enterprise

How the editions are sold is set out in `docs/plans.md`. In short: everything a
person needs is free (Community Edition, AGPL). **Pro** ($5 a month or a
one-time fee) adds heavy tools, automation and AI that run on the user's own
machine. **Enterprise** adds the company platform: workspaces, the org tool
library with governance, the MCP server, SSO and audit. Pro and Enterprise
code lives in `ee/` folders under the Devvy Commercial Licence; which plan
unlocks what is listed in `backend/licensing/policy.json`.

## Which licence applies to which files

- Everything in this repository is licensed under the **AGPL v3**, except:
- Files in any directory named `ee/` (for example `studio/src/ee/`,
  `backend/ee/`), which are **not** open source and are covered only by the
  Devvy Commercial Licence. The Community Edition builds and runs without
  them.
- Third-party code, which stays under its own licence. See
  `THIRD_PARTY_NOTICES.md`.

## Why AGPL for the Community Edition

The AGPL is an OSI-approved open-source licence. Anyone can use, study, change
and share Devvy Studio. In return, anyone who distributes it, or runs a
modified version as a service for others, must publish their source under the
same licence. That keeps community improvements open and stops a closed fork
from competing with the project using its own code.

Organisations whose policies do not allow AGPL software, or who want to embed
or host Devvy Studio without publishing their changes, can buy the Commercial
Edition.

## Why this works: one copyright holder

Offering the same code under two licences is only possible because the project
owner holds the copyright (or a broad licence) to all of it. Outside
contributions are therefore accepted only under the Contributor Licence
Agreement in `CLA.md`. See `CONTRIBUTING.md`.

## Third-party software

Both editions include open-source libraries under permissive licences (MIT,
BSD, Apache-2.0, ISC, MPL-2.0, OFL and similar). No library under the GPL,
LGPL-only-static or AGPL is bundled into the application code, so the
Commercial Edition can be licensed on its own terms. The build fails if such
a dependency is added (`studio/scripts/notices.mjs`,
`backend/scripts/notices.py`).

Some features call separate programs when they are present on the backend
machine (FFmpeg, Tesseract, a Chromium-based browser, Tectonic). These are
independent works under their own licences. They are listed in
`THIRD_PARTY_NOTICES.md` with the obligations that apply if you redistribute
them together with Devvy Studio.

## Before you publish

This file and `LICENSE-COMMERCIAL.md` were prepared as a practical starting
point, not as legal advice. Before the first public release:

1. Replace "Devvy (https://thedevvy.com)" with the exact legal name of the
   person or company that owns the copyright, in `NOTICE`,
   `LICENSE-COMMERCIAL.md` and `CLA.md`.
2. Have a lawyer review `LICENSE-COMMERCIAL.md` and `CLA.md` for your
   jurisdiction.
3. Keep Pro and Enterprise code (see `docs/plans.md`) under `ee/` from its first commit.
