#!/usr/bin/env python3
"""List every Python package installed for the backend with its licence.

Writes backend/THIRD_PARTY_PYTHON.json and exits non-zero if a package has a licence
that would stop the Commercial Edition from being licensed on its own terms.
Run with the backend's interpreter:  venv/bin/python scripts/notices.py
"""
import importlib.metadata as md
import json
import re
import sys
from pathlib import Path

# Copyleft packages that are acceptable, and why.
ALLOWED = {
    "pyinstaller": "Build tool only. GPL with an exception that explicitly allows bundling any program.",
    "pyinstaller-hooks-contrib": "Build tool only. Dual Apache-2.0 / GPL; the runtime hooks are Apache-2.0.",
    "psycopg2-binary": "LGPL with exceptions: may be used by and distributed with a program under any licence.",
    "psycopg2": "LGPL with exceptions: may be used by and distributed with a program under any licence.",
}
# The GPL family and SSPL, as SPDX ids (GPL-3.0-only, LGPL-2.1+, AGPL-3.0), short names in
# classifiers (GPLv3, LGPLv2+) and spelled out ("GNU General Public License v3 (GPLv3)",
# "GNU Lesser General Public License", "GNU Affero ...", "Server Side Public License").
BLOCK = re.compile(
    r"\b(?:A|L)?GPL(?:v?\d[\w.+-]*)?\b"
    r"|\bGNU\s+(?:Affero\s+|Lesser\s+|Library\s+)?General\s+Public\s+License"
    r"|\bSSPL\b|Server\s+Side\s+Public\s+License",
    re.I)
# Licences that let the program be distributed on its own terms. A dual licence is accepted
# only when one of its choices is one of these.
PERMISSIVE = re.compile(
    r"\b(?:MIT|X11|ISC|BSD|0BSD|Apache|Python|PSF|Zlib|Unlicense|CC0|Public\s+Domain|MPL|Mozilla|HPND|BSL-1\.0|Boost|"
    r"Historical\s+Permission)\b", re.I)


def copyleft(lic: str) -> bool:
    return bool(BLOCK.search(lic or ""))


def _parse(lic: str):
    """A licence as a tree: ("OR", [...]), ("AND", [...]) or a leaf string.

    Several License classifiers (joined with "; " by licence_of) are alternatives: packages list
    each licence they are offered under. Otherwise the text is read as an SPDX expression
    (operators AND and OR in capitals; parentheses group). Anything else is one leaf."""
    if ";" in lic:
        return ("OR", [p.strip() for p in lic.split(";") if p.strip()])
    tokens = re.findall(r"\(|\)|[^\s()]+", lic)
    if not any(t in ("AND", "OR") for t in tokens):
        return lic.strip()
    pos = 0

    def expr(op="OR"):
        nonlocal pos
        inner = (lambda: expr("AND")) if op == "OR" else atom
        parts = [inner()]
        while pos < len(tokens) and tokens[pos] == op:
            pos += 1
            parts.append(inner())
        return parts[0] if len(parts) == 1 else (op, parts)

    def atom():
        nonlocal pos
        if pos < len(tokens) and tokens[pos] == "(":
            pos += 1
            node = expr()
            if pos < len(tokens) and tokens[pos] == ")":
                pos += 1
            return node
        words = []
        while pos < len(tokens) and tokens[pos] not in ("AND", "OR", "(", ")"):
            words.append(tokens[pos])
            pos += 1
        return " ".join(words)

    return expr()


def _text(node) -> str:
    return node if isinstance(node, str) else " ".join(_text(p) for p in node[1])


def _permissive(node) -> bool:
    if isinstance(node, str):
        return bool(PERMISSIVE.search(node)) and not copyleft(node)
    op, parts = node
    return all(_permissive(p) for p in parts) if op == "AND" else any(_permissive(p) for p in parts)


def _ok(node) -> bool:
    if not copyleft(_text(node)):
        return True
    if isinstance(node, str):
        return False
    op, parts = node
    if op == "AND":
        return all(_ok(p) for p in parts)
    # A choice that includes a copyleft licence: fine only through a permissive side, never blindly.
    return any(_permissive(p) for p in parts)


def acceptable(lic: str) -> bool:
    """Not copyleft, or offered under a choice that is permissive (with nothing copyleft required alongside)."""
    return _ok(_parse(lic or ""))


def licence_of(dist) -> str:
    m = dist.metadata
    expr = (m.get("License-Expression") or "").strip()
    if expr:
        return expr
    classifiers = [c.split("::")[-1].strip() for c in (m.get_all("Classifier") or []) if c.startswith("License ::")]
    if classifiers:
        return "; ".join(sorted(set(classifiers)))
    text = (m.get("License") or "").strip().splitlines()
    return text[0][:80] if text else "UNKNOWN"


def licence_text(dist) -> str:
    for f in dist.files or []:
        if re.search(r"(^|/)(LICEN[CS]E|COPYING|NOTICE)(\.[a-z]+)?$", str(f), re.I):
            try:
                return dist.locate_file(f).read_text(encoding="utf-8", errors="replace").strip()
            except OSError:
                pass
    return ""


def main() -> int:
    rows, blocked = [], []
    for dist in sorted(md.distributions(), key=lambda d: (d.metadata["Name"] or "").lower()):
        name = dist.metadata["Name"]
        if not name or name.lower() in {"pip", "setuptools", "wheel"}:
            continue
        lic = licence_of(dist)
        note = ALLOWED.get(name.lower(), "")
        if not note and not acceptable(lic):
            blocked.append(f"{name} {dist.version}: {lic}")
        rows.append({"name": name, "version": dist.version, "licence": lic,
                     "url": dist.metadata.get("Home-page") or "", "note": note, "text": licence_text(dist)})
    out = Path(__file__).resolve().parent.parent / "THIRD_PARTY_PYTHON.json"
    out.write_text(json.dumps(rows, indent=1), encoding="utf-8")
    print(f"{len(rows)} Python packages -> {out.name}")
    if blocked:
        print("Not allowed without review:\n  " + "\n  ".join(blocked), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
