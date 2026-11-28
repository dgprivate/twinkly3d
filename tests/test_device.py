"""The client against the fake: one token, upload validation, the UDP frame."""
import asyncio
import socket

import aiohttp
import pytest

from custom_components.twinkly3d.device import TwinklyDevice, TwinklyError


async def test_a_stolen_token_is_taken_back_once(fake):
    async with aiohttp.ClientSession() as s:
        d = TwinklyDevice(s, fake.host)
        assert (await d.get("led/mode"))["mode"] == "movie"
        fake.token = "someone-else"          # another client logged in
        assert (await d.get("led/mode"))["mode"] == "movie"
        assert fake.logins == 2


async def test_upload_refuses_a_payload_of_the_wrong_size(fake):
    async with aiohttp.ClientSession() as s:
        d = TwinklyDevice(s, fake.host)
        await d.interview()
        with pytest.raises(TwinklyError):
            await d.upload_movie("x", "U", 20, 2, b"\0" * 10)
        assert fake.uploads == []
        await d.upload_movie("Spirala", "U1", 20, 2, b"\0" * (2 * 700 * 4))
        meta, data = fake.uploads[0]
        assert meta["descriptor_type"] == "rgbw_raw" and meta["frames_number"] == 2 and len(data) == 5600
        assert [m["name"] for m in fake.movies] == ["Molten Rainbow", "Rainbow", "Spirala"]


async def test_realtime_frame_is_protocol_v3_in_fragments_of_at_most_900_bytes(fake):
    rx = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    rx.bind(("127.0.0.1", 0))
    rx.settimeout(2)
    async with aiohttp.ClientSession() as s:
        d = TwinklyDevice(s, fake.host)
        await d.interview()
        d.rt_port = rx.getsockname()[1]
        await d.send_frame(bytes(range(256)) * 10 + bytes(2800 - 2560))
        pkts = [rx.recv(4096) for _ in range(4)]
        d.close()
    import base64
    tok = base64.b64decode(fake.token)
    for i, p in enumerate(pkts):
        assert p[0] == 3 and p[1:1 + len(tok)] == tok and p[1 + len(tok):3 + len(tok)] == b"\0\0" and p[3 + len(tok)] == i
    sizes = [len(p) - (4 + len(tok)) for p in pkts]
    # 700 RGBW LEDs = 2800 bytes: 225 LEDs (900 bytes) a packet, the last 25.
    assert sizes == [900, 900, 900, 100]
    rx.close()
