"""Razorpay Payment Pages / Links / Subscriptions -> licences. Razorpay is mocked: no network."""
import os
import hashlib
import hmac
import json
from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

WEBHOOK_SECRET = "whsec_test_123"
KEY_SECRET = "key_secret_test_456"


@pytest.fixture()
def env(tmp_path, monkeypatch):
    from licensing import client, device, mailer, payments, server, tokens
    private, public = tokens.generate_keypair()
    monkeypatch.setattr(tokens, "public_keys", lambda: {"t1": public})
    for k, v in {
        "DEVVY_LICENSE_PRIVATE_KEY": private, "DEVVY_LICENSE_KEY_ID": "t1", "DEVVY_LICENSE_ADMIN_TOKEN": "a" * 32,
        "DEVVY_LICENSE_DB": str(tmp_path / "lic.db"), "DEVVY_DATA_DIR": str(tmp_path / "data"),
        "RAZORPAY_WEBHOOK_SECRET": WEBHOOK_SECRET, "RAZORPAY_KEY_SECRET": KEY_SECRET,
        "RZP_FOUNDER_PAGE_ID": "pl_FOUNDER1", "RZP_COFFEE_PAGE_ID": "pl_COFFEE1", "RZP_PRO_PLAN_ID": "plan_PRO1",
        "DEVVY_CLAIM_WAIT_SECONDS": "0",
    }.items():
        monkeypatch.setenv(k, v)
    monkeypatch.delenv("RAZORPAY_KEY_ID", raising=False)  # API fallback off unless a test turns it on
    for k in ("SMTP_HOST", "SMTP_FROM"):
        monkeypatch.delenv(k, raising=False)
    server._attempts.clear()
    sent = []
    monkeypatch.setattr(mailer, "send", lambda to, subject, body: sent.append((to, subject, body)) or True)
    state = {"device": "d" * 32}
    monkeypatch.setattr(device, "_cached", None)
    monkeypatch.setattr(client, "device_id", lambda: state["device"])
    monkeypatch.setattr(client, "build_info", lambda: {"version": "2.0.0", "released": date.today().isoformat()})

    srv = FastAPI()
    srv.include_router(server.router, prefix="/api")
    sc = TestClient(srv)

    async def fake_post(path, body, timeout=20):
        r = sc.post(f"/api/licensing{path}", json=body)
        if r.status_code >= 400:
            from fastapi import HTTPException
            raise HTTPException(r.status_code, r.json().get("detail"))
        return r.json()
    monkeypatch.setattr(client, "_post", fake_post)
    app = FastAPI()
    app.include_router(client.router, prefix="/api")
    return dict(sc=sc, cc=TestClient(app), sent=sent, server=server, payments=payments, client=client,
                admin={"Authorization": "Bearer " + "a" * 32})


_n = [0]


def hook(env, event, payload, event_id=None, secret=WEBHOOK_SECRET, signature=None):
    _n[0] += 1
    body = json.dumps({"entity": "event", "event": event, "payload": payload}).encode()
    sig = signature or hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return env["sc"].post("/api/licensing/razorpay/webhook", content=body, headers={
        "X-Razorpay-Signature": sig, "X-Razorpay-Event-Id": event_id or f"evt_{_n[0]}", "Content-Type": "application/json"})


def payment(pid, amount=9900, currency="USD", email="asha@example.com", notes=None, **extra):
    return {"payment": {"entity": {"id": pid, "entity": "payment", "amount": amount, "currency": currency, "status": "captured",
                                   "order_id": "order_" + pid[4:], "email": email, "contact": "+910000000000",
                                   "notes": notes if notes is not None else {"name": "Asha Rao"}, **extra}}}


def page_payment(pid, page, **kw):
    p = payment(pid, **kw)
    p["payment"]["entity"]["payment_page_id"] = page
    return p


def link_sig(link_id, ref, status, pid):
    return hmac.new(KEY_SECRET.encode(), f"{link_id}|{ref}|{status}|{pid}".encode(), hashlib.sha256).hexdigest()


def order_sig(order_id, pid):
    return hmac.new(KEY_SECRET.encode(), f"{order_id}|{pid}".encode(), hashlib.sha256).hexdigest()


