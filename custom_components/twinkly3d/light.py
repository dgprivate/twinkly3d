"""The tree as a light: on/off, brightness, colour, and every movie as an effect."""
from __future__ import annotations

from typing import Any

from homeassistant.components.light import (
    ATTR_BRIGHTNESS, ATTR_EFFECT, ATTR_RGBW_COLOR, EFFECT_OFF, ColorMode, LightEntity, LightEntityFeature,
)
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .coordinator import TwinklyCoordinator
from .entity import TwinklyEntity

EFFECT_PREFIX = "Efekt "


async def async_setup_entry(hass: HomeAssistant, entry, async_add_entities: AddConfigEntryEntitiesCallback) -> None:
    async_add_entities([TwinklyLight(entry.runtime_data)])


def movie_label(m: dict) -> str:
    return f"{m['id']} {m['name']}"


class TwinklyLight(TwinklyEntity, LightEntity):
    _attr_name = None
    _attr_supported_features = LightEntityFeature.EFFECT

    def __init__(self, coordinator: TwinklyCoordinator) -> None:
        super().__init__(coordinator, "light")
        rgbw = coordinator.data["gestalt"].get("led_profile") == "RGBW"
        self._attr_color_mode = ColorMode.RGBW if rgbw else ColorMode.RGB
        self._attr_supported_color_modes = {self._attr_color_mode}

    @property
    def is_on(self) -> bool:
        return self.coordinator.mode not in ("off", None)

    @property
    def brightness(self) -> int | None:
        for f in self.summary.get("filters", []):
            if f.get("filter") == "brightness":
                cfg = f.get("config", {})
                value = cfg.get("value", 100) if cfg.get("mode") == "enabled" else 100
                return round(value * 2.55)
        return 255

    @property
    def rgbw_color(self) -> tuple[int, int, int, int]:
        c = self.summary.get("color", {})
        return (c.get("red", 0), c.get("green", 0), c.get("blue", 0), c.get("white", 0))

    @property
    def rgb_color(self) -> tuple[int, int, int]:
        return self.rgbw_color[:3]

    @property
    def _movies(self) -> list[dict]:
        return self.coordinator.data["movies"].get("movies", [])

    @property
    def _effect_count(self) -> int:
        return int(self.coordinator.data.get("effects", {}).get("effects_number", 0))

    @property
    def effect_list(self) -> list[str]:
        return [EFFECT_OFF] + [movie_label(m) for m in self._movies] + [
            f"{EFFECT_PREFIX}{i + 1}" for i in range(self._effect_count)
        ]

    @property
    def effect(self) -> str | None:
        mode = self.summary.get("led_mode", {})
        if mode.get("mode") == "movie":
            for m in self._movies:
                if m["id"] == mode.get("id"):
                    return movie_label(m)
        if mode.get("mode") == "effect":
            pid = self.coordinator.data.get("current_effect", {}).get("preset_id")
            if pid is not None:
                return f"{EFFECT_PREFIX}{int(pid) + 1}"
        return EFFECT_OFF

    async def async_turn_on(self, **kwargs: Any) -> None:
        dev = self.coordinator.device
        acted = False
        if ATTR_BRIGHTNESS in kwargs:
            await dev.set_brightness(round(int(kwargs[ATTR_BRIGHTNESS]) / 2.55))
        if ATTR_RGBW_COLOR in kwargs:
            r, g, b, w = kwargs[ATTR_RGBW_COLOR]
            await dev.set_color(r, g, b, w)
            await dev.set_mode("color")
            acted = True
        elif "rgb_color" in kwargs:
            r, g, b = kwargs["rgb_color"]
            await dev.set_color(r, g, b, 0)
            await dev.set_mode("color")
            acted = True
        if ATTR_EFFECT in kwargs:
            effect: str = kwargs[ATTR_EFFECT]
            if effect == EFFECT_OFF:
                await dev.set_mode("color")
            elif effect.startswith(EFFECT_PREFIX):
                await dev.set_effect(int(effect[len(EFFECT_PREFIX):]) - 1)
                await dev.set_mode("effect")
            else:
                await dev.set_current_movie(int(effect.split(" ", 1)[0]))
                await dev.set_mode("movie")
            acted = True
        if not acted and not self.is_on:
            await self.coordinator.turn_on()
        await self.coordinator.async_request_refresh()

    async def async_turn_off(self, **kwargs: Any) -> None:
        await self.coordinator.device.set_mode("off")
        await self.coordinator.async_request_refresh()
