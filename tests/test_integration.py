"""The integration inside a real (test) Home Assistant, against the fake device."""
import base64

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.twinkly3d import const
from custom_components.twinkly3d.const import DOMAIN


async def _setup(hass: HomeAssistant, fake) -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN, data={"host": fake.host}, unique_id="00:4b:12:00:00:01", title="Twinkly Tree")
    entry.add_to_hass(hass)
    assert await async_setup_component(hass, "http", {})
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def test_entities_show_the_device(hass, fake):
    await _setup(hass, fake)
    light = hass.states.get("light.twinkly_tree")
    assert light.state == "on"
    assert light.attributes["effect"] == "1 Rainbow"
    assert "Efekt 5" in light.attributes["effect_list"]
    assert hass.states.get("select.twinkly_tree_animacija").state == "Rainbow"
    assert hass.states.get("select.twinkly_tree_vgrajeni_efekt").state == "unknown"  # not in effect mode
    assert hass.states.get("sensor.twinkly_tree_wi_fi_signal").state == "-42"
    assert hass.states.get("sensor.twinkly_tree_prostor_za_animacije").state == str(fake.available)
    assert hass.states.get("switch.twinkly_tree_glasbeni_nacin").state == "on"


async def test_light_off_on_returns_to_the_movie(hass, fake):
    await _setup(hass, fake)
    await hass.services.async_call("light", "turn_off", {"entity_id": "light.twinkly_tree"}, blocking=True)
    assert fake.mode["mode"] == "off"
    assert hass.states.get("light.twinkly_tree").state == "off"
    await hass.services.async_call("light", "turn_on", {"entity_id": "light.twinkly_tree"}, blocking=True)
    assert fake.mode == {"mode": "movie", "id": 1}


async def test_effect_select_plays_a_builtin_effect(hass, fake):
    await _setup(hass, fake)
    await hass.services.async_call("select", "select_option", {"entity_id": "select.twinkly_tree_vgrajeni_efekt", "option": "Efekt 2"}, blocking=True)
    assert fake.effect == 1 and fake.mode["mode"] == "effect"


async def test_editor_round_trip_save_upload_play(hass, fake, hass_ws_client):
    await _setup(hass, fake)
    ws = await hass_ws_client(hass)
    await ws.send_json({"id": 1, "type": "twinkly3d/info"})
    info = (await ws.receive_json())["result"]
    assert info["leds"] == 700 and len(info["layout"]) == 700 and info["bytes_per_led"] == 4

    anim = {"name": "Test", "fps": 20, "scenes": [{"duration": 1, "layers": []}]}
    await ws.send_json({"id": 2, "type": "twinkly3d/animation/save", "animation": anim})
    saved = (await ws.receive_json())["result"]
    assert saved["id"]

    frames = 20
    payload = bytes([7]) * (frames * 700 * 4)
    await ws.send_json({"id": 3, "type": "twinkly3d/upload/begin", "name": "Test", "fps": 20, "frames": frames, "animation_id": saved["id"]})
    up = (await ws.receive_json())["result"]["upload_id"]
    half = len(payload) // 2
    for i, part in enumerate((payload[:half], payload[half:])):
        await ws.send_json({"id": 4 + i, "type": "twinkly3d/upload/chunk", "upload_id": up, "index": i, "data": base64.b64encode(part).decode()})
        assert (await ws.receive_json())["success"]
    await ws.send_json({"id": 6, "type": "twinkly3d/upload/commit", "upload_id": up})
    res = await ws.receive_json()
    assert res["success"], res
    assert res["result"]["movie"]["name"] == "Test"
    assert fake.uploads[0][1] == payload
    assert fake.mode == {"mode": "movie", "id": 2}      # the new movie plays
    await ws.send_json({"id": 7, "type": "twinkly3d/info"})
    info = (await ws.receive_json())["result"]
    assert info["animations"][0]["movie_uid"] == res["result"]["movie"]["unique_id"]


async def test_upload_that_does_not_fit_is_refused_before_sending(hass, fake, hass_ws_client):
    await _setup(hass, fake)
    ws = await hass_ws_client(hass)
    await ws.send_json({"id": 1, "type": "twinkly3d/upload/begin", "name": "Big", "fps": 20, "frames": fake.available})
    r = await ws.receive_json()
    assert not r["success"] and r["error"]["code"] == "invalid"


async def test_realtime_session_ends_by_itself_and_restores_the_movie(hass, fake, hass_ws_client, monkeypatch):
    monkeypatch.setattr("custom_components.twinkly3d.coordinator.RT_IDLE_SECONDS", 0.2)
    await _setup(hass, fake)
    ws = await hass_ws_client(hass)
    frame = base64.b64encode(bytes(2800)).decode()
    await ws.send_json({"id": 1, "type": "twinkly3d/rt/frame", "data": frame})
    assert (await ws.receive_json())["success"]
    assert fake.mode["mode"] == "rt"
    import asyncio
    for _ in range(40):
        await asyncio.sleep(0.05)
        await hass.async_block_till_done()
        if fake.mode["mode"] != "rt":
            break
    assert fake.mode == {"mode": "movie", "id": 1}


async def test_a_wrong_size_frame_is_refused(hass, fake, hass_ws_client):
    await _setup(hass, fake)
    ws = await hass_ws_client(hass)
    await ws.send_json({"id": 1, "type": "twinkly3d/rt/frame", "data": base64.b64encode(b"\0" * 10).decode()})
    r = await ws.receive_json()
    assert not r["success"] and fake.mode["mode"] == "movie"


async def test_clear_needs_the_exact_confirmation(hass, fake, hass_ws_client):
    await _setup(hass, fake)
    ws = await hass_ws_client(hass)
    await ws.send_json({"id": 1, "type": "twinkly3d/movies/clear", "confirm": "yes"})
    assert not (await ws.receive_json())["success"]
    assert len(fake.movies) == 2
    await ws.send_json({"id": 2, "type": "twinkly3d/movies/clear", "confirm": "DELETE ALL"})
    assert (await ws.receive_json())["success"]
    assert fake.movies == []


async def test_the_card_is_served(hass, fake, hass_client):
    await _setup(hass, fake)
    client = await hass_client()
    for f in ("twinkly3d-card.js", "twinkly3d-engine.js"):
        r = await client.get(f"{const.CARD_URL}/{f}")
        assert r.status == 200 and "export" in await r.text() or "customElements" in await r.text()
