"""End-to-end tests of the licence system: server, on-device client, and the attacks it must stop."""
import json
import os
from datetime import date

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient


@pytest.fixture()
def env(tmp_path, monkeypatch):
    from licensing import client, device, keys, policy, server, tokens
    private, public = tokens.generate_keypair()
    monkeypatch.setattr(tokens, "public_keys", lambda: {"t1": public})
    monkeypatch.setenv("DEVVY_LICENSE_PRIVATE_KEY", private)
    monkeypatch.setenv("DEVVY_LICENSE_KEY_ID", "t1")
    monkeypatch.setenv("DEVVY_LICENSE_ADMIN_TOKEN", "a" * 32)
    monkeypatch.setenv("DEVVY_LICENSE_DB", str(tmp_path / "lic.db"))
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path / "data"))
    server._attempts.clear()
    state = {"device": "d" * 32}
    monkeypatch.setattr(device, "_cached", None)
    monkeypatch.setattr(client, "device_id", lambda: state["device"])
    monkeypatch.setattr(client, "build_info", lambda: {"version": "2.0.0", "released": state.get("released", date.today().isoformat())})

    srv = FastAPI(); srv.include_router(server.router, prefix="/api")
    sc = TestClient(srv)

    async def fake_post(path, body, timeout=20):
        r = sc.post(f"/api/licensing{path}", json=body)
        if r.status_code >= 400:
            from fastapi import HTTPException
            raise HTTPException(r.status_code, r.json().get("detail"))
        return r.json()
    monkeypatch.setattr(client, "_post", fake_post)

    app = FastAPI(); app.middleware("http")(client.enforce); app.include_router(client.router, prefix="/api")

    @app.post("/api/studio/media/trim")
    async def heavy_route():
        return {"ok": True}

    @app.post("/api/studio/ocr/image")
    async def ocr_route():
        return {"ok": True}

    @app.post("/api/studio/batch/run")
    async def batch_route():
        return {"ok": True}

    @app.post("/api/studio/ai/draft")
    async def ai_route():
        return {"ok": True}

    @app.get("/api/workspaces/list")
    async def enterprise_route():
        return {"ok": True}

    @app.get("/api/favorites/list")
    async def free_route():
        return {"ok": True}

    admin = {"Authorization": "Bearer " + "a" * 32}
    return dict(sc=sc, cc=TestClient(app), admin=admin, state=state, tokens=tokens, keys=keys, client=client, server=server, policy=policy, private=private)


def issue(env, **kw):
    r = env["sc"].post("/api/licensing/admin/issue", json={"name": "Asha Rao", "email": "asha@example.com", **kw}, headers=env["admin"])
    assert r.status_code == 200, r.text
    return r.json()


def test_free_by_default_and_only_ai_routes_need_a_licence(env):
    s = env["cc"].get("/api/license/status").json()
    assert s["plan"] == "community" and s["pro"] is False
    assert env["cc"].post("/api/studio/batch/run").status_code == 200       # automation is free
    r = env["cc"].post("/api/studio/ai/draft")
    assert r.status_code == 402 and r.json()["code"] == "enterprise_required" and "Enterprise" in r.json()["detail"]
    assert "Pro" not in r.json()["detail"]
    assert env["cc"].get("/api/favorites/list").status_code == 200


def test_heavy_tools_are_free_without_a_licence(env):
    s = env["cc"].get("/api/license/status").json()
    assert s["plan"] == "community"
    assert env["cc"].post("/api/studio/media/trim").status_code == 200
    assert env["cc"].post("/api/studio/ocr/image").status_code == 200
    pol = env["policy"]
    for path in ("/studio/media/trim", "/studio/ocr/image", "/studio/office/to-pdf", "/studio/image/remove-bg",
                 "/studio/pdf/compress", "/studio/latex/render", "/studio/html/to-pdf"):
        assert pol.route_plan(path) == "community", path
    view = pol.public_view()
    assert view["all_backend_modes"] is False and view["modes"] == [] and view["tools"] == [] and view["categories"] == []
    assert view["features"]["new-tools"]["plan"] == "community"  # no early-access window
    for gone in ("backend-tools", "office-link"):
        assert gone not in view["features"]
    assert sorted(pol.bundled()["pro"]["routes"]) == ["/studio/ai"]


