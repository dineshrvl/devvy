# How Devvy Studio licensing works

Devvy is free; the only licence sold is Enterprise (see [plans.md](plans.md)). Older Pro licences
still activate and keep the AI features (`legacy_pro` in the policy).

This describes the mechanism: how a licence is issued, activated and checked, how
to operate it, and what it does and does not protect against. For the legal
terms see `LICENSING.md`.

## The model

- **Perpetual where bought once.** An Enterprise licence (or an older one-time Pro licence) is perpetual
  for the versions it covered.
- **First year of support and updates is included.** After that, an optional
  yearly support fee extends it.
- **Perpetual for the versions you were covered for.** Every version released
  on or before the licence's `support_until` date stays unlocked forever. A
  version released later needs support to be renewed.
- **Online once, offline forever.** Activation needs the internet. After it,
  the licence is verified on the device with no network.
- **What is paid, and how many devices, is configuration**, not code.

## Pieces

| Piece | Where | Role |
|---|---|---|
| Licence server | `backend/licensing/server.py`, mounted only when `DEVVY_LICENSE_SERVER=1` (your hosted API) | Holds the private signing key. Issues keys, activates devices, answers refresh calls. |
| On-device client | `backend/licensing/client.py`, in every desktop backend | Stores the signed activation, verifies it offline, blocks the AI and Enterprise routes without it. |
| Tokens | `backend/licensing/tokens.py` | Ed25519-signed JSON. The app ships only public keys (`public_keys.json`). |
| Policy | `backend/licensing/policy.json` | Which features and backend routes are paid (Enterprise, plus what legacy Pro keeps); default device limit; months of support included. |
| App | `studio/src/platform/license.ts`, `studio/src/shell/Licence.tsx` | Shows the Enterprise note, the licence badge and the activation form. Free features are always allowed by the app itself. It reflects the backend's decision; it does not make it. |

## Life of a licence

1. **Issue.** Enterprise licences are issued by hand
   (`/api/licensing/admin/issue`, plan `enterprise` by default). Pro is no longer sold: the
   Pro checkout routes are gone and `/subscribe` redirects to the Contribute page (`/contribute/`). Razorpay's webhook
   (`/api/licensing/razorpay/webhook`) still renews existing Pro subscriptions, and still
   records sponsorships (`docs/payments.md`). Monthly subscription licences carry an `expires_at`
   and lapse when the subscription stops being paid.
2. **Key.** The customer receives a key like
   `DVY-7K2QF-M9XWD-4HT8B-PV3NC-6RJZA`: 125 random bits, with a checksum
   character so typos are caught before the server is asked. The server stores
   only a hash of it.
3. **Activation.** The customer types the key in Settings. The app sends the
   key and a hashed device id to the licence server. If the licence is valid
   and a device seat is free, the server returns an **activation token**: the
   licence details plus this device's id, signed with the private key.
4. **Every start, offline.** The backend verifies the token's signature with
   the public key, checks the device id matches this machine, and checks this
   build's release date is not after `support_until`. No network is used.
5. **When online.** At most once a day the client quietly asks the server
   whether the licence was revoked or its support date changed. If the server
   cannot be reached, nothing changes.
6. **Moving devices.** "Release this device" in Settings frees the seat. A
   lost machine can be released with the key (`/api/licensing/release`).

## What stops what

| Attempt | Why it fails |
|---|---|
| Typing a made-up key | Keys are random; the server does not know it. Guessing is rate limited. |
| Editing the licence file (dates, plan, device count) | Any change breaks the signature. |
| Minting a licence | Needs the private key, which exists only on the licence server. |
| Copying the licence file to another computer | The signed token names the device it belongs to. |
| Changing the system clock | Nothing is compared with the clock. The check compares the build's release date with the licence's support date. |
| Editing the policy to make everything free | A policy that differs from the bundled one is accepted only if signed by the licence server. |
| Calling an AI or Enterprise backend route directly | The backend itself answers 402 (`enterprise_required`) without a valid licence. |
| Reusing one key on many machines | The server enforces the device limit. |

## What it does not stop

Be clear-eyed about these:

