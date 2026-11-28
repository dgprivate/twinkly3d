"""Twinkly 3D: the tree, its 3D layout, and an animation editor in Home Assistant."""
from __future__ import annotations

import logging
from pathlib import Path

from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import CONF_HOST
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryNotReady
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.typing import ConfigType
from homeassistant.loader import async_get_integration

from .const import CARD_URL, DOMAIN, PLATFORMS
from .coordinator import TwinklyCoordinator
from .device import TwinklyDevice, TwinklyError
from .store import AnimationStore
from .websocket_api import async_register as async_register_ws

_LOGGER = logging.getLogger(__name__)
FRONTEND = Path(__file__).parent / "frontend"


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    store = AnimationStore(hass)
    await store.async_load()
    hass.data[DOMAIN] = {"store": store, "uploads": {}}
    # The loader has already read the manifest; reading it again here would
    # be blocking file I/O in the event loop.
    version = (await async_get_integration(hass, DOMAIN)).version
    await hass.http.async_register_static_paths(
        [StaticPathConfig(CARD_URL, str(FRONTEND), cache_headers=False)]
    )
    add_extra_js_url(hass, f"{CARD_URL}/twinkly3d-card.js?v={version}")
    async_register_ws(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    device = TwinklyDevice(async_get_clientsession(hass), entry.data[CONF_HOST])
    coordinator = TwinklyCoordinator(hass, entry, device)
    try:
        await device.interview()
        await coordinator.load_layout()
    except (TwinklyError, OSError, TimeoutError) as err:
        raise ConfigEntryNotReady(f"Twinkly at {device.host}: {err}") from err
    await coordinator.async_config_entry_first_refresh()
    entry.runtime_data = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if ok:
        await entry.runtime_data.shutdown()
    return ok
