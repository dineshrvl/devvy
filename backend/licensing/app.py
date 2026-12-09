"""The licence server on its own: activation, refresh, admin, Razorpay payments and shareable mock APIs.

This is what runs at https://api.thedevvy.com (deploy/staging/compose.yml, service `license`):
    uvicorn licensing.app:app --host 0.0.0.0 --port 8001

It does not load the main backend (server.py), so none of the local-only routes (shell, files,
proxy, ...) exist in this process, and public_guard.py is not involved.

Settings (environment, from /etc/devvy/license.env on the server; see docs/payments.md):
    DEVVY_LICENSE_PRIVATE_KEY, DEVVY_LICENSE_KEY_ID, DEVVY_LICENSE_ADMIN_TOKEN, DEVVY_LICENSE_DB
    RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET
    RZP_FOUNDER_PAGE_ID, RZP_COFFEE_PAGE_ID, RZP_PRO_PLAN_ID
    SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM
    DEVVY_LICENSE_CORS  origins allowed to call /claim from a browser (default: the website)
    DEVVY_MOCK_PUBLIC_URL  the address shareable mocks are given (default: from the request, https://api.thedevvy.com)
    DEVVY_MOCK_MAX_LIVE    most shareable mocks kept at once (default 20000)
"""
import logging
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import mocks, selfkeys, server

logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(name)s: %(message)s")

app = FastAPI(title="Devvy licence server", docs_url=None, redoc_url=None, openapi_url=None)


@app.on_event("startup")
def _secrets():
    # Signing key, admin token and encryption key: made by the server itself, kept in its data volume.
    selfkeys.ensure(os.path.dirname(os.path.abspath(os.environ.get("DEVVY_LICENSE_DB", "licenses.db"))))

app.include_router(server.router, prefix="/api")
# Shareable mock APIs at /mock/<id>/... (licensing/mocks.py; management is under /api/licensing/mocks).
app.include_router(mocks.serve_router)


# Forms the apps post to as well as the website: the VS Code webview, the desktop app and the web app
# are other origins. They take no cookies or credentials, so any origin may post to them.
OPEN_FORM_PATHS = frozenset({"/api/licensing/requests", "/api/licensing/updates/subscribe", "/api/licensing/contact"})


class SiteCORS(CORSMiddleware):
    """CORS for the website only, except mock APIs: they answer CORS themselves, for any origin
    (they use no cookies), so the website-only rules are skipped for their paths alone. The open
    forms (OPEN_FORM_PATHS) answer any origin, without credentials."""

    def __init__(self, app, **kw):
        super().__init__(app, **kw)
        self.open_forms = CORSMiddleware(app, allow_origins=["*"], allow_methods=["POST"], allow_headers=["Content-Type"], max_age=600)

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and mocks.open_cors(scope.get("path", "")):
            return await self.app(scope, receive, send)
        if scope["type"] == "http" and scope.get("path", "") in OPEN_FORM_PATHS:
            return await self.open_forms(scope, receive, send)
        return await super().__call__(scope, receive, send)


_origins = [o.strip() for o in os.environ.get("DEVVY_LICENSE_CORS", "https://thedevvy.com,https://www.thedevvy.com").split(",") if o.strip()]
app.add_middleware(SiteCORS, allow_origins=_origins, allow_methods=["POST"], allow_headers=["Content-Type"], max_age=600)


@app.get("/api/licensing/health")
async def health():
    return {"ok": True, "signing": bool(os.environ.get("DEVVY_LICENSE_PRIVATE_KEY")),
            "payments": bool(os.environ.get("RAZORPAY_WEBHOOK_SECRET")),
            "razorpay_api": bool(os.environ.get("RAZORPAY_KEY_ID") and os.environ.get("RAZORPAY_KEY_SECRET"))}


@app.get("/api/licensing/public-key")
async def public_key():
    """The public half of the signing key (safe to publish): it goes into licensing/public_keys.json."""
    return selfkeys.current_public()