def sub_sig(sid, pid):
    return hmac.new(KEY_SECRET.encode(), f"{pid}|{sid}".encode(), hashlib.sha256).hexdigest()


def claim(env, **params):
    return env["sc"].post("/api/licensing/claim", json=params)


def ts(d: date) -> int:
    return int(datetime(d.year, d.month, d.day, 12, tzinfo=timezone.utc).timestamp())


# ---------------------------------------------------------------- signature and idempotency

def test_webhook_rejects_bad_or_missing_signature(env):
    assert hook(env, "payment.captured", page_payment("pay_A1", "pl_FOUNDER1"), signature="00" * 32).status_code == 400
    assert hook(env, "payment.captured", page_payment("pay_A1", "pl_FOUNDER1"), secret="wrong").status_code == 400
    r = env["sc"].post("/api/licensing/razorpay/webhook", content=b"{}", headers={"Content-Type": "application/json"})
    assert r.status_code == 400
    assert env["sc"].get("/api/licensing/admin/payments", headers=env["admin"]).json() == []


def test_webhook_is_idempotent_on_event_and_payment(env):
    p = page_payment("pay_IDEM1", "pl_FOUNDER1")
    assert hook(env, "payment.captured", p, event_id="evt_same").json()["outcome"] == "founder:licensed"
    assert hook(env, "payment.captured", p, event_id="evt_same").json()["duplicate"] is True
    # Razorpay also sends order.paid for the same payment: a different event, same payment
    assert hook(env, "order.paid", p, event_id="evt_other").json()["outcome"] == "duplicate-payment"
    lics = env["sc"].get("/api/licensing/admin/licenses", headers=env["admin"]).json()
    assert len(lics) == 1 and len(env["sent"]) == 1


# ---------------------------------------------------------------- founder

def test_founder_payment_issues_a_licence_claimable_once(env):
    r = hook(env, "payment.captured", page_payment("pay_F1", "pl_FOUNDER1", notes={"name": "Asha Rao", "email": "asha@example.com"}))
    assert r.json()["outcome"] == "founder:licensed"
    lic = env["sc"].get("/api/licensing/admin/licenses", headers=env["admin"]).json()[0]
    assert lic["plan"] == "pro" and lic["kind"] == "one_time" and lic["expires_at"] is None
    assert lic["support_until"] >= (date.today() + timedelta(days=360)).isoformat()
    # emailed, with the key, in plain text
    to, subject, body = env["sent"][0]
    assert to == "asha@example.com" and "Founder" in subject and "DVY-" in body and "Enterprise licence" in body

    sig = order_sig("order_F1", "pay_F1")
    first = claim(env, razorpay_payment_id="pay_F1", razorpay_order_id="order_F1", razorpay_signature=sig)
    assert first.status_code == 200 and first.json()["status"] == "ok"
    key = first.json()["key"]
    assert key in body and first.json()["product"] == "founder"
    second = claim(env, razorpay_payment_id="pay_F1", razorpay_order_id="order_F1", razorpay_signature=sig).json()
    assert second["status"] == "claimed" and "key" not in second and second["key_hint"].endswith(key[-5:])
    # the key works in the app
    s = env["cc"].post("/api/license/activate", json={"key": key}).json()
    assert s["pro"] is True


def test_the_key_is_not_stored_in_clear(env, tmp_path):
    hook(env, "payment.captured", page_payment("pay_F2", "pl_FOUNDER1"))
    key = env["sent"][0][2].split("Your licence key:")[1].split()[0]
    raw = open(tmp_path / "lic.db", "rb").read()
    assert key.encode() not in raw and key.replace("-", "").encode() not in raw


def test_payment_link_founder_and_its_redirect_signature(env, monkeypatch):
    monkeypatch.setenv("RZP_FOUNDER_PAGE_ID", "plink_LINK1")
    p = payment("pay_L1")
    p["payment_link"] = {"entity": {"id": "plink_LINK1", "status": "paid", "reference_id": ""}}
    assert hook(env, "payment_link.paid", p).json()["outcome"] == "founder:licensed"
    good = link_sig("plink_LINK1", "", "paid", "pay_L1")
    assert claim(env, razorpay_payment_id="pay_L1", razorpay_payment_link_id="plink_LINK1", razorpay_payment_link_reference_id="",
                 razorpay_payment_link_status="paid", razorpay_signature=good).json()["status"] == "ok"


