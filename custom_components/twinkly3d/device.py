"""Twinkly local API client: one owner, one token.

Measured on a TWS700SPP1 (fw 2.11.0, 2026-11-28): the device keeps ONE token.
A second login answers every request made with the first token with
401 'Invalid Token'.  So this client is the only thing that may log in to the
device; two clients would take the token from each other forever and the
real-time stream (which carries the token in every UDP packet) would break.

Wire format for colours is (W, R, G, B) on RGBW devices -- the order used by
ttls, the library behind Home Assistant's own Twinkly integration.
"""
from __future__ import annotations

import asyncio
import base64
import logging
import os
import socket
import time
from typing import Any

import aiohttp

_LOGGER = logging.getLogger(__name__)

RT_PORT = 7777
# Protocol v3 carries at most 900 bytes of LED data per packet.  ttls sends
# 300 LEDs a packet, which is 900 bytes only for RGB; on this RGBW tree it
# made 1200-byte packets and the live preview lit only part of the tree
# (reported 2026-11-28).  So the limit is in bytes: 225 LEDs for RGBW.
RT_MAX_PAYLOAD = 900
TIMEOUT = aiohttp.ClientTimeout(total=15)
UPLOAD_TIMEOUT = aiohttp.ClientTimeout(total=120)


class TwinklyError(Exception):
    """The device answered, but not with success."""


