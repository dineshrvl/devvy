"""When a schedule fires next. Pure functions, no I/O.

Triggers:
- cron: a cron expression (5 fields, or 6 with seconds first, or @daily style), in a time zone.
- interval: every N minutes, counted from the last planned run.
- webhook: never fires on its own (runs when its URL is called).
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import List, Optional

from croniter import croniter

try:
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
except ImportError:  # pragma: no cover
    ZoneInfo = None  # type: ignore
    ZoneInfoNotFoundError = Exception  # type: ignore

TRIGGERS = ("cron", "interval", "webhook")
MIN_INTERVAL_MINUTES = 1
MAX_INTERVAL_MINUTES = 60 * 24 * 31


def zone(name: Optional[str]):
    if not name or name.upper() == "UTC" or ZoneInfo is None:
        return timezone.utc
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        raise ValueError(f"Unknown time zone: {name}")


def _fields(expression: str) -> int:
    return len(expression.split())


def cron_error(expression: str) -> Optional[str]:
    """Why an expression cannot be used, or None."""
    expr = (expression or "").strip()
    if not expr:
        return "Enter a cron expression."
    if expr.startswith("@"):
        if expr.lower() in ("@reboot",):
            return "@reboot is not supported. Use a time-based schedule."
        return None if croniter.is_valid(expr) else f"Unknown shortcut: {expr}"
    n = _fields(expr)
    if n not in (5, 6):
        return "Use five fields (minute hour day month weekday), or six with seconds first."
    try:
        croniter(expr, datetime(2026, 1, 1, tzinfo=timezone.utc), second_at_beginning=(n == 6))
    except Exception as e:  # croniter raises several error types
        return f"Not a valid cron expression: {e}"
    return None


def validate(trigger: str, expression: str = "", interval_minutes: Optional[int] = None, tz: Optional[str] = None) -> Optional[str]:
    if trigger not in TRIGGERS:
        return f"Unknown trigger: {trigger}. Use cron, interval or webhook."
    try:
        zone(tz)
    except ValueError as e:
        return str(e)
    if trigger == "cron":
        return cron_error(expression)
    if trigger == "interval":
        if not interval_minutes or interval_minutes < MIN_INTERVAL_MINUTES:
            return "The interval must be at least 1 minute."
        if interval_minutes > MAX_INTERVAL_MINUTES:
            return "The interval can be at most 31 days."
    return None


def next_run(trigger: str, after: datetime, expression: str = "", interval_minutes: Optional[int] = None,
             tz: Optional[str] = None) -> Optional[datetime]:
    """The first run strictly after `after` (aware datetime), in UTC. None for webhooks or bad input."""
    if after.tzinfo is None:
        after = after.replace(tzinfo=timezone.utc)
    if trigger == "interval":
        if not interval_minutes or interval_minutes < MIN_INTERVAL_MINUTES:
            return None
        return (after + timedelta(minutes=interval_minutes)).astimezone(timezone.utc)
    if trigger != "cron" or cron_error(expression):
        return None
    expr = expression.strip()
    local = after.astimezone(zone(tz))
    it = croniter(expr, local, second_at_beginning=(not expr.startswith("@") and _fields(expr) == 6))
    return it.get_next(datetime).astimezone(timezone.utc)


def next_runs(trigger: str, after: datetime, count: int = 5, **kw) -> List[datetime]:
    out: List[datetime] = []
    t = after
    for _ in range(max(0, min(count, 50))):
        n = next_run(trigger, t, **kw)
        if n is None:
            break
        out.append(n)
        t = n
    return out


def iso(dt: Optional[datetime]) -> Optional[str]:
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z") if dt else None


def parse_iso(s: Optional[str]) -> Optional[datetime]:
    if not s:
        return None
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
