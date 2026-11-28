"""Polling and the single real-time session."""
from __future__ import annotations

import asyncio
import logging
import time
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .const import DOMAIN, RT_IDLE_SECONDS, UPDATE_INTERVAL
from .device import TwinklyDevice, TwinklyError

_LOGGER = logging.getLogger(__name__)


class TwinklyCoordinator(DataUpdateCoordinator[dict[str, Any]]):
    """Owns the device: every request goes through here."""

    config_entry: ConfigEntry

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, device: TwinklyDevice) -> None:
        super().__init__(hass, _LOGGER, config_entry=entry, name=DOMAIN, update_interval=UPDATE_INTERVAL)
        self.device = device
        self.layout: list[list[float]] = []
        self.last_on_mode: dict[str, Any] = {"mode": "movie"}
        # real-time session
        self._rt_restore: dict[str, Any] | None = None
        self._rt_last = 0.0
        self._rt_watchdog: asyncio.TimerHandle | None = None
        self._rt_lock = asyncio.Lock()

    async def _async_update_data(self) -> dict[str, Any]:
        try:
            data = await self.device.snapshot()
        except (TwinklyError, OSError, TimeoutError) as err:
            raise UpdateFailed(str(err)) from err
        mode = data["summary"].get("led_mode", {})
        if mode.get("mode") not in (None, "off", "rt"):
            self.last_on_mode = dict(mode)
        return data

    async def load_layout(self) -> None:
        lay = await self.device.layout()
        self.layout = [[round(p["x"], 5), round(p["y"], 5), round(p["z"], 5)] for p in lay.get("coordinates", [])]

    # ------------------------------------------------------------ helpers
    @property
    def mode(self) -> str | None:
        if not self.data:
            return None
        return self.data["summary"].get("led_mode", {}).get("mode")

    async def restore_mode(self, mode: dict[str, Any]) -> None:
        if mode.get("mode") == "movie" and mode.get("id") is not None:
            await self.device.set_current_movie(int(mode["id"]))
        await self.device.set_mode(mode.get("mode") or "movie")

    async def turn_on(self) -> None:
        await self.restore_mode(self.last_on_mode)

    # ---------------------------------------------------------- real time
    async def rt_frame(self, frame: bytes) -> None:
        async with self._rt_lock:
            if self._rt_restore is None:
                current = await self.device.get("led/mode")
                self._rt_restore = current if current.get("mode") not in ("rt", None) else dict(self.last_on_mode)
                await self.device.set_mode("rt")
                self._schedule_watchdog()
            self._rt_last = time.monotonic()
        await self.device.send_frame(frame)

    @callback
    def _schedule_watchdog(self) -> None:
        self._rt_watchdog = self.hass.loop.call_later(RT_IDLE_SECONDS / 2, self._check_rt)

    @callback
    def _check_rt(self) -> None:
        self._rt_watchdog = None
        if self._rt_restore is None:
            return
        if time.monotonic() - self._rt_last >= RT_IDLE_SECONDS:
            self.hass.async_create_task(self.rt_stop(), "twinkly3d rt idle stop")
        else:
            self._schedule_watchdog()

    async def rt_stop(self) -> None:
        async with self._rt_lock:
            restore, self._rt_restore = self._rt_restore, None
            if self._rt_watchdog is not None:
                self._rt_watchdog.cancel()
                self._rt_watchdog = None
        if restore is not None:
            try:
                await self.restore_mode(restore)
            except (TwinklyError, OSError, TimeoutError) as err:
                _LOGGER.warning("could not restore mode after real-time session: %s", err)
            await self.async_request_refresh()

    @property
    def rt_active(self) -> bool:
        return self._rt_restore is not None

    async def shutdown(self) -> None:
        await self.rt_stop()
        self.device.close()
