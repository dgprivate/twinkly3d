"""Music-reactive mode."""
from __future__ import annotations

from typing import Any

from homeassistant.components.switch import SwitchEntity
from homeassistant.core import HomeAssistant

from .coordinator import TwinklyCoordinator
from .entity import TwinklyEntity


async def async_setup_entry(hass: HomeAssistant, entry, async_add_entities) -> None:
    async_add_entities([TwinklyMusicSwitch(entry.runtime_data)])


class TwinklyMusicSwitch(TwinklyEntity, SwitchEntity):
    _attr_name = "Glasbeni način"
    _attr_icon = "mdi:music-note"

    def __init__(self, c: TwinklyCoordinator) -> None:
        super().__init__(c, "music")

    @property
    def is_on(self) -> bool:
        return bool(self.summary.get("music", {}).get("enabled"))

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        m = self.summary.get("music", {})
        return {"active": bool(m.get("active")), "music_mode": m.get("mode")}

    async def async_turn_on(self, **kwargs: Any) -> None:
        await self.coordinator.device.set_music(True)
        await self.coordinator.async_request_refresh()

    async def async_turn_off(self, **kwargs: Any) -> None:
        await self.coordinator.device.set_music(False)
        await self.coordinator.async_request_refresh()