def test_product_note_is_the_fallback_and_amount_alone_decides_nothing(env):
    assert hook(env, "payment.captured", payment("pay_N1", notes={"Product": "founder"})).json()["outcome"] == "founder:licensed"
    # same amount as the Founder licence, but no page id and no note: kept for review, nothing issued
    assert hook(env, "payment.captured", payment("pay_N2", amount=9900)).json()["outcome"] == "unknown:unmatched"
    pays = {p["payment_id"]: p for p in env["sc"].get("/api/licensing/admin/payments", headers=env["admin"]).json()}
    assert pays["pay_N2"]["status"] == "unmatched" and pays["pay_N2"]["license_id"] is None
    # the admin resolves it
    r = env["sc"].post("/api/licensing/admin/payments/resolve", json={"payment_id": "pay_N2", "product": "founder"}, headers=env["admin"])
    assert r.json()["outcome"] == "founder:licensed"
    assert len(env["sc"].get("/api/licensing/admin/licenses", headers=env["admin"]).json()) == 2


# ---------------------------------------------------------------- coffee

def test_coffee_records_a_supporter_and_issues_no_licence(env):
    notes = {"name": "Ravi", "email": "ravi@example.com", "GitHub username": "ravi-dev", "Request link": "https://github.com/x/y/issues/7"}
    r = hook(env, "payment.captured", page_payment("pay_C1", "pl_COFFEE1", amount=50000, currency="INR", email="ravi@example.com", notes=notes))
    assert r.json()["outcome"] == "coffee:supporter"
    sup = env["sc"].get("/api/licensing/admin/supporters", headers=env["admin"]).json()
    assert sup[0]["github"] == "ravi-dev" and sup[0]["request_link"].endswith("/issues/7") and sup[0]["amount"] == 50000
    assert env["sc"].get("/api/licensing/admin/licenses", headers=env["admin"]).json() == []
    c = claim(env, razorpay_payment_id="pay_C1", razorpay_order_id="order_C1", razorpay_signature=order_sig("order_C1", "pay_C1")).json()
    assert c == {"status": "ok", "product": "coffee", "name": "Ravi"}
    assert "coffee" in env["sent"][0][1].lower() and "DVY-" not in env["sent"][0][2]


# ---------------------------------------------------------------- subscriptions

def sub_payload(sid, status, end: date, pid=None, email="mei@example.com"):
    p = {"subscription": {"entity": {"id": sid, "plan_id": "plan_PRO1", "status": status, "current_start": ts(end - timedelta(days=30)),
                                     "current_end": ts(end), "notes": {}, "customer_id": "cust_1"}}}
    if pid:
        p["payment"] = {"entity": {"id": pid, "amount": 500, "currency": "USD", "status": "captured", "email": email,
                                   "invoice_id": "inv_" + pid, "notes": {"name": "Mei"}}}
    return p


def test_subscription_lifecycle(env, monkeypatch):
    from licensing import server
    end1 = date.today() + timedelta(days=30)
    r = hook(env, "subscription.activated", sub_payload("sub_S1", "active", end1, pid="pay_S1"))
    assert r.json()["outcome"] == "subscription:issued"
    # payment.captured for the same charge does not create anything else
    pc = sub_payload("sub_S1", "active", end1, pid="pay_S1")
    assert hook(env, "payment.captured", {"payment": pc["payment"]}).json()["outcome"] in ("duplicate-payment", "subscription-payment")
    assert hook(env, "subscription.charged", sub_payload("sub_S1", "active", end1, pid="pay_S1")).json()["outcome"] == "subscription:extended"

    c = claim(env, razorpay_payment_id="pay_S1", razorpay_subscription_id="sub_S1", razorpay_signature=sub_sig("sub_S1", "pay_S1")).json()
    assert c["status"] == "ok" and c["product"] == "subscription"
    assert c["expires_at"] == (end1 + timedelta(days=3)).isoformat()  # paid period plus grace days
    assert env["cc"].post("/api/license/activate", json={"key": c["key"]}).json()["pro"] is True

    # next month's charge extends it
    end2 = end1 + timedelta(days=30)
    assert hook(env, "subscription.charged", sub_payload("sub_S1", "active", end2, pid="pay_S2")).json()["outcome"] == "subscription:extended"
    subs = env["sc"].get("/api/licensing/admin/subscriptions", headers=env["admin"]).json()
    assert subs[0]["paid_until"] == end2.isoformat() and subs[0]["expires_at"] == (end2 + timedelta(days=3)).isoformat()

    # cancelled: lapses at the end of the paid period, not before
    assert hook(env, "subscription.cancelled", sub_payload("sub_S1", "cancelled", end2)).json()["outcome"].startswith("subscription-cancelled")
    assert env["cc"].post("/api/license/refresh").json()["pro"] is True

    # after that date the refresh reports it expired and the app drops Pro
    monkeypatch.setattr(server, "date", _FakeDate.at(end2 + timedelta(days=1)))
    s = env["cc"].post("/api/license/refresh").json()
    assert s["pro"] is False and "subscription ended" in s["reason"]
    assert env["sc"].post("/api/licensing/devices", json={"key": c["key"]}).json()["expired"] is True


