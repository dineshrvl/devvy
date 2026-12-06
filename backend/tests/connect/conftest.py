"""Shared fixtures. Nothing here touches the real keychain, the real app data directory or the network."""
import os
import sys

import httpx
import pytest

sys.path.insert(0, os.path.dirname(__file__))
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

from fakes import FakeCloud, FakeKeyring  # noqa: E402


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
def cloud():
    return FakeCloud()


@pytest.fixture
def env(tmp_path, cloud, monkeypatch):
    """A full set of services wired to the fake providers, with every provider configured."""
    from connectors.routes import Services
    from connectors.secrets_store import SecretStore
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path / "appdata"))
    clock = {"t": 1_800_000_000.0}
    sleeps = []

    async def sleep(seconds):
        sleeps.append(seconds)

    environ = {
        "DEVVY_GOOGLE_CLIENT_ID": "g-client", "DEVVY_GOOGLE_CLIENT_SECRET": "g-secret",
        "DEVVY_GOOGLE_API_KEY": "g-api-key", "DEVVY_GOOGLE_APP_ID": "123456",
        "DEVVY_MICROSOFT_CLIENT_ID": "m-client", "DEVVY_DROPBOX_CLIENT_ID": "d-client",
    }
    client = httpx.AsyncClient(transport=httpx.MockTransport(cloud.handle))
    keyring = FakeKeyring()
    services = Services(secrets=SecretStore(backend=keyring, directory=tmp_path / "connect"), directory=tmp_path / "connect",
                        environ=environ, client_factory=lambda: client, open_browser=lambda url: True,
                        now=lambda: clock["t"], sleep=sleep)
    (tmp_path / "connect").mkdir(exist_ok=True)
    services.clock, services.sleeps, services.keyring, services.environ, services.tmp = clock, sleeps, keyring, environ, tmp_path
    return services


async def connect(services, cloud, provider, user="ann"):
    """Run the whole sign-in against the fake authorisation server. Returns the account entry."""
    flow = services.oauth.start(provider)
    code = cloud.authorize(flow["auth_url"], user=user)
    return await services.oauth.complete(provider, {"code": code, "state": flow["state"]})
