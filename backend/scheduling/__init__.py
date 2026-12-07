"""Scheduled workflows and command jobs (docs/workflows-scheduling.md).

    store.py      schedules and run history in SQLite
    timing.py     next run times (croniter)
    execute.py    running a command, or a workflow through the Node runner
    scheduler.py  the loop that fires due schedules (engine and remote runner only)
    routes.py     /api/cron/* and /api/hooks/*
"""
from __future__ import annotations

import logging

from .routes import hooks_router, router

__all__ = ["router", "hooks_router", "install"]


def install(app, api_router) -> None:
    """Mount the routes on the /api router and start the scheduler with the app, where it may run."""
    from . import scheduler

    api_router.include_router(router)
    api_router.include_router(hooks_router)

    async def _start():
        if scheduler.executes():
            scheduler.instance().start()
        else:
            logging.getLogger("devvy.scheduler").info("scheduler off: not a keyed engine or runner")

    async def _stop():
        await scheduler.instance().stop()

    app.router.on_startup.append(_start)
    app.router.on_shutdown.append(_stop)
