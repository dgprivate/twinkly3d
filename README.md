# Twinkly 3D

A Home Assistant integration for a 3D-mapped Twinkly tree, with an animation
editor in the dashboard: paint LEDs on a 3D view of the tree, stack effect
layers, chain scenes with crossfades, watch it live on the tree, and upload
the result so the tree plays it by itself.

## What it is made of

| part | does |
|---|---|
| `device.py` | the Twinkly local API: login, real-time UDP (protocol v3), movie upload |
| `coordinator.py` | polling, and the one real-time session (ends by itself after 2.5 s idle) |
| `light`, `select`, `switch`, `sensor` | the tree, mode, movie, built-in effect, music mode, Wi-Fi, boot time, free memory |
| `websocket_api.py` | what the card talks to; thin on purpose |
| `frontend/twinkly3d-engine.js` | **the only renderer**: preview, live stream and upload all come from it |
| `frontend/twinkly3d-card.js` | the editor card, `type: custom:twinkly3d-card` |

The card is served by the integration and loaded on every dashboard; there is
no separate Lovelace resource to add.

## Things measured on the device, not assumed (TWS700SPP1, fw 2.11.0)

- **One token at a time.** A second login makes the first answer 401. So this
  integration must be the only client: remove Home Assistant's own Twinkly
  integration for the same device, or the two take the token from each other
  and the live stream breaks every poll.
- **Colour bytes are W, R, G, B.**
- **Height is `y`, 0..1.** Mean radius falls from 0.77 near the bottom to
  ~0.45 near the top.
- **`uptime` is in milliseconds.**
- **A movie costs its frames plus 3.** 60 frames took 63 of `available_frames`.
- **There is no single-movie delete.** `DELETE /movies` removes all of them,
  including the ones from the Twinkly app. The editor asks for a typed
  confirmation, and saved animations stay in Home Assistant to re-upload.

## Loops

Movies loop on the device. With *Brezšivna zanka* on (default), every speed is
rounded to a whole number of cycles per scene, sparkle periods divide the scene,
and fire noise is blended across the period -- so the last frame runs into the
first without a jump. `tests/engine.test.mjs` checks this for every preset.

## Tests

```sh
node --test tests/engine.test.mjs                      # renderer, on the real 700-LED layout
.venv-test/bin/python -m pytest -q                     # client + integration against a fake device
python3 -m http.server 8765  # then open /tests/harness/index.html: the card with a fake hass
```