def test_activate_unlocks_pro_and_then_needs_no_network(env, monkeypatch):
    lic = issue(env)
    assert lic["key"].startswith("DVY-") and lic["max_devices"] == 3
    r = env["cc"].post("/api/license/activate", json={"key": lic["key"].lower().replace("-", " ")})
    assert r.status_code == 200 and r.json()["pro"] is True
    assert r.json()["licence"]["name"] == "Asha Rao"

    async def offline(*a, **k):
        import httpx
        raise httpx.ConnectError("offline")
    monkeypatch.setattr(env["client"], "_post", offline)
    assert env["client"].evaluate()["pro"] is True          # verified locally, forever
    assert env["cc"].post("/api/studio/ai/draft").status_code == 200
    assert env["cc"].get("/api/license/status").json()["pro"] is True


def test_key_is_stored_only_as_a_hash(env):
    lic = issue(env)
    raw = open(os.environ["DEVVY_LICENSE_DB"], "rb").read()
    assert lic["key"].encode() not in raw and lic["key"].replace("-", "").encode() not in raw


def test_tampered_token_is_rejected(env):
    lic = issue(env)
    env["cc"].post("/api/license/activate", json={"key": lic["key"]})
    f = os.path.join(os.environ["DEVVY_DATA_DIR"], "license.token")
    body, sig = open(f).read().split(".")
    payload = json.loads(env["tokens"].unb64u(body))
    payload["support_until"] = "2099-01-01"; payload["max_devices"] = 999
    forged = env["tokens"].b64u(json.dumps(payload, separators=(",", ":"), sort_keys=True).encode()) + "." + sig
    open(f, "w").write(forged)
    s = env["client"].evaluate()
    assert s["pro"] is False and "altered" in s["reason"]


def test_token_signed_with_another_key_is_rejected(env):
    other_private, _ = env["tokens"].generate_keypair()
    fake = env["tokens"].sign({"v": 1, "typ": "activation", "plan": "pro", "device": "d" * 32, "support_until": "2099-01-01"}, other_private, "t1")
    assert env["client"].evaluate(fake)["pro"] is False
    unknown = env["tokens"].sign({"v": 1, "typ": "activation", "plan": "pro", "device": "d" * 32, "support_until": "2099-01-01"}, other_private, "evil")
    assert env["client"].evaluate(unknown)["pro"] is False


def test_copying_the_licence_file_to_another_machine_does_not_work(env):
    lic = issue(env)
    env["cc"].post("/api/license/activate", json={"key": lic["key"]})
    token = open(os.path.join(os.environ["DEVVY_DATA_DIR"], "license.token")).read()
    env["state"]["device"] = "e" * 32
    s = env["client"].evaluate(token)
    assert s["pro"] is False and "different computer" in s["reason"]


def test_device_limit_and_release(env):
    lic = issue(env, max_devices=2)
    for d in ("1", "2"):
        env["state"]["device"] = d * 32
        assert env["cc"].post("/api/license/activate", json={"key": lic["key"]}).status_code == 200
    env["state"]["device"] = "3" * 32
    r = env["cc"].post("/api/license/activate", json={"key": lic["key"]})
    assert r.status_code == 409 and "2 of 2" in r.json()["detail"]
    # activating again on an existing device does not use another seat
    env["state"]["device"] = "1" * 32
    assert env["cc"].post("/api/license/activate", json={"key": lic["key"]}).status_code == 200
    # release that device, then the third one fits
    assert env["cc"].post("/api/license/deactivate").json()["pro"] is False
    env["state"]["device"] = "3" * 32
    assert env["cc"].post("/api/license/activate", json={"key": lic["key"]}).json()["pro"] is True


def test_bad_keys(env):
    assert env["cc"].post("/api/license/activate", json={"key": "PRO-anything"}).status_code == 400
    assert env["cc"].post("/api/license/activate", json={"key": "DVY-00000-00000-00000-00000-00000"}).status_code == 400  # checksum
    unknown = env["keys"].generate()
    assert env["cc"].post("/api/license/activate", json={"key": unknown}).status_code == 404


def test_revocation_is_picked_up_when_online_and_only_then(env):
    lic = issue(env)
    env["cc"].post("/api/license/activate", json={"key": lic["key"]})
    assert env["sc"].post("/api/licensing/admin/revoke", json={"license_id": lic["id"], "reason": "refund"}, headers=env["admin"]).status_code == 200
    assert env["client"].evaluate()["pro"] is True            # not yet seen: device has been offline
    s = env["cc"].post("/api/license/refresh").json()         # goes online
    assert s["pro"] is False and "revoked" in s["reason"]
    assert env["cc"].post("/api/license/activate", json={"key": lic["key"]}).status_code == 403


