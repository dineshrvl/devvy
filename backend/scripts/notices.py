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
BLOCK = re.compile(r"\b(AGPL|GPL|LGPL|SSPL)\b", re.I)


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
        if BLOCK.search(lic) and not note and " OR " not in lic.upper():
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
