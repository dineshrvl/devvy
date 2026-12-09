"""The scheduler: fires due schedules while the engine runs.

- Runs only where execution is allowed (see `executes()`): the local engine started by a Devvy app
  (it has a key), or a remote runner (it has a token). Never in public mode, never without a key.
- Every few seconds, enabled cron and interval schedules whose next run is due are started.
- Missed runs (the computer was off or asleep): on start, and whenever a run is found late, a
  schedule runs once if the planned time is within its grace window (graceMinutes, default 60);
  otherwise the run is recorded as missed and skipped. Either way only one run is made up.
- One run of a schedule at a time; a run due while the last one is still going is recorded as skipped.
- Automatic runs (schedule, catch-up, webhook) need Pro (feature `batch`); "Run now" is free.
"""
from __future__ import annotations

import asyncio
import logging
import os
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Awaitable, Callable, Dict, Optional

from . import execute, store, timing

log = logging.getLogger("devvy.scheduler")

TICK_S = 5.0
# The longest the scheduler sleeps when no run is due sooner (a clock change or the computer waking
# from sleep is noticed within this).
MAX_SLEEP_S = 60.0
MAX_PARALLEL = 4
DEFAULT_GRACE_MIN = 60
PRO_NEEDED = "Scheduled runs are part of Devvy Studio Pro. Activate a licence in Settings, or use Run now."


def remote_mode() -> bool:
    return os.environ.get("DEVVY_ENGINE_REMOTE") == "1"


def executes() -> bool:
    """Whether this backend may run schedules: a keyed local engine or a remote runner, never public."""
    import engine_guard
    import public_guard
    return engine_guard.enabled() and not public_guard.enabled()


def needs_pro(schedule: Dict[str, Any], trigger: Optional[str] = None) -> bool:
    """The one Pro rule for schedules (feature `batch`), used when a schedule is saved and when it runs.

    Runs that start by themselves (schedule, catch-up, interval, webhook) need Pro, whatever the
    schedule runs: a workflow or a plain command. "Run now" (trigger "manual") is free. Saving
    (trigger None) needs Pro only for an enabled schedule, because an enabled schedule runs by
    itself; a disabled one can be kept and run by hand.
    """
    if trigger == "manual":
        return False
    if trigger is None:
        return bool(schedule.get("enabled", True))
    return True


def has_pro() -> bool:
    """Feature `batch` (schedules are Pro). A remote runner is gated in the app before a push."""
    if remote_mode():
        return True
    try:
        from licensing import client
        return "batch" in (client.evaluate().get("features") or [])
    except Exception:
        return False


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def compute_next(s: Dict[str, Any], after: datetime) -> Optional[datetime]:
    if not s.get("enabled", True):
        return None
    try:
        return timing.next_run(s.get("trigger") or "cron", after, expression=s.get("expression") or "",
                               interval_minutes=s.get("intervalMinutes"), tz=s.get("timezone"))
    except ValueError:
        return None


Runner = Callable[[Dict[str, Any], Optional[Dict[str, Any]]], Awaitable[Dict[str, Any]]]


