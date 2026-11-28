"""What the editor card talks to.  Thin: rendering happens in the card, so
the preview and the uploaded movie come from the same code."""
from __future__ import annotations

import base64
import binascii
import time
import uuid
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, callback

from .const import DOMAIN, MOVIE_FRAME_OVERHEAD
from .coordinator import TwinklyCoordinator
from .device import TwinklyError

UPLOAD_TTL = 300
MAX_CHUNK_B64 = 1_000_000


@callback
def async_register(hass: HomeAssistant) -> None:
    for handler in (
        ws_info, ws_save, ws_delete, ws_rt_frame, ws_rt_stop,
        ws_upload_begin, ws_upload_chunk, ws_upload_commit, ws_play, ws_clear,
    ):
        websocket_api.async_register_command(hass, handler)


def _coordinator(hass: HomeAssistant, entry_id: str | None) -> TwinklyCoordinator:
    entries = [
        e for e in hass.config_entries.async_entries(DOMAIN)
        if e.state is ConfigEntryState.LOADED and (entry_id is None or e.entry_id == entry_id)
    ]
    if not entries:
        raise LookupError("no loaded Twinkly 3D device")
    return entries[0].runtime_data


def _store(hass: HomeAssistant):
    return hass.data[DOMAIN]["store"]


def _movies_payload(c: TwinklyCoordinator) -> dict[str, Any]:
    m = c.data["movies"]
    return {
        "movies": [{"id": x["id"], "name": x["name"], "unique_id": x.get("unique_id"),
                    "frames": x.get("frames_number"), "fps": x.get("fps")} for x in m.get("movies", [])],
        "available_frames": m.get("available_frames"),
        "max_capacity": m.get("max_capacity"),
        "max_movies": m.get("max"),
        "current": c.data["summary"].get("led_mode", {}),
        "color": c.data["summary"].get("color", {}),
    }


def _guard(func):
    """Turn the expected failures into a websocket error instead of a traceback."""
    async def wrapper(hass, connection, msg):
        try:
            await func(hass, connection, msg)
        except LookupError as err:
            connection.send_error(msg["id"], "not_found", str(err))
        except (TwinklyError, OSError, TimeoutError) as err:
            connection.send_error(msg["id"], "device_error", str(err))
        except ValueError as err:
            connection.send_error(msg["id"], "invalid", str(err))
    wrapper.__name__ = func.__name__
    return wrapper


ENTRY = vol.Optional("entry_id")


@websocket_api.websocket_command({vol.Required("type"): "twinkly3d/info", ENTRY: str})
@websocket_api.async_response
@_guard
async def ws_info(hass, connection, msg):
    c = _coordinator(hass, msg.get("entry_id"))
    if not c.layout:
        await c.load_layout()
    g = c.data["gestalt"]
    connection.send_result(msg["id"], {
        "entry_id": c.config_entry.entry_id,
        "name": g.get("device_name"),
        "leds": c.device.led_count,
        "bytes_per_led": c.device.bytes_per_led,
        "measured_fps": g.get("measured_frame_rate"),
        "layout": c.layout,
        "animations": _store(hass).list(),
        "rt_active": c.rt_active,
        **_movies_payload(c),
    })


@websocket_api.websocket_command({vol.Required("type"): "twinkly3d/animation/save", vol.Required("animation"): dict})
@websocket_api.async_response
@_guard
async def ws_save(hass, connection, msg):
    anim = msg["animation"]
    if not isinstance(anim.get("scenes"), list) or not anim["scenes"]:
        raise ValueError("an animation needs at least one scene")
    connection.send_result(msg["id"], _store(hass).save(anim))


@websocket_api.websocket_command({vol.Required("type"): "twinkly3d/animation/delete", vol.Required("animation_id"): str})
@websocket_api.async_response
@_guard
async def ws_delete(hass, connection, msg):
    if not _store(hass).delete(msg["animation_id"]):
        raise LookupError("no such animation")
    connection.send_result(msg["id"], {"deleted": msg["animation_id"]})


@websocket_api.websocket_command({vol.Required("type"): "twinkly3d/rt/frame", ENTRY: str, vol.Required("data"): str})
@websocket_api.async_response
@_guard
async def ws_rt_frame(hass, connection, msg):
    c = _coordinator(hass, msg.get("entry_id"))
    try:
        frame = base64.b64decode(msg["data"], validate=True)
    except binascii.Error as err:
        raise ValueError("frame is not base64") from err
    if len(frame) != c.device.led_count * c.device.bytes_per_led:
        raise ValueError(f"frame is {len(frame)} bytes, expected {c.device.led_count * c.device.bytes_per_led}")
    await c.rt_frame(frame)
    connection.send_result(msg["id"])


@websocket_api.websocket_command({vol.Required("type"): "twinkly3d/rt/stop", ENTRY: str})
@websocket_api.async_response
@_guard
async def ws_rt_stop(hass, connection, msg):
    await _coordinator(hass, msg.get("entry_id")).rt_stop()
    connection.send_result(msg["id"])


