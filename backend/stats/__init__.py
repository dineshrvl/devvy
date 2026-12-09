"""Privacy-first usage stats for thedevvy.com and app.thedevvy.com, plus GitHub and marketplace numbers.

Routes (mounted under /api by server.py, served in public mode; see public_guard.py):
    POST /api/hit        a page view or an event, sent by website/public/s.js with sendBeacon
    GET  /api/hit.gif    the same for pages without JavaScript (returns a 1x1 GIF)
    POST /api/usage      opt-in anonymous usage counts from the apps, at most once a day (usage.py)
    GET  /api/stats      the dashboard's numbers (Authorization: Bearer $DEVVY_STATS_TOKEN)
    GET  /api/stats.csv  every stored number in a date range, as CSV (same token)

What is counted and what is not: no cookies, nothing stored in the browser, no IP addresses or
browser strings stored. A visitor counts once a day through sha256(day's random salt + address +
browser string); the salt and the hashes are deleted when the day ends. Bots and browsers sending
DNT: 1 or Sec-GPC: 1 are not counted. Only daily totals are kept (store.py).

The daily collector (collector.py) runs inside the server in public mode and stores GitHub
stars, forks, release download counts and traffic, and extension installs.

Settings: DEVVY_STATS_TOKEN (dashboard), GITHUB_STATS_TOKEN, DEVVY_STATS_GITHUB_REPO,
DEVVY_STATS_VSCODE_ID, DEVVY_STATS_OPENVSX_ID, DEVVY_STATS_COLLECT, DEVVY_STATS_DB,
DEVVY_STATS_HITS_PER_MIN (60), DEVVY_STATS_USAGE_PER_MIN (6), DEVVY_STATS_OWN_HOSTS. See docs/stats.md.
"""
from .router import router

__all__ = ["router"]
