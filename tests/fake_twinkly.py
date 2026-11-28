"""A fake Twinkly that behaves like the measured TWS700SPP1 where it matters:
one token at a time, movies appended, 3 frames of overhead per movie."""
from __future__ import annotations

import base64
import json
import os
from pathlib import Path

from aiohttp import web

LAYOUT = json.loads((Path(__file__).parent / "layout-tws700.json").read_text())


class FakeTwinkly:
    def __init__(self) -> None:
        self.token: str | None = None
        self.logins = 0
        self.mode = {"mode": "movie", "id": 1, "name": "Rainbow"}
        self.brightness = 100
        self.color = {"red": 0, "green": 17, "blue": 200, "white": 0}
        self.music = 1
        self.effect = 4
        self.movies = [
            {"id": 0, "name": "Molten Rainbow", "unique_id": "M0", "descriptor_type": "rgbw_raw", "leds_per_frame": 700, "frames_number": 230, "fps": 23},
            {"id": 1, "name": "Rainbow", "unique_id": "M1", "descriptor_type": "rgbw_raw", "leds_per_frame": 700, "frames_number": 75, "fps": 15},
        ]
        self.pending_movie: dict | None = None
        self.uploads: list[tuple[dict, bytes]] = []
        self.calls: list[tuple[str, str, object]] = []
        self.capacity = 1449

    @property
    def available(self) -> int:
        return self.capacity - sum(m["frames_number"] + 3 for m in self.movies)

    def app(self) -> web.Application:
        app = web.Application(client_max_size=64 * 1024 * 1024)
        r = app.router
        r.add_post("/xled/v1/login", self.login)
        r.add_post("/xled/v1/verify", self.verify)
        r.add_get("/xled/v1/gestalt", self.gestalt)
        r.add_get("/xled/v1/fw/version", self.fw)
        r.add_route("*", "/xled/v1/{tail:.*}", self.authed)
        return app

    async def login(self, req):
        self.logins += 1
        self.token = base64.b64encode(os.urandom(8)).decode()
        return web.json_response({"authentication_token": self.token, "authentication_token_expires_in": 14400,
                                  "challenge-response": "x", "code": 1000})

    async def fw(self, req):
        return web.json_response({"version": "2.11.0", "code": 1000})

    async def verify(self, req):
        return web.json_response({"code": 1000})

    async def gestalt(self, req):
        return web.json_response({"product_name": "Twinkly", "hardware_version": "308", "bytes_per_led": 4,
                                  "product_code": "TWS700SPP1", "device_name": "Twinkly Tree", "uptime": "4452506",
                                  "mac": "00:4b:12:00:00:01", "number_of_led": 700, "led_profile": "RGBW",
                                  "measured_frame_rate": 28.57, "code": 1000})

    def summary(self):
        return {"led_mode": dict(self.mode), "timer": {}, "music": {"enabled": self.music, "active": 0, "mode": "auto"},
                "filters": [{"filter": "brightness", "config": {"value": self.brightness, "mode": "enabled"}}],
                "color": dict(self.color), "code": 1000}

    async def authed(self, req: web.Request):
        if req.headers.get("X-Auth-Token") != self.token:
            return web.Response(status=401, text="Invalid Token")
        tail, m = req.match_info["tail"], req.method
        body = None
        if m in ("POST", "DELETE") and req.can_read_body:
            raw = await req.read()
            body = raw if req.content_type == "application/octet-stream" else (json.loads(raw) if raw else None)
        self.calls.append((m, tail, body if not isinstance(body, bytes) else len(body)))
        ok = {"code": 1000}
        if (m, tail) == ("GET", "summary"):
            return web.json_response(self.summary())
        if (m, tail) == ("GET", "led/mode"):
            return web.json_response({**self.mode, "code": 1000})
        if (m, tail) == ("POST", "led/mode"):
            self.mode = {"mode": body["mode"], **({"id": self.mode.get("id")} if body["mode"] == "movie" else {})}
            return web.json_response(ok)
        if (m, tail) == ("GET", "network/status"):
            return web.json_response({"mode": 1, "station": {"ssid": "HomeWiFi", "rssi": -42, "ip": "192.168.1.50", "connected_bssid": "aa:bb:cc:dd:ee:ff"}, "code": 1000})
        if (m, tail) == ("GET", "movies"):
            return web.json_response({"movies": self.movies, "available_frames": self.available, "max_capacity": self.capacity, "max": 55, "code": 1000})
        if (m, tail) == ("POST", "movies/current"):
            self.mode["id"] = body["id"]
            return web.json_response(ok)
        if (m, tail) == ("POST", "movies/new"):
            self.pending_movie = body
            return web.json_response(ok)
        if (m, tail) == ("POST", "movies/full"):
            meta = self.pending_movie
            assert meta and len(body) == meta["frames_number"] * meta["leds_per_frame"] * 4
            self.movies.append({"id": len(self.movies), **meta})
            self.uploads.append((meta, body))
            self.pending_movie = None
            return web.json_response({"frames_number": meta["frames_number"], "code": 1000})
        if (m, tail) == ("DELETE", "movies"):
            self.movies = []
            return web.json_response(ok)
        if (m, tail) == ("GET", "led/layout/full"):
            return web.json_response(LAYOUT)
        if (m, tail) == ("GET", "led/effects"):
            return web.json_response({"effects_number": 5, "code": 1000})
        if (m, tail) == ("GET", "led/effects/current"):
            return web.json_response({"preset_id": self.effect, "code": 1000})
        if (m, tail) == ("POST", "led/effects/current"):
            self.effect = body["effect_id"]
            return web.json_response(ok)
        if (m, tail) == ("POST", "led/out/brightness"):
            self.brightness = body["value"]
            return web.json_response(ok)
        if (m, tail) == ("POST", "led/color"):
            self.color = {k: body.get(k, 0) for k in ("red", "green", "blue", "white")}
            return web.json_response(ok)
        if (m, tail) == ("POST", "music/enabled"):
            self.music = body["enabled"]
            return web.json_response(ok)
        return web.Response(status=404, text="not found")
