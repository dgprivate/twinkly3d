"""Diagnostics the official integration does not show."""
from __future__ import annotations

from datetime import datetime, timedelta

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass
from homeassistant.const import SIGNAL_STRENGTH_DECIBELS_MILLIWATT, EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from .coordinator import TwinklyCoordinator
from .entity import TwinklyEntity


async def async_setup_entry(hass: HomeAssistant, entry, async_add_entities) -> None:
    c = entry.runtime_data
    async_add_entities([TwinklyRssi(c), TwinklyBoot(c), TwinklyFreeFrames(c), TwinklyMovieCount(c)])


class TwinklyRssi(TwinklyEntity, SensorEntity):
    _attr_name = "Wi-Fi signal"
    _attr_device_class = SensorDeviceClass.SIGNAL_STRENGTH
    _attr_native_unit_of_measurement = SIGNAL_STRENGTH_DECIBELS_MILLIWATT
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, c: TwinklyCoordinator) -> None:
        super().__init__(c, "rssi")

    @property
    def native_value(self) -> int | None:
        return self.coordinator.data["network"].get("station", {}).get("rssi")

    @property
    def extra_state_attributes(self) -> dict:
        st = self.coordinator.data["network"].get("station", {})
        return {"ssid": st.get("ssid"), "bssid": st.get("connected_bssid"), "ip": st.get("ip")}


class TwinklyBoot(TwinklyEntity, SensorEntity):
    """gestalt.uptime is in MILLISECONDS (measured: 285 283 over ~285 s)."""

    _attr_name = "Zagnan"
    _attr_device_class = SensorDeviceClass.TIMESTAMP
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, c: TwinklyCoordinator) -> None:
        super().__init__(c, "boot")
        self._boot: datetime | None = None

    @property
    def native_value(self) -> datetime | None:
        try:
            ms = int(self.coordinator.data["gestalt"].get("uptime"))
        except (TypeError, ValueError):
            return self._boot
        boot = (dt_util.utcnow() - timedelta(milliseconds=ms)).replace(microsecond=0)
        # Polling jitter must not look like a reboot: move only on a real jump.
        if self._boot is None or abs((boot - self._boot).total_seconds()) > 60:
            self._boot = boot
        return self._boot


class TwinklyFreeFrames(TwinklyEntity, SensorEntity):
    _attr_name = "Prostor za animacije"
    _attr_native_unit_of_measurement = "sličic"
    _attr_icon = "mdi:memory"
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, c: TwinklyCoordinator) -> None:
        super().__init__(c, "free_frames")

    @property
    def native_value(self) -> int | None:
        return self.coordinator.data["movies"].get("available_frames")

    @property
    def extra_state_attributes(self) -> dict:
        m = self.coordinator.data["movies"]
        return {"max_capacity": m.get("max_capacity"), "max_movies": m.get("max")}


class TwinklyMovieCount(TwinklyEntity, SensorEntity):
    _attr_name = "Število animacij"
    _attr_icon = "mdi:filmstrip-box-multiple"
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, c: TwinklyCoordinator) -> None:
        super().__init__(c, "movie_count")

    @property
    def native_value(self) -> int:
        return len(self.coordinator.data["movies"].get("movies", []))