def test_halted_subscription_expires_and_a_later_charge_restores_it(env, monkeypatch):
    from licensing import server
    end1 = date.today() + timedelta(days=10)
    hook(env, "subscription.activated", sub_payload("sub_H1", "active", end1, pid="pay_H1"))
    key = claim(env, razorpay_payment_id="pay_H1", razorpay_subscription_id="sub_H1", razorpay_signature=sub_sig("sub_H1", "pay_H1")).json()["key"]
    env["cc"].post("/api/license/activate", json={"key": key})
    hook(env, "subscription.halted", sub_payload("sub_H1", "halted", end1))
    monkeypatch.setattr(server, "date", _FakeDate.at(end1 + timedelta(days=1)))
    assert env["cc"].post("/api/license/refresh").json()["pro"] is False
    hook(env, "subscription.charged", sub_payload("sub_H1", "active", end1 + timedelta(days=40), pid="pay_H2"))
    assert env["cc"].post("/api/license/refresh").json()["pro"] is True


def test_one_time_licences_never_lapse(env, monkeypatch):
    from licensing import server
    hook(env, "payment.captured", page_payment("pay_P1", "pl_FOUNDER1"))
    key = claim(env, razorpay_payment_id="pay_P1", razorpay_order_id="order_P1", razorpay_signature=order_sig("order_P1", "pay_P1")).json()["key"]
    env["cc"].post("/api/license/activate", json={"key": key})
    monkeypatch.setattr(server, "date", _FakeDate.at(date.today() + timedelta(days=3650)))
    assert env["cc"].post("/api/license/refresh").json()["pro"] is True


# ---------------------------------------------------------------- refunds

def test_full_refund_revokes_partial_does_not(env):
    hook(env, "payment.captured", page_payment("pay_R1", "pl_FOUNDER1"))
    key = claim(env, razorpay_payment_id="pay_R1", razorpay_order_id="order_R1", razorpay_signature=order_sig("order_R1", "pay_R1")).json()["key"]
    env["cc"].post("/api/license/activate", json={"key": key})
    partial = {"refund": {"entity": {"id": "rfnd_1", "payment_id": "pay_R1", "amount": 1000}},
               "payment": {"entity": {"id": "pay_R1", "amount": 9900, "amount_refunded": 1000, "refund_status": "partial"}}}
    assert hook(env, "refund.processed", partial).json()["outcome"] == "partial-refund"
    assert env["cc"].post("/api/license/refresh").json()["pro"] is True
    full = {"refund": {"entity": {"id": "rfnd_2", "payment_id": "pay_R1", "amount": 8900}},
            "payment": {"entity": {"id": "pay_R1", "amount": 9900, "amount_refunded": 9900, "refund_status": "full"}}}
    assert hook(env, "refund.processed", full).json()["outcome"] == "refund:revoked"
    s = env["cc"].post("/api/license/refresh").json()
    assert s["pro"] is False and "revoked" in s["reason"]