def test_perpetual_for_covered_versions_and_renewal_unlocks_newer_ones(env):
    lic = issue(env, support_months=12)
    env["cc"].post("/api/license/activate", json={"key": lic["key"]})
    # a build released years later, after support ended
    env["state"]["released"] = "2031-01-01"
    s = env["client"].evaluate()
    assert s["pro"] is False and "Renew support" in s["reason"] and s["activated"] is True
    # the build they bought stays unlocked no matter what the clock says
    env["state"]["released"] = date.today().isoformat()
    assert env["client"].evaluate()["pro"] is True
    # renewing support, then refreshing once online, unlocks newer builds
    r = env["sc"].post("/api/licensing/admin/renew-support", json={"license_id": lic["id"], "months": 120}, headers=env["admin"])
    assert r.status_code == 200
    env["state"]["released"] = "2031-01-01"
    assert env["cc"].post("/api/license/refresh").json()["pro"] is True


def test_admin_routes_need_the_admin_token(env):
    assert env["sc"].post("/api/licensing/admin/issue", json={"name": "x", "email": "x@example.com"}).status_code == 401
    assert env["sc"].post("/api/licensing/admin/issue", json={"name": "x", "email": "x@example.com"}, headers={"Authorization": "Bearer wrong"}).status_code == 401
    assert env["sc"].get("/api/licensing/admin/licenses").status_code == 401


def test_key_guessing_is_throttled(env):
    codes = [env["sc"].post("/api/licensing/activate", json={"key": env["keys"].generate(), "device_id": "f" * 32}).status_code for _ in range(25)]
    assert 429 in codes and codes[0] == 404


def test_signed_policy_can_change_what_is_paid_but_an_edited_one_cannot(env, tmp_path, monkeypatch):
    newer = {**env["policy"].bundled(), "version": 99, "pro": {"categories": [], "tools": ["only-this"], "modes": [], "all_backend_modes": False, "routes": []}}
    token = env["tokens"].sign({"v": 1, "typ": "policy", "policy": newer}, env["private"], "t1")
    assert env["policy"].accept_signed(token) is True
    assert env["policy"].current()["pro"]["tools"] == ["only-this"]
    assert env["cc"].post("/api/studio/ai/draft").status_code == 200        # no longer a licensed route
    # hand-edited cache file: ignored, bundled policy applies again
    f = os.path.join(os.environ["DEVVY_DATA_DIR"], "policy.token")
    open(f, "w").write(token[:-6] + "AAAAAA")
    assert env["policy"].current()["version"] == env["policy"].bundled()["version"]


def test_one_licence_per_paid_order(env):
    a = env["server"].issue_license("A", "a@example.com", order_id="order_1")
    assert a["key"]
    from fastapi import HTTPException
    with pytest.raises(HTTPException):
        env["server"].issue_license("A", "a@example.com", order_id="order_1")


FREE = ("batch", "tool-builder", "split-view", "pinned-tabs", "device-sync", "tool-access", "mcp", "new-tools", "tool-requests", "early-builds")
AI = ("ai-authoring", "workflow-ai")
COMPANY = ("workspaces", "org-tools", "custom-tools", "white-label", "governance", "sso", "audit", "priority-support")


def test_plans_free_and_enterprise(env):
    pol = env["policy"]
    bundled = pol.bundled()
    assert bundled["version"] >= 8
    # No feature is sold as Pro any more
    assert all(f["plan"] in ("community", "enterprise") for f in bundled["features"].values())
    view = pol.public_view()
    for f in FREE:
        assert view["features"][f]["plan"] == "community", f
    for f in AI + COMPANY:
        assert view["features"][f]["plan"] == "enterprise", f
    assert sorted(view["legacy_pro"]) == sorted(AI)
    # Routes: everything free but the AI routes and company routes; the MCP route is free
    assert pol.route_plan("/favorites/list") == "community"
    assert pol.route_plan("/grpc/call") == "community" and pol.route_plan("/docker/containers") == "community"
    assert pol.route_plan("/studio/media/trim") == "community" and pol.route_plan("/studio/batch/run") == "community"
    assert pol.route_plan("/mcp") == "community" and pol.route_plan("/mcp/tools") == "community"
    assert pol.route_plan("/studio/ai/draft") == "pro"          # legacy Pro or Enterprise
    assert pol.route_plan("/workspaces/list") == "enterprise"
    assert bundled["pro"]["tools"] == [] and bundled["pro"]["categories"] == []
    # Features by plan
    assert set(pol.features_for("community")) == set(FREE)
    assert set(pol.features_for("pro")) == set(FREE) | set(AI)
    assert set(pol.features_for("enterprise")) == set(FREE) | set(AI) | set(COMPANY)


