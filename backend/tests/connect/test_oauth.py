"""The sign-in flow end to end against a fake authorisation server."""
from urllib.parse import parse_qs, urlparse

import pytest

from conftest import connect
from connectors.base import AuthError, BadRequest, NotFound

pytestmark = pytest.mark.anyio


async def test_google_sign_in_with_pkce_and_state(env, cloud):
    flow = env.oauth.start("google")
    q = {k: v[0] for k, v in parse_qs(urlparse(flow["auth_url"]).query).items()}
    assert flow["auth_url"].startswith("https://accounts.google.com/o/oauth2/v2/auth?")
    assert q["redirect_uri"] == "http://127.0.0.1:8001/api/connect/google/callback"
    assert q["scope"] == "https://www.googleapis.com/auth/drive.file" and q["access_type"] == "offline"
    assert q["code_challenge_method"] == "S256" and len(q["code_challenge"]) == 43 and q["state"] == flow["state"]
    assert env.oauth.flow(flow["state"])["status"] == "pending"

    account = await env.oauth.complete("google", {"code": cloud.authorize(flow["auth_url"]), "state": flow["state"]})
    assert account["id"] == "google:perm-ann" and account["email"] == "ann@gmail.test" and account["storage"] == "encrypted-file"
    exchange = cloud.token_calls[0]
    assert exchange["grant_type"] == "authorization_code" and exchange["client_secret"] == "g-secret" and len(exchange["code_verifier"]) >= 43
    assert env.oauth.flow(flow["state"]) == {"status": "done", "error": None, "account_id": "google:perm-ann", "provider": "google"}
    # The refresh token is in the keychain only: not in accounts.json, not in the account entry.
    refresh = env.secrets.get("refresh:google:perm-ann")
    assert refresh in cloud.refresh
    on_disk = "".join(p.read_text(errors="ignore") for p in (env.tmp / "connect").rglob("*") if p.is_file())
    assert refresh not in on_disk and refresh not in str(account) and "access-" not in on_disk


async def test_state_mismatch_is_refused(env, cloud):
    flow = env.oauth.start("google")
    code = cloud.authorize(flow["auth_url"])
    with pytest.raises(BadRequest, match="not started by this app"):
        await env.oauth.complete("google", {"code": code, "state": "forged-state"})
    with pytest.raises(BadRequest, match="not started by this app"):          # a state issued for another provider
        await env.oauth.complete("dropbox", {"code": code, "state": flow["state"]})
    assert cloud.token_calls == [] and env.oauth.accounts() == []


async def test_a_callback_cannot_be_replayed(env, cloud):
    flow = env.oauth.start("dropbox")
    code = cloud.authorize(flow["auth_url"])
    await env.oauth.complete("dropbox", {"code": code, "state": flow["state"]})
    with pytest.raises(BadRequest, match="already used"):
        await env.oauth.complete("dropbox", {"code": code, "state": flow["state"]})


async def test_wrong_pkce_verifier_fails_at_the_provider(env, cloud):
    flow = env.oauth.start("google")
    code = cloud.authorize(flow["auth_url"])
    env.oauth._flows[flow["state"]].verifier = "an-attacker-does-not-know-the-verifier"
    with pytest.raises(BadRequest, match="expired or was already used"):
        await env.oauth.complete("google", {"code": code, "state": flow["state"]})
    assert env.oauth.flow(flow["state"])["status"] == "error" and env.oauth.accounts() == []


async def test_expired_code_and_expired_flow(env, cloud):
    flow = env.oauth.start("google")
    with pytest.raises(BadRequest, match="expired or was already used"):
        await env.oauth.complete("google", {"code": cloud.authorize(flow["auth_url"], expired=True), "state": flow["state"]})
    flow = env.oauth.start("google")
    code = cloud.authorize(flow["auth_url"])
    env.clock["t"] += 601
    assert env.oauth.flow(flow["state"])["status"] == "error"
    with pytest.raises(BadRequest):
        await env.oauth.complete("google", {"code": code, "state": flow["state"]})


async def test_user_cancels(env, cloud):
    flow = env.oauth.start("microsoft")
    with pytest.raises(BadRequest, match="cancelled"):
        await env.oauth.complete("microsoft", {"error": "access_denied", "state": flow["state"]})
    assert env.oauth.flow(flow["state"])["error"].startswith("Sign-in was cancelled")


async def test_google_consent_without_the_file_permission(env, cloud):
    flow = env.oauth.start("google")
    code = cloud.authorize(flow["auth_url"], scope="openid")
    with pytest.raises(BadRequest, match="not ticked"):
        await env.oauth.complete("google", {"code": code, "state": flow["state"]})


