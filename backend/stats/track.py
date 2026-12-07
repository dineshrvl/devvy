"""Turn an incoming hit into the few fields we count, or None to drop it.

Nothing here keeps the visitor's address or browser string: the router passes them to the store
only to make the day's visitor hash. Hits from bots, and from browsers that send DNT: 1 or
Sec-GPC: 1, are dropped before anything is counted.
"""
from __future__ import annotations

import os
import re
from typing import Any, Dict, Mapping, Optional
from urllib.parse import urlsplit

SITES = ("web", "app")
SCREENS = ("mobile", "tablet", "desktop")
# Props an event may carry; anything else is dropped.
PROP_KEYS = ("platform", "asset", "tool", "to", "source", "plan")
MAX_PROPS = 4

_EVENT = re.compile(r"^[a-z][a-z0-9_-]{0,39}$")
_PROP_VALUE = re.compile(r"^[A-Za-z0-9 ._:/@+-]{1,80}$")
_HOST = re.compile(r"^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$")
_COUNTRY = re.compile(r"^[A-Z]{2}$")
_BOT = re.compile(
    r"bot|crawl|spider|slurp|scrap|fetch|preview|monitor|uptime|check|probe|scan|lighthouse|pagespeed|"
    r"headless|phantom|selenium|puppeteer|playwright|cypress|curl|wget|httpie|python|aiohttp|httpx|"
    r"go-http|java/|okhttp|node-fetch|axios|libwww|perl|ruby|php|postman|insomnia|facebookexternalhit|"
    r"embedly|whatsapp|telegram|discord|slack|skype|vkshare|w3c_validator|feed|rss",
    re.I)


def own_hosts() -> set:
    raw = os.environ.get("DEVVY_STATS_OWN_HOSTS", "thedevvy.com,www.thedevvy.com,app.thedevvy.com,localhost,127.0.0.1")
    return {h.strip().lower() for h in raw.split(",") if h.strip()}


def is_bot(ua: str) -> bool:
    ua = (ua or "").strip()
    if len(ua) < 20 or "mozilla/" not in ua.lower():  # every real browser says Mozilla/5.0
        return True
    return bool(_BOT.search(ua))


def opted_out(headers: Mapping[str, str]) -> bool:
    return headers.get("dnt", "").strip() == "1" or headers.get("sec-gpc", "").strip() == "1"


def clean_path(p: Any) -> Optional[str]:
    if not isinstance(p, str) or not p:
        return None
    p = p.split("#", 1)[0].split("?", 1)[0].strip()
    if not p.startswith("/") or p.startswith("//"):
        return None
    p = re.sub(r"/{2,}", "/", p)
    if len(p) > 1:
        p = p.rstrip("/") or "/"
    if p.endswith("/index.html"):
        p = p[: -len("index.html")].rstrip("/") or "/"
    if len(p) > 120 or any(ord(c) < 33 or ord(c) > 126 for c in p):
        return None
    return p


def clean_ref(r: Any) -> Optional[str]:
    """A referrer host only (or a short campaign name such as ?ref=newsletter); never a full URL."""
    if not isinstance(r, str) or not r.strip():
        return None
    r = r.strip().lower()[:300]
    if ":" in r and "://" not in r:  # javascript:, data:, mailto: ...
        return None
    host = urlsplit(r).hostname if "://" in r else r.split("/", 1)[0].split(":", 1)[0]
    if not host:
        return None
    host = host[4:] if host.startswith("www.") else host
    if len(host) > 80 or not _HOST.match(host):
        return None
    if host in own_hosts() or ("www." + host) in own_hosts():
        return None
    return host


def clean_event(e: Any) -> Optional[str]:
    if not isinstance(e, str):
        return None
    e = e.strip().lower()
    if e in ("", "pageview"):
        return None
    return e if _EVENT.match(e) else None


def clean_props(props: Any) -> Dict[str, str]:
    out: Dict[str, str] = {}
    if not isinstance(props, dict):
        return out
    for k in PROP_KEYS:
        v = props.get(k)
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            v = str(v)
        if isinstance(v, str):
            v = v.strip()
            if _PROP_VALUE.match(v):
                out[k] = v
        if len(out) >= MAX_PROPS:
            break
    return out


def clean_screen(s: Any) -> Optional[str]:
    if not isinstance(s, str):
        return None
    s = {"m": "mobile", "t": "tablet", "d": "desktop"}.get(s.strip().lower(), s.strip().lower())
    return s if s in SCREENS else None


def country_from(headers: Mapping[str, str]) -> Optional[str]:
    for name in ("cf-ipcountry", "x-country-code"):
        c = headers.get(name, "").strip().upper()
        if _COUNTRY.match(c) and c not in ("XX", "T1"):
            return c
    return None


def clean(data: Mapping[str, Any], headers: Mapping[str, str]) -> Optional[Dict[str, Any]]:
    """The hit to count, or None if it is not one we count."""
    site = data.get("site") or data.get("s")
    if site not in SITES:
        return None
    path = clean_path(data.get("path") or data.get("p") or "/")
    if path is None:
        return None
    raw_event = data.get("event", data.get("e"))
    event = clean_event(raw_event)
    if raw_event not in (None, "", "pageview") and event is None:
        return None
    hit: Dict[str, Any] = {"site": site, "path": path}
    if event:
        hit["event"] = event
        hit["props"] = clean_props(data.get("props"))
    else:
        hit["ref"] = clean_ref(data.get("referrer") or data.get("ref") or data.get("r"))
        hit["screen"] = clean_screen(data.get("screen") or data.get("w"))
        hit["country"] = country_from(headers)
    return hit
