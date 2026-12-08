# Tool access by role

Turn tools off for a role on a device: a support desk that should only see the text and data tools,
a shared training machine without the security tools, a team that has standardised on one JSON
formatter. Open **Settings > Tool access** (in VS Code: the Settings tab's Tool access section, or
**Devvy: Settings: Tool Access**).

Setting up roles is part of **Pro** (feature `tool-access`). A policy you set up keeps being enforced
if the licence lapses, and **Reset** (back to one role, Everyone, with no lock) works on any plan once
the lock is open. Signed company policies need **Enterprise**.

Like everything else in Devvy Studio, the policy is stored on the device (the app's local storage,
and in VS Code the extension's global state). Nothing is sent to a Devvy server; you share a policy
by exporting it to a file.

## Roles

A role has a name and one of three modes:

| Mode | Tools the role may use |
|---|---|
| **All tools** | Every tool. The built-in role **Everyone** is this. |
| **Only the listed tools** | Only the categories and tools you tick. |
| **All but the listed tools** | Everything except the categories and tools you tick. |

A tool matches when its category or the tool itself is ticked. Ticking a category covers the tools
added to it later too. Settings itself can never be turned off; Connections and Cloud accounts can,
by ticking them as tools.

One role is **active** on the device. A tool the active role may not use is:

- hidden from the sidebar, Home, search, the command palette, favourites and recents;
- not offered when adding a workflow step, and a workflow step that uses it fails with the reason;
- not opened by links from other tools or deep links (`#/tool/...`); the tab shows instead:

  > Turned off for your role (Support) by your organisation's tool policy.

- in VS Code, left out of the tool browser, **Devvy: Open Tool** and **Run Tool on Selection** (which
  warns with the same sentence if a keybinding names a turned-off tool).

Custom tools you made, and tools from tool packs, are tools like any other: tick them, or their
category (My Tools, or the pack's category).

## The admin lock

Set an **admin PIN** (at least 4 characters) so that changing roles, switching the active role,
importing a policy or resetting needs the PIN. The PIN itself is never stored: the device keeps a
salted PBKDF2-SHA256 hash (210,000 iterations) and checks the PIN against it. **Lock now** locks again
without waiting for the app to restart; every new window starts locked.

> The admin lock deters casual changes on this device. It is not a security boundary against
> someone with full control of the device, who can clear or edit the app's storage.

If that matters, enforce it with the device's own management (a locked-down user account, managed
browser storage or managed VS Code settings) and treat Devvy's policy as the convenience on top.

## Export and import

**Export policy** saves the roles and the active role as a `devvy-tool-policy` file:

```json
{
  "format": "devvy-tool-policy",
  "version": 1,
  "roles": [
    { "id": "everyone", "name": "Everyone", "mode": "all", "categories": [], "tools": [] },
    { "id": "support", "name": "Support", "mode": "block", "categories": ["security"], "tools": ["jwt"] }
  ],
  "activeRole": "support"
}
```

Tick **Include the admin lock** to add the lock (its hash, not the PIN). A short PIN could be guessed
from the hash by someone with the file, so use a long one for a file you hand out. **Import policy**
on another device replaces its roles (and sets the lock if it had none). Import checks the file and
lists every problem by field, for example `roles[1].mode: must be "all", "allow" ... or "block"`.

## Signed company policies (Enterprise)

A company can sign a policy with its **company pack key**, the key that already signs its company
tool packs (see [Tool packs](../tool-packs.md)), so devices apply it exactly as issued:

```sh
DEVVY_ORG_PACK_PRIVATE_KEY=... DEVVY_ORG_PACK_KEY_ID=acme-1 \
  python backend/scripts/sign_toolpolicy.py devvy-tool-policy.json \
  --id acme-tools --version 3 --org Acme -o acme-tools-3.devvypolicy
```

On each device the company key must already be added (Settings > Tool packs > Add company pack key).
Then open the signed file with **Settings > Tool access > Import policy**. A signed policy:

- is checked against the company key (Ed25519, with a context of its own,
  `devvy-studio-toolpolicy-v1.`, so a tool pack or licence signature can never pass as a policy);
- sets the roles, which cannot be edited on the device; the roles are read from the signed token again
  at every start, so editing the stored roles has no effect;
- fixes the active role, unless the signed policy comes with an admin lock, in which case whoever has
  the PIN can switch between the policy's roles;
- is replaced only by a **newer version** of the same policy id, signed with the same key;
- can be taken off with the admin PIN when it came with a lock; without a lock it stays until a newer
  edition replaces it (or the device's storage is cleared, see the lock note above).

## In VS Code

The roles live in the app's saved state, shared by every Devvy view. Whenever a Devvy view starts or
the policy changes, the app sends the active role's rule to the extension, which keeps it in its
global state. From then on, even before any Devvy view is open, the extension filters what it lists
itself: the tool browser, **Devvy: Open Tool** and **Run Tool on Selection**. A turned-off tool opened
another way (an old link, a command with an argument) shows the notice in its tab.