def test_no_free_feature_is_locked_with_an_empty_licence(env):
    s = env["cc"].get("/api/license/status").json()
    assert s["plan"] == "community" and s["activated"] is False and s["enterprise"] is False
    for f in FREE:
        assert f in s["features"], f
    for f in AI + COMPANY:
        assert f not in s["features"], f
    assert env["cc"].post("/api/studio/batch/run").status_code == 200
    assert env["cc"].post("/api/studio/media/trim").status_code == 200
    assert env["cc"].get("/api/workspaces/list").json()["code"] == "enterprise_required"


def test_ai_routes_refuse_without_enterprise_and_allow_legacy_pro_and_enterprise(env):
    assert env["cc"].post("/api/studio/ai/draft").status_code == 402

    # A Pro licence bought before Pro was retired keeps the AI features, not the company ones
    pro = issue(env, plan="pro")
    env["cc"].post("/api/license/activate", json={"key": pro["key"]})
    s = env["cc"].get("/api/license/status").json()
    assert s["plan"] == "pro" and s["pro"] is True and s["enterprise"] is False
    assert set(AI) <= set(s["features"]) and set(FREE) <= set(s["features"])
    assert not set(COMPANY) & set(s["features"])
    assert env["cc"].post("/api/studio/ai/draft").status_code == 200
    r = env["cc"].get("/api/workspaces/list")
    assert r.status_code == 402 and r.json()["plan"] == "enterprise"
    env["cc"].post("/api/license/deactivate")
    assert env["cc"].post("/api/studio/ai/draft").status_code == 402

    # Enterprise has everything
    ent = issue(env, plan="enterprise")
    env["cc"].post("/api/license/activate", json={"key": ent["key"]})
    s = env["cc"].get("/api/license/status").json()
    assert s["plan"] == "enterprise" and s["pro"] is True and s["enterprise"] is True
    assert set(AI) | set(COMPANY) | set(FREE) <= set(s["features"])
    assert env["cc"].post("/api/studio/ai/draft").status_code == 200
    assert env["cc"].get("/api/workspaces/list").status_code == 200


def test_legacy_pro_keeps_ai_only_while_its_support_covers_the_build(env):
    pro = issue(env, plan="pro", support_months=0)
    env["cc"].post("/api/license/activate", json={"key": pro["key"]})
    assert env["cc"].post("/api/studio/ai/draft").status_code == 200       # released today, support until today
    env["state"]["released"] = "2999-01-01"
    s = env["cc"].get("/api/license/status").json()
    assert s["plan"] == "community" and "ai-authoring" not in s["features"] and "batch" in s["features"]
    assert env["cc"].post("/api/studio/ai/draft").status_code == 402
    assert env["cc"].post("/api/studio/batch/run").status_code == 200      # free features stay


def test_admin_issues_enterprise_by_default(env):
    assert issue(env)["plan"] == "enterprise"


def test_signed_policy_for_older_engines_keeps_legacy_pro_ai(env):
    pol = env["policy"]
    old = pol.for_older_engines()
    assert old["version"] == pol.bundled()["version"]
    for f in AI:
        assert old["features"][f]["plan"] == "pro"     # what an older engine reads as "Pro or Enterprise"
    for f in FREE:
        assert old["features"][f]["plan"] == "community"
    assert "/mcp" not in old["enterprise"]["routes"] and "/studio/batch" not in old["pro"]["routes"]
    # An older engine's own rules (plans only, no legacy_pro) then give Free everything free and Pro the AI
    have = {"community": 0, "pro": 1, "enterprise": 2}
    older = lambda plan: sorted(k for k, f in old["features"].items() if have.get(f["plan"], 0) <= have[plan])
    assert set(FREE) <= set(older("community")) and not set(AI) & set(older("community"))
    assert set(AI) <= set(older("pro"))
    # The licence server signs that form; this engine keeps its bundled policy (same version)
    lic = issue(env, plan="pro")
    raw = env["sc"].post("/api/licensing/activate", json={"key": lic["key"], "device_id": "e" * 32}).json()
    signed = env["tokens"].verify(raw["policy"])["policy"]
    assert signed["features"]["ai-authoring"]["plan"] == "pro"
    assert pol.accept_signed(raw["policy"]) is False
    assert pol.current()["features"]["ai-authoring"]["plan"] == "enterprise"


def test_unknown_plans_cannot_be_issued(env):
    r = env["sc"].post("/api/licensing/admin/issue", json={"name": "X", "email": "x@example.com", "plan": "community"}, headers=env["admin"])
    assert r.status_code == 422