async def default_runner(s: Dict[str, Any], inputs: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    if s.get("kind") == "workflow":
        return await execute.run_workflow(s, inputs)
    return await execute.run_command(s)


class Scheduler:
    def __init__(self, runner: Runner = default_runner, clock: Callable[[], datetime] = now_utc,
                 pro: Callable[[], bool] = has_pro):
        self.runner = runner
        self.clock = clock
        self.pro = pro
        self.running: Dict[str, asyncio.Task] = {}
        self.sem = asyncio.Semaphore(MAX_PARALLEL)
        self.task: Optional[asyncio.Task] = None
        self.started = False
        self.next_due: Optional[datetime] = None

    # ---- runs ----

    def _record(self, s: Dict[str, Any], trigger: str, status: str, **extra) -> Dict[str, Any]:
        t = self.clock()
        run = {"id": uuid.uuid4().hex[:12], "scheduleId": s["id"], "trigger": trigger, "status": status,
               "startedAt": timing.iso(t), "startedTs": t.timestamp(), "finishedAt": timing.iso(t), "ms": 0, **extra}
        store.put_run(run)
        store.patch_schedule(s["id"], lastRun=run["startedAt"], lastStatus=status)
        return run

    def start_run(self, s: Dict[str, Any], trigger: str, inputs: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        """Start a run in the background. Returns its record (status running, or why it did not start)."""
        if needs_pro(s, trigger) and not self.pro():
            return self._record(s, trigger, "skipped", error=PRO_NEEDED, summary=PRO_NEEDED)
        if s["id"] in self.running:
            return self._record(s, trigger, "skipped", error="The previous run is still going.", summary="Skipped: still running")
        t = self.clock()
        run = {"id": uuid.uuid4().hex[:12], "scheduleId": s["id"], "trigger": trigger, "status": "running",
               "startedAt": timing.iso(t), "startedTs": t.timestamp()}
        store.put_run(run)
        store.patch_schedule(s["id"], lastRun=run["startedAt"], lastStatus="running")
        self.running[s["id"]] = asyncio.get_running_loop().create_task(self._go(s, run, inputs))
        return run

    async def _go(self, s: Dict[str, Any], run: Dict[str, Any], inputs: Optional[Dict[str, Any]]) -> Dict[str, Any]:
        t0 = time.monotonic()
        try:
            async with self.sem:
                res = await self.runner(s, inputs)
        except asyncio.CancelledError:
            res = {"status": "cancelled", "error": "The engine stopped during the run."}
        except Exception as e:  # never let one run stop the scheduler
            log.exception("schedule %s failed", s.get("id"))
            res = {"status": "failed", "error": str(e) or e.__class__.__name__}
        finally:
            self.running.pop(s["id"], None)
        done = {**run, **{k: v for k, v in res.items() if v is not None}, "finishedAt": timing.iso(self.clock()),
                "ms": int((time.monotonic() - t0) * 1000)}
        store.put_run(done)
        store.patch_schedule(s["id"], lastStatus=done["status"], lastError=done.get("error"))
        return done

    async def wait_idle(self) -> None:
        while self.running:
            await asyncio.gather(*list(self.running.values()), return_exceptions=True)

    # ---- timing ----

    def plan(self, s: Dict[str, Any], after: Optional[datetime] = None) -> Optional[str]:
        """Store and return the next run of a schedule, from `after` (default now)."""
        nxt = timing.iso(compute_next(s, after or self.clock()))
        store.patch_schedule(s["id"], nextRun=nxt)
        return nxt

    def tick(self) -> int:
        """Start every due run. Returns how many runs were started or recorded."""
        now = self.clock()
        n = 0
        self.next_due = None
        for s in store.list_schedules():
            if not s.get("enabled", True) or (s.get("trigger") or "cron") == "webhook":
                continue
            due = timing.parse_iso(s.get("nextRun"))
            if due is None:
                self._note_due(self.plan(s, now))
                continue
            if due > now:
                self._note_due(timing.iso(due))
                continue
            late = (now - due).total_seconds()
            grace = max(0, int(s.get("graceMinutes", DEFAULT_GRACE_MIN) if s.get("graceMinutes") is not None else DEFAULT_GRACE_MIN)) * 60
            # A run more than a tick late was missed (the computer slept or the engine was off).
            if late <= max(TICK_S * 3, 60):
                self.start_run(s, "schedule")
            elif late <= grace:
                self.start_run(s, "catch-up")
            else:
                self._record(s, "schedule", "missed", error=None,
                             summary=f"Missed the run planned for {timing.iso(due)}: the engine was not running. Outside the grace window, so it was skipped.")
            n += 1
            self._note_due(self.plan(s, now))
        return n

    def _note_due(self, iso: Optional[str]) -> None:
        due = timing.parse_iso(iso) if iso else None
        if due is not None and (self.next_due is None or due < self.next_due):
            self.next_due = due

    def sleep_for(self) -> float:
        """Seconds until the next run is due, between TICK_S and MAX_SLEEP_S. An idle engine (no
        schedules, or none due soon) wakes once a minute instead of every TICK_S seconds."""
        if self.next_due is None:
            return MAX_SLEEP_S
        left = (self.next_due - self.clock()).total_seconds()
        return max(TICK_S, min(MAX_SLEEP_S, left))

    async def loop(self) -> None:
        log.info("scheduler started")
        while True:
            try:
                self.tick()
            except Exception:
                log.exception("scheduler tick failed")
                self.next_due = None
            seen = store.changes()
            # Until the next run is due, or a schedule changes (checked without the database).
            end = time.monotonic() + self.sleep_for()
            while store.changes() == seen and (left := end - time.monotonic()) > 0:
                await asyncio.sleep(min(TICK_S, left))

    def start(self) -> None:
        if self.task is None:
            self.started = True
            self.task = asyncio.get_running_loop().create_task(self.loop())

    async def stop(self) -> None:
        if self.task:
            self.task.cancel()
            try:
                await self.task
            except (asyncio.CancelledError, Exception):
                pass
            self.task = None
        for t in list(self.running.values()):
            t.cancel()
        await asyncio.gather(*list(self.running.values()), return_exceptions=True)


_instance: Optional[Scheduler] = None


def instance() -> Scheduler:
    global _instance
    if _instance is None:
        _instance = Scheduler()
    return _instance


def set_instance(s: Optional[Scheduler]) -> None:
    global _instance
    _instance = s
