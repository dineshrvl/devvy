"""Opt-in anonymous usage counts from the apps: POST /api/usage.

The VS Code extension, the desktop app and the web app send this at most once a day, and only
when the user turned "Share anonymous usage counts" on (it is off by default; the extension also
never sends while VS Code's telemetry is off). One batch says how many times each built-in tool
was used on a UTC day, and nothing else:

    {"v": 1, "product": "vscode", "version": "2.3.1", "os": "windows",
     "counts": {"2026-12-08": {"json-formatter": 3, "pdf-merge": 1}}}

Validation is strict: any other key, a tool id outside the pattern, a day outside the last few
days, a count out of range or more than MAX_TOOLS tools and the whole batch is refused (400). There
are no file names, paths, inputs, outputs, user or machine ids in it, and none could fit. Only daily
totals are stored (store.py, table usage); the address is used in memory for the rate limit only.
"""
from __future__ import annotations

import re
from datetime import date, timedelta
from typing import Any, Dict, List, Optional, Tuple

PRODUCTS = ("vscode", "desktop", "web")
OSES = ("windows", "macos", "linux", "other")
TOOL = re.compile(r"^[a-z0-9][a-z0-9-]{1,47}$")
VERSION = re.compile(r"^\d{1,4}\.\d{1,4}\.\d{1,6}(?:[-+][0-9A-Za-z.]{1,20})?$")
KEYS = frozenset({"v", "product", "version", "os", "counts"})
MAX_TOOLS = 150          # tools in one batch, over all its days
MAX_DAYS = 3             # days in one batch
MAX_COUNT = 10_000       # uses of one tool on one day
MAX_AGE_DAYS = 3         # oldest day accepted, counted back from the server's today (UTC)


class Batch(dict):
    """product, version, os, rows: [(day, tool, count)]"""


def clean(data: Any, today: str) -> Optional[Batch]:
    """The batch to store, or None when anything in it is not exactly as expected."""
    if not isinstance(data, dict) or set(data) - KEYS or data.get("v") != 1:
        return None
    product, version, os_, counts = data.get("product"), data.get("version"), data.get("os"), data.get("counts")
    if product not in PRODUCTS or os_ not in OSES:
        return None
    if not isinstance(version, str) or not VERSION.match(version):
        return None
    if not isinstance(counts, dict) or not 0 < len(counts) <= MAX_DAYS:
        return None
    t = date.fromisoformat(today)
    rows: List[Tuple[str, str, int]] = []
    for day, tools in counts.items():
        if not isinstance(day, str) or not re.match(r"^\d{4}-\d{2}-\d{2}$", day):
            return None
        try:
            d = date.fromisoformat(day)
        except ValueError:
            return None
        if d > t + timedelta(days=1) or d < t - timedelta(days=MAX_AGE_DAYS):  # +1: a client ahead of UTC midnight
            return None
        if not isinstance(tools, dict) or not tools:
            return None
        for tool, n in tools.items():
            if not isinstance(tool, str) or not TOOL.match(tool):
                return None
            if isinstance(n, bool) or not isinstance(n, int) or not 0 < n <= MAX_COUNT:
                return None
            rows.append((day, tool, n))
    if len(rows) > MAX_TOOLS:
        return None
    return Batch(product=product, version=version, os=os_, rows=rows)


def report(rows: List[Tuple[str, str, str, str, int]], days: List[str]) -> Dict[str, Any]:
    """The dashboard's "Tools used in the apps (opt-in)" section, from store.usage() rows."""
    idx = {d: i for i, d in enumerate(days)}
    daily = {p: [0] * len(days) for p in PRODUCTS}
    totals = {p: 0 for p in PRODUCTS}
    batches = {p: 0 for p in PRODUCTS}
    tools: Dict[str, Dict[str, int]] = {}
    oses: Dict[str, int] = {}
    versions: Dict[str, int] = {}
    for day, product, dim, key, n in rows:
        if product not in daily or day not in idx:
            continue
        if dim == "tool":
            daily[product][idx[day]] += n
            totals[product] += n
            by = tools.setdefault(key, {p: 0 for p in PRODUCTS})
            by[product] += n
        elif dim == "batches":
            batches[product] += n
        elif dim == "os":
            oses[f"{product}:{key}"] = oses.get(f"{product}:{key}", 0) + n
        elif dim == "version":
            versions[f"{product} {key}"] = versions.get(f"{product} {key}", 0) + n
    top = sorted(tools.items(), key=lambda kv: (-sum(kv[1].values()), kv[0]))[:60]

    def ranked(d: Dict[str, int], n: int) -> List[Dict[str, Any]]:
        return [{"key": k, "n": v} for k, v in sorted(d.items(), key=lambda kv: (-kv[1], kv[0]))[:n]]
    return {
        "daily": daily, "totals": totals, "batches": batches,
        "tools": [{"key": k, "n": sum(by.values()), "by": by} for k, by in top],
        "os": ranked(oses, 20), "versions": ranked(versions, 20),
    }