class TwinklyDevice:
    """Async client for one Twinkly device."""

    def __init__(self, session: aiohttp.ClientSession, host: str) -> None:
        self._session = session
        self.host = host
        self._token: str | None = None
        self._token_raw: bytes = b""
        self._expires = 0.0
        self._lock = asyncio.Lock()
        self._sock: socket.socket | None = None
        self.gestalt: dict[str, Any] = {}
        # A host given as 'ip:port' (tests) still streams to the bare ip.
        self.rt_host = host.rsplit(":", 1)[0] if host.count(":") == 1 else host
        self.rt_port = RT_PORT

    @property
    def base(self) -> str:
        return f"http://{self.host}/xled/v1"

    @property
    def led_count(self) -> int:
        return int(self.gestalt.get("number_of_led", 0))

    @property
    def bytes_per_led(self) -> int:
        return int(self.gestalt.get("bytes_per_led", 3))

    # ------------------------------------------------------------------ auth
    async def _login(self) -> None:
        challenge = base64.b64encode(os.urandom(32)).decode()
        async with self._session.post(
            f"{self.base}/login", json={"challenge": challenge}, timeout=TIMEOUT
        ) as r:
            r.raise_for_status()
            data = await r.json(content_type=None)
        token = data["authentication_token"]
        async with self._session.post(
            f"{self.base}/verify",
            json={"challenge-response": data["challenge-response"]},
            headers={"X-Auth-Token": token},
            timeout=TIMEOUT,
        ) as r:
            r.raise_for_status()
        self._token = token
        self._token_raw = base64.b64decode(token)
        # Renew a minute early: the device counts from its own clock.
        self._expires = time.monotonic() + int(data.get("authentication_token_expires_in", 14400)) - 60
        _LOGGER.debug("logged in to %s", self.host)

    async def token(self) -> str:
        async with self._lock:
            if self._token is None or time.monotonic() >= self._expires:
                await self._login()
            return self._token  # type: ignore[return-value]

    async def _invalidate(self, stale: str | None) -> None:
        async with self._lock:
            if self._token == stale:
                self._token = None

    # ------------------------------------------------------------- requests
    async def request(
        self,
        method: str,
        endpoint: str,
        *,
        json: Any = None,
        data: bytes | None = None,
        auth: bool = True,
        timeout: aiohttp.ClientTimeout = TIMEOUT,
    ) -> dict[str, Any]:
        for attempt in (1, 2):
            headers: dict[str, str] = {}
            tok = None
            if auth:
                tok = await self.token()
                headers["X-Auth-Token"] = tok
            if data is not None:
                headers["Content-Type"] = "application/octet-stream"
            async with self._session.request(
                method, f"{self.base}/{endpoint}", json=json, data=data,
                headers=headers, timeout=timeout,
            ) as r:
                if r.status == 401 and auth and attempt == 1:
                    # Someone else logged in (or the device rebooted).  Take
                    # the token back once; a second 401 is a real failure.
                    await self._invalidate(tok)
                    continue
                if r.status >= 400:
                    raise TwinklyError(f"{method} {endpoint}: HTTP {r.status} {(await r.text())[:120]}")
                body = await r.json(content_type=None) if r.content_length != 0 else {}
            if isinstance(body, dict) and body.get("code", 1000) != 1000:
                raise TwinklyError(f"{method} {endpoint}: code {body.get('code')}")
            return body if isinstance(body, dict) else {"value": body}
        raise TwinklyError(f"{method} {endpoint}: unauthorised")

    async def get(self, endpoint: str, auth: bool = True) -> dict[str, Any]:
        return await self.request("GET", endpoint, auth=auth)

    async def post(self, endpoint: str, payload: Any) -> dict[str, Any]:
        return await self.request("POST", endpoint, json=payload)

    # ----------------------------------------------------------- read side
    async def interview(self) -> dict[str, Any]:
        self.gestalt = await self.get("gestalt", auth=False)
        return self.gestalt

    async def layout(self) -> dict[str, Any]:
        return await self.get("led/layout/full")

    async def snapshot(self) -> dict[str, Any]:
        """Everything the entities show, in as few requests as is honest."""
        gestalt = await self.interview()
        fw = await self.get("fw/version", auth=False)
        summary = await self.get("summary")
        net = await self.get("network/status")
        movies = await self.get("movies")
        try:
            effects = await self.get("led/effects")
            current_effect = await self.get("led/effects/current")
        except TwinklyError:
            effects, current_effect = {}, {}
        return {
            "gestalt": gestalt,
            "fw": fw.get("version"),
            "summary": summary,
            "network": net,
            "movies": movies,
            "effects": effects,
            "current_effect": current_effect,
        }

    # ---------------------------------------------------------- write side
    async def set_mode(self, mode: str, **extra: Any) -> None:
        await self.post("led/mode", {"mode": mode, **extra})

    async def set_brightness(self, percent: int) -> None:
        await self.post("led/out/brightness", {"mode": "enabled", "type": "A", "value": max(0, min(100, int(percent)))})

    async def set_color(self, r: int, g: int, b: int, w: int = 0) -> None:
        await self.post("led/color", {"red": r, "green": g, "blue": b, "white": w})

    async def set_current_movie(self, movie_id: int) -> None:
        await self.post("movies/current", {"id": int(movie_id)})

    async def set_effect(self, effect_id: int) -> None:
        await self.post("led/effects/current", {"effect_id": int(effect_id)})

    async def set_music(self, enabled: bool) -> None:
        await self.post("music/enabled", {"enabled": 1 if enabled else 0})

    async def upload_movie(self, name: str, unique_id: str, fps: int, frames: int, payload: bytes) -> dict[str, Any]:
        """Add a movie to the device's library.  Never deletes anything."""
        leds = self.led_count
        bpl = self.bytes_per_led
        if len(payload) != frames * leds * bpl:
            raise TwinklyError(f"payload is {len(payload)} bytes, expected {frames}*{leds}*{bpl}")
        await self.post("movies/new", {
            "name": name[:32],
            "unique_id": unique_id,
            "descriptor_type": "rgbw_raw" if bpl == 4 else "rgb_raw",
            "leds_per_frame": leds,
            "frames_number": frames,
            "fps": fps,
        })
        return await self.request("POST", "movies/full", data=payload, timeout=UPLOAD_TIMEOUT)

    async def delete_all_movies(self) -> None:
        """The API has no per-movie delete: this removes EVERY movie."""
        await self.request("DELETE", "movies")

    # ------------------------------------------------------------ realtime
    async def send_frame(self, frame: bytes) -> None:
        """One real-time frame, protocol v3 (fragments of 300 LEDs)."""
        await self.token()
        if self._sock is None:
            self._sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            self._sock.setblocking(False)
        bpl = self.bytes_per_led
        step = (RT_MAX_PAYLOAD // bpl) * bpl
        for i, off in enumerate(range(0, len(frame), step)):
            header = b"\x03" + self._token_raw + b"\x00\x00" + bytes([i])
            try:
                self._sock.sendto(header + frame[off:off + step], (self.rt_host, self.rt_port))
            except BlockingIOError:
                pass

    def close(self) -> None:
        if self._sock is not None:
            self._sock.close()
            self._sock = None
