"""Base entity."""
from __future__ import annotations

from homeassistant.helpers.device_registry import CONNECTION_NETWORK_MAC, DeviceInfo, format_mac
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .coordinator import TwinklyCoordinator


class TwinklyEntity(CoordinatorEntity[TwinklyCoordinator]):
    _attr_has_entity_name = True

    def __init__(self, coordinator: TwinklyCoordinator, key: str) -> None:
        super().__init__(coordinator)
        g = coordinator.data["gestalt"]
        mac = format_mac(g["mac"])
        self._attr_unique_id = f"{mac}_{key}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, mac)},
            connections={(CONNECTION_NETWORK_MAC, mac)},
            name=g.get("device_name") or "Twinkly",
            manufacturer="LEDWORKS",
            model=g.get("product_code"),
            hw_version=g.get("hardware_version"),
            sw_version=coordinator.data.get("fw"),
        )

    @property
    def summary(self) -> dict:
        return self.coordinator.data["summary"]
