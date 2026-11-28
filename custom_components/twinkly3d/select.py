"""Mode, movie and built-in effect as selects."""
from __future__ import annotations

from homeassistant.components.select import SelectEntity
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant

from .const import MODES
from .coordinator import TwinklyCoordinator
from .entity import TwinklyEntity


async def async_setup_entry(hass: HomeAssistant, entry, async_add_entities) -> None:
    c = entry.runtime_data
    async_add_entities([TwinklyModeSelect(c), TwinklyMovieSelect(c), TwinklyEffectSelect(c)])


class TwinklyModeSelect(TwinklyEntity, SelectEntity):
    _attr_name = "Način"
    _attr_icon = "mdi:format-list-bulleted"
    _attr_options = MODES
    _attr_entity_category = EntityCategory.CONFIG

    def __init__(self, c: TwinklyCoordinator) -> None:
        super().__init__(c, "mode")

    @property
    def current_option(self) -> str | None:
        m = self.coordinator.mode
        return m if m in MODES else None

    async def async_select_option(self, option: str) -> None:
        await self.coordinator.device.set_mode(option)
        await self.coordinator.async_request_refresh()


class TwinklyMovieSelect(TwinklyEntity, SelectEntity):
    """Selecting a movie also plays it."""

    _attr_name = "Animacija"
    _attr_icon = "mdi:movie-open-play"

    def __init__(self, c: TwinklyCoordinator) -> None:
        super().__init__(c, "movie")

    @property
    def _movies(self) -> list[dict]:
        return self.coordinator.data["movies"].get("movies", [])

    @property
    def options(self) -> list[str]:
        return [m["name"] for m in self._movies]

    @property
    def current_option(self) -> str | None:
        mode = self.summary.get("led_mode", {})
        if mode.get("mode") != "movie":
            return None
        return next((m["name"] for m in self._movies if m["id"] == mode.get("id")), None)

    async def async_select_option(self, option: str) -> None:
        movie = next(m for m in self._movies if m["name"] == option)
        await self.coordinator.device.set_current_movie(movie["id"])
        await self.coordinator.device.set_mode("movie")
        await self.coordinator.async_request_refresh()


class TwinklyEffectSelect(TwinklyEntity, SelectEntity):
    """The built-in effects carry no names on the API, only numbers."""

    _attr_name = "Vgrajeni efekt"
    _attr_icon = "mdi:auto-fix"

    def __init__(self, c: TwinklyCoordinator) -> None:
        super().__init__(c, "effect")

    @property
    def options(self) -> list[str]:
        n = int(self.coordinator.data.get("effects", {}).get("effects_number", 0))
        return [f"Efekt {i + 1}" for i in range(n)]

    @property
    def current_option(self) -> str | None:
        if self.coordinator.mode != "effect":
            return None
        pid = self.coordinator.data.get("current_effect", {}).get("preset_id")
        return None if pid is None else f"Efekt {int(pid) + 1}"

    async def async_select_option(self, option: str) -> None:
        await self.coordinator.device.set_effect(int(option.split()[-1]) - 1)
        await self.coordinator.device.set_mode("effect")
        await self.coordinator.async_request_refresh()