def _expire_uploads(hass: HomeAssistant) -> None:
    ups = hass.data[DOMAIN]["uploads"]
    for k in [k for k, u in ups.items() if time.monotonic() - u["t"] > UPLOAD_TTL]:
        ups.pop(k)


@websocket_api.websocket_command({
    vol.Required("type"): "twinkly3d/upload/begin", ENTRY: str,
    vol.Required("name"): vol.All(str, vol.Length(min=1, max=32)),
    vol.Required("fps"): vol.All(int, vol.Range(min=1, max=30)),
    vol.Required("frames"): vol.All(int, vol.Range(min=1)),
    vol.Optional("animation_id"): str,
})
@websocket_api.async_response
@_guard
async def ws_upload_begin(hass, connection, msg):
    c = _coordinator(hass, msg.get("entry_id"))
    await c.async_refresh()
    m = c.data["movies"]
    need = msg["frames"] + MOVIE_FRAME_OVERHEAD
    if need > int(m.get("available_frames", 0)):
        raise ValueError(f"{msg['frames']} frames do not fit: {m.get('available_frames')} free")
    if len(m.get("movies", [])) >= int(m.get("max", 55)):
        raise ValueError("the device holds its maximum number of movies")
    _expire_uploads(hass)
    up_id = uuid.uuid4().hex
    hass.data[DOMAIN]["uploads"][up_id] = {
        "t": time.monotonic(), "entry_id": c.config_entry.entry_id, "name": msg["name"],
        "fps": msg["fps"], "frames": msg["frames"], "animation_id": msg.get("animation_id"),
        "size": msg["frames"] * c.device.led_count * c.device.bytes_per_led, "chunks": {},
    }
    connection.send_result(msg["id"], {"upload_id": up_id})


@websocket_api.websocket_command({
    vol.Required("type"): "twinkly3d/upload/chunk", vol.Required("upload_id"): str,
    vol.Required("index"): vol.All(int, vol.Range(min=0)), vol.Required("data"): vol.All(str, vol.Length(max=MAX_CHUNK_B64)),
})
@websocket_api.async_response
@_guard
async def ws_upload_chunk(hass, connection, msg):
    up = hass.data[DOMAIN]["uploads"].get(msg["upload_id"])
    if up is None:
        raise LookupError("unknown or expired upload")
    try:
        up["chunks"][msg["index"]] = base64.b64decode(msg["data"], validate=True)
    except binascii.Error as err:
        raise ValueError("chunk is not base64") from err
    up["t"] = time.monotonic()
    connection.send_result(msg["id"], {"received": sum(len(b) for b in up["chunks"].values()), "size": up["size"]})


@websocket_api.websocket_command({vol.Required("type"): "twinkly3d/upload/commit", vol.Required("upload_id"): str})
@websocket_api.async_response
@_guard
async def ws_upload_commit(hass, connection, msg):
    up = hass.data[DOMAIN]["uploads"].pop(msg["upload_id"], None)
    if up is None:
        raise LookupError("unknown or expired upload")
    payload = b"".join(up["chunks"][i] for i in sorted(up["chunks"]))
    if len(payload) != up["size"] or sorted(up["chunks"]) != list(range(len(up["chunks"]))):
        raise ValueError(f"received {len(payload)} of {up['size']} bytes")
    c = _coordinator(hass, up["entry_id"])
    movie_uid = str(uuid.uuid4()).upper()
    await c.device.upload_movie(up["name"], movie_uid, up["fps"], up["frames"], payload)
    if up["animation_id"]:
        _store(hass).set_movie(up["animation_id"], movie_uid)
    await c.async_refresh()
    movie = next((x for x in c.data["movies"].get("movies", []) if x.get("unique_id") == movie_uid), None)
    if movie is not None:
        await c.device.set_current_movie(movie["id"])
        await c.device.set_mode("movie")
        await c.async_refresh()
    connection.send_result(msg["id"], {"movie": movie, **_movies_payload(c)})


@websocket_api.websocket_command({vol.Required("type"): "twinkly3d/movie/play", ENTRY: str, vol.Required("movie_id"): int})
@websocket_api.async_response
@_guard
async def ws_play(hass, connection, msg):
    c = _coordinator(hass, msg.get("entry_id"))
    await c.rt_stop()
    await c.device.set_current_movie(msg["movie_id"])
    await c.device.set_mode("movie")
    await c.async_refresh()
    connection.send_result(msg["id"], _movies_payload(c))


@websocket_api.websocket_command({
    vol.Required("type"): "twinkly3d/movies/clear", ENTRY: str, vol.Required("confirm"): "DELETE ALL",
})
@websocket_api.require_admin
@websocket_api.async_response
@_guard
async def ws_clear(hass, connection, msg):
    """The device API has no single-movie delete; this removes every movie."""
    c = _coordinator(hass, msg.get("entry_id"))
    await c.rt_stop()
    await c.device.delete_all_movies()
    for a in _store(hass).animations.values():
        a["movie_uid"] = None
    await c.async_refresh()
    connection.send_result(msg["id"], _movies_payload(c))