def test_activation_says_whether_it_is_a_subscription_and_when_it_ends(env):
    from datetime import timedelta
    ends = (date.today() + timedelta(days=30)).isoformat()
    sub = env["server"].issue_license("Sub Scriber", "s@example.com", kind="subscription", expires_at=ends)
    raw = env["sc"].post("/api/licensing/activate", json={"key": sub["key"], "device_id": "e" * 32})
    assert raw.json()["kind"] == "subscription" and raw.json()["expires_at"] == ends
    refreshed = env["sc"].post("/api/licensing/refresh", json={"token": raw.json()["token"]}).json()
    assert refreshed["kind"] == "subscription" and refreshed["expires_at"] == ends
    assert env["tokens"].verify(refreshed["token"])["kind"] == "subscription"

    r = env["cc"].post("/api/license/activate", json={"key": sub["key"]})
    assert r.status_code == 200
    licence = r.json()["licence"]
    assert licence["kind"] == "subscription" and licence["expires_at"] == ends
    assert env["cc"].get("/api/license/status").json()["licence"]["kind"] == "subscription"

    one = issue(env)
    env["state"]["device"] = "f" * 32
    licence = env["cc"].post("/api/license/activate", json={"key": one["key"]}).json()["licence"]
    assert licence["kind"] == "one_time" and licence["expires_at"] is None


def test_edition_without_licensing_is_enterprise_and_never_calls_the_licence_server(env, monkeypatch):
    calls = []

    async def no_server(*a, **k):
        calls.append(a)
        raise AssertionError("an edition without licensing must not call the licence server")
    monkeypatch.setattr(env["client"], "_post", no_server)
    monkeypatch.setenv("DEVVY_EDITION_UNLOCKED", "1")
    s = env["cc"].get("/api/license/status").json()
    assert s["plan"] == "enterprise" and s["pro"] is True and s["enterprise"] is True and s["edition"] is True
    assert set(env["policy"].features_for("enterprise")) <= set(s["features"]) and "ai-authoring" in s["features"] and "audit" in s["features"]
    # Every licensed route answers, AI and Enterprise
    assert env["cc"].post("/api/studio/ai/draft").status_code == 200
    assert env["cc"].get("/api/workspaces/list").status_code == 200
    # No activation, release or refresh: nothing reaches the licence server
    assert env["cc"].post("/api/license/activate", json={"key": "DVY-AAAAA-AAAAA-AAAAA-AAAAA-AAAAA"}).status_code == 409
    assert env["cc"].post("/api/license/deactivate").status_code == 409
    assert env["cc"].post("/api/license/refresh").status_code == 200
    assert calls == []


def test_edition_unlock_is_only_the_exact_launch_switch(env, monkeypatch):
    for value in ("", "0", "true", "yes", "1 "):
        monkeypatch.setenv("DEVVY_EDITION_UNLOCKED", value)
        assert env["client"].evaluate()["plan"] == "community", value
    monkeypatch.delenv("DEVVY_EDITION_UNLOCKED", raising=False)
    # A request cannot turn it on: no header, query or body is read for it.
    r = env["cc"].get("/api/license/status?DEVVY_EDITION_UNLOCKED=1", headers={"DEVVY_EDITION_UNLOCKED": "1"})
    assert r.json()["plan"] == "community"
    assert env["cc"].post("/api/studio/ai/draft").status_code == 402


def test_the_open_source_line_never_contacts_the_licence_server(monkeypatch):
    """DEVVY_LINE=oss (the open-source VS Code extension's engine): no request leaves, and the
    Enterprise answer names no website."""
    import asyncio

    from fastapi import HTTPException
    from licensing import client

    def no_network(*a, **k):
        raise AssertionError("the open-source line opened a connection to the licence server")

    monkeypatch.setattr(client.httpx, "AsyncClient", no_network)
    monkeypatch.setenv("DEVVY_LINE", "oss")
    assert client.oss_line()
    with pytest.raises(HTTPException) as e:
        asyncio.run(client._post("/activate", {"key": "x"}))
    assert e.value.status_code == 409 and "commercial desktop edition" in e.value.detail

    monkeypatch.setenv("DEVVY_LINE", "commercial")
    assert not client.oss_line()
    monkeypatch.delenv("DEVVY_LINE")
    assert not client.oss_line()


def test_the_open_source_line_allows_no_website_to_pair(monkeypatch):
    import pairing

    monkeypatch.delenv("DEVVY_PAIR_ORIGINS", raising=False)
    monkeypatch.delenv("DEVVY_LINE", raising=False)
    assert pairing.allowed_origins() == frozenset(pairing.DEFAULT_ORIGINS)
    monkeypatch.setenv("DEVVY_LINE", "oss")
    assert pairing.allowed_origins() == frozenset()
