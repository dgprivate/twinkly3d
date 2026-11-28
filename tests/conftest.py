import pytest
from aiohttp import web

from .fake_twinkly import FakeTwinkly

pytest_plugins = ["pytest_homeassistant_custom_component"]


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    yield


@pytest.fixture
async def fake(socket_enabled):
    dev = FakeTwinkly()
    runner = web.AppRunner(dev.app())
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", 0)
    await site.start()
    dev.host = f"127.0.0.1:{site._server.sockets[0].getsockname()[1]}"
    yield dev
    await runner.cleanup()