- **Someone who modifies the program.** A determined person can patch any
  software on their own machine to skip a check. Signed licences make
  *forging* a licence impossible; they do not make the program unmodifiable.
- **The open-source edition.** The Community Edition is AGPL. Anyone may fork
  it and remove checks from the open code. Code is only protected if it is
  absent from the open repository. Today the Enterprise features are in the same source
  tree, gated by policy. Move whatever must be truly paid-only into `ee/`
  folders that ship only in the Enterprise build.
- **An always-offline customer after a refund.** Revocation is seen the next
  time the device is online.
- **Shared keys within the device limit.** A key can be used on as many
  devices as its limit allows. The server shows which devices, and you can
  revoke.

Planned hardening, not done yet: verify the token in the desktop app's Rust
code as well as the backend, and ship the backend as a compiled binary.

## Operating it

### Once: create the signing key

```bash
cd backend
venv/bin/python scripts/license_keygen.py k1
```

This writes the public key into `licensing/public_keys.json` (commit it) and
prints the private key **once**. Put the private key in the hosted licence
server's environment and nowhere else:

```
DEVVY_LICENSE_SERVER=1
DEVVY_LICENSE_KEY_ID=k1
DEVVY_LICENSE_PRIVATE_KEY=<printed value>
DEVVY_LICENSE_ADMIN_TOKEN=<long random string, 24+ characters>
DEVVY_LICENSE_DB=/var/lib/devvy/licenses.db
RAZORPAY_KEY_ID=... RAZORPAY_KEY_SECRET=...
```

Before the first release, remove the `dev` key from `public_keys.json`. Its
private half is a development key.

If the private key is ever exposed: generate a new key id, sign new licences
with it, and ship a build that no longer lists the old id.

### Change what is paid, or the device limit

Edit `backend/licensing/policy.json` and raise its `version` (8 today).

- `features`: each feature's plan. Keep free features listed with plan `community` (older apps
  treat an unlisted feature as paid). No feature has plan `pro`.
- `legacy_pro.features`: what an older Pro licence keeps (the AI features).
- `pro.routes`: backend path prefixes that need a legacy Pro or Enterprise licence (`/studio/ai`).
- `enterprise.routes`: backend path prefixes that need Enterprise.
- `pro.categories`, `pro.tools`, `pro.modes`: empty; tools are never locked.
- `defaults.max_devices`, `defaults.support_months_included`: applied to new
  licences.

New builds pick it up. To change it for builds already in customers' hands,
point the licence server at the new file (`DEVVY_LICENSE_POLICY_FILE`): it
signs the policy and devices accept it the next time they are online. The server signs a copy for
older engines in which the legacy Pro features are marked `pro`, so those engines keep a legacy Pro
licence's AI; a v8 engine keeps its bundled policy unless the signed one has a higher version.
Engines with no licence never refresh, so an older engine keeps its old locks until it is updated.

A licence's own device limit can be changed with
`/api/licensing/admin/set-devices`.

### Day to day (all need `Authorization: Bearer <admin token>`)

| Task | Call |
|---|---|
| Issue a licence | `POST /api/licensing/admin/issue` `{name, email, plan? (enterprise), max_devices?, support_months?}` |
| Find a licence | `GET /api/licensing/admin/licenses?q=<email or name>` |
| Renew support for a year | `POST /api/licensing/admin/renew-support` `{license_id, months: 12}` |
| Revoke (refund, abuse) | `POST /api/licensing/admin/revoke` `{license_id, reason}` |
| Change device limit | `POST /api/licensing/admin/set-devices` `{license_id, max_devices}` |

### Local development

```bash
backend/scripts/dev_backend.sh
```

Starts the backend with a local licence server and the development key, so
activation can be tried without the hosted server.

## Tests

`backend/tests/test_licensing.py` covers the whole flow and each attack in the
table above:

```bash
cd backend && venv/bin/python -m pytest tests/test_licensing.py
```

## Not built yet

- Payment for yearly support renewal (the renewal itself works through the
  admin call).
- An admin screen; the admin calls are HTTP only.
- Licensing for the hosted web app, where entitlement should follow the user
  account rather than a device.