def test_refund_before_claim_wipes_the_pending_key(env):
    hook(env, "payment.captured", page_payment("pay_R2", "pl_FOUNDER1"))
    hook(env, "refund.processed", {"refund": {"entity": {"id": "rfnd_3", "payment_id": "pay_R2", "amount": 9900}},
                                   "payment": {"entity": {"id": "pay_R2", "amount": 9900, "amount_refunded": 9900}}})
    c = claim(env, razorpay_payment_id="pay_R2", razorpay_order_id="order_R2", razorpay_signature=order_sig("order_R2", "pay_R2")).json()
    assert c["status"] == "revoked" and "key" not in c


# ---------------------------------------------------------------- claim

def test_claim_with_a_bad_signature_is_rejected(env):
    hook(env, "payment.captured", page_payment("pay_B1", "pl_FOUNDER1"))
    r = claim(env, razorpay_payment_id="pay_B1", razorpay_order_id="order_B1", razorpay_signature="ab" * 32)
    assert r.status_code == 400
    # a signature for another payment does not work either
    r = claim(env, razorpay_payment_id="pay_B1", razorpay_order_id="order_B1", razorpay_signature=order_sig("order_X", "pay_B1"))
    assert r.status_code == 400
    # the key is still there for the real buyer
    assert claim(env, razorpay_payment_id="pay_B1", razorpay_order_id="order_B1", razorpay_signature=order_sig("order_B1", "pay_B1")).json()["status"] == "ok"


def test_claim_without_signature_needs_the_buyers_email(env):
    hook(env, "payment.captured", page_payment("pay_E1", "pl_FOUNDER1", email="lee@example.com"))
    r = claim(env, razorpay_payment_id="pay_E1")
    assert r.status_code == 401 and r.json()["status"] == "email_required"
    assert claim(env, razorpay_payment_id="pay_E1", email="someone@else.com").status_code == 403
    r = claim(env, razorpay_payment_id="pay_E1", email="Lee@Example.com")
    assert r.status_code == 200 and r.json()["status"] == "ok"


def test_claim_before_the_webhook_is_pending_then_ok(env):
    sig = order_sig("order_W1", "pay_W1")
    r = claim(env, razorpay_payment_id="pay_W1", razorpay_order_id="order_W1", razorpay_signature=sig)
    assert r.status_code == 202 and r.json()["status"] == "pending"
    hook(env, "payment.captured", page_payment("pay_W1", "pl_FOUNDER1"))
    assert claim(env, razorpay_payment_id="pay_W1", razorpay_order_id="order_W1", razorpay_signature=sig).json()["status"] == "ok"


def test_claim_waits_briefly_for_the_webhook(env, monkeypatch):
    import asyncio
    monkeypatch.setenv("DEVVY_CLAIM_WAIT_SECONDS", "3")
    payments = env["payments"]
    real_sleep = asyncio.sleep
    calls = {"n": 0}

    async def sleep_then_webhook(s):
        calls["n"] += 1
        if calls["n"] == 2:  # the webhook lands while the claim is waiting
            hook(env, "payment.captured", page_payment("pay_W2", "pl_FOUNDER1"))
        await real_sleep(0)
    monkeypatch.setattr(payments.asyncio, "sleep", sleep_then_webhook)
    r = claim(env, razorpay_payment_id="pay_W2", razorpay_order_id="order_W2", razorpay_signature=order_sig("order_W2", "pay_W2"))
    assert r.json()["status"] == "ok" and calls["n"] >= 2


def test_claim_fetches_from_razorpay_when_the_webhook_is_missing(env, monkeypatch):
    from services import razorpay_service
    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_x")
    fetched = []

    def api_get(path, params=None, timeout=10):
        fetched.append(path)
        if path == "/payments/pay_API1":
            return {"id": "pay_API1", "amount": 9900, "currency": "USD", "status": "captured", "order_id": "order_API1",
                    "email": "kim@example.com", "notes": {"name": "Kim"}}
        if path == "/orders/order_API1":
            return {"id": "order_API1", "payment_page_id": "pl_FOUNDER1", "notes": {}}
        raise AssertionError(path)
    monkeypatch.setattr(razorpay_service, "api_get", api_get)
    r = claim(env, razorpay_payment_id="pay_API1", razorpay_order_id="order_API1", razorpay_signature=order_sig("order_API1", "pay_API1"))
    assert r.json()["status"] == "ok" and r.json()["product"] == "founder"
    assert fetched == ["/payments/pay_API1", "/orders/order_API1"]
    # and the webhook arriving later changes nothing
    assert hook(env, "payment.captured", page_payment("pay_API1", "pl_FOUNDER1")).json()["outcome"] == "duplicate-payment"


