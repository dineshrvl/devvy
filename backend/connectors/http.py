"""One HTTP session per account: adds the access token, retries with backoff, refreshes on 401."""
from __future__ import annotations

import asyncio
import random
from typing import Awaitable, Callable, Optional

import httpx

from .base import ConnectorError, RateLimited

RETRY_STATUS = {429, 500, 502, 503, 504}
IDEMPOTENT = {"GET", "HEAD", "PUT", "DELETE", "OPTIONS"}
TIMEOUT = httpx.Timeout(60.0, connect=15.0)


def retry_after(resp: httpx.Response) -> Optional[float]:
    value = resp.headers.get("Retry-After")
    if not value:
        return None
    try:
        return max(0.0, float(value))
    except ValueError:
        return None


class ApiSession:
    """`token(force)` returns a valid access token; `force=True` asks for a fresh one after a 401."""

    def __init__(self, client: httpx.AsyncClient, token: Optional[Callable[[bool], Awaitable[str]]] = None, *,
                 sleep: Callable[[float], Awaitable[None]] = asyncio.sleep, max_retries: int = 4, max_wait: float = 60.0):
        self.client = client
        self._token = token
        self._sleep = sleep
        self.max_retries = max_retries
        self.max_wait = max_wait

    async def access_token(self, force: bool = False) -> str:
        if not self._token:
            raise ConnectorError("No account is signed in for this request.")
        return await self._token(force)

    async def request(self, method: str, url: str, *, auth: bool = True, idempotent: Optional[bool] = None,
                      headers: Optional[dict] = None, **kw) -> httpx.Response:
        """Send a request. Retries 429 always, and 5xx or network errors only when repeating is safe."""
        safe = method.upper() in IDEMPOTENT if idempotent is None else idempotent
        attempt, refreshed = 0, False
        timeout = kw.pop("timeout", TIMEOUT)
        while True:
            h = dict(headers or {})
            if auth:
                h["Authorization"] = f"Bearer {await self.access_token(False)}"
            try:
                resp = await self.client.request(method, url, headers=h, timeout=timeout, **kw)
            except httpx.TransportError as e:
                if safe and attempt < self.max_retries:
                    await self._sleep(self._delay(attempt, None))
                    attempt += 1
                    continue
                raise ConnectorError("Could not reach the provider. Check the internet connection and try again.",
                                     detail=type(e).__name__) from e
            if resp.status_code == 401 and auth and not refreshed:
                refreshed = True
                await self.access_token(True)
                continue
            if resp.status_code in RETRY_STATUS and (resp.status_code == 429 or safe):
                if attempt < self.max_retries:
                    await self._sleep(self._delay(attempt, retry_after(resp)))
                    attempt += 1
                    continue
                if resp.status_code == 429:
                    raise RateLimited("The provider is limiting requests from this account. Wait a minute and try again.")
            return resp

    def _delay(self, attempt: int, hinted: Optional[float]) -> float:
        if hinted is not None:
            return min(hinted, self.max_wait)
        return min(self.max_wait, 0.5 * (2 ** attempt) + random.uniform(0, 0.25))