async def test_microsoft_is_a_public_client_and_dropbox_asks_for_offline(env, cloud):
    flow = env.oauth.start("microsoft", login_hint="ann@outlook.test")
    q = {k: v[0] for k, v in parse_qs(urlparse(flow["auth_url"]).query).items()}
    assert flow["auth_url"].startswith("https://login.microsoftonline.com/common/oauth2/v2.0/authorize?")
    assert q["scope"] == "Files.ReadWrite offline_access User.Read" and q["login_hint"] == "ann@outlook.test"
    acct = await env.oauth.complete("microsoft", {"code": cloud.authorize(flow["auth_url"]), "state": flow["state"]})
    assert acct["id"] == "microsoft:ms-ann" and "client_secret" not in cloud.token_calls[-1]
    flow = env.oauth.start("dropbox")
    q = {k: v[0] for k, v in parse_qs(urlparse(flow["auth_url"]).query).items()}
    assert q["token_access_type"] == "offline" and "files.content.write" in q["scope"]
    acct = await env.oauth.complete("dropbox", {"code": cloud.authorize(flow["auth_url"]), "state": flow["state"]})
    assert acct["id"] == "dropbox:dbid:ann"


async def test_access_token_is_cached_then_refreshed(env, cloud):
    await connect(env, cloud, "google")
    first = await env.oauth.access_token("google:perm-ann")
    assert await env.oauth.access_token("google:perm-ann") == first and len(cloud.token_calls) == 1
    env.clock["t"] += 3600 - 60                                  # inside the refresh margin
    second = await env.oauth.access_token("google:perm-ann")
    assert second != first and cloud.token_calls[-1]["grant_type"] == "refresh_token"


async def test_a_401_refreshes_once_and_retries(env, cloud):
    await connect(env, cloud, "google")
    cloud.expire_access_tokens()                                 # e.g. the token was invalidated early
    account = await env.oauth.connector("google:perm-ann").account()
    assert account.email == "ann@gmail.test"
    assert [c["grant_type"] for c in cloud.token_calls] == ["authorization_code", "refresh_token"]


async def test_rotated_refresh_token_is_stored(env, cloud):
    await connect(env, cloud, "microsoft")
    old = env.secrets.get("refresh:microsoft:ms-ann")
    cloud.rotate_refresh = True
    await env.oauth.access_token("microsoft:ms-ann", force=True)
    new = env.secrets.get("refresh:microsoft:ms-ann")
    assert new != old and new in cloud.refresh
    await env.oauth.access_token("microsoft:ms-ann", force=True)   # the new one works


async def test_revoked_at_the_provider_asks_to_reconnect(env, cloud):
    await connect(env, cloud, "google")
    cloud.refresh.clear()
    cloud.expire_access_tokens()
    with pytest.raises(AuthError, match="Connect the account again"):
        await env.oauth.connector("google:perm-ann").account()
    assert env.oauth.account("google:perm-ann")["needs_reconnect"] is True


async def test_several_accounts_per_provider(env, cloud):
    await connect(env, cloud, "google", "ann")
    await connect(env, cloud, "google", "bob")
    await connect(env, cloud, "google", "ann")                   # connecting again replaces, not duplicates
    assert sorted(a["id"] for a in env.oauth.accounts()) == ["google:perm-ann", "google:perm-bob"]
    assert (await env.oauth.connector("google:perm-bob").account()).email == "bob@gmail.test"


async def test_disconnect_revokes_and_deletes(env, cloud):
    await connect(env, cloud, "google")
    await connect(env, cloud, "dropbox")
    await connect(env, cloud, "microsoft")
    g_refresh = env.secrets.get("refresh:google:perm-ann")
    assert await env.oauth.disconnect("google:perm-ann") == {"revoked": True, "note": ""}
    assert cloud.g_revoked == [g_refresh] and env.secrets.get("refresh:google:perm-ann") is None
    d = await env.oauth.disconnect("dropbox:dbid:ann")
    assert d["revoked"] and len(cloud.d_revoked) == 1 and env.secrets.get("refresh:dropbox:dbid:ann") is None
    m = await env.oauth.disconnect("microsoft:ms-ann")             # Microsoft cannot revoke: say so
    assert m["revoked"] is False and "account.live.com" in m["note"]
    assert env.oauth.accounts() == [] and set(env.keyring.data) == {("Devvy Studio", "vault-key")}   # only the vault key
    with pytest.raises(NotFound):
        env.oauth.connector("google:perm-ann")


async def test_disconnect_still_deletes_when_the_provider_is_unreachable(env, cloud):
    import httpx
    await connect(env, cloud, "google")
    cloud.fail.append((lambda r: r.url.path == "/revoke", httpx.Response(503)))
    cloud.fail.append((lambda r: r.url.path == "/revoke", httpx.Response(503)))
    cloud.fail.append((lambda r: r.url.path == "/revoke", httpx.Response(503)))
    cloud.fail.append((lambda r: r.url.path == "/revoke", httpx.Response(503)))
    cloud.fail.append((lambda r: r.url.path == "/revoke", httpx.Response(503)))
    result = await env.oauth.disconnect("google:perm-ann")
    assert result["revoked"] is False and env.oauth.accounts() == [] and env.secrets.get("refresh:google:perm-ann") is None