def test_admin_payment_routes_need_the_admin_token(env):
    for path in ("/api/licensing/admin/payments", "/api/licensing/admin/supporters", "/api/licensing/admin/subscriptions"):
        assert env["sc"].get(path).status_code == 401


def test_standalone_licence_app_serves_only_licensing():
    from licensing.app import app
    c = TestClient(app)
    assert c.get("/api/licensing/health").json()["ok"] is True
    assert c.get("/api/studio/capabilities").status_code == 404


class _FakeDate(date):
    _today = None

    @classmethod
    def at(cls, d: date):
        return type("FakeDate", (cls,), {"_today": d})

    @classmethod
    def today(cls):
        return cls._today


def test_old_subscribe_link_starts_no_subscription_and_goes_to_pricing(env, monkeypatch):
    from services import razorpay_service
    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_x")
    made = []
    monkeypatch.setattr(razorpay_service, "api_post", lambda path, data, timeout=15: made.append((path, data)) or {"id": "sub_NEW", "short_url": "https://rzp.io/i/abc"})
    r = env["sc"].get("/api/licensing/subscribe", follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "https://thedevvy.com/contribute/"
    assert made == []


def test_pro_checkout_is_gone(env):
    assert env["sc"].post("/api/licensing/checkout/order", json={"name": "A", "email": "a@example.com"}).status_code in (404, 405)
    assert env["sc"].post("/api/licensing/checkout/verify", json={}).status_code in (404, 405)


def test_other_products_on_the_same_razorpay_account_are_ignored(env):
    # Webhooks are per account: a payment from another product's page reaches us too.
    r = hook(env, "payment.captured", page_payment("pay_T1", "pl_OTHERPRODUCT", email="buyer@example.com"))
    assert r.json()["outcome"] == "unknown:unmatched"
    pays = {p["payment_id"]: p for p in env["sc"].get("/api/licensing/admin/payments", headers=env["admin"]).json()}
    assert pays["pay_T1"]["license_id"] is None and not pays["pay_T1"]["email"] and not pays["pay_T1"]["name"]
    # A subscription on another plan, even one called "Pro", is not Devvy Pro.
    other = sub_payload("sub_T1", "active", date.today() + timedelta(days=30), pid="pay_T2")
    other["subscription"]["entity"].update(plan_id="plan_OTHER", notes={"product": "Other app Pro"})
    assert hook(env, "subscription.charged", other).json()["outcome"].startswith("other-plan")
    assert env["sc"].get("/api/licensing/admin/licenses", headers=env["admin"]).json() == []


def test_licence_server_makes_its_own_secrets_once(tmp_path, monkeypatch):
    from licensing import selfkeys, tokens
    for k in ("DEVVY_LICENSE_PRIVATE_KEY", "DEVVY_LICENSE_KEY_ID", "DEVVY_LICENSE_ADMIN_TOKEN", "DEVVY_PAYMENTS_SECRET",
              "DEVVY_LICENSE_SELF_PUBLIC", "RZP_FOUNDER_PAGE_ID", "RZP_COFFEE_PAGE_ID"):
        monkeypatch.delenv(k, raising=False)
    selfkeys.ensure(str(tmp_path))
    first = {k: os.environ[k] for k in ("DEVVY_LICENSE_PRIVATE_KEY", "DEVVY_LICENSE_ADMIN_TOKEN", "DEVVY_PAYMENTS_SECRET")}
    assert all(first.values()) and os.environ["RZP_FOUNDER_PAGE_ID"].startswith("pl_")
    pub = selfkeys.current_public()
    assert tokens.public_keys()[pub["kid"]] == pub["public_key"]  # the server trusts its own key
    token = tokens.sign({"x": 1}, first["DEVVY_LICENSE_PRIVATE_KEY"], pub["kid"])
    assert tokens.verify(token)["x"] == 1
    # a restart reads the same secrets back
    for k in first:
        monkeypatch.delenv(k)
    selfkeys.ensure(str(tmp_path))
    assert {k: os.environ[k] for k in first} == first
    assert oct((tmp_path / "server-secrets.json").stat().st_mode & 0o777) == "0o600"
